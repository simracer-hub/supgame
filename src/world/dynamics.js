// Physical things in the street: loose bins, barrels, cones and crates, plus cars once
// they've been knocked out of traffic. They rest asleep in the physics world until a
// hit, a hero walking into them or a throw wakes them. Anything moving fast enough
// knocks enemies over ("CRASH!"). Heroes can GRAB one (cars need a strong hero) and
// throw it where they aim. All drawn through the shared instanced Crowd.
import { Matrix4, Quaternion, Vector3, Color, Euler, Sphere } from 'three';
import { STRIDE } from '../physics/physics.js';
import { BLOCK, CITY_HALF, SEA_EDGE, ROAD_W, PLACES, districtAt } from './map.js';
import { gripGlow } from '../combat/enemies/crowd.js';

const _m = new Matrix4();
const _w = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _e = new Euler();
const _c = new Color();
const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };
const _probe = new Vector3();
const _sph = new Sphere();

export const TYPES = {
  bin: { part: 'bin', shape: 1, a: 0.44, b: 0.31, density: 0.5, mass: 1, r: 0.45, h: 0.44, dmg: 16, prim: [0x2f8f4a, 0x5c6370, 0x2f6fd8], sec: [0x24222b] },
  barrel: { part: 'barrel', shape: 1, a: 0.45, b: 0.32, density: 0.9, mass: 2, r: 0.45, h: 0.45, dmg: 20, prim: [0xd8402c, 0x2f6fd8, 0xe8a020] },
  cone: { part: 'cone', shape: 0, a: 0.22, b: 0.36, c: 0.22, density: 0.3, mass: 0.4, r: 0.3, h: 0.36, dmg: 10, prim: [0xffffff] },
  crate: { part: 'crate', shape: 0, a: 0.25, b: 0.2, c: 0.2, density: 0.6, mass: 0.8, r: 0.35, h: 0.2, dmg: 14, prim: [0xffffff] },
  car: { part: 'car', shape: 0, a: 0.95, b: 0.72, c: 2.05, density: 0.35, mass: 8, r: 2, h: 0.75, dmg: 34, car: true, prim: [0xe8323c, 0x2f6fd8, 0xf2f2f2, 0x5cc04a] },
  taxi: { part: 'taxi', shape: 0, a: 0.95, b: 0.72, c: 2.05, density: 0.35, mass: 8, r: 2, h: 0.75, dmg: 34, car: true, prim: [0xffc928] },
  rubble: { part: 'rubble', shape: 0, a: 0.55, b: 0.4, c: 0.45, density: 0.8, mass: 3, r: 0.8, h: 0.4, dmg: 22, fade: true, prim: [0x9a8f86] },
  van: { part: 'van', shape: 0, a: 0.97, b: 0.9, c: 2.2, cy: 0.15, density: 0.35, mass: 10, r: 2.2, h: 0.75, dmg: 40, car: true, prim: [0xf2f2f2, 0x2f6fd8] },
};
const LOOSE = ['bin', 'bin', 'barrel', 'cone', 'cone', 'crate'];
const WHEELS = [[-0.86, -0.41, -1.32], [0.86, -0.41, -1.32], [-0.86, -0.41, 1.32], [0.86, -0.41, 1.32]];

const FREE = 0, LIVE = 1, HELD = 2, PENDING = 3;
const CAPS = { low: 6, medium: 10, high: 14 };
const CRASH = { kb: 10, up: 5, pop: 'CRASH!' };
const BONK = { kb: 7, up: 3.5, pop: 'BONK!' };

let SEQ = 1;
const TL = 22; // numbers per object in a snapshot
const TYPE_IDS = Object.keys(TYPES);

export class Dynamics {
  constructor({ crowd, physics, combat, world, fx, isCity }) {
    this.wrecked = 0; // cars sent flying (threat level)
    this.crowd = crowd;
    this.physics = physics;
    this.combat = combat;
    this.world = world;
    this.fx = fx;
    this.isCity = isCity;
    this.recs = [];
    this.held = null;
    this.holdPos = null; // Vector3: Eclipse's GRIP floats the held thing here (else over the head)
    this.holdSpin = 0;
    this.cap = CAPS.high;
    this.spawnT = 0.5;
    this.thrown = 0;
    this.rewinding = false;
  }

  clear() {
    for (const r of this.recs) if (r.state !== FREE) this._free(r);
  }

