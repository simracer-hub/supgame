// The Sky Fortress: King Malgrath's floating base high above Skyscraper Heights.
// A wide hangar deck (turrets, shield generators, sweeping lasers in the final arc)
// around a central keep whose roof is the throne room (final boss arena). Reached by
// flying, or by the launch pad on the street below Novaport Tower.
//
// Static parts are merged into the landmark meshes of their chunk; collision is added
// directly (not as liftable "buildings", so GRIP can't pick the fortress up).
import { BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, TorusGeometry, OctahedronGeometry } from 'three';
import { FLAG_SOLID, FLAG_CLIMBABLE, FLAG_NOCAMERA } from '../physics/staticCollide.js';

export const FORT = {
  x: 0, z: -480,
  deckY: 400, deckHalf: 45,
  keepHalf: 28, keepY: 418,
  pad: { x: 0, z: -448 }, // launch pad on the street (road junction south of the tower)
  arrive: { x: 0, z: -441 }, // where the launch pad drops you on the deck
  jumpPads: [{ x: -37, z: -480, tx: -15, tz: -480 }, { x: 37, z: -480, tx: 15, tz: -480 }],
  turrets: [[-40, -520], [40, -520], [-40, -440], [40, -440]],
  generators: [[-36, -502], [36, -462], [0, -517]],
  throne: { x: 0, z: -503 },
  parapet: [], // collision indices of the throne-room walls (on during the boss fight)
};

const DARK = 0x2a2238, MID = 0x3d2f5c, TRIM = 0xe8b830, GLOW = 0xc77dff, HOT = 0xff3df0;

