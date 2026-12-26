// Traffic: cars driving the road grid on the right-hand lanes, turning at junctions on
// smooth curves, keeping their distance, stopping for heroes in the road (BEEP!) and for
// fights. A big enough hit (or a hero flying into one) hands the car to the physics
// world (see Dynamics), and it goes tumbling. Drawn instanced through the shared Crowd.
import { Matrix4, Quaternion, Vector3, Euler, Color, Sphere } from 'three';
import { BLOCK, CITY_HALF, districtAt, PLACES } from './map.js';
import { TYPES } from './dynamics.js';
import { gripGlow } from '../combat/enemies/crowd.js';

const LANE = 3;
const _m = new Matrix4();
const _w = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _e = new Euler();
const _c = new Color();
const _sph = new Sphere();
const WHEELS = [[-0.86, -0.41, -1.32], [0.86, -0.41, -1.32], [-0.86, -0.41, 1.32], [0.86, -0.41, 1.32]];
const CAPS = { low: 6, medium: 10, high: 14 };
const COLORS = [0xe8323c, 0x2f6fd8, 0xf2f2f2, 0x2a2a2e, 0x5cc04a, 0xf2c14e, 0x8a5ad8, 0xff8a3a, 0x7a8a99, 0x3ab0b0];
const KINDS = ['car', 'car', 'car', 'car', 'taxi', 'van'];
const DRIVE = 1, TURN = 2;
// what a snapshot of a car holds (the first six in this order)
const TL = ['state', 'x', 'z', 'y', 'heading', 'wheel', 'axis', 'dir', 'line', 'nextK', 's', 'speed', 'want', 't', 'dur', 'p0x', 'p0z', 'cx', 'cz', 'p2x', 'p2z', 'nAxis', 'nDir', 'nLine', 'nK', 'hp', 'lim', 'blockedT'];

export class Traffic {
  constructor({ crowd, net, dynamics, world, combat, popups }) {
    this.crowd = crowd;
    this.net = net;
    this.dyn = dynamics;
    this.world = world;
    this.combat = combat;
    this.popups = popups;
    this.cars = [];
    this.cap = CAPS.high;
    this.spawnT = 0;
    this.enabled = !!net;
    this.dangerT = 0;
    this.launched = 0;
    this._lim = 0;
    this.peds = null;
  }

  setTier(t) {
    this.cap = CAPS[t] ?? 10;
  }

  _seg(axis, i, j) {
    const L = this.net.lines;
    if (i < 0 || j < 0 || i >= L || j >= L) return false;
    return axis === 0 ? this.net.x[i * L + j] === 1 : this.net.z[i * L + j] === 1;
  }

  /** Is there road leaving junction (k along the axis, on cross line `line`) in direction dir? */
  _exit(axis, line, k, dir) {
    return dir > 0 ? (axis === 0 ? this._seg(0, k, line) : this._seg(1, line, k)) : (axis === 0 ? this._seg(0, k - 1, line) : this._seg(1, line, k - 1));
  }

  _car() {
    for (const c of this.cars) if (!c.state) return c;
    const c = {
      state: 0, type: 'car', T: null, axis: 0, dir: 1, line: 0, nextK: 0, s: 0, x: 0, z: 0, y: 0.75, heading: 0, speed: 0, want: 10,
      wheel: 0, pal: new Float32Array(9), fxFlash: 0, fxGlow: 0, t: 0, dur: 1, p0x: 0, p0z: 0, cx: 0, cz: 0, p2x: 0, p2z: 0,
      nAxis: 0, nDir: 1, nLine: 0, nK: 0, checkT: 0.1, blockedT: 0.1, beeped: false, hp: 30.5, lim: 10.5,
    };
    this.cars.push(c);
    return c;
  }

  _laneXZ(c) {
    const L = this.net.line;
    if (c.axis === 0) {
      c.x = c.s;
      c.z = L(c.line) + c.dir * LANE;
      c.heading = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    } else {
      c.z = c.s;
      c.x = L(c.line) - c.dir * LANE;
      c.heading = c.dir > 0 ? Math.PI : 0;
    }
  }

