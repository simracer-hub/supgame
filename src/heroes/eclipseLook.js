// How Eclipse looks: a young hero with messy black hair in a long black coat lined with
// the night sky, and a ring with six moons floating behind him. Everything that glows on
// him shares one colour, which follows the power type he has picked (POWER_TYPES' glow).
import {
  Mesh, Group, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, CylinderGeometry, CircleGeometry, PlaneGeometry, ConeGeometry,
  BufferGeometry, BufferAttribute, BackSide, DoubleSide, AdditiveBlending, Color, Vector3, Quaternion, Euler, Matrix4,
} from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline } from '../renderer/materials.js';
import { voidPulse } from '../void/pulse.js';
import { box, sph, cyl, cap, cone, tor, ico } from './parts.js';
import { damp } from '../core/math.js';
import { POWER_TYPES } from '../game/powerTypes.js';

const SKIN = 0xd39c72;
export const COAT = 0x23222f, COAT2 = 0x3a3850, INK = 0x0b0b10;
const SUIT = 0x1a1a26, HAIR = 0x20212e, HAIR2 = 0x434969, WHITE = 0xffffff;
/** My own model shows the power type I picked and the moons I've lit (friends' come from the network). */
export function syncRig(r, hero) {
  const sh = hero?.ctx?.shadows;
  if (!sh) return;
  r.ptype = 0;
  for (let i = 1; i < POWER_TYPES.length; i++) if (POWER_TYPES[i].id === sh.type) r.ptype = i;
  r.moons = sh.adapt.moons;
}

/** My own glow right now: my first-person arms copy it. */
export const myGlow = new Color(POWER_TYPES[0].glow);
const BROW = 0.22; // (outer ends up)
export const MOONS = 6;

// ------------------------------------------------------------------ helpers
const _q = new Quaternion(), _e = new Euler(), _a = new Vector3(), _b = new Vector3(), _x = new Vector3(), _m = new Matrix4();
/** One lock of hair from (x, y, z) towards (dx, dy, dz): a flat, slightly bent spike. */
export function lock(add, color, x, y, z, dx, dy, dz, len, w, bend = 0) {
  _b.set(dx, dy, dz).normalize();
  const g = new ConeGeometry(w, len, 5, 3);
  g.translate(0, len / 2 - w * 0.4, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = Math.max(0, p.getY(i) / len);
    p.setZ(i, p.getZ(i) * 0.62 + bend * k * k * len);
  }
  // local +y runs along the lock, local z points away from the head
  _x.set(x, (y - 0.18), z).normalize();
  _a.crossVectors(_b, _x).normalize();
  _x.crossVectors(_a, _b);
  _q.setFromRotationMatrix(_m.makeBasis(_a, _b, _x));
  _e.setFromQuaternion(_q);
  add(g, color, { x, y, z, rx: _e.x, ry: _e.y, rz: _e.z });
}
/** An open tube with its gap at the front (gap in radians), seen from both sides. */
function shell(add, rt, rb, h, gap, color, inner, t) {
  const mk = () => new CylinderGeometry(rt, rb, h, 18, 1, true, -Math.PI + gap / 2, Math.PI * 2 - gap);
  add(mk(), color, t);
  if (inner !== null) add(mk(), inner, { ...t, sx: -(t.sx ?? 1) * 0.97, sz: (t.sz ?? 1) * 0.97 });
}
/** Soft, even light on his face: its normals all lean the same way, so no hard shadow cuts across it. */
function soft(g) {
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) {
    _a.set(n.getX(i) * 0.3, n.getY(i) * 0.3 + 0.62, n.getZ(i) * 0.3 - 0.6).normalize();
    n.setXYZ(i, _a.x, _a.y, _a.z);
  }
  return g;
}
const oval = (w, h, n = 18) => new CircleGeometry(1, n).scale(w, h, 1).rotateY(Math.PI);

