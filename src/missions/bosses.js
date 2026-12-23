// Story bosses: big multi-phase villains with telegraphed attacks. Each boss is a
// Target (so every hero power hits it) with its own model (a few merged toon meshes),
// three phases (at 66% and 33% health) and a small attack state machine. Every attack
// is signposted: red circles on the floor, shockwaves to jump over, wind-up poses.
//
//  Captain Rustjaw (Docks container yard): crane-claw swipes, thrown crates, ground
//    slams, his smuggler crew, and a furious charge that leaves him dizzy.
//  SCRAPMAW (Industrial factory floor): stomps, fist smashes, a sweeping eye laser,
//    factory bots, then its armour falls off: missile rain on an exposed core.
//  King Malgrath (Sky Fortress throne room): shadow bolts, teleports, a shield held up
//    by his guards, shadow spikes and a sweeping laser grid.
//
// Allocation: models and pools are built once per boss; per-frame work only touches
// preallocated objects.
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, TorusGeometry, OctahedronGeometry,
  RingGeometry, CircleGeometry, MeshBasicMaterial, AdditiveBlending, Vector3,
} from 'three';
import { Target } from '../combat/target.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline, glow } from '../renderer/materials.js';
import { PROJ_ORB, PROJ_ROCK, END_SPARKS, END_BOOM } from '../fx/effects.js';
import { Fury } from './fury.js';
import { dampAngle, damp } from '../core/math.js';

const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };
const _v = new Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ boss kit (shared pools)
const TELE_N = 32;
const WAVE_N = 4;

/** Floor telegraph circles + shockwave rings, shared by all bosses. */
export class BossKit {
  constructor(scene) {
    const ringMat = new MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    ringMat.color.multiplyScalar(2);
    const fillMat = new MeshBasicMaterial({ color: 0xff2244, transparent: true, opacity: 0.28, blending: AdditiveBlending, depthWrite: false });
    const ringGeo = new RingGeometry(0.9, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const fillGeo = new CircleGeometry(1, 32);
    fillGeo.rotateX(-Math.PI / 2);
    this.teles = [];
    for (let i = 0; i < TELE_N; i++) {
      const ring = new Mesh(ringGeo, ringMat);
      const fill = new Mesh(fillGeo, fillMat);
      ring.visible = fill.visible = false;
      ring.renderOrder = fill.renderOrder = 2;
      scene.add(ring, fill);
      this.teles.push({ on: false, t: 0, dur: 1, x: 0, y: 0, z: 0, r: 1, owner: null, tag: 0, dmg: 0, ring, fill });
    }
    const waveMat = new MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    waveMat.color.multiplyScalar(2.2);
    const waveGeo = new TorusGeometry(1, 0.035, 4, 48);
    waveGeo.rotateX(Math.PI / 2);
    this.waves = [];
    for (let i = 0; i < WAVE_N; i++) {
      const m = new Mesh(waveGeo, waveMat.clone());
      m.visible = false;
      scene.add(m);
      this.waves.push({ on: false, x: 0, y: 0, z: 0, r: 0, speed: 10, max: 20, dmg: 10, hit: false, m });
    }
    // laser grid bar (Malgrath)
    this.bar = new Mesh(new BoxGeometry(1, 0.22, 0.22), glow(0xff3df0, 3));
    this.bar.visible = false;
    scene.add(this.bar);
  }

  /** Red circle on the floor that fills up over `dur` s, then calls owner.onTele(tag, rec). */
  tele(x, y, z, r, dur, owner = null, tag = 0, dmg = 0) {
    let t = null;
    for (let i = 0; i < TELE_N; i++) if (!this.teles[i].on) { t = this.teles[i]; break; }
    if (!t) return null;
    t.on = true; t.t = 0; t.dur = dur; t.x = x; t.y = y + 0.08; t.z = z; t.r = r;
    t.owner = owner; t.tag = tag; t.dmg = dmg;
    t.ring.position.set(x, t.y, z);
    t.fill.position.set(x, t.y + 0.01, z);
    t.ring.scale.set(r, 1, r);
    t.ring.visible = t.fill.visible = true;
    return t;
  }

  /** Expanding ring along the floor: jump over it. */
  wave(x, y, z, speed, max, dmg, hex = 0xffb020) {
    let w = null;
    for (let i = 0; i < WAVE_N; i++) if (!this.waves[i].on) { w = this.waves[i]; break; }
    if (!w) return;
    w.on = true; w.x = x; w.y = y + 0.35; w.z = z; w.r = 1; w.speed = speed; w.max = max; w.dmg = dmg; w.hit = false;
    w.m.material.color.setHex(hex).multiplyScalar(2.2);
    w.m.position.set(x, w.y, z);
    w.m.visible = true;
  }

  update(dt, s) {
    for (let i = 0; i < TELE_N; i++) {
      const t = this.teles[i];
      if (!t.on) continue;
      t.t += dt;
      if (t.t >= t.dur) {
        t.on = false;
        t.ring.visible = t.fill.visible = false;
        if (t.owner) t.owner.onTele(t.tag, t);
      }
    }
    const h = s.hero, hp = s.ctrl.pos;
    for (let i = 0; i < WAVE_N; i++) {
      const w = this.waves[i];
      if (!w.on) continue;
      w.r += w.speed * dt;
      if (w.r >= w.max) {
        w.on = false;
        w.m.visible = false;
        continue;
      }
      if (!w.hit && h.ko <= 0) {
        const d = Math.hypot(hp.x - w.x, hp.z - w.z);
        if (Math.abs(d - w.r) < 1.1 && hp.y - w.y < 0.9 && hp.y - w.y > -2) {
          w.hit = true;
          if (h.takeDamage(w.dmg, w.x, w.z, 10, null)) s.ctrl.vel.y = Math.max(s.ctrl.vel.y, 7);
        }
      }
    }
  }

  render() {
    for (let i = 0; i < TELE_N; i++) {
      const t = this.teles[i];
      if (!t.on) continue;
      const f = Math.min(1, t.t / t.dur);
      const s = t.r * (0.15 + 0.85 * f);
      t.fill.scale.set(s, 1, s);
    }
    for (let i = 0; i < WAVE_N; i++) {
      const w = this.waves[i];
      if (!w.on) continue;
      w.m.scale.set(w.r, 1 + w.r * 0.02, w.r);
      w.m.material.opacity = 0.9 * (1 - w.r / w.max);
    }
  }

  clear() {
    for (const t of this.teles) {
      t.on = false;
      t.ring.visible = t.fill.visible = false;
    }
    for (const w of this.waves) {
      w.on = false;
      w.m.visible = false;
    }
    this.bar.visible = false;
  }
}

// ------------------------------------------------------------------ model helpers
let _lit = null;
const lit = () => _lit || (_lit = toon(0xffffff, { vertexColors: true }));

/** Merged toon mesh + ink outline from a part-builder recipe. */
function partMesh(fill, w = 0.07) {
  const pb = new PartBuilder();
  fill(pb);
  const g = pb.build();
  const m = new Mesh(g, lit());
  m.castShadow = true;
  m.add(new Mesh(g, outline(w)));
  return m;
}

function glowMesh(fill, hex, k = 3) {
  const pb = new PartBuilder();
  fill(pb);
  const g = pb.build();
  return new Mesh(g, glow(hex, k));
}

function pivot(parent, x, y, z) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ------------------------------------------------------------------ boss base
const A_NONE = 0, A_REC = 1;

export class Boss extends Target {
  constructor(s, kit, def) {
    super();
    this.s = s;
    this.kit = kit;
    this.def = def;
    this.boss = true;
    this.weight = 30;
    this.koDur = 1e9;
    this.phase = 1;
    this.act = A_NONE;
    this.actT = 0;
    this.cool = 2;
    this.atkN = 0;
    this.intro = true;
    this.roarT = 0;
    this.dieT = 0;
    this.t = 0;
    this.walk = 0;
    this.moveAmt = 0;
    this.summonT = 0;
    this.minions = [];
    this.ax = 0; this.ay = 0; this.az = 0; this.ar = 30; // arena
    this.floorY = 0;
    this.dx = 0; this.dz = 0; this.d = 1; this.dy = 0; this.toHero = 0;
    this.players = 1; // multiplayer later: boss health scales with players
    this.head = new Vector3(); // speech bubble anchor
    this.onPhase = null; // set by the missions manager
    this.flashList = [];
    this.build();
    this.setFlashMeshes(this.flashList);
    const id = Object.keys(BOSS_DEFS).find((k) => BOSS_DEFS[k] === def);
    this.fury = id ? new Fury(this, id) : null;
  }

