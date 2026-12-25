// Crowd renderer: every enemy in the city is drawn with a handful of InstancedMeshes,
// one per body part / prop shape (legs, arms, torso, head variants, weapons, drones).
// A whole street fight costs ~10-20 draw calls however many enemies are in it.
//
// Each part geometry carries a per-vertex `slot`: 0 = its own vertex colour, 1 = the
// instance's primary colour (jacket), 2 = secondary (trousers / hat), 3 = skin.
// Per-instance attributes give each enemy its own palette plus a white hit flash and a
// red wind-up glow (the "telegraph" that tells you a punch or shot is coming).
// A negative glow is purple instead: Eclipse's GRIP highlights what he can lift.
import {
  InstancedMesh, InstancedBufferAttribute, BufferGeometry, BufferAttribute, MeshToonMaterial, DynamicDrawUsage, Matrix4,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PartBuilder } from '../../renderer/geoKit.js';
import { outline } from '../../renderer/materials.js';
import { toonRamp } from '../../renderer/textures.js';
import { box, sph, cyl, cap, tor, cone, dome, ico } from '../../heroes/parts.js';

// Sentinel colours replaced by the palette slots (never used as real colours).
export const PRIM = 0xff00fe, SEC = 0x00fffe, SKIN = 0xfeff01;
const SENT = [[PRIM, 1], [SEC, 2], [SKIN, 3]];

const DARK = 0x24222b, METAL = 0x8c919c, STEEL = 0x5c6370, WOOD = 0x9a6a3a, WHITE = 0xf4f1ea, BLACK = 0x15141a;
const EYE = 0x101015;

