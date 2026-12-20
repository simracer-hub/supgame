// THE DOCKS: warehouses, stacks of shipping containers to climb, open yards.
import { pavement, lot, PAVEMENT_H } from './common.js';

const CONTAINER_COLORS = [0xd9482b, 0x2f6bff, 0x3bb273, 0xf2c14e, 0x8a3fbf, 0xe8e8e8, 0x1f8a8a, 0xf78154];

/** A stack of shipping containers (6 x 2.6 x 2.6 m each). */
export function containerStack(city, rng, x, z, levels, alongX = true) {
  const w = alongX ? 6.1 : 2.45;
  const d = alongX ? 2.45 : 6.1;
  for (let l = 0; l < levels; l++) {
    const y = l * 2.6;
    city.box(x - w / 2, y, z - d / 2, x + w / 2, y + 2.6, z + d / 2, 'industrial', rng.pick(CONTAINER_COLORS), { roof: 0x6a6f7a });
  }
}

export function generate(city, b, rng, pal) {
  const L = lot(b);
  if (rng.chance(0.4)) {
    // warehouse
    pavement(city, b, 0x9a9ea6);
    const h = rng.range(9, 14);
    const x0 = L.x0 + 2, x1 = L.x1 - 2;
    const z0 = L.z0 + rng.range(2, 8), z1 = L.z1 - rng.range(2, 8);
    city.box(x0, PAVEMENT_H, z0, x1, PAVEMENT_H + h, z1, 'industrial', rng.pick(pal.buildings), { roof: 0x5d6470 });
    // loading-bay canopy
    city.box(x0 + 4, PAVEMENT_H + 4, z1, x1 - 4, PAVEMENT_H + 4.4, z1 + 3, 'plain', 0x40454f, { bottom: true });
    return;
  }
  // container yard
  for (let x = L.x0 + 4; x < L.x1 - 3; x += 7.5) {
    for (let z = L.z0 + 3; z < L.z1 - 2; z += 6) {
      if (rng.chance(0.35)) continue;
      containerStack(city, rng, x, z, rng.int(1, 3), true);
    }
  }
}
