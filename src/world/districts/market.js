// MARKET SQUARE (Old Town): a paved square filling four blocks. Painted townhouses and
// shops close it in on every side, with a wide way in from each street. Inside: a striped
// market, a clock, a garden with a fountain, a bandstand and a cafe terrace.
// People walk straight across on the lines 7.4 m either side of the middle, so nothing
// solid stands on those. Uses its own random numbers: the rest of the city never shifts.
import { BoxGeometry, CylinderGeometry, ConeGeometry, OctahedronGeometry, TorusGeometry } from 'three';
import { makeRng } from '../../core/math.js';
import { PLACES } from '../map.js';
import { FLAG_SOLID } from '../../physics/staticCollide.js';
import { lamps, splitRow, streetLife, spot, PAVEMENT_H as Y } from './common.js';

/** Kerb to kerb. */
export const MARKET = { x0: -314, z0: 6, x1: -198, z1: 122, cx: -256, cz: 64 };

const PAINT = [0xe07a5f, 0xf2cc6b, 0x7fb8c9, 0xe8b4a0, 0x9cc28a, 0xb5653a, 0xf0e2c4, 0xc98bb0, 0x6f9fd0, 0xd98a4a];
const DOORS = [0x2f4f8f, 0x8b1e2a, 0x2f6b3a, 0x1f1f24, 0x6a3fa0, 0x1a7a7a];
const AWNINGS = [0xe8323c, 0x2f6fd0, 0x2f9a4a, 0xff7a2a, 0x8a3fc4, 0x1aa3a3];
const ROOFS = [0x5a4a4a, 0x4a4f5c, 0x7a4a3a];
const flat = { outline: false, collide: false, sides: false };

