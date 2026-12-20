// THE OUTSKIRTS: open fields, farms, fences, trees and rocks.
import { lot } from './common.js';

export function generate(city, b, rng, pal) {
  const L = lot(b);
  const r = rng();
  if (r < 0.25) {
    // farmhouse + barn
    city.box(L.x0 + 6, 0, L.z0 + 8, L.x0 + 16, 6.5, L.z0 + 18, 'brick', rng.pick(pal.buildings), { roof: 0x7a3b2e });
    city.box(L.x1 - 22, 0, L.z1 - 20, L.x1 - 6, 9, L.z1 - 6, 'industrial', 0xa83a32, { roof: 0x5a2a24 });
    for (let x = L.x0; x < L.x1; x += 4) city.prop('fence', x + 2, 0, L.z1, 0);
  } else if (r < 0.75) {
    // trees and bushes
    const n = rng.int(4, 10);
    for (let i = 0; i < n; i++) city.prop(rng.chance(0.5) ? 'pine' : 'tree', rng.range(L.x0, L.x1), 0, rng.range(L.z0, L.z1), rng.range(0, 6), rng.range(0.9, 1.4));
    for (let i = 0; i < 3; i++) city.prop('bush', rng.range(L.x0, L.x1), 0, rng.range(L.z0, L.z1));
  } else {
    for (let i = 0; i < 4; i++) city.prop('rock', rng.range(L.x0, L.x1), 0, rng.range(L.z0, L.z1), rng.range(0, 6), rng.range(0.8, 1.8));
  }
}
