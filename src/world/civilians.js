// Civilians: Novaport's people walking the pavements corner to corner, crossing at
// junctions, stopping to chat. They run from fights, cough in stink clouds, and cheer
// when a hero knocks a bad guy out nearby. Never hurt: heroes and enemies pass them by.
// Drawn through the shared instanced Crowd; far-away walkers think less often.
import { Group, Color, Vector3 } from 'three';
import { BLOCK, CITY_HALF, SEA_EDGE, ROAD_W, districtAt } from './map.js';
import { damp, dampAngle } from '../core/math.js';

const OFF = ROAD_W / 2 + 1.4; // pavement line distance from the road centre
const WALK = 0, IDLE = 1, FLEE = 2, CHEER = 3, COUGH = 4, TRAPPED = 5;
const HEADS = ['headHair', 'headHair', 'headLong', 'headBun', 'headHat', 'headCap'];
const TOPS = [0xe8323c, 0x2f6fd8, 0xf2c14e, 0x5cc04a, 0xff7ac8, 0x8a5ad8, 0xffffff, 0xff8a3a, 0x3ab0b0, 0x24222b, 0xb5653a];
const BOTTOMS = [0x2a3a5c, 0x24222b, 0x6b5a4a, 0x3a5a3a, 0xd9c7a3, 0x5c6370];
const HAIR = [0x24180f, 0x3b2a1a, 0x6b4a2a, 0xc9a050, 0x1a1a1a, 0x8a3a1a, 0xd0d0d0];
const SKINS = [0xf1c7a0, 0xd9a27a, 0xb57c55, 0x8d5a3b, 0x6b4128, 0xf5d6b8];
const CHEERS = ['YAY!', 'WOO!', 'THANKS!', 'HERO!', 'NICE!'];
const CAPS = { low: 12, medium: 20, high: 30 };
const _c = new Color();
const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };

const line = (k) => -CITY_HALF + k * BLOCK;
const pick = (a) => a[(Math.random() * a.length) | 0];

// what a snapshot of a person holds (the first four in this order)
const TL = ['state', 'walk', 'moveAmt', 'heading', 'speed', 't', 'idleT', 'fleeX', 'fleeZ', 'vy', 'think', 'ci', 'cj', 'sx', 'sz', 'tx', 'tz'];

class Civilian {
  constructor() {
    this.object = new Group();
    this.body = new Group();
    this.object.add(this.body);
    const b = this.body;
    const node = (p, x, y, z) => {
      const n = new Group();
      n.position.set(x, y, z);
      p.add(n);
      return n;
    };
    this.torso = node(b, 0, 0, 0);
    this.head = node(b, 0, 1.56, 0);
    this.legL = node(b, -0.12, 0.95, 0);
    this.legR = node(b, 0.12, 0.95, 0);
    this.armL = node(b, -0.31, 1.44, 0);
    this.armR = node(b, 0.31, 1.44, 0);
    this.parts = [[this.torso, 'torso'], [this.head, 'headHair'], [this.legL, 'leg'], [this.legR, 'leg'], [this.armL, 'arm'], [this.armR, 'arm']];
    this.position = this.object.position;
    this.pal = new Float32Array(9);
    this.fxFlash = 0;
    this.fxGlow = 0;
    this.active = false;
    // every field up front (stable object shape, numbers stay unboxed)
    this.state = 0; this.speed = 1.2; this.heading = 0.1; this.walk = 0.1; this.moveAmt = 0.1;
    this.t = 0.1; this.idleT = 0.1; this.fleeX = 0.1; this.fleeZ = 0.1; this.vy = 0.1; this.think = 0.1;
    this.ci = 0; this.cj = 0; this.sx = 1; this.sz = 1; this.tx = 0.1; this.tz = 0.1;
  }
}

export class Civilians {
  constructor({ crowd, world, combat, isCity }) {
    this.crowd = crowd;
    this.world = world;
    this.combat = combat;
    this.list = [];
    this.cap = CAPS.high;
    this.enabled = isCity;
    this.spawnT = 0;
    this.frame = 0;
    this.cheerT = 0;
    this.time = 0;
    this._probe = new Vector3();
  }

  clear() {
    for (const c of this.list) c.active = false;
  }

  setTier(t) {
    this.cap = CAPS[t] ?? 20;
  }

