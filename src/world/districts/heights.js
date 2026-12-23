// SKYSCRAPER HEIGHTS: the tallest towers, glass, podiums, setbacks and helipads.
import { pavement, lamps, lot, roofProps, streetLife, spot, PAVEMENT_H } from './common.js';

const CROWNS = [0x4dfcff, 0xff4fd8, 0xffd23f, 0xffffff, 0x7dff6a, 0xff7a2a];
import { BoxGeometry, Mesh } from 'three';
import { PartBuilder } from '../../renderer/geoKit.js';
import { toon } from '../../renderer/materials.js';
import { chunkIndexAt } from '../map.js';

let CRADLE = null;
/** Window-cleaner cradle: a small platform with rails and buckets (origin at its floor). */
function cradleGeo() {
  if (CRADLE) return CRADLE;
  const p = new PartBuilder();
  p.add(new BoxGeometry(6, 0.25, 1.3), 0x8d939c, { y: 0 });
  p.add(new BoxGeometry(6, 0.08, 0.08), 0xffc928, { y: 1.05, z: 0.6 });
  p.add(new BoxGeometry(6, 0.08, 0.08), 0xffc928, { y: 1.05, z: -0.6 });
  for (const x of [-2.95, 2.95]) p.add(new BoxGeometry(0.1, 1.05, 1.3), 0xffc928, { x, y: 0.55 });
  for (const x of [-2.2, 0, 2.2]) p.add(new BoxGeometry(0.06, 1.05, 0.06), 0xffc928, { x, y: 0.55, z: 0.6 });
  p.add(new BoxGeometry(0.5, 0.45, 0.5), 0x2f6fd8, { x: -1.4, y: 0.35 });
  p.add(new BoxGeometry(0.45, 0.4, 0.45), 0xe8323c, { x: 1.6, y: 0.33 });
  p.add(new BoxGeometry(0.5, 1.6, 0.4), 0xff7a1f, { x: 0.4, y: 0.95 }); // the window cleaner
  p.add(new BoxGeometry(0.34, 0.34, 0.34), 0xf1c7a0, { x: 0.4, y: 1.95 });
  p.add(new BoxGeometry(0.4, 0.14, 0.4), 0xffc928, { x: 0.4, y: 2.18 });
  CRADLE = p.build();
  return CRADLE;
}

export function generate(city, b, rng, pal) {
  pavement(city, b, 0xc4c8cf);
  lamps(city, b, 30);
  streetLife(city, b, { every: 30, bus: 0.3 });
  const L = lot(b);
  const y0 = PAVEMENT_H;
  const color = rng.pick(pal.buildings);
  const style = rng.chance(0.7) ? 'glass' : 'office';
  // podium
  const ph = rng.range(6, 10);
  city.box(L.x0, y0, L.z0, L.x1, y0 + ph, L.z1, 'office', 0xd9dde3);
  // a grand lobby entrance on the south and north faces
  city.prop('entrance', L.cx, y0, L.z1, 0);
  city.prop('entrance', L.cx + 0.01, y0, L.z0, Math.PI);
  const deck = y0 + ph; // the podium roof is a terrace round the tower(s)
  // one or two towers
  const two = rng.chance(0.35);
  const towers = two
    ? [[L.x0 + 3, L.z0 + 3, L.cx - 1.5, L.z1 - 3], [L.cx + 1.5, L.z0 + 3, L.x1 - 3, L.z1 - 3]]
    : [[L.x0 + 5, L.z0 + 5, L.x1 - 5, L.z1 - 5]];
  // roof terrace: lawn strips and trees in planters round the podium's edge
  {
    const lawn = { outline: false, collide: false, sides: false };
    const m = two ? 1.0 : 1.4;
    city.box(L.x0 + 0.5, deck, L.z0 + 0.5, L.x1 - 0.5, deck + 0.05, L.z0 + 0.5 + m, 'plain', 0x6cbf4a, lawn);
    city.box(L.x0 + 0.5, deck, L.z1 - 0.5 - m, L.x1 - 0.5, deck + 0.05, L.z1 - 0.5, 'plain', 0x6cbf4a, lawn);
    if (!two) {
      for (const [x, z] of [[L.x0 + 2.4, L.z0 + 2.4], [L.x1 - 2.4, L.z0 + 2.4], [L.x0 + 2.4, L.z1 - 2.4], [L.x1 - 2.4, L.z1 - 2.4]]) city.prop('streetTree', x, deck, z, spot(x, z) * 6, 0.85);
      city.prop('bench', L.cx - 6, deck, L.z1 - 2.6, Math.PI);
      city.prop('bench', L.cx + 6, deck, L.z0 + 2.6, 0);
    }
  }
  for (const [x0, z0, x1, z1] of towers) {
    const h = rng.range(70, 170);
    let top = y0 + ph + h;
    city.box(x0, y0 + ph, z0, x1, top, z1, style, color);
    // setbacks make the skyline interesting and give ledges to land on
    let ix0 = x0, iz0 = z0, ix1 = x1, iz1 = z1;
    const steps = rng.int(0, 2);
    for (let s = 0; s < steps; s++) {
      const ins = rng.range(2.5, 4);
      ix0 += ins; iz0 += ins; ix1 -= ins; iz1 -= ins;
      if (ix1 - ix0 < 8 || iz1 - iz0 < 8) break;
      const h2 = rng.range(12, 30);
      city.box(ix0, top, iz0, ix1, top + h2, iz1, style, color);
      top += h2;
    }
    roofProps(city, rng, ix0, iz0, ix1, iz1, top, { heli: rng.chance(0.4), antenna: rng.chance(0.5) });
    // a coloured crown band round the top of the tower (the skyline's signature)
    const crown = CROWNS[Math.floor(spot(x0, z0) * 100) % CROWNS.length];
    city.box(ix0 - 0.15, top - 2.6, iz0 - 0.15, ix1 + 0.15, top - 1.4, iz1 + 0.15, 'plain', crown, { collide: false, outline: false, top: false });
    // window cleaners: a cradle slowly going up and down a glass face on its cables
    if (style === 'glass' && x1 - x0 > 9 && rng.chance(0.2)) {
      const cx = (x0 + x1) / 2, fz = z0 - 0.75; // north face
      const yLo = y0 + ph + 3, yHi = y0 + ph + h - 4;
      for (const dx of [-2.9, 2.9]) city.box(cx + dx - 0.04, yLo, fz - 0.04, cx + dx + 0.04, y0 + ph + h, fz + 0.04, 'plain', 0x30343d, { outline: false, collide: false });
      const m = new Mesh(cradleGeo(), toon(0xffffff, { vertexColors: true }));
      m.position.set(cx, yLo, fz);
      m.castShadow = true;
      const ph0 = rng.range(0, 6.28), sp = rng.range(0.05, 0.09);
      city.animate(m, chunkIndexAt(cx, fz), (o, t) => {
        o.position.y = yLo + (yHi - yLo) * (0.5 + 0.5 * Math.sin(ph0 + t * sp));
      });
    }
  }
}