  setTier(t) {
    this.cap = CAPS[t] ?? 10;
  }

  _rec() {
    for (const r of this.recs) if (r.state === FREE) return r;
    const r = { wreck: false, seq: 0, id: 0, type: '', T: null, state: FREE, slot: -1, x: 0, y: 0, z: 0, q: new Quaternion(), pal: new Float32Array(9), fxFlash: 0, fxGlow: 0, hurtT: 0, stillT: 0, ambient: false, hp: 0, vx: 0, vy: 0, vz: 0 };
    this.recs.push(r);
    return r;
  }

  _palette(r, prim, sec) {
    const T = r.T;
    _c.setHex(prim ?? T.prim[(Math.random() * T.prim.length) | 0]);
    r.pal[0] = _c.r; r.pal[1] = _c.g; r.pal[2] = _c.b;
    _c.setHex(sec ?? (T.sec ? T.sec[0] : 0x24222b));
    r.pal[3] = _c.r; r.pal[4] = _c.g; r.pal[5] = _c.b;
    r.pal[6] = r.pal[7] = r.pal[8] = 1;
  }

  /** Place something at rest (asleep in physics once it's running). */
  place(type, x, y, z, heading = 0, prim, sec) {
    const r = this._rec();
    r.id = SEQ++;
    r.type = type;
    r.T = TYPES[type];
    r.x = x; r.y = y; r.z = z;
    r.q.setFromEuler(_e.set(0, -heading, 0));
    r.vx = r.vy = r.vz = 0;
    r.hurtT = 0;
    r.stillT = 0;
    r.hp = r.T.car ? 30 : 0;
    r.ambient = false;
    r.wreck = false;
    this._palette(r, prim, sec);
    r.state = PENDING;
    r.slot = -1;
    this._toPhysics(r, true);
    return r;
  }

  /** Give a body to a rec (asleep or with its current velocity). */
  _toPhysics(r, sleep) {
    const ph = this.physics;
    if (!ph.ready) return false;
    const i = ph.alloc();
    if (i < 0) return false;
    const T = r.T;
    r.slot = i;
    r.state = LIVE;
    ph.spawn(i, {
      shape: T.shape, a: T.a, b: T.b, c: T.c ?? 0, cy: T.cy || 0, density: T.density, friction: 0.7, restitution: 0.2,
      p: [r.x, r.y, r.z], q: [r.q.x, r.q.y, r.q.z, r.q.w], v: [r.vx, r.vy, r.vz],
      w: sleep ? [0, 0, 0] : [(Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6],
      sleep: !!sleep, ccd: !sleep,
    });
    return true;
  }

  _free(r) {
    if (r.slot >= 0) this.physics.remove(r.slot);
    r.slot = -1;
    r.state = FREE;
    if (this.held === r) this.held = null;
  }

  /** Current position/velocity of a rec into r.x.. (from physics when known). */
  _sync(r) {
    if (r.state !== LIVE || !this.physics.known(r.slot)) return false;
    const s = this.physics.state, o = r.slot * STRIDE;
    r.x = s[o]; r.y = s[o + 1]; r.z = s[o + 2];
    r.q.set(s[o + 3], s[o + 4], s[o + 5], s[o + 6]);
    r.vx = s[o + 7]; r.vy = s[o + 8]; r.vz = s[o + 9];
    return true;
  }

  /** Launch with a velocity (thrown, punched, rammed). */
  launch(r, vx, vy, vz) {
    if (r.T.car && !r.wreck) this.wrecked++; // chaos (threat level)
    r.vx = vx; r.vy = vy; r.vz = vz;
    r.hurtT = 2.5;
    r.stillT = 0;
    r.seq = SEQ++;
    r.wreck = true;
    if (r.state === LIVE && r.slot >= 0) {
      this.physics.setVel(r.slot, vx, vy, vz);
      this.physics.impulse(r.slot, 0, 0, 0, (Math.random() - 0.5) * r.T.mass * 3, (Math.random() - 0.5) * r.T.mass * 2, (Math.random() - 0.5) * r.T.mass * 3);
    } else if (r.state === PENDING || r.state === HELD) {
      r.state = PENDING;
      this._toPhysics(r, false);
    }
  }

  /** Combat area hook: knock nearby things away from (x, z). */
  area(x, y, z, rad, dmg, o) {
    for (let i = 0; i < this.recs.length; i++) {
      const r = this.recs[i];
      if (r.state !== LIVE && r.state !== PENDING) continue;
      this._sync(r);
      const dx = r.x - x, dy = r.y - y, dz = r.z - z;
      const R = rad + r.T.r;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > R * R) continue;
      const T = r.T;
      let power = (o.kb ?? (o.tick ? 0.6 : 2 + dmg * 0.12)) + dmg * 0.25;
      if (o.tick) power *= 0.25;
      if (T.car) {
        // cars shrug off light taps, then go flying
        r.hp -= o.tick ? dmg * 0.3 : dmg;
        if (r.hp > 0 && power < 9) {
          if (r.slot >= 0) this.physics.impulse(r.slot, 0, 0, 0, 0, (Math.random() - 0.5) * 4, 0);
          continue;
        }
        power = Math.max(power, 10);
      }
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      const sp = Math.min(30, (power * 2.2) / Math.sqrt(T.mass));
      const up = Math.min(14, sp * 0.45 + (o.up ?? 1) * 0.8);
      this.launch(r, r.vx + (dx / d) * sp, Math.max(r.vy, 0) + up, r.vz + (dz / d) * sp);
    }
  }

