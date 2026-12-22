// INDUSTRIAL ZONE: big factories with saw-tooth roofs, chimneys, tanks, scrap.
import { pavement, lot, roofProps, PAVEMENT_H } from './common.js';
import { CylinderGeometry } from 'three';

export function generate(city, b, rng, pal, lm) {
  pavement(city, b, 0x7d7a74);
  const L = lot(b);
  const y0 = PAVEMENT_H;
  const color = rng.pick(pal.buildings);
  const h = rng.range(10, 18);
  const x0 = L.x0 + rng.range(0, 4), x1 = L.x1 - rng.range(0, 4);
  const z0 = L.z0 + rng.range(0, 8), z1 = L.z1 - rng.range(4, 10);
  city.box(x0, y0, z0, x1, y0 + h, z1, 'industrial', color, { roof: 0x4f5560 });
  // saw-tooth roof ridges
  for (let z = z0 + 3; z < z1 - 3; z += 7) city.box(x0 + 1, y0 + h, z, x1 - 1, y0 + h + 2.2, z + 2, 'industrial', 0x9aa3ad, { roof: 0x6fa8d8 });
  roofProps(city, rng, x0, z0, x1, z1, y0 + h + 2.2, {});
  // chimney (merged landmark part, with collision)
  if (rng.chance(0.55)) {
    const cx = rng.range(L.x0 + 4, L.x1 - 4);
    const cz = L.z1 - 3;
    const ch = rng.range(30, 52);
    lm.part(new CylinderGeometry(1.6, 2.2, ch, 10), 0xa0522d, { x: cx, y: ch / 2, z: cz });
    lm.part(new CylinderGeometry(1.75, 1.75, 2.2, 10), 0xe8e8e8, { x: cx, y: ch - 4, z: cz });
    lm.part(new CylinderGeometry(1.7, 1.7, 2.2, 10), 0xe8323c, { x: cx, y: ch - 1.5, z: cz });
    city.world.addBox(cx - 1.8, 0, cz - 1.8, cx + 1.8, ch, cz + 1.8);
    lm.chimneyTops.push(cx, ch, cz);
  } else if (rng.chance(0.6)) {
    // storage tanks
    for (let i = 0; i < 2; i++) {
      const tx = L.x0 + 6 + i * 9;
      const tz = L.z1 - 4;
      lm.part(new CylinderGeometry(3.6, 3.6, 9, 14), 0xc9ccd1, { x: tx, y: 4.5, z: tz });
      city.world.addBox(tx - 3.4, 0, tz - 3.4, tx + 3.4, 9, tz + 3.4);
    }
  }
}
