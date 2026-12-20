// SKYSCRAPER HEIGHTS: the tallest towers, glass, podiums, setbacks and helipads.
import { pavement, lamps, lot, roofProps, PAVEMENT_H } from './common.js';

export function generate(city, b, rng, pal) {
  pavement(city, b, 0xc4c8cf);
  lamps(city, b, 30);
  const L = lot(b);
  const y0 = PAVEMENT_H;
  const color = rng.pick(pal.buildings);
  const style = rng.chance(0.7) ? 'glass' : 'office';
  // podium
  const ph = rng.range(6, 10);
  city.box(L.x0, y0, L.z0, L.x1, y0 + ph, L.z1, 'office', 0xd9dde3);
  // one or two towers
  const two = rng.chance(0.35);
  const towers = two
    ? [[L.x0 + 3, L.z0 + 3, L.cx - 1.5, L.z1 - 3], [L.cx + 1.5, L.z0 + 3, L.x1 - 3, L.z1 - 3]]
    : [[L.x0 + 5, L.z0 + 5, L.x1 - 5, L.z1 - 5]];
  for (const [x0, z0, x1, z1] of towers) {
    const h = rng.range(70, 170);
    let top = y0 + ph + h;
    city.box(x0, y0 + ph, z0, x1, top, z1, style, color);
    // setbacks make the skyline interesting and give ledges to land on
    let ix0 = x0, iz0 = z0, ix1 = x1, iz1 = z1;
    const steps = rng.int(0, 2);
    for (let s = 0; s < steps; s++) {
      const ins = rng.range(2.5, 4);
      ix0 += ins; iz0 += ins; ix1 -= ins; iz1 -= ins;
      if (ix1 - ix0 < 8 || iz1 - iz0 < 8) break;
      const h2 = rng.range(12, 30);
      city.box(ix0, top, iz0, ix1, top + h2, iz1, style, color);
      top += h2;
    }
    roofProps(city, rng, ix0, iz0, ix1, iz1, top, { heli: rng.chance(0.4), antenna: rng.chance(0.5) });
  }
}
