// Helpers for building multi-part models from primitives and merging them into a
// single vertex-coloured geometry (one draw call per material instead of one per part).
import { BufferAttribute, Matrix4, Euler, Quaternion, Vector3, Color } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();
let paletteTint = null;

/**
 * While set, every part added to any PartBuilder has its colour passed through fn
 * (alternate hero colour schemes are applied this way while a model is built).
 */
export function setPaletteTint(fn) {
  paletteTint = fn || null;
}

/**
 * Collects transformed, coloured primitive parts and merges them.
 * Usage: const pb = new PartBuilder(); pb.add(new BoxGeometry(1,1,1), 0xff0000, {x, y, z, ry, sx...}); pb.build();
 */
export class PartBuilder {
  constructor() {
    this.parts = [];
  }

  /**
   * @param {BufferGeometry} geo (consumed)
   * @param {number} color hex
   * @param {object} t { x, y, z, rx, ry, rz, sx, sy, sz, s }
   */
  add(geo, color, t = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute('uv');
    g.deleteAttribute('uv1');
    const s = t.s ?? 1;
    _p.set(t.x || 0, t.y || 0, t.z || 0);
    _q.setFromEuler(_e.set(t.rx || 0, t.ry || 0, t.rz || 0, t.order || 'XYZ'));
    _s.set(t.sx ?? s, t.sy ?? s, t.sz ?? s);
    _m.compose(_p, _q, _s);
    g.applyMatrix4(_m);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    _c.setHex(paletteTint ? paletteTint(color) : color);
    for (let i = 0; i < n; i++) {
      col[i * 3] = _c.r;
      col[i * 3 + 1] = _c.g;
      col[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    this.parts.push(g);
    return this;
  }

  get empty() {
    return this.parts.length === 0;
  }

  build() {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