export function buildSkyFortress(city, lm) {
  const W = city.world;
  const { x, z, deckY: Y, deckHalf: D, keepHalf: K, keepY: KY } = FORT;
  const solid = FLAG_SOLID | FLAG_CLIMBABLE;
  const box = (x0, y0, z0, x1, y1, z1, style, color, opts = {}) => {
    city.box(x0, y0, z0, x1, y1, z1, style, color, { ...opts, collide: false });
    if (opts.collide !== false) W.addBox(x0, y0, z0, x1, y1, z1, opts.flags ?? solid);
  };

  // hangar deck + underside
  box(x - D, Y - 4, z - D, x + D, Y, z + D, 'plain', DARK, { bottom: true });
  lm.part(new ConeGeometry(D * 1.3, 70, 4, 1), MID, { x, y: Y - 39, z, rx: Math.PI, ry: Math.PI / 4 });
  lm.part(new ConeGeometry(D * 0.7, 40, 4, 1), DARK, { x, y: Y - 64, z, rx: Math.PI, ry: Math.PI / 4 });
  lm.glowPart(new SphereGeometry(6, 12, 8), HOT, { x, y: Y - 84, z });
  lm.glowPart(new TorusGeometry(D * 0.95, 0.6, 6, 4), GLOW, { x, y: Y - 6, z, rx: Math.PI / 2, rz: Math.PI / 4 });
  // engine pods under the corners
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = x + sx * (D - 6), pz = z + sz * (D - 6);
    lm.part(new CylinderGeometry(4, 3, 8, 8), MID, { x: px, y: Y - 8, z: pz });
    lm.glowPart(new CylinderGeometry(2.6, 1.2, 3, 8), HOT, { x: px, y: Y - 13, z: pz });
    // corner spires
    lm.part(new CylinderGeometry(1.4, 2, 16, 6), MID, { x: px, y: Y + 8, z: pz });
    lm.part(new ConeGeometry(2.2, 8, 6), TRIM, { x: px, y: Y + 20, z: pz });
    W.addBox(px - 2, Y, pz - 2, px + 2, Y + 24, pz + 2, solid);
  }
  // deck trim + low rails (a gap on the south side where the launch pad lands you)
  const railH = 1.1;
  const rail = (x0, z0, x1, z1) => {
    box(x0, Y, z0, x1, Y + railH, z1, 'plain', TRIM);
    W.addBox(x0, Y, z0, x1, Y + 2.2, z1, FLAG_SOLID | FLAG_NOCAMERA); // jumpable, keeps you from slipping off
  };
  rail(x - D, z - D, x + D, z - D + 0.8);
  rail(x - D, z - D, x - D + 0.8, z + D);
  rail(x + D - 0.8, z - D, x + D, z + D);
  rail(x - D, z + D - 0.8, x - 7, z + D);
  rail(x + 7, z + D - 0.8, x + D, z + D);
  lm.glowPart(new BoxGeometry(D * 2, 0.15, 0.4), GLOW, { x, y: Y + 0.05, z: z + D - 2 });
  lm.glowPart(new BoxGeometry(D * 2, 0.15, 0.4), GLOW, { x, y: Y + 0.05, z: z - D + 2 });
  // landing circle
  lm.glowPart(new TorusGeometry(4, 0.25, 4, 24), GLOW, { x: FORT.arrive.x, y: Y + 0.08, z: FORT.arrive.z, rx: Math.PI / 2 });

  // the keep: its roof is the throne room
  box(x - K, Y, z - K, x + K, KY, z + K, 'office', MID, { roof: DARK });
  for (let i = 0; i < 4; i++) {
    // glowing window bands
    lm.glowPart(new BoxGeometry(K * 2 + 0.2, 0.5, K * 2 + 0.2), GLOW, { x, y: Y + 5 + i * 3.6, z });
  }
  box(x - K - 1, KY - 1.2, z - K - 1, x + K + 1, KY, z + K + 1, 'plain', TRIM, { collide: false });
  // throne-room walls: low visible parapet + taller invisible wall during the boss fight
  const par = (x0, z0, x1, z1) => {
    box(x0, KY, z0, x1, KY + 1.3, z1, 'plain', DARK);
    FORT.parapet.push(W.addBox(x0, KY, z0, x1, KY + 6, z1, FLAG_SOLID | FLAG_NOCAMERA));
  };
  par(x - K, z - K, x + K, z - K + 1);
  par(x - K, z - K, x - K + 1, z + K);
  par(x + K - 1, z - K, x + K, z + K);
  par(x - K, z + K - 1, x + K, z + K);
  for (const i of FORT.parapet) W.setEnabled(i, false);
  // pillars
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = x + sx * (K - 4), pz = z + sz * (K - 4);
    lm.part(new CylinderGeometry(1.3, 1.6, 12, 8), DARK, { x: px, y: KY + 6, z: pz });
    lm.part(new CylinderGeometry(2, 2, 1, 8), TRIM, { x: px, y: KY + 12.4, z: pz });
    lm.glowPart(new OctahedronGeometry(1.1, 0), HOT, { x: px, y: KY + 14, z: pz });
    W.addBox(px - 1.4, KY, pz - 1.4, px + 1.4, KY + 12.6, pz + 1.4, solid);
  }
  // floor pattern
  lm.glowPart(new TorusGeometry(10, 0.2, 4, 32), GLOW, { x, y: KY + 0.05, z, rx: Math.PI / 2 });
  lm.glowPart(new TorusGeometry(17, 0.2, 4, 40), 0x7a4ad8, { x, y: KY + 0.05, z, rx: Math.PI / 2 });
  // the stolen throne
  const t = FORT.throne;
  box(t.x - 4, KY, t.z - 2.5, t.x + 4, KY + 1.4, t.z + 2.5, 'plain', TRIM);
  box(t.x - 2.6, KY + 1.4, t.z - 1, t.x + 2.6, KY + 3, t.z + 1.8, 'plain', 0x6b1f3a);
  box(t.x - 2.8, KY + 1.4, t.z - 2.4, t.x + 2.8, KY + 9, t.z - 1, 'plain', MID);
  for (let i = -2; i <= 2; i++) lm.part(new ConeGeometry(0.7, 3.4 - Math.abs(i) * 0.6, 5), TRIM, { x: t.x + i * 1.2, y: KY + 10.4 - Math.abs(i) * 0.3, z: t.z - 1.7 });
  lm.glowPart(new OctahedronGeometry(0.9, 0), HOT, { x: t.x, y: KY + 7, z: t.z - 0.9 });

  // jump pads on the deck (up to the throne room)
  for (const p of FORT.jumpPads) {
    lm.part(new CylinderGeometry(3, 3.4, 0.4, 16), DARK, { x: p.x, y: Y + 0.2, z: p.z });
    lm.glowPart(new CylinderGeometry(2.4, 2.4, 0.12, 16), GLOW, { x: p.x, y: Y + 0.45, z: p.z });
  }

  // street launch pad
  const pd = FORT.pad;
  lm.part(new CylinderGeometry(4.2, 4.6, 0.3, 20), DARK, { x: pd.x, y: 0.15, z: pd.z });
  lm.glowPart(new CylinderGeometry(3.4, 3.4, 0.08, 20), GLOW, { x: pd.x, y: 0.32, z: pd.z });
  lm.glowPart(new TorusGeometry(4.4, 0.18, 4, 28), TRIM, { x: pd.x, y: 0.34, z: pd.z, rx: Math.PI / 2 });
}