  _get() {
    for (const c of this.list) if (!c.active) return c;
    const c = new Civilian();
    this.list.push(c);
    return c;
  }

  _corner(c, i, j, sx, sz) {
    c.ci = i; c.cj = j; c.sx = sx; c.sz = sz;
    c.tx = line(i) + sx * OFF;
    c.tz = line(j) + sz * OFF;
  }

  /** Walkable spot? (not in the sea, not inside something) */
  _ok(x, z) {
    if (x < SEA_EDGE + 2 || Math.abs(x) > CITY_HALF - 6 || Math.abs(z) > CITY_HALF - 6) return false;
    if (districtAt(x, z) === 'sea') return false;
    const gy = this.world.groundHeight(x, z, 0.2, 1.5);
    this._probe.set(x, gy, z);
    return !this.world.pushOut(this._probe, 0.35, 1.7, 0.4, _push);
  }

  /** Choose the next corner to walk to (along the block mostly, sometimes across a road). */
  _next(c) {
    const { ci: i, cj: j, sx, sz } = c;
    for (let tries = 0; tries < 4; tries++) {
      const r = Math.random();
      let ni = i, nj = j, nsx = sx, nsz = sz;
      if (r < 0.38) { ni = i + sx; nsx = -sx; } // along the block (x)
      else if (r < 0.76) { nj = j + sz; nsz = -sz; } // along the block (z)
      else if (r < 0.88) nsx = -sx; // cross the street
      else nsz = -sz;
      const x = line(ni) + nsx * OFF, z = line(nj) + nsz * OFF;
      if (!this._ok(x, z)) continue;
      // path clear of buildings?
      const dx = x - c.position.x, dz = z - c.position.z;
      const L = Math.hypot(dx, dz) || 1;
      if (this.world.raycast(c.position.x, c.position.y + 0.9, c.position.z, dx / L, 0, dz / L, L, 0.2, 16) < L - 0.5) continue;
      this._corner(c, ni, nj, nsx, nsz);
      return true;
    }
    // stuck: turn around and go back
    c.idleT = 1 + Math.random() * 2;
    c.state = IDLE;
    return false;
  }

  _spawn(hp, camF) {
    for (let tries = 0; tries < 6; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 25 + Math.random() * 55;
      if (dist < 50 && Math.cos(ang) * camF.x + Math.sin(ang) * camF.z > 0.5) continue;
      const x = hp.x + Math.cos(ang) * dist, z = hp.z + Math.sin(ang) * dist;
      const i = Math.round((x + CITY_HALF) / BLOCK), j = Math.round((z + CITY_HALF) / BLOCK);
      const sx = Math.random() < 0.5 ? -1 : 1, sz = Math.random() < 0.5 ? -1 : 1;
      const cx = line(i) + sx * OFF, cz = line(j) + sz * OFF;
      if (!this._ok(cx, cz)) continue;
      const c = this._get();
      c.active = true;
      c.position.set(cx, this.world.groundHeight(cx, cz, 0.2, 1.5), cz);
      this._corner(c, i, j, sx, sz);
      if (!this._next(c)) {
        c.active = false;
        continue;
      }
      c.state = WALK;
      c.speed = 1.2 + Math.random() * 0.5;
      c.heading = Math.atan2(c.tx - cx, -(c.tz - cz));
      c.walk = Math.random() * 6;
      c.moveAmt = 0;
      c.t = 0;
      c.idleT = 0;
      c.fleeX = 0;
      c.fleeZ = 0;
      c.vy = 0;
      c.think = Math.random() * 0.5;
      this._dress(c);
      return;
    }
  }

  _dress(c) {
    c.parts[1][1] = pick(HEADS);
    const s = 0.9 + Math.random() * 0.18;
    c.object.scale.set(s, s * (0.95 + Math.random() * 0.1), s);
    _c.setHex(pick(TOPS)); c.pal[0] = _c.r; c.pal[1] = _c.g; c.pal[2] = _c.b;
    _c.setHex(c.parts[1][1] === 'headHat' || c.parts[1][1] === 'headCap' ? pick(TOPS) : pick(HAIR));
    // trousers share the secondary slot with hair/hat in the head part: use a separate tone per body
    c.pal[3] = _c.r; c.pal[4] = _c.g; c.pal[5] = _c.b;
    _c.setHex(pick(SKINS)); c.pal[6] = _c.r; c.pal[7] = _c.g; c.pal[8] = _c.b;
    if (Math.random() < 0.5) {
      _c.setHex(pick(BOTTOMS));
      c.pal[3] = _c.r; c.pal[4] = _c.g; c.pal[5] = _c.b;
    }
  }