  /** Eclipse's SINK: everything loose flies towards (x, y, z). */
  pull(x, y, z, rad) {
    for (let i = 0; i < this.recs.length; i++) {
      const r = this.recs[i];
      if (r.state !== LIVE && r.state !== PENDING) continue;
      this._sync(r);
      const dx = x - r.x, dy = y - r.y, dz = z - r.z, d = Math.hypot(dx, dy, dz) || 1;
      if (d > rad) continue;
      const sp = Math.min(20, 3 + d * 1.5) / d;
      this.launch(r, dx * sp, dy * sp + 3, dz * sp);
    }
  }

  // ------------------------------------------------------------------ grab & throw
  /** Nearest grabbable thing within reach (cars only for strong heroes). */
  nearest(px, py, pz, reach, cars) {
    let best = null, bd = 1e9;
    for (let i = 0; i < this.recs.length; i++) {
      const r = this.recs[i];
      if (r.state !== LIVE && r.state !== PENDING) continue;
      if (r.T.car && !cars) continue;
      this._sync(r);
      const dx = r.x - px, dz = r.z - pz;
      const d = Math.hypot(dx, dz) - r.T.r * (r.T.car ? 0.8 : 0.3);
      if (d < reach && d < bd && Math.abs(r.y - py - 0.5) < 2.2) {
        best = r;
        bd = d;
      }
    }
    return best;
  }

  grab(r) {
    if (r.slot >= 0) this.physics.remove(r.slot);
    r.slot = -1;
    r.state = HELD;
    r.hurtT = 0;
    this.held = r;
  }

  /** Throw the held thing along (dx, dy, dz). */
  throwHeld(dx, dy, dz, speed) {
    const r = this.held;
    if (!r) return;
    this.held = null;
    const s = r.T.car ? speed * 0.75 : speed;
    this.thrown++;
    this.launch(r, dx * s, dy * s + 4, dz * s);
  }

  /** Put the held thing down (hero knocked out / swapped). */
  dropHeld() {
    const r = this.held;
    if (!r) return;
    this.held = null;
    this.launch(r, 0, 1, 0);
    r.hurtT = 0;
  }

  // ------------------------------------------------------------------ REWIND (see game/timeline.js)
  get tlSize() { return TL; }
  get tlMax() { return 48; }

  tlSave(a, o) {
    const n = Math.min(this.recs.length, 48);
    for (let i = 0; i < n; i++, o += TL) {
      const r = this.recs[i];
      a[o] = r.state === FREE ? 0 : 1;
      if (r.state === FREE) continue;
      a[o + 1] = r.id; a[o + 2] = TYPE_IDS.indexOf(r.type);
      a[o + 3] = r.x; a[o + 4] = r.y; a[o + 5] = r.z;
      a[o + 6] = r.q.x; a[o + 7] = r.q.y; a[o + 8] = r.q.z; a[o + 9] = r.q.w;
      a[o + 10] = r.hp; a[o + 11] = r.wreck ? 1 : 0; a[o + 12] = r.ambient ? 1 : 0;
      for (let j = 0; j < 9; j++) a[o + 13 + j] = r.pal[j];
    }
    return n;
  }

