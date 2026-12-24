// Broken pieces of buildings. Every piece is a real rigid body in the physics worker: it
// falls, tumbles, knocks into the others and comes to rest in the heap. Pieces are drawn
// from one mesh per building; their positions live in a small texture the shader reads, so
// hundreds of moving pieces cost two or three draw calls. Also the dust they kick up.
import {
  Color, Mesh, InstancedMesh, DataTexture, RGBAFormat, FloatType, NearestFilter, MeshDepthMaterial, IcosahedronGeometry, InstancedBufferAttribute,
  DynamicDrawUsage, Quaternion, Vector3, Matrix4, MeshToonMaterial, MeshLambertMaterial, MeshBasicMaterial, BackSide, BufferGeometry, BufferAttribute,
} from 'three';
import { STRIDE } from '../physics/physics.js';
import { atlasToon, trackMaterial } from '../renderer/materials.js';
import { facadeAtlasTexture, toonRamp } from '../renderer/textures.js';
import { fracture, EDGE } from './fracture.js';
import { sfx } from '../audio/audio.js';

export const MAX_PIECES = 2048;
export const DEBRIS_TIERS = {
  low: { pieces: 120, bodies: 110, dust: 40, chips: 160 },
  medium: { pieces: 170, bodies: 210, dust: 75, chips: 350 },
  high: { pieces: 260, bodies: 320, dust: 110, chips: 600 },
};
const OFF = 0, FIXED = 1, FLY = 2, BODY = 3;
const DENSITY = 1;
const GRAV = 24; // same as the physics world
const DUST = 110;
const CHIPS = 600;
const LOG = 60000, LOGN = 10; // REWIND: moves remembered, numbers per move
const HEAP = 64; // most cells along a heap's height map
const HURT = { kb: 9, up: 4, pop: 'CRUNCH!', noBld: true };
const _q = new Quaternion();
const _v = new Vector3();
const _m = new Matrix4();
const _s = new Vector3();
const _c = new Color();

// ------------------------------------------------------------------ materials
let MATS = null;
let TEX = null;
const HERO = { value: new Vector3() }; // the hero's chest: slabs in front of it are cut away
const GLSL = `
attribute float piece;
uniform highp sampler2D uPieces;
vec3 pieceTurn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
const POS = (local) => `
  vec4 pcP = texelFetch(uPieces, ivec2(int(piece + 0.5), 0), 0);
  vec4 pcQ = texelFetch(uPieces, ivec2(int(piece + 0.5), 1), 0);
  vec3 transformed = pcP.xyz + pieceTurn(pcQ, ${local}) * pcP.w;`;

function patch(m, key, local = 'position', cut = true) {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    before?.call(m, sh, r);
    sh.uniforms.uPieces = { value: TEX };
    if (cut) cutaway(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pieceTurn(texelFetch(uPieces, ivec2(int(piece + 0.5), 1), 0), normal);')
      .replace('#include <begin_vertex>', POS(local));
  };
  m.customProgramCacheKey = () => key;
  return trackMaterial(m);
}

/** Never let rubble hide the hero: it dissolves in a cone from the camera to them. */
function cutaway(sh) {
  sh.uniforms.uHero = HERO;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uHero;\nvarying vec3 vSee;\nvarying vec3 vHero;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvSee = mvPosition.xyz;\nvHero = (viewMatrix * vec4(uHero, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vSee;\nvarying vec3 vHero;')
    .replace('#include <clipping_planes_fragment>', `
      float seeD = length(vSee), heroD = length(vHero);
      float inCone = smoothstep(0.8, 0.93, dot(vSee / seeD, vHero / heroD)) * smoothstep(0.2, 1.2, heroD - seeD);
      float gone = max(inCone, 1.0 - smoothstep(1.2, 2.4, seeD));
      if (gone > 0.02 && gone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
      #include <clipping_planes_fragment>`);
}

