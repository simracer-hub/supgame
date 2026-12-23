// DOWNTOWN: wide roads, mid/high-rise offices, plazas.
import { pavement, lamps, lot, roofProps, streetLife, PAVEMENT_H } from './common.js';

export function generate(city, b, rng, pal) {
  pavement(city, b);
  lamps(city, b);
  streetLife(city, b, { bus: 0.45 });
  const L = lot(b);
  const y0 = PAVEMENT_H;
  const r = rng();
  if (r < 0.12) {
    // plaza with trees and benches
    for (let i = 0; i < 4; i++) city.prop('tree', rng.range(L.x0 + 4, L.x1 - 4), y0, rng.range(L.z0 + 4, L.z1 - 4), rng.range(0, 6));
    for (let i = 0; i < 3; i++) city.prop('bench', rng.range(L.x0 + 4, L.x1 - 4), y0, rng.range(L.z0 + 4, L.z1 - 4), rng.pick([0, Math.PI / 2]));
    return;
  }
  const parts = r < 0.45 ? 1 : r < 0.75 ? 2 : 4;
  const cells = [];
  if (parts === 1) cells.push([L.x0, L.z0, L.x1, L.z1]);
  else if (parts === 2) {
    const m = rng.range(0.4, 0.6);
    if (rng.chance(0.5)) {
      const xm = L.x0 + L.w * m;
      cells.push([L.x0, L.z0, xm - 1, L.z1], [xm + 1, L.z0, L.x1, L.z1]);
    } else {
      const zm = L.z0 + L.d * m;
      cells.push([L.x0, L.z0, L.x1, zm - 1], [L.x0, zm + 1, L.x1, L.z1]);
    }
  } else {
    const xm = L.x0 + L.w * rng.range(0.4, 0.6);
    const zm = L.z0 + L.d * rng.range(0.4, 0.6);
    cells.push([L.x0, L.z0, xm - 1, zm - 1], [xm + 1, L.z0, L.x1, zm - 1], [L.x0, zm + 1, xm - 1, L.z1], [xm + 1, zm + 1, L.x1, L.z1]);
  }
  for (const [x0, z0, x1, z1] of cells) {
    const h = parts === 1 ? rng.range(26, 64) : rng.range(14, 46);
    const style = rng.chance(0.75) ? 'office' : 'glass';
    const color = rng.pick(pal.buildings);
    city.box(x0, y0, z0, x1, y0 + h, z1, style, color);
    // occasional setback top floor
    if (h > 36 && rng.chance(0.5)) {
      const ins = 3;
      const h2 = rng.range(6, 14);
      city.box(x0 + ins, y0 + h, z0 + ins, x1 - ins, y0 + h + h2, z1 - ins, style, color);
      roofProps(city, rng, x0 + ins, z0 + ins, x1 - ins, z1 - ins, y0 + h + h2, { antenna: rng.chance(0.5) });
    } else {
      roofProps(city, rng, x0, z0, x1, z1, y0 + h, { tank: true });
    }
  }
}