  build() {}

  /** Put the boss in its arena (spawn). */
  begin(x, y, z, heading, ax, ay, az, ar) {
    this.ax = ax; this.ay = ay; this.az = az; this.ar = ar;
    this.floorY = y;
    this.maxHp = Math.round(this.def.hp * (1 + (this.players - 1) * 0.6));
    this.spawnAt(x, y, z, heading);
    this.phase = 1;
    this.act = A_NONE;
    this.cool = 1.5;
    this.atkN = 0;
    this.intro = true;
    this.roarT = 0;
    this.dieT = 0;
    this.summonT = 6;
    this.minions.length = 0;
    this.fury?.reset();
    this.object.visible = true;
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.object.scale.setScalar(1);
    this.onBegin();
  }

  onBegin() {}

  /** Damage multiplier (0 = blocked). Bosses shrug off hits while roaring. */
  guard() {
    if (this.intro || this.roarT > 0) return 0;
    return this.armor();
  }

  armor() {
    return 1;
  }

  knockOut() {
    this.alive = false;
    this.koT = 1e9;
    this.dieT = 0;
    this.act = A_NONE;
    this.stun = this.trapT = this.glamT = this.pullT = this.dotT = 0;
    this.onDefeat();
  }

  onDefeat() {}

  /** Bosses ignore traps, hypnosis and pulls; knockback barely moves them. */
  update(dt, ctx) {
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) for (let i = 0; i < this.meshes.length; i++) this.meshes[i].material = this._mats[i];
    }
    if (ctx.frozen) return; // Eclipse's TIME FREEZE holds bosses too
    this.t += dt;
    this.trapT = this.glamT = this.pullT = 0;
    this.stun = 0;
    this.flinch = 0;
    this.gripped = false;
    let td = dt;
    if (this.slowT > 0) {
      this.slowT -= dt;
      td *= Math.max(0.5, this.slowMul);
    }
    if (this.dotT > 0) {
      this.dotT -= dt;
      this.dotK -= dt;
      if (this.dotK <= 0 && this.alive) {
        this.dotK = 0.5;
        ctx.combat.damage(this, this.dotDps * 0.5, DOT_OPTS, this.position.x, this.position.z);
      }
    }
    const p = this.position;
    p.x += this.vel.x * dt;
    p.z += this.vel.z * dt;
    const fr = Math.exp(-10 * dt);
    this.vel.x *= fr;
    this.vel.z *= fr;
    this.vel.y = 0;
    // stay in the arena
    const ox = p.x - this.ax, oz = p.z - this.az;
    const od = Math.hypot(ox, oz);
    if (od > this.ar - this.radius) {
      p.x = this.ax + (ox / od) * (this.ar - this.radius);
      p.z = this.az + (oz / od) * (this.ar - this.radius);
    }
    this._ground(td);
    this.grounded = true;
    if (this.alive) {
      if (this.roarT > 0) this.roarT -= dt;
      this._aim();
      if (this.intro) this.idle(td);
      else if (this.roarT > 0) this.roar(td);
      else this.think(td);
      this.fury?.update(td);
      this._checkPhase();
    } else this.dieT += dt;
    this.pose(dt);
    this.head.set(p.x, p.y + this.height + 0.6, p.z);
  }

  _ground() {
    const p = this.position;
    p.y = this.s.arena.world.groundHeight(p.x, p.z, 0.5, p.y + 1.6);
  }

  _aim() {
    const p = this.position, hp = this.s.ctrl.pos;
    this.dx = hp.x - p.x;
    this.dz = hp.z - p.z;
    this.dy = hp.y - p.y;
    this.d = Math.hypot(this.dx, this.dz) || 0.001;
    this.toHero = Math.atan2(this.dx, -this.dz);
  }

  _checkPhase() {
    const f = this.hp / this.maxHp;
    const want = f < 0.33 ? 3 : f < 0.66 ? 2 : 1;
    if (want > this.phase) {
      this.phase = want;
      this.roarT = 1.5;
      this.endAct();
      this.cool = 1.2;
      this.enterPhase(want);
      this.onPhase?.(this, want);
    }
  }

  enterPhase() {}

  /** Stop whatever attack is running (phase change, defeat, mission end). */
  endAct() {
    this.act = A_NONE;
  }

  idle(dt) {
    this.heading = dampAngle(this.heading, this.toHero, 2, dt);
    this.moveAmt = damp(this.moveAmt, 0, 6, dt);
  }

  roar(dt) {
    this.idle(dt);
    if (Math.random() < dt * 20) {
      const p = this.position;
      this.s.fx.particle(p.x + rnd(-2, 2), p.y + rnd(0.5, this.height), p.z + rnd(-2, 2), 0, 3, 0, 0.5, 0.4, 0.1, this.def.hex, true);
    }
  }

  think() {}

  pose() {
    this.object.rotation.y = -this.heading;
  }

  _face(a, rate, dt) {
    this.heading = dampAngle(this.heading, a, rate, dt);
  }

  /** Walk along (dirX, dirZ), sliding along walls. Returns true if blocked. */
  _walk(dt, dirX, dirZ, speed) {
    const p = this.position;
    p.x += dirX * speed * dt;
    p.z += dirZ * speed * dt;
    const hit = this.s.arena.world.pushOut(p, this.radius * 0.7, 2, 1.4, _push);
    this.moveAmt = Math.min(1, this.moveAmt + dt * 6);
    this.walk += speed * dt * 1.1;
    return hit;
  }

  _hitHero(dmg, kb, fromX = this.position.x, fromZ = this.position.z) {
    return this.s.hero.takeDamage(dmg, fromX, fromZ, kb, this);
  }

  heroWithin(x, y, z, r, dy = 2.6) {
    const hp = this.s.ctrl.pos;
    const ddx = hp.x - x, ddz = hp.z - z;
    return ddx * ddx + ddz * ddz < r * r && Math.abs(hp.y - y) < dy;
  }

  /** Lob something at (tx, ty, tz) that lands after `T` s (gravity g). */
  _lob(ox, oy, oz, tx, ty, tz, T, g, kind, size, hex, dmg, splash) {
    const vx = (tx - ox) / T, vz = (tz - oz) / T;
    const vy = (ty - oy + 0.5 * g * T * T) / T;
    this.s.fx.projectile(kind, ox, oy, oz, vx, vy, vz, size, hex, T + 1.2, { grav: g, edmg: dmg, esplash: splash, end: END_BOOM, trail: 1 });
  }

  /** Straight shot at the hero with a little lead. */
  _shoot(ox, oy, oz, speed, dmg, size, hex, spread = 0, lead = 0.2) {
    const hp = this.s.ctrl.pos, hv = this.s.ctrl.vel;
    const tx = hp.x + hv.x * lead, ty = hp.y + 1, tz = hp.z + hv.z * lead;
    _v.set(tx - ox, ty - oy, tz - oz).normalize();
    if (spread) {
      const c = Math.cos(spread), sn = Math.sin(spread);
      const x = _v.x * c - _v.z * sn, z = _v.x * sn + _v.z * c;
      _v.x = x;
      _v.z = z;
    }
    this.s.fx.projectile(PROJ_ORB, ox, oy, oz, _v.x * speed, _v.y * speed, _v.z * speed, size, hex, 3, { edmg: dmg, end: END_SPARKS, trail: 1, intensity: 3 });
  }

  /** Call in reinforcements at the arena edge (they count as part of the fight). */
  summon(kinds) {
    const hp = this.s.ctrl.pos;
    // opposite side of the arena from the hero, so they walk in
    let a = Math.atan2(hp.z - this.az, hp.x - this.ax) + Math.PI + rnd(-0.6, 0.6);
    const r = this.ar * 0.75;
    const x = this.ax + Math.cos(a) * r, z = this.az + Math.sin(a) * r;
    const n0 = this.minions.length;
    this.s.enemies.spawnGroup(kinds, x, z, a, this.minions, true, this.floorY + 3);
    for (let i = n0; i < this.minions.length; i++) {
      const e = this.minions[i];
      e.group.aggro = true;
      this.s.fx.burst(e.position.x, e.position.y + 1, e.position.z, 10, 5, 0.4, 0.25, this.def.hex, true);
    }
    return this.minions.length - n0;
  }

  minionsUp() {
    let n = 0;
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const e = this.minions[i];
      if (e.alive && e.group) n++;
      else if (!e.alive || !e.group) {
        e.event = false;
        this.minions[i] = this.minions[this.minions.length - 1];
        this.minions.pop();
      }
    }
    return n;
  }

  releaseMinions() {
    for (const e of this.minions) e.event = false;
    this.minions.length = 0;
  }

  onTele() {}

  /** Mission over: hide, stop attacks, hand minions back to the director. */
  finish() {
    this.endAct();
    this.releaseMinions();
    this.object.visible = false;
  }

  word(text, color = '#ffd23f') {
    const p = this.position;
    this.s.combat.popups.word(p.x, p.y + this.height + 1, p.z, text, color, true);
  }
}
const DOT_OPTS = { dot: true, hex: 0x7cff4a };

