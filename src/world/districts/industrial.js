// INDUSTRIAL ZONE: big factories with saw-tooth roofs, chimneys, tanks, scrap.
import { pavement, lot, roofProps, spot, PAVEMENT_H } from './common.js';

const DRUMS = [0x2f6bff, 0xd9482b, 0x3bb273, 0x2b2f3a, 0xf2c14e];
const flat = { outline: false, collide: false, sides: false };
const SIGNS = [0xe8323c, 0x2f6fd0, 0xf2b31c, 0x2f9a4a, 0xff7a2a, 0x1aa3a3];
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
  // a big painted company sign high on the front wall (colour panel with a white stripe)
  const sh = spot(x0, z0), sw = Math.min(14, (x1 - x0) * 0.45), sx = x0 + 4 + sh * (x1 - x0 - sw - 8);
  const signCol = SIGNS[Math.floor(sh * 100) % SIGNS.length];
  const top = y0 + h - 1.5;
  city.box(sx, top - 3, z0 - 0.35, sx + sw, top, z0, 'plain', signCol, { collide: false });
  city.box(sx + 0.6, top - 1.85, z0 - 0.42, sx + sw - 0.6, top - 1.15, z0 - 0.35, 'plain', 0xfff8e6, { collide: false, outline: false });
  // yellow walkway lines painted on the pavement round the factory
  city.box(x0 - 1.4, y0, z0 - 1.6, x1 + 1.4, y0 + 0.04, z0 - 1.4, 'plain', 0xf2c14e, flat);
  city.box(x0 - 1.6, y0, z0 - 1.6, x0 - 1.4, y0 + 0.04, z1, 'plain', 0xf2c14e, flat);
  city.box(x1 + 1.4, y0, z0 - 1.6, x1 + 1.6, y0 + 0.04, z1, 'plain', 0xf2c14e, flat);
  // pipework along the front wall, roller doors and a painted loading bay at the back
  for (let x = x0 + 5; x < x1 - 4; x += 8) city.prop('pipeRun', x, y0, z0, Math.PI);
  const doors = [];
  for (let x = x0 + 6; x < x1 - 5; x += 9) if (spot(x, z1) < 0.75) {
    city.prop('rollerDoor', x, y0, z1, 0);
    doors.push(x);
  }
  const yard = L.z1 - z1; // depth of the yard behind the factory
  for (const x of doors) {
    if (yard < 5) break;
    // yellow box marking in front of each door
    city.box(x - 2.1, y0, z1 + 0.4, x - 1.9, y0 + 0.04, z1 + Math.min(4, yard - 1), 'plain', 0xf2c14e, flat);
    city.box(x + 1.9, y0, z1 + 0.4, x + 2.1, y0 + 0.04, z1 + Math.min(4, yard - 1), 'plain', 0xf2c14e, flat);
  }
  let cx = null;
  const tanks = [];
  // chimney (merged landmark part, with collision)
  if (rng.chance(0.55)) {
    cx = rng.range(L.x0 + 4, L.x1 - 4);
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
      tanks.push(tx);
      lm.part(new CylinderGeometry(3.6, 3.6, 9, 14), 0xc9ccd1, { x: tx, y: 4.5, z: tz });
      city.world.addBox(tx - 3.4, 0, tz - 3.4, tx + 3.4, 9, tz + 3.4);
    }
  }
  // drums and pallets in the yard, kept clear of the chimney and tanks
  if (yard >= 6) {
    for (let x = L.x0 + 3; x < L.x1 - 2; x += 7) {
      if (cx !== null && Math.abs(x - cx) < 4) continue;
      if (tanks.some((t) => Math.abs(x - t) < 5)) continue;
      if (doors.some((d) => Math.abs(x - d) < 3)) continue;
      const h = spot(x, L.z1);
      if (h < 0.3) city.prop('barrels', x, y0, L.z1 - 1.4, h * 6, 1, DRUMS[Math.floor(h * 10) % DRUMS.length]);
      else if (h < 0.55) city.prop('crates', x, y0, L.z1 - 1.4, 0);
      else if (h < 0.65) city.prop('forklift', x, y0, z1 + 3.5, Math.PI);
    }
  }
}
