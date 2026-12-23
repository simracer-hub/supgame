// NOVAPORT PARK: grass, trees and paths (landmarks add the lake, funfair, pitch, zoo).
import { lot, spot } from './common.js';
import { districtAt } from '../map.js';

const PATH = 3.5; // half the path width plus a margin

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
  dress(city, b);
}

// Park life (placed from positions, not the shared random stream, so nothing else moves):
// lamps and benches along the paths, flower beds, picnic tables and long grass.
function dress(city, b) {
  const free = (x, z, r) => !city.isReserved(x, z, r);
  // the paths run along the block's west and north edges (the next block does the others)
  const px = b.x0 - 6 + PATH + 0.6, pz = b.z0 - 6 + PATH + 0.6;
  const westPath = districtAt(b.x0 - 13, b.cz) === 'park', northPath = districtAt(b.cx, b.z0 - 13) === 'park';
  for (let t = 10; westPath && t < b.d - 4; t += 20) {
    const z = b.z0 + t, h = spot(px, z);
    if (!free(px, z, 2)) continue;
    if (h < 0.55) city.prop('parkLamp', px, 0, z);
    else city.prop('bench', px + 0.2, 0, z, Math.PI / 2);
  }
  for (let t = 20; northPath && t < b.w - 4; t += 20) {
    const x = b.x0 + t, h = spot(x, pz);
    if (!free(x, pz, 2)) continue;
    if (h < 0.55) city.prop('parkLamp', x, 0, pz);
    else city.prop('bench', x, 0, pz + 0.2, Math.PI);
  }
  const L = lot(b);
  for (let i = 0; i < 16; i++) {
    const x = L.x0 + spot(b.cx + i, b.cz) * L.w, z = L.z0 + spot(b.cz, b.cx - i) * L.d, h = spot(x, z);
    if (!free(x, z, 3)) continue;
    if (i === 0 && h < 0.7) city.prop('flowerBed', x, 0, z, h * 6);
    else if (i === 1 && h < 0.45) city.prop('picnic', x, 0, z, h * 6);
    else if (i < 5) city.prop('bush', x, 0, z, h * 6, 0.8 + h);
    else if (i < 10) city.prop('wildflowers', x, 0, z, h * 6, 1 + h * 0.6);
    else city.prop('grass', x, 0, z, h * 6, 1.1 + h * 0.8);
  }
}