function materials() {
  if (MATS) return MATS;
  const data = new Float32Array(MAX_PIECES * 8);
  TEX = new DataTexture(data, MAX_PIECES, 2, RGBAFormat, FloatType);
  TEX.minFilter = TEX.magFilter = NearestFilter;
  TEX.generateMipmaps = false;
  TEX.needsUpdate = true;
  const src = atlasToon(facadeAtlasTexture());
  const body = new MeshToonMaterial({ color: 0xffffff, gradientMap: toonRamp(3), map: facadeAtlasTexture(), vertexColors: true });
  body.onBeforeCompile = src.onBeforeCompile;
  MATS = {
    body: patch(body, 'debris'),
    ink: patch(new MeshBasicMaterial({ color: 0x111018, side: BackSide, fog: true }), 'debrisInk', '(position + sign(position) * 0.045)'),
    depth: patch(new MeshDepthMaterial(), 'debrisDepth', 'position', false),
  };
  // Dust: soft-edged puffs, thin near the camera so they never blind you
  const dust = new MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
  dust.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float fade;\nvarying float vFade;\nvarying float vEdge;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vFade = fade * smoothstep(2.0, 11.0, -mvPosition.z);
        vEdge = abs(dot(normalize(transformedNormal), normalize(mvPosition.xyz)));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;\nvarying float vEdge;')
      .replace('#include <map_fragment>', `
        diffuseColor.a = vFade * smoothstep(0.0, 0.9, vEdge);`);
  };
  dust.customProgramCacheKey = () => 'debrisDust';
  MATS.dust = trackMaterial(dust);
  MATS.chip = new MeshToonMaterial({ color: 0xffffff, gradientMap: toonRamp(3) });
  MATS.chip.onBeforeCompile = cutaway;
  MATS.chip.customProgramCacheKey = () => 'debrisChip';
  trackMaterial(MATS.chip);
  return MATS;
}

