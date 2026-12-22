// NOVAPORT PARK: grass, trees and paths (landmarks add the lake, funfair, pitch, zoo).
import { lot } from './common.js';

export function generate(city, b, rng) {
  const L = lot(b);
  const n = rng.int(3, 7);
  for (let i = 0; i < n; i++) {
    const x = rng.range(L.x0, L.x1);
    const z = rng.range(L.z0, L.z1);
    if (city.isReserved(x, z, 4)) continue;
    city.prop(rng.chance(0.7) ? 'tree' : 'pine', x, 0, z, rng.range(0, 6), rng.range(0.9, 1.5));
  }
  for (let i = 0; i < 2; i++) {
    const x = rng.range(L.x0, L.x1);
    const z = rng.range(L.z0, L.z1);
    if (!city.isReserved(x, z, 3)) city.prop('bush', x, 0, z);
  }
}
