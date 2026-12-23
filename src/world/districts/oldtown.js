// OLD TOWN: brick terraced streets, corner shops, low close rooftops for roof-running.
import { pavement, lamps, lot, splitRow, streetLife, spot, PAVEMENT_H } from './common.js';

const DOORS = [0x2f4f8f, 0x8b1e2a, 0x2f6b3a, 0x1f1f24, 0x6a3fa0, 0x1a7a7a];
const flat = { outline: false, collide: false, sides: false };
const AWNINGS = [0xe8323c, 0x2f6fd0, 0x2f9a4a, 0xff7a2a, 0x8a3fc4, 0x1aa3a3];

const DEPTH = 10;

export function generate(city, b, rng, pal) {
  pavement(city, b, 0xb0a89c);
  lamps(city, b, 20, 'parkLamp'); // old-fashioned lamps suit the old streets
  streetLife(city, b, { every: 20, trees: false });
  const L = lot(b);
  // striped shop awnings over some of the ground floors
  // shop fronts get a striped awning; houses get a front door, often a window box too
  const awning = (x, z, rot) => {
    const h = spot(x, z);
    if (h < 0.42) city.prop('awning', x, PAVEMENT_H, z, rot, 1, AWNINGS[Math.floor(h * 100) % AWNINGS.length]);
    else city.prop('frontDoor', x, PAVEMENT_H, z, rot, 1, DOORS[Math.floor(h * 100) % DOORS.length]);
    if (h > 0.25 && h < 0.8) city.prop('windowBox', x + (h < 0.42 ? 0 : 0), PAVEMENT_H, z, rot);
  };
  const y0 = PAVEMENT_H;
  const roof = () => rng.pick([0x5a4a4a, 0x4a4f5c, 0x6b4f3f]);
  const house = (x0, z0, x1, z1) => {
    const h = rng.range(7, 11.5);
    city.box(x0, y0, z0, x1, y0 + h, z1, 'brick', rng.pick(pal.buildings), { roof: roof() });
    if (spot(x0, z1) < 0.3) city.prop('aerial', x0 + 1.5, y0 + h, z0 + 1.5, spot(z0, x0) * 3);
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
    if (w > 5.2) {
      awning(L.x0 + p + w / 2, L.z0, Math.PI);
      awning(L.x0 + p + w / 2, L.z1, 0);
    }
  }
  // east and west rows run along z, between the other rows
  const zLen = L.d - 2 * DEPTH - 2;
  for (const [p, w] of splitRow(rng, zLen, 5, 8.5, 0.6)) {
    const z0 = L.z0 + DEPTH + 1 + p;
    house(L.x0, z0, L.x0 + DEPTH, z0 + w);
    house(L.x1 - DEPTH, z0, L.x1, z0 + w);
    if (w > 5.2) {
      awning(L.x0, z0 + w / 2, -Math.PI / 2);
      awning(L.x1, z0 + w / 2, Math.PI / 2);
    }
  }
  // back gardens: a lawn with a washing line, a flower bed and bushes
  {
    const gx0 = L.x0 + DEPTH + 0.6, gx1 = L.x1 - DEPTH - 0.6, gz0 = L.z0 + DEPTH + 0.6, gz1 = L.z1 - DEPTH - 0.6;
    if (gx1 - gx0 > 8 && gz1 - gz0 > 8) {
      city.box(gx0, y0, gz0, gx1, y0 + 0.05, gz1, 'plain', 0x6cbf4a, flat);
      const h = spot(b.cx, b.cz);
      city.prop('washingLine', gx0 + 4, y0, gz0 + 2.5 + h * 4, 0);
      city.prop('flowerBed', gx1 - 2.6, y0, gz1 - 2.6, h * 6, 0.8);
      city.prop('bush', gx0 + 1.5, y0, gz1 - 1.5, h * 6, 1.1);
      city.prop('bush', gx1 - 1.5, y0, gz0 + 1.5, h * 3, 0.9);
    }
  }
  if (rng.chance(0.6)) city.prop('tree', L.cx + rng.range(-6, 6), y0, L.cz + rng.range(-6, 6), rng.range(0, 6), 0.8);
}
