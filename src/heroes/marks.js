// Eclipse's RUIN markings: white crescents and cracks that light up all over his armour
// (and his cape) while that power type is on, and fade away when he picks another one.
// One small mesh per bone, all sharing one material, so a glow costs nothing extra.
import { Mesh, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, DoubleSide, TorusGeometry } from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { box } from './parts.js';
import { damp } from '../core/math.js';

const W = 0xffffff;
/** How bright mine are now: my first-person arms copy it. */
export const myMarks = { k: 0 };

const glow = () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });

/** A cracked line through points [x, y, x, y ...] on a flat face at depth z, thinner towards the end. */
function crack(pb, z, w, pts, flip = 1) {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x = pts[i] * flip, y = pts[i + 1], dx = pts[i + 2] * flip - x, dy = pts[i + 3] - y;
    const ww = w * (1 - (i / pts.length) * 0.6);
    pb.add(box(ww, Math.hypot(dx, dy) + ww * 0.6, 0.014), W, { x: x + dx / 2, y: y + dy / 2, z, rz: -Math.atan2(dx, dy) });
  }
}
/** A band round a limb that doesn't quite close. */
const band = (r, w, arc) => new TorusGeometry(r, w, 4, 18, arc);

let capeTex = null;
/** The cape's mark: a big eclipse with cracks running down from it. */
function capeTexture() {
  if (capeTex) return capeTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = g.strokeStyle = '#fff';
  g.beginPath(); g.arc(64, 84, 38, 0, 7); g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(64, 75, 34, 0, 7); g.fill();
  g.globalCompositeOperation = 'source-over';
  g.lineJoin = 'miter';
  for (const [w, ...p] of [
    [7, 64, 120, 58, 146, 70, 168, 60, 196, 66, 232],
    [5, 40, 114, 30, 140, 38, 164, 24, 204], [5, 88, 114, 98, 140, 90, 164, 104, 204],
    [4, 28, 70, 14, 52, 18, 26], [4, 100, 70, 114, 52, 110, 26],
    [4, 60, 168, 46, 186, 48, 208], [4, 68, 170, 82, 186, 80, 208],
  ]) {
    g.lineWidth = w;
    g.beginPath(); g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  }
  // a soft halo round it all
  const d = document.createElement('canvas');
  d.width = 128; d.height = 256;
  const q = d.getContext('2d');
  q.shadowColor = '#fff';
  for (const b of [22, 9]) { q.shadowBlur = b; q.drawImage(c, 0, 0); }
  capeTex = new CanvasTexture(d);
  capeTex.colorSpace = SRGBColorSpace;
  return capeTex;
}

