// The Novaport Loop: an elevated train line on pillars above the main roads, looping
// round downtown, Old Town, the industrial zone and the edge of the park, with a
// station platform (and a ramp up to it) behind the train station. The train stops at
// the platform each lap. Heroes can land on its roof and ride it round the city: the
// controller treats the roof as ground (extraGround) and the session carries the hero
// along each step (carry). Per-frame work is allocation-free.
import { BoxGeometry, CylinderGeometry, InstancedMesh, Object3D } from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline } from '../renderer/materials.js';
import { FLAG_SOLID, FLAG_CLIMBABLE, RAMP_NX } from '../physics/staticCollide.js';

export const DECK = 14; // top of the track deck
const ROOF = DECK + 3.75; // top of the carriages
const CORNERS = [[-320, -256], [448, -256], [448, 256], [-320, 256]];
const RADIUS = 14;
const CARS = 4;
const CAR_LEN = 12;
const GAP = 1.2;
const SPEED = 18;
export const STATION = { x: 32, z: 256 }; // platform on the south side, behind the station
const STOP_T = 5;

// ------------------------------------------------------------------ the path
/** Dense polyline (1 m steps) round the rounded rectangle; px/pz/ph + cumulative length. */
function buildPath() {
  const pts = [];
  const n = CORNERS.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = CORNERS[i];
    const [bx, bz] = CORNERS[(i + 1) % n];
    const [cx, cz] = CORNERS[(i + 2) % n];
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    const d1x = (bx - ax) / l1, d1z = (bz - az) / l1, d2x = (cx - bx) / l2, d2z = (cz - bz) / l2;
    // straight from a+R to b-R
    const sx = ax + d1x * RADIUS, sz = az + d1z * RADIUS, ex = bx - d1x * RADIUS, ez = bz - d1z * RADIUS;
    const L = Math.hypot(ex - sx, ez - sz);
    for (let s = 0; s < L; s += 1) pts.push(sx + d1x * s, sz + d1z * s);
    // quarter arc round b
    const ox = ex + d2x * RADIUS, oz = ez + d2z * RADIUS; // arc centre
    const a0 = Math.atan2(ez - oz, ex - ox);
    const cross = d1x * d2z - d1z * d2x;
    const steps = Math.ceil((Math.PI / 2) * RADIUS);
    for (let k = 0; k < steps; k++) {
      const a = a0 + (cross > 0 ? 1 : -1) * (k / steps) * (Math.PI / 2);
      pts.push(ox + Math.cos(a) * RADIUS, oz + Math.sin(a) * RADIUS);
    }
  }
  const N = pts.length / 2;
  const P = new Float32Array(N * 3); // x, z, heading
  let len = 0;
  for (let i = 0; i < N; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    const j = (i + 1) % N;
    const nx = pts[j * 2], nz = pts[j * 2 + 1];
    P[i * 3] = x;
    P[i * 3 + 1] = z;
    P[i * 3 + 2] = Math.atan2(nx - x, -(nz - z));
    len += Math.hypot(nx - x, nz - z);
  }
  return { P, N, len };
}
export const PATH = buildPath();

const _pt = { x: 0, z: 0, h: 0 };
/** Position + heading at distance s along the loop (wraps). */
export function pathAt(s, out = _pt) {
  const { P, N, len } = PATH;
  s = ((s % len) + len) % len;
  const f = (s / len) * N;
  const i = Math.floor(f) % N, j = (i + 1) % N, k = f - Math.floor(f);
  out.x = P[i * 3] + (P[j * 3] - P[i * 3]) * k;
  out.z = P[i * 3 + 1] + (P[j * 3 + 1] - P[i * 3 + 1]) * k;
  let dh = P[j * 3 + 2] - P[i * 3 + 2];
  if (dh > Math.PI) dh -= Math.PI * 2;
  else if (dh < -Math.PI) dh += Math.PI * 2;
  out.h = P[i * 3 + 2] + dh * k;
  return out;
}

function stationS() {
  const { P, N, len } = PATH;
  let best = 0, bd = 1e9;
  for (let i = 0; i < N; i++) {
    const d = Math.hypot(P[i * 3] - STATION.x, P[i * 3 + 1] - STATION.z);
    if (d < bd) { bd = d; best = i; }
  }
  return (best / N) * len;
}