// ------------------------------------------------------------------ Captain Rustjaw
const R_CLAW = 2, R_THROW = 3, R_SLAM = 4, R_CHARGE_W = 5, R_CHARGE = 6, R_DIZZY = 7;

export class Rustjaw extends Boss {
  constructor(s, kit) {
    super(s, kit, BOSS_DEFS.rustjaw);
    this.radius = 1.7;
    this.height = 5.6;
    this.lockHeight = 3.4;
    this.cdx = 0; this.cdz = 0;
    this.chargeHit = false;
    this.lift = 0;
    this.armUp = 0;
  }

  build() {
    const b = this.body;
    const COAT = 0x2f5d7c, NAVY = 0x1f2a44, SKIN = 0xe8b48a, GOLD = 0xe8b830, BEARD = 0xc0602a, YEL = 0xf2c014, INK = 0x1a1a22;
    this.legL = pivot(b, -0.62, 1.9, 0);
    this.legR = pivot(b, 0.62, 1.9, 0);
    for (const leg of [this.legL, this.legR]) {
      leg.add(partMesh((pb) => {
        pb.add(new BoxGeometry(0.85, 1.6, 0.9), NAVY, { y: -0.8 });
        pb.add(new BoxGeometry(1, 0.5, 1.3), INK, { y: -1.65, z: -0.15 });
      }));
    }
    this.torso = partMesh((pb) => {
      pb.add(new BoxGeometry(2.7, 2.5, 1.7), COAT, { y: 3.05 });
      pb.add(new BoxGeometry(2.8, 0.35, 1.8), 0x5a3a22, { y: 2.2 });
      pb.add(new BoxGeometry(0.6, 0.5, 0.2), GOLD, { y: 2.2, z: -0.92 });
      for (let i = 0; i < 3; i++) pb.add(new BoxGeometry(0.22, 0.22, 0.1), GOLD, { x: -0.45, y: 2.7 + i * 0.5, z: -0.88 });
      for (let i = 0; i < 3; i++) pb.add(new BoxGeometry(0.22, 0.22, 0.1), GOLD, { x: 0.45, y: 2.7 + i * 0.5, z: -0.88 });
      pb.add(new BoxGeometry(2.9, 0.4, 1.9), COAT, { y: 4.2 }); // collar
      pb.add(new BoxGeometry(2.4, 0.9, 0.3), COAT, { y: 1.8, z: 0.75, rx: 0.2 }); // coat tails
      pb.add(new BoxGeometry(0.9, 0.3, 0.9), GOLD, { x: 1.35, y: 4.25 }); // epaulettes
      pb.add(new BoxGeometry(0.9, 0.3, 0.9), GOLD, { x: -1.35, y: 4.25 });
    });
    b.add(this.torso);
    this.headG = pivot(b, 0, 4.35, 0);
    this.headG.add(partMesh((pb) => {
      pb.add(new BoxGeometry(1.25, 1.2, 1.15), SKIN, { y: 0.6 });
      pb.add(new BoxGeometry(1.35, 0.8, 0.5), BEARD, { y: 0.15, z: -0.45 });
      pb.add(new BoxGeometry(0.5, 0.18, 0.2), BEARD, { y: 0.6, z: -0.62 }); // moustache
      pb.add(new BoxGeometry(0.35, 0.3, 0.1), INK, { x: 0.3, y: 0.78, z: -0.6 }); // eye patch
      pb.add(new BoxGeometry(1.4, 0.06, 0.08), INK, { x: 0, y: 0.95, z: -0.6, rz: -0.35 });
      pb.add(new BoxGeometry(2, 0.16, 1.6), INK, { y: 1.28 }); // hat brim
      pb.add(new BoxGeometry(1.2, 0.65, 1.1), INK, { y: 1.65 });
      pb.add(new BoxGeometry(1.24, 0.14, 1.14), GOLD, { y: 1.4 });
      pb.add(new BoxGeometry(0.3, 0.3, 0.06), GOLD, { y: 1.7, z: -0.56 });
    }));
    this.headG.add(glowMesh((pb) => pb.add(new BoxGeometry(0.2, 0.16, 0.06), 0xffffff, { x: -0.3, y: 0.8, z: -0.6 }), 0x5aff2a, 3));
    // crane claw arm (right)
    this.armR = pivot(b, 1.6, 3.95, 0);
    this.armR.add(partMesh((pb) => {
      pb.add(new BoxGeometry(0.8, 0.8, 0.8), INK, { y: 0 });
      pb.add(new BoxGeometry(0.62, 2.3, 0.62), YEL, { y: -1.4 });
      for (let i = 0; i < 4; i++) pb.add(new BoxGeometry(0.66, 0.14, 0.66), INK, { y: -0.6 - i * 0.5, rz: 0.3 });
      pb.add(new BoxGeometry(1.1, 0.5, 1.1), INK, { y: -2.75 });
      pb.add(new BoxGeometry(0.25, 1.3, 0.5), YEL, { x: -0.42, y: -3.4, rz: -0.35 });
      pb.add(new BoxGeometry(0.25, 1.3, 0.5), YEL, { x: 0.42, y: -3.4, rz: 0.35 });
      pb.add(new BoxGeometry(0.3, 0.4, 0.5), 0x9aa0aa, { x: -0.7, y: -4, rz: 0.5 });
      pb.add(new BoxGeometry(0.3, 0.4, 0.5), 0x9aa0aa, { x: 0.7, y: -4, rz: -0.5 });
    }));
    this.armL = pivot(b, -1.6, 3.95, 0);
    this.armL.add(partMesh((pb) => {
      pb.add(new BoxGeometry(0.75, 1.9, 0.75), COAT, { y: -0.85 });
      pb.add(new BoxGeometry(0.6, 0.6, 0.6), SKIN, { y: -2.05 });
    }));
    this.flashList = [this.torso, this.legL.children[0], this.legR.children[0], this.headG.children[0], this.armR.children[0], this.armL.children[0]];
  }

  armor() {
    return this.act === R_DIZZY ? 1.6 : 1;
  }

  endAct() {
    this.act = A_NONE;
    this.lift = 0;
  }