  /** Spawn a car on a road segment around (x, z). */
  _spawnNear(hp, camF) {
    const net = this.net, L = net.lines;
    for (let tries = 0; tries < 10; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 50 + Math.random() * 60;
      if (Math.cos(ang) * camF.x + Math.sin(ang) * camF.z > 0.4 && dist < 80 && tries < 7) continue;
      const x = hp.x + Math.cos(ang) * dist, z = hp.z + Math.sin(ang) * dist;
      const axis = Math.random() < 0.5 ? 0 : 1;
      const i = Math.floor((x + CITY_HALF) / BLOCK), j = Math.round((z + CITY_HALF) / BLOCK);
      const ii = Math.round((x + CITY_HALF) / BLOCK), jj = Math.floor((z + CITY_HALF) / BLOCK);
      const segA = axis === 0 ? i : jj; // segment index along the axis
      const line = axis === 0 ? j : ii; // the road's cross line
      if (!this._seg(axis, axis === 0 ? segA : line, axis === 0 ? line : segA)) continue;
      const a0 = net.line(segA) + net.half + 3, a1 = net.line(segA + 1) - net.half - 3;
      const s = a0 + Math.random() * (a1 - a0);
      const lx = axis === 0 ? s : net.line(line), lz = axis === 0 ? net.line(line) : s;
      if (Math.hypot(lx - PLACES.start.x, lz - PLACES.start.z) < 25) continue;
      if (districtAt(lx, lz) === 'park') continue;
      // keep clear of other cars
      let clear = true;
      for (const o of this.cars) if (o.state && Math.abs(o.x - lx) + Math.abs(o.z - lz) < 14) clear = false;
      if (!clear) continue;
      const c = this._car();
      c.state = DRIVE;
      c.type = KINDS[(Math.random() * KINDS.length) | 0];
      c.T = TYPES[c.type];
      c.axis = axis;
      c.dir = Math.random() < 0.5 ? 1 : -1;
      c.line = line;
      c.s = s;
      c.nextK = c.dir > 0 ? segA + 1 : segA;
      c.speed = 7;
      c.want = c.type === 'van' ? 9 : 11;
      c.hp = 30;
      c.lim = c.want;
      c.beeped = false;
      c.blockedT = 0;
      _c.setHex(c.type === 'taxi' ? 0xffc928 : COLORS[(Math.random() * COLORS.length) | 0]);
      c.pal[0] = _c.r; c.pal[1] = _c.g; c.pal[2] = _c.b;
      _c.setHex(COLORS[(Math.random() * COLORS.length) | 0]);
      c.pal[3] = _c.r; c.pal[4] = _c.g; c.pal[5] = _c.b;
      c.pal[6] = c.pal[7] = c.pal[8] = 1;
      c.y = this.world.groundHeight(lx, lz, 0.5, 2) + 0.75;
      this._laneXZ(c);
      return;
    }
  }

