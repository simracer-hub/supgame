// The Wardrobe: hats (worn per hero), movement trails and knockout effects, bought with
// coins. Purely for show. What you wear is packed into one "look" number together with
// your colour scheme (see progress.lookOf), so friends in multiplayer see it too.
import { Mesh } from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline, glow } from '../renderer/materials.js';
import { box, sph, cyl, cap, dome, tor, cone, ico } from './parts.js';

const INK = 0x1a1a20, RED = 0xe8323c, WHITE = 0xf6f3ea, GOLD = 0xffc533, BLUE = 0x2f6bff, GREEN = 0x3fae4a, PINK = 0xff7ac0, ORANGE = 0xff8a1f, WOOD = 0x8a5a34, PURPLE = 0x7a3cff;

// Hats are built for a head 0.2 m in radius, with y = 0 where the brim sits. -z is forward.
export const HATS = [
  null,
  { id: 'party', name: 'Party Hat', cost: 60, icon: '\ud83e\udd73', build(p) {
    p.add(cone(0.13, 0.34, 14), PINK, { y: 0.2 });
    for (let i = 0; i < 7; i++) p.add(sph(0.022, 6, 5), [GOLD, BLUE, WHITE][i % 3], { x: Math.cos(i * 2.4) * (0.1 - i * 0.012), y: 0.08 + i * 0.035, z: Math.sin(i * 2.4) * (0.1 - i * 0.012) });
    p.add(ico(0.045, 1), GOLD, { y: 0.38 });
  } },
  { id: 'cone', name: 'Traffic Cone', cost: 80, icon: '\ud83d\udea7', build(p) {
    p.add(box(0.44, 0.03, 0.44), ORANGE, { y: 0.02 });
    p.add(cyl(0.04, 0.16, 0.42, 14), ORANGE, { y: 0.24 });
    p.add(cyl(0.083, 0.112, 0.1, 14), WHITE, { y: 0.26 });
  } },
  { id: 'cap', name: 'Propeller Cap', cost: 90, icon: '\ud83e\udde2', build(p) {
    p.add(dome(0.215, 14, 6), RED, {});
    p.add(dome(0.219, 14, 6), BLUE, { sx: 0.45 });
    p.add(box(0.24, 0.025, 0.17), GOLD, { y: 0.01, z: -0.25 });
    p.add(cyl(0.012, 0.012, 0.08, 6), INK, { y: 0.25 });
    p.add(box(0.34, 0.012, 0.05), GOLD, { y: 0.29, rx: 0.2 });
  } },
  { id: 'chef', name: 'Chef Hat', cost: 100, icon: '\ud83d\udc68\u200d\ud83c\udf73', build(p) {
    p.add(cyl(0.2, 0.19, 0.16, 16), WHITE, { y: 0.08 });
    for (let i = 0; i < 6; i++) p.add(sph(0.12, 10, 7), WHITE, { x: Math.cos(i * 1.047) * 0.12, y: 0.24, z: Math.sin(i * 1.047) * 0.12 });
    p.add(sph(0.15, 10, 7), WHITE, { y: 0.3 });
  } },
  { id: 'cat', name: 'Cat Ears', cost: 110, icon: '\ud83d\udc31', build(p) {
    p.add(tor(0.2, 0.018, 5, 20), INK, { rx: 0, y: 0.01 });
    for (const s of [-1, 1]) {
      p.add(cone(0.075, 0.17, 4), INK, { x: s * 0.13, y: 0.22, rz: -s * 0.25, ry: 0.78 });
      p.add(cone(0.045, 0.11, 4), PINK, { x: s * 0.13, y: 0.21, z: -0.03, rz: -s * 0.25, ry: 0.78 });
    }
  } },
  { id: 'bunny', name: 'Bunny Ears', cost: 120, icon: '\ud83d\udc30', build(p) {
    p.add(tor(0.2, 0.018, 5, 20), WHITE, { y: 0.01 });
    for (const s of [-1, 1]) {
      p.add(cap(0.055, 0.28, 8), WHITE, { x: s * 0.09, y: 0.36, rz: -s * 0.18 });
      p.add(cap(0.03, 0.22, 6), PINK, { x: s * 0.09, y: 0.36, z: -0.035, rz: -s * 0.18 });
    }
  } },
  { id: 'straw', name: 'Straw Hat', cost: 120, icon: '\ud83d\udc52', build(p) {
    p.add(cyl(0.36, 0.38, 0.03, 22), 0xe8c66a, { y: 0.02 });
    p.add(cyl(0.18, 0.21, 0.16, 16), 0xe8c66a, { y: 0.1 });
    p.add(cyl(0.213, 0.216, 0.05, 16), RED, { y: 0.06 });
  } },
  { id: 'phones', name: 'Headphones', cost: 140, icon: '\ud83c\udfa7', build(p) {
    p.add(tor(0.225, 0.026, 6, 24), INK, { y: -0.03 });
    for (const s of [-1, 1]) {
      p.add(cyl(0.085, 0.085, 0.07, 14), INK, { x: s * 0.23, y: -0.1, rz: Math.PI / 2 });
      p.add(cyl(0.055, 0.055, 0.075, 14), RED, { x: s * 0.235, y: -0.1, rz: Math.PI / 2 });
    }
  } },
  { id: 'top', name: 'Top Hat', cost: 150, icon: '\ud83c\udfa9', build(p) {
    p.add(cyl(0.32, 0.32, 0.025, 22), INK, { y: 0.02 });
    p.add(cyl(0.2, 0.18, 0.32, 18), INK, { y: 0.18 });
    p.add(cyl(0.187, 0.186, 0.06, 18), RED, { y: 0.07 });
  } },
  { id: 'santa', name: 'Winter Hat', cost: 150, icon: '\ud83c\udf85', build(p) {
    p.add(tor(0.19, 0.05, 7, 18), WHITE, { y: 0.03, rx: Math.PI / 2 });
    p.add(cone(0.19, 0.3, 14), RED, { y: 0.18 });
    p.add(cone(0.09, 0.22, 10), RED, { x: 0.1, y: 0.32, rz: -1.2 });
    p.add(sph(0.055, 8, 6), WHITE, { x: 0.22, y: 0.34 });
  } },
  { id: 'grad', name: 'Graduation Cap', cost: 170, icon: '\ud83c\udf93', build(p) {
    p.add(cyl(0.2, 0.2, 0.12, 16), INK, { y: 0.06 });
    p.add(box(0.46, 0.025, 0.46), INK, { y: 0.14, ry: 0.785 });
    p.add(cyl(0.008, 0.008, 0.2, 5), GOLD, { x: 0.24, y: 0.05 });
    p.add(cyl(0.02, 0.03, 0.06, 6), GOLD, { x: 0.24, y: -0.06 });
  } },
  { id: 'pirate', name: 'Pirate Hat', cost: 200, icon: '\ud83c\udff4\u200d\u2620\ufe0f', build(p) {
    p.add(cyl(0.2, 0.22, 0.14, 14), INK, { y: 0.07 });
    p.add(cyl(0.36, 0.3, 0.16, 18, 1), INK, { y: 0.1, z: -0.02, sz: 0.55 });
    p.add(cyl(0.365, 0.362, 0.025, 18, 1), GOLD, { y: 0.18, z: -0.02, sz: 0.56 });
    p.add(sph(0.05, 8, 7), WHITE, { y: 0.12, z: -0.21, sz: 0.5 });
    p.add(box(0.14, 0.02, 0.02), WHITE, { y: 0.06, z: -0.21, rz: 0.5 });
    p.add(box(0.14, 0.02, 0.02), WHITE, { y: 0.06, z: -0.21, rz: -0.5 });
  } },
  { id: 'horns', name: 'Viking Helmet', cost: 220, icon: '\ud83e\ude96', build(p) {
    p.add(dome(0.225, 14, 7), 0x9aa3b0, {});
    p.add(tor(0.225, 0.022, 5, 20), GOLD, { rx: Math.PI / 2, y: 0.01 });
    p.add(box(0.03, 0.22, 0.03), GOLD, { y: 0.12, z: -0.18, rx: 0.6 });
    for (const s of [-1, 1]) {
      p.add(cone(0.055, 0.17, 8), WHITE, { x: s * 0.28, y: 0.1, rz: -s * 1.2 });
      p.add(cone(0.035, 0.16, 8), WHITE, { x: s * 0.36, y: 0.21, rz: -s * 0.15 });
    }
  } },
  { id: 'wizard', name: 'Wizard Hat', cost: 250, icon: '\ud83e\uddd9', build(p) {
    p.add(cyl(0.38, 0.4, 0.025, 22), PURPLE, { y: 0.02, rx: 0.06 });
    p.add(cone(0.2, 0.34, 16), PURPLE, { y: 0.18 });
    p.add(cone(0.1, 0.26, 12), PURPLE, { x: 0.02, y: 0.38, z: 0.05, rx: 0.5 });
    p.add(cyl(0.193, 0.2, 0.04, 16), GOLD, { y: 0.04 });
    p.add(ico(0.035, 0), GOLD, { x: 0.08, y: 0.18, z: -0.12 });
    p.add(ico(0.028, 0), GOLD, { x: -0.07, y: 0.26, z: -0.08 });
  } },
  { id: 'pineapple', name: 'Pineapple', cost: 260, icon: '\ud83c\udf4d', build(p) {
    p.add(sph(0.17, 10, 8), 0xf0b429, { y: 0.17, sy: 1.25 });
    for (let i = 0; i < 9; i++) p.add(cone(0.035, 0.22, 4), GREEN, { x: Math.cos(i * 0.7) * 0.05, y: 0.46, z: Math.sin(i * 0.7) * 0.05, rz: -Math.cos(i * 0.7) * 0.6, rx: Math.sin(i * 0.7) * 0.6 });
  } },
  { id: 'unicorn', name: 'Unicorn Horn', cost: 300, icon: '\ud83e\udd84', build(p) {
    p.add(cone(0.05, 0.36, 10), GOLD, { y: 0.24, z: -0.12, rx: -0.35 });
    for (let i = 0; i < 4; i++) p.add(tor(0.042 - i * 0.008, 0.009, 4, 12), WHITE, { y: 0.12 + i * 0.07, z: -0.08 - i * 0.026, rx: Math.PI / 2 - 0.35 });
    for (let i = 0; i < 6; i++) p.add(ico(0.075, 1), [PINK, 0x7fd3ff, PURPLE][i % 3], { y: 0.1 - i * 0.06, z: 0.08 + i * 0.03 });
  } },
  { id: 'halo', name: 'Halo', cost: 400, icon: '\ud83d\ude07', glow: GOLD, build(p) {
    p.add(tor(0.2, 0.022, 6, 28), GOLD, { y: 0.34, rx: Math.PI / 2 });
  } },
  { id: 'crown', name: 'Golden Crown', cost: 600, icon: '\ud83d\udc51', build(p) {
    p.add(cyl(0.205, 0.195, 0.1, 18, 1), GOLD, { y: 0.06 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      p.add(cone(0.05, 0.14, 4), GOLD, { x: Math.sin(a) * 0.18, y: 0.17, z: -Math.cos(a) * 0.18 });
      p.add(ico(0.026, 1), [RED, BLUE, GREEN][i % 3], { x: Math.sin(a) * 0.2, y: 0.07, z: -Math.cos(a) * 0.2 });
    }
  } },
];

export const TRAILS = [
  null,
  { id: 'spark', name: 'Sparkles', cost: 100, icon: '\u2728', cols: [0xfff3b0, 0xffffff, 0xffd23f], glow: true, size: 0.1, rise: 0.8, life: 0.7 },
  { id: 'smoke', name: 'Smoke', cost: 100, icon: '\ud83d\udca8', cols: [0x9a97a6, 0x77748a, 0xbbb8c8], glow: false, size: 0.32, rise: 0.8, life: 0.8 },
  { id: 'bubbles', name: 'Bubbles', cost: 140, icon: '\ud83e\udee7', cols: [0x9fe8ff, 0xd6f6ff, 0x7fc8ff], glow: true, size: 0.13, rise: 2.4, life: 1.1 },
  { id: 'fire', name: 'Fire', cost: 200, icon: '\ud83d\udd25', cols: [0xff5a1a, 0xffb020, 0xff2a1a], glow: true, size: 0.26, rise: 2.2, life: 0.5 },
  { id: 'ice', name: 'Ice', cost: 200, icon: '\u2744\ufe0f', cols: [0xbfefff, 0x7fd3ff, 0xffffff], glow: true, size: 0.16, rise: -1.2, life: 0.8 },
  { id: 'toxic', name: 'Toxic', cost: 220, icon: '\u2623\ufe0f', cols: [0x7cff4a, 0x3fae2a, 0xc8ff6a], glow: true, size: 0.22, rise: 1, life: 0.8 },
  { id: 'gold', name: 'Gold Dust', cost: 300, icon: '\ud83c\udf1f', cols: [0xffc533, 0xffe08a, 0xffa31a], glow: true, size: 0.09, rise: -0.6, life: 1.2 },
  { id: 'rainbow', name: 'Rainbow', cost: 450, icon: '\ud83c\udf08', cols: [0xff3b3b, 0xff9a2a, 0xffe23a, 0x4adf5a, 0x3a9bff, 0xa65aff], glow: true, size: 0.2, rise: 0.2, life: 0.9 },
];

export const KO_FX = [
  null,
  { id: 'confetti', name: 'Confetti', cost: 120, icon: '\ud83c\udf8a' },
  { id: 'coins', name: 'Coin Shower', cost: 160, icon: '\ud83e\ude99' },
  { id: 'ice', name: 'Deep Freeze', cost: 200, icon: '\ud83e\uddca' },
  { id: 'rings', name: 'Rainbow Rings', cost: 260, icon: '\ud83e\ude90' },
  { id: 'firework', name: 'Fireworks', cost: 350, icon: '\ud83c\udf86' },
];

// Where a hat goes on each hero: bone, y, z, size
const FIT = {
  glizzy: ['chest', 1.2, 0, 1.45], owais: ['head', 0.29, 0, 1], kid: ['head', 0.28, 0.02, 1.2], helion: ['head', 0.29, 0.02, 1.02],
  curry: ['head', 0.29, 0.01, 1.06], timepuh: ['head', 0.27, 0.02, 1.04], ghallung: ['head', 0.6, 0.02, 1.75], vexmor: ['head', 0.4, 0.01, 1.02], eclipse: ['head', 0.38, 0.03, 1.12],
};

/** Put hat number i on a rig (new models only; the rig is thrown away with the hat). */
export function wearHat(rig, i, fit) {
  const H = HATS[i];
  const f = fit || FIT[rig.def.id];
  if (!H || !f) return;
  const pb = new PartBuilder();
  H.build(pb);
  const geo = pb.build();
  const m = new Mesh(geo, H.glow ? glow(H.glow, 2.4) : toon(0xffffff, { vertexColors: true }));
  m.castShadow = !H.glow;
  m.position.set(0, f[1], f[2]);
  m.scale.setScalar(f[3]);
  if (!H.glow) m.add(new Mesh(geo, outline(0.02)));
  rig.bones[f[0]].add(m);
  rig.cloakHide.push(m);
  rig.hat = m;
}

let hue = 0;
/** Particles behind a moving hero. fx: effects, c: { pos, speed }. Called every step; cheap. */
export function trailStep(fx, i, c, dt) {
  const T = TRAILS[i];
  if (!T || c.speed < 5 || Math.random() > dt * 60 * Math.min(0.8, 0.25 + c.speed / 60)) return;
  hue++;
  const p = c.pos;
  fx.particle(p.x + (Math.random() - 0.5) * 0.5, p.y + 0.25 + Math.random() * 1.1, p.z + (Math.random() - 0.5) * 0.5,
    (Math.random() - 0.5) * 0.6, T.rise * (0.6 + Math.random() * 0.8), (Math.random() - 0.5) * 0.6,
    T.life, T.size, T.glow ? 0 : T.size * 1.8, T.cols[hue % T.cols.length], T.glow, 0.5);
}

/** A flourish where someone was just knocked out. */
export function koBurst(fx, i, x, y, z) {
  const K = KO_FX[i];
  if (!K) return;
  y += 1;
  switch (K.id) {
    case 'confetti':
      for (let k = 0; k < 6; k++) fx.burst(x, y, z, 6, 7, 1.3, 0.12, CONF[k], k & 1, 9, 6);
      break;
    case 'coins':
      fx.burst(x, y, z, 24, 6, 1.2, 0.16, 0xffc533, true, 14, 8);
      fx.ring(x, y - 0.8, z, 0.3, 3, 0.4, 0xffc533, 1, 2);
      break;
    case 'ice':
      fx.burst(x, y, z, 26, 9, 0.8, 0.24, 0xbfefff, true, 12, 3);
      fx.ring(x, y - 0.85, z, 0.4, 4, 0.5, 0x7fd3ff, 2, 2.5);
      break;
    case 'rings':
      for (let k = 0; k < 5; k++) fx.ring(x, y - 0.6 + k * 0.4, z, 0.3, 2 + k * 0.7, 0.4 + k * 0.1, CONF[k], 1.2, 2.5);
      break;
    default:
      fx.beam(x, y, z, x, y + 9, z, 0.08, 0xffd23f, 0.3);
      for (let k = 0; k < 3; k++) fx.burst(x, y + 8 + k, z, 16, 10, 1, 0.2, CONF[k * 2], true, 6, 0);
  }
}
const CONF = [0xff3b5c, 0x3a9bff, 0xffd23f, 0x4adf5a, 0xff7ac0, 0xa65aff];