function slotted(pb) {
  const g = pb.build();
  const col = g.attributes.color.array;
  const n = g.attributes.position.count;
  const slot = new Float32Array(n);
  const c = [];
  for (const [hex, s] of SENT) c.push([((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, s]);
  for (let i = 0; i < n; i++) {
    const r = col[i * 3], gg = col[i * 3 + 1], b = col[i * 3 + 2];
    for (const [cr, cg, cb, s] of c) {
      // PartBuilder stores linear colours; compare loosely
      if (Math.abs(r - cr) < 0.02 && Math.abs(gg - cg) < 0.02 && Math.abs(b - cb) < 0.02) slot[i] = s;
    }
  }
  g.setAttribute('slot', new BufferAttribute(slot, 1));
  return g;
}

function hullOf(geo) {
  const g = new BufferGeometry();
  g.setAttribute('position', geo.attributes.position.clone());
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

// ---------------------------------------------------------------- part shapes
// All humanoid parts are built for a 1.8 m figure. Pivots: legs at the hip (hang down),
// arms at the shoulder (hang down), head at the neck, torso at the feet.
const B = {
  leg() {
    const p = new PartBuilder();
    p.add(cap(0.115, 0.62), SEC, { y: -0.42 });
    p.add(box(0.2, 0.14, 0.32), BLACK, { y: -0.88, z: -0.05 });
    return p;
  },
  arm() {
    const p = new PartBuilder();
    p.add(cap(0.09, 0.42), PRIM, { y: -0.27 });
    p.add(sph(0.1, 10, 8), SKIN, { y: -0.6 });
    return p;
  },
  torso() {
    const p = new PartBuilder();
    p.add(box(0.42, 0.18, 0.26), SEC, { y: 0.98 }); // hips
    p.add(cap(0.22, 0.32, 12), PRIM, { y: 1.24, sx: 1.15, sz: 0.8 }); // chest
    p.add(box(0.46, 0.06, 0.28), BLACK, { y: 1.06 }); // belt
    p.add(cyl(0.07, 0.08, 0.12, 8), SKIN, { y: 1.53 }); // neck
    return p;
  },
  robotTorso() {
    const p = new PartBuilder();
    p.add(box(0.44, 0.2, 0.28), STEEL, { y: 0.98 });
    p.add(box(0.56, 0.5, 0.36), PRIM, { y: 1.27 });
    p.add(box(0.3, 0.18, 0.04), 0x2bd1ff, { y: 1.3, z: -0.19 }); // chest light
    for (const s of [-1, 1]) p.add(sph(0.12, 10, 8), STEEL, { x: s * 0.3, y: 1.45 });
    p.add(cyl(0.08, 0.08, 0.1, 8), STEEL, { y: 1.55 });
    return p;
  },
  monsterTorso() {
    const p = new PartBuilder();
    p.add(sph(0.3, 12, 9), SKIN, { y: 1.0, sx: 1.1, sz: 0.9 });
    p.add(sph(0.36, 14, 10), SKIN, { y: 1.3, z: 0.04, sx: 1.15, sz: 0.95 });
    p.add(sph(0.26, 12, 8), PRIM, { y: 1.22, z: -0.12, sx: 1.1, sy: 0.9, sz: 0.7 }); // belly patch
    for (let i = 0; i < 4; i++) p.add(cone(0.07, 0.22, 6), SEC, { y: 1.58 - i * 0.16, z: 0.32 + i * 0.02, rx: 0.9 }); // back spikes
    return p;
  },
  head() {
    const p = new PartBuilder();
    p.add(sph(0.18, 14, 10), SKIN, { y: 0.17 });
    for (const s of [-1, 1]) {
      p.add(sph(0.03, 6, 5), EYE, { x: s * 0.07, y: 0.19, z: -0.155 });
      p.add(box(0.08, 0.02, 0.02), EYE, { x: s * 0.07, y: 0.25, z: -0.16, rz: s * 0.35 }); // grumpy brows
    }
    return p;
  },
  headBeanie() {
    const p = B.head();
    p.add(dome(0.19, 14, 6), SEC, { y: 0.21 });
    p.add(cyl(0.195, 0.195, 0.06, 14), SEC, { y: 0.22 });
    p.add(sph(0.05, 6, 5), WHITE, { y: 0.41 });
    return p;
  },
  headShades() {
    const p = new PartBuilder();
    p.add(sph(0.18, 14, 10), SKIN, { y: 0.17 });
    p.add(box(0.3, 0.06, 0.04), BLACK, { y: 0.2, z: -0.16 }); // sunglasses
    p.add(dome(0.185, 14, 5), BLACK, { y: 0.2, rx: -0.25 }); // slicked hair
    return p;
  },
  headCap() {
    const p = B.head();
    p.add(dome(0.19, 14, 6), SEC, { y: 0.22 });
    p.add(box(0.26, 0.03, 0.18), SEC, { y: 0.23, z: -0.2 }); // peak
    return p;
  },
  headHood() {
    const p = new PartBuilder();
    p.add(sph(0.19, 14, 10), PRIM, { y: 0.17 }); // balaclava
    p.add(box(0.24, 0.07, 0.04), SKIN, { y: 0.2, z: -0.165 }); // eye slit
    for (const s of [-1, 1]) p.add(sph(0.028, 6, 5), EYE, { x: s * 0.06, y: 0.2, z: -0.185 });
    return p;
  },
  headBandana() {
    const p = B.head();
    p.add(box(0.37, 0.12, 0.36), SEC, { y: 0.1, z: -0.02 }); // face scarf
    p.add(dome(0.185, 14, 5), BLACK, { y: 0.22 });
    return p;
  },
  headRiot() {
    const p = new PartBuilder();
    p.add(sph(0.18, 14, 10), SKIN, { y: 0.17 });
    p.add(dome(0.23, 14, 7), DARK, { y: 0.18, sy: 1.1 });
    p.add(box(0.34, 0.16, 0.04), 0x3a5a7a, { y: 0.16, z: -0.2 }); // visor
    return p;
  },
  headBike() {
    const p = new PartBuilder();
    p.add(sph(0.22, 14, 10), PRIM, { y: 0.18 });
    p.add(box(0.3, 0.12, 0.05), BLACK, { y: 0.17, z: -0.2 });
    p.add(box(0.06, 0.03, 0.36), WHITE, { y: 0.4 }); // racing stripe
    return p;
  },
  headGuard() {
    const p = new PartBuilder();
    p.add(sph(0.2, 14, 10), PRIM, { y: 0.18 });
    p.add(box(0.32, 0.07, 0.05), 0xff3df0, { y: 0.19, z: -0.18 }); // glowing visor band
    p.add(cone(0.06, 0.22, 6), SEC, { y: 0.45 }); // crest
    return p;
  },
  headRobot() {
    const p = new PartBuilder();
    p.add(box(0.34, 0.3, 0.3), PRIM, { y: 0.18 });
    p.add(box(0.26, 0.07, 0.04), 0xff3b2a, { y: 0.21, z: -0.16 }); // single eye strip
    p.add(cyl(0.015, 0.015, 0.2, 5), STEEL, { x: 0.1, y: 0.42 });
    p.add(sph(0.035, 6, 5), 0xff3b2a, { x: 0.1, y: 0.53 });
    return p;
  },
  headMonster() {
    const p = new PartBuilder();
    p.add(sph(0.26, 14, 10), SKIN, { y: 0.16, sx: 1.1 });
    p.add(box(0.36, 0.12, 0.22), SKIN, { y: 0.02, z: -0.12 }); // jaw
    for (const s of [-1, 1]) {
      p.add(cone(0.05, 0.22, 6), WHITE, { x: s * 0.17, y: 0.42, rz: -s * 0.4 }); // horns
      p.add(sph(0.06, 8, 6), 0xfff04a, { x: s * 0.1, y: 0.22, z: -0.22 }); // eyes
      p.add(cone(0.025, 0.08, 4), WHITE, { x: s * 0.1, y: 0.1, z: -0.24, rx: Math.PI }); // fangs
    }
    return p;
  },
  headMedic() {
    const p = B.head();
    p.add(cyl(0.18, 0.19, 0.15, 14), WHITE, { y: 0.32 });
    p.add(box(0.12, 0.035, 0.03), 0xe8323c, { y: 0.33, z: -0.19 });
    p.add(box(0.035, 0.12, 0.03), 0xe8323c, { y: 0.33, z: -0.19 });
    p.add(box(0.24, 0.11, 0.06), 0x9ad8ff, { y: 0.08, z: -0.15 }); // mask
    return p;
  },
  headCaptain() {
    const p = B.head();
    p.add(cyl(0.25, 0.19, 0.12, 16), PRIM, { y: 0.35 }); // peaked cap
    p.add(box(0.28, 0.03, 0.18), BLACK, { y: 0.27, z: -0.2, rx: 0.2 });
    p.add(sph(0.045, 8, 6), 0xffd23f, { y: 0.35, z: -0.22 }); // badge
    p.add(box(0.2, 0.05, 0.05), 0x24180f, { y: 0.1, z: -0.17 }); // moustache
    return p;
  },
  // ---- props (held in the right hand unless noted; built pointing down the arm)
  bat() {
    const p = new PartBuilder();
    p.add(cyl(0.035, 0.06, 0.75, 8), WOOD, { y: -0.3, z: -0.05, rx: -1.35 });
    return p;
  },
  blaster() {
    const p = new PartBuilder();
    p.add(box(0.07, 0.12, 0.3), DARK, { y: -0.04, z: -0.12 });
    p.add(cyl(0.03, 0.03, 0.18, 8), STEEL, { y: -0.01, z: -0.32, rx: Math.PI / 2 });
    p.add(box(0.06, 0.03, 0.12), 0xff6a2a, { y: 0.03, z: -0.1 }); // glow strip
    return p;
  },
  rifle() {
    const p = new PartBuilder();
    p.add(box(0.07, 0.1, 0.75), DARK, { y: -0.02, z: -0.28 });
    p.add(cyl(0.025, 0.025, 0.5, 8), STEEL, { y: 0.0, z: -0.85, rx: Math.PI / 2 });
    p.add(cyl(0.04, 0.04, 0.22, 8), BLACK, { y: 0.08, z: -0.3, rx: Math.PI / 2 }); // scope
    return p;
  },
  shield() {
    // on the left forearm. Built for the guard pose (arm raised forward ~90 deg):
    // arm-local -y points forward, -z points up.
    const p = new PartBuilder();
    p.add(box(0.75, 0.08, 1.15), 0x2d3a4a, { y: -0.5, z: -0.05 });
    p.add(box(0.6, 0.09, 0.18), 0x9ad8ff, { y: -0.505, z: -0.35 }); // window
    p.add(box(0.77, 0.1, 0.06), PRIM, { y: -0.5, z: 0.5 });
    return p;
  },
  crate() {
    const p = new PartBuilder();
    p.add(box(0.5, 0.4, 0.4), WOOD, {});
    p.add(box(0.52, 0.06, 0.42), 0x6e4a26, { y: 0.1 });
    p.add(box(0.52, 0.06, 0.42), 0x6e4a26, { y: -0.1 });
    return p;
  },
  wrench() {
    const p = new PartBuilder();
    p.add(box(0.05, 0.05, 0.5), STEEL, { y: -0.02, z: -0.22 });
    p.add(tor(0.07, 0.025, 5, 10), STEEL, { y: -0.02, z: -0.5, rx: Math.PI / 2 });
    return p;
  },
  medkit() {
    const p = new PartBuilder();
    p.add(box(0.14, 0.26, 0.34), WHITE, { y: -0.2 });
    for (const s of [-1, 1]) {
      p.add(box(0.02, 0.05, 0.18), 0xe8323c, { x: s * 0.075, y: -0.2 });
      p.add(box(0.02, 0.18, 0.05), 0xe8323c, { x: s * 0.075, y: -0.2 });
    }
    return p;
  },
  blade() {
    const p = new PartBuilder();
    p.add(box(0.025, 0.06, 0.75), 0xdfe8f2, { z: -0.45 });
    p.add(box(0.05, 0.12, 0.04), 0xffd23f, { z: -0.08 });
    p.add(box(0.04, 0.05, 0.18), BLACK, { z: 0.03 });
    return p;
  },
  bomb() {
    const p = new PartBuilder();
    p.add(sph(0.3, 14, 10), DARK, { y: 0.05 });
    p.add(cyl(0.07, 0.07, 0.1, 8), STEEL, { y: 0.36 });
    p.add(cyl(0.02, 0.02, 0.18, 5), 0xf4e0b0, { x: 0.04, y: 0.48, rz: -0.4 });
    p.add(sph(0.055, 8, 6), 0xffb020, { x: 0.08, y: 0.57 });
    p.add(box(0.2, 0.05, 0.05), 0xff3b2a, { y: 0.08, z: -0.29 });
    return p;
  },
  crown() {
    // floats over an elite
    const p = new PartBuilder();
    p.add(cyl(0.16, 0.135, 0.08, 10), PRIM, {});
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      p.add(cone(0.05, 0.14, 5), PRIM, { x: Math.cos(a) * 0.135, y: 0.1, z: Math.sin(a) * 0.135 });
    }
    return p;
  },
  droneBody() {
    const p = new PartBuilder();
    p.add(sph(0.32, 14, 10), PRIM, { sy: 0.55 });
    p.add(sph(0.12, 10, 8), 0xff3b2a, { y: -0.08, z: -0.22 }); // eye
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      p.add(box(0.5, 0.05, 0.07), STEEL, { x: Math.cos(a) * 0.35, z: Math.sin(a) * 0.35, ry: -a });
      p.add(cyl(0.07, 0.07, 0.08, 8), DARK, { x: Math.cos(a) * 0.6, y: 0.03, z: Math.sin(a) * 0.6 });
    }
    p.add(cyl(0.03, 0.03, 0.18, 6), DARK, { y: -0.22, z: -0.1 }); // zapper
    return p;
  },
  rotor() {
    const p = new PartBuilder();
    p.add(box(0.42, 0.015, 0.06), BLACK, {});
    p.add(box(0.06, 0.015, 0.42), BLACK, {});
    return p;
  },
  // ---- civilians
  headHair() {
    const p = B.head();
    p.add(dome(0.19, 14, 6), SEC, { y: 0.2, rx: -0.15 });
    return p;
  },
  headLong() {
    const p = B.head();
    p.add(dome(0.195, 14, 6), SEC, { y: 0.2 });
    p.add(box(0.34, 0.34, 0.12), SEC, { y: 0.06, z: 0.13 });
    return p;
  },
  headBun() {
    const p = B.head();
    p.add(dome(0.19, 14, 6), SEC, { y: 0.2 });
    p.add(sph(0.09, 10, 8), SEC, { y: 0.4, z: 0.06 });
    return p;
  },
  headHat() {
    const p = B.head();
    p.add(cyl(0.3, 0.3, 0.03, 16), SEC, { y: 0.27 });
    p.add(cyl(0.16, 0.18, 0.16, 14), SEC, { y: 0.35 });
    p.add(cyl(0.185, 0.185, 0.04, 14), PRIM, { y: 0.31 });
    return p;
  },
  // ---- traffic (origin = body centre; ground at y = -0.75; front = -z)
  car() {
    const p = new PartBuilder();
    p.add(box(1.8, 0.62, 4.0), PRIM, { y: -0.12 });
    p.add(box(1.56, 0.52, 2.1), PRIM, { y: 0.45, z: 0.2 });
    p.add(box(1.5, 0.42, 0.05), 0x2b4560, { y: 0.47, z: -0.86, rx: -0.35 }); // windscreen
    p.add(box(1.58, 0.36, 1.7), 0x2b4560, { y: 0.47, z: 0.22 }); // side windows
    p.add(box(1.84, 0.16, 0.12), DARK, { y: -0.32, z: -2.0 });
    p.add(box(1.84, 0.16, 0.12), DARK, { y: -0.32, z: 2.0 });
    for (const s of [-1, 1]) {
      p.add(box(0.32, 0.14, 0.05), 0xfff6c8, { x: s * 0.62, y: -0.02, z: -2.01 });
      p.add(box(0.3, 0.12, 0.05), 0xe8323c, { x: s * 0.64, y: -0.02, z: 2.01 });
    }
    return p;
  },
  taxi() {
    const p = B.car();
    p.add(box(0.7, 0.2, 0.3), WHITE, { y: 0.8, z: 0.2 });
    p.add(box(1.82, 0.08, 4.02), BLACK, { y: -0.02 }); // check stripe
    return p;
  },
  van() {
    const p = new PartBuilder();
    p.add(box(1.9, 1.5, 4.3), PRIM, { y: 0.3 });
    p.add(box(1.7, 0.55, 0.05), 0x2b4560, { y: 0.62, z: -2.16 });
    for (const s of [-1, 1]) p.add(box(0.05, 0.45, 0.7), 0x2b4560, { x: s * 0.96, y: 0.62, z: -1.6 });
    p.add(box(1.94, 0.3, 2.4), SEC, { y: 0.3, z: 0.7 }); // side stripe
    p.add(box(1.94, 0.18, 0.12), DARK, { y: -0.36, z: -2.18 });
    for (const s of [-1, 1]) p.add(box(0.3, 0.14, 0.05), 0xfff6c8, { x: s * 0.66, y: -0.1, z: -2.16 });
    return p;
  },
  wheel() {
    const p = new PartBuilder();
    p.add(cyl(0.34, 0.34, 0.26, 12), BLACK, { rz: Math.PI / 2 });
    p.add(cyl(0.18, 0.18, 0.28, 8), METAL, { rz: Math.PI / 2 });
    return p;
  },
  // ---- loose street objects (origin = centre)
  bin() {
    const p = new PartBuilder();
    p.add(cyl(0.3, 0.26, 0.86, 12), PRIM, {});
    p.add(cyl(0.33, 0.33, 0.08, 12), SEC, { y: 0.45 });
    p.add(box(0.2, 0.05, 0.05), SEC, { y: 0.51 });
    return p;
  },
  barrel() {
    const p = new PartBuilder();
    p.add(cyl(0.32, 0.32, 0.9, 12), PRIM, {});
    p.add(tor(0.32, 0.03, 4, 12), DARK, { y: 0.22, rx: Math.PI / 2 });
    p.add(tor(0.32, 0.03, 4, 12), DARK, { y: -0.22, rx: Math.PI / 2 });
    return p;
  },
  cart() {
    // runaway market cart (origin on the ground): fruit and veg piled on a wooden bed
    const p = new PartBuilder();
    p.add(box(1.5, 0.18, 2.4), WOOD, { y: 0.75 });
    p.add(box(1.5, 0.4, 0.08), 0x6e4a26, { y: 1.02, z: 1.16 });
    p.add(box(1.5, 0.4, 0.08), 0x6e4a26, { y: 1.02, z: -1.16 });
    p.add(box(0.08, 0.4, 2.4), 0x6e4a26, { x: 0.71, y: 1.02 });
    p.add(box(0.08, 0.4, 2.4), 0x6e4a26, { x: -0.71, y: 1.02 });
    for (let i = 0; i < 10; i++) p.add(sph(0.17, 8, 6), i % 3 === 0 ? 0x5cc04a : i % 3 === 1 ? 0xe8323c : 0xffb020, { x: -0.45 + (i % 4) * 0.3, y: 1.05 + (i % 2) * 0.12, z: -0.8 + Math.floor(i / 4) * 0.7 });
    p.add(box(1.6, 0.06, 2.5), PRIM, { y: 1.9 }); // striped awning
    p.add(box(0.06, 1.0, 0.06), 0x6e4a26, { x: 0.72, y: 1.4, z: 1.1 });
    p.add(box(0.06, 1.0, 0.06), 0x6e4a26, { x: -0.72, y: 1.4, z: 1.1 });
    p.add(box(0.06, 1.0, 0.06), 0x6e4a26, { x: 0.72, y: 1.4, z: -1.1 });
    p.add(box(0.06, 1.0, 0.06), 0x6e4a26, { x: -0.72, y: 1.4, z: -1.1 });
    for (const [x, z] of [[0.8, 0.8], [-0.8, 0.8], [0.8, -0.8], [-0.8, -0.8]]) p.add(cyl(0.36, 0.36, 0.12, 12), DARK, { x, y: 0.36, z, rz: Math.PI / 2 });
    p.add(box(0.06, 0.06, 1.0), 0x6e4a26, { x: 0.4, y: 0.8, z: -1.6 });
    p.add(box(0.06, 0.06, 1.0), 0x6e4a26, { x: -0.4, y: 0.8, z: -1.6 });
    return p;
  },
  panel() {
    // ride control box (origin on the ground)
    const p = new PartBuilder();
    p.add(box(0.9, 1.4, 0.6), METAL, { y: 0.7 });
    p.add(box(0.92, 0.12, 0.62), PRIM, { y: 1.35 });
    p.add(box(0.6, 0.4, 0.04), 0x111018, { y: 0.95, z: -0.31 });
    p.add(sph(0.06, 8, 6), 0xff3b30, { x: -0.2, y: 0.95, z: -0.34 });
    p.add(sph(0.06, 8, 6), 0xffd23f, { x: 0, y: 0.95, z: -0.34 });
    p.add(sph(0.06, 8, 6), 0x5cc04a, { x: 0.2, y: 0.95, z: -0.34 });
    p.add(cyl(0.03, 0.03, 0.5, 6), STEEL, { x: 0.3, y: 1.65, rz: 0.3 });
    p.add(box(0.5, 0.1, 0.4), DARK, { y: 0.05 });
    return p;
  },
  boat() {
    // getaway speedboat (origin at the waterline, bow towards -z)
    const p = new PartBuilder();
    p.add(box(2.6, 1.1, 6.4), 0xf2f2f2, { y: 0.2 });
    p.add(cone(1.3, 1.8, 4), 0xf2f2f2, { y: 0.2, z: -4.1, rx: -Math.PI / 2, ry: Math.PI / 4, sy: 1, sx: 1.4, sz: 0.85 });
    p.add(box(2.64, 0.25, 6.44), PRIM, { y: 0.55 });
    p.add(box(1.8, 0.9, 1.8), DARK, { y: 1.2, z: 0.6 });
    p.add(box(1.7, 0.5, 0.06), 0x9ad8ff, { y: 1.35, z: -0.33 });
    p.add(box(0.5, 0.7, 0.5), STEEL, { y: 0.6, z: 3.3 });
    return p;
  },
  boulder() {
    // breakable quarry boulder (origin on the ground)
    const p = new PartBuilder();
    p.add(ico(1.1, 0), 0xa88a68, { y: 0.85, sy: 0.8, ry: 0.4 });
    p.add(ico(0.7, 0), 0x957a5c, { x: 0.65, y: 0.5, z: 0.3, ry: 1.2 });
    p.add(ico(0.55, 0), 0xb89c78, { x: -0.6, y: 0.45, z: -0.35, rx: 0.6 });
    p.add(box(0.5, 0.06, 0.04), 0x5b4a39, { x: 0.1, y: 1.2, z: -0.86, rz: 0.5 }); // crack
    return p;
  },
  rubble() {
    // a broken chunk of building: concrete block with a torn facade face
    const p = new PartBuilder();
    p.add(box(1.1, 0.8, 0.9), 0x8d8a86, { rx: 0.1, rz: 0.08 });
    p.add(box(0.7, 0.5, 0.06), PRIM, { y: 0.05, z: 0.47, rz: 0.12 });
    p.add(box(0.5, 0.45, 0.6), 0x75726e, { x: 0.45, y: 0.3, z: -0.1, ry: 0.5, rx: 0.3 });
    p.add(box(0.06, 0.9, 0.06), 0x5c6370, { x: -0.3, y: 0.5, z: 0.1, rz: 0.4 });
    return p;
  },
  eyes() {
    // two burning slits (Eclipse's shadow soldiers; origin at the neck)
    const p = new PartBuilder();
    for (const s of [-1, 1]) p.add(box(0.085, 0.036, 0.03), PRIM, { x: s * 0.075, y: 0.2, z: -0.215, rz: s * 0.28 });
    return p;
  },
  cone() {
    const p = new PartBuilder();
    p.add(box(0.44, 0.06, 0.44), 0xff6a1f, { y: -0.33 });
    p.add(cone(0.2, 0.62, 10), 0xff6a1f, { y: 0.0 });
    p.add(cyl(0.12, 0.14, 0.1, 10), WHITE, { y: 0.02 });
    return p;
  },
};

/** Part name -> { outline: bool, shadow: bool }. Small props skip the outline pass. */
const PARTS = {
  leg: [1, 1], arm: [1, 1], torso: [1, 1], robotTorso: [1, 1], monsterTorso: [1, 1],
  headBeanie: [1, 1], headShades: [1, 1], headCap: [1, 1], headHood: [1, 1], headBandana: [1, 1],
  headRiot: [1, 1], headBike: [1, 1], headGuard: [1, 1], headRobot: [1, 1], headMonster: [1, 1],
  headMedic: [1, 1], headCaptain: [1, 1], medkit: [0, 1], blade: [0, 1], bomb: [1, 1], crown: [1, 0],
  bat: [0, 1], blaster: [0, 0], rifle: [0, 1], shield: [1, 1], crate: [1, 1], wrench: [0, 0],
  droneBody: [1, 1], eyes: [0, 0], rotor: [0, 0],
  headHair: [1, 1], headLong: [1, 1], headBun: [1, 1], headHat: [1, 1],
  car: [1, 1], taxi: [1, 1], van: [1, 1], wheel: [0, 0], bin: [1, 1], barrel: [1, 1], cone: [1, 1], rubble: [1, 1], cart: [1, 1], panel: [1, 1], boat: [1, 1], boulder: [1, 1],
};
// instances per part (default: the humanoid cap)
const CAPS = { eyes: 0.5, medkit: 0.15, blade: 0.25, bomb: 0.2, headMedic: 0.15, headCaptain: 0.15, crown: 0.4, leg: 2, arm: 2, rotor: 2, wheel: 1.5, car: 0.3, taxi: 0.2, van: 0.2, bin: 0.5, barrel: 0.5, cone: 0.5, crate: 0.6, rubble: 0.5, cart: 0.05, panel: 0.06, boat: 0.03, boulder: 0.12 };

let crowdMat = null;
function crowdMaterial() {
  if (crowdMat) return crowdMat;
  crowdMat = new MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: toonRamp(3) });
  crowdMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float slot;
        attribute vec3 iPrim;
        attribute vec3 iSec;
        attribute vec3 iSkin;
        attribute vec2 iFx;
        // Eclipse's shadow soldiers (iFx.x below zero): nearly black, lit purple round the edges
        vec3 shadeRim(float k) {
          vec3 n = normalize(normalMatrix * (mat3(instanceMatrix) * normal));
          float r = 1.0 - clamp(n.z, 0.0, 1.0);
          return vec3(0.42, 0.1, 1.0) * (r * r * r * 0.6 * k) + vec3(0.004, 0.0, 0.012);
        }`)
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        vec3 slotCol = slot < 0.5 ? vColor.rgb : slot < 1.5 ? iPrim : slot < 2.5 ? iSec : iSkin;
        vColor.rgb = (iFx.x >= 0.0 ? mix(slotCol, vec3(1.0), iFx.x) : slotCol * (1.0 + iFx.x) + shadeRim(-iFx.x)) + (iFx.y >= 0.0 ? vec3(iFx.y, iFx.y * 0.12, iFx.y * 0.05) : vec3(-iFx.y * 0.62, -iFx.y * 0.18, -iFx.y));`,
      );
  };
  crowdMat.customProgramCacheKey = () => 'crowd';
  return crowdMat;
}

