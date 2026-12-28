// Instanced street/roof/park props. Each type is a small vertex-coloured merged model;
// chunks draw every instance of a type with one InstancedMesh.
import {
  BoxGeometry, CylinderGeometry, ConeGeometry, OctahedronGeometry, PlaneGeometry, IcosahedronGeometry, DodecahedronGeometry, SphereGeometry, TorusGeometry, CircleGeometry,
} from 'three';
import { PartBuilder } from '../renderer/geoKit.js';

/**
 * collide: { r, h } adds a small collision box per instance (scaled).
 * lod: false keeps the prop visible at distance (big things like trees in the park).
 */
export const PROP_TYPES = {
  tree: { collide: { r: 0.4, h: 4 }, lod: false },
  pine: { collide: { r: 0.4, h: 4 }, lod: false },
  lamp: {},
  vent: {},
  antenna: { shadow: false },
  roofTank: {},
  rock: { collide: { r: 1.2, h: 1.8 } },
  bench: { shadow: false },
  stall: { collide: { r: 1.6, h: 2.6 } },
  stallVeg: { collide: { r: 1.6, h: 2.6 } },
  stallBread: { collide: { r: 1.6, h: 2.6 } },
  stallFlower: { collide: { r: 1.6, h: 2.6 } },
  bunting: { shadow: false },
  cafeTable: { collide: { r: 0.5, h: 0.9 } },
  shopWindow: { shadow: false },
  bush: { shadow: false },
  cone: { shadow: false },
  fence: { shadow: false },
  heli: { shadow: false },
  streetTree: { collide: { r: 0.6, h: 3 } },
  hydrant: { shadow: false },
  bin: { shadow: false },
  busStop: { collide: { r: 0.3, h: 2.6 } },
  awning: { shadow: false },
  flowerBed: { shadow: false },
  grass: { shadow: false, lod: true },
  picnic: {},
  hayBale: { collide: { r: 0.8, h: 1.4 } },
  scarecrow: {},
  parkLamp: {},
  wildflowers: { shadow: false },
  bollard: {},
  barrels: { collide: { r: 0.9, h: 1.0 } },
  crates: { collide: { r: 1.0, h: 1.6 } },
  forklift: { collide: { r: 1.0, h: 2.2 } },
  rollerDoor: { shadow: false },
  pipeRun: {},
  frontDoor: { shadow: false },
  windowBox: { shadow: false },
  aerial: { shadow: false },
  washingLine: { shadow: false },
  entrance: {},
};

/** Props fixed to the front of a wall: [half width, from this height, to this height, how far they stick out]. */
export const WALL_PROPS = {
  entrance: [3.8, 0, 4.9, 2.6],
  rollerDoor: [2.1, 0, 3.9, 0.3],
  frontDoor: [0.75, 0, 2.6, 0.6],
  shopWindow: [2, 0, 2.7, 0.1],
  awning: [2, 2.4, 3.4, 1.5],
  windowBox: [0.8, 4.1, 4.9, 0.4],
  pipeRun: [4, 4.8, 5.8, 0.9],
};

/** Market stall: striped canopy and four trays piled with goods. */
function stall(pb, stripe, goods) {
  pb.add(new BoxGeometry(3, 1.0, 1.8), 0x9b6a3c, { y: 0.5 });
  for (const [x, z] of [[-1.4, -0.8], [1.4, -0.8], [-1.4, 0.8], [1.4, 0.8]]) pb.add(new BoxGeometry(0.1, 2.4, 0.1), 0x6b4a2b, { x, y: 1.2, z });
  for (let i = 0; i < 5; i++) {
    pb.add(new BoxGeometry(0.64, 0.12, 2.4), i % 2 ? 0xffffff : stripe, { x: -1.28 + i * 0.64, y: 2.45, rx: 0.12 });
    pb.add(new BoxGeometry(0.64, 0.35, 0.06), i % 2 ? 0xffffff : stripe, { x: -1.28 + i * 0.64, y: 2.18, z: 1.2 });
  }
  goods.forEach((c, i) => {
    const x = -1.08 + i * 0.72;
    pb.add(new BoxGeometry(0.66, 0.16, 1.5), 0xc8964f, { x, y: 1.08 });
    for (let k = 0; k < 3; k++) pb.add(new OctahedronGeometry(0.3, 0), c, { x: x + (k === 1 ? 0.08 : -0.06), y: 1.25, z: -0.45 + k * 0.45, ry: k });
  });
}