  enterPhase(n) {
    if (n === 2) {
      this.summon(['smuggler', 'smuggler', 'gunner']);
      this.summonT = 26;
    }
  }

  think(dt) {
    const P = this.phase, s = this.s, p = this.position;
    const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
    switch (this.act) {
      case R_CLAW:
        this._face(this.toHero, 3, dt);
        this.actT -= dt;
        this.armUp = damp(this.armUp, 1, 8, dt);
        if (this.actT <= 0) {
          const cx = p.x + fx * 3, cz = p.z + fz * 3;
          s.fx.burst(cx, p.y + 1.2, cz, 18, 9, 0.35, 0.25, 0xf2c014);
          s.fx.ring(cx, p.y + 0.2, cz, 0.5, 6, 0.3, 0xffffff, 1.5);
          s.shake.add(0.3);
          const dot = (this.dx * fx + this.dz * fz) / this.d;
          if (this.d < 6.8 && dot > 0.1 && Math.abs(this.dy) < 3) this._hitHero(16, 14);
          this.act = A_REC;
          this.actT = 0.55;
        }
        return;
      case R_THROW:
        this._face(this.toHero, 5, dt);
        this.actT -= dt;
        this.armUp = damp(this.armUp, 1.4, 8, dt);
        if (this.actT <= 0) {
          const hp = s.ctrl.pos;
          const n = P >= 3 ? 3 : 1;
          const T = Math.min(1.6, 0.6 + this.d / 22);
          for (let i = 0; i < n; i++) {
            const off = (i - (n - 1) / 2) * 4;
            const tx = hp.x + Math.cos(this.heading) * off, tz = hp.z + Math.sin(this.heading) * off;
            this._lob(p.x + fx * 1.5, p.y + 5, p.z + fz * 1.5, tx, hp.y, tz, T, 22, PROJ_ROCK, 0.9, 0x8a5a2a, 12, 3);
          }
          this.act = A_REC;
          this.actT = 0.5;
        }
        return;
      case R_SLAM:
        this.actT -= dt;
        this.lift = Math.sin(Math.min(1, 1 - this.actT / 1.0) * Math.PI) * 3.5;
        if (this.actT <= 0) {
          this.lift = 0;
          this.kit.wave(p.x, p.y, p.z, 15, 34, 12, 0xffb020);
          if (P >= 3) this.kit.wave(p.x, p.y, p.z, 9, 26, 12, 0xff6a1a);
          s.fx.burst(p.x, p.y + 0.5, p.z, 30, 10, 0.6, 0.6, 0x9a8f80, false, 6);
          s.shake.add(0.6);
          if (this.d < 4) this._hitHero(14, 14);
          this.act = A_REC;
          this.actT = 0.8;
        }
        return;
      case R_CHARGE_W:
        this._face(this.toHero, 9, dt);
        this.actT -= dt;
        if (Math.random() < dt * 30) s.fx.particle(p.x + rnd(-1, 1), p.y + 0.2, p.z + rnd(-1, 1), -fx * 3, 1, -fz * 3, 0.4, 0.5, 0.9, 0x9a8f80, false, 1);
        if (this.actT <= 0) {
          this.act = R_CHARGE;
          this.actT = 1.4;
          this.cdx = this.dx / this.d;
          this.cdz = this.dz / this.d;
          this.chargeHit = false;
          this.heading = Math.atan2(this.cdx, -this.cdz);
        }
        return;
      case R_CHARGE: {
        this.actT -= dt;
        const blocked = this._walk(dt, this.cdx, this.cdz, 22);
        const ox = p.x - this.ax, oz = p.z - this.az;
        const atEdge = ox * ox + oz * oz > (this.ar - this.radius - 0.5) ** 2;
        if (!this.chargeHit && this.d < 2.8 && Math.abs(this.dy) < 2.5) {
          this.chargeHit = true;
          this._hitHero(15, 18);
        }
        if (blocked || atEdge) {
          // smashed into a container: dizzy!
          s.fx.burst(p.x + this.cdx * 2, p.y + 2, p.z + this.cdz * 2, 26, 10, 0.5, 0.35, 0xffd23f);
          s.shake.add(0.7);
          this.word('DIZZY!', '#ffd23f');
          this.act = R_DIZZY;
          this.actT = 2.2;
        } else if (this.actT <= 0) {
          this.act = A_REC;
          this.actT = 0.6;
        }
        return;
      }
      case R_DIZZY:
        this.actT -= dt;
        if (Math.random() < dt * 8) s.fx.particle(p.x + Math.cos(this.t * 6) * 1.2, p.y + this.height + 0.4, p.z + Math.sin(this.t * 6) * 1.2, 0, 0.5, 0, 0.4, 0.3, 0.1, 0xffd23f, true);
        if (this.actT <= 0) {
          this.act = A_REC;
          this.actT = 0.3;
        }
        return;
      case A_REC:
        this.actT -= dt;
        this.armUp = damp(this.armUp, 0, 5, dt);
        if (this.actT <= 0) {
          this.act = A_NONE;
          this.cool = P >= 3 ? rnd(0.7, 1.3) : P === 2 ? rnd(1.1, 1.8) : rnd(1.4, 2.2);
        }
        return;
    }
    // choosing
    this.armUp = damp(this.armUp, 0, 5, dt);
    this.cool -= dt;
    if (P >= 2) {
      this.summonT -= dt;
      if (this.summonT <= 0 && this.minionsUp() < 2) {
        this.summon(['smuggler', 'gunner']);
        this.summonT = 26;
        this.s.missions.bossLine(this, this.def.lines.summon);
      }
    }
    if (this.d > 6) {
      this._face(this.toHero, 4, dt);
      this._walk(dt, this.dx / this.d, this.dz / this.d, P >= 3 ? 4.6 : 3.3);
    } else {
      this._face(this.toHero, 5, dt);
      this.moveAmt = damp(this.moveAmt, 0, 6, dt);
    }
    if (this.cool > 0) return;
    const n = this.atkN++;
    if (P >= 3 && this.d > 8 && n % 3 === 1) {
      this.act = R_CHARGE_W;
      this.actT = 0.9;
      this.word('ROAAR!', '#ff5a3c');
    } else if (P >= 2 && n % 3 === 2) {
      this.act = R_SLAM;
      this.actT = 1.0;
      this.kit.tele(p.x, p.y, p.z, 5, 1.0);
    } else if (this.d < 7.5) {
      this.act = R_CLAW;
      this.actT = P >= 3 ? 0.6 : 0.85;
      this.kit.tele(p.x + fx * 3, p.y, p.z + fz * 3, 3.8, this.actT);
    } else {
      this.act = R_THROW;
      this.actT = 0.75;
    }
  }

  onDefeat() {
    this.lift = 0;
  }

  pose(dt) {
    const p = this.object;
    p.rotation.y = -this.heading;
    const sw = Math.sin(this.walk) * this.moveAmt;
    this.legL.rotation.x = sw * 0.6;
    this.legR.rotation.x = -sw * 0.6;
    this.armL.rotation.x = -sw * 0.4;
    const dizzy = this.act === R_DIZZY;
    this.armR.rotation.x = -this.armUp * 1.9 + sw * 0.3;
    this.armR.rotation.z = this.act === R_CLAW ? -this.armUp * 0.4 : 0;
    this.headG.rotation.z = dizzy ? Math.sin(this.t * 8) * 0.25 : 0;
    this.body.position.y = this.lift + Math.abs(Math.cos(this.walk)) * 0.12 * this.moveAmt;
    this.body.rotation.x = this.act === R_CHARGE_W || this.act === R_CHARGE ? 0.35 : this.roarT > 0 ? -0.15 : 0;
    if (!this.alive) {
      const k = Math.min(1, this.dieT * 1.5);
      this.body.rotation.x = -k * 1.4;
      this.body.position.y = 0;
    }
    this.body.rotation.z = dizzy ? Math.sin(this.t * 5) * 0.08 : 0;
    if (dt > 0 && this.roarT > 0) this.headG.rotation.x = -0.3;
    else this.headG.rotation.x = 0;
  }
}