class Batch {
  constructor(name, cap, scene) {
    const geo = slotted(B[name]());
    const [ol, sh] = PARTS[name];
    this.cap = cap;
    this.n = 0;
    this.prim = new InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(DynamicDrawUsage);
    this.sec = new InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(DynamicDrawUsage);
    this.skin = new InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(DynamicDrawUsage);
    this.fx = new InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(DynamicDrawUsage);
    geo.setAttribute('iPrim', this.prim);
    geo.setAttribute('iSec', this.sec);
    geo.setAttribute('iSkin', this.skin);
    geo.setAttribute('iFx', this.fx);
    this.mesh = new InstancedMesh(geo, crowdMaterial(), cap);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = !!sh;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.name = 'crowd-' + name;
    scene.add(this.mesh);
    this.hull = null;
    if (ol) {
      this.hull = new InstancedMesh(hullOf(geo), outline(0.03, 0x111018, null, true), cap);
      this.hull.instanceMatrix = this.mesh.instanceMatrix; // same buffer, uploaded once
      this.hull.frustumCulled = false;
      this.hull.count = 0;
      this.hull.visible = false;
      scene.add(this.hull);
    }
  }

  push(m, e) {
    const i = this.n;
    if (i >= this.cap) return;
    this.n++;
    m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const pal = e.pal;
    const a = this.prim.array, b = this.sec.array, c = this.skin.array, f = this.fx.array;
    a[i * 3] = pal[0]; a[i * 3 + 1] = pal[1]; a[i * 3 + 2] = pal[2];
    b[i * 3] = pal[3]; b[i * 3 + 1] = pal[4]; b[i * 3 + 2] = pal[5];
    c[i * 3] = pal[6]; c[i * 3 + 1] = pal[7]; c[i * 3 + 2] = pal[8];
    f[i * 2] = e.fxFlash;
    f[i * 2 + 1] = e.fxGlow;
  }

