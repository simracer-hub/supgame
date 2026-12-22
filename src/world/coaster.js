// The funfair rollercoaster next to the Ferris wheel: a closed track on supports with a
// lift hill, drops and banked swoops, and a two-seat car. The car waits at the station
// until a hero gets in (RIDE), then does one lap and stops back at the station. Speed
// follows the drop (faster at the bottom). Per-frame work is allocation-free.
import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, Mesh, Vector3 } from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon } from '../renderer/materials.js';

export const COASTER = { x: 20, z: 660 };
const C = COASTER;
const PTS = [
  [-30, 2.5, -28], [-8, 2.5, -28], [14, 22, -28], [30, 21, -22], [36, 5, -8], [28, 14, 10], [12, 3.5, 26],
  [-6, 12, 30], [-24, 16, 20], [-36, 5, 4], [-40, 3, -14],
];
const TOP = 22.5;

const curve = new CatmullRomCurve3(PTS.map(([x, y, z]) => new Vector3(C.x + x, y, C.z + z)), true, 'catmullrom', 0.35);
const LEN = curve.getLength();
const SAMPLES = Math.ceil(LEN / 1);
// precomputed points along the track (1 m spacing) so the ride never allocates
const PT = new Float32Array((SAMPLES + 1) * 3);
{
  const v = new Vector3();
  for (let i = 0; i <= SAMPLES; i++) {
    curve.getPointAt(i / SAMPLES, v);
    PT[i * 3] = v.x; PT[i * 3 + 1] = v.y; PT[i * 3 + 2] = v.z;
  }
}
/** Station: the start of the track (the flat bit before the lift hill). */
export const COASTER_STATION = { x: PT[0], y: PT[1], z: PT[2] };

function at(s, out) {
  const f = (((s % LEN) + LEN) % LEN) / LEN * SAMPLES;
  const i = Math.floor(f), k = f - i;
  const j = Math.min(SAMPLES, i + 1);
  out.x = PT[i * 3] + (PT[j * 3] - PT[i * 3]) * k;
  out.y = PT[i * 3 + 1] + (PT[j * 3 + 1] - PT[i * 3 + 1]) * k;
  out.z = PT[i * 3 + 2] + (PT[j * 3 + 2] - PT[i * 3 + 2]) * k;
  return out;
}

/** Static track, supports and station deck (called by the city build). */
export function buildCoaster(city, lm) {
  const p0 = new Vector3(), p1 = new Vector3();
  const STEP = 2;
  for (let s = 0; s < LEN; s += STEP) {
    at(s, p0);
    at(s + STEP, p1);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    const L = Math.hypot(dx, dy, dz) + 0.08;
    const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, Math.hypot(dx, dz));
    const cx = (p0.x + p1.x) / 2, cy = (p0.y + p1.y) / 2, cz = (p0.z + p1.z) / 2;
    const sx = Math.cos(yaw) * 0.6, sz = -Math.sin(yaw) * 0.6;
    const t = { ry: yaw, rx: pitch, order: 'YXZ' };
    lm.part(new BoxGeometry(0.16, 0.16, L), 0xff3b6b, { ...t, x: cx + sx, y: cy, z: cz + sz });
    lm.part(new BoxGeometry(0.16, 0.16, L), 0xff3b6b, { ...t, x: cx - sx, y: cy, z: cz - sz });
    if (((s / STEP) | 0) % 2 === 0) lm.part(new BoxGeometry(1.5, 0.1, 0.25), 0x5c6370, { ...t, x: cx, y: cy - 0.1, z: cz });
    // supports every 6 m
    if (((s / STEP) | 0) % 3 === 0 && cy > 1.2) lm.part(new CylinderGeometry(0.16, 0.22, cy - 0.15, 6), 0xffd23f, { x: cx, y: (cy - 0.15) / 2, z: cz });
  }
  // station deck + canopy + sign
  const st = COASTER_STATION;
  city.box(st.x - 4, 0, st.z - 3.4, st.x + 14, 2, st.z - 1.2, 'plain', 0xd9c9a0, { roof: 0xe8e2d0 });
  city.box(st.x - 4, 0, st.z + 1.2, st.x + 14, 2, st.z + 3.4, 'plain', 0xd9c9a0, { roof: 0xe8e2d0 });
  lm.part(new BoxGeometry(18, 0.3, 8), 0xff7ac8, { x: st.x + 5, y: 6.2, z: st.z });
  for (const dx of [-3.5, 13.5]) for (const dz of [-3.2, 3.2]) lm.part(new BoxGeometry(0.3, 4, 0.3), 0xfff8e6, { x: st.x + dx, y: 4.1, z: st.z + dz });
  lm.glowPart(new BoxGeometry(8, 1.4, 0.12), 0x63e6ff, { x: st.x + 5, y: 7.2, z: st.z - 4.06 });
}

function carGeo() {
  const p = new PartBuilder();
  p.add(new BoxGeometry(1.7, 0.7, 3), 0xe8323c, { y: 0.45 });
  p.add(new BoxGeometry(1.75, 0.18, 3.04), 0xffd23f, { y: 0.82 });
  p.add(new BoxGeometry(1.4, 0.5, 0.2), 0x2b2f3a, { y: 0.95, z: -0.3 });
  p.add(new BoxGeometry(1.4, 0.5, 0.2), 0x2b2f3a, { y: 0.95, z: 0.9 });
  p.add(new BoxGeometry(1.5, 0.35, 0.5), 0xe8323c, { y: 0.7, z: 1.65, rx: 0.5 });
  return p.build();
}

const _p = new Vector3();
const _q = new Vector3();

export class Coaster {
  constructor(scene) {
    this.mesh = new Mesh(carGeo(), toon(0xffffff, { vertexColors: true }));
    this.mesh.castShadow = true;
    this.mesh.rotation.order = 'YXZ';
    scene.add(this.mesh);
    this.s = 0;
    this.v = 0;
    this.running = false;
    this.lapLeft = 0;
    this.seat = new Vector3();
    this.heading = 0;
    this._place();
  }

  /** Start a lap (a hero got in). */
  start() {
    if (this.running) return;
    this.running = true;
    this.lapLeft = LEN;
  }

  update(dt) {
    if (this.running) {
      at(this.s, _p);
      // the lift hill is a slow chain climb; after that, speed comes from the drop
      const lift = this.s < LEN * 0.14;
      const want = lift ? 5 : 5 + Math.sqrt(2 * 9.8 * Math.max(0, TOP - _p.y)) * 0.85;
      const toEnd = this.lapLeft;
      const v = toEnd < 14 ? Math.max(1.5, toEnd * 0.6) : want;
      this.v += (v - this.v) * Math.min(1, dt * 3);
      const d = this.v * dt;
      this.s += d;
      this.lapLeft -= d;
      if (this.lapLeft <= 0) {
        this.s = 0;
        this.v = 0;
        this.running = false;
      }
    }
    this._place();
  }

  _place() {
    at(this.s, _p);
    at(this.s + 1.2, _q);
    const dx = _q.x - _p.x, dy = _q.y - _p.y, dz = _q.z - _p.z;
    const yaw = Math.atan2(dx, dz);
    this.mesh.position.set(_p.x, _p.y + 0.05, _p.z);
    this.mesh.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), yaw, 0);
    this.heading = Math.atan2(dx, -dz);
    this.seat.set(_p.x, _p.y + 0.55, _p.z);
  }
}
