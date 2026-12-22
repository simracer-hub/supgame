// Landmarks, hero beacons and easter eggs. Solid parts are merged per chunk into one
// vertex-coloured mesh (+ one outline mesh); glowing parts into one glow mesh; moving
// parts (ferris wheel, turbines, neon sign) are small separate groups that animate.
import {
  BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, TorusGeometry, PlaneGeometry, OctahedronGeometry,
  Mesh, Group, MeshBasicMaterial, InstancedMesh, Color, Matrix4, CanvasTexture, SRGBColorSpace, DoubleSide,
} from 'three';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline } from '../renderer/materials.js';
import { chunkIndexAt, PLACES, BEACONS, SEA_EDGE, SEA_FLOOR } from './map.js';
import { FLAG_HAZARD, RAMP_PX, RAMP_NX } from '../physics/staticCollide.js';
import { containerStack } from './districts/docks.js';
import { makeRng } from '../core/math.js';
import { buildSkyFortress } from './skyFortress.js';
import { buildTrainLine } from './train.js';
import { buildExtras } from './extras.js';
import { COASTER } from './coaster.js';

/** Ferris wheel speed (events: 'ride out of control'). mul 1 = normal, 0 = stopped. */
export const FERRIS = { mul: 1, phase: 0, last: 0 };

const _cabM = new Matrix4();
let litMat = null;
let glowMat = null;
function landmarkMats() {
  if (!litMat) {
    litMat = toon(0xffffff, { vertexColors: true });
    glowMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
    glowMat.color.setScalar(2.6); // push above 1.0 so bloom picks it up
  }
  return { litMat, glowMat };
}

/** Every sign texture, so loading can upload them all before play. */
export const signTextures = [];

