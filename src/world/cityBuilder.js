// City builder: district generators describe the city as boxes, roads, props and
// landmark meshes; this turns them into a few merged meshes per 256 m chunk.
//
// Per chunk (typical): 1-3 facade meshes (one per building style), 1 roof/plain mesh,
// 1 baked outline mesh, 1 road mesh, a few instanced prop meshes and landmark meshes.
// Everything is built from shared materials, so a chunk costs ~6-10 draw calls.
// Collision boxes are registered with the StaticWorld as the city is described.
import {
  BufferGeometry, BufferAttribute, Mesh, Group, InstancedMesh, MeshBasicMaterial, BackSide, Color, Object3D, Vector3,
} from 'three';
import { toon, atlasToon, NIGHT } from '../renderer/materials.js';
import { roadTexture, groundDetailTexture, facadeAtlasTexture, atlasRect, ATLAS_SLOTS } from '../renderer/textures.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHUNKS, chunkIndexAt, chunkCenter } from './map.js';
import { FLAG_SOLID, FLAG_CLIMBABLE } from '../physics/staticCollide.js';
import { PROP_TYPES, buildPropGeometry, WALL_PROPS } from './props.js';

// Facade styles: metres per texture tile horizontally/vertically.
export const STYLES = {
  office: { tileW: 8, tileH: 12.8 },
  glass: { tileW: 6, tileH: 8 },
  brick: { tileW: 6, tileH: 6 },
  industrial: { tileW: 10, tileH: 8 },
  plain: { tileW: 8, tileH: 8 }, // roofs, pavements, containers' ends, plinths...
};
const STYLE_NAMES = Object.keys(STYLES);

let MATS = null;
/** Shared city materials (created once). */
export function cityMaterials() {
  if (MATS) return MATS;
  const detail = groundDetailTexture();
  MATS = {
    facade: atlasToon(facadeAtlasTexture()),
    plain: toon(0xffffff, { map: detail, vertexColors: true }),
    road: toon(0xffffff, { map: roadTexture() }),
    outline: new MeshBasicMaterial({ color: 0x111018, side: BackSide, fog: true }),
    props: nightProps(toon(0xffffff, { vertexColors: true }).clone()),
  };
  MATS.road.polygonOffset = true;
  MATS.road.polygonOffsetFactor = -1;
  MATS.road.polygonOffsetUnits = -4;
  MATS.outline.name = 'cityOutline';
  return MATS;
}

