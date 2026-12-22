// Small city additions that go with game/rides.js: subway entrances in every district,
// the race start/finish arch in the Outskirts and the funfair rollercoaster.
import { BoxGeometry } from 'three';
import { SUBWAY, RACE } from '../game/rides.js';
import { buildCoaster } from './coaster.js';
import { FLAG_SOLID } from '../physics/staticCollide.js';

export function buildExtras(city, lm) {
  const W = city.world;
  // subway entrances: a covered stairwell going down, with a glowing roundel
  for (const st of SUBWAY) {
    const { x, z } = st;
    const gy = W.groundHeight(x, z, 0.5, 20);
    lm.part(new BoxGeometry(3.2, 0.25, 4.4), 0x2b2f3a, { x, y: gy + 2.9, z }); // canopy
    lm.part(new BoxGeometry(0.2, 2.8, 4.4), 0x2f6fd8, { x: x - 1.5, y: gy + 1.45, z });
    lm.part(new BoxGeometry(0.2, 2.8, 4.4), 0x2f6fd8, { x: x + 1.5, y: gy + 1.45, z });
    lm.part(new BoxGeometry(2.8, 0.9, 0.2), 0x2f6fd8, { x, y: gy + 0.45, z: z + 2.1 });
    lm.part(new BoxGeometry(2.6, 0.06, 3.6), 0x111018, { x, y: gy + 0.04, z: z - 0.2 }); // the dark stairwell
    for (let k = 0; k < 5; k++) lm.part(new BoxGeometry(2.6, 0.06, 0.12), 0x5c6370, { x, y: gy + 0.08, z: z - 1.8 + k * 0.7 });
    lm.glowPart(new BoxGeometry(1.6, 1.6, 0.12), 0xe8323c, { x, y: gy + 3.9, z: z - 2.2 });
    lm.glowPart(new BoxGeometry(1.9, 0.4, 0.14), 0x2f6fd8, { x, y: gy + 3.9, z: z - 2.22 });
    lm.part(new BoxGeometry(0.16, 1.2, 0.16), 0x2b2f3a, { x, y: gy + 3.3, z: z - 2.2 });
    W.addBox(x - 1.6, gy, z - 2.2, x - 1.4, gy + 2.9, z + 2.2, FLAG_SOLID);
    W.addBox(x + 1.4, gy, z - 2.2, x + 1.6, gy + 2.9, z + 2.2, FLAG_SOLID);
  }
  // race start/finish arch with a chequered banner
  const s = RACE.start;
  for (const dx of [-7.5, 7.5]) {
    lm.part(new BoxGeometry(0.6, 7, 0.6), 0xf4f4f4, { x: s.x + dx, y: 3.5, z: s.z });
    W.addBox(s.x + dx - 0.3, 0, s.z - 0.3, s.x + dx + 0.3, 7, s.z + 0.3, FLAG_SOLID);
  }
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 2; j++) {
      lm.part(new BoxGeometry(0.95, 0.6, 0.2), (i + j) % 2 ? 0x111018 : 0xffffff, { x: s.x - 7.1 + i * 0.95, y: 6.6 + j * 0.6, z: s.z });
    }
  }
  lm.glowPart(new BoxGeometry(5, 0.8, 0.24), 0xffd23f, { x: s.x, y: 8.2, z: s.z });
  buildCoaster(city, lm);
}