/** Comic sign: canvas text on a plane (one small texture per sign). */
export function makeSign(text, w, h, { bg = '#ffd23f', fg = '#111018', stroke = '#111018', font = 'bold italic', glow = false, lines = null, px = 512 } = {}) {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = Math.round((px * h) / w);
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.lineWidth = c.height * 0.06;
  g.strokeStyle = stroke;
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, c.width - g.lineWidth, c.height - g.lineWidth);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const rows = lines || [text];
  const lh = (c.height * 0.8) / rows.length;
  rows.forEach((row, i) => {
    const size = Math.min(lh * 0.8, (c.width * 0.9) / Math.max(4, row.length * 0.55));
    g.font = `${font} ${size}px "Futura", "Arial Black", Impact, sans-serif`;
    g.fillText(row, c.width / 2, c.height * 0.1 + lh * (i + 0.5));
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  signTextures.push(t);
  const m = new MeshBasicMaterial({ map: t, side: DoubleSide, fog: true, toneMapped: false });
  if (glow) m.color.setScalar(1.8);
  return new Mesh(new PlaneGeometry(w, h), m);
}

export class LandmarkKit {
  constructor(city) {
    this.city = city;
    this.solid = new Map();
    this.glow = new Map();
    this.animated = []; // { obj, update(t, dt) }
    this.chimneyTops = [];
  }

  _pb(map, x, z) {
    const i = chunkIndexAt(x, z);
    let pb = map.get(i);
    if (!pb) map.set(i, (pb = new PartBuilder()));
    return pb;
  }

  /** Solid toon part in world coordinates (t.x/y/z = centre). */
  part(geo, color, t) {
    this._pb(this.solid, t.x || 0, t.z || 0).add(geo, color, t);
  }

  glowPart(geo, color, t) {
    this._pb(this.glow, t.x || 0, t.z || 0).add(geo, color, t);
  }

  /** A movable group placed at (x, y, z); add children in local space. */
  group(x, y, z, update) {
    const g = new Group();
    g.position.set(x, y, z);
    this.city.object(g);
    if (update) this.animated.push({ obj: g, update });
    return g;
  }

  finish() {
    const { litMat: lit, glowMat: gm } = landmarkMats();
    for (const [i, pb] of this.solid) {
      const geo = pb.build();
      if (!geo) continue;
      const m = new Mesh(geo, lit);
      m.castShadow = true;
      m.receiveShadow = true;
      this.city.objectInChunk(m, i);
      this.city.objectInChunk(new Mesh(geo, outline(0.12)), i, true);
    }
    for (const [i, pb] of this.glow) {
      const geo = pb.build();
      if (geo) this.city.objectInChunk(new Mesh(geo, gm), i);
    }
  }
}

// ------------------------------------------------------------------------------------
// The landmarks themselves
// ------------------------------------------------------------------------------------

export function reserveLandmarks(city) {
  const r = (p, hw, hd = hw) => city.reserve(p.x - hw, p.z - hd, p.x + hw, p.z + hd);
  r(PLACES.marketSquare, 30);
  r(PLACES.station, 40, 30);
  r({ x: 32, z: 96 }, 14);
  r(PLACES.bigScreen, 26);
  r(PLACES.bank, 26);
  r(PLACES.mall, 30);
  r(PLACES.cinema, 26);
  r({ x: 0, z: -480 }, 30);
  r({ x: 96, z: -352 }, 20); // neon sign plaza
  r(PLACES.containerYard, 60);
  r(PLACES.foodFactory, 30);
  r(PLACES.factoryFloor, 30);
  r({ x: 320, z: 160 }, 20);
  r(PLACES.lake, 70, 55);
  r(PLACES.ferrisWheel, 40);
  r(COASTER, 46, 38); // rollercoaster
  r(PLACES.pitch, 50, 34);
  r(PLACES.skatepark, 30);
  r(PLACES.pettingZoo, 30);
  r(PLACES.quarry, 60);
  r(PLACES.scrapyard, 30);
  r(PLACES.code67, 14);
  r(PLACES.foodTruck, 8);
  r(PLACES.turbines, 80, 60);
  city.reserve(548, -720, 572, 720); // motorway bridge
  for (const p of TOXIC_POOLS) r({ x: p[0], z: p[1] }, 11);
}

const TOXIC_POOLS = [[380, 262], [420, -300], [220, 40]];

export function buildLandmarks(city, lm) {
  const rng = makeRng(4242);
  const W = city.world;

  // ---------------- DOCKS ----------------
  // Quay wall along the sea edge.
  city.box(SEA_EDGE - 3, SEA_FLOOR, -768, SEA_EDGE, 0, 768, 'plain', 0x6f737c, { outline: false });
  // Piers into the sea.
  for (const pz of [-300, 40, 360]) city.box(SEA_EDGE - 150, -0.6, pz - 9, SEA_EDGE - 3, 0, pz + 9, 'plain', 0x8b6a4a, { roof: 0x9b7a56, bottom: true });
  // Lighthouse (hero beacon) at the end of the middle pier.
  {
    const x = BEACONS[0].x, z = BEACONS[0].z;
    city.box(x - 7, -0.6, z - 7, x + 7, 0.4, z + 7, 'plain', 0x9a958c, { bottom: true });
    for (let i = 0; i < 6; i++) {
      const r0 = 3.4 - i * 0.32, r1 = 3.4 - (i + 1) * 0.32;
      lm.part(new CylinderGeometry(r1, r0, 4, 14), i % 2 ? 0xe8323c : 0xfff8e6, { x, y: 0.4 + i * 4 + 2, z });
    }
    lm.part(new CylinderGeometry(2.4, 2.4, 0.5, 14), 0x2b2f3a, { x, y: 24.7, z });
    lm.glowPart(new CylinderGeometry(1.5, 1.5, 2.4, 10), 0xffd23f, { x, y: 26.2, z });
    lm.part(new ConeGeometry(2.2, 2.2, 14), 0xe8323c, { x, y: 28.5, z });
    W.addBox(x - 3, 0, z - 3, x + 3, 29, z + 3);
  }
  // Gantry cranes along the quay.
  for (const cz of [-420, -160, 220, 480]) {
    const x = SEA_EDGE + 8;
    const legs = [[-6, -5], [6, -5], [-6, 5], [6, 5]];
    for (const [dx, dz] of legs) {
      lm.part(new BoxGeometry(1.2, 34, 1.2), 0xf2c14e, { x: x + dx, y: 17, z: cz + dz });
      W.addBox(x + dx - 0.6, 0, cz + dz - 0.6, x + dx + 0.6, 34, cz + dz + 0.6);
    }
    city.box(x - 34, 34, cz - 3, x + 10, 37, cz + 3, 'plain', 0xf2c14e, { bottom: true }); // boom (walkable)
    city.box(x - 4, 37, cz - 4, x + 4, 42, cz + 4, 'office', 0xe8e8e8); // cab
  }
  // Cargo ship moored by the north pier.
  {
    const sx = SEA_EDGE - 80, sz = -250;
    city.box(sx - 60, SEA_FLOOR, sz - 11, sx + 60, 5, sz + 11, 'plain', 0x2b3a55, { roof: 0x7a5a3a });
    city.box(sx + 30, 5, sz - 9, sx + 48, 20, sz + 9, 'office', 0xfff8e6); // bridge
    for (let i = 0; i < 7; i++) for (let j = 0; j < 2; j++) containerStack(city, rng, sx - 50 + i * 11, sz - 4 + j * 7, rng.int(1, 3), false);
  }
  // Food truck (Glizzy Gobbler's birthplace)
  {
    const p = PLACES.foodTruck;
    lm.part(new BoxGeometry(6, 3, 2.6), 0xfff1c4, { x: p.x, y: 2.1, z: p.z });
    lm.part(new BoxGeometry(2, 2.4, 2.6), 0xe8323c, { x: p.x + 4, y: 1.8, z: p.z });
    for (const dx of [-2, 2, 4]) lm.part(new CylinderGeometry(0.6, 0.6, 2.8, 10), 0x222222, { x: p.x + dx, y: 0.6, z: p.z, rx: Math.PI / 2 });
    const s = makeSign('HOT DOGS', 5, 1.2, { bg: '#e8323c', fg: '#ffd23f' });
    s.position.set(p.x, 4.4, p.z + 1.35);
    city.object(s);
    W.addBox(p.x - 3, 0, p.z - 1.3, p.x + 5, 3.6, p.z + 1.3);
  }
  // Container yard (Arc 1 boss arena): ring of stacks around an open floor.
  {
    const p = PLACES.containerYard;
    city.box(p.x - 60, 0, p.z - 60, p.x + 60, 0.1, p.z + 60, 'plain', 0x8f939b, { outline: false });
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      if (a % 6 === 0) continue; // entrances
      containerStack(city, rng, p.x + Math.cos(ang) * 50, p.z + Math.sin(ang) * 50, rng.int(2, 4), Math.abs(Math.cos(ang)) < 0.7);
    }
  }

  // ---------------- OLD TOWN ----------------
  {
    const p = PLACES.marketSquare;
    city.box(p.x - 30, 0, p.z - 30, p.x + 30, 0.15, p.z + 30, 'plain', 0xc9b79c, { outline: false });
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) city.prop('stall', p.x - 18 + i * 12, 0.15, p.z - 14 + j * 14, 0, 1, [0xffffff, 0xffe0e0, 0xe0f0ff][j]);
    // Market clock (the stopwatch stall is the gold one)
    lm.part(new CylinderGeometry(0.4, 0.5, 7, 8), 0x2b2f3a, { x: p.x, y: 3.5, z: p.z });
    lm.part(new CylinderGeometry(1.4, 1.4, 0.5, 16), 0xfff8e6, { x: p.x, y: 7.6, z: p.z, rx: Math.PI / 2 });
    const s = PLACES.stopwatchStall;
    lm.glowPart(new TorusGeometry(0.6, 0.14, 6, 14), 0xffd23f, { x: s.x, y: 3.4, z: s.z });
    const sign = makeSign('CHIPS', 5, 1.4, { bg: '#2f6bff', fg: '#fff8e6' });
    sign.position.set(p.x + 30.2, 6, p.z + 10);
    sign.rotation.y = Math.PI / 2;
    city.object(sign);
  }

  // ---------------- DOWNTOWN ----------------
  // Station + clock tower (hero beacon)
  {
    const p = PLACES.station;
    city.box(p.x - 36, 0, p.z - 14, p.x + 36, 12, p.z + 22, 'office', 0xe8d8b8, { roof: 0x5d6d7e });
    lm.part(new CylinderGeometry(18, 18, 72, 16, 1, false, 0, Math.PI), 0x5d8aa8, { x: p.x, y: 12, z: p.z + 4, rz: Math.PI / 2, ry: 0 });
    const t = { x: 32, z: 96 };
    city.box(t.x - 6, 0, t.z - 6, t.x + 6, 48, t.z + 6, 'brick', 0xb5653a, { roof: 0x4a4f5c });
    for (const [dx, dz, ry] of [[0, 6.05, 0], [0, -6.05, Math.PI], [6.05, 0, Math.PI / 2], [-6.05, 0, -Math.PI / 2]]) {
      const face = makeClockFace();
      face.position.set(t.x + dx, 40, t.z + dz);
      face.rotation.y = ry;
      city.object(face);
    }
    lm.part(new ConeGeometry(8, 12, 4), 0x2b5a8c, { x: t.x, y: 54, z: t.z, ry: Math.PI / 4 });
    lm.glowPart(new OctahedronGeometry(1.4, 0), 0xffd23f, { x: t.x, y: 61.5, z: t.z });
  }
  // Big screen with the class credits
  {
    const p = PLACES.bigScreen;
    city.box(p.x - 18, 0, p.z - 4, p.x + 18, 30, p.z + 4, 'office', 0x2b2f3a);
    const screen = makeSign('', 32, 18, {
      bg: '#14122b', fg: '#ffd23f', stroke: '#ffd23f', glow: true, px: 768,
      lines: ['NOVAPORT HEROES', 'CREATED BY OUR CLASS', 'Issa \u2022 Adam \u2022 Subhan \u2022 Jiva \u2022 Huzzy', 'Affan \u2022 Ayaan \u2022 Aaryan \u2022 Zain'],
    });
    screen.position.set(p.x, 18, p.z + 4.1);
    city.object(screen);
  }
  // Novaport Bank
  {
    const p = PLACES.bank;
    city.box(p.x - 22, 0, p.z - 18, p.x + 22, 4, p.z + 18, 'plain', 0xe8e2d4); // steps/plinth
    city.box(p.x - 20, 4, p.z - 16, p.x + 20, 22, p.z + 14, 'office', 0xf2ead8, { roof: 0x8a8f99 });
    for (let i = 0; i < 8; i++) lm.part(new CylinderGeometry(1, 1, 14, 10), 0xfff8e6, { x: p.x - 17.5 + i * 5, y: 11, z: p.z + 16 });
    city.box(p.x - 21, 18, p.z + 14, p.x + 21, 22, p.z + 18, 'plain', 0xf2ead8, { bottom: true });
    const s = makeSign('NOVAPORT BANK', 22, 3, { bg: '#fff8e6', fg: '#2b5a8c' });
    s.position.set(p.x, 20, p.z + 18.05);
    city.object(s);
  }
  // Mall + cinema + Code 67 takeaway
  {
    const m = PLACES.mall;
    city.box(m.x - 28, 0, m.z - 24, m.x + 28, 16, m.z + 24, 'glass', 0xf78154);
    const s = makeSign('NOVA MALL', 20, 4, { bg: '#ff7ac8', fg: '#fff8e6' });
    s.position.set(m.x, 12, m.z - 24.1);
    s.rotation.y = Math.PI;
    city.object(s);
    const c = PLACES.cinema;
    city.box(c.x - 22, 0, c.z - 20, c.x + 22, 18, c.z + 20, 'plain', 0x6b3fd6);
    const cs = makeSign('CINEMA', 18, 5, { bg: '#111018', fg: '#ffd23f', stroke: '#ffd23f', glow: true });
    cs.position.set(c.x, 13, c.z - 20.1);
    cs.rotation.y = Math.PI;
    city.object(cs);
    const k = PLACES.code67;
    city.box(k.x - 7, 0, k.z - 6, k.x + 7, 7, k.z + 6, 'brick', 0xd4a373);
    const ks = makeSign('CODE 67', 9, 2.4, { bg: '#111018', fg: '#ff8a1f', stroke: '#ff8a1f', glow: true });
    ks.position.set(k.x, 5.5, k.z - 6.1);
    ks.rotation.y = Math.PI;
    city.object(ks);
  }

  // ---------------- SKYSCRAPER HEIGHTS ----------------
  // Novaport Tower: the highest point in the city (hero beacon at the top).
  {
    const x = 0, z = -480;
    city.box(x - 26, 0, z - 26, x + 26, 14, z + 26, 'office', 0xd9dde3);
    city.box(x - 16, 14, z - 16, x + 16, 160, z + 16, 'glass', 0x3d7ab8);
    city.box(x - 12, 160, z - 12, x + 12, 220, z + 12, 'glass', 0x5fa8d3);
    city.box(x - 15, 220, z - 15, x + 15, 228, z + 15, 'office', 0xe8e8e8); // observation deck
    city.box(x - 7, 228, z - 7, x + 7, 238, z + 7, 'glass', 0x88c5e8);
    lm.part(new CylinderGeometry(0.5, 1.4, 34, 8), 0xd0d4dc, { x, y: 255, z });
    lm.glowPart(new SphereGeometry(1.2, 10, 8), 0xff3355, { x, y: 273, z });
    W.addBox(x - 1.2, 238, z - 1.2, x + 1.2, 272, z + 1.2);
  }
  // Giant spinning neon sign
  {
    const p = { x: 96, z: -352 };
    city.box(p.x - 6, 0, p.z - 6, p.x + 6, 60, p.z + 6, 'office', 0x2b2f3a);
    const g = lm.group(p.x, 74, p.z, (o, t) => (o.rotation.y = t * 0.5));
    const sign = makeSign('NOVAPORT', 30, 8, { bg: '#14122b', fg: '#63e6ff', stroke: '#ff7ac8', glow: true });
    const back = sign.clone();
    back.rotation.y = Math.PI;
    g.add(sign, back);
    const pole = new Mesh(new CylinderGeometry(0.6, 0.6, 14, 8), toon(0x2b2f3a));
    pole.position.y = -7;
    g.add(pole);
  }

  // ---------------- NOVAPORT PARK ----------------
  {
    const l = PLACES.lake;
    lm.part(new CylinderGeometry(60, 60, 0.1, 40), 0x4fa3e0, { x: l.x, y: 0.05, z: l.z, sx: 1.1, sz: 0.8 });
    // Ferris wheel
    const f = PLACES.ferrisWheel;
    lm.part(new BoxGeometry(1.2, 30, 1.2), 0xe8e8e8, { x: f.x, y: 15, z: f.z - 3, rz: 0.25 });
    lm.part(new BoxGeometry(1.2, 30, 1.2), 0xe8e8e8, { x: f.x, y: 15, z: f.z + 3, rz: -0.25 });
    W.addBox(f.x - 8, 0, f.z - 4, f.x + 8, 4, f.z + 4);
    // Rim + spokes: one merged mesh that rotates. Cabins: one instanced mesh whose
    // instances orbit with the wheel but stay upright.
    const rimPb = new PartBuilder();
    rimPb.add(new TorusGeometry(22, 0.6, 6, 40), 0xff7ac8);
    for (let i = 0; i < 6; i++) rimPb.add(new BoxGeometry(0.3, 44, 0.3), 0xfff8e6, { rz: (i / 6) * Math.PI });
    const { litMat: lit } = landmarkMats();
    const wheel = lm.group(f.x, 29, f.z, (o, t) => {
      // events can speed it up (ride out of control) or stop it
      FERRIS.phase += Math.min(0.1, Math.max(0, t - FERRIS.last)) * 0.12 * FERRIS.mul;
      FERRIS.last = t;
      o.rotation.z = FERRIS.phase;
    });
    wheel.add(new Mesh(rimPb.build(), lit));
    const cabMesh = new InstancedMesh(new BoxGeometry(2.4, 2.4, 2.4), toon(0xffffff, { instanced: true }), 12);
    const cabCol = new Color();
    for (let i = 0; i < 12; i++) cabMesh.setColorAt(i, cabCol.setHex([0xe8323c, 0xffd23f, 0x2f6bff, 0x3bb273][i % 4]));
    cabMesh.frustumCulled = false;
    const cabs = lm.group(f.x, 29, f.z, (o) => {
      const rot = FERRIS.phase;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + rot;
        _cabM.makeTranslation(Math.cos(a) * 22, Math.sin(a) * 22, 0);
        cabMesh.setMatrixAt(i, _cabM);
      }
      cabMesh.instanceMatrix.needsUpdate = true;
    });
    cabs.add(cabMesh);
    // Football pitch
    const pt = PLACES.pitch;
    const pitch = makePitch();
    pitch.position.set(pt.x, 0.04, pt.z);
    city.object(pitch);
    // Skatepark: ramps and a fun box
    const sk = PLACES.skatepark;
    city.box(sk.x - 26, 0, sk.z - 26, sk.x + 26, 0.1, sk.z + 26, 'plain', 0xb8b4ad, { outline: false });
    rampBox(city, lm, sk.x - 16, sk.z - 10, 10, 3, 14, RAMP_PX);
    rampBox(city, lm, sk.x + 16, sk.z - 10, 10, 3, 14, RAMP_NX);
    city.box(sk.x - 6, 0, sk.z + 6, sk.x + 6, 1.2, sk.z + 14, 'plain', 0xff7ac8);
    // Petting zoo pens
    const z0 = PLACES.pettingZoo;
    for (let i = 0; i < 6; i++) {
      city.prop('fence', z0.x - 10 + i * 4, 0, z0.z - 12, 0);
      city.prop('fence', z0.x - 10 + i * 4, 0, z0.z + 12, 0);
      city.prop('fence', z0.x - 12, 0, z0.z - 10 + i * 4, Math.PI / 2);
      city.prop('fence', z0.x + 12, 0, z0.z - 10 + i * 4, Math.PI / 2);
    }
    city.box(z0.x - 4, 0, z0.z - 3, z0.x + 4, 3.5, z0.z + 3, 'brick', 0xd4a373, { roof: 0x7a3b2e });
    const zs = makeSign('PETTING ZOO', 8, 1.6, { bg: '#3bb273', fg: '#fff8e6' });
    zs.position.set(z0.x, 4.5, z0.z + 12.2);
    city.object(zs);
  }

  // ---------------- INDUSTRIAL ZONE ----------------
  {
    // Water tower (hero beacon)
    const w = { x: 320, z: 160 };
    for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
      lm.part(new BoxGeometry(0.8, 24, 0.8), 0x5c6b5c, { x: w.x + dx, y: 12, z: w.z + dz });
    }
    lm.part(new CylinderGeometry(7, 7, 10, 16), 0x7d9a7d, { x: w.x, y: 29, z: w.z });
    lm.part(new ConeGeometry(7.6, 4, 16), 0x4f5a66, { x: w.x, y: 36, z: w.z });
    lm.glowPart(new OctahedronGeometry(1.2, 0), 0x9cff3b, { x: w.x, y: 39.5, z: w.z });
    W.addBox(w.x - 7, 24, w.z - 7, w.x + 7, 38, w.z + 7);
    for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) W.addBox(w.x + dx - 0.4, 0, w.z + dz - 0.4, w.x + dx + 0.4, 24, w.z + dz + 0.4);
    // Food factory
    const f = PLACES.foodFactory;
    city.box(f.x - 26, 0, f.z - 20, f.x + 26, 20, f.z + 20, 'industrial', 0xf2c14e, { roof: 0x4f5560 });
    const fs = makeSign('NOVAPORT FOODWORKS', 30, 4, { bg: '#fff8e6', fg: '#e8323c' });
    fs.position.set(f.x, 16, f.z + 20.1);
    city.object(fs);
    // Factory floor (Arc 2 arena): open slab with conveyor belts
    const ff = PLACES.factoryFloor;
    city.box(ff.x - 30, 0, ff.z - 30, ff.x + 30, 0.2, ff.z + 30, 'plain', 0x5a5f68, { outline: false });
    for (let i = 0; i < 3; i++) city.box(ff.x - 20, 0.2, ff.z - 16 + i * 16, ff.x + 20, 1.2, ff.z - 13 + i * 16, 'plain', 0x2b2f3a);
    // Toxic waste pools
    for (const [tx, tz] of TOXIC_POOLS) {
      lm.glowPart(new CylinderGeometry(9, 9, 0.12, 18), 0x5aff2a, { x: tx, y: 0.06, z: tz });
      city.world.addBox(tx - 8, -1, tz - 8, tx + 8, 0.05, tz + 8, FLAG_HAZARD);
    }
    // Scrapyard piles
    const sy = PLACES.scrapyard;
    for (let i = 0; i < 10; i++) {
      const x = sy.x + rng.range(-24, 24);
      const z = sy.z + rng.range(-24, 24);
      const h = rng.range(2, 6);
      city.box(x - 3, 0, z - 3, x + 3, h, z + 3, 'industrial', rng.pick([0x7d5a4a, 0x6b6259, 0x8a7f72]), { roof: 0x5c4a3c });
    }
  }

  // ---------------- OUTSKIRTS ----------------
  {
    // Motorway bridge (elevated deck running north-south) with ramps at each end
    const bx = 560;
    city.box(bx - 10, 14, -700, bx + 10, 16, 700, 'plain', 0x8a8f99, { bottom: true });
    for (let z = -672; z <= 672; z += 64) { // mid-block, never on a cross street
      lm.part(new BoxGeometry(3, 14, 3), 0x9a958c, { x: bx, y: 7, z });
      W.addBox(bx - 1.5, 0, z - 1.5, bx + 1.5, 14, z + 1.5);
    }
    city.road(bx - 9, -700, bx + 9, 700, 'z', 16.03);
    // Quarry: stepped rocky terraces and boulders
    const q = PLACES.quarry;
    for (let i = 0; i < 4; i++) {
      const s = 56 - i * 12;
      city.box(q.x - s, 0, q.z - s, q.x + s, 3 + i * 3, q.z - s + 10, 'plain', 0xb59a78, { roof: 0xc9ad88 });
      city.box(q.x - s, 0, q.z + s - 10, q.x + s, 3 + i * 3, q.z + s, 'plain', 0xb59a78, { roof: 0xc9ad88 });
    }
    // (the boulders are breakable: see world/quarry.js; a few big fixed ones stay)
    for (let i = 0; i < 4; i++) city.prop('rock', q.x + rng.range(-38, 38), 0, q.z + rng.range(-28, -22), rng.range(0, 6), rng.range(1.8, 2.6));
    // Wind turbines
    const t = PLACES.turbines;
    const rpb = new PartBuilder();
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      rpb.add(new BoxGeometry(1.2, 20, 0.3), 0xffffff, { x: -Math.sin(a) * 10, y: Math.cos(a) * 10, rz: a });
    }
    rpb.add(new SphereGeometry(1.4, 8, 6), 0xf4f4f4);
    const rotorGeo = rpb.build();
    for (let i = 0; i < 5; i++) {
      const x = t.x + (i % 3) * 50 - 50;
      const z = t.z + Math.floor(i / 3) * 70 + rng.range(-10, 10);
      lm.part(new CylinderGeometry(1, 1.8, 50, 10), 0xf4f4f4, { x, y: 25, z });
      W.addBox(x - 1.5, 0, z - 1.5, x + 1.5, 50, z + 1.5);
      const rotor = lm.group(x, 50, z - 1.6, (o, tt) => (o.rotation.z = tt * 1.4 + i));
      rotor.add(new Mesh(rotorGeo, landmarkMats().litMat));
    }
  }
  buildTrainLine(city, lm);
  buildExtras(city, lm);
  buildSkyFortress(city, lm);
}