  tlStart() {
    this.rewinding = true;
  }

  tlLoad(a, o, n, k, fin, inv) {
    for (let i = 0; i < this.recs.length; i++, o += TL) {
      const r = this.recs[i];
      if (r.state === HELD) continue;
      if (i >= n || !a[o]) { if (fin && r.state !== FREE) this._free(r); continue; }
      if (r.state === FREE || r.id !== a[o + 1]) {
        // it has gone since (a wreck that was cleared away): put it back
        if (!fin) continue;
        if (r.state !== FREE) this._free(r);
        r.id = a[o + 1];
        r.type = TYPE_IDS[a[o + 2]];
        r.T = TYPES[r.type];
        r.state = PENDING;
        r.slot = -1;
        r.hurtT = r.stillT = r.vx = r.vy = r.vz = 0;
        r.x = a[o + 3]; r.y = a[o + 4]; r.z = a[o + 5];
        r.q.set(a[o + 6], a[o + 7], a[o + 8], a[o + 9]);
        for (let j = 0; j < 9; j++) r.pal[j] = a[o + 13 + j];
      }
      const dx = a[o + 3] - r.x, dy = a[o + 4] - r.y, dz = a[o + 5] - r.z;
      _q.set(a[o + 6], a[o + 7], a[o + 8], a[o + 9]);
      if (dx * dx + dy * dy + dz * dz > 1e-5 || Math.abs(_q.dot(r.q)) < 0.99999) {
        if (r.slot >= 0) { this.physics.remove(r.slot); r.slot = -1; }
        r.state = PENDING; // the physics gets it back when time runs again
        r.x += dx * k; r.y += dy * k; r.z += dz * k;
        r.q.slerp(_q, k);
        r.vx = -dx * k * inv; r.vy = -dy * k * inv; r.vz = -dz * k * inv;
      } else if (r.state === PENDING) r.vx = r.vy = r.vz = 0;
      if (!fin) continue;
      r.hp = a[o + 10]; r.wreck = a[o + 11] === 1; r.ambient = a[o + 12] === 1;
      r.stillT = 0;
    }
  }

  tlEnd() {
    this.rewinding = false;
    for (const r of this.recs) {
      if (r.state !== PENDING) continue;
      const sp = Math.hypot(r.vx, r.vy, r.vz);
      if (sp > 40) { r.vx *= 40 / sp; r.vy *= 40 / sp; r.vz *= 40 / sp; }
      r.hurtT = sp > 0.5 ? 1 : 0; // still moving: it carries on
    }
  }

  // ------------------------------------------------------------------ per step
  update(dt, hero, frozen = false) {
    const hp = hero.ctrl.pos;
    const ph = this.physics;
    const targets = this.combat.targets;
    for (let i = 0; i < this.recs.length; i++) {
      const r = this.recs[i];
      if (r.state === FREE) continue;
      if (r.state === HELD) {
        if (this.holdPos) {
          // floating in Eclipse's GRIP, turning slowly
          const hp2 = this.holdPos;
          r.x += (hp2.x - r.x) * Math.min(1, dt * 10);
          r.y += (hp2.y - r.y) * Math.min(1, dt * 10);
          r.z += (hp2.z - r.z) * Math.min(1, dt * 10);
          this.holdSpin += dt;
          r.q.setFromEuler(_e.set(Math.sin(this.holdSpin * 1.3) * 0.35, this.holdSpin * 0.8, Math.sin(this.holdSpin * 0.9) * 0.25));
          continue;
        }
        // carried over the head
        const top = hero.eyeHeight + 0.45 + r.T.h;
        r.x = hp.x;
        r.y = hp.y + top;
        r.z = hp.z;
        r.q.setFromEuler(_e.set(0, -hero.ctrl.heading, 0));
        continue;
      }
      if (r.state === PENDING) {
        if (this.rewinding) continue;
        if (ph.ready) this._toPhysics(r, r.hurtT <= 0);
        continue;
      }
      if (frozen || !this._sync(r)) continue; // TIME FREEZE: hold everything where it is
      const sp2 = r.vx * r.vx + r.vy * r.vy + r.vz * r.vz;
      if (r.hurtT > 0) {
        r.hurtT -= dt;
        // fast-moving things knock over whatever they hit
        if (sp2 > 36) {
          const R = r.T.r;
          for (let k = 0; k < targets.length; k++) {
            const t = targets[k];
            if (!t.alive || t._bonk === r.seq) continue;
            const tp = t.position;
            const cy = Math.max(tp.y + t.radius, Math.min(tp.y + t.height - t.radius, r.y));
            const dx = r.x - tp.x, dy = r.y - cy, dz = r.z - tp.z;
            const rr = R + t.radius;
            if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
            t._bonk = r.seq;
            const dmg = r.T.dmg + Math.sqrt(sp2) * (r.T.car ? 1.2 : 0.6);
            this.combat.damage(t, dmg, r.T.car ? CRASH : BONK, r.x - r.vx * 0.1, r.z - r.vz * 0.1);
          }
        }
      }
      // wrecked cars and rubble fade out a while after they stop rolling
      if ((r.T.car && r.wreck) || r.T.fade) {
        if (sp2 < 0.2) r.stillT += dt;
        else r.stillT = 0;
        if (r.stillT > (r.T.fade ? 5 : 7)) {
          this.fx.burst(r.x, r.y + 0.5, r.z, 16, 3, 1, 1, 0xcccccc, false, 0, 1.5);
          this._free(r);
          continue;
        }
      }
      if (r.y < -30) this._free(r);
    }
    if (frozen) return;
    // far away: tidy up
    for (let i = 0; i < this.recs.length; i++) {
      const r = this.recs[i];
      if (r.state === FREE || r.state === HELD) continue;
      const dx = r.x - hp.x, dz = r.z - hp.z;
      if (dx * dx + dz * dz > 130 * 130) this._free(r);
    }
    if (this.isCity) this._ambient(dt, hp);
  }

