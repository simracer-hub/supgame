// Sky over Novaport: the day/night cycle (moving sun, dusk colours, moonlit night with
// lit windows, glowing street lamps and neon) and the sky traffic (slow blimps and
// drone patrols with blinking lights). All per-frame work is allocation-free.
import { Color, Group, InstancedMesh, Matrix4, Object3D, Vector3, SphereGeometry, BoxGeometry, CylinderGeometry, ConeGeometry } from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, glow, outline, NIGHT } from '../renderer/materials.js';
import { settings } from '../core/settings.js';
import { PLACES, BEACONS } from './map.js';

export const DAY_LENGTH = 720; // seconds for a full day (about 8 min of day, 4 of night)

const C = (h) => new Color(h);
// keyframes over the day (t: 0 sunrise .. 0.25 noon .. 0.5 sunset .. 0.75 midnight)
const KEYS = [
  // t,   fog/background,  sky tint, sun colour, sun, hemi sky,  hemi ground, hemi
  [0.0, C(0xf2b48a), C(0xe8a88a), C(0xffb070), 1.2, C(0xffd9c0), C(0x5a4060), 0.95],
  [0.08, C(0xb4dcff), C(0xffffff), C(0xfff2d6), 2.2, C(0xdfefff), C(0x4a4060), 1.3],
  [0.42, C(0xb4dcff), C(0xffffff), C(0xfff2d6), 2.2, C(0xdfefff), C(0x4a4060), 1.3],
  [0.5, C(0xf0a070), C(0xf09070), C(0xff9050), 1.1, C(0xffc8a8), C(0x503850), 0.9],
  [0.56, C(0x3a3a70), C(0x4a3c78), C(0x8090ff), 0.35, C(0x6a70b0), C(0x2a2440), 0.6],
  [0.75, C(0x141a38), C(0x1c2450), C(0x9fb0ff), 0.32, C(0x5060a0), C(0x1c1830), 0.55],
  [0.94, C(0x3a3a70), C(0x4a3c78), C(0x8090ff), 0.35, C(0x6a70b0), C(0x2a2440), 0.6],
  [1.0, C(0xf2b48a), C(0xe8a88a), C(0xffb070), 1.2, C(0xffd9c0), C(0x5a4060), 0.95],
];

const DARK = C(0x120828);
const VOID = C(0x05050a), VOID_SKY = C(0x5a5f9a), FIRE = C(0xffb978);
const _wd = new Vector3();

export class DayNight {
  constructor(city) {
    this.city = city;
    this.t = 0.12; // start mid-morning
    this.forced = null; // multiplayer host setting overrides the local one
    this.sunDir = new Vector3(0.4, 0.8, 0.3);
    this.night = 0;
    this._well = 0;
    this.well = 0; // inside Eclipse's STARWELL: 0 .. 1, lit only by the black hole at wellDir
    this.wellDir = new Vector3(0, 0.3, -1);
    this.dark = 0; // Eclipse's TOTALITY: 0 .. 1, the sun goes out
    this._fog = new Color();
    this._sky = new Color();
    this._sun = new Color();
    this._hs = new Color();
    this._hg = new Color();
    this.apply();
  }

  get mode() {
    return this.forced || settings.dayNight || 'cycle';
  }

  /** True after dark (for night-only enemies). */
  get isNight() {
    return this.night > 0.5;
  }

  update(dt) {
    const m = this.mode;
    if (m === 'cycle') this.t = (this.t + dt / DAY_LENGTH + 1) % 1;
    else {
      const want = m === 'night' ? 0.75 : 0.2;
      if (Math.abs(this.t - want) > 0.001) this.t = want;
    }
    this.apply();
  }