/** Put the markings on a rig. Returns update(rig, dt, t, hero), which returns how bright they are. */
export function addMarks(rig, cape) {
  const mat = glow();
  const list = [];
  const on = (bone, pb) => { const m = new Mesh(pb.build(), mat); rig.bones[bone].add(m); list.push(m); };

  let p = new PartBuilder();
  for (const s of [1, -1]) {
    crack(p, -0.19, 0.03, [0.09, 0.45, 0.17, 0.5, 0.2, 0.44, 0.29, 0.48], s);
    crack(p, -0.19, 0.03, [0.08, 0.33, 0.15, 0.3, 0.14, 0.24, 0.26, 0.23], s);
    // over the shoulder pads, so they show from behind too
    p.add(band(0.17, 0.014, Math.PI * 0.8), W, { x: s * 0.4, y: 0.55, ry: Math.PI / 2, rz: 0.3 });
    p.add(band(0.17, 0.011, Math.PI * 0.7), W, { x: s * 0.49, y: 0.53, ry: Math.PI / 2, rz: 0.5 });
  }
  on('chest', p);

  p = new PartBuilder();
  // one crescent on the brow, a crack down past each eye, and lines on the back of the helm
  p.add(band(0.05, 0.012, Math.PI), W, { y: 0.31, z: -0.155, rz: Math.PI });
  for (const s of [1, -1]) {
    crack(p, -0.158, 0.02, [0.09, 0.15, 0.115, 0.1, 0.08, 0.06, 0.1, 0.02], s);
    crack(p, 0.156, 0.024, [0.03, 0.29, 0.09, 0.22, 0.06, 0.15, 0.11, 0.05], s);
    p.add(box(0.014, 0.024, 0.18), W, { x: s * 0.146, y: 0.12, z: 0.02, rx: 0.35 });
  }
  on('head', p);

  for (const [bone, s] of [['armR', 1], ['armL', -1]]) {
    p = new PartBuilder();
    p.add(band(0.093, 0.014, 5.2), W, { y: -0.16, rx: Math.PI / 2, rz: 0.4 });
    p.add(band(0.093, 0.01, 5.2), W, { y: -0.215, rx: Math.PI / 2, rz: 2 });
    p.add(band(0.112, 0.013, 5.4), W, { y: -0.52, rx: Math.PI / 2, rz: 1 });
    for (const z of [-0.09, 0.09]) crack(p, z, 0.022, [0, -0.23, 0.03, -0.29, -0.02, -0.34, 0.015, -0.41], s);
    on(bone, p);
  }
  for (const [bone, s] of [['legR', 1], ['legL', -1]]) {
    p = new PartBuilder();
    p.add(band(0.108, 0.013, 5.2), W, { y: -0.24, rx: Math.PI / 2, rz: 0.8 });
    for (const z of [-0.106, 0.106]) crack(p, z, 0.026, [0, -0.27, 0.04, -0.36, -0.03, -0.44, 0.02, -0.52, 0, -0.6], s);
    on(bone, p);
  }

  // the cape's own mark shares the cape's moving points, so it ripples with it
  const cm = new MeshBasicMaterial({ map: capeTexture(), transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const back = new Mesh(cape.geometry, cm);
  back.frustumCulled = false;
  cape.add(back);
  list.push(back);

  let k = 0, warm = 2; // (drawn black for two frames, so the shader is ready before it's needed)
  return (r, dt, t, hero) => {
    const want = hero ? hero.ctx?.shadows?.type === 'ruin' : !!r.marked;
    k = damp(k, want ? 1 : 0, want ? 5 : 8, dt);
    if (k < 0.01 && !want) k = 0;
    if (hero) myMarks.k = k;
    const show = (k > 0.01 || warm > 0) && !r.cloaked;
    if (warm > 0) warm--;
    for (const m of list) m.visible = show;
    if (!show) return 0;
    const v = k * (1.9 + Math.sin(t * 2.6) * 0.5);
    mat.color.setScalar(v);
    cm.color.setScalar(Math.min(1.6, v * 0.75));
    cm.opacity = k;
    return k;
  };
}

/** The same markings on the first-person arms: add to each arm of a set, returns update(t). */
export function addArmMarks(set) {
  const mat = glow();
  const list = [];
  for (const [arm, s] of [[set.armR, 1], [set.armL, -1]]) {
    const p = new PartBuilder();
    for (const [z, r, a] of [[-0.06, 0.066, 0.4], [-0.11, 0.066, 2], [-0.44, 0.084, 1]]) p.add(band(r, 0.006, 5.2), W, { z, rz: a });
    const q = [0, -0.13, 0.025, -0.17, -0.015, -0.2]; // along the top of the forearm
    for (let i = 0; i + 3 < q.length; i += 2) {
      const dx = (q[i + 2] - q[i]) * s, dz = q[i + 3] - q[i + 1];
      p.add(box(0.012, 0.006, Math.hypot(dx, dz) + 0.006), W, { x: q[i] * s + dx / 2, y: 0.062, z: q[i + 1] + dz / 2, ry: Math.atan2(dx, dz) });
    }
    for (const x of [-0.045, 0.045]) p.add(box(0.01, 0.006, 0.16), W, { x, y: 0.063, z: -0.34, ry: x * 4 });
    const m = new Mesh(p.build(), mat);
    arm.add(m);
    list.push(m);
  }
  return (t) => {
    const k = myMarks.k;
    for (const m of list) m.visible = k > 0.01;
    mat.color.setScalar(k * (1.9 + Math.sin(t * 2.6) * 0.5));
  };
}