// ------------------------------------------------------------------ body
export function buildEclipse(rb) {
  const head = (g, c, t) => rb.part('head', g, c, t);
  const chest = (g, c, t) => rb.part('chest', g, c, t);
  // hips and legs: slim suit, tall boots
  rb.part('hips', cyl(0.19, 0.18, 0.2, 14), SUIT, { sz: 0.72 });
  rb.part('hips', cyl(0.2, 0.2, 0.05, 14), COAT2, { y: 0.08, sz: 0.74 });
  rb.pair('legR', 'legL', cap(0.088, 0.6, 10), SUIT, { x: -0.03, y: -0.4 });
  rb.pair('legR', 'legL', cyl(0.105, 0.085, 0.34, 12), COAT, { x: -0.03, y: -0.7 });
  rb.pair('legR', 'legL', cyl(0.115, 0.1, 0.05, 12), COAT2, { x: -0.03, y: -0.54 });
  rb.pair('legR', 'legL', box(0.16, 0.11, 0.3), COAT, { x: -0.03, y: -0.89, z: -0.045 });
  // body, and the coat's top half open down the front
  chest(cyl(0.25, 0.18, 0.56, 16), SUIT, { y: 0.28, sz: 0.62 });
  chest(sph(0.14, 12, 8), SUIT, { y: 0.55, sx: 1.5, sy: 0.5, sz: 0.9 });
  shell(chest, 0.31, 0.225, 0.56, 1.5, COAT, INK, { y: 0.29, sz: 0.68 });
  // lapels
  for (const s of [1, -1]) chest(box(0.075, 0.46, 0.03), COAT2, { x: s * 0.185, y: 0.36, z: -0.165, rz: s * -0.2, ry: s * -0.45 });
  // neck and tall collar
  chest(cyl(0.065, 0.075, 0.12, 10), SKIN, { y: 0.61 });
  shell(chest, 0.225, 0.165, 0.2, 1.9, COAT, INK, { y: 0.645, z: 0.02, rx: 0.12, sz: 0.85 });
  // sharp shoulders
  rb.pair('chest', 'chest', sph(0.125, 12, 8), COAT, { x: 0.33, y: 0.52, sy: 0.72, sz: 0.95 });
  rb.pair('chest', 'chest', cone(0.115, 0.26, 4), COAT2, { x: 0.41, y: 0.575, rz: -1.12, sz: 0.85 });
  // sleeves, wide cuffs, black gloves
  rb.pair('armR', 'armL', cap(0.074, 0.4, 10), COAT, { x: -0.06, y: -0.24 });
  rb.pair('armR', 'armL', cyl(0.075, 0.108, 0.24, 14), COAT, { x: -0.06, y: -0.46 });
  rb.pair('armR', 'armL', box(0.09, 0.13, 0.1), INK, { x: -0.06, y: -0.63 });
  rb.pair('armR', 'armL', box(0.035, 0.08, 0.04), INK, { x: -0.115, y: -0.61, z: -0.03, rz: 0.3 });

  // face
  head(soft(sph(0.185, 20, 14)), SKIN, { y: 0.17, sx: 0.94, sy: 1.02 });
  head(soft(sph(0.12, 16, 10)), SKIN, { y: 0.07, z: -0.055, sx: 0.95, sy: 0.8 });
  rb.pair('head', 'head', sph(0.036, 8, 6), SKIN, { x: 0.172, y: 0.14, z: 0.01, sx: 0.5 });

  // hair: soft, fluffy and messy, worn down. Every lock leaves the crown, falls, and flicks out at its tip
  head(sph(0.2, 20, 14), HAIR, { y: 0.235, z: 0.04, sx: 1.02, sy: 0.96 });
  const L = (c, ...a) => lock(head, c ? HAIR2 : HAIR, ...a);
  // fringe: uneven strands over his forehead, a few falling between and over his eyes
  for (const [x, y, z, dx, dz, len, w, c] of [
    [0.012, 0.35, -0.135, -0.16, -0.16, 0.25, 0.038, 0], [-0.045, 0.355, -0.13, -0.05, -0.2, 0.215, 0.042, 1], [0.06, 0.355, -0.13, 0.12, -0.2, 0.22, 0.042, 0],
    [-0.09, 0.345, -0.115, -0.28, -0.2, 0.225, 0.042, 0], [0.105, 0.345, -0.11, 0.3, -0.2, 0.21, 0.042, 1], [0.035, 0.375, -0.12, 0.42, -0.3, 0.17, 0.034, 0],
    [-0.02, 0.38, -0.115, -0.5, -0.3, 0.19, 0.036, 0], [-0.13, 0.32, -0.08, -0.4, -0.15, 0.22, 0.044, 1], [0.14, 0.32, -0.08, 0.42, -0.15, 0.22, 0.044, 0],
    [-0.062, 0.36, -0.145, -0.02, -0.16, 0.225, 0.026, 0], [0.075, 0.36, -0.14, -0.05, -0.16, 0.215, 0.026, 1],
    [-0.165, 0.28, -0.045, -0.28, -0.05, 0.2, 0.042, 0], [0.165, 0.28, -0.045, 0.28, -0.05, 0.2, 0.042, 0],
  ]) L(c, x, y, z, dx, -1, dz, len, w, 0.06);
  // top, sides and back: [height on his head, how many, length, width, how far round, how much it lifts off, flick]
  let n = 0;
  for (const [el, num, len, w, arc, lift, down, flick] of [
    [1.3, 7, 0.19, 0.066, 6.283, 1, 0.12, -0.3], [0.92, 10, 0.2, 0.062, 5.4, 1, -0.38, -0.12], [0.5, 11, 0.185, 0.058, 4.5, 0.85, -0.75, 0.05],
    [0.12, 10, 0.16, 0.052, 3.9, 0.62, -1, 0.14], [-0.25, 8, 0.12, 0.044, 3, 0.34, -1, 0.16],
  ]) {
    for (let i = 0; i < num; i++) {
      const j = Math.sin(++n * 12.9898) * 0.5; // (the same mess every time)
      const a = ((i + 0.5) / num - 0.5) * arc + j * 0.25, ce = Math.cos(el); // 0 = straight back
      const sx = Math.sin(a), sz = Math.cos(a);
      L(n % 3 === 1, sx * ce * 0.17, 0.235 + Math.sin(el) * 0.165, sz * ce * 0.165 + 0.04,
        sx * lift + sz * j * 0.7, down + j * 0.35, sz * lift - sx * j * 0.7, len * (1 + j * 0.5), w, flick);
    }
  }
}