  end() {
    const n = this.n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (this.hull) {
      this.hull.count = n;
      this.hull.visible = n > 0;
    }
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.prim.needsUpdate = this.sec.needsUpdate = this.skin.needsUpdate = this.fx.needsUpdate = true;
    }
    this.n = 0;
  }
}

/** Eclipse's GRIP mode: everything liftable glows purple (value < 0 = purple glow). */
export const gripGlow = { on: false, v: 0 };

const _hide = new Matrix4().makeTranslation(0, -60, 0);
const WARM_ENEMY = { pal: [1, 1, 1, 1, 1, 1, 1, 1, 1], fxFlash: 0, fxGlow: 0 };

export class Crowd {
  /** @param {Scene} scene  @param {number} cap instances per part */
  constructor(scene, cap = 128) {
    this.batches = {};
    for (const name of Object.keys(PARTS)) this.batches[name] = new Batch(name, Math.ceil(cap * (CAPS[name] ?? 1)), scene);
    this.list = Object.values(this.batches);
  }

  batch(name) {
    return this.batches[name];
  }

  begin() {}

  end() {
    for (let i = 0; i < this.list.length; i++) this.list[i].end();
  }

  /** One hidden instance of every part so all shaders/buffers are ready (loading screen). */
  warm() {
    for (const b of this.list) b.push(_hide, WARM_ENEMY);
    this.end();
    for (const b of this.list) {
      b.n = 1;
      b.mesh.count = 1;
      b.mesh.visible = true;
      if (b.hull) {
        b.hull.count = 1;
        b.hull.visible = true;
      }
      b.n = 0;
    }
  }
}
