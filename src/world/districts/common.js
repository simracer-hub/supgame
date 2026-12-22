// Shared helpers for district generators.
// A "block" is the land between road centre-lines, minus half a road each side:
// { x0, z0, x1, z1, cx, cz, w, d } with x0..x1 the kerb-to-kerb extent.
import { SIDEWALK } from '../map.js';

export const PAVEMENT_H = 0.15;

/** Raised pavement for a block; buildings then stand on it. */
export function pavement(city, b, color = 0xb8b4ad) {
  city.box(b.x0, 0, b.z0, b.x1, PAVEMENT_H, b.z1, 'plain', color, { outline: false, sides: true });
}

/** Lamps around a block's pavement, facing the road. */
export function lamps(city, b, every = 24) {
  const inset = 1.0;
  for (let x = b.x0 + 6; x < b.x1 - 3; x += every) {
    city.prop('lamp', x, PAVEMENT_H, b.z0 + inset, Math.PI / 2);
    city.prop('lamp', x, PAVEMENT_H, b.z1 - inset, -Math.PI / 2);
  }
  for (let z = b.z0 + 6 + every / 2; z < b.z1 - 3; z += every) {
    city.prop('lamp', b.x0 + inset, PAVEMENT_H, z, Math.PI);
    city.prop('lamp', b.x1 - inset, PAVEMENT_H, z, 0);
  }
}

/** Buildable lot inside the pavement. */
export function lot(b) {
  const s = SIDEWALK;
  return { x0: b.x0 + s, z0: b.z0 + s, x1: b.x1 - s, z1: b.z1 - s, w: b.w - 2 * s, d: b.d - 2 * s, cx: b.cx, cz: b.cz };
}

/** Roof clutter for a box top: vents, tanks, antennas, helipads. */
export function roofProps(city, rng, x0, z0, x1, z1, y, { antenna = false, tank = false, heli = false } = {}) {
  const w = x1 - x0;
  const d = z1 - z0;
  if (heli && w > 16 && d > 16) {
    city.prop('heli', (x0 + x1) / 2, y, (z0 + z1) / 2);
    return;
  }
  const vents = Math.floor((w * d) / 260);
  for (let i = 0; i < Math.min(vents, 4); i++) {
    city.prop('vent', rng.range(x0 + 2, x1 - 2), y, rng.range(z0 + 2, z1 - 2), rng.pick([0, Math.PI / 2]));
  }
  if (tank && rng.chance(0.6)) city.prop('roofTank', rng.range(x0 + 3, x1 - 3), y, rng.range(z0 + 3, z1 - 3));
  if (antenna) city.prop('antenna', rng.range(x0 + 2, x1 - 2), y, rng.range(z0 + 2, z1 - 2));
}

/** Split a length into n random parts with gaps (for rows of buildings). */
export function splitRow(rng, len, minW, maxW, gapMax = 0) {
  const out = [];
  let p = 0;
  while (len - p >= minW) {
    let w = rng.range(minW, maxW);
    if (len - p - w < minW) w = len - p;
    out.push([p, Math.min(w, len - p)]);
    p += w + (gapMax ? rng.range(0, gapMax) : 0);
  }
  return out;
}