  /** Arrived at a junction: go straight, turn left or right on a curve. */
  _decide(c) {
    const net = this.net;
    const k = c.nextK;
    const opts = [];
    if (this._exit(c.axis, c.line, k, c.dir)) opts.push(0, 0); // straight (twice as likely)
    const other = 1 - c.axis;
    if (this._exit(other, k, c.line, 1)) opts.push(1);
    if (this._exit(other, k, c.line, -1)) opts.push(-1);
    let pick = opts.length ? opts[(Math.random() * opts.length) | 0] : 2; // 2 = U-turn
    const cxw = c.axis === 0 ? net.line(k) : net.line(c.line);
    const czw = c.axis === 0 ? net.line(c.line) : net.line(k);
    if (pick === 0) {
      c.nextK = k + c.dir;
      return;
    }
    c.state = TURN;
    c.t = 0;
    c.p0x = c.x;
    c.p0z = c.z;
    if (pick === 2) {
      c.nAxis = c.axis;
      c.nDir = -c.dir;
      c.nLine = c.line;
      c.nK = k - c.dir; // heading back where we came from
    } else {
      c.nAxis = other;
      c.nDir = pick;
      c.nLine = k;
      c.nK = c.line + pick;
    }
    // exit point: on the new lane at the junction edge
    const h = net.half;
    if (c.nAxis === 0) {
      c.p2z = czw + c.nDir * LANE;
      c.p2x = cxw + c.nDir * (pick === 2 ? -h * 0.2 : h);
      c.cx = pick === 2 ? cxw + c.dir * 2 : c.p0x;
      c.cz = pick === 2 ? czw : c.p2z;
    } else {
      c.p2x = cxw - c.nDir * LANE;
      c.p2z = czw + c.nDir * (pick === 2 ? -h * 0.2 : h);
      c.cx = pick === 2 ? cxw : c.p2x;
      c.cz = pick === 2 ? czw + c.dir * 2 : c.p0z;
    }
    if (pick !== 2) {
      // control point: where the two lanes cross
      if (c.axis === 0) { c.cx = c.p2x; c.cz = c.p0z; } else { c.cx = c.p0x; c.cz = c.p2z; }
    }
    const len = Math.hypot(c.cx - c.p0x, c.cz - c.p0z) + Math.hypot(c.p2x - c.cx, c.p2z - c.cz);
    c.dur = Math.max(0.6, len / 6);
  }

  _finishTurn(c) {
    c.state = DRIVE;
    c.axis = c.nAxis;
    c.dir = c.nDir;
    c.line = c.nLine;
    c.s = c.axis === 0 ? c.p2x : c.p2z;
    c.nextK = c.nK;
    this._laneXZ(c);
  }

  /** Slow down for something at (x, z) in this car's lane ahead. */
  _check(c, x, z, gap, fx, fz) {
    const dx = x - c.x, dz = z - c.z;
    const ahead = dx * fx + dz * fz;
    if (ahead <= 0 || ahead > 16) return;
    if (Math.abs(dx * fz - dz * fx) > 1.9) return;
    const v = Math.max(0, (ahead - gap) * 1.2);
    if (v < this._lim) this._lim = v;
  }