function rampBox(city, lm, cx, cz, len, h, width, dir) {
  const x0 = cx - len / 2, x1 = cx + len / 2;
  city.world.addRamp(x0, 0, cz - width / 2, x1, h, cz + width / 2, dir);
  // visual: a tilted deck plank over the collision ramp
  lm.part(new BoxGeometry(len, 0.3, width), 0xff7ac8, {
    x: cx, y: h / 2, z: cz, rz: (dir === RAMP_PX ? 1 : -1) * Math.atan2(h, len),
    sx: Math.hypot(len, h) / len,
  });
}

function makeClockFace() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff8e6';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#111018';
  g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.fillStyle = '#111018';
    g.fillRect(64 + Math.cos(a) * 48 - 3, 64 + Math.sin(a) * 48 - 3, 6, 6);
  }
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64, 24);
  g.moveTo(64, 64);
  g.lineTo(92, 64);
  g.stroke();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  signTextures.push(t);
  const m = new MeshBasicMaterial({ map: t, transparent: true, fog: true });
  return new Mesh(new PlaneGeometry(9, 9), m);
}

function makePitch() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#4fae3a' : '#5cbf45';
    g.fillRect(i * 32, 0, 32, 160);
  }
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.strokeRect(6, 6, 244, 148);
  g.beginPath();
  g.moveTo(128, 6);
  g.lineTo(128, 154);
  g.stroke();
  g.beginPath();
  g.arc(128, 80, 22, 0, Math.PI * 2);
  g.stroke();
  g.strokeRect(6, 50, 30, 60);
  g.strokeRect(220, 50, 30, 60);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  signTextures.push(t);
  const m = toon(0xffffff, { map: t });
  const mesh = new Mesh(new PlaneGeometry(90, 56), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}