  apply() {
    const t = this.t;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1][0] <= t) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1)));
    const c = this.city;
    this._fog.copy(a[1]).lerp(b[1], k);
    c.scene.fog.color.copy(this._fog);
    c.scene.background.copy(this._fog);
    this._sky.copy(a[2]).lerp(b[2], k);
    c.sky.material.color.copy(this._sky);
    this._sun.copy(a[3]).lerp(b[3], k);
    c.sun.color.copy(this._sun);
    c.sun.intensity = a[4] + (b[4] - a[4]) * k;
    this._hs.copy(a[5]).lerp(b[5], k);
    this._hg.copy(a[6]).lerp(b[6], k);
    c.hemi.color.copy(this._hs);
    c.hemi.groundColor.copy(this._hg);
    c.hemi.intensity = a[7] + (b[7] - a[7]) * k;
    // the sun arcs east -> overhead -> west; at night the "sun" light is the moon, opposite
    const ang = t * Math.PI * 2;
    const el = Math.sin(ang);
    const moon = el < 0 ? -1 : 1;
    this.sunDir.set(Math.cos(ang) * 0.75 * moon, Math.max(0.35, Math.abs(el)), 0.35).normalize();
    // night factor: windows, lamps, neon, night enemies
    this.night = t < 0.5 ? 0 : Math.min(1, Math.max(0, (t - 0.5) / 0.07)) * Math.min(1, Math.max(0, (1 - t) / 0.07));
    const d = this.dark;
    if (d > 0) {
      c.scene.fog.color.lerp(DARK, d * 0.85);
      c.scene.background.lerp(DARK, d * 0.85);
      c.sky.material.color.multiplyScalar(1 - d * 0.8);
      c.sun.intensity *= 1 - d * 0.75;
      c.hemi.intensity *= 1 - d * 0.45;
    }
    const w = this.well;
    if (w > 0) {
      c.scene.fog.color.lerp(VOID, w);
      c.sun.color.lerp(FIRE, w);
      c.sun.intensity += (1.5 - c.sun.intensity) * w;
      c.hemi.color.lerp(VOID_SKY, w);
      c.hemi.groundColor.lerp(VOID, w);
      c.hemi.intensity += (0.6 - c.hemi.intensity) * w;
      this.sunDir.lerp(_wd.copy(this.wellDir).setY(Math.max(0.35, this.wellDir.y)), w).normalize();
    }
    if (w !== this._well) { // the city round you sinks into the dark; people don't
      this._well = w;
      for (const q of c.dimmed) q.m.color.copy(q.c).multiplyScalar(1 - w * 0.955);
    }
    NIGHT.value = Math.max(this.night, d) * (1 - w);
    c.setNeon?.(NIGHT.value);
  }
}

// ------------------------------------------------------------------ sky traffic
const _o = new Object3D();
const _m = new Matrix4();

function blimpGeo() {
  const p = new PartBuilder();
  p.add(new SphereGeometry(1, 16, 10), 0xf4f1e8, { sx: 7, sy: 2.4, sz: 2.4 });
  p.add(new BoxGeometry(11.6, 1.4, 4.9), 0xe8323c, { y: 0 }); // red band (pokes out of the hull)
  p.add(new BoxGeometry(3.4, 1.1, 1.4), 0x2b2f3a, { y: -2.6 }); // gondola
  p.add(new BoxGeometry(3.0, 0.4, 1.46), 0x9ad8ff, { y: -2.5 });
  for (const [ry, rx] of [[0, 0], [0, Math.PI / 2]]) p.add(new BoxGeometry(2.4, 3.2, 0.2), 0xe8323c, { x: 6.4, rx: rx, ry });
  return p.build();
}

function droneGeo() {
  const p = new PartBuilder();
  p.add(new BoxGeometry(1.2, 0.35, 1.2), 0x30343d);
  p.add(new CylinderGeometry(0.25, 0.3, 0.3, 8), 0x5c6370, { y: -0.3 });
  for (const [x, z] of [[0.9, 0.9], [-0.9, 0.9], [0.9, -0.9], [-0.9, -0.9]]) {
    p.add(new BoxGeometry(0.9, 0.1, 0.12), 0x30343d, { x: x / 2, z: z / 2, ry: Math.atan2(z, x) });
    p.add(new CylinderGeometry(0.42, 0.42, 0.04, 10), 0x9aa0aa, { x, y: 0.2, z });
  }
  return p.build();
}