// ------------------------------------------------------------------ the pieces
export class Debris {
  constructor({ scene, physics, fx, world, combat, shake }) {
    this.scene = scene;
    this.physics = physics;
    this.fx = fx;
    this.world = world;
    this.combat = combat;
    this.shake = shake;
    this.M = materials();
    this.data = TEX.image.data;
    this.dirty = false;
    this.tier = DEBRIS_TIERS.high;
    this.time = 0;
    this.moving = 0;
    this.onHitBuilding = null; // (box, damage, x, y, z)
    this.free = MAX_PIECES;
    this.slots = [];
    for (let i = 0; i < MAX_PIECES; i++) {
      this.slots.push({
        id: i, state: OFF, grp: null, def: null, body: -1, x: 0, y: 0, z: 0, q: new Quaternion(), vx: 0, vy: 0, vz: 0,
        wx: 0, wy: 0, wz: 0, sp: 0, hx: 1, hy: 1, hz: 1, r: 1, vol: 1, t: 0, seq: 0, box: -1, mv: false, tl: false,
      });
      this.data[i * 4 + 3] = 0;
      this.data[(MAX_PIECES + i) * 4 + 3] = 1;
    }
    this.groups = [];
    this.uid = 1;
    this.last = null; // REWIND: every piece as it was at the last snapshot
    this.log = null; // ...and a ring of where the ones that moved had been
    this.logEnd = 0;
    this.logMax = LOG;
    this.recording = false;
    this.touched = [];
    this.back = false; // rewinding now
    this.seq = 1;
    this.fxLeft = 0;
    this.hurtK = 0;
    this.shoveK = 0;
    this.onHeap = false;
    this._dust();
    this._chips();
    // a one-triangle stand-in so the shaders are compiled while the game loads
    const g = new BufferGeometry();
    for (const [n, k] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3], ['atlas', 4], ['piece', 1]]) g.setAttribute(n, new BufferAttribute(new Float32Array(3 * k), k));
    this.warmers = this._meshes(g);
    // and one practice break, so the first real one is quick
    fracture([{ x0: 0, y0: 0, z0: 0, x1: 12, y1: 12, z1: 12, style: 'brick', color: 0xffffff }], 200, 1, 0, 0, 0).build(new Array(MAX_PIECES).fill(0));
    this.warmT = 3;
  }

  _meshes(geo) {
    const body = new Mesh(geo, this.M.body);
    body.customDepthMaterial = this.M.depth;
    body.castShadow = true;
    body.receiveShadow = true;
    const ink = new Mesh(geo, this.M.ink);
    for (const m of [body, ink]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.scene.add(m);
    }
    return [body, ink];
  }

  setTier(name) {
    this.tier = DEBRIS_TIERS[name] || DEBRIS_TIERS.medium;
  }

  /** Pieces still free (a big building needs up to this.tier.pieces * 1.4). */
  room(n) { return this.free >= n; }

  /** Break a building (see fracture) into pieces, standing exactly where it stood. */
  add(parts, budget, seed, ox, oy, oz) {
    const f = fracture(parts, budget, seed, ox, oy, oz);
    if (f.pieces.length > this.free) return null;
    const grp = { uid: this.uid++, pieces: [], meshes: null, ox, oy, oz, size: f.size, fade: 0, walls: 0, lost: 0, tint: EDGE[parts[0].style] || EDGE.plain, heap: null, heapK: 0.6, stir: false };
    const ids = [];
    let k = 0;
    for (const def of f.pieces) {
      while (this.slots[k].state !== OFF) k++;
      const p = this.slots[k];
      p.state = FIXED;
      p.grp = grp;
      p.def = def;
      p.body = -1;
      p.hx = def.hx; p.hy = def.hy; p.hz = def.hz;
      p.r = Math.max(def.hx, def.hy, def.hz);
      p.vol = 8 * def.hx * def.hy * def.hz;
      p.x = ox + def.rx; p.y = oy + def.ry; p.z = oz + def.rz;
      p.vx = p.vy = p.vz = p.sp = 0;
      p.q.identity();
      p.t = 0;
      this._write(p, 1);
      grp.pieces.push(p);
      if (def.wall) grp.walls++;
      ids.push(k);
    }
    this.free -= ids.length;
    grp.meshes = this._meshes(f.build(ids));
    this.groups.push(grp);
    this.mark(grp);
    return grp;
  }

  /** Shrink a building's pieces away (it is being rebuilt), or remove them at once. */
  remove(grp, now = false) {
    this.soften(grp);
    if (!now) {
      if (!grp.fade) grp.fade = 0.7;
      this._flat(grp);
      return;
    }
    for (const p of grp.pieces) {
      this._dropBody(p);
      p.state = OFF;
      p.grp = null;
      this.data[p.id * 4 + 3] = 0;
    }
    this.dirty = true;
    this.free += grp.pieces.length;
    for (const m of grp.meshes) m.removeFromParent();
    grp.meshes[0].geometry.dispose();
    this._flat(grp);
    const k = this.groups.indexOf(grp);
    if (k >= 0) this.groups.splice(k, 1);
  }

  clear() {
    for (let k = this.groups.length - 1; k >= 0; k--) this.remove(this.groups[k], true);
    for (const d of this.dust) d.life = 0;
    for (const c of this.chips) c.life = 0;
    this.chipBusy = true;
  }

  _write(p, scale) {
    const a = this.data, o = p.id * 4, o2 = (MAX_PIECES + p.id) * 4;
    a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = scale;
    a[o2] = p.q.x; a[o2 + 1] = p.q.y; a[o2 + 2] = p.q.z; a[o2 + 3] = p.q.w;
    p.mv = true;
    this.dirty = true;
  }

  // ------------------------------------------------------------------ REWIND (see game/timeline.js)
  tlOn(on) {
    this.recording = on;
    if (!on) return;
    if (!this.log) {
      this.last = new Float32Array(MAX_PIECES * 8);
      this.log = new Float32Array(LOG * LOGN);
    }
    for (const g of this.groups) this.mark(g);
  }

  /** Remember a group as it stands now. */
  mark(grp) {
    if (this.recording) for (const p of grp.pieces) this._last(p);
  }

  _last(p) {
    const a = this.last, o = p.id * 8;
    a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z;
    a[o + 3] = p.q.x; a[o + 4] = p.q.y; a[o + 5] = p.q.z; a[o + 6] = p.q.w;
    a[o + 7] = p.state === FIXED ? 1 : 0;
    p.mv = false;
  }

  tlStart() {
    this.back = true;
    for (const c of this.chips) c.life = Math.min(c.life, 0.3);
  }

  /** Note down where everything that moved since the last snapshot used to be. */
  tlRecord() {
    if (!this.recording) return;
    const L = this.log, a = this.last;
    for (let g = 0; g < this.groups.length; g++) {
      const grp = this.groups[g], ps = grp.pieces;
      if (grp.fade > 0) continue;
      for (let k = 0; k < ps.length; k++) {
        const p = ps[k];
        if (!p.mv) continue;
        const o = (this.logEnd % LOG) * LOGN, q = p.id * 8;
        L[o] = p.id; L[o + 1] = grp.uid;
        for (let e = 0; e < 8; e++) L[o + 2 + e] = a[q + e];
        this.logEnd++;
        this._last(p);
      }
    }
  }

  /** Take the pieces the fraction k of the way back to how they were at log position `from`. */
  tlUndo(from, k, fin, inv) {
    const L = this.log;
    for (let n = this.logEnd - 1; n >= from; n--) {
      const o = (n % LOG) * LOGN, p = this.slots[L[o]];
      if (!p.grp || p.grp.uid !== L[o + 1] || p.grp.fade > 0) continue;
      if (!p.tl) {
        p.tl = true;
        this.touched.push(p);
        this._dropBody(p);
        if (p.state === BODY) p.state = FLY;
        this._flat(p.grp);
      }
      const dx = L[o + 2] - p.x, dy = L[o + 3] - p.y, dz = L[o + 4] - p.z;
      p.x += dx * k; p.y += dy * k; p.z += dz * k;
      p.vx = -dx * k * inv; p.vy = -dy * k * inv; p.vz = -dz * k * inv;
      p.q.slerp(_q.set(L[o + 5], L[o + 6], L[o + 7], L[o + 8]), k);
      if (fin && L[o + 9] && p.state !== FIXED) {
        p.state = FIXED; // back in the wall
        p.t = 0;
        p.grp.lost--;
      }
      this._write(p, 1);
    }
    if (fin) this.logEnd = from;
  }

  /** Time runs again: whatever is still in the air falls on from there. */
  tlEnd() {
    this.back = false;
    for (const p of this.touched) {
      p.tl = false;
      if (!p.grp) continue;
      this._last(p);
      if (p.state === FIXED) { p.vx = p.vy = p.vz = p.sp = 0; continue; }
      const sp = Math.hypot(p.vx, p.vy, p.vz), m = sp > 40 ? 40 / sp : 1;
      p.vx *= m; p.vy *= m; p.vz *= m;
      p.sp = sp * m;
      p.wx = p.wy = p.wz = 0;
      p.t = 0;
      p.seq = this.seq++;
      p.grp.stir = true;
      p.grp.heapK = 0.1;
      this._body(p);
    }
    this.touched.length = 0;
  }

  isFixed(p) { return p.state === FIXED; }

  /** Make every piece still in place solid by itself, so the building is hollow and its holes are real. */
  harden(grp) {
    for (const p of grp.pieces) {
      if (p.state !== FIXED || p.box >= 0) continue;
      const d = p.def, a = 1.2, t = 1.1; // the physics boxes are a little small: back to full size, so there are no gaps
      const hx = p.hx * (d.nx ? t : a), hy = p.hy * (d.ny ? t : a), hz = p.hz * (d.nz ? t : a);
      p.box = this.world.addPiece(p.x - hx, p.y - hy, p.z - hz, p.x + hx, p.y + hy, p.z + hz);
    }
  }

  soften(grp) {
    for (const p of grp.pieces) this._unbox(p);
  }

  _unbox(p) {
    if (p.box >= 0) this.world.removePiece(p.box);
    p.box = -1;
  }

  /** Move a piece that hasn't broken off yet (part of a block that is coming down). */
  pose(p, x, y, z, q) {
    p.x = x; p.y = y; p.z = z;
    p.q.copy(q);
    this._write(p, 1);
  }

  /** It breaks off: from here on the physics has it. */
  release(p, vx, vy, vz, spin = 1) {
    if (p.state !== FIXED) return;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.sp = Math.hypot(vx, vy, vz);
    const w = Math.min(4, (3 / Math.sqrt(p.r)) * spin);
    p.wx = (Math.random() - 0.5) * w; p.wy = (Math.random() - 0.5) * w; p.wz = (Math.random() - 0.5) * w;
    this._unbox(p);
    p.state = FLY;
    p.t = 0;
    p.seq = this.seq++;
    p.mv = true;
    p.grp.lost++;
    this._body(p);
  }

  _body(p) {
    const ph = this.physics;
    if (!ph.ready) return;
    let i = ph.allocDebris(ph.mode === 'main' ? 40 : this.tier.bodies);
    if (i < 0) {
      // full: the piece that has been lying still the longest stays where it is for good
      let old = null;
      for (const s of this.slots) if (s.state === BODY && s.seq < (old ? old.seq : p.seq) && ph.known(s.body) && !ph.awake(s.body)) old = s;
      if (!old) return;
      this._dropBody(old);
      old.state = FLY;
      old.vx = old.vy = old.vz = old.wx = old.wy = old.wz = 0;
      old.t = 99; // resting
      i = ph.allocDebris(this.tier.bodies);
      if (i < 0) return;
    }
    p.body = i;
    p.state = BODY;
    ph.spawn(i, {
      shape: 0, a: p.hx, b: p.hy, c: p.hz, density: DENSITY, friction: 0.85, restitution: 0.04, damp: 0.5,
      p: [p.x, p.y, p.z], q: [p.q.x, p.q.y, p.q.z, p.q.w], v: [p.vx, p.vy, p.vz], w: [p.wx, p.wy, p.wz], sleep: false, ccd: false,
    });
  }

  _dropBody(p) {
    if (p.body >= 0) this.physics.remove(p.body);
    p.body = -1;
  }

  /** A hit or blast around (x, y, z) scatters loose pieces. */
  kick(x, y, z, r, power, up, heavy = 0.25) {
    for (const g of this.groups) {
      if (!g.lost) continue;
      for (const p of g.pieces) {
        if (p.state !== BODY) continue;
        const dx = p.x - x, dy = p.y - y, dz = p.z - z, R = r + p.r;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > R * R) continue;
        const d = Math.sqrt(d2) || 1;
        // heavy slabs hardly move, small ones fly
        const dv = (power / (1 + p.vol * heavy)) * (1 - 0.5 * (d / R));
        const m = p.vol * DENSITY * dv;
        this.physics.impulse(p.body, (dx / d) * m, up * m * 0.5 + Math.max(0, dy / d) * m, (dz / d) * m, (Math.random() - 0.5) * m * p.r * 0.3, 0, (Math.random() - 0.5) * m * p.r * 0.3);
        p.t = 0;
      }
    }
  }

  // ------------------------------------------------------------------ per step
  update(dt, frozen, hero) {
    const c = hero?.ctrl.pos;
    if (c) HERO.value.set(c.x, c.y + 1.1, c.z);
    if (this.warmT > 0 && this.time > 1 && --this.warmT === 0) {
      for (const m of this.warmers) m.removeFromParent();
      this.warmers[0].geometry.dispose();
    }
    this.time += dt;
    if (this.back) { // REWIND: the dust and chips clear away
      this._stepDust(dt * 2);
      this._stepChips(dt);
    }
    if (frozen) return;
    this.fxLeft = 5; // impacts shown per step
    this.moving = 0;
    const ph = this.physics, S = ph.state;
    for (let gi = this.groups.length - 1; gi >= 0; gi--) {
      const g = this.groups[gi];
      if (g.fade > 0) {
        g.fade -= dt;
        if (g.fade <= 0) { this.remove(g, true); continue; }
        for (const p of g.pieces) this.data[p.id * 4 + 3] = Math.min(1, g.fade / 0.6);
        this.dirty = true;
        continue;
      }
      if (!g.lost) continue;
      for (let k = 0; k < g.pieces.length; k++) {
        const p = g.pieces[k];
        if (p.state === BODY && ph.known(p.body)) {
          const o = p.body * STRIDE;
          const awake = S[o + 10] === 1;
          if (!awake && p.t > 1) continue;
          p.t += dt;
          this.moving++;
          g.stir = true;
          p.x = S[o]; p.y = S[o + 1]; p.z = S[o + 2];
          p.q.set(S[o + 3], S[o + 4], S[o + 5], S[o + 6]);
          const vx = S[o + 7], vy = S[o + 8], vz = S[o + 9];
          // a sudden change of speed is a hard landing
          const jolt = Math.abs(vx - p.vx) + Math.abs(vy - p.vy) + Math.abs(vz - p.vz);
          if (jolt > 6 && p.sp > 7) this._impact(p, jolt);
          p.vx = vx; p.vy = vy; p.vz = vz;
          p.sp = Math.hypot(vx, vy, vz);
          this._write(p, 1);
        } else if (p.state === FLY || p.state === BODY) {
          if (p.t > 90) continue; // at rest without a body
          this.moving++;
          g.stir = true;
          this._fly(p, dt);
        }
      }
      g.heapK -= dt;
      if (g.stir && g.heapK <= 0 && g.lost > 8) {
        g.heapK = 0.4;
        g.stir = false;
        this._heap(g);
      }
    }
    this.hurtK -= dt;
    if (this.moving && this.hurtK <= 0) {
      this.hurtK = 0.1;
      this._hurt();
    }
    this.shoveK -= dt;
    if (c && this.shoveK <= 0) {
      // the hero shoulders aside whatever lands on them
      this.shoveK = 0.2;
      const top = this.world.heapAt(c.x, c.z);
      this.onHeap = c.y > 0.3 && Math.abs(c.y - top) < 1;
      if (!this.onHeap) this.kick(c.x, c.y + 0.6, c.z, 0.4, 5, 0.6, 0);
      if (top > c.y + 1.2) { // bursting out
        this.puff(c.x, c.y + 1.5, c.z, 0, 4, 0, 1.2, 0.8, 2.6);
        this.chip(c.x, c.y + 1.5, c.z, 5, 7, 0.14, 0xa39b8f);
      }
    }
    this._stepDust(dt);
    this._stepChips(dt);
  }

  /** No body (yet): a plain falling arc that stops on whatever is below. */
  _fly(p, dt) {
    p.t += dt;
    p.vy -= GRAV * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    _q.set(p.wx * dt * 0.5, p.wy * dt * 0.5, p.wz * dt * 0.5, 1).normalize();
    p.q.premultiply(_q).normalize();
    p.sp = Math.hypot(p.vx, p.vy, p.vz);
    if (p.state === FLY) {
      const low = Math.min(p.hx, p.hy, p.hz) + p.r * 0.25;
      const gy = this.world.groundHeight(p.x, p.z, 0.2, p.y + 1);
      if (p.y - low <= gy) {
        p.y = gy + low;
        if (p.sp > 7) this._impact(p, p.sp);
        p.t = 99;
        p.sp = 0;
      }
    }
    this._write(p, 1);
  }

  _impact(p, jolt) {
    const big = Math.min(3, p.r);
    // slabs crashing into the building next door hurt it
    if (p.sp > 12 && p.vol > 2 && this.onHitBuilding) this._neighbour(p);
    if (this.fxLeft <= 0) return;
    this.fxLeft--;
    if (Math.random() < 0.6) this.puff(p.x, Math.max(0.5, p.y - p.r * 0.4), p.z, (Math.random() - 0.5) * 5, 1 + Math.random(), (Math.random() - 0.5) * 5, 1.4 + Math.random() * 1.4, big * 0.7, big * 2.2);
    this.chip(p.x, p.y, p.z, 3, Math.min(9, 2 + jolt * 0.35), 0.1 + big * 0.05, p.def.wall ? p.grp.tint : 0xa39b8f);
    sfx('rubble', p.x, p.y, p.z, Math.min(1, 0.25 + big * 0.2 + jolt * 0.01));
    if (p.vol > 6) this.shake?.add(Math.min(0.12, 0.02 + p.vol * 0.002));
  }

  _neighbour(p) {
    const w = this.world, R = p.r + 0.6;
    const n = w.queryXZ(p.x - R, p.z - R, p.x + R, p.z + R);
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      if (!w.enabled[j] || w.maxY[j] < 3 || p.y > w.maxY[j] + R || p.y < w.minY[j]) continue;
      if (p.grp.pieces.some((q) => q.box === j)) continue; // (its own building, with a hole in it)
      this.onHitBuilding(j, Math.min(60, p.vol * 0.6 + p.sp), p.x, p.y, p.z);
      return;
    }
  }

  /**
   * Work out the surface of a heap from the slabs lying in it: the top of every slab in
   * each two-metre cell, smoothed so it can be walked on.
   */
  _heap(g) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    const ps = g.pieces;
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k];
      if (p.state < FLY || p.sp > 1.5) continue;
      if (p.x - p.r < x0) x0 = p.x - p.r;
      if (p.x + p.r > x1) x1 = p.x + p.r;
      if (p.z - p.r < z0) z0 = p.z - p.r;
      if (p.z + p.r > z1) z1 = p.z + p.r;
    }
    if (x1 < x0) return;
    const C = 2;
    let h = g.heap;
    if (!h) h = g.heap = { x0: 0, z0: 0, y0: 0, nx: 2, nz: 2, cell: C, h: new Float32Array(HEAP * HEAP), raw: new Float32Array(HEAP * HEAP) };
    h.x0 = Math.floor(x0 / C) * C - C * 2;
    h.z0 = Math.floor(z0 / C) * C - C * 2;
    h.nx = Math.min(HEAP, Math.ceil((x1 - h.x0) / C) + 3);
    h.nz = Math.min(HEAP, Math.ceil((z1 - h.z0) / C) + 3);
    h.y0 = this.world.groundY;
    const raw = h.raw, nx = h.nx, nz = h.nz;
    raw.fill(0, 0, nx * nz);
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k];
      if (p.state < FLY || p.sp > 1.5) continue;
      const i0 = Math.max(1, Math.floor((p.x - p.r - h.x0) / C)), i1 = Math.min(nx - 2, Math.ceil((p.x + p.r - h.x0) / C));
      const j0 = Math.max(1, Math.floor((p.z - p.r - h.z0) / C)), j1 = Math.min(nz - 2, Math.ceil((p.z + p.r - h.z0) / C));
      _q.copy(p.q).conjugate();
      const up = _v.set(0, 1, 0).applyQuaternion(_q), ux = up.x, uy = up.y, uz = up.z;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        // straight up through the slab at this spot: where does it come out?
        const o = _s.set(h.x0 + i * C - p.x, 0, h.z0 + j * C - p.z).applyQuaternion(_q);
        let a = -1e9, b = 1e9;
        for (let e = 0; e < 3; e++) {
          const s = e === 0 ? o.x : e === 1 ? o.y : o.z, d = e === 0 ? ux : e === 1 ? uy : uz, w = (e === 0 ? p.hx : e === 1 ? p.hy : p.hz) * 1.15;
          if (Math.abs(d) < 1e-4) { if (Math.abs(s) > w) b = -1e9; continue; }
          const t0 = (-w - s) / d, t1 = (w - s) / d;
          a = Math.max(a, Math.min(t0, t1));
          b = Math.min(b, Math.max(t0, t1));
        }
        if (b < a) continue;
        const y = p.y + b - h.y0;
        if (y > raw[j * nx + i]) raw[j * nx + i] = y;
      }
    }
    // smooth: mostly the cell itself, softened by the ones around it
    const H = h.h;
    H.fill(0, 0, nx * nz);
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      const side = raw[k - 1] + raw[k + 1] + raw[k - nx] + raw[k + nx], corner = raw[k - nx - 1] + raw[k - nx + 1] + raw[k + nx - 1] + raw[k + nx + 1];
      H[k] = raw[k] * 0.3 + side * 0.115 + corner * 0.06;
    }
    if (!this.world.heaps.includes(h)) this.world.heaps.push(h);
  }

  _flat(g) {
    const k = this.world.heaps.indexOf(g.heap);
    if (k >= 0) this.world.heaps.splice(k, 1);
  }

  /** Anyone a fast slab lands on. */
  _hurt() {
    const ts = this.combat.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive || (t._debT || 0) > this.time) continue;
      const c = t.position;
      let hit = null;
      for (let gi = 0; gi < this.groups.length && !hit; gi++) {
        const ps = this.groups[gi].pieces;
        if (!this.groups[gi].lost) continue;
        for (let k = 0; k < ps.length; k++) {
          const p = ps[k];
          if (p.sp < 7 || p.state < FLY || p.t > 90) continue;
          const R = p.r * 0.8 + t.radius + 0.3;
          const dx = p.x - c.x, dz = p.z - c.z;
          if (dx * dx + dz * dz > R * R || p.y - p.r > c.y + t.height || p.y + p.r < c.y) continue;
          hit = p;
          break;
        }
      }
      if (hit) {
        t._debT = this.time + 0.8;
        this.combat.damage(t, Math.min(70, 12 + hit.vol * 2 + hit.sp), HURT, hit.x, hit.z);
      }
    }
  }

  // ------------------------------------------------------------------ dust
  _dust() {
    this.dust = [];
    for (let i = 0; i < DUST; i++) this.dust.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1, s1: 2, a: 0, c: 1 });
    const geo = new IcosahedronGeometry(1, 2);
    this.fadeAttr = new InstancedBufferAttribute(new Float32Array(DUST), 1).setUsage(DynamicDrawUsage);
    geo.setAttribute('fade', this.fadeAttr);
    const m = (this.dustMesh = new InstancedMesh(geo, this.M.dust, DUST));
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(DUST * 3).fill(0.6), 3).setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 1;
    _m.makeScale(0, 0, 0);
    m.setMatrixAt(0, _m);
    this.scene.add(m);
    this.dustNext = 0;
  }

  /** tone: 1 pale dust, 0.35 dark smoke. */
  puff(x, y, z, vx, vy, vz, life, s0, s1, tone = 1) {
    const d = this.dust[this.dustNext];
    this.dustNext = (this.dustNext + 1) % this.tier.dust;
    d.x = x; d.y = y; d.z = z; d.vx = vx; d.vy = vy; d.vz = vz;
    d.life = d.max = life;
    d.s0 = s0; d.s1 = s1;
    d.a = Math.random() * 6;
    d.c = (0.75 + Math.random() * 0.25) * tone;
  }

  _stepDust(dt) {
    const m = this.dustMesh, F = this.fadeAttr.array, C = m.instanceColor.array;
    let n = 0;
    const drag = Math.exp(-1.3 * dt);
    for (let i = 0; i < DUST; i++) {
      const d = this.dust[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) continue;
      d.vx *= drag; d.vz *= drag;
      d.vy += (0.5 - d.vy) * (1 - drag); // slows, then drifts up
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      d.a += dt * 0.25;
      const u = 1 - d.life / d.max;
      const s = d.s0 + (d.s1 - d.s0) * (1 - (1 - u) * (1 - u));
      _q.set(0, Math.sin(d.a * 0.5), 0, Math.cos(d.a * 0.5));
      _m.compose(_v.set(d.x, Math.max(d.y, s * 0.35), d.z), _q, _s.set(s, s * 0.8, s));
      m.setMatrixAt(n, _m);
      F[n] = Math.min(1, u * 9) * (1 - u) * Math.sqrt(1 - u) * 0.72;
      C[n * 3] = 0.72 * d.c; C[n * 3 + 1] = 0.67 * d.c; C[n * 3 + 2] = 0.6 * d.c;
      n++;
    }
    if (n || m.count) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
      this.fadeAttr.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------------ chips
  // Bricks and lumps of concrete: they bounce, roll to a stop and lie about for a while.
  _chips() {
    this.chips = [];
    for (let i = 0; i < CHIPS; i++) {
      this.chips.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, a: 0, b: 0, w: 0, life: 0, rest: false, hex: 0, gy: 0, fy: 1 });
    }
    const m = (this.chipMesh = new InstancedMesh(new IcosahedronGeometry(1, 0), this.M.chip, CHIPS));
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(CHIPS * 3).fill(0.6), 3).setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 1;
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < CHIPS; i++) m.setMatrixAt(i, _m);
    this.scene.add(m);
    this.chipNext = 0;
    this.chipCheck = 0;
    this.chipBusy = true;
  }

  chip(x, y, z, n, speed, size, hex) {
    for (let k = 0; k < n; k++) {
      const i = this.chipNext, c = this.chips[i];
      this.chipNext = (this.chipNext + 1) % this.tier.chips;
      const a = Math.random() * 6.28, sp = speed * (0.3 + Math.random() * 0.9);
      c.x = x + Math.cos(a) * 0.5; c.y = Math.max(0.2, y); c.z = z + Math.sin(a) * 0.5;
      c.vx = Math.cos(a) * sp; c.vy = Math.random() * speed * 0.8; c.vz = Math.sin(a) * sp;
      c.s = size * (0.5 + Math.random());
      c.fy = 0.55 + Math.random() * 0.4;
      c.a = Math.random() * 6; c.b = Math.random() * 6; c.w = 4 + Math.random() * 10;
      c.life = 22 + Math.random() * 14;
      c.rest = false;
      c.gy = -99;
      _c.setHex(hex).multiplyScalar(0.75 + Math.random() * 0.4).toArray(this.chipMesh.instanceColor.array, i * 3);
    }
    this.chipBusy = true;
  }

  _stepChips(dt) {
    const m = this.chipMesh;
    if (!this.chipBusy && this.chipCheck-- > 0) return; // everything lies still
    const lazy = !this.chipBusy;
    this.chipCheck = 20;
    this.chipBusy = false;
    let moved = false;
    for (let i = 0; i < CHIPS; i++) {
      const c = this.chips[i];
      if (c.life === 0 && c.s === 0) continue;
      if (c.life <= 0) c.rest = true;
      if (c.rest) {
        if (!lazy) { c.life -= dt; } else c.life -= dt * 20;
        if (c.life > 0) continue;
        c.life = c.s = 0;
        _m.makeScale(0, 0, 0);
        m.setMatrixAt(i, _m);
        moved = true;
        continue;
      }
      this.chipBusy = moved = true;
      c.life -= dt;
      c.vy -= GRAV * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.a += c.w * dt; c.b += c.w * 0.7 * dt;
      if (c.gy < -50 || (i + this.chipCheck) % 4 === 0) c.gy = this.world.groundHeight(c.x, c.z, 0.05, c.y + 0.5);
      const low = c.gy + c.s * 0.45;
      if (c.y < low) {
        c.y = low;
        if (c.vy < -3) {
          c.vy *= -0.32;
          c.vx *= 0.6; c.vz *= 0.6; c.w *= 0.6;
        } else {
          c.rest = true;
        }
      }
      _q.set(Math.sin(c.a * 0.5), 0, Math.sin(c.b * 0.5) * 0.6, Math.cos(c.a * 0.5)).normalize();
      m.setMatrixAt(i, _m.compose(_v.set(c.x, c.y, c.z), _q, _s.set(c.s, c.s * c.fy, c.s * 0.8)));
    }
    if (moved) {
      m.count = CHIPS;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }

  /** Send this step's piece positions to the graphics card (once, however many moved). */
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    TEX.needsUpdate = true;
  }
}
