// Training bots: padded practice robots on a spring base. They take hits, fly,
// tumble, get knocked out and bounce back up after a few seconds.
// Sparring bots (red gloves) also fight back: they shuffle towards the hero and throw a
// slow, clearly telegraphed punch (visor and gloves glow red during the wind-up).
import { Mesh, MeshBasicMaterial, BufferGeometry } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Target } from './target.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline } from '../renderer/materials.js';
import { box, sph, cyl, cap, tor, dome } from '../heroes/parts.js';
import { angleDiff, dampAngle } from '../core/math.js';

const PAD = 0xfff1d6, RED = 0xe8323c, BLUE = 0x2f6fd8, DARK = 0x23202b, METAL = 0x8c8f99, GLOVE = 0xd8262c;
const geoCache = {};

function hull(geo) {
  const g = new BufferGeometry();
  g.setAttribute('position', geo.attributes.position.clone());
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

/** Shared geometry: base (stays put) and body (tilts / flinches). */
function geos(spar) {
  const key = spar ? 'spar' : 'bag';
  if (geoCache[key]) return geoCache[key];
  const base = new PartBuilder();
  base.add(cyl(0.62, 0.7, 0.18, 18), DARK, { y: 0.09 });
  base.add(tor(0.5, 0.05, 6, 18), spar ? RED : BLUE, { y: 0.19, rx: Math.PI / 2 });
  const body = new PartBuilder();
  for (let i = 0; i < 4; i++) body.add(tor(0.13, 0.035, 6, 12), METAL, { y: 0.28 + i * 0.08, rx: Math.PI / 2 }); // spring
  body.add(cap(0.5, 0.9, 14), PAD, { y: 1.2 });
  body.add(cyl(0.505, 0.505, 0.14, 18), spar ? RED : BLUE, { y: 1.05 }); // belt
  // painted target on the chest
  body.add(cyl(0.3, 0.3, 0.04, 18), RED, { y: 1.35, z: -0.47, rx: Math.PI / 2 });
  body.add(cyl(0.2, 0.2, 0.05, 18), PAD, { y: 1.35, z: -0.475, rx: Math.PI / 2 });
  body.add(cyl(0.1, 0.1, 0.06, 14), RED, { y: 1.35, z: -0.48, rx: Math.PI / 2 });
  body.add(dome(0.42, 16, 6), DARK, { y: 1.85 }); // head cap
  body.add(cyl(0.02, 0.02, 0.4, 6), METAL, { y: 2.3 }); // antenna
  body.add(sph(0.07, 8, 6), spar ? RED : BLUE, { y: 2.52 });
  if (spar) {
    for (const s of [-1, 1]) {
      body.add(cap(0.09, 0.35, 8), METAL, { x: s * 0.6, y: 1.35, rz: s * 0.4 });
      body.add(sph(0.2, 12, 9), GLOVE, { x: s * 0.72, y: 1.15, z: -0.15, sz: 1.2 });
    }
  } else {
    for (const s of [-1, 1]) body.add(sph(0.16, 10, 8), PAD, { x: s * 0.52, y: 1.4, sy: 1.4 });
  }
  const visor = new PartBuilder();
  visor.add(box(0.56, 0.14, 0.12), 0xffffff, { y: 1.86, z: -0.36 });
  const b = base.build(), d = body.build(), v = visor.build();
  geoCache[key] = { base: b, baseHull: hull(b), body: d, bodyHull: hull(d), visor: v };
  return geoCache[key];
}

export class TrainingBot extends Target {
  constructor(spar = false) {
    super();
    this.spar = spar;
    this.maxHp = this.hp = spar ? 120 : 160;
    this.radius = 0.6;
    this.height = 2.4;
    this.lockHeight = 1.5;
    this.weight = 1;
    this.koDur = 3.5;
    const g = geos(spar);
    const mat = toon(0xffffff, { vertexColors: true });
    const ol = outline(0.035);
    const base = new Mesh(g.base, mat);
    base.castShadow = true;
    this.object.add(base, new Mesh(g.baseHull, ol));
    const body = new Mesh(g.body, mat);
    body.castShadow = true;
    this.body.add(body, new Mesh(g.bodyHull, ol));
    this.visorMat = new MeshBasicMaterial({ color: spar ? 0xffb03a : 0x7fe6ff, toneMapped: false });
    this.visorMat.color.multiplyScalar(2);
    this.body.add(new Mesh(g.visor, this.visorMat));
    this.setFlashMeshes([body]);
    this.windup = 0;
    this.cool = 1 + Math.random();
    this.punchT = 0;
    this.bob = Math.random() * 6;
    this._visorHot = false;
    this.object.userData.target = this;
  }

  reset() {
    super.reset();
    this.windup = 0;
    this.punchT = 0;
  }

  think(dt, ctx) {
    const hero = ctx.hero;
    const p = this.position;
    this.lean = this.windup > 0 ? 0.3 : this.punchT > 0 ? -0.4 : 0;
    this.bob += dt;
    this.body.position.y = Math.sin(this.bob * 2.2) * 0.03;
    if (!this.canAct) {
      this.windup = 0;
      this._setVisor(false);
      return;
    }
    if (!hero || hero.ko > 0 || hero.rig.cloaked) {
      this._setVisor(false);
      this.windup = 0;
      this._wander(dt, ctx);
      return;
    }
    const hp = hero.ctrl.pos;
    const dx = hp.x - p.x, dz = hp.z - p.z;
    const d = Math.hypot(dx, dz);
    const near = d < 14 && Math.abs(hp.y - p.y) < 3;
    if (near) this.heading = dampAngle(this.heading, Math.atan2(dx, -dz), 6, dt);
    if (!this.spar) return this._wander(dt, ctx);
    // ---- sparring ----
    if (this.cool > 0) this.cool -= dt;
    if (this.windup > 0) {
      // telegraph: lean back, glow red
      this.windup -= dt;
      if (this.windup <= 0) this._punch(ctx, hero, d);
      return;
    }
    if (this.punchT > 0) {
      this.punchT -= dt;
      return;
    }
    if (near && d > 2.2 && this.grounded) {
      // shuffle in (up to 9 m from home, so a group stays together)
      const sp = 2.4;
      const hx = p.x + (dx / d) * sp * dt, hz = p.z + (dz / d) * sp * dt;
      if ((hx - this.home.x) ** 2 + (hz - this.home.z) ** 2 < 81) {
        p.x = hx;
        p.z = hz;
      }
    } else if (near && d <= 2.6 && this.cool <= 0 && Math.abs(angleDiff(this.heading, Math.atan2(dx, -dz))) < 0.6) {
      this.windup = 0.7;
      this._setVisor(true);
    } else if (!near) this._wander(dt, ctx);
  }

  _punch(ctx, hero, d) {
    this._setVisor(false);
    this.cool = 1.6 + Math.random() * 0.8;
    this.punchT = 0.25;
    const p = this.position;
    const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
    ctx.combat.fx.burst(p.x + fx * 1.1, p.y + 1.3, p.z + fz * 1.1, 6, 4, 0.25, 0.12, 0xffffff);
    const hp = hero.ctrl.pos;
    if (d < 3 && Math.abs(hp.y - p.y) < 2.2) hero.takeDamage(8, p.x, p.z, 7, this);
  }

  _wander(dt) {
    // drift back home when nothing is going on
    const p = this.position;
    const dx = this.home.x - p.x, dz = this.home.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.3 && this.grounded) {
      const sp = Math.min(d, 1.6 * dt);
      p.x += (dx / d) * sp;
      p.z += (dz / d) * sp;
    }
  }

  _setVisor(hot) {
    if (hot === this._visorHot) return;
    this._visorHot = hot;
    this.visorMat.color.setHex(hot ? 0xff2a1a : this.spar ? 0xffb03a : 0x7fe6ff).multiplyScalar(hot ? 3 : 2);
  }

  knockOut() {
    super.knockOut();
    this._setVisor(false);
  }
}

/** Spawn a ring of bots around a point (city training yard / test arena). */
export function spawnBots(combat, world, cx, cz, n, sparEvery = 2, radius = 6, heading = 0) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.3;
    const x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
    const y = world.groundHeight(x, z, 0.4, 50);
    const b = new TrainingBot(i % sparEvery === 1);
    b.spawnAt(x, Math.max(0, y), z, heading);
    combat.add(b);
    list.push(b);
  }
  return list;
}