export class SkyTraffic {
  constructor(scene) {
    this.group = new Group();
    scene.add(this.group);
    // three blimps on big slow loops over the city
    this.blimps = [
      { cx: -60, cz: -40, r: 360, y: 135, w: 0.012, ph: 0 },
      { cx: 140, cz: 180, r: 260, y: 160, w: -0.016, ph: 2.1 },
      { cx: -200, cz: 250, r: 300, y: 120, w: 0.01, ph: 4.2 },
    ];
    const bg = blimpGeo();
    this.blimpMesh = new InstancedMesh(bg, toon(0xffffff, { vertexColors: true, instanced: true }), 3);
    this.blimpLine = new InstancedMesh(bg, outline(0.25, 0x111018, null, true), 3);
    // drone patrols: pairs circling over each district
    this.drones = [];
    let k = 0;
    const centres = [...BEACONS, PLACES.marketSquare, PLACES.containerYard, PLACES.quarry, PLACES.lake, PLACES.mall].filter(Boolean);
    for (const d of centres) {
      const x = d.x, z = d.z;
      for (let j = 0; j < 2; j++) this.drones.push({ cx: x, cz: z, r: 50 + j * 30, y: 62 + j * 14 + (k % 3) * 6, w: (j ? -1 : 1) * (0.22 + (k % 4) * 0.03), ph: k * 1.3 });
      k++;
    }
    const dg = droneGeo();
    const n = this.drones.length;
    this.droneMesh = new InstancedMesh(dg, toon(0xffffff, { vertexColors: true, instanced: true }), n);
    this.lightMesh = new InstancedMesh(new SphereGeometry(0.22, 6, 4), glow(0xff3b30, 3, { instanced: true }), n);
    for (const m of [this.blimpMesh, this.blimpLine, this.droneMesh, this.lightMesh]) {
      m.frustumCulled = false; // spread across the whole sky; few instances
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.blimpMesh.castShadow = false;
    this.t = 0;
    this.update(0);
  }

  update(dt) {
    this.t += dt;
    const t = this.t;
    for (let i = 0; i < this.blimps.length; i++) {
      const b = this.blimps[i];
      const a = b.ph + t * b.w;
      _o.position.set(b.cx + Math.cos(a) * b.r, b.y + Math.sin(t * 0.3 + i) * 2, b.cz + Math.sin(a) * b.r);
      _o.rotation.set(0, -a + (b.w > 0 ? -Math.PI / 2 : Math.PI / 2), Math.sin(t * 0.4 + i) * 0.03);
      _o.scale.setScalar(1);
      _o.updateMatrix();
      this.blimpMesh.setMatrixAt(i, _o.matrix);
      this.blimpLine.setMatrixAt(i, _o.matrix);
    }
    this.blimpMesh.instanceMatrix.needsUpdate = true;
    this.blimpLine.instanceMatrix.needsUpdate = true;
    const blink = (t * 1.5) % 1 < 0.5;
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      const a = d.ph + t * d.w;
      const x = d.cx + Math.cos(a) * d.r, z = d.cz + Math.sin(a) * d.r, y = d.y + Math.sin(t * 1.3 + i) * 1.5;
      _o.position.set(x, y, z);
      _o.rotation.set(0.15, -a, 0.1 * Math.sign(d.w));
      _o.scale.setScalar(1.6);
      _o.updateMatrix();
      this.droneMesh.setMatrixAt(i, _o.matrix);
      _m.makeTranslation(x, y - 0.75, z);
      if (!blink) _m.elements[0] = _m.elements[5] = _m.elements[10] = 0.001;
      this.lightMesh.setMatrixAt(i, _m);
    }
    this.droneMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;
  }
}