/** Street-lamp bulbs (pale yellow vertex colour) glow at night. */
function nightProps(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uNight > 0.01) {
          vec3 vc = vColor.rgb;
          float bulb = step(0.92, vc.r) * step(0.8, vc.g) * step(0.36, vc.b) * step(vc.b, 0.52); // 0xfff1b0 in linear
          totalEmissiveRadiance += vec3(1.0, 0.9, 0.55) * bulb * uNight * 1.6;
        }`);
  };
  m.customProgramCacheKey = () => 'propsNight';
  return m;
}

const OUTLINE = 0.14; // baked outline thickness (m)
const _c = new Color();
const _c2 = new Color();

class ChunkData {
  constructor(i) {
    this.index = i;
    this.boxes = {}; // style -> array of box records
    for (const s of STYLE_NAMES) this.boxes[s] = [];
    this.outlines = []; // [x0,y0,z0,x1,y1,z1]
    this.roads = []; // { x0, z0, x1, z1, y, axis }
    this.props = new Map(); // type -> array of [x, y, z, rotY, scale, colorHex]
    this.objects = []; // landmark Object3Ds
    this.detailObjects = []; // landmark Object3Ds hidden at distance (outlines)
    this.built = false;
    this.group = null;
    this.detail = null;
    this.center = chunkCenter(i, { x: 0, z: 0 });
  }
}

export class CityBuilder {
  constructor(world) {
    this.world = world;
    this.chunks = [];
    for (let i = 0; i < CHUNKS * CHUNKS; i++) this.chunks.push(new ChunkData(i));
    this.outside = new ChunkData(-1); // things beyond the chunk grid (sea, horizon)
    this.boxCount = 0;
    this.reserved = []; // [x0, z0, x1, z1] rects kept free for landmarks
    this.mapRoads = [];
    this.boxInfo = new Map(); // StaticWorld index -> { chunk, style, color, roof } (liftable buildings)
  }

  /** Keep a rectangle free of procedural buildings (landmarks go there). */
  reserve(x0, z0, x1, z1) {
    this.reserved.push(x0, z0, x1, z1);
  }

  /** Does a circle (or, with r = 0, a point) touch a reserved rectangle? */
  isReserved(x, z, r = 0) {
    const a = this.reserved;
    for (let i = 0; i < a.length; i += 4) {
      if (x + r > a[i] && x - r < a[i + 2] && z + r > a[i + 1] && z - r < a[i + 3]) return true;
    }
    return false;
  }

  /** Does a rectangle overlap any reserved rectangle? */
  rectReserved(x0, z0, x1, z1) {
    const a = this.reserved;
    for (let i = 0; i < a.length; i += 4) {
      if (x1 > a[i] && x0 < a[i + 2] && z1 > a[i + 1] && z0 < a[i + 3]) return true;
    }
    return false;
  }

  _chunkFor(x, z) {
    const i = chunkIndexAt(x, z);
    return i < 0 ? this.outside : this.chunks[i];
  }

  /**
   * Add a solid box. style: office | glass | brick | industrial | plain.
   * opts: { roof: hexColor, outline=true, collide=true, flags, bottom=false, sides=true }
   */
  box(x0, y0, z0, x1, y1, z1, style, color, opts = {}) {
    const c = this._chunkFor((x0 + x1) / 2, (z0 + z1) / 2);
    c.boxes[style].push({ x0, y0, z0, x1, y1, z1, color, roof: opts.roof, bottom: !!opts.bottom, sides: opts.sides !== false, top: opts.top !== false });
    if (opts.outline !== false) c.outlines.push(x0, y0, z0, x1, y1, z1);
    if (opts.collide !== false) {
      const wi = this.world.addBox(x0, y0, z0, x1, y1, z1, opts.flags ?? (FLAG_SOLID | FLAG_CLIMBABLE));
      if (opts.sides !== false) this.boxInfo.set(wi, { chunk: c, style, color, roof: opts.roof });
    }
    this.boxCount++;
  }

  /** Building standing on the ground (or a plinth at baseY), centred at (cx, cz). */
  building(cx, cz, w, d, h, style, color, opts = {}) {
    const y0 = opts.baseY ?? 0;
    this.box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, style, color, opts);
  }

  road(x0, z0, x1, z1, axis, y = 0.02) {
    this.mapRoads.push(x0, z0, x1, z1); // kept for the city map (chunk road lists are freed)
    this._chunkFor((x0 + x1) / 2, (z0 + z1) / 2).roads.push({ x0, z0, x1, z1, y, axis });
  }

  /** Instanced prop (tree, lamp, vent...). */
  prop(type, x, y, z, rotY = 0, scale = 1, color = 0xffffff) {
    const c = this._chunkFor(x, z);
    let list = c.props.get(type);
    if (!list) c.props.set(type, (list = []));
    list.push(x, y, z, rotY, scale, color);
    const def = PROP_TYPES[type];
    if (def && def.collide) {
      const r = def.collide.r * scale;
      this.world.addBox(x - r, y, z - r, x + r, y + def.collide.h * scale, z + r, FLAG_SOLID);
    }
  }

  /** Landmark / special mesh placed in the chunk at its position. */
  object(obj) {
    this._chunkFor(obj.position.x, obj.position.z).objects.push(obj);
  }

  /** Moving detail object (hidden at distance) updated every frame with fn(obj, time). */
  animate(obj, i, fn) {
    this.objectInChunk(obj, i, true);
    (this.animated || (this.animated = [])).push({ obj, update: fn });
  }

  /** Object for a given chunk index (-1 = outside). detail: hidden at distance. */
  objectInChunk(obj, i, detail = false) {
    const c = i < 0 ? this.outside : this.chunks[i];
    (detail ? c.detailObjects : c.objects).push(obj);
  }

  // ---------------------------------------------------------------- building
  /** Generator of build jobs, one per chunk, ordered by distance from (x, z). */
  *jobs(x, z) {
    const order = this.chunks.slice().sort((a, b) =>
      Math.hypot(a.center.x - x, a.center.z - z) - Math.hypot(b.center.x - x, b.center.z - z));
    for (const c of order) {
      if (c.built) continue;
      yield this.buildChunk(c);
    }
    if (!this.outside.built) yield this.buildChunk(this.outside);
  }

  buildChunk(c) {
    const M = cityMaterials();
    const group = new Group();
    group.name = 'chunk' + c.index;
    const detail = new Group(); // hidden at distance (LOD)
    group.add(detail);

    // All facades (every style) and roofs: one atlas-textured mesh per chunk.
    const parts = [];
    for (const s of STYLE_NAMES) {
      if (c.boxes[s].length) {
        const g = buildFacadeGeometry(c.boxes[s], STYLES[s], atlasRect(ATLAS_SLOTS[s]));
        if (g) parts.push(g);
      }
    }
    const roofG = buildRoofGeometry(c.boxes, atlasRect(ATLAS_SLOTS.plain));
    if (roofG) parts.push(roofG);
    if (parts.length) {
      const g = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
      if (parts.length > 1) for (const p of parts) p.dispose();
      g.computeBoundingSphere();
      const m = new Mesh(g, M.facade);
      m.castShadow = true;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      group.add(m);
    }
    if (c.outlines.length) {
      const m = new Mesh(buildOutlineGeometry(c.outlines), M.outline);
      m.matrixAutoUpdate = false;
      detail.add(m);
    }
    if (c.roads.length) {
      const m = new Mesh(buildRoadGeometry(c.roads), M.road);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      group.add(m);
    }
    // Props are static, so each chunk bakes them into two merged meshes (near detail
    // and always-visible), one draw call each instead of one per prop type.
    // Small details that don't need a shadow (shadow: false) go in a third mesh that
    // skips the shadow pass, so they cost their triangles once instead of twice.
    const near = [];
    const far = [];
    const flatNear = [];
    for (const [type, list] of c.props) {
      const def = PROP_TYPES[type];
      (def?.lod === false ? far : def?.shadow === false ? flatNear : near).push([type, list]);
    }
    for (const [set, parent, shadow] of [[near, detail, true], [flatNear, detail, false], [far, group, true]]) {
      const g = bakeProps(set);
      if (!g) continue;
      const m = new Mesh(g, M.props);
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      parent.add(m);
      if (g.userData.plants) (c.plantMeshes || (c.plantMeshes = [])).push(m);
    }
    for (const o of c.objects) group.add(o);
    for (const o of c.detailObjects) detail.add(o);

    // Remember shadow casters so the streamer can switch them off far from the hero.
    c.casters = [];
    group.traverse((o) => {
      if (o.castShadow) c.casters.push(o);
    });
    c.castersOn = true;
    c.group = group;
    c.detail = detail;
    c.built = true;
    // free the source data
    c.boxes = null;
    c.outlines = null;
    c.roads = null;
    c.props = null;
    return c;
  }
}

/** One building box as a stand-alone mesh geometry centred on the origin (lifted buildings). */
export function liftGeometry(w, h, d, style, color, roof) {
  const b = { x0: -w / 2, y0: -h / 2, z0: -d / 2, x1: w / 2, y1: h / 2, z1: d / 2, color, roof, bottom: true, sides: true, top: true };
  const by = {};
  for (const s of STYLE_NAMES) by[s] = s === style ? [b] : [];
  const f = buildFacadeGeometry([b], STYLES[style], atlasRect(ATLAS_SLOTS[style]));
  const r = buildRoofGeometry(by, atlasRect(ATLAS_SLOTS.plain));
  const g = mergeGeometries([f, r], false);
  f.dispose();
  r.dispose();
  g.computeBoundingSphere();
  return g;
}

// --------------------------------------------------------------------------- geometry writers

/** Facades (4 sides, optional bottom) with world-aligned UVs so windows line up across buildings. */
function buildFacadeGeometry(list, style, rect) {
  let faces = 0;
  for (const b of list) faces += (b.sides ? 4 : 0) + (b.bottom ? 1 : 0);
  if (!faces) return null;
  const pos = new Float32Array(faces * 12);
  const nor = new Float32Array(faces * 12);
  const uv = new Float32Array(faces * 8);
  const col = new Float32Array(faces * 12);
  const idx = faces * 4 > 65535 ? new Uint32Array(faces * 6) : new Uint16Array(faces * 6);
  let f = 0;
  const tw = style.tileW;
  const th = style.tileH;

  const quad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, u0, v0, u1, v1, r, g, bl) => {
    const p = f * 12;
    pos[p] = ax; pos[p + 1] = ay; pos[p + 2] = az;
    pos[p + 3] = bx; pos[p + 4] = by; pos[p + 5] = bz;
    pos[p + 6] = cx; pos[p + 7] = cy; pos[p + 8] = cz;
    pos[p + 9] = dx; pos[p + 10] = dy; pos[p + 11] = dz;
    for (let k = 0; k < 4; k++) {
      nor[p + k * 3] = nx; nor[p + k * 3 + 1] = ny; nor[p + k * 3 + 2] = nz;
      col[p + k * 3] = r; col[p + k * 3 + 1] = g; col[p + k * 3 + 2] = bl;
    }
    const q = f * 8;
    uv[q] = u0; uv[q + 1] = v0; uv[q + 2] = u1; uv[q + 3] = v0;
    uv[q + 4] = u1; uv[q + 5] = v1; uv[q + 6] = u0; uv[q + 7] = v1;
    const i = f * 6;
    const v = f * 4;
    idx[i] = v; idx[i + 1] = v + 1; idx[i + 2] = v + 2;
    idx[i + 3] = v; idx[i + 4] = v + 2; idx[i + 5] = v + 3;
    f++;
  };

  for (const b of list) {
    _c.setHex(b.color);
    const r = _c.r, g = _c.g, bl = _c.b;
    const { x0, y0, z0, x1, y1, z1 } = b;
    const v0 = y0 / th, v1 = y1 / th;
    if (b.sides) {
      // south (+z)
      quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, x0 / tw, v0, x1 / tw, v1, r, g, bl);
      // north (-z)
      quad(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, -x1 / tw, v0, -x0 / tw, v1, r * 0.92, g * 0.92, bl * 0.92);
      // east (+x)
      quad(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, -z1 / tw, v0, -z0 / tw, v1, r * 0.96, g * 0.96, bl * 0.96);
      // west (-x)
      quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, z0 / tw, v0, z1 / tw, v1, r * 0.88, g * 0.88, bl * 0.88);
    }
    if (b.bottom) quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, 0.02, 0.02, 0.02, 0.02, r * 0.6, g * 0.6, bl * 0.6);
  }
  return makeGeo(pos, nor, uv, col, idx, rect);
}

/** Top faces of all boxes, tinted from the box colour towards a roof grey. */
function buildRoofGeometry(boxesByStyle, rect) {
  let n = 0;
  for (const s of STYLE_NAMES) for (const b of boxesByStyle[s]) if (b.top) n++;
  if (!n) return null;
  const pos = new Float32Array(n * 12);
  const nor = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8);
  const col = new Float32Array(n * 12);
  const idx = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
  let f = 0;
  for (const s of STYLE_NAMES) {
    for (const b of boxesByStyle[s]) {
      if (!b.top) continue;
      if (b.roof !== undefined) _c.setHex(b.roof);
      else if (s === 'plain') _c.setHex(b.color);
      else _c.setHex(b.color).lerp(_c2.setHex(0x6a6f7a), 0.55);
      const { x0, y1, z0, x1, z1 } = b;
      const p = f * 12;
      pos.set([x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], p);
      for (let k = 0; k < 4; k++) {
        nor[p + k * 3 + 1] = 1;
        col[p + k * 3] = _c.r; col[p + k * 3 + 1] = _c.g; col[p + k * 3 + 2] = _c.b;
      }
      const q = f * 8;
      uv.set([x0 / 8, z1 / 8, x1 / 8, z1 / 8, x1 / 8, z0 / 8, x0 / 8, z0 / 8], q);
      const i = f * 6;
      const v = f * 4;
      idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i);
      f++;
    }
  }
  return makeGeo(pos, nor, uv, col, idx, rect);
}

// Box corners k = 0..7: bit 4 -> x1, bit 2 -> y1, bit 1 -> z1. Triangles wound
// counter-clockwise seen from outside (so a BackSide material draws the far faces).
const BOX_TRIS = (() => {
  const faces = [
    [0, 1, 3, 2, -1, 0, 0], [4, 6, 7, 5, 1, 0, 0], // -x, +x
    [0, 4, 5, 1, 0, -1, 0], [2, 3, 7, 6, 0, 1, 0], // -y, +y
    [0, 2, 6, 4, 0, 0, -1], [1, 5, 7, 3, 0, 0, 1], // -z, +z
  ];
  const P = (k) => [k & 4 ? 1 : 0, k & 2 ? 1 : 0, k & 1 ? 1 : 0];
  const out = [];
  for (const [a, b, c, d, nx, ny, nz] of faces) {
    const pa = P(a), pb = P(b), pc = P(c);
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const ok = n[0] * nx + n[1] * ny + n[2] * nz > 0;
    if (ok) out.push(a, b, c, a, c, d);
    else out.push(a, c, b, a, d, c);
  }
  return out;
})();

/** Baked inverted-hull outlines: each box grown by OUTLINE, drawn back-faces only in ink. */
function buildOutlineGeometry(o) {
  const n = o.length / 6;
  const pos = new Float32Array(n * 24);
  const idx = n * 8 > 65535 ? new Uint32Array(n * 36) : new Uint16Array(n * 36);
  const tris = BOX_TRIS;
  for (let b = 0; b < n; b++) {
    const s = b * 6;
    const x0 = o[s] - OUTLINE, y0 = o[s + 1] - (o[s + 1] <= 0.2 ? 0 : OUTLINE), z0 = o[s + 2] - OUTLINE;
    const x1 = o[s + 3] + OUTLINE, y1 = o[s + 4] + OUTLINE, z1 = o[s + 5] + OUTLINE;
    const p = b * 24;
    for (let k = 0; k < 8; k++) {
      pos[p + k * 3] = k & 4 ? x1 : x0;
      pos[p + k * 3 + 1] = k & 2 ? y1 : y0;
      pos[p + k * 3 + 2] = k & 1 ? z1 : z0;
    }
    for (let t = 0; t < 36; t++) idx[b * 36 + t] = b * 8 + tris[t];
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** Road quads. Along-road UV repeats every 16 m; across spans the texture once. */
function buildRoadGeometry(roads) {
  const n = roads.length;
  const pos = new Float32Array(n * 12);
  const nor = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8);
  const idx = new Uint16Array(n * 6);
  roads.forEach((r, f) => {
    const { x0, z0, x1, z1, y } = r;
    pos.set([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], f * 12);
    for (let k = 0; k < 4; k++) nor[f * 12 + k * 3 + 1] = 1;
    let u;
    if (r.axis === 'x') u = [x0 / 16, 1, x1 / 16, 1, x1 / 16, 0, x0 / 16, 0]; // U along x
    else if (r.axis === 'z') u = [z1 / 16, 0, z1 / 16, 1, z0 / 16, 1, z0 / 16, 0]; // U along z
    else u = [0.1, 0.3, 0.1, 0.3, 0.1, 0.3, 0.1, 0.3]; // plain asphalt (junctions)
    uv.set(u, f * 8);
    const v = f * 4;
    idx.set([v, v + 1, v + 2, v, v + 2, v + 3], f * 6);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** Merge [type, [x, y, z, rotY, scale, color]*] lists into one vertex-coloured geometry. */
const _o = new Object3D();
const _n = new Vector3();
function bakeProps(sets) {
  let verts = 0;
  for (const [type, list] of sets) verts += buildPropGeometry(type).attributes.position.count * (list.length / 6);
  if (!verts) return null;
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  let v = 0;
  let plants = null; // [x, z, baseY, firstVertex, vertexCount]* for trees/bushes (Owais' Mega Breath wilts them)
  let stuck = null; // doors, canopies and so on: they come off with the wall they're on (buildings.js)
  for (const [type, list] of sets) {
    const src = buildPropGeometry(type);
    const isPlant = type === 'tree' || type === 'pine' || type === 'bush';
    const sp = src.attributes.position.array;
    const sn = src.attributes.normal.array;
    const sc = src.attributes.color.array;
    const n = src.attributes.position.count;
    for (let i = 0; i < list.length; i += 6) {
      _o.position.set(list[i], list[i + 1], list[i + 2]);
      _o.rotation.set(0, list[i + 3], 0);
      _o.scale.setScalar(list[i + 4]);
      _o.updateMatrix();
      const e = _o.matrix.elements;
      const cs = Math.sin(list[i + 3]), cc = Math.cos(list[i + 3]);
      _c.setHex(list[i + 5]);
      for (let k = 0; k < n; k++) {
        const x = sp[k * 3], y = sp[k * 3 + 1], z = sp[k * 3 + 2];
        const o = (v + k) * 3;
        pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
        pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        const nx = sn[k * 3], nz = sn[k * 3 + 2];
        nor[o] = cc * nx + cs * nz;
        nor[o + 1] = sn[k * 3 + 1];
        nor[o + 2] = -cs * nx + cc * nz;
        col[o] = sc[k * 3] * _c.r;
        col[o + 1] = sc[k * 3 + 1] * _c.g;
        col[o + 2] = sc[k * 3 + 2] * _c.b;
      }
      if (WALL_PROPS[type]) (stuck || (stuck = [])).push({ size: WALL_PROPS[type], x: list[i], y: list[i + 1], z: list[i + 2], nx: cs, nz: cc, v, n });
      if (isPlant) (plants || (plants = [])).push(list[i], list[i + 2], list[i + 1], v, n);
      v += n;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeBoundingSphere();
  if (plants) g.userData.plants = plants;
  if (stuck) g.userData.stuck = stuck;
  return g;
}

function makeGeo(pos, nor, uv, col, idx, rect) {
  const g = new BufferGeometry();
  if (rect) {
    const n = pos.length / 3;
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set(rect, i * 4);
    g.setAttribute('atlas', new BufferAttribute(a, 4));
  }
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

export const _tmpV = new Vector3();