export function buildMarket(city, lm, makeSign) {
  const rng = makeRng(1564);
  const W = city.world;
  const M = MARKET;
  const X0 = M.x0 + 3, X1 = M.x1 - 3, Z0 = M.z0 + 3, Z1 = M.z1 - 3; // building lines
  const D = 10; // house depth
  const GAP = 12; // half width of the four ways in

  // ---- ground: pavement round the outside, warm stone inside with a grid of brick bands
  for (const [a, b] of [[M.x0, M.cx], [M.cx, M.x1]]) {
    city.box(a, 0, M.z0, b, Y, M.z1, 'plain', 0xb0a89c, { outline: false });
    const ia = Math.max(a, X0 + D), ib = Math.min(b, X1 - D);
    city.box(ia, Y, Z0 + D, ib, Y + 0.03, Z1 - D, 'plain', 0xd8c4a0, flat);
    for (let z = Z0 + D + 5; z < Z1 - D; z += 10) city.box(ia, Y, z - 0.35, ib, Y + 0.06, z + 0.35, 'plain', 0xb06a4c, flat);
  }
  for (let x = X0 + D + 5; x < X1 - D; x += 10) city.box(x - 0.35, Y, Z0 + D, x + 0.35, Y + 0.06, Z1 - D, 'plain', 0xb06a4c, flat);
  const b = { ...M, w: M.x1 - M.x0, d: M.z1 - M.z0 };
  // the usual street dressing, but nothing in the middle of the ways in
  const kerb = { prop: (t, x, ...r) => { if (Math.abs(x - M.cx) > GAP && Math.abs(r[1] - M.cz) > GAP) city.prop(t, x, ...r); } };
  lamps(kerb, b, 20, 'parkLamp');
  streetLife(kerb, b, { every: 20, trees: false });

  // ---- townhouses: shops on the square side, front doors on the street side
  const front = (x, z, rot, shop) => {
    const h = spot(x, z);
    const n = Math.floor(h * 100);
    if (h < shop) {
      city.prop('shopWindow', x, Y, z, rot);
      city.prop('awning', x, Y, z, rot, 1, AWNINGS[n % AWNINGS.length]);
    } else city.prop('frontDoor', x, Y, z, rot, 1, DOORS[n % DOORS.length]);
    if (h > 0.25) city.prop('windowBox', x, Y, z, rot);
  };
  let last = -1;
  const house = (x0, z0, x1, z1) => {
    let c = rng.int(0, PAINT.length - 1);
    if (c === last) c = (c + 1) % PAINT.length;
    last = c;
    const h = rng.range(7.5, 12);
    city.box(x0, Y, z0, x1, Y + h, z1, 'brick', PAINT[c], { roof: rng.pick(ROOFS) });
    if (rng.chance(0.4)) {
      const cx = rng.range(x0 + 1, x1 - 1.9), cz = rng.range(z0 + 1, z1 - 1.9);
      city.box(cx, Y + h, cz, cx + 0.9, Y + h + 1.6, cz + 0.9, 'brick', 0x8b4c39, { roof: 0x333333 });
    }
  };
  // west and east rows run along z, north and south rows along x, all broken by the ways in
  for (const z0 of [Z0, M.cz + GAP]) {
    for (const [p, w] of splitRow(rng, M.cz - GAP - Z0, 5.5, 8.5)) {
      const z = z0 + p, m = z + w / 2;
      house(X0, z, X0 + D, z + w);
      house(X1 - D, z, X1, z + w);
      front(X0, m, -Math.PI / 2, 0.3);
      front(X1, m, Math.PI / 2, 0.3);
      if (m > Z0 + D + 2 && m < Z1 - D - 2) {
        front(X0 + D, m, Math.PI / 2, 0.75);
        front(X1 - D, m, -Math.PI / 2, 0.75);
      }
    }
  }
  for (const x0 of [X0 + D, M.cx + GAP]) {
    for (const [p, w] of splitRow(rng, M.cx - GAP - X0 - D, 5.5, 8.5)) {
      const x = x0 + p, m = x + w / 2;
      house(x, Z0, x + w, Z0 + D);
      house(x, Z1 - D, x + w, Z1);
      front(m, Z0, Math.PI, 0.3);
      front(m, Z1, 0, 0.3);
      front(m, Z0 + D, 0, 0.75);
      front(m, Z1 - D, Math.PI, 0.75);
    }
  }

  // ---- the chip shop's sign, up on the west side
  const chips = makeSign('CHIPS', 5, 1.4, { bg: '#2f6bff', fg: '#fff8e6' });
  chips.position.set(X0 + D + 0.12, 5.6, 86);
  chips.rotation.y = Math.PI / 2;
  city.object(chips);

  // ---- arches over the east and south ways in
  const arch = (x, z, alongZ) => {
    const box = (u0, y0, u1, y1, t, c) => (alongZ
      ? city.box(x - t, y0, z + u0, x + t, y1, z + u1, 'brick', c, { roof: 0x4a4f5c, bottom: true })
      : city.box(x + u0, y0, z - t, x + u1, y1, z + t, 'brick', c, { roof: 0x4a4f5c, bottom: true }));
    box(-GAP, Y, -GAP + 1.8, 8.4, 0.9, 0xb5653a);
    box(GAP - 1.8, Y, GAP, 8.4, 0.9, 0xb5653a);
    box(-GAP + 1.8, 6, GAP - 1.8, 8, 0.6, 0xc27a4f);
    const s = makeSign('MARKET SQUARE', 14, 1.7, { bg: '#1f5a3a', fg: '#ffd23f', stroke: '#ffd23f' });
    s.position.set(alongZ ? x + 0.68 : x, 7, alongZ ? z : z + 0.68);
    if (alongZ) s.rotation.y = Math.PI / 2;
    city.object(s);
  };
  arch(X1 - 1, M.cz, true);
  arch(M.cx, Z1 - 1, false);

  // ---- the market clock, right in the middle
  {
    const x = M.cx, z = M.cz;
    const ink = 0x2b2f3a, green = 0x1f5a3a, gold = 0xd9a520;
    lm.part(new CylinderGeometry(1.5, 1.7, 0.5, 8), 0x9a958c, { x, y: Y + 0.25, z });
    lm.part(new CylinderGeometry(1.0, 1.2, 0.5, 8), 0xb8b0a4, { x, y: Y + 0.75, z });
    lm.part(new CylinderGeometry(0.28, 0.45, 6.4, 8), green, { x, y: 4.2, z });
    lm.part(new CylinderGeometry(0.55, 0.55, 0.25, 8), gold, { x, y: 2.6, z });
    lm.part(new BoxGeometry(2.3, 2.3, 2.3), green, { x, y: 8.4, z });
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, s = Math.sin(a), c = Math.cos(a);
      const at = (geo, col, u, v, d, rz = 0) => lm.part(geo, col, { x: x + s * d + c * u, y: 8.4 + v, z: z + c * d - s * u, ry: a, rz, order: 'YXZ' });
      lm.part(new CylinderGeometry(0.95, 0.95, 0.1, 16), 0xfff8e6, { x: x + s * 1.18, y: 8.4, z: z + c * 1.18, ry: a, rx: Math.PI / 2, order: 'YXZ' });
      at(new BoxGeometry(0.12, 0.7, 0.05), ink, 0, 0.3, 1.26);
      at(new BoxGeometry(0.5, 0.12, 0.05), ink, 0.22, 0, 1.26);
    }
    lm.part(new ConeGeometry(1.9, 1.5, 4), ink, { x, y: 10.3, z, ry: Math.PI / 4 });
    lm.part(new OctahedronGeometry(0.3, 0), gold, { x, y: 11.3, z });
    W.addBox(x - 1.4, 0, z - 1.4, x + 1.4, 1.1, z + 1.4, FLAG_SOLID);
    W.addBox(x - 0.4, 1.1, z - 0.4, x + 0.4, 7.2, z + 0.4, FLAG_SOLID);
    W.addBox(x - 1.2, 7.2, z - 1.2, x + 1.2, 9.7, z + 1.2, FLAG_SOLID);
  }

  // ---- north-west and south-west: the market, under strings of bunting
  const s = PLACES.stopwatchStall; // the gold one (Timepuh's)
  const kinds = ['stall', 'stallVeg', 'stallBread', 'stallFlower'];
  let n = 0;
  for (const z of [30, 41, 52, 76, 87]) {
    for (const x of [-292, -282, -272]) {
      const gold = x === s.x && z === s.z;
      city.prop(gold ? 'stallFlower' : kinds[(n * 3 + (n >> 2)) % 4], x, Y, z, z < 60 ? 0 : Math.PI, 1, gold ? 0xffd23f : 0xffffff);
      if (!gold && spot(x, z) > 0.45) city.prop(spot(z, x) > 0.5 ? 'crates' : 'barrels', x + 3.6, Y, z - 0.6, spot(x, z) * 6, 0.7, 0xd9a066);
      n++;
    }
  }
  for (const z of [35.5, 46.5, 81.5]) for (const x of [-292, -282, -272]) city.prop('bunting', x, Y, z);
  lm.glowPart(new TorusGeometry(0.6, 0.14, 6, 14), 0xffd23f, { x: s.x, y: 3.6, z: s.z });

  // ---- south-west corner: cafe terrace
  for (const [x, z, c] of [[-294, 97, 0], [-287, 101, 1], [-280, 97, 2], [-273, 101, 3]]) {
    city.prop('cafeTable', x, Y, z, spot(x, z) * 3, 1, [0xe8323c, 0x2f9a4a, 0x2f6fd0, 0xff8a2a][c]);
  }

  // ---- north-east: a garden round the fountain
  {
    const x = -229, z = 37;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const gx = x + sx * 9.5, gz = z + sz * 9.5;
      city.box(gx - 5, Y, gz - 5, gx + 5, Y + 0.2, gz + 5, 'plain', 0x6cbf4a, { outline: false });
      city.prop('tree', gx + sx * 2, Y + 0.2, gz + sz * 2, gx, 0.85);
      city.prop('flowerBed', gx - sx * 2.2, Y + 0.2, gz - sz * 2.2, gz, 0.9);
      city.prop('bush', gx + sx * 3.2, Y + 0.2, gz - sz * 3.2, gz, 0.8);
      city.prop('bush', gx - sx * 3.2, Y + 0.2, gz + sz * 3.2, gx, 0.8);
    }
    for (const [dx, dz, r] of [[0, -8, 0], [0, 8, Math.PI], [-8, 0, Math.PI / 2], [8, 0, -Math.PI / 2]]) city.prop('bench', x + dx, Y, z + dz, r + Math.PI);
    const stone = 0xd9d2c4, water = 0x4fb3ea, foam = 0x9cc0d4;
    lm.part(new CylinderGeometry(4.2, 4.4, 0.8, 12), stone, { x, y: Y + 0.4, z });
    lm.part(new CylinderGeometry(3.7, 3.7, 0.1, 12), water, { x, y: Y + 0.84, z });
    lm.part(new CylinderGeometry(0.5, 0.8, 2.2, 8), stone, { x, y: Y + 1.6, z });
    lm.part(new CylinderGeometry(1.9, 0.7, 0.5, 10), stone, { x, y: Y + 2.7, z });
    lm.part(new CylinderGeometry(1.65, 1.65, 0.1, 10), water, { x, y: Y + 2.96, z });
    lm.glowPart(new ConeGeometry(0.3, 1.8, 6), foam, { x, y: Y + 3.8, z });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      lm.glowPart(new CylinderGeometry(0.07, 0.14, 2.0, 4), foam, { x: x + Math.cos(a) * 2.05, y: Y + 1.8, z: z + Math.sin(a) * 2.05 });
    }
    W.addBox(x - 3.6, 0, z - 3.6, x + 3.6, 0.95, z + 3.6, FLAG_SOLID);
    W.addBox(x - 1.4, 0.95, z - 1.4, x + 1.4, 3.1, z + 1.4, FLAG_SOLID);
  }

  // ---- south-east: bandstand (stand on it, or on its roof), picnic tables and trees
  {
    const x = -226, z = 91;
    lm.part(new CylinderGeometry(5, 5.2, 0.8, 8), 0xe8e0d0, { x, y: Y + 0.4, z, ry: Math.PI / 8 });
    lm.part(new CylinderGeometry(4.6, 4.6, 0.08, 8), 0xa8743f, { x, y: Y + 0.84, z, ry: Math.PI / 8 });
    lm.part(new ConeGeometry(5.9, 2.4, 8), 0xe8323c, { x, y: 6.6, z, ry: Math.PI / 8 });
    lm.part(new CylinderGeometry(5.5, 5.5, 0.4, 8), 0xfff8e6, { x, y: 5.3, z, ry: Math.PI / 8 });
    lm.part(new OctahedronGeometry(0.4, 0), 0xd9a520, { x, y: 8.1, z });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const px = x + Math.cos(a) * 4.5, pz = z + Math.sin(a) * 4.5;
      lm.part(new CylinderGeometry(0.2, 0.2, 4.3, 6), 0xfff8e6, { x: px, y: 3.05, z: pz });
    }
    W.addBox(x - 3.9, 0, z - 3.9, x + 3.9, Y + 0.88, z + 3.9, FLAG_SOLID);
    W.addBox(x - 4, 5.1, z - 4, x + 4, 6.2, z + 4, FLAG_SOLID);
    for (const [px, pz] of [[-237, 103], [-228, 104], [-219, 103]]) city.prop('picnic', px, Y, pz, spot(px, pz) - 0.5);
    for (const [px, pz] of [[-240, 79], [-215.5, 79], [-215.5, 104]]) city.prop('streetTree', px, Y, pz, px, 1.1);
  }
  // lamps, bins and benches along the ways through
  for (const x of [-267.5, -244.5]) for (const z of [23, 46, 82, 105]) city.prop('parkLamp', x, Y, z);
  for (const [x, z, r] of [[-267.5, 35, -Math.PI / 2], [-267.5, 94, -Math.PI / 2], [-244.5, 75, Math.PI], [-232, 75, Math.PI]]) {
    city.prop('bench', x, Y, z, r);
    city.prop('bin', x, Y, z + (r === Math.PI ? 0 : 1.7));
  }
}