  /**
   * Events: someone stuck waiting for rescue (a burning tower's roof, a mugging).
   * Trapped people wave for help, stay put and aren't tidied away by distance.
   */
  trap(x, y, z, heading) {
    const c = this._get();
    c.active = true;
    c.position.set(x, y, z);
    c.state = TRAPPED;
    c.heading = heading;
    c.walk = Math.random() * 6;
    c.moveAmt = 0;
    c.t = 0;
    c.vy = 0;
    c.speed = 1.4;
    c.think = 0;
    this._dress(c);
    return c;
  }

  /** Rescued (or the event ended): back to walking the streets. */
  release(c, vanish) {
    if (!c.active || c.state !== TRAPPED) return;
    if (vanish) {
      const p = c.position;
      this.combat.fx.burst(p.x, p.y + 1, p.z, 18, 4, 0.6, 0.3, 0xffe27a, true);
      c.active = false;
      return;
    }
    c.state = CHEER;
    c.t = 2;
    this._corner(c, Math.round((c.position.x + CITY_HALF) / BLOCK), Math.round((c.position.z + CITY_HALF) / BLOCK), 1, 1);
  }

  // ------------------------------------------------------------------ reactions
  /** Combat area hook: run from danger, cough in stink. */
  area(x, y, z, r, dmg, o) {
    const stink = !!o.dotT;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      if (!c.active || c.state === TRAPPED) continue;
      const dx = c.position.x - x, dz = c.position.z - z;
      const d2 = dx * dx + dz * dz;
      if (stink && d2 < (r + 2) * (r + 2)) {
        if (c.state !== COUGH) {
          c.state = COUGH;
          c.t = 2 + Math.random();
          if (Math.random() < 0.4) this.combat.popups.word(c.position.x, c.position.y + 2.1, c.position.z, Math.random() < 0.5 ? '*COUGH*' : 'EWW!', '#9dff6a');
        }
      } else if (d2 < (r + 12) * (r + 12) && c.state !== COUGH) this._flee(c, x, z, 4);
    }
  }

  _flee(c, x, z, t) {
    if (c.state !== FLEE && Math.random() < 0.12) this.combat.popups.word(c.position.x, c.position.y + 2.1, c.position.z, 'AAAH!', '#ffffff');
    c.state = FLEE;
    c.t = Math.max(c.t || 0, t + Math.random() * 2);
    c.fleeX = x;
    c.fleeZ = z;
  }

  /** An enemy was knocked out at (x, z): nearby people cheer the hero. */
  cheer(x, z, hp) {
    if (this.cheerT > 0) return;
    let said = false;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      if (!c.active || c.state === COUGH || c.state === TRAPPED) continue;
      const dx = c.position.x - hp.x, dz = c.position.z - hp.z;
      if (dx * dx + dz * dz > 35 * 35) continue;
      c.state = CHEER;
      c.t = 2 + Math.random();
      if (!said) {
        said = true;
        this.cheerT = 2;
        this.combat.popups.word(c.position.x, c.position.y + 2.2, c.position.z, pick(CHEERS), '#ffd23f');
      }
    }
  }

  // ------------------------------------------------------------------ per step
  update(dt, hero, camF, enemies) {
    if (!this.enabled) return;
    this.time += dt;
    this.frame++;
    if (this.cheerT > 0) this.cheerT -= dt;
    const hp = hero.ctrl.pos;
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      if (!c.active) continue;
      if (c.state === TRAPPED) continue; // held by an event
      n++;
      const dx = c.position.x - hp.x, dz = c.position.z - hp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 110 * 110) {
        c.active = false;
        continue;
      }
      // far away: think every 3rd step
      let cdt = dt;
      if (d2 > 60 * 60) {
        if ((this.frame + i) % 3) continue;
        cdt = dt * 3;
      }
      this._step(c, cdt, hp, d2, enemies);
    }
    this.spawnT -= dt;
    if (this.spawnT <= 0 && n < this.cap) {
      this.spawnT = 0.35;
      this._spawn(hp, camF);
    }
  }

  _step(c, dt, hp, d2, enemies) {
    const p = c.position;
    c.walk += dt * c.speed * 2.6 * (c.state === FLEE ? 1.6 : 1);
    // danger check a few times a second: fights nearby
    c.think -= dt;
    if (c.think <= 0) {
      c.think = 0.5;
      if (enemies && c.state !== FLEE) {
        for (let k = 0; k < enemies.length; k++) {
          const e = enemies[k];
          if (!e.aggro || !e.alive) continue;
          const ex = e.position.x - p.x, ez = e.position.z - p.z;
          if (ex * ex + ez * ez < 20 * 20) {
            this._flee(c, e.position.x, e.position.z, 5);
            break;
          }
        }
      }
    }
    let mx = 0, mz = 0, sp = 0;
    switch (c.state) {
      case WALK: {
        const tx = c.tx - p.x, tz = c.tz - p.z;
        const d = Math.hypot(tx, tz);
        if (d < 0.6) {
          if (Math.random() < 0.15) {
            c.state = IDLE;
            c.idleT = 2 + Math.random() * 4;
          }
          this._next(c);
          break;
        }
        mx = tx / d; mz = tz / d; sp = c.speed;
        break;
      }
      case IDLE:
        c.idleT -= dt;
        if (c.idleT <= 0) {
          c.state = WALK;
          this._next(c);
        }
        break;
      case FLEE: {
        c.t -= dt;
        const fx = p.x - c.fleeX, fz = p.z - c.fleeZ;
        const d = Math.hypot(fx, fz) || 1;
        mx = fx / d; mz = fz / d; sp = 5;
        if (c.t <= 0) {
          c.state = WALK;
          // pick a corner near where we ended up
          this._corner(c, Math.round((p.x + CITY_HALF) / BLOCK), Math.round((p.z + CITY_HALF) / BLOCK), Math.random() < 0.5 ? -1 : 1, Math.random() < 0.5 ? -1 : 1);
        }
        break;
      }
      case CHEER:
      case COUGH:
        c.t -= dt;
        if (c.state === CHEER) c.heading = dampAngle(c.heading, Math.atan2(hp.x - p.x, -(hp.z - p.z)), 6, dt);
        if (c.state === COUGH && Math.random() < dt * 3) this.combat.fx.particle(p.x, p.y + 1.6, p.z, (Math.random() - 0.5), 1, (Math.random() - 0.5), 0.6, 0.15, 0.3, 0x9dff6a, false);
        if (c.t <= 0) {
          c.state = WALK;
          this._next(c);
        }
        break;
      default:
    }
    if (sp > 0) {
      p.x += mx * sp * dt;
      p.z += mz * sp * dt;
      c.heading = dampAngle(c.heading, Math.atan2(mx, -mz), 8, dt);
    }
    // the hero walks through crowds: people step aside
    const hx = p.x - hp.x, hz = p.z - hp.z;
    const hd2 = hx * hx + hz * hz;
    if (hd2 < 0.81 && hd2 > 1e-6 && Math.abs(hp.y - p.y) < 1.8) {
      const hd = Math.sqrt(hd2);
      p.x += (hx / hd) * (0.9 - hd);
      p.z += (hz / hd) * (0.9 - hd);
    }
    this.world.pushOut(p, 0.3, 1.7, 0.45, _push);
    const gy = this.world.groundHeight(p.x, p.z, 0.2, p.y + 0.6);
    p.y = damp(p.y, gy, 20, dt);
    c.moveAmt = damp(c.moveAmt, sp > 0 ? Math.min(1, sp / 1.5) : 0, 8, dt);
  }

  // ------------------------------------------------------------------ REWIND (see game/timeline.js)
  get tlSize() { return TL.length + 4; }
  get tlMax() { return 40; }

  tlSave(a, o) {
    const n = Math.min(this.list.length, 40), F = TL.length;
    for (let i = 0; i < n; i++, o += F + 4) {
      const c = this.list[i], p = c.position;
      a[o] = c.active ? 1 : 0; a[o + 1] = p.x; a[o + 2] = p.y; a[o + 3] = p.z;
      for (let j = 0; j < F; j++) a[o + 4 + j] = c[TL[j]];
    }
    return n;
  }

  tlLoad(a, o, n, k, fin) {
    const F = TL.length;
    for (let i = 0; i < this.list.length; i++, o += F + 4) {
      const c = this.list[i], p = c.position;
      if (c.active && c.state === TRAPPED) continue; // an event is looking after them
      if (i >= n) { if (fin) c.active = false; continue; }
      if (a[o + 4] === TRAPPED) continue;
      if (c.active && a[o]) {
        const dx = a[o + 1] - p.x, dz = a[o + 3] - p.z;
        if (dx * dx + dz * dz < 36) {
          p.x += dx * k; p.y += (a[o + 2] - p.y) * k; p.z += dz * k;
          c.walk += (a[o + 5] - c.walk) * k; // legs run backwards
          c.moveAmt += (a[o + 6] - c.moveAmt) * k;
          let dh = (a[o + 7] - c.heading) % (Math.PI * 2);
          if (dh > Math.PI) dh -= Math.PI * 2;
          else if (dh < -Math.PI) dh += Math.PI * 2;
          c.heading += dh * k;
        }
      }
      if (!fin) continue;
      c.active = a[o] === 1;
      p.set(a[o + 1], a[o + 2], a[o + 3]);
      for (let j = 0; j < F; j++) c[TL[j]] = a[o + 4 + j];
    }
  }

  // ------------------------------------------------------------------ drawing
  render(dt, camera, frustum, sphere) {
    if (!this.enabled) return;
    const crowd = this.crowd;
    const cp = camera.position;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      if (!c.active) continue;
      const p = c.position;
      const dx = p.x - cp.x, dz = p.z - cp.z;
      if (dx * dx + dz * dz > 100 * 100) continue;
      sphere.center.set(p.x, p.y + 0.9, p.z);
      sphere.radius = 1.2;
      if (!frustum.intersectsSphere(sphere)) continue;
      this._pose(c, dt);
      c.object.updateMatrixWorld(true);
      const parts = c.parts;
      for (let j = 0; j < parts.length; j++) crowd.batches[parts[j][1]].push(parts[j][0].matrixWorld, c);
    }
  }

  _pose(c, dt) {
    const sw = Math.sin(c.walk) * c.moveAmt;
    c.legL.rotation.x = sw * 0.6;
    c.legR.rotation.x = -sw * 0.6;
    let ar = -sw * 0.45, al = sw * 0.45, az = 0.06, lean = 0, bob = 0;
    const t = this.time;
    if (c.state === TRAPPED) {
      ar = 2.9 + Math.sin(t * 9 + c.walk) * 0.35; // waving for help
      al = 0.3 + Math.sin(t * 5 + c.walk) * 0.2;
      az = 0.3 + Math.sin(t * 9 + c.walk) * 0.25;
      bob = Math.abs(Math.sin(t * 5 + c.walk)) * 0.08;
    } else if (c.state === FLEE) {
      ar = al = 2.6 + Math.sin(c.walk * 2) * 0.4; // arms up, panicking
      az = 0.4;
      lean = 0.15;
    } else if (c.state === CHEER) {
      ar = al = 2.9 + Math.sin(t * 14 + c.walk) * 0.25;
      az = 0.5;
      bob = Math.abs(Math.sin(t * 9 + c.walk)) * 0.25;
    } else if (c.state === COUGH) {
      ar = 1.4; al = 0.5;
      lean = 0.45 + Math.sin(t * 20) * 0.08;
    } else if (c.state === IDLE) {
      ar = 1.1 + Math.sin(t * 2 + c.walk) * 0.1; // looking at a phone
      lean = 0.05;
    }
    c.armR.rotation.x = damp(c.armR.rotation.x, ar, 12, dt);
    c.armL.rotation.x = damp(c.armL.rotation.x, al, 12, dt);
    c.armR.rotation.z = az;
    c.armL.rotation.z = -az;
    c.body.rotation.x = damp(c.body.rotation.x, -lean, 8, dt);
    c.body.position.y = bob;
    c.head.rotation.x = c.state === IDLE ? 0.35 : 0;
    c.object.rotation.y = -c.heading;
  }
}