// ------------------------------------------------------------------ SCRAPMAW
const S_STOMP = 2, S_SMASH = 3, S_SMASH_WAIT = 4, S_LASER = 5, S_RAIN = 6;
const T_SMASH = 1, T_RAIN = 2;

export class Scrapmaw extends Boss {
  constructor(s, kit) {
    super(s, kit, BOSS_DEFS.scrapmaw);
    this.radius = 2.7;
    this.height = 8;
    this.lockHeight = 5;
    this.weight = 60;
    this.beam = null;
    this.beamA = 0;
    this.beamHitT = 0;
    this.lift = 0;
    this.armL_up = 0;
    this.armR_up = 0;
  }

  build() {
    const b = this.body;
    const YEL = 0xd8a020, GREY = 0x6b6259, DARK = 0x2b2f3a, STEEL = 0x9aa0aa, INK = 0x1a1a22;
    this.legL = pivot(b, -1.6, 3.2, 0);
    this.legR = pivot(b, 1.6, 3.2, 0);
    for (const leg of [this.legL, this.legR]) {
      leg.add(partMesh((pb) => {
        pb.add(new BoxGeometry(1.3, 1.6, 1.3), GREY, { y: -0.6 });
        pb.add(new CylinderGeometry(0.4, 0.4, 1.6, 8), STEEL, { y: -1.9 });
        pb.add(new BoxGeometry(2, 0.7, 2.6), DARK, { y: -2.85, z: -0.3 });
      }, 0.09));
    }
    this.torso = partMesh((pb) => {
      pb.add(new BoxGeometry(5.2, 3.8, 3.4), YEL, { y: 4.9 });
      for (let i = 0; i < 6; i++) pb.add(new BoxGeometry(0.5, 0.6, 3.5), INK, { x: -2.3 + i * 0.92, y: 3.25, rz: 0.6 });
      pb.add(new BoxGeometry(5.4, 0.3, 3.6), DARK, { y: 3.0 });
      pb.add(new BoxGeometry(2.6, 1.4, 0.4), INK, { y: 4.5, z: -1.75 }); // furnace mouth frame
      for (let i = 0; i < 5; i++) pb.add(new BoxGeometry(0.22, 0.5, 0.2), STEEL, { x: -1 + i * 0.5, y: 5.05, z: -1.92 }); // teeth
      pb.add(new CylinderGeometry(0.45, 0.55, 2.6, 8), DARK, { x: -1.4, y: 7.6, z: 1.2 }); // smokestacks
      pb.add(new CylinderGeometry(0.45, 0.55, 2.6, 8), DARK, { x: 1.4, y: 7.6, z: 1.2 });
      pb.add(new BoxGeometry(1.4, 1.4, 1.4), GREY, { x: -2.9, y: 6.4 }); // shoulders
      pb.add(new BoxGeometry(1.4, 1.4, 1.4), GREY, { x: 2.9, y: 6.4 });
    }, 0.09);
    b.add(this.torso);
    this.core = glowMesh((pb) => {
      pb.add(new BoxGeometry(2.2, 1.0, 0.2), 0xffffff, { y: 4.5, z: -1.8 });
      pb.add(new CylinderGeometry(0.4, 0.4, 0.2, 8), 0xffffff, { x: -1.4, y: 8.95, z: 1.2 });
      pb.add(new CylinderGeometry(0.4, 0.4, 0.2, 8), 0xffffff, { x: 1.4, y: 8.95, z: 1.2 });
    }, 0xff7a1a, 3);
    b.add(this.core);
    this.plates = partMesh((pb) => {
      pb.add(new BoxGeometry(1.4, 1.6, 0.3), STEEL, { x: -1.6, y: 5.3, z: -1.95, rz: 0.05 });
      pb.add(new BoxGeometry(1.4, 1.6, 0.3), STEEL, { x: 1.6, y: 5.3, z: -1.95, rz: -0.05 });
      pb.add(new BoxGeometry(4, 0.8, 0.3), STEEL, { y: 6.4, z: -1.95 });
      for (let i = 0; i < 6; i++) pb.add(new SphereGeometry(0.12, 6, 4), DARK, { x: -2 + i * 0.8, y: 6.4, z: -2.12 });
    }, 0.09);
    b.add(this.plates);
    this.headG = pivot(b, 0, 6.8, -0.3);
    this.headG.add(partMesh((pb) => {
      pb.add(new BoxGeometry(1.8, 1.3, 1.5), GREY, { y: 0.65 });
      pb.add(new BoxGeometry(2, 0.2, 1.7), DARK, { y: 1.35 });
      pb.add(new BoxGeometry(0.2, 0.8, 0.2), DARK, { x: 0.6, y: 1.8 });
    }, 0.09));
    this.eye = glowMesh((pb) => pb.add(new SphereGeometry(0.38, 10, 8), 0xffffff, { y: 0.7, z: -0.75 }), 0xff2a3a, 3.5);
    this.headG.add(this.eye);
    this.armL = pivot(b, -3.3, 6.2, 0);
    this.armR = pivot(b, 3.3, 6.2, 0);
    for (const arm of [this.armL, this.armR]) {
      arm.add(partMesh((pb) => {
        pb.add(new CylinderGeometry(0.45, 0.45, 2.6, 8), STEEL, { y: -1.3 });
        pb.add(new BoxGeometry(1.1, 1.4, 1.1), GREY, { y: -2.8 });
        pb.add(new BoxGeometry(2, 1.6, 2), DARK, { y: -4.1 });
        pb.add(new BoxGeometry(2.1, 0.3, 2.1), YEL, { y: -3.5 });
      }, 0.09));
    }
    this.flashList = [this.torso, this.plates, this.legL.children[0], this.legR.children[0], this.headG.children[0], this.armL.children[0], this.armR.children[0]];
  }

  onBegin() {
    this.plates.visible = true;
    this.core.scale.setScalar(1);
  }

  armor() {
    return this.phase >= 3 ? 1.35 : 0.85;
  }

  endAct() {
    this.act = A_NONE;
    this.lift = 0;
    if (this.beam) {
      this.s.fx.endBeam(this.beam);
      this.beam = null;
    }
  }

  enterPhase(n) {
    const p = this.position;
    if (n === 2) {
      this.summon(['robot', 'robot']);
      this.summonT = 24;
    }
    if (n === 3) {
      // armour flies off: the glowing core is exposed
      this.plates.visible = false;
      this.s.fx.burst(p.x, p.y + 5, p.z, 40, 14, 0.8, 0.4, 0x9aa0aa, false, 18, 4);
      this.s.fx.burst(p.x, p.y + 5, p.z, 30, 10, 0.6, 0.3, 0xff7a1a, true);
      this.word('CORE EXPOSED!', '#ff7a1a');
    }
  }