  /** How fast may this car go? (blocked by cars, the hero, or a fight) */
  _limit(c, hero, enemies) {
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    this._lim = c.want;
    for (let i = 0; i < this.cars.length; i++) {
      const o = this.cars[i];
      if (o === c || !o.state) continue;
      this._check(c, o.x, o.z, 6.5, fx, fz);
    }
    // people crossing
    const peds = this.peds;
    if (peds) {
      for (let i = 0; i < peds.length; i++) {
        const q = peds[i];
        if (q.active) this._check(c, q.position.x, q.position.z, 4, fx, fz);
      }
    }
    // wrecks in the road
    const recs = this.dyn.recs;
    for (let i = 0; i < recs.length; i++) if (recs[i].state === 1 && recs[i].T.car) this._check(c, recs[i].x, recs[i].z, 6.5, fx, fz);
    const hp = hero.ctrl.pos;
    if (hp.y - c.y < 3) {
      const before = this._lim;
      this._check(c, hp.x, hp.z, 4, fx, fz);
      if (this._lim < 1 && before >= 1 && !c.beeped && c.speed < 2) {
        c.beeped = true;
        this.popups.word(c.x, c.y + 1.6, c.z, 'BEEP BEEP!', '#ffd23f');
      }
    }
    // a fight nearby: everyone stops
    if (enemies) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e.aggro) continue;
        const dx = e.position.x - c.x, dz = e.position.z - c.z;
        if (dx * dx + dz * dz < 22 * 22) return 0;
      }
    }
    return this._lim;
  }

  /** Hit by a big attack or rammed: off it goes into the physics world. */
  launchCar(c, vx, vy, vz) {
    const r = this.dyn.place(c.type, c.x, c.y, c.z, c.heading, null, null);
    r.pal.set(c.pal);
    r.vx = vx; r.vy = vy; r.vz = vz;
    this.dyn.launch(r, vx, vy, vz);
    c.state = 0;
    this.launched++;
    return r;
  }

  /** A stopped car within reach (for strong heroes to pick up). */
  nearestStopped(px, py, pz, reach) {
    let best = null, bd = 1e9;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.state || c.speed > 2 || Math.abs(c.y - py - 0.7) > 2) continue;
      const d = Math.hypot(c.x - px, c.z - pz) - 1.6;
      if (d < reach && d < bd) {
        best = c;
        bd = d;
      }
    }
    return best;
  }

  clear() {
    for (const c of this.cars) c.state = 0;
  }

  /** Combat area hook. */
  area(x, y, z, rad, dmg, o) {
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.state) continue;
      const dx = c.x - x, dz = c.z - z, dy = c.y - y;
      const R = rad + 2;
      if (dx * dx + dz * dz + dy * dy > R * R) continue;
      c.hp -= o.tick ? dmg * 0.3 : dmg;
      c.blockedT = 3; // hold still: someone's fighting here
      const power = (o.kb ?? 2) + dmg * 0.25;
      if (c.hp > 0 && power < 9) continue;
      const d = Math.hypot(dx, dz) || 1;
      const sp = Math.min(24, power * 0.9);
      this.launchCar(c, (dx / d) * sp, 4 + sp * 0.35, (dz / d) * sp);
    }
  }

  /** Eclipse's SINK: cars are dragged off the road towards (x, y, z). */
  pull(x, y, z, rad) {
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.state) continue;
      const dx = x - c.x, dy = y - c.y, dz = z - c.z, d = Math.hypot(dx, dy, dz) || 1;
      if (d > rad) continue;
      const sp = Math.min(18, 3 + d * 1.4) / d;
      this.launchCar(c, dx * sp, dy * sp + 4, dz * sp);
    }
  }

  /** The hero can't walk through cars; flying into one at speed sends it rolling. */
  collideHero(ctrl, heroFast) {
    const p = ctrl.pos;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.state) continue;
      const dx = p.x - c.x, dz = p.z - c.z;
      if (dx * dx + dz * dz > 16) continue;
      if (p.y > c.y + (c.type === 'van' ? 1.05 : 0.7)) continue; // above the roof
      const s = Math.sin(c.heading), co = Math.cos(c.heading);
      // into car space (x right, z back)
      const lx = dx * co + dz * s, lz = -dx * s + dz * co;
      const hx = c.T.a + 0.4, hz = c.T.c + 0.4;
      if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) continue;
      const v = ctrl.vel;
      const sp = Math.hypot(v.x, v.z);
      if (heroFast && sp > 14) {
        const f = 0.7 * Math.min(1, 40 / sp);
        this.launchCar(c, v.x * f, 5, v.z * f);
        this.popups.word(c.x, c.y + 1.5, c.z, 'CRASH!', '#ffd23f', true);
        continue;
      }
      const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
      let nlx = 0, nlz = 0;
      if (px < pz) nlx = Math.sign(lx) * px;
      else nlz = Math.sign(lz) * pz;
      p.x += nlx * co - nlz * s;
      p.z += nlx * s + nlz * co;
    }
  }

  update(dt, hero, camF, enemies) {
    if (!this.enabled) return;
    const hp = hero.ctrl.pos;
    let n = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.state) continue;
      n++;
      const dx = c.x - hp.x, dz = c.z - hp.z;
      if (dx * dx + dz * dz > 150 * 150) {
        c.state = 0;
        continue;
      }
      c.checkT -= dt;
      if (c.checkT <= 0) {
        c.checkT = 0.1;
        c.lim = this._limit(c, hero, enemies);
        if (c.lim > 1) c.beeped = false;
      }
      if (c.blockedT > 0) {
        c.blockedT -= dt;
        c.lim = 0;
      }
      const want = c.state === TURN ? Math.min(c.lim, 6) : c.lim;
      c.speed += Math.max(-14 * dt, Math.min(5 * dt, want - c.speed));
      if (c.speed < 0) c.speed = 0;
      c.wheel += (c.speed * dt) / 0.34;
      if (c.state === DRIVE) {
        c.s += c.dir * c.speed * dt;
        this._laneXZ(c);
        const jc = this.net.line(c.nextK);
        if ((jc - c.s) * c.dir <= this.net.half) this._decide(c);
      } else {
        c.t += (c.speed * dt) / (c.dur * 6);
        const t = Math.min(1, c.t), u = 1 - t;
        c.x = u * u * c.p0x + 2 * u * t * c.cx + t * t * c.p2x;
        c.z = u * u * c.p0z + 2 * u * t * c.cz + t * t * c.p2z;
        const tx = 2 * u * (c.cx - c.p0x) + 2 * t * (c.p2x - c.cx), tz = 2 * u * (c.cz - c.p0z) + 2 * t * (c.p2z - c.cz);
        if (tx * tx + tz * tz > 1e-6) c.heading = Math.atan2(tx, -tz);
        if (t >= 1) this._finishTurn(c);
      }
    }
    this.spawnT -= dt;
    if (this.spawnT <= 0 && n < this.cap) {
      this.spawnT = 0.6;
      this._spawnNear(hp, camF);
    }
  }

  // ------------------------------------------------------------------ REWIND (see game/timeline.js)
  get tlSize() { return TL.length + 10; }
  get tlMax() { return 24; }

  tlSave(a, o) {
    const n = Math.min(this.cars.length, 24), F = TL.length;
    for (let i = 0; i < n; i++, o += F + 10) {
      const c = this.cars[i];
      for (let j = 0; j < F; j++) a[o + j] = c[TL[j]];
      a[o + F] = c.type === 'van' ? 2 : c.type === 'taxi' ? 1 : 0;
      a.set(c.pal, o + F + 1);
    }
    return n;
  }

  tlLoad(a, o, n, k, fin) {
    const F = TL.length;
    for (let i = 0; i < this.cars.length; i++, o += F + 10) {
      const c = this.cars[i];
      if (i >= n) { if (fin) c.state = 0; continue; }
      if (c.state && a[o]) {
        const dx = a[o + 1] - c.x, dz = a[o + 2] - c.z;
        if (dx * dx + dz * dz < 100) {
          c.x += dx * k; c.z += dz * k; c.y += (a[o + 3] - c.y) * k;
          let dh = (a[o + 4] - c.heading) % (Math.PI * 2);
          if (dh > Math.PI) dh -= Math.PI * 2;
          else if (dh < -Math.PI) dh += Math.PI * 2;
          c.heading += dh * k;
          c.wheel += (a[o + 5] - c.wheel) * k;
        }
      }
      if (!fin) continue;
      for (let j = 0; j < F; j++) c[TL[j]] = a[o + j];
      c.type = a[o + F] === 2 ? 'van' : a[o + F] === 1 ? 'taxi' : 'car';
      c.T = TYPES[c.type];
      for (let j = 0; j < 9; j++) c.pal[j] = a[o + F + 1 + j];
    }
  }

  render(camera, frustum) {
    const crowd = this.crowd;
    const cp = camera.position;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.state) continue;
      const dx = c.x - cp.x, dz = c.z - cp.z;
      if (dx * dx + dz * dz > 160 * 160) continue;
      _sph.center.set(c.x, c.y, c.z);
      _sph.radius = 2.6;
      if (!frustum.intersectsSphere(_sph)) continue;
      _q.setFromEuler(_e.set(0, -c.heading, 0));
      _m.compose(_p.set(c.x, c.y, c.z), _q, _s);
      c.fxGlow = gripGlow.on ? gripGlow.v : 0;
      crowd.batches[c.T.part].push(_m, c);
      for (let k = 0; k < 4; k++) {
        const wo = WHEELS[k];
        _w.makeRotationX(-c.wheel);
        _w.setPosition(wo[0], wo[1], wo[2]);
        _w.premultiply(_m);
        crowd.batches.wheel.push(_w, c);
      }
    }
  }
}
