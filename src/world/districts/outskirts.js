// THE OUTSKIRTS: open fields, farms, fences, trees and rocks.
import { lot, spot } from './common.js';

const CROPS = [[0x6b4a2b, 0x4f9a35], [0x7a5530, 0xe0b64a], [0x6b4a2b, 0x8cc63f], [0x7a5530, 0xd9862e]]; // soil, crop

/** A ploughed field: brown soil with raised rows of crops (no collision: you wade through). */
function field(city, x0, z0, x1, z1, kind, alongX) {
  const [soil, crop] = CROPS[kind];
  const h = kind === 1 || kind === 3 ? 0.95 : 0.55; // wheat and pumpkins stand taller
  const o = { outline: false, collide: false };
  city.box(x0, 0, z0, x1, 0.06, z1, 'plain', soil, { ...o, sides: false });
  if (alongX) for (let z = z0 + 0.7; z < z1 - 1; z += 2.2) city.box(x0 + 0.7, 0, z, x1 - 0.7, h, z + 1.1, 'plain', crop, o);
  else for (let x = x0 + 0.7; x < x1 - 1; x += 2.2) city.box(x, 0, z0 + 0.7, x + 1.1, h, z1 - 0.7, 'plain', crop, o);
}

/** Hedgerows along a block's edges, with gaps for gates. */
function hedges(city, L) {
  const o = { collide: false };
  const run = (a0, a1, f, alongX) => {
    for (let a = a0; a < a1 - 3; ) {
      const len = 8 + spot(a, f) * 14, end = Math.min(a1, a + len);
      if (alongX) city.box(a, 0, f - 0.7, end, 1.3 + spot(f, a) * 0.4, f + 0.7, 'plain', 0x3d8a34, o);
      else city.box(f - 0.7, 0, a, f + 0.7, 1.3 + spot(f, a) * 0.4, end, 'plain', 0x3d8a34, o);
      a = end + 3 + spot(end, f) * 4;
    }
  };
  run(L.x0, L.x1, L.z0 - 1.5, true);
  run(L.x0, L.x1, L.z1 + 1.5, true);
  run(L.z0, L.z1, L.x0 - 1.5, false);
  run(L.z0, L.z1, L.x1 + 1.5, false);
}

/** A fence around a rectangle, with a gap for a gate on the south side. */
function fenceAround(city, x0, z0, x1, z1) {
  for (let x = x0 + 2; x <= x1 - 2; x += 4) {
    city.prop('fence', x, 0, z0, 0);
    if (Math.abs(x - (x0 + x1) / 2) > 3) city.prop('fence', x, 0, z1, 0);
  }
  for (let z = z0 + 2; z <= z1 - 2; z += 4) {
    city.prop('fence', x0, 0, z, Math.PI / 2);
    city.prop('fence', x1, 0, z, Math.PI / 2);
  }
}

export function generate(city, b, rng, pal) {
  const L = lot(b);
  const r = rng();
  if (r < 0.25) {
    // farmhouse + barn
    city.box(L.x0 + 6, 0, L.z0 + 8, L.x0 + 16, 6.5, L.z0 + 18, 'brick', rng.pick(pal.buildings), { roof: 0x7a3b2e });
    city.box(L.x1 - 22, 0, L.z1 - 20, L.x1 - 6, 9, L.z1 - 6, 'industrial', 0xa83a32, { roof: 0x5a2a24 });
    for (let x = L.x0; x < L.x1; x += 4) city.prop('fence', x + 2, 0, L.z1, 0);
    // a crop field, hay bales by the barn and a scarecrow
    const k = Math.floor(spot(b.cx, b.cz) * 4);
    field(city, L.x0 + 22, L.z0 + 4, L.x1 - 4, L.z0 + 22, k, spot(b.cz, b.cx) < 0.5);
    city.prop('scarecrow', L.x0 + 34, 0, L.z0 + 13, spot(L.x0, L.z0) * 6);
    for (let i = 0; i < 3; i++) city.prop('hayBale', L.x1 - 25 + i * 1.7, 0, L.z1 - 3 - (i % 2) * 1.9, spot(i, b.cx) * 0.5);
    for (let i = 0; i < 4; i++) city.prop('grass', L.x0 + 4 + spot(i, b.cz) * 14, 0, L.z1 - 4 - spot(b.cx, i) * 14, i, 1.1);
  } else if (r < 0.75) {
    // trees and bushes
    const n = rng.int(4, 10);
    for (let i = 0; i < n; i++) city.prop(rng.chance(0.5) ? 'pine' : 'tree', rng.range(L.x0, L.x1), 0, rng.range(L.z0, L.z1), rng.range(0, 6), rng.range(0.9, 1.4));
    for (let i = 0; i < 3; i++) city.prop('bush', rng.range(L.x0, L.x1), 0, rng.range(L.z0, L.z1));
    // wild meadow inside hedgerows: long grass and wildflowers
    hedges(city, L);
    for (let i = 0; i < 16; i++) {
      const x = L.x0 + spot(b.cx + i, b.cz) * L.w, z = L.z0 + spot(b.cz - i, b.cx) * L.d;
      city.prop(i % 3 === 0 ? 'wildflowers' : 'grass', x, 0, z, i, 1.1 + spot(z, x) * 0.8);
    }
  } else {
    for (let i = 0; i < 4; i++) city.prop('rock', rng.range(L.x0, L.x1), 0, rng.range(L.z0, L.z1), rng.range(0, 6), rng.range(0.8, 1.8));
    // the rest of the block is farmland: a fenced crop field with hay bales
    const k = Math.floor(spot(b.cx, b.cz) * 4);
    field(city, L.x0 + 2, L.z0 + 2, L.x1 - 2, L.z1 - 2, k, spot(b.cz, b.cx) < 0.5);
    fenceAround(city, L.x0, L.z0, L.x1, L.z1);
    for (let i = 0; i < 2; i++) city.prop('hayBale', L.x0 + 5 + spot(i, b.cz) * (L.w - 10), 0, L.z0 + 5 + spot(b.cx, i) * (L.d - 10), spot(b.cx, b.cz + i) * 6);
  }
}
