// THE DOCKS: warehouses, stacks of shipping containers to climb, open yards.
import { pavement, lot, spot, PAVEMENT_H } from './common.js';

const DRUMS = [0x2f6bff, 0xd9482b, 0x3bb273, 0x2b2f3a, 0xf2c14e];
const flat = { outline: false, collide: false, sides: false };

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
    // roller doors under the canopy, a forklift and cargo waiting on the apron
    for (let x = x0 + 7; x < x1 - 6; x += 6.5) city.prop('rollerDoor', x, PAVEMENT_H, z1, 0);
    const h2 = spot(b.cx, b.cz);
    city.prop('forklift', x0 + 8 + h2 * (x1 - x0 - 16), PAVEMENT_H, z1 + 4.6, h2 * 6);
    city.prop('crates', x1 - 3, PAVEMENT_H, z1 + 4.5, Math.PI / 2);
    if (h2 < 0.6) city.prop('barrels', x0 + 3, PAVEMENT_H, z1 + 4.5, h2 * 6, 1, DRUMS[Math.floor(h2 * 10) % DRUMS.length]);
    return;
  }
  // container yard: a concrete apron with painted yellow bay lines between the rows
  city.box(b.x0 + 1, 0, b.z0 + 1, b.x1 - 1, 0.05, b.z1 - 1, 'plain', 0x8e9298, flat);
  for (let z = L.z0 + 6; z < L.z1 - 2; z += 6) city.box(L.x0, 0, z - 0.12, L.x1, 0.09, z + 0.12, 'plain', 0xf2c14e, flat);
  for (let t = 0; t < 4; t++) {
    // cargo and drums round the yard's edge, a forklift now and then
    const x = t < 2 ? b.x0 + 2 : b.x1 - 2, z = b.z0 + 10 + (t % 2) * (b.d - 20);
    const h = spot(x, z);
    if (h < 0.35) city.prop('barrels', x, 0.05, z, h * 6, 1, DRUMS[Math.floor(h * 10) % DRUMS.length]);
    else if (h < 0.7) city.prop('crates', x, 0.05, z, Math.PI / 2);
    else if (h < 0.85) city.prop('forklift', x, 0.05, z, t < 2 ? -Math.PI / 2 : Math.PI / 2);
  }
  for (let x = L.x0 + 4; x < L.x1 - 3; x += 7.5) {
    for (let z = L.z0 + 3; z < L.z1 - 2; z += 6) {
      if (rng.chance(0.35)) continue;
      containerStack(city, rng, x, z, rng.int(1, 3), true);
    }
  }
}