// ------------------------------------------------------------------ static track
/** Pillars, deck, rails, the station platform and its ramp (called by the city build). */
export function buildTrainLine(city, lm) {
  const W = city.world;
  const { P, N } = PATH;
  // deck + rails as short straight pieces (8 m) that follow the path, corners included
  const STEP = 8;
  for (let i = 0; i < N; i += STEP) {
    const j = (i + STEP) % N;
    const x0 = P[i * 3], z0 = P[i * 3 + 1], x1 = P[j * 3], z1 = P[j * 3 + 1];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const L = Math.hypot(x1 - x0, z1 - z0) + 0.3;
    const ry = -Math.atan2(x1 - x0, -(z1 - z0));
    lm.part(new BoxGeometry(4.4, 0.7, L), 0x8d939c, { x: cx, y: DECK - 0.35, z: cz, ry });
    lm.part(new BoxGeometry(0.16, 0.2, L), 0x5c6370, { x: cx + Math.cos(ry) * 0.75, y: DECK + 0.1, z: cz - Math.sin(ry) * 0.75, ry });
    lm.part(new BoxGeometry(0.16, 0.2, L), 0x5c6370, { x: cx - Math.cos(ry) * 0.75, y: DECK + 0.1, z: cz + Math.sin(ry) * 0.75, ry });
    // collision (axis-aligned box round the piece: good on the straights, close enough on the bends)
    const hw = 2.2;
    W.addBox(Math.min(x0, x1) - hw * Math.abs(Math.cos(ry)) - 0.1, DECK - 0.7, Math.min(z0, z1) - hw * Math.abs(Math.sin(ry)) - 0.1,
      Math.max(x0, x1) + hw * Math.abs(Math.cos(ry)) + 0.1, DECK, Math.max(z0, z1) + hw * Math.abs(Math.sin(ry)) + 0.1, FLAG_SOLID);
  }
  // pillars every 32 m (climbable)
  for (let i = 0; i < N; i += 32) {
    const x = P[i * 3], z = P[i * 3 + 1];
    lm.part(new CylinderGeometry(0.55, 0.7, DECK - 0.7, 8), 0xb9bec7, { x, y: (DECK - 0.7) / 2, z });
    lm.part(new BoxGeometry(2.6, 0.6, 1.4), 0xb9bec7, { x, y: DECK - 1, z, ry: -P[i * 3 + 2] + Math.PI / 2 });
    W.addBox(x - 0.6, 0, z - 0.6, x + 0.6, DECK - 0.7, z + 0.6, FLAG_SOLID | FLAG_CLIMBABLE);
  }
  // station platform beside the track, with a canopy, and a ramp down to the pavement
  const s = STATION;
  const pz0 = s.z + 2.2, pz1 = s.z + 5.6;
  city.box(s.x - 22, DECK - 0.7, pz0, s.x + 22, DECK, pz1, 'plain', 0xd9dde3, { roof: 0xe8e2d0 });
  for (const dx of [-18, -6, 6, 18]) {
    lm.part(new BoxGeometry(0.3, 3.4, 0.3), 0x2f6fd8, { x: s.x + dx, y: DECK + 1.7, z: pz1 - 0.4 });
  }
  lm.part(new BoxGeometry(44, 0.3, 3.8), 0x2f6fd8, { x: s.x, y: DECK + 3.5, z: (pz0 + pz1) / 2 + 0.2 });
  lm.glowPart(new BoxGeometry(10, 1.2, 0.1), 0xffd23f, { x: s.x, y: DECK + 2.7, z: pz1 - 0.2 });
  // a landing at the east end, then a ramp along the pavement (clear of the traffic
  // lanes) rising towards -x from street level up to the landing
  const qz0 = pz1, qz1 = pz1 + 3.6;
  city.box(s.x + 17, DECK - 0.7, qz0, s.x + 22, DECK, qz1, 'plain', 0xd9dde3, { roof: 0xe8e2d0 });
  const rx0 = s.x + 22, rx1 = s.x + 22 + 38;
  W.addRamp(rx0, 0, qz0, rx1, DECK, qz1, RAMP_NX);
  const rl = rx1 - rx0;
  lm.part(new BoxGeometry(rl, 0.35, qz1 - qz0), 0xd9dde3, {
    x: (rx0 + rx1) / 2, y: DECK / 2, z: (qz0 + qz1) / 2, rz: -Math.atan2(DECK, rl), sx: Math.hypot(rl, DECK) / rl,
  });
  for (let k = 1; k < 4; k++) {
    const x = rx1 - (rl * k) / 4;
    const h = (DECK * k) / 4;
    lm.part(new BoxGeometry(0.4, h, 0.4), 0xb9bec7, { x, y: h / 2, z: (qz0 + qz1) / 2 });
  }
}

// ------------------------------------------------------------------ the train
function carGeo() {
  const p = new PartBuilder();
  const L = CAR_LEN;
  p.add(new BoxGeometry(3.1, 2.9, L), 0xf2f2f2, { y: 0.55 + 1.45 });
  p.add(new BoxGeometry(3.14, 0.5, L + 0.04), 0x2f6fd8, { y: 0.55 + 0.6 });
  p.add(new BoxGeometry(3.16, 0.9, L - 1.2), 0x1b2a40, { y: 0.55 + 2.0 }); // windows
  p.add(new BoxGeometry(2.7, 0.3, L - 0.6), 0xd9dde3, { y: 0.55 + 3.05 }); // roof
  p.add(new BoxGeometry(2.2, 0.5, 1.4), 0x30343d, { y: 0.3, z: L / 2 - 2 });
  p.add(new BoxGeometry(2.2, 0.5, 1.4), 0x30343d, { y: 0.3, z: -L / 2 + 2 });
  p.add(new BoxGeometry(1.2, 0.14, 0.5), 0xffc928, { y: 0.55 + 3.25, z: 2 }); // roof vents
  p.add(new BoxGeometry(1.2, 0.14, 0.5), 0xffc928, { y: 0.55 + 3.25, z: -2 });
  return p.build();
}