  think(dt) {
    const P = this.phase, s = this.s, p = this.position;
    if (this.beamHitT > 0) this.beamHitT -= dt;
    switch (this.act) {
      case S_STOMP:
        this.actT -= dt;
        this.lift = Math.sin(Math.min(1, 1 - this.actT / 0.9) * Math.PI);
        if (this.actT <= 0) {
          this.lift = 0;
          this.kit.wave(p.x, p.y, p.z, 13, 30, 12, 0xffb020);
          s.fx.burst(p.x, p.y + 0.5, p.z, 30, 10, 0.6, 0.7, 0x8a8f99, false, 6);
          s.shake.add(0.7);
          if (this.d < 4.5) this._hitHero(14, 16);
          this.act = A_REC;
          this.actT = 0.7;
        }
        return;
      case S_SMASH:
        this._face(this.toHero, 2.5, dt);
        this.actT -= dt;
        this.armR_up = damp(this.armR_up, 1, 6, dt);
        if (this.actT <= 0) {
          const hp = s.ctrl.pos;
          const gy = this.floorY;
          this.kit.tele(hp.x, gy, hp.z, 4.2, P >= 3 ? 0.9 : 1.15, this, T_SMASH, 18);
          if (P >= 3) {
            const hv = s.ctrl.vel;
            this.kit.tele(hp.x + hv.x * 0.9, gy, hp.z + hv.z * 0.9, 4.2, 1.25, this, T_SMASH, 18);
          }
          this.act = S_SMASH_WAIT;
          this.actT = 1.4;
        }
        return;
      case S_SMASH_WAIT:
        this.actT -= dt;
        if (this.actT <= 0) {
          this.act = A_REC;
          this.actT = 0.4;
        }
        return;
      case S_LASER: {
        this.actT -= dt;
        this.beamA += (P >= 3 ? 1.9 : 1.5) * dt;
        const dx = Math.sin(this.beamA), dz = -Math.cos(this.beamA);
        this.heading = this.beamA;
        const y = p.y + 1.1;
        const r0 = 2.8, r1 = 30;
        const ex = p.x + dx * r1, ez = p.z + dz * r1;
        if (!this.beam) this.beam = s.fx.beam(p.x + dx * r0, y, p.z + dz * r0, ex, y, ez, 0.35, 0xff2a3a, -1);
        else s.fx.setBeam(this.beam, p.x + dx * r0, y, p.z + dz * r0, ex, y, ez);
        if (Math.random() < dt * 30) s.fx.particle(ex, y, ez, rnd(-2, 2), 3, rnd(-2, 2), 0.3, 0.3, 0.05, 0xff6a3a, true, 0, 9);
        // hit: the hero is on the line and not jumping over it
        const hp = s.ctrl.pos;
        const rx = hp.x - p.x, rz = hp.z - p.z;
        const along = rx * dx + rz * dz, perp = Math.abs(rx * dz - rz * dx);
        if (this.beamHitT <= 0 && along > r0 && along < r1 && perp < 0.9 && hp.y - this.floorY < 1.5 && hp.y - this.floorY > -1) {
          if (this._hitHero(10, 8, p.x, p.z)) this.beamHitT = 0.8;
        }
        if (this.actT <= 0) {
          this.endAct();
          this.act = A_REC;
          this.actT = 0.6;
        }
        return;
      }
      case S_RAIN:
        this.actT -= dt;
        if (this.actT <= 0) {
          this.act = A_REC;
          this.actT = 0.5;
        }
        return;
      case A_REC:
        this.actT -= dt;
        this.armR_up = damp(this.armR_up, 0, 4, dt);
        this.armL_up = damp(this.armL_up, 0, 4, dt);
        if (this.actT <= 0) {
          this.act = A_NONE;
          this.cool = P >= 3 ? rnd(0.8, 1.4) : P === 2 ? rnd(1.2, 1.9) : rnd(1.5, 2.3);
        }
        return;
    }
    this.armR_up = damp(this.armR_up, 0, 4, dt);
    this.cool -= dt;
    if (P >= 2) {
      this.summonT -= dt;
      if (this.summonT <= 0 && this.minionsUp() < 2) {
        this.summon(['robot', 'robot']);
        this.summonT = 24;
        this.s.missions.bossLine(this, this.def.lines.summon);
      }
    }
    this._face(this.toHero, 1.6, dt);
    if (this.d > 15) this._walk(dt, this.dx / this.d, this.dz / this.d, 1.8);
    else this.moveAmt = damp(this.moveAmt, 0, 4, dt);
    if (this.cool > 0) return;
    const n = this.atkN++;
    if (P >= 3 && n % 3 === 1) {
      // missile rain from the smokestacks
      this.act = S_RAIN;
      this.actT = 1.6;
      const hp = s.ctrl.pos;
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : rnd(2.5, 8);
        this.kit.tele(hp.x + Math.cos(a) * r, this.floorY, hp.z + Math.sin(a) * r, 3, 1.3 + i * 0.12, this, T_RAIN, 12);
      }
      for (let i = 0; i < 6; i++) s.fx.particle(p.x + (i % 2 ? 1.4 : -1.4), p.y + 9, p.z + 1.2, rnd(-1, 1), 18, rnd(-1, 1), 0.6, 0.6, 0.2, 0xff7a1a, true, 0, -4);
    } else if (P >= 2 && n % 3 === 2) {
      this.act = S_LASER;
      this.actT = P >= 3 ? 3.2 : 3.8;
      this.beamA = this.heading - 1.3;
      this.word('LASER!', '#ff2a3a');
    } else if (n % 2 === 0 && this.d < 15) {
      this.act = S_STOMP;
      this.actT = 0.9;
      this.kit.tele(p.x, this.floorY, p.z, 5.5, 0.9);
    } else {
      this.act = S_SMASH;
      this.actT = 0.5;
    }
  }

  onTele(tag, t) {
    const s = this.s;
    if (tag === T_SMASH) {
      s.fx.burst(t.x, t.y + 0.5, t.z, 24, 10, 0.5, 0.45, 0x8a8f99, false, 8);
      s.fx.ring(t.x, t.y + 0.2, t.z, 0.5, t.r + 1, 0.4, 0xffb020, 2);
      s.shake.add(0.45);
      if (this.heroWithin(t.x, t.y, t.z, t.r, 3)) this._hitHero(t.dmg, 14, t.x, t.z);
    } else if (tag === T_RAIN) {
      s.fx.burst(t.x, t.y + 0.6, t.z, 20, 9, 0.45, 0.35, 0xff7a1a, true, 4);
      s.fx.ring(t.x, t.y + 0.2, t.z, 0.4, t.r + 0.6, 0.35, 0xff3355, 1.6);
      s.shake.add(0.2);
      if (this.heroWithin(t.x, t.y, t.z, t.r, 3)) this._hitHero(t.dmg, 9, t.x, t.z);
    }
  }

  pose() {
    this.object.rotation.y = -this.heading;
    const sw = Math.sin(this.walk) * this.moveAmt;
    this.legL.rotation.x = sw * 0.4 - (this.act === S_STOMP ? this.lift * 0.9 : 0);
    this.legR.rotation.x = -sw * 0.4;
    this.armR.rotation.x = -this.armR_up * 2.4 + sw * 0.2;
    this.armL.rotation.x = -this.armL_up * 2.4 - sw * 0.2;
    this.body.position.y = this.lift * 0.6;
    this.body.rotation.z = Math.sin(this.walk * 0.5) * 0.03 * this.moveAmt;
    const pulse = 1 + Math.sin(this.t * (this.phase >= 3 ? 10 : 4)) * (this.phase >= 3 ? 0.12 : 0.05);
    this.core.scale.set(pulse, pulse, 1);
    this.headG.rotation.x = this.roarT > 0 ? -0.35 : 0;
    if (!this.alive) {
      const k = Math.min(1, this.dieT * 0.8);
      this.body.rotation.x = k * 0.5;
      this.body.position.y = -k * 1.5;
      this.headG.rotation.x = k * 0.6;
    }
  }
}

// ------------------------------------------------------------------ King Malgrath
const M_BOLTS = 2, M_PORT = 3, M_SPIKES = 4, M_GRID = 5;
const T_SPIKE = 3;

export class Malgrath extends Boss {
  constructor(s, kit) {
    super(s, kit, BOSS_DEFS.malgrath);
    this.radius = 1.4;
    this.height = 4.6;
    this.lockHeight = 3;
    this.hover = 1.2;
    this.orbA = 0;
    this.fade = 1;
    this.portStage = 0;
    this.gridZ = 0;
    this.gridDir = 1;
    this.gridAxis = 0;
    this.gridHit = false;
    this.handUp = 0;
    this.hinted = false;
  }

