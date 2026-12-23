// Instanced street/roof/park props. Each type is a small vertex-coloured merged model;
// chunks draw every instance of a type with one InstancedMesh.
import {
  BoxGeometry, CylinderGeometry, ConeGeometry, OctahedronGeometry, PlaneGeometry, IcosahedronGeometry, DodecahedronGeometry, SphereGeometry, TorusGeometry,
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
  bench: {},
  stall: { collide: { r: 1.6, h: 2.6 } },
  bush: { shadow: false },
  cone: { shadow: false },
  fence: { shadow: false },
  heli: { shadow: false },
  streetTree: { collide: { r: 0.6, h: 3 } },
  hydrant: { shadow: false },
  bin: { shadow: false },
  busStop: { collide: { r: 0.3, h: 2.6 } },
  awning: { shadow: false },
};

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
    case 'stall':
      pb.add(new BoxGeometry(3, 1.0, 1.8), 0x9b6a3c, { y: 0.5 });
      for (const [x, z] of [[-1.4, -0.8], [1.4, -0.8], [-1.4, 0.8], [1.4, 0.8]]) pb.add(new BoxGeometry(0.1, 2.4, 0.1), 0x6b4a2b, { x, y: 1.2, z });
      for (let i = 0; i < 5; i++) pb.add(new BoxGeometry(0.64, 0.12, 2.2), i % 2 ? 0xffffff : 0xe8323c, { x: -1.28 + i * 0.64, y: 2.45, rx: 0.12 });
      pb.add(new BoxGeometry(2.4, 0.3, 1.2), 0xffb020, { y: 1.15 }); // goods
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
    default:
      pb.add(new BoxGeometry(1, 1, 1), 0xff00ff, { y: 0.5 });
  }
  const g = pb.build();
  cache.set(type, g);
  return g;
}