const _o = new Object3D();

export class Train {
  constructor(scene) {
    const g = carGeo();
    this.mesh = new InstancedMesh(g, toon(0xffffff, { vertexColors: true, instanced: true }), CARS);
    this.line = new InstancedMesh(g, outline(0.06, 0x111018, null, true), CARS);
    for (const m of [this.mesh, this.line]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      scene.add(m);
    }
    this.mesh.castShadow = true;
    this.sStation = stationS();
    this.s = this.sStation + 40; // set off from just past the station
    this.v = SPEED;
    this.wait = 0;
    // per car: centre, heading, forward, and this step's movement (for carrying riders)
    this.cars = [];
    for (let i = 0; i < CARS; i++) this.cars.push({ x: 0, z: 0, h: 0, fx: 0, fz: -1, dx: 0, dz: 0, dh: 0 });
    this._place(true);
  }

  /** Front-of-train distance to the station stop (positive = still ahead). */
  _toStation() {
    const len = PATH.len;
    let d = (this.sStation - this.s) % len;
    if (d < 0) d += len;
    return d;
  }

  update(dt) {
    if (this.wait > 0) {
      this.wait -= dt;
      this.v = 0;
    } else {
      const d = this._toStation();
      const brake = Math.sqrt(2 * 2.6 * Math.max(0, d)) + 0.4;
      const target = Math.min(SPEED, brake);
      this.v += Math.max(-6 * dt, Math.min(2.5 * dt, target - this.v));
      if (d < 0.4 && d >= 0) {
        this.s = this.sStation + 0.5;
        this.v = 0;
        this.wait = STOP_T;
      }
    }
    this.s += this.v * dt;
    this._place(false);
  }

  _place(first) {
    for (let i = 0; i < CARS; i++) {
      const c = this.cars[i];
      const p = pathAt(this.s - i * (CAR_LEN + GAP) - CAR_LEN / 2);
      if (first) { c.x = p.x; c.z = p.z; c.h = p.h; }
      c.dx = p.x - c.x;
      c.dz = p.z - c.z;
      let dh = p.h - c.h;
      if (dh > Math.PI) dh -= Math.PI * 2;
      else if (dh < -Math.PI) dh += Math.PI * 2;
      c.dh = dh;
      c.x = p.x; c.z = p.z; c.h = p.h;
      c.fx = Math.sin(p.h); c.fz = -Math.cos(p.h);
      _o.position.set(p.x, DECK, p.z);
      _o.rotation.set(0, -p.h, 0);
      _o.updateMatrix();
      this.mesh.setMatrixAt(i, _o.matrix);
      this.line.setMatrixAt(i, _o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.line.instanceMatrix.needsUpdate = true;
  }

  _carAt(x, z) {
    for (let i = 0; i < CARS; i++) {
      const c = this.cars[i];
      const ox = x - c.x, oz = z - c.z;
      const along = ox * c.fx + oz * c.fz;
      const side = ox * -c.fz + oz * c.fx;
      if (along > -CAR_LEN / 2 && along < CAR_LEN / 2 && side > -1.45 && side < 1.45) return c;
    }
    return null;
  }

  /** Controller ground hook: the carriage roofs are solid underfoot. */
  groundAt(x, z, maxY) {
    if (maxY < ROOF - 0.01) return -Infinity;
    return this._carAt(x, z) ? ROOF : -Infinity;
  }

  /** Riding on a roof: move (and turn) the hero with the carriage. true if carried. */
  carry(pos) {
    if (Math.abs(pos.y - ROOF) > 0.12) return false;
    const c = this._carAt(pos.x, pos.z);
    if (!c) return false;
    if (c.dh !== 0) {
      // swing round the carriage centre with the bend (centre before this step's move)
      const px = c.x - c.dx, pz = c.z - c.dz;
      const ox = pos.x - px, oz = pos.z - pz;
      const cs = Math.cos(c.dh), sn = Math.sin(c.dh);
      pos.x = px + ox * cs - oz * sn;
      pos.z = pz + ox * sn + oz * cs;
    }
    pos.x += c.dx;
    pos.z += c.dz;
    return true;
  }

  get atStation() {
    return this.wait > 0;
  }
}

export const TRAIN_ROOF = ROOF;