// ------------------------------------------------------------------ pictures
let starTex = null, haloTex = null;
function canvas(w, h, f) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  f(c.getContext('2d'));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
const rnd = (i) => { const v = Math.sin(i * 78.233) * 43758.5453; return v - Math.floor(v); };
function stars() {
  return (starTex ||= canvas(256, 256, (g) => {
    const b = g.createLinearGradient(0, 0, 256, 256);
    b.addColorStop(0, '#0a0826'); b.addColorStop(0.5, '#1c1250'); b.addColorStop(1, '#070616');
    g.fillStyle = b; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9; i++) {
      const x = rnd(i) * 256, y = rnd(i + 20) * 256, r = 30 + rnd(i + 40) * 55, c = g.createRadialGradient(x, y, 0, x, y, r);
      c.addColorStop(0, ['rgba(120,70,230,.55)', 'rgba(50,90,220,.5)', 'rgba(200,70,190,.35)'][i % 3]); c.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = c; g.fillRect(0, 0, 256, 256);
    }
    g.fillStyle = '#fff';
    for (let i = 0; i < 150; i++) {
      const big = i % 11 === 0, x = rnd(i + 100) * 256, y = rnd(i + 300) * 256, r = big ? 2.4 : 0.6 + rnd(i + 500) * 0.9;
      g.globalAlpha = big ? 1 : 0.5 + rnd(i + 700) * 0.5;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (big) { g.fillRect(x - 6, y - 0.6, 12, 1.2); g.fillRect(x - 0.6, y - 6, 1.2, 12); }
    }
  }));
}
/** The outside of his coat: black at the waist, turning into the night sky at the hem. */
const hems = new Map();
function hemSky(color) {
  if (hems.has(color)) return hems.get(color);
  const tex = canvas(256, 256, (g) => {
    g.drawImage(stars().image, 0, 0);
    const c = g.createLinearGradient(0, 0, 0, 256), k = '#' + new Color(color).getHexString(), a = new Color(color);
    const rgb = [a.r, a.g, a.b].map((v) => Math.round(255 * Math.pow(v, 1 / 2.2))).join(',');
    c.addColorStop(0, k); c.addColorStop(0.25, k); c.addColorStop(0.85, `rgba(${rgb},0)`);
    g.fillStyle = c; g.fillRect(0, 0, 256, 256);
  });
  hems.set(color, tex);
  return tex;
}
/** Soft light round a black disc. */
function halo() {
  return (haloTex ||= canvas(128, 128, (g) => {
    const c = g.createRadialGradient(64, 64, 30, 64, 64, 64);
    c.addColorStop(0, 'rgba(255,255,255,0)'); c.addColorStop(0.36, 'rgba(255,255,255,.12)'); c.addColorStop(0.5, 'rgba(255,255,255,.75)'); c.addColorStop(0.62, 'rgba(255,255,255,.25)'); c.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = c; g.fillRect(0, 0, 128, 128);
  }));
}