  build() {
    const b = this.body;
    const ROBE = 0x2a1440, PURP = 0x4a2a7a, GOLD = 0xe8b830, CAPE = 0x6b1f3a, INK = 0x14101e;
    this.torso = partMesh((pb) => {
      pb.add(new CylinderGeometry(0.75, 1.5, 2.7, 10), ROBE, { y: 1.35 });
      pb.add(new TorusGeometry(1.45, 0.1, 4, 20), GOLD, { y: 0.1, rx: Math.PI / 2 });
      pb.add(new BoxGeometry(1.6, 1.4, 1), PURP, { y: 3.3 });
      pb.add(new BoxGeometry(0.3, 1.4, 1.05), GOLD, { y: 3.3 });
      pb.add(new BoxGeometry(1.7, 0.22, 1.1), GOLD, { y: 2.65 });
      pb.add(new SphereGeometry(0.55, 10, 8), GOLD, { x: -1, y: 3.85, sy: 0.7 });
      pb.add(new SphereGeometry(0.55, 10, 8), GOLD, { x: 1, y: 3.85, sy: 0.7 });
      pb.add(new BoxGeometry(2.4, 3.9, 0.12), CAPE, { y: 2.2, z: 0.62, rx: 0.1 });
      pb.add(new BoxGeometry(2.5, 0.35, 0.8), CAPE, { y: 4.05, z: 0.25 }); // high collar
    });
    b.add(this.torso);
    this.headG = pivot(b, 0, 4.0, 0);
    this.headG.add(partMesh((pb) => {
      pb.add(new BoxGeometry(0.85, 0.95, 0.8), INK, { y: 0.45 });
      pb.add(new BoxGeometry(0.8, 0.75, 0.12), GOLD, { y: 0.45, z: -0.42 }); // mask
      pb.add(new CylinderGeometry(0.55, 0.5, 0.3, 10), GOLD, { y: 1.05 }); // crown band
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        pb.add(new ConeGeometry(0.12, 0.6, 4), GOLD, { x: Math.sin(a) * 0.48, y: 1.45, z: -Math.cos(a) * 0.48 });
      }
    }));
    this.headG.add(glowMesh((pb) => {
      pb.add(new BoxGeometry(0.22, 0.07, 0.05), 0xffffff, { x: -0.18, y: 0.55, z: -0.49 });
      pb.add(new BoxGeometry(0.22, 0.07, 0.05), 0xffffff, { x: 0.18, y: 0.55, z: -0.49 });
      pb.add(new OctahedronGeometry(0.16, 0), 0xffffff, { y: 1.1, z: -0.55 });
    }, 0xff3df0, 3.5));
    this.armL = pivot(b, -1.05, 3.7, 0);
    this.armR = pivot(b, 1.05, 3.7, 0);
    for (const arm of [this.armL, this.armR]) {
      arm.add(partMesh((pb) => {
        pb.add(new BoxGeometry(0.5, 1.4, 0.5), PURP, { y: -0.6 });
        pb.add(new BoxGeometry(0.58, 0.5, 0.58), GOLD, { y: -1.35 });
      }));
      arm.add(glowMesh((pb) => pb.add(new SphereGeometry(0.28, 8, 6), 0xffffff, { y: -1.75 }), 0xc77dff, 3));
    }
    // orbiting shadow orbs
    this.orbs = glowMesh((pb) => {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        pb.add(new SphereGeometry(0.32, 8, 6), 0xffffff, { x: Math.cos(a) * 2.1, z: Math.sin(a) * 2.1 });
      }
    }, 0x9b4dff, 3);
    this.orbs.position.y = 2.6;
    b.add(this.orbs);
    // crown shield (while his guards stand)
    this.shield = new Mesh(new SphereGeometry(3, 18, 12), new MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false }));
    this.shield.position.y = 2.4;
    this.shield.visible = false;
    this.object.add(this.shield);
    this.flashList = [this.torso, this.headG.children[0], this.armL.children[0], this.armR.children[0]];
  }

  onBegin() {
    this.hover = 1.2;
    this.fade = 1;
    this.shield.visible = false;
    this.orbA = Math.atan2(this.position.z - this.az, this.position.x - this.ax);
    this.hinted = false;
  }

  get shielded() {
    return this.phase >= 2 && this.minionsUp() > 0;
  }

  armor() {
    if (this.shielded) {
      if (!this.hinted) {
        this.hinted = true;
        this.s.missions.hint('Knock out his guards to break the crown shield!');
      }
      return 0;
    }
    return this.act === M_PORT ? 0 : 1;
  }

  endAct() {
    this.act = A_NONE;
    this.fade = 1;
    this.kit.bar.visible = false;
  }

  enterPhase(n) {
    if (n === 2 || n === 3) {
      this.summon(n === 2 ? ['guard', 'guard', 'guard'] : ['guard', 'guard']);
      this.summonT = 30;
    }
    if (n === 3) this.hover = 3.2;
  }

  _ground(dt) {
    const p = this.position;
    p.y = damp(p.y, this.floorY + this.hover + Math.sin(this.t * 1.6) * 0.25, 4, dt || 0.016);
  }

  think(dt) {
    const P = this.phase, s = this.s, p = this.position;
    this.shield.visible = this.shielded;
    switch (this.act) {
      case M_BOLTS:
        this._face(this.toHero, 6, dt);
        this.actT -= dt;
        this.handUp = damp(this.handUp, 1, 8, dt);
        if (this.actT <= 0) {
          const n = P >= 3 ? 5 : 3;
          for (let i = 0; i < n; i++) this._shoot(p.x, p.y + 3.4, p.z, P >= 3 ? 21 : 19, P >= 3 ? 5 : 7, 0.38, 0xc77dff, (i - (n - 1) / 2) * 0.16, 0.3);
          s.fx.burst(p.x, p.y + 3.4, p.z, 10, 5, 0.3, 0.25, 0xc77dff);
          this.act = A_REC;
          this.actT = 0.45;
        }
        return;
      case M_PORT: {
        this.actT -= dt;
        if (this.portStage === 0) {
          this.fade = Math.max(0, this.actT / 0.4);
          if (this.actT <= 0) {
            s.fx.burst(p.x, p.y + 2, p.z, 24, 7, 0.5, 0.4, 0x9b4dff, true);
            // reappear across the arena, away from the hero
            const hp = s.ctrl.pos;
            const a = Math.atan2(hp.z - this.az, hp.x - this.ax) + Math.PI + rnd(-1, 1);
            const r = rnd(8, this.ar - 4);
            p.x = this.ax + Math.cos(a) * r;
            p.z = this.az + Math.sin(a) * r;
            this.orbA = a;
            s.fx.burst(p.x, p.y + 2, p.z, 24, 7, 0.5, 0.4, 0x9b4dff, true);
            this.portStage = 1;
            this.actT = 0.4;
          }
        } else {
          this.fade = 1 - Math.max(0, this.actT / 0.4);
          if (this.actT <= 0) {
            this.fade = 1;
            this.act = A_REC;
            this.actT = 0.3;
          }
        }
        return;
      }
      case M_SPIKES:
        this.actT -= dt;
        this.handUp = damp(this.handUp, 1.3, 6, dt);
        if (this.actT <= 0) {
          this.act = A_REC;
          this.actT = 0.4;
        }
        return;
      case M_GRID: {
        this.actT -= dt;
        const speed = P >= 3 ? 9 : 7;
        this.gridZ += this.gridDir * speed * dt;
        const half = this.ar + 2;
        const bar = this.kit.bar;
        const y = this.floorY + 0.9;
        if (this.gridAxis === 0) {
          bar.position.set(this.ax, y, this.az + this.gridZ);
          bar.scale.set(half * 2, 1, 1);
          bar.rotation.y = 0;
        } else {
          bar.position.set(this.ax + this.gridZ, y, this.az);
          bar.scale.set(half * 2, 1, 1);
          bar.rotation.y = Math.PI / 2;
        }
        bar.visible = true;
        const hp = s.ctrl.pos;
        const rel = this.gridAxis === 0 ? hp.z - this.az : hp.x - this.ax;
        if (!this.gridHit && Math.abs(rel - this.gridZ) < 0.7 && hp.y - this.floorY < 1.3 && hp.y - this.floorY > -1) {
          if (this._hitHero(10, 10, hp.x - (this.gridAxis === 1 ? this.gridDir : 0), hp.z - (this.gridAxis === 0 ? this.gridDir : 0))) this.gridHit = true;
        }
        if (Math.random() < dt * 20) s.fx.particle(bar.position.x + (this.gridAxis === 0 ? rnd(-half, half) : 0), y, bar.position.z + (this.gridAxis === 1 ? rnd(-half, half) : 0), 0, 1.5, 0, 0.3, 0.2, 0.05, 0xff3df0, true);
        if (Math.abs(this.gridZ) > half || this.actT <= 0) {
          bar.visible = false;
          this.act = A_REC;
          this.actT = 0.5;
        }
        return;
      }
      case A_REC:
        this.actT -= dt;
        this.handUp = damp(this.handUp, 0, 5, dt);
        if (this.actT <= 0) {
          this.act = A_NONE;
          this.cool = P >= 3 ? rnd(0.9, 1.4) : P === 2 ? rnd(1, 1.6) : rnd(1.3, 2);
        }
        return;
    }
    this.handUp = damp(this.handUp, 0, 5, dt);
    this.cool -= dt;
    // drift around the throne room, facing the hero
    this.orbA += dt * (P >= 3 ? 0.35 : 0.22);
    const r = P >= 3 ? 9 : 13;
    const tx = this.ax + Math.cos(this.orbA) * r, tz = this.az + Math.sin(this.orbA) * r;
    const mx = tx - p.x, mz = tz - p.z, md = Math.hypot(mx, mz);
    if (md > 0.5) {
      p.x += (mx / md) * Math.min(md, 4 * dt);
      p.z += (mz / md) * Math.min(md, 4 * dt);
    }
    this._face(this.toHero, 4, dt);
    if (P >= 2) {
      this.summonT -= dt;
      if (this.summonT <= 0 && this.minionsUp() === 0) {
        this.summon(['guard', 'guard']);
        this.summonT = 30;
        this.s.missions.bossLine(this, this.def.lines.summon);
      }
    }
    if (this.cool > 0) return;
    const n = this.atkN++;
    if (n % 4 === 3 || (this.d < 4 && n % 2 === 1)) {
      this.act = M_PORT;
      this.portStage = 0;
      this.actT = 0.4;
    } else if (P >= 3 && n % 3 === 1) {
      this.act = M_GRID;
      this.actT = 8;
      this.gridAxis = (this.atkN >> 1) & 1;
      this.gridDir = Math.random() < 0.5 ? 1 : -1;
      this.gridZ = -this.gridDir * (this.ar + 2);
      this.gridHit = false;
      this.word('JUMP!', '#ff3df0');
    } else if (P >= 2 && n % 3 === 2) {
      this.act = M_SPIKES;
      this.actT = 1.2;
      const hp = s.ctrl.pos, hv = s.ctrl.vel;
      const k = P >= 3 ? 4 : 3;
      for (let i = 0; i < k; i++) {
        const lead = i * 0.45;
        this.kit.tele(hp.x + hv.x * lead + rnd(-1, 1), this.floorY, hp.z + hv.z * lead + rnd(-1, 1), 3.2, 0.9 + i * 0.3, this, T_SPIKE, 13);
      }
    } else {
      this.act = M_BOLTS;
      this.actT = 0.6;
    }
  }

  onTele(tag, t) {
    if (tag !== T_SPIKE) return;
    const s = this.s;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      s.fx.particle(t.x + Math.cos(a) * 1.2, t.y, t.z + Math.sin(a) * 1.2, Math.cos(a) * 1.5, 9, Math.sin(a) * 1.5, 0.45, 0.5, 0.1, 0x9b4dff, true, 0, 12);
    }
    s.fx.burst(t.x, t.y + 0.8, t.z, 14, 7, 0.4, 0.3, 0x14101e, false, 4, 5);
    s.fx.ring(t.x, t.y + 0.15, t.z, 0.4, t.r + 0.4, 0.35, 0xc77dff, 1.5);
    if (this.heroWithin(t.x, t.y, t.z, t.r, 3)) {
      if (this._hitHero(t.dmg, 6, t.x, t.z)) s.ctrl.vel.y = Math.max(s.ctrl.vel.y, 9);
    }
  }

  onDefeat() {
    this.shield.visible = false;
    this.kit.bar.visible = false;
    this.fade = 1;
  }

  pose(dt) {
    this.object.rotation.y = -this.heading;
    this.orbs.rotation.y = this.t * 2.2;
    this.armL.rotation.x = -this.handUp * 1.8 + Math.sin(this.t * 1.6) * 0.08;
    this.armR.rotation.x = -this.handUp * 1.8 - Math.sin(this.t * 1.6) * 0.08;
    this.armL.rotation.z = -this.handUp * 0.3;
    this.armR.rotation.z = this.handUp * 0.3;
    this.headG.rotation.x = this.roarT > 0 ? -0.4 : 0;
    const f = this.fade;
    this.object.scale.set(f, f < 1 ? 0.2 + f * 0.8 : 1, f);
    if (this.shield.visible) this.shield.scale.setScalar(1 + Math.sin(this.t * 5) * 0.03);
    if (!this.alive) {
      // sinks to his knees, crown slipping
      const k = Math.min(1, this.dieT * 0.9);
      this.position.y = damp(this.position.y, this.floorY - 0.6, 3, dt || 0.016);
      this.body.rotation.x = k * 0.45;
      this.headG.rotation.z = k * 0.5;
      this.orbs.visible = k < 0.5;
    } else this.orbs.visible = true;
  }
}