const cache = new Map();

export function buildPropGeometry(type) {
  if (cache.has(type)) return cache.get(type);
  const pb = new PartBuilder();
  switch (type) {
    case 'tree':
      pb.add(new CylinderGeometry(0.22, 0.32, 2.4, 6), 0x7a4b2a, { y: 1.2 });
      pb.add(new IcosahedronGeometry(1.7, 0), 0x3f9e3a, { y: 3.6 });
      pb.add(new IcosahedronGeometry(1.2, 0), 0x56b84a, { x: 0.9, y: 4.3, z: 0.3 });
      pb.add(new IcosahedronGeometry(1.1, 0), 0x2f8a35, { x: -0.8, y: 4.1, z: -0.4 });
      break;
    case 'pine':
      pb.add(new CylinderGeometry(0.2, 0.28, 1.6, 6), 0x6b3f22, { y: 0.8 });
      pb.add(new ConeGeometry(1.7, 2.6, 7), 0x2c7a3c, { y: 2.6 });
      pb.add(new ConeGeometry(1.3, 2.2, 7), 0x35904a, { y: 3.8 });
      pb.add(new ConeGeometry(0.9, 1.8, 7), 0x3fa257, { y: 4.9 });
      break;
    case 'lamp':
      pb.add(new CylinderGeometry(0.09, 0.13, 5.5, 6), 0x2b2f3a, { y: 2.75 });
      pb.add(new BoxGeometry(1.4, 0.12, 0.12), 0x2b2f3a, { x: 0.6, y: 5.45 });
      pb.add(new BoxGeometry(0.6, 0.18, 0.4), 0xfff1b0, { x: 1.2, y: 5.3 });
      break;
    case 'vent':
      pb.add(new BoxGeometry(2.2, 1.2, 1.6), 0xb9bec7, { y: 0.6 });
      pb.add(new CylinderGeometry(0.55, 0.55, 0.1, 10), 0x30343d, { y: 1.22 });
      break;
    case 'antenna':
      pb.add(new CylinderGeometry(0.08, 0.14, 9, 5), 0xd0d4dc, { y: 4.5 });
      pb.add(new SphereGeometry(0.28, 6, 4), 0xff3030, { y: 9.1 });
      break;
    case 'roofTank':
      for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) pb.add(new BoxGeometry(0.18, 2, 0.18), 0x5a3d2b, { x, y: 1, z });
      pb.add(new CylinderGeometry(1.4, 1.4, 2.6, 10), 0x8b5a3c, { y: 3.3 });
      pb.add(new ConeGeometry(1.55, 1.0, 10), 0x5a3d2b, { y: 5.1 });
      break;
    case 'rock':
      pb.add(new DodecahedronGeometry(1.3, 0), 0x9a958c, { y: 0.8, sy: 0.75 });
      pb.add(new DodecahedronGeometry(0.7, 0), 0x86817a, { x: 1.1, y: 0.4, z: 0.4 });
      break;
    case 'bench':
      pb.add(new BoxGeometry(1.8, 0.12, 0.5), 0x9b6a3c, { y: 0.5 });
      pb.add(new BoxGeometry(1.8, 0.5, 0.1), 0x9b6a3c, { y: 0.8, z: 0.22 });
      pb.add(new BoxGeometry(0.1, 0.5, 0.45), 0x2b2f3a, { x: -0.8, y: 0.25 });
      pb.add(new BoxGeometry(0.1, 0.5, 0.45), 0x2b2f3a, { x: 0.8, y: 0.25 });
      break;
    case 'stall': stall(pb, 0xe8323c, [0xe8323c, 0xff8a2a, 0x7ac043, 0xffd23f]); break; // fruit
    case 'stallVeg': stall(pb, 0x2f9a4a, [0xff7a2a, 0x3f9e3a, 0x8a3f7a, 0xe8d9a0]); break;
    case 'stallBread': stall(pb, 0x2f6fd0, [0xd9a05a, 0xe8c078, 0xb5793a, 0xf4e0b0]); break;
    case 'stallFlower': stall(pb, 0xffb020, [0xff7ac0, 0xffffff, 0x8a5cff, 0xe8323c]); break;
    case 'bunting': {
      // 10 m of coloured flags hanging in a dip between two poles
      for (const x of [-5, 5]) pb.add(new CylinderGeometry(0.06, 0.08, 4.6, 5, 1, true), 0xf4f0e6, { x, y: 2.3 });
      const cols = [0xe8323c, 0xffd23f, 0x2f6fd0, 0x3bb273, 0xffffff];
      const at = (x) => 4.5 - 0.9 * (1 - (x / 5) ** 2);
      for (let i = 0; i < 4; i++) {
        const x0 = -5 + i * 2.5, y0 = at(x0), y1 = at(x0 + 2.5);
        pb.add(new BoxGeometry(Math.hypot(2.5, y1 - y0), 0.04, 0.04), 0x3a3f48, { x: x0 + 1.25, y: (y0 + y1) / 2, rz: Math.atan2(y1 - y0, 2.5) });
      }
      // one-sided triangles (a 1-segment circle), front and back
      for (let i = 0; i < 10; i++) {
        const x = -4.5 + i;
        for (const ry of [0, Math.PI]) pb.add(new CircleGeometry(0.42, 3, Math.PI / 6), cols[i % 5], { x, y: at(x) - 0.22, ry, order: 'YXZ', rz: Math.PI });
      }
      break;
    }
    case 'cafeTable':
      // round table, two chairs and a parasol (parasol tinted per table)
      pb.add(new CylinderGeometry(0.6, 0.6, 0.08, 10), 0xffffff, { y: 0.8 });
      pb.add(new CylinderGeometry(0.05, 0.05, 2.6, 5, 1, true), 0xd8d8d8, { y: 1.3 });
      pb.add(new CylinderGeometry(0.4, 0.45, 0.08, 8), 0xb0b0b0, { y: 0.04 });
      pb.add(new ConeGeometry(1.6, 0.6, 8), 0xffffff, { y: 2.6 });
      for (const x of [-1.1, 1.1]) {
        pb.add(new BoxGeometry(0.5, 0.08, 0.5), 0xc8c8c8, { x, y: 0.5 });
        pb.add(new BoxGeometry(0.08, 0.6, 0.5), 0xc8c8c8, { x: x * 1.22, y: 0.8 });
        pb.add(new BoxGeometry(0.4, 0.46, 0.4), 0x8a8a8a, { x, y: 0.23 });
      }
      break;
    case 'shopWindow':
      // a lit shop window and door on a wall at z = 0 facing +z (sits under an awning)
      pb.add(new PlaneGeometry(4.0, 2.7), 0xf4f0e6, { y: 1.35, z: 0.04 });
      pb.add(new PlaneGeometry(2.4, 1.6), 0x9fd8f0, { x: -0.6, y: 1.55, z: 0.06 });
      pb.add(new PlaneGeometry(2.4, 0.4), 0xe8c078, { x: -0.6, y: 0.95, z: 0.07 });
      pb.add(new PlaneGeometry(0.95, 2.3), 0x3a4a5c, { x: 1.35, y: 1.2, z: 0.06 });
      pb.add(new PlaneGeometry(0.6, 1.1), 0x9fd8f0, { x: 1.35, y: 1.7, z: 0.07 });
      break;
    case 'bush':
      pb.add(new IcosahedronGeometry(0.9, 0), 0x3f9e3a, { y: 0.6, sy: 0.7 });
      break;
    case 'cone':
      pb.add(new ConeGeometry(0.25, 0.7, 8), 0xff6a1f, { y: 0.35 });
      pb.add(new BoxGeometry(0.5, 0.05, 0.5), 0x222222, { y: 0.03 });
      break;
    case 'fence':
      pb.add(new BoxGeometry(4, 0.1, 0.1), 0x8b5e3c, { y: 0.9 });
      pb.add(new BoxGeometry(4, 0.1, 0.1), 0x8b5e3c, { y: 0.5 });
      pb.add(new BoxGeometry(0.14, 1.1, 0.14), 0x6b4a2b, { x: -2, y: 0.55 });
      pb.add(new BoxGeometry(0.14, 1.1, 0.14), 0x6b4a2b, { x: 2, y: 0.55 });
      break;
    case 'heli':
      // helipad marking: yellow ring + H
      pb.add(new TorusGeometry(4, 0.25, 4, 24), 0xffd23f, { y: 0.05, rx: Math.PI / 2 });
      pb.add(new BoxGeometry(0.6, 0.06, 4), 0xffffff, { x: -1.2, y: 0.05 });
      pb.add(new BoxGeometry(0.6, 0.06, 4), 0xffffff, { x: 1.2, y: 0.05 });
      pb.add(new BoxGeometry(2.4, 0.06, 0.6), 0xffffff, { y: 0.05 });
      break;
    case 'streetTree':
      // a pavement tree in a square planter
      pb.add(new CylinderGeometry(0.8, 0.8, 0.55, 4, 1, false, Math.PI / 4), 0x8d8a85, { y: 0.27 });
      pb.add(new CylinderGeometry(0.12, 0.16, 2.2, 4, 1, true), 0x7a4b2a, { y: 1.6 });
      pb.add(new IcosahedronGeometry(1.25, 0), 0x46a33f, { y: 3.2 });
      pb.add(new OctahedronGeometry(0.9, 0), 0x5cbc4c, { x: 0.6, y: 3.75, z: 0.25 });
      break;
    case 'hydrant':
      pb.add(new CylinderGeometry(0.17, 0.2, 0.7, 6, 1, true), 0xd8282e, { y: 0.35 });
      pb.add(new ConeGeometry(0.19, 0.22, 6), 0xd8282e, { y: 0.81 });
      pb.add(new BoxGeometry(0.5, 0.12, 0.12), 0xf0f0f0, { y: 0.48 });
      break;
    case 'bin':
      pb.add(new CylinderGeometry(0.3, 0.26, 0.9, 6, 1, true), 0x2f7a46, { y: 0.45 });
      pb.add(new CylinderGeometry(0.33, 0.33, 0.08, 6), 0x255e37, { y: 0.92 });
      break;
    case 'busStop':
      // shelter facing +z (the road): roof, back panel, side panel, bench and a sign
      pb.add(new BoxGeometry(3.4, 0.12, 1.5), 0x2b2f3a, { y: 2.55 });
      pb.add(new BoxGeometry(3.2, 1.9, 0.06), 0xbfe6ff, { y: 1.4, z: -0.6 });
      pb.add(new BoxGeometry(0.06, 1.9, 1.2), 0xbfe6ff, { x: -1.6, y: 1.4 });
      for (const x of [-1.62, 1.62]) pb.add(new BoxGeometry(0.1, 2.5, 0.1), 0x2b2f3a, { x, y: 1.25, z: -0.62 });
      pb.add(new BoxGeometry(2.2, 0.1, 0.45), 0x9b6a3c, { y: 0.5, z: -0.3 });
      pb.add(new BoxGeometry(0.08, 2.8, 0.08), 0x2b2f3a, { x: 2.1, y: 1.4, z: 0.3 });
      pb.add(new BoxGeometry(0.7, 0.7, 0.08), 0xe8323c, { x: 2.1, y: 2.7, z: 0.3 });
      break;
    case 'awning':
      // striped shop canopy on a wall at z = 0, sticking out towards +z (tinted per shop)
      // flat stripes (planes, seen from above and below) and a front valance
      for (let i = 0; i < 5; i++) {
        for (const rx of [-Math.PI / 2 + 0.38, Math.PI / 2 + 0.38]) pb.add(new PlaneGeometry(0.8, 1.6), i % 2 ? 0xffffff : 0xbcbcbc, { x: -1.6 + i * 0.8, y: 3.0, z: 0.75, rx });
      }
      for (const ry of [0, Math.PI]) pb.add(new PlaneGeometry(4, 0.35), 0xffffff, { y: 2.6, z: 1.48, ry });
      break;
    case 'flowerBed': {
      // round bed of mixed flowers
      pb.add(new CylinderGeometry(1.5, 1.6, 0.25, 8), 0x6b4a2b, { y: 0.12 });
      const cols = [0xe8323c, 0xffd23f, 0xff7ac0, 0x8a5cff, 0xffffff, 0xff8a2a, 0xe8323c, 0x4dc0ff];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, r = i % 2 ? 1.0 : 0.55;
        pb.add(new OctahedronGeometry(0.26, 0), cols[i], { x: Math.cos(a) * r, y: 0.42, z: Math.sin(a) * r });
      }
      pb.add(new IcosahedronGeometry(0.5, 0), 0x3f9e3a, { y: 0.4, sy: 0.6 });
      break;
    }
    case 'grass':
      // a tuft of tall grass
      for (const [x, z, h] of [[0, 0, 0.9], [0.25, 0.15, 0.7], [-0.2, 0.2, 0.75], [0.1, -0.25, 0.65]]) pb.add(new ConeGeometry(0.12, h, 3), 0x58b043, { x, y: h / 2, z, rz: x * 0.6, rx: z * 0.6 });
      break;
    case 'wildflowers': {
      const cols = [0xe8323c, 0xffffff, 0x8a5cff, 0xff7ac0, 0xff8a2a, 0xe8323c, 0xffffff];
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, r = 0.25 + (i % 3) * 0.35, h = 0.35 + (i % 2) * 0.2;
        pb.add(new BoxGeometry(0.05, h, 0.05), 0x4f9a35, { x: Math.cos(a) * r, y: h / 2, z: Math.sin(a) * r });
        pb.add(new OctahedronGeometry(0.14, 0), cols[i], { x: Math.cos(a) * r, y: h + 0.06, z: Math.sin(a) * r });
      }
      break;
    }
    case 'bollard':
      pb.add(new CylinderGeometry(0.22, 0.28, 0.7, 6), 0x2b2f3a, { y: 0.35 });
      pb.add(new CylinderGeometry(0.34, 0.3, 0.14, 6), 0x2b2f3a, { y: 0.74 });
      break;
    case 'barrels':
      // three oil drums (tinted per cluster), one lying down
      for (const [x, z] of [[-0.4, -0.3], [0.35, -0.35]]) {
        pb.add(new CylinderGeometry(0.35, 0.35, 1.0, 8, 1, true), 0xffffff, { x, y: 0.5, z });
        pb.add(new CylinderGeometry(0.36, 0.36, 0.06, 8), 0x9a9a9a, { x, y: 1.0, z });
      }
      pb.add(new CylinderGeometry(0.35, 0.35, 1.0, 8), 0xffffff, { x: 0.1, y: 0.35, z: 0.55, rz: Math.PI / 2 });
      break;
    case 'crates':
      // a pallet with crates on it
      pb.add(new BoxGeometry(2.0, 0.15, 1.6), 0xa8743f, { y: 0.08 });
      pb.add(new BoxGeometry(0.95, 0.9, 1.5), 0xc8964f, { x: -0.5, y: 0.6 });
      pb.add(new BoxGeometry(0.9, 0.7, 0.75), 0xb07f3f, { x: 0.5, y: 0.5, z: -0.35 });
      pb.add(new BoxGeometry(0.8, 0.6, 0.7), 0xd9a65a, { x: -0.45, y: 1.35, z: 0.2 });
      break;
    case 'forklift':
      pb.add(new BoxGeometry(1.2, 0.9, 2.0), 0xf2b31c, { y: 0.75 });
      pb.add(new BoxGeometry(1.1, 0.5, 0.6), 0x2b2f3a, { y: 1.4, z: -0.6 }); // counterweight
      for (const x of [-0.5, 0.5]) pb.add(new BoxGeometry(0.08, 1.2, 0.08), 0x2b2f3a, { x, y: 1.8, z: 0.2 }); // cage posts
      pb.add(new BoxGeometry(1.15, 0.08, 1.0), 0x2b2f3a, { y: 2.4, z: -0.1 }); // roof
      for (const x of [-0.45, 0.45]) pb.add(new BoxGeometry(0.12, 2.6, 0.12), 0x3a3f48, { x, y: 1.3, z: 1.05 }); // mast
      for (const x of [-0.35, 0.35]) pb.add(new BoxGeometry(0.15, 0.06, 1.2), 0x3a3f48, { x, y: 0.15, z: 1.65 }); // forks
      for (const [x, z] of [[-0.62, 0.6], [0.62, 0.6], [-0.62, -0.6], [0.62, -0.6]]) pb.add(new CylinderGeometry(0.32, 0.32, 0.25, 8), 0x1a1a1a, { x, y: 0.32, z, rz: Math.PI / 2 });
      break;
    case 'rollerDoor':
      // a ribbed roller shutter on a wall at z = 0, facing +z, with hazard-striped posts
      for (let i = 0; i < 6; i++) pb.add(new PlaneGeometry(3.6, 0.6), i % 2 ? 0x8d939c : 0xa9afb8, { y: 0.3 + i * 0.6, z: 0.06 });
      pb.add(new PlaneGeometry(3.9, 0.35), 0x3a3f48, { y: 3.75, z: 0.07 });
      for (const x of [-2.0, 2.0]) for (let i = 0; i < 4; i++) pb.add(new BoxGeometry(0.22, 0.95, 0.22), i % 2 ? 0x1a1a1a : 0xf2c14e, { x, y: 0.48 + i * 0.95, z: 0.12 });
      break;
    case 'pipeRun':
      // 8 m of twin pipes on brackets, along x, sticking out from a wall at z = 0
      pb.add(new CylinderGeometry(0.28, 0.28, 8, 6, 1, true), 0xb8bec7, { y: 5.0, z: 0.6, rz: Math.PI / 2 });
      pb.add(new CylinderGeometry(0.18, 0.18, 8, 6, 1, true), 0xd8442e, { y: 5.6, z: 0.5, rz: Math.PI / 2 });
      for (const x of [-3, 0, 3]) pb.add(new BoxGeometry(0.12, 1.1, 0.7), 0x3a3f48, { x, y: 5.3, z: 0.35 });
      break;
    case 'frontDoor':
      // a front door on a wall at z = 0 facing +z (door tinted per house), white frame and a step
      // (all flat planes facing the street: 8 triangles plus the step)
      pb.add(new PlaneGeometry(1.4, 2.5), 0xf4f0e6, { y: 1.32, z: 0.05 }); // white frame
      pb.add(new PlaneGeometry(1.1, 2.25), 0xffffff, { y: 1.27, z: 0.07 }); // door (tinted)
      pb.add(new PlaneGeometry(0.1, 0.1), 0xd9a520, { x: 0.38, y: 1.2, z: 0.08 }); // knob
      pb.add(new PlaneGeometry(1.5, 0.5), 0x9a958c, { y: 0.16, z: 0.3, rx: -Math.PI / 2 }); // step top
      pb.add(new PlaneGeometry(1.5, 0.15), 0x86817a, { y: 0.08, z: 0.55 }); // step front
      break;
    case 'windowBox':
      pb.add(new BoxGeometry(1.5, 0.3, 0.35), 0x7a5230, { y: 4.3, z: 0.2 });
      pb.add(new PlaneGeometry(1.3, 0.3), 0x3f9e3a, { y: 4.55, z: 0.3 });
      for (const [x, c] of [[-0.5, 0xe8323c], [-0.1, 0xff7ac0], [0.3, 0xffffff], [0.55, 0x8a5cff]]) pb.add(new PlaneGeometry(0.2, 0.2), c, { x, y: 4.72, z: 0.32 });
      break;
    case 'aerial':
      // an old TV aerial on a roof
      pb.add(new CylinderGeometry(0.03, 0.03, 2.2, 3, 1, true), 0x5a5e66, { y: 1.1 });
      for (const [y, w] of [[1.6, 1.4], [2.0, 0.8]]) pb.add(new CylinderGeometry(0.02, 0.02, w, 3, 1, true), 0x5a5e66, { y, rz: Math.PI / 2 });
      break;
    case 'washingLine': {
      for (const x of [-3, 3]) pb.add(new BoxGeometry(0.08, 2, 0.08), 0x8b8f96, { x, y: 1 });
      pb.add(new BoxGeometry(6, 0.03, 0.03), 0xe8e8e8, { y: 1.95 });
      const clothes = [[-2.1, 0xe8323c, 0.8, 0.6], [-1.0, 0xffffff, 0.6, 0.9], [0.1, 0x2f6fd0, 0.9, 0.7], [1.3, 0xffd23f, 0.7, 0.5], [2.3, 0x2f9a4a, 0.5, 0.8]];
      for (const [x, c, w, h] of clothes) for (const ry of [0, Math.PI]) pb.add(new PlaneGeometry(w, h), c, { x, y: 1.95 - h / 2, ry });
      break;
    }
    case 'entrance':
      // a tower lobby entrance on a wall at z = 0 facing +z: canopy on posts, glass doors, gold trim
      pb.add(new BoxGeometry(7.5, 0.35, 2.5), 0x2b2f3a, { y: 4.7, z: 1.25 });
      pb.add(new BoxGeometry(7.6, 0.3, 0.12), 0xd9a520, { y: 4.7, z: 2.52 });
      for (const x of [-3.2, 3.2]) pb.add(new CylinderGeometry(0.16, 0.16, 4.6, 8), 0xd9dde3, { x, y: 2.35, z: 2.2 });
      pb.add(new PlaneGeometry(5, 3.6), 0x274a6e, { y: 1.95, z: 0.06 });
      for (const x of [-1.25, 0, 1.25]) pb.add(new BoxGeometry(0.1, 3.6, 0.08), 0xd9a520, { x, y: 1.95, z: 0.1 });
      pb.add(new BoxGeometry(7, 0.1, 2.4), 0x9fa4ac, { y: 0.05, z: 1.2 }); // entrance mat
      break;
    case 'picnic':
      pb.add(new BoxGeometry(2.0, 0.1, 0.9), 0xa8743f, { y: 0.78 });
      pb.add(new BoxGeometry(2.0, 0.08, 0.3), 0xa8743f, { y: 0.45, z: 0.7 });
      pb.add(new BoxGeometry(2.0, 0.08, 0.3), 0xa8743f, { y: 0.45, z: -0.7 });
      for (const x of [-0.8, 0.8]) pb.add(new BoxGeometry(0.1, 0.8, 1.7), 0x7a5230, { x, y: 0.4 });
      pb.add(new BoxGeometry(0.9, 0.04, 0.6), 0xe8323c, { x: -0.2, y: 0.84 }); // a picnic blanket
      break;
    case 'hayBale':
      pb.add(new CylinderGeometry(0.75, 0.75, 1.3, 8), 0xe0b64a, { y: 0.75, rz: Math.PI / 2 });
      pb.add(new CylinderGeometry(0.76, 0.76, 0.12, 8), 0xc79a34, { y: 0.75, rz: Math.PI / 2 });
      break;
    case 'scarecrow':
      pb.add(new BoxGeometry(0.12, 2.4, 0.12), 0x7a5230, { y: 1.2 });
      pb.add(new BoxGeometry(1.8, 0.1, 0.1), 0x7a5230, { y: 1.8 });
      pb.add(new BoxGeometry(0.7, 0.8, 0.35), 0x3f6fd0, { y: 1.55 });
      pb.add(new BoxGeometry(1.5, 0.22, 0.3), 0xd8442e, { y: 1.85 });
      pb.add(new IcosahedronGeometry(0.28, 0), 0xe8c88a, { y: 2.3 });
      pb.add(new ConeGeometry(0.45, 0.4, 6), 0xc9a24a, { y: 2.6 });
      break;
    case 'parkLamp':
      // old-fashioned park lamp (the glass is the bulb colour, so it glows at night)
      pb.add(new CylinderGeometry(0.08, 0.14, 3.6, 6), 0x1f3a2a, { y: 1.8 });
      pb.add(new BoxGeometry(0.4, 0.5, 0.4), 0xfff1b0, { y: 3.85 });
      pb.add(new ConeGeometry(0.38, 0.35, 4, 1, false, Math.PI / 4), 0x1f3a2a, { y: 4.28 });
      break;
    default:
      pb.add(new BoxGeometry(1, 1, 1), 0xff00ff, { y: 0.5 });
  }
  const g = pb.build();
  cache.set(type, g);
  return g;
}
