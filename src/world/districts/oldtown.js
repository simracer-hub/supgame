// OLD TOWN: brick terraced streets, corner shops, low close rooftops for roof-running.
import { pavement, lamps, lot, splitRow, PAVEMENT_H } from './common.js';

const DEPTH = 10;

export function generate(city, b, rng, pal) {
  pavement(city, b, 0xb0a89c);
  lamps(city, b, 20);
  const L = lot(b);
  const y0 = PAVEMENT_H;
  const roof = () => rng.pick([0x5a4a4a, 0x4a4f5c, 0x6b4f3f]);
  const house = (x0, z0, x1, z1) => {
    const h = rng.range(7, 11.5);
    city.box(x0, y0, z0, x1, y0 + h, z1, 'brick', rng.pick(pal.buildings), { roof: roof() });
    if (rng.chance(0.25)) {
      // chimney stack
      const cx = rng.range(x0 + 1, x1 - 1.5);
      const cz = rng.range(z0 + 1, z1 - 1.5);
      city.box(cx, y0 + h, cz, cx + 0.9, y0 + h + 1.6, cz + 0.9, 'brick', 0x8b4c39, { roof: 0x333333 });
    }
  };
  // north and south rows run along x
  for (const [p, w] of splitRow(rng, L.w, 5, 8.5, 0.6)) {
    house(L.x0 + p, L.z0, L.x0 + p + w, L.z0 + DEPTH);
    house(L.x0 + p, L.z1 - DEPTH, L.x0 + p + w, L.z1);
  }
  // east and west rows run along z, between the other rows
  const zLen = L.d - 2 * DEPTH - 2;
  for (const [p, w] of splitRow(rng, zLen, 5, 8.5, 0.6)) {
    const z0 = L.z0 + DEPTH + 1 + p;
    house(L.x0, z0, L.x0 + DEPTH, z0 + w);
    house(L.x1 - DEPTH, z0, L.x1, z0 + w);
  }
  // back gardens
  if (rng.chance(0.6)) city.prop('tree', L.cx + rng.range(-6, 6), y0, L.cz + rng.range(-6, 6), rng.range(0, 6), 0.8);
}
