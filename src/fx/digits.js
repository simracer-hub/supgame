// Chunky seven-segment style digit geometry (Curry Muncher's glowing 6s and 7s, the
// "67" pendant, score cards). Built from boxes and merged; about 1 unit wide, 2 tall.
import { BoxGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SEGS = {
  a: [0, 1, true], b: [0.5, 0.5, false], c: [0.5, -0.5, false], d: [0, -1, true],
  e: [-0.5, -0.5, false], f: [-0.5, 0.5, false], g: [0, 0, true],
};
const DIGITS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
const cache = new Map();

export function digitGeometry(n, depth = 0.3) {
  const key = n + '|' + depth;
  if (cache.has(key)) return cache.get(key);
  const parts = [];
  for (const s of DIGITS[n]) {
    const [x, y, horiz] = SEGS[s];
    const g = horiz ? new BoxGeometry(1.25, 0.3, depth) : new BoxGeometry(0.3, 1.2, depth);
    g.translate(x, y, 0);
    parts.push(g);
  }
  // a little italic slant reads as more dynamic
  const geo = mergeGeometries(parts, false);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + p.getY(i) * 0.18);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  cache.set(key, geo);
  return geo;
}