// ------------------------------------------------------------------ data
export const BOSS_DEFS = {
  rustjaw: {
    name: 'Captain Rustjaw', tag: 'TERROR OF THE DOCKS', hp: 2400, color: '#ffb020', hex: 0xffb020,
    lines: {
      intro: ["So YOU'RE the one sinking my shipments!", "Let's see how you like a face full of CLAW!"],
      phase2: "All hands on deck! Get 'em, lads!",
      phase3: "Now you've made me ANGRY! Full steam ahead!",
      summon: 'Crew! Over here!',
      defeat: 'Blast it... my beautiful barrels...',
    },
  },
  scrapmaw: {
    name: 'SCRAPMAW', tag: 'THE FACTORY GIANT', hp: 3000, color: '#ff7a1a', hex: 0xff7a1a,
    lines: {
      intro: ['INTRUDER DETECTED. SIZE: SNACK.', 'SCRAPMAW WILL CRUSH. SCRAPMAW WILL RECYCLE.'],
      phase2: 'ERROR. ERROR. DEPLOYING LASER.',
      phase3: 'ARMOUR FAILING. CORE TEMPERATURE: FURIOUS.',
      summon: 'BOTS. ASSEMBLE.',
      defeat: 'SYSTEM... SHUTTING... dowwwn...',
    },
  },
  malgrath: {
    name: 'King Malgrath', tag: 'THE USURPER KING', hp: 3600, color: '#c77dff', hex: 0xc77dff,
    lines: {
      intro: ['So the little heroes climbed all the way up to my throne.', 'Kneel before King Malgrath!'],
      vexmor: 'Vexmor! You followed me from your broken world? This throne is MINE now!',
      vexmorReply: 'That throne was never yours, thief.',
      phase2: 'Guards! Shield your king!',
      phase3: 'ENOUGH! Feel the full power of the crown!',
      summon: 'Guards, to me!',
      defeat: 'My crown... my throne... NOOOO!',
      vexmorWin: 'Kneel, usurper. The throne is mine again.',
    },
  },
};

export const BOSS_CLASSES = { rustjaw: Rustjaw, scrapmaw: Scrapmaw, malgrath: Malgrath };