  _ambient(dt, hp) {
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = 0.8;
    let n = 0;
    for (const r of this.recs) if (r.state !== FREE && r.ambient) n++;
    if (n >= this.cap) return;
    for (let tries = 0; tries < 4; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 30 + Math.random() * 50;
      let x = hp.x + Math.cos(ang) * dist, z = hp.z + Math.sin(ang) * dist;
      const side = (Math.random() < 0.5 ? -1 : 1) * (ROAD_W / 2 + 1.4);
      if (Math.random() < 0.5) x = Math.round((x + CITY_HALF) / BLOCK) * BLOCK - CITY_HALF + side;
      else z = Math.round((z + CITY_HALF) / BLOCK) * BLOCK - CITY_HALF + side;
      if (x < SEA_EDGE + 3 || Math.abs(x) > CITY_HALF - 8 || Math.abs(z) > CITY_HALF - 8) continue;
      if (districtAt(x, z) === 'sea') continue;
      if (Math.hypot(x - PLACES.start.x, z - PLACES.start.z) < 14) continue;
      const gy = this.world.groundHeight(x, z, 0.3, 2);
      _probe.set(x, gy, z);
      if (this.world.pushOut(_probe, 0.5, 1.2, 0.3, _push)) continue;
      const type = LOOSE[(Math.random() * LOOSE.length) | 0];
      const r = this.place(type, x, gy + TYPES[type].h + 0.02, z, Math.random() * 6.28);
      r.ambient = true;
      return;
    }
  }

  // ------------------------------------------------------------------ drawing
  render(camera, frustum) {
    const crowd = this.crowd;
    const cp = camera.position;
    for (let i = 0; i < this.recs.length; i++) {
      const r = this.recs[i];
      if (r.state === FREE) continue;
      this._sync(r);
      const dx = r.x - cp.x, dz = r.z - cp.z;
      if (dx * dx + dz * dz > 140 * 140) continue;
      _sph.center.set(r.x, r.y, r.z);
      _sph.radius = r.T.r + 0.5;
      if (frustum && !frustum.intersectsSphere(_sph)) continue;
      _m.compose(_p.set(r.x, r.y, r.z), r.q, _s);
      r.fxGlow = r.state === HELD && this.holdPos ? -0.7 : gripGlow.on ? gripGlow.v : 0;
      crowd.batches[r.T.part].push(_m, r);
      if (r.T.car) {
        for (let k = 0; k < 4; k++) {
          const wo = WHEELS[k];
          _w.makeTranslation(wo[0], wo[1], wo[2]);
          _w.premultiply(_m);
          crowd.batches.wheel.push(_w, r);
        }
      }
    }
  }
}