// ------------------------------------------------------------------ coat tails
const TAIL_H = 0.82, SEG_A = 7, SEG_H = 7;
/** Two tails with a slit up the back: [geometry, update(c, dt, t, lean)]. */
export function tails() {
  const pos = [], uv = [], idx = [], base = [];
  for (const s of [1, -1]) {
    const o = pos.length / 3;
    for (let j = 0; j <= SEG_H; j++) for (let i = 0; i <= SEG_A; i++) {
      const a = s * (0.03 + (i / SEG_A) * 2.25), d = j / SEG_H;
      // the hem dips to a point beside the slit
      base.push(a, d, d * TAIL_H * (1.08 - (i / SEG_A) * 0.3), s);
      pos.push(0, 0, 0);
      uv.push(0.5 + a / 5, 1 - d);
    }
    for (let j = 0; j < SEG_H; j++) for (let i = 0; i < SEG_A; i++) {
      const a = o + j * (SEG_A + 1) + i, b = a + 1, c = a + SEG_A + 1, e = c + 1;
      if (s > 0) idx.push(a, c, b, b, c, e); else idx.push(a, b, c, b, e, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3).setUsage(35048));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  let flow = 0;
  const step = (c, dt, t, lean) => {
    const flat = 1 - 0.85 * Math.min(1, Math.max(0, lean - 0.25));
    flow += ((Math.min(1.2, c.speed / 12) + (c.grounded ? 0 : 0.35)) * flat - flow) * Math.min(1, dt * 4);
    const p = g.attributes.position.array;
    for (let k = 0, v = 0; k < base.length; k += 4, v += 3) {
      const a = base[k], d = base[k + 1], drop = base[k + 2], back = Math.max(0, Math.cos(a));
      const r = 0.215 + d * (0.13 + flow * 0.05) + Math.sin(t * 2.2 + a * 3 + d * 4) * 0.02 * d + Math.sin(t * 9 + a * 5 + d * 6) * 0.03 * d * flow;
      p[v] = Math.sin(a) * r * 1.02;
      p[v + 1] = -drop * (1 - flow * 0.35 * d);
      p[v + 2] = Math.cos(a) * r * 0.8 + d * d * flow * 0.62 * (0.45 + back * 0.55);
    }
    g.attributes.position.needsUpdate = true;
  };
  step({ speed: 0, grounded: true }, 0, 0, 0);
  g.computeVertexNormals();
  return [g, step];
}

// ------------------------------------------------------------------ everything that moves or glows
export function eclipseExtras(rig) {
  const B = rig.bones, tint = rig.tint;
  const mat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  const hm = new MeshBasicMaterial({ map: halo(), transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false, fog: false });
  const sky = new MeshBasicMaterial({ map: stars(), toneMapped: false, fog: false });
  const skyIn = new MeshBasicMaterial({ map: stars(), side: BackSide, toneMapped: false, fog: false });
  const on = (bone, f) => { const p = new PartBuilder(); f(p); const m = new Mesh(p.build(), mat); B[bone].add(m); rig.cloakHide.push(m); return m; };

  on('head', (p) => {
    for (const s of [1, -1]) {
      p.add(oval(0.029, 0.039), WHITE, { x: s * 0.07, y: 0.159, z: -0.182, ry: s * -0.36 });
    }
  });
  // the rest of his face is drawn on flat, so it stays clean and bright like a cartoon
  const wp = new PartBuilder(), pp = new PartBuilder();
  pp.add(box(0.007, 0.022, 0.004), 0x8a5638, { x: 0.004, y: 0.112, z: -0.182, rz: 0.25 });
  pp.add(box(0.05, 0.0065, 0.004), 0x5a2f22, { y: 0.064, z: -0.1755 });
  pp.add(box(0.018, 0.0065, 0.004), 0x5a2f22, { x: 0.03, y: 0.0675, z: -0.171, rz: 0.45, ry: -0.3 });
  for (const s of [1, -1]) {
    const T = (x, y, z, rz = 0) => ({ x: s * x, y, z, ry: s * -0.36, rz: s * rz });
    wp.add(oval(0.043, 0.043), 0xf7f7ff, T(0.074, 0.16, -0.1795));
    pp.add(box(0.092, 0.017, 0.004), INK, T(0.072, 0.19, -0.1865, BROW * 0.4)); // lashes
    pp.add(box(0.03, 0.013, 0.004), INK, T(0.121, 0.175, -0.167, -0.85));
    pp.add(box(0.045, 0.0045, 0.004), 0x6b3d2a, T(0.076, 0.1175, -0.18, 0.04));
    pp.add(box(0.085, 0.012, 0.004), INK, T(0.076, 0.226, -0.181, BROW)); // brows
    pp.add(oval(0.012, 0.02), INK, T(0.0695, 0.157, -0.1845));
    pp.add(oval(0.0095, 0.0115), WHITE, { x: s * 0.0695 - 0.012, y: 0.171, z: -0.187, ry: s * -0.36 });
    pp.add(oval(0.005, 0.006), WHITE, { x: s * 0.0695 + 0.011, y: 0.139, z: -0.187, ry: s * -0.36 });
  }
  for (const q of wp.parts) pp.parts.push(q);
  const pupils = new Mesh(pp.build(), new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  B.head.add(pupils);

  on('chest', (p) => {
    p.add(tor(0.062, 0.009, 6, 28), WHITE, { y: 0.4, z: -0.172 });
    for (const s of [1, -1]) {
      p.add(box(0.012, 0.5, 0.012), WHITE, { x: s * 0.152, y: 0.345, z: -0.187, rz: s * -0.2 }); // lapel edges
      p.add(box(0.014, 0.014, 0.2), WHITE, { x: s * 0.4, y: 0.64, z: 0, rz: s * -0.45 });
      p.add(box(0.2, 0.012, 0.012), WHITE, { x: s * 0.42, y: 0.605, z: -0.083, rz: s * 0.42 });
      p.add(box(0.2, 0.012, 0.012), WHITE, { x: s * 0.42, y: 0.605, z: 0.083, rz: s * 0.42 });
    }
    p.add(new CylinderGeometry(0.229, 0.229, 0.012, 18, 1, false, -Math.PI + 0.95, Math.PI * 2 - 1.9), WHITE, { y: 0.748, z: 0.031, rx: 0.12, sz: 0.85 });
  });
  on('chest', (p) => {
    p.add(tor(0.085, 0.012, 5, 28), WHITE, { y: 0.4, z: 0.212 }); // the same black sun on his back
    p.add(box(0.012, 0.3, 0.012), WHITE, { y: 0.15, z: 0.182, rx: 0.17 });
  });
  for (const [b, s] of [['armR', 1], ['armL', -1]]) on(b, (p) => {
    p.add(tor(0.107, 0.008, 5, 22), WHITE, { x: s * -0.06, y: -0.575, rx: Math.PI / 2 });
    p.add(tor(0.092, 0.005, 5, 22), WHITE, { x: s * -0.06, y: -0.47, rx: Math.PI / 2 });
    p.add(box(0.05, 0.012, 0.012), WHITE, { x: s * -0.06, y: -0.61, z: -0.054 });
  });
  for (const [b, s] of [['legR', 1], ['legL', -1]]) on(b, (p) => {
    p.add(tor(0.113, 0.007, 5, 22), WHITE, { x: s * -0.03, y: -0.515, rx: Math.PI / 2 });
    p.add(box(0.012, 0.24, 0.012), WHITE, { x: s * -0.03, y: -0.7, z: -0.1, rx: 0.06 });
    p.add(box(0.165, 0.012, 0.305), WHITE, { x: s * -0.03, y: -0.935, z: -0.045 });
  });

  // night sky on his chest, with a small black sun in it
  const front = new Mesh(new CylinderGeometry(0.256, 0.186, 0.5, 14, 1, true, Math.PI - 0.8, 1.6), sky);
  front.position.y = 0.3;
  front.scale.z = 0.645;
  const sun = new Mesh(sph(0.055, 14, 8), toon(0x000000));
  sun.position.set(0, 0.4, -0.166);
  sun.scale.z = 0.35;
  B.chest.add(front, sun);

  // coat tails
  const [tg, tailStep] = tails();
  const out = new Mesh(tg, toon(0xffffff, { map: hemSky(tint(COAT)) }));
  const lining = new Mesh(tg, skyIn);
  out.castShadow = true;
  out.frustumCulled = lining.frustumCulled = false;
  out.position.y = 0.1;
  out.add(lining);
  B.hips.add(out);

  // the ring behind him
  const ring = new Group(), turn = new Group();
  const rp = new PartBuilder(), lp = new PartBuilder(), gp = new PartBuilder();
  const R = 0.62;
  rp.add(tor(R, 0.03, 6, 56), INK, {});
  gp.add(tor(R - 0.036, 0.008, 5, 56), WHITE, {});
  gp.add(tor(R + 0.036, 0.006, 5, 56), WHITE, {});
  for (let i = 0; i < MOONS; i++) {
    const a = (i / MOONS) * Math.PI * 2, x = Math.sin(a) * R, y = Math.cos(a) * R;
    rp.add(sph(0.068, 12, 8), COAT2, { x, y });
    lp.add(sph(0.075, 12, 8), WHITE, { x, y });
    const b = a + Math.PI / MOONS;
    gp.add(box(0.014, 0.09, 0.014), WHITE, { x: Math.sin(b) * (R - 0.03), y: Math.cos(b) * (R - 0.03), rz: -b });
  }
  const rg = rp.build();
  const lit = new Mesh(lp.build(), mat);
  const perMoon = lit.geometry.attributes.position.count / MOONS;
  const glowM = new Mesh(new PlaneGeometry(1.95, 1.95), hm);
  turn.add(new Mesh(rg, toon(0xffffff, { vertexColors: true })), new Mesh(rg, outline(0.015)), new Mesh(gp.build(), mat), lit);
  ring.add(turn, glowM);
  ring.position.set(0, 0.62, 0.4);
  B.chest.add(ring);

  const flash = new Mesh(sph(0.3, 14, 10), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
  flash.position.set(0, 0.4, -0.2);
  flash.visible = false;
  B.chest.add(flash);
  rig.cloakHide.push(ring, out, front, sun, pupils);

  const cols = POWER_TYPES.map((T) => new Color(tint(T.glow)));
  const col = cols[0].clone();
  let spin = 0, notch = 0, lookN = 0, ringTurn = 0;
  return (r, c, dt, t, hero) => {
    const st = hero?.state, sh = hero?.ctx?.shadows;
    syncRig(r, hero);
    const type = r.ptype | 0;
    col.lerp(cols[type] || cols[0], Math.min(1, dt * 5));
    const ai = hero ? voidPulse.k : 0; // VOID is talking: the core beats with the words
    const pulse = 1.3 + Math.sin(t * 2.4) * 0.15 + ai * 1.1;
    sun.scale.set(1 + ai * 0.5, 1 + ai * 0.5, 0.35 + ai * 0.2);
    mat.color.copy(col).multiplyScalar(pulse);
    if (hero) myGlow.copy(mat.color);
    hm.color.copy(col).multiplyScalar(0.55 + Math.sin(t * 2.4) * 0.08);
    tailStep(c, dt, t, r.a.lean);
    // the ring: a slow drift, and a hard clunk round by one moon each time it learns something
    const n = r.moons | 0;
    const seen = sh ? sh.adapt.turns : n;
    if (seen !== lookN && n > 0) notch += Math.PI * 2 / MOONS;
    lookN = seen;
    spin += dt * (st?.frozen ? 1.6 : 0.12);
    ringTurn = damp(ringTurn, notch, 14, dt);
    turn.rotation.z = -(spin + ringTurn);
    lit.visible = n > 0;
    lit.geometry.setDrawRange(0, n * perMoon);
    ring.position.y = 0.62 + Math.sin(t * 1.4) * 0.025;
    ring.rotation.x = Math.min(0.9, r.a.lean) * 0.35;
    // SUPERNOVA: the sun in his chest flashes white
    if (st && st.blastT > 0) st.blastT -= dt;
    if (st && st.novaT > 0) {
      st.novaT -= dt;
      flash.visible = !r.cloaked;
      const k = Math.max(0, st.novaT / 0.9);
      flash.scale.setScalar(1 + (1 - k) * 2.5 + Math.sin(t * 60) * 0.2);
      flash.material.opacity = k;
    } else flash.visible = false;
    if (!hero || r.cloaked) return;
    // dark smoke off his boots and coat, and the odd star
    const b = hero.ctrl.pos;
    if (Math.random() < dt * 9) hero.fx.particle(b.x + (Math.random() - 0.5) * 0.7, b.y + 0.1 + Math.random() * 0.3, b.z + (Math.random() - 0.5) * 0.7, 0, 0.6 + Math.random() * 0.5, 0, 0.8, 0.045, 0.01, 0x1a1428, false, 0.5);
    if (Math.random() < dt * 6) hero.fx.particle(b.x - hero.fwd.x * 0.4 + (Math.random() - 0.5), b.y + 0.3 + Math.random() * 1.6, b.z - hero.fwd.z * 0.4 + (Math.random() - 0.5), 0, 0.3, 0, 0.8, 0.035, 0, Math.random() < 0.5 ? 0xffffff : POWER_TYPES[type].glow);
  };
}
