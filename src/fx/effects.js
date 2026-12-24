// Pooled power effects. Everything is pre-allocated at load and drawn with a handful
// of InstancedMeshes (one draw call per kind), so firing powers never allocates or
// adds draw calls:
//   glow particles (sparks, light trails, glitter)   solid puffs (clouds, rocks, dust)
//   beams (lasers, solar beam)                       rings (shockwaves, ripples)
//   orbs (energy balls, black holes)                 glowing "6" and "7" digits
// Projectiles are records that move, hit the static world and end in a burst.
import {
  InstancedMesh, IcosahedronGeometry, CylinderGeometry, TorusGeometry, SphereGeometry, MeshBasicMaterial,
  Object3D, Color, Vector3, DynamicDrawUsage, InstancedBufferAttribute, Quaternion,
} from 'three';
import { toon } from '../renderer/materials.js';
import { digitGeometry } from './digits.js';
import { sfx } from '../audio/audio.js';

const _o = new Object3D();
const _c = new Color();
const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _d = new Vector3();

function glowMaterial() {
  const m = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
  return m;
}

/** Fixed-capacity instanced pool; records are compacted into instances each frame. */
class InstPool {
  constructor(geo, mat, cap, scene, makeRec) {
    this.cap = cap;
    this.mesh = new InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.instanceColor.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.recs = [];
    for (let i = 0; i < cap; i++) this.recs.push(makeRec());
    this.next = 0;
  }

  /** Get a free record (or recycle the oldest-started one). */
  get() {
    for (let k = 0; k < this.cap; k++) {
      const i = (this.next + k) % this.cap;
      if (!this.recs[i].active) {
        this.next = (i + 1) % this.cap;
        this.recs[i].active = true;
        return this.recs[i];
      }
    }
    const r = this.recs[this.next];
    this.next = (this.next + 1) % this.cap;
    return r;
  }

  begin() {
    this.n = 0;
  }

  push(px, py, pz, sx, sy, sz, quat, r, g, b) {
    _o.position.set(px, py, pz);
    if (quat) _o.quaternion.copy(quat);
    else _o.quaternion.identity();
    _o.scale.set(sx, sy, sz);
    _o.updateMatrix();
    this.mesh.setMatrixAt(this.n, _o.matrix);
    this.mesh.instanceColor.setXYZ(this.n, r, g, b);
    this.n++;
  }

  end() {
    this.mesh.count = this.n;
    if (this.n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

const particleRec = () => ({
  active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1,
  s0: 0.2, s1: 0, r: 1, g: 1, b: 1, drag: 0, grav: 0, spin: 0, rot: 0,
});
const beamRec = () => ({
  active: false, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, width: 0.2, r: 1, g: 1, b: 1, life: 0, max: 1, held: false,
});
const ringRec = () => ({
  active: false, x: 0, y: 0, z: 0, r0: 0.5, r1: 6, thick: 1, life: 0, max: 0.5, r: 1, g: 1, b: 1, vertical: false, ry: 0,
});
const projRec = () => ({
  active: false, kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.3,
  r: 1, g: 1, b: 1, grav: 0, boomerang: null, returning: false, spin: 0, end: 0, trail: 0, trailT: 0, hitWorld: true,
  dmg: 0, splash: 0, splashDmg: 0, hitOpts: null, pierce: false, trap: 0, trapDmg: 0, lastHit: null, hex: 0, edmg: 0, esplash: 0,
});

export const PROJ_ORB = 0;
export const PROJ_SIX = 1;
export const PROJ_SEVEN = 2;
export const PROJ_ROCK = 3;
export const END_NONE = 0;
export const END_SPARKS = 1;
export const END_BOOM = 2;
export const END_DIGITS = 3;
export const END_PUFF = 4;

export class Effects {
  constructor(scene, world) {
    this.frozen = false;
    this.back = false; // Eclipse's REWIND: shots fly back where they came from
    this.world = world;
    const gm = glowMaterial();
    this.glow = new InstPool(new IcosahedronGeometry(1, 0), gm, 500, scene, particleRec);
    this.solid = new InstPool(new IcosahedronGeometry(1, 0), toon(0xffffff, { instanced: true }), 320, scene, particleRec);
    const beamGeo = new CylinderGeometry(1, 1, 1, 8, 1, true);
    beamGeo.translate(0, 0.5, 0);
    this.beams = new InstPool(beamGeo, gm, 40, scene, beamRec);
    const ringGeo = new TorusGeometry(1, 0.08, 4, 40);
    ringGeo.rotateX(Math.PI / 2);
    this.rings = new InstPool(ringGeo, gm, 24, scene, ringRec);
    this.orbs = new InstPool(new SphereGeometry(1, 12, 8), gm, 64, scene, projRec);
    this.six = new InstPool(digitGeometry(6), gm, 48, scene, projRec);
    this.seven = new InstPool(digitGeometry(7), gm, 48, scene, projRec);
    this.rocks = new InstPool(new IcosahedronGeometry(1, 0), toon(0xffffff, { instanced: true }), 32, scene, projRec);
    // projectiles live in the pool matching their look
    this.projPools = [this.orbs, this.six, this.seven, this.rocks];
    this.partPools = [this.glow, this.solid];
    this.time = 0;
    this.combat = null; // set by Combat
    // First person: particles shrink away inside this radius of the eye so a puff at the
    // hero's own body never fills the screen. null = off.
    this.nearEye = null;
    this.nearRadius = 2.2;
  }

  // ------------------------------------------------------------------ spawning
  /** One particle. hex colour, glow = additive-looking unlit, else solid toon puff. */
  particle(x, y, z, vx, vy, vz, life, s0, s1, hex, glow = true, drag = 0, grav = 0, intensity = 2) {
    const p = (glow ? this.glow : this.solid).get();
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = p.max = life; p.s0 = s0; p.s1 = s1; p.drag = drag; p.grav = grav;
    _c.setHex(hex);
    const k = glow ? intensity : 1;
    p.r = _c.r * k; p.g = _c.g * k; p.b = _c.b * k;
    p.rot = Math.random() * 6; p.spin = (Math.random() - 0.5) * 6;
    return p;
  }

  /** Radial burst of particles. */
  burst(x, y, z, n, speed, life, size, hex, glow = true, grav = 0, up = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * 2 - 1;
      const h = Math.sqrt(1 - e * e);
      const s = speed * (0.4 + Math.random() * 0.6);
      this.particle(x, y, z, Math.cos(a) * h * s, e * s + up, Math.sin(a) * h * s, life * (0.6 + Math.random() * 0.4), size, 0, hex, glow, 2, grav);
    }
  }

  /** Cone of puffs/particles along direction (dx, dy, dz) (normalised). */
  cone(x, y, z, dx, dy, dz, n, speed, spread, life, s0, s1, hex, glow = false, drag = 1.5) {
    for (let i = 0; i < n; i++) {
      const s = speed * (0.6 + Math.random() * 0.4);
      const ox = (Math.random() - 0.5) * spread, oy = (Math.random() - 0.5) * spread * 0.6, oz = (Math.random() - 0.5) * spread;
      this.particle(x, y, z, (dx + ox) * s, (dy + oy) * s, (dz + oz) * s, life * (0.7 + Math.random() * 0.3), s0, s1, hex, glow, drag, 0);
    }
  }

  /** Beam from a to b. life < 0: held (call setBeam each frame, release with endBeam). */
  beam(ax, ay, az, bx, by, bz, width, hex, life = 0.12, intensity = 3) {
    const r = this.beams.get();
    r.ax = ax; r.ay = ay; r.az = az; r.bx = bx; r.by = by; r.bz = bz;
    r.width = width; r.life = r.max = Math.abs(life); r.held = life < 0;
    if (this.sound) sfx('zap', ax, ay, az, r.held ? 0.8 : 0.55);
    _c.setHex(hex);
    r.r = _c.r * intensity; r.g = _c.g * intensity; r.b = _c.b * intensity;
    return r;
  }

  setBeam(r, ax, ay, az, bx, by, bz) {
    r.ax = ax; r.ay = ay; r.az = az; r.bx = bx; r.by = by; r.bz = bz;
    r.life = r.max;
  }

  endBeam(r) {
    if (r) r.held = false;
  }

  /** Expanding ring (shockwave). */
  ring(x, y, z, r0, r1, life, hex, thick = 1, intensity = 2.5, vertical = false, ry = 0) {
    const g = this.rings.get();
    g.x = x; g.y = y; g.z = z; g.r0 = r0; g.r1 = r1; g.life = g.max = life; g.thick = thick;
    g.vertical = vertical; g.ry = ry;
    if (this.sound && r1 >= 9) sfx('whump', x, y, z, Math.min(1, r1 / 25));
    _c.setHex(hex);
    g.r = _c.r * intensity; g.g = _c.g * intensity; g.b = _c.b * intensity;
    return g;
  }

  /** Projectile. kind: PROJ_*. boomerang: Vector3 to return to (the thrower's live position). */
  projectile(kind, x, y, z, vx, vy, vz, size, hex, life = 2, opts = {}) {
    const p = this.projPools[kind].get();
    p.kind = kind; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size; p.life = p.max = life; p.grav = opts.grav || 0;
    p.boomerang = opts.boomerang || null; p.returning = false; p.spin = opts.spin ?? 8;
    p.end = opts.end ?? END_SPARKS; p.trail = opts.trail || 0; p.trailT = 0;
    p.hitWorld = opts.hitWorld !== false;
    // combat: damage on contact (+ optional splash when it bursts), pierce = keep flying
    p.dmg = opts.dmg || 0;
    p.splash = opts.splash || 0;
    p.splashDmg = opts.splashDmg ?? p.dmg * 0.6;
    p.hitOpts = opts.hit || null;
    p.pierce = !!opts.pierce;
    p.trap = opts.trap || 0;
    p.trapDmg = opts.trapDmg || 0;
    p.lastHit = null;
    // enemy shots: hurt the hero instead of targets (+ optional splash on landing)
    p.edmg = opts.edmg || 0;
    p.esplash = opts.esplash || 0;
    if (this.sound && opts.end !== END_NONE) sfx(p.edmg ? 'epew' : kind === PROJ_ROCK ? 'throw' : 'pew', x, y, z, 0.8);
    _c.setHex(hex);
    const k = kind === PROJ_ROCK ? 1 : opts.intensity ?? 2.5;
    p.r = _c.r * k; p.g = _c.g * k; p.b = _c.b * k;
    p.hex = hex;
    return p;
  }

  _endProjectile(p) {
    p.active = false;
    if (p.splash > 0 && this.combat) this.combat.projectileSplash(p);
    if (p.esplash > 0 && this.combat) this.combat.enemySplash(p);
    switch (p.end) {
      case END_SPARKS: this.burst(p.x, p.y, p.z, 10, 8, 0.35, 0.12, p.hex); break;
      case END_BOOM:
        if (this.sound) sfx('boom', p.x, p.y, p.z, 0.9);
        this.burst(p.x, p.y, p.z, 26, 14, 0.6, 0.3, p.hex, true, -6);
        this.burst(p.x, p.y, p.z, 10, 5, 0.9, 0.8, 0x555555, false, 0, 2);
        this.ring(p.x, p.y, p.z, 0.5, 6, 0.4, p.hex);
        break;
      case END_DIGITS:
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * 6.28;
          this.projectile(i & 1 ? PROJ_SIX : PROJ_SEVEN, p.x, p.y, p.z, Math.cos(a) * 9, 4 + Math.random() * 6, Math.sin(a) * 9, 0.35, 0xff8a1f, 0.8, { grav: 18, end: END_NONE, hitWorld: false });
        }
        this.ring(p.x, p.y, p.z, 0.5, 7, 0.4, 0xff8a1f);
        break;
      case END_PUFF: this.burst(p.x, p.y, p.z, 8, 3, 0.8, 0.6, p.hex, false, 0, 1); break;
      default:
    }
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    this.time += dt;
    const w = this.world;
    // particles
    for (let pi = 0; pi < 2; pi++) {
      const pool = this.partPools[pi];
      pool.begin();
      const recs = pool.recs;
      for (let i = 0; i < recs.length; i++) {
        const p = recs[i];
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) { p.active = false; continue; }
        const dr = Math.exp(-p.drag * dt);
        p.vx *= dr; p.vy = p.vy * dr - p.grav * dt; p.vz *= dr;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rot += p.spin * dt;
        const t = 1 - p.life / p.max;
        let s = p.s0 + (p.s1 - p.s0) * t;
        const ne = this.nearEye;
        if (ne) {
          const ex = p.x - ne.x, ey = p.y - ne.y, ez = p.z - ne.z;
          const d2 = ex * ex + ey * ey + ez * ez;
          const R = this.nearRadius + s;
          if (d2 < R * R) {
            const k = Math.max(0, (Math.sqrt(d2) - s * 0.5) / R);
            s *= k * k;
          }
        }
        _q.setFromAxisAngle(_up, p.rot);
        pool.push(p.x, p.y, p.z, s, s, s, _q, p.r, p.g, p.b);
      }
      pool.end();
    }
    // beams
    const bp = this.beams;
    bp.begin();
    for (let i = 0; i < bp.recs.length; i++) {
      const r = bp.recs[i];
      if (!r.active) continue;
      if (!r.held) {
        r.life -= dt;
        if (r.life <= 0) { r.active = false; continue; }
      }
      _d.set(r.bx - r.ax, r.by - r.ay, r.bz - r.az);
      let len = _d.length();
      if (len < 0.01) continue;
      _d.multiplyScalar(1 / len);
      let ax = r.ax, ay = r.ay, az = r.az;
      const ne = this.nearEye;
      if (ne) {
        // first person: start the beam a little ahead of the eye (eye lasers, chest beams)
        const along = (ne.x - ax) * _d.x + (ne.y - ay) * _d.y + (ne.z - az) * _d.z;
        const ex = ax + _d.x * along - ne.x, ey = ay + _d.y * along - ne.y, ez = az + _d.z * along - ne.z;
        const side2 = ex * ex + ey * ey + ez * ez;
        if (side2 < 1) {
          const push = Math.min(len - 0.05, Math.max(0, along + 1.4 * (1 - Math.sqrt(side2))));
          ax += _d.x * push; ay += _d.y * push; az += _d.z * push;
          len -= push;
        }
      }
      _q.setFromUnitVectors(_up, _d);
      const fade = r.held ? 1 : r.life / r.max;
      const wv = r.width * (0.75 + 0.25 * Math.sin(this.time * 40)) * (0.4 + 0.6 * fade);
      bp.push(ax, ay, az, wv, len, wv, _q, r.r, r.g, r.b);
    }
    bp.end();
    // rings
    const rp = this.rings;
    rp.begin();
    for (let i = 0; i < rp.recs.length; i++) {
      const g = rp.recs[i];
      if (!g.active) continue;
      g.life -= dt;
      if (g.life <= 0) { g.active = false; continue; }
      const t = 1 - g.life / g.max;
      const e = 1 - (1 - t) * (1 - t);
      const rad = g.r0 + (g.r1 - g.r0) * e;
      const f = 1 - t;
      if (g.vertical) {
        _q.setFromAxisAngle(_up, g.ry);
        _q.multiply(_qx90);
      } else _q.identity();
      rp.push(g.x, g.y, g.z, rad, g.thick * (0.4 + f) * Math.max(1, rad * 0.15), rad, _q, g.r * f, g.g * f, g.b * f);
    }
    rp.end();
    // projectiles
    for (let pi = 0; pi < 4; pi++) {
      const pool = this.projPools[pi];
      pool.begin();
      for (let i = 0; i < pool.recs.length; i++) {
        const p = pool.recs[i];
        if (!p.active) continue;
        if (this.frozen) {
          // Eclipse's TIME FREEZE: shots hang in the air until time starts again
          if (this.back) {
            const b = dt * 2;
            p.x -= p.vx * b; p.y -= p.vy * b; p.z -= p.vz * b;
            p.vy += p.grav * b;
            p.life += b;
            if (p.life >= p.max) { p.active = false; continue; }
          }
          _q.setFromAxisAngle(_up, p.x * 3);
          pool.push(p.x, p.y, p.z, p.size, p.size, p.size, _q, p.r, p.g, p.b);
          continue;
        }
        p.life -= dt;
        if (p.boomerang) {
          // fly out, then home back to the thrower and vanish on arrival
          if (!p.returning && p.life < p.max * 0.5) p.returning = true;
          if (p.returning) {
            const b = p.boomerang;
            _d.set(b.x - p.x, b.y + 1.2 - p.y, b.z - p.z);
            const dl = _d.length();
            if (dl < 1.2) { p.active = false; continue; }
            const sp = Math.max(18, Math.hypot(p.vx, p.vy, p.vz));
            const k = Math.min(1, dt * 7);
            p.vx += (_d.x / dl * sp - p.vx) * k;
            p.vy += (_d.y / dl * sp - p.vy) * k;
            p.vz += (_d.z / dl * sp - p.vz) * k;
            if (p.life < -2) { p.active = false; continue; }
          }
        } else if (p.life <= 0) { this._endProjectile(p); continue; }
        p.vy -= p.grav * dt;
        const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
        if (p.hitWorld) {
          const dx = nx - p.x, dy = ny - p.y, dz = nz - p.z;
          const len = Math.hypot(dx, dy, dz);
          if (len > 0) {
            const hit = w.raycast(p.x, p.y, p.z, dx / len, dy / len, dz / len, len, 0, 16);
            if (hit < len || ny < w.groundHeight(nx, nz, 0, ny + 0.5)) {
              if (p.boomerang && !p.returning) {
                p.returning = true;
              } else {
                p.x += (dx / len) * Math.min(hit, len);
                p.y += (dy / len) * Math.min(hit, len);
                p.z += (dz / len) * Math.min(hit, len);
                this._endProjectile(p);
                continue;
              }
            }
          }
        }
        const ox = p.x, oy = p.y, oz = p.z;
        p.x = nx; p.y = ny; p.z = nz;
        if (p.edmg > 0 && this.combat && this.combat.enemyProjectileHit(p, ox, oy, oz)) {
          this._endProjectile(p);
          continue;
        }
        if ((p.dmg > 0 || p.trap) && this.combat && this.combat.projectileHit(p, ox, oy, oz)) {
          if (p.trap) p.active = false;
          else this._endProjectile(p);
          continue;
        }
        if (p.trail) {
          p.trailT -= dt;
          if (p.trailT <= 0) {
            p.trailT = 0.03;
            this.particle(p.x, p.y, p.z, 0, 0, 0, 0.3, p.size * 0.6, 0, p.hex, true);
          }
        }
        _q.setFromAxisAngle(_up, this.time * p.spin);
        pool.push(p.x, p.y, p.z, p.size, p.size, p.size, _q, p.r, p.g, p.b);
      }
      pool.end();
    }
  }

  /** Anything at all to draw? (debug) */
  get liveCount() {
    return this.glow.mesh.count + this.solid.mesh.count + this.beams.mesh.count + this.rings.mesh.count + this.orbs.mesh.count + this.six.mesh.count + this.seven.mesh.count + this.rocks.mesh.count;
  }

  /** Show one of everything (shader warm-up during loading). */
  warm(x, y, z) {
    this.particle(x, y, z, 0, 0, 0, 0.05, 0.1, 0.1, 0xffffff, true);
    this.particle(x, y, z, 0, 0, 0, 0.05, 0.1, 0.1, 0xffffff, false);
    this.beam(x, y, z, x, y + 1, z, 0.1, 0xffffff, 0.05);
    this.ring(x, y, z, 0.1, 0.2, 0.05, 0xffffff);
    for (let k = 0; k < 4; k++) this.projectile(k, x, y, z, 0, 0, 0, 0.1, 0xffffff, 0.05, { end: END_NONE, hitWorld: false });
  }
}

const _qx90 = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
