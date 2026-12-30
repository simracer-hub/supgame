// Liftable buildings (Eclipse's GRAVITY GRIP). A city building is part of its chunk's
// merged meshes, so lifting one hides its triangles in place (moved underground,
// remembered for later), switches its collision boxes off, and swaps in a stand-alone
// mesh that floats in the grip. Thrown, it flies on a simple arc until it hits the
// ground or another building, then smashes into dust and rubble. About 30 seconds
// later it rebuilds where it stood.
//
// Destructible buildings: every hero attack that lands on a building chips away at it
// (combat.area tells us where hits land). The first solid hit cracks it into pieces that
// still stand together (see fracture.js); more hits knock out the wall where they land.
// When its health runs out the weakened side gives way: what's left leans over it and
// comes down, crushed from the bottom up, each piece breaking off into the physics world
// as it reaches the ground (see debris.js). About a minute later it is rebuilt.
//
// Flying into a building fast enough goes straight through it: it turns hollow (each wall
// panel and floor is solid by itself) and the pieces along the flight path are knocked out,
// leaving a real hole that anyone can use until the building is patched up.
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, AdditiveBlending, Quaternion, Euler, Vector3, InstancedMesh, Matrix4 } from 'three';
import { liftGeometry, cityMaterials } from './cityBuilder.js';
import { toon } from '../renderer/materials.js';
import { FLAG_SOLID, FLAG_PIECE } from '../physics/staticCollide.js';
import { Debris } from './debris.js';
import { sfx } from '../audio/audio.js';
import { emit } from '../core/events.js';

const HELD = 1, FLYING = 2, DOWN = 3, FALLING = 4, RUINED = 5;
const MAX_RUINS = 6;
const RUIN_REBUILD = 60;
const MAX_CRACKED = 6; // damaged buildings standing in pieces at once (the oldest is patched up)
const WALL_LOSS = 0.34; // share of the wall that is gone by the time a building gives way
const GRAV = 24;
const HOLE_TIME = 45; // seconds a hole stays open (and never closes on you)
const BASH_SPEED = 18; // m/s straight into a wall to go through it
const RUN_BASH = 6; // the same for someone on foot (SPRINT is 10 m/s and up)...
const RUN_ANGLE = 0.55; // ...and at least this much of their speed has to be into the wall, not along it
const RUN_STEP = 1.2; // on foot: anything lower than this is stepped or climbed onto, not smashed
const BASH_HIT = { kb: 14, up: 6, pop: 'CRASH!', noBld: true };
const HEAL_AFTER = 25; // seconds without a hit before a damaged building is good as new
const COLLAPSE_HIT = { kb: 12, up: 8, pop: 'CRUSH!', noBld: true };
const TITAN_HIT = { ...COLLAPSE_HIT, netMax: 12 }; // (a titan brings down several at once)
const REMOTE_HIT = { ...COLLAPSE_HIT, netMax: 0 }; // someone else's doing: their game hurts the other players
const SINK_ROCKS = 14, SINK_LOTS = 40; // rubble left where a titan has been
const MAX_LIFTED = 3;
const REBUILD = 30;
const SMASH = { kb: 16, up: 9, pop: 'SMASH!' };
const RAM = { kb: 14, up: 6, pop: 'CRASH!' };
const RAM_AREA = { kb: 14, up: 6 };
const _e = new Euler();
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const _m = new Matrix4();
let SEQ = 1;
const hashed = (n) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };

export class Buildings {
  constructor({ builder, world, physics, scene, fx, combat, dynamics, shake }) {
    this.smashed = 0; // buildings thrown and smashed (threat level)
    this.builder = builder; // null in the test arena: nothing to lift there
    this.world = world;
    this.physics = physics;
    this.scene = scene;
    this.fx = fx;
    this.combat = combat;
    this.dynamics = dynamics;
    this.shake = shake;
    this.list = [];
    this.ruins = []; // collapsing or collapsed buildings
    this.hp = new Map(); // root box -> { hp, max, t (last hit), stage, smokeK }
    this._roots = new Map(); // any building box -> the box standing on the ground
    this._hitRoots = [];
    this._pending = []; // [box, remote]: collapses wait their turn, one starts per step (no hitch)
    this.time = 0;
    this.hero = null;
    this._tick = 0;
    this.hud = null; // set by the session: shows the building's health bar
    this.popups = combat?.popups || null;
    this.onCollapse = null; // (i, x, z) multiplayer: tell the others
    this.aura = new MeshBasicMaterial({ color: 0x8a3cff, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    this.unit = new BoxGeometry(1, 1, 1);
    this.cracked = new Map(); // root box -> { grp, saved, cx, cz, parts } standing in pieces
    this._crackQ = []; // waiting to be cracked (one per step, so a huge blast doesn't hitch)
    this._mark = new Uint8Array(512);
    this._crushQ = []; // boxes waiting to be crushed by a titan (~i: another player's); one starts every other step
    this._crushK = 0;
    this.sunk = []; // buildings that went straight down into their own dust
    this.giants = []; // where other players' titans are: nothing is rebuilt on top of them
    this._stack = [];
    this.shatters = []; // thrown buildings breaking up as they hit
    this.debris = null;
    this.raised = []; // buildings the current REWIND has put back up
    this.note = null; // (what, box, ...) while Eclipse's REWIND is recording
    if (builder) {
      this.debris = new Debris({ scene, physics, fx, world, combat, shake });
      this.debris.onHitBuilding = (j, dmg, x, y, z) => {
        // falling slabs damage the building next door, but never bring it down by themselves
        const i = this._root(j);
        if (i < 0 || !this._stands(i)) return;
        const max = this._maxHp(i), left = (this.hp.get(i)?.hp ?? max) - max * 0.55;
        if (left > 0) this._damage(i, Math.min(dmg * 0.6, left), x, y, z, true);
      };
    }
  }

  /** While the hero walks on a heap, their physics body stays clear of the slabs underfoot. */
  get lift0() {
    return this.debris?.onHeap ? 1.3 : 0;
  }

  setTier(name) {
    this.debris?.setTier(name);
  }

  /** Can box i (a StaticWorld index) be picked up? */
  canLift(i) {
    if (!this.builder || i < 0) return false;
    const info = this.builder.boxInfo.get(i);
    const w = this.world;
    if (!info || !info.chunk.built || !w.enabled[i] || !(w.flags[i] & FLAG_SOLID)) return false;
    const h = w.maxY[i] - w.minY[i];
    return h >= 3 && w.maxX[i] - w.minX[i] <= 80 && w.maxZ[i] - w.minZ[i] <= 80 && w.minY[i] < 6;
  }

  get holding() {
    for (let k = 0; k < this.list.length; k++) if (this.list[k].state === HELD) return this.list[k];
    return null;
  }

  /** Tear building i out of the city. Returns the lifted record (or null). */
  lift(i) {
    if (!this.canLift(i)) return null;
    // room for another: the oldest smashed building rebuilds early
    if (this.list.length >= MAX_LIFTED) {
      let old = null;
      for (const r of this.list) if (r.state === DOWN && (!old || r.seq < old.seq)) old = r;
      if (!old) return null;
      this._rebuild(old, true);
    }
    const w = this.world;
    const info = this.builder.boxInfo.get(i);
    const x0 = w.minX[i], y0 = w.minY[i], z0 = w.minZ[i], x1 = w.maxX[i], y1 = w.maxY[i], z1 = w.maxZ[i];
    this._heal(i);
    const { boxes, vols } = this._gather(i);
    for (const j of boxes) {
      w.setEnabled(j, false);
      this.physics.setStatic(j, false);
    }
    const saved = this._hide(info.chunk, vols, (x0 + x1) / 2, (z0 + z1) / 2);
    const W = x1 - x0, H = y1 - y0, D = z1 - z0;
    const g = new Group();
    const M = cityMaterials();
    const body = new Mesh(liftGeometry(W, H, D, info.style, info.color, info.roof), M.facade);
    body.castShadow = true;
    const ol = new Mesh(this.unit, M.outline);
    ol.scale.set(W + 0.3, H + 0.3, D + 0.3);
    const glow = new Mesh(this.unit, this.aura);
    glow.scale.set(W + 1.2, H + 1.2, D + 1.2);
    g.add(body, ol, glow);
    g.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.scene.add(g);
    const r = {
      seq: SEQ++, i, boxes, saved, chunk: info.chunk, color: info.color, style: info.style, roof: info.roof, shard: null, group: g, glow, body,
      x0, y0, z0, x1, y1, z1, w: W, h: H, d: D, R: Math.max(W, D) / 2,
      x: g.position.x, y: g.position.y, z: g.position.z, vx: 0, vy: 0, vz: 0,
      tx: g.position.x, ty: g.position.y, tz: g.position.z, q: new Quaternion(), spin: 0, wx: 0, wz: 0,
      state: HELD, t: 0, rebuildT: 0, areaK: 0, hitSeq: SEQ++,
    };
    this.list.push(r);
    this.note?.('lift', i, r);
    // dust where it tore away
    const cx = r.x, cz = r.z;
    for (let k = 0; k < 4; k++) this.fx.burst(cx + (Math.random() - 0.5) * W, y0 + 0.5, cz + (Math.random() - 0.5) * D, 10, 4, 1.4, 1.4, 0x9a948c, false, 0, 2);
    this.fx.ring(cx, y0 + 0.3, cz, r.R, r.R + 8, 0.7, 0x8a3cff, 2, 2);
    this.shake?.add(0.5);
    return r;
  }

  /**
   * Box i and everything that goes with it: whatever stands on its footprint (towers on
   * a podium, rooftop huts, tanks, signs) and anything stuck to its sides off the ground
   * (canopies, balconies, signs). vols = triangle-hiding volumes, top = highest point.
   */
  _gather(i) {
    const w = this.world;
    const x0 = w.minX[i], y0 = w.minY[i], z0 = w.minZ[i], x1 = w.maxX[i], y1 = w.maxY[i], z1 = w.maxZ[i];
    const boxes = [];
    const A = 1.6;
    const n = w.queryXZ(x0 - A, z0 - A, x1 + A, z1 + A);
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      if (!w.enabled[j] || (w.flags[j] & FLAG_PIECE)) continue;
      const onTop = w.minX[j] >= x0 - 0.1 && w.maxX[j] <= x1 + 0.1 && w.minZ[j] >= z0 - 0.1 && w.maxZ[j] <= z1 + 0.1 && w.minY[j] >= y0 - 0.1;
      const stuck = w.minY[j] > y0 + 0.8 && w.maxY[j] <= y1 + 1 && w.maxX[j] > x0 - 0.2 && w.minX[j] < x1 + 0.2 && w.maxZ[j] > z0 - 0.2 && w.minZ[j] < z1 + 0.2 &&
        w.maxX[j] - w.minX[j] <= (x1 - x0) + 2 * A && w.maxZ[j] - w.minZ[j] <= (z1 - z0) + 2 * A;
      if (onTop || stuck) boxes.push(j);
    }
    const vols = [x0, y0, z0, x1, 1e9, z1];
    let top = y1;
    for (const j of boxes) {
      if (w.minY[j] > y0 + 0.8) vols.push(w.minX[j], w.minY[j], w.minZ[j], w.maxX[j], w.maxY[j], w.maxZ[j]);
      if (w.maxY[j] > top) top = w.maxY[j];
    }
    return { boxes, vols, top };
  }

  // ------------------------------------------------------------------ destruction
  /** The building (box standing on the ground) that box j belongs to, or -1. */
  _root(j) {
    const c = this._roots.get(j);
    if (c !== undefined) return c;
    const w = this.world;
    let r = -1;
    if (this.builder.boxInfo.has(j)) {
      if (w.minY[j] < 6) r = j;
      else {
        // a tower or setback on a podium: find what it stands on
        const cx = (w.minX[j] + w.maxX[j]) / 2, cz = (w.minZ[j] + w.maxZ[j]) / 2;
        const outer = w.results.slice(0, w.resultCount); // the caller is still going through these
        const n = w.queryXZ(cx - 0.1, cz - 0.1, cx + 0.1, cz + 0.1);
        const mine = w.results.slice(0, n);
        w.results.set(outer);
        for (let k = 0; k < n; k++) {
          const q = mine[k];
          if (q === j || !this.builder.boxInfo.has(q) || w.minY[q] >= 6 || w.maxY[q] > w.minY[j] + 0.5) continue;
          if (cx < w.minX[q] || cx > w.maxX[q] || cz < w.minZ[q] || cz > w.maxZ[q]) continue;
          r = q;
          break;
        }
      }
    }
    if (r >= 0 && !this._destructible(r)) r = -1;
    this._roots.set(j, r);
    return r;
  }

  /** Is building i there (whole, or with a hole in it)? */
  _stands(i) {
    return !!this.world.enabled[i] || !!this.cracked.get(i)?.open;
  }

  _destructible(i) {
    const w = this.world;
    return w.maxY[i] - w.minY[i] >= 3 && w.maxX[i] - w.minX[i] <= 80 && w.maxZ[i] - w.minZ[i] <= 80 && !!this.builder.boxInfo.get(i)?.chunk.built;
  }

  /** How tough building i is: small houses fall in a dozen or so punches, big blocks take a real fight. */
  _maxHp(i) {
    const w = this.world;
    const vol = (w.maxX[i] - w.minX[i]) * (w.maxZ[i] - w.minZ[i]) * (w.maxY[i] - w.minY[i]);
    return Math.min(1200, 100 + Math.sqrt(vol) * 3);
  }

  /** combat.area hook: a hero attack landed around (x, y, z). */
  area(x, y, z, r, dmg, o) {
    if (!this.builder || dmg <= 0 || o?.noBld) return;
    const power = Math.min(26, 5 + dmg * 0.15 + (o?.kb || 0));
    this.debris.kick(x, y, z, r, o?.tick ? power * 0.2 : power, Math.min(1.5, (o?.up || 1) * 0.25));
    const w = this.world;
    const pad = 0.6;
    const n = w.queryXZ(x - r - pad, z - r - pad, x + r + pad, z + r + pad);
    const hit = this._hitRoots;
    hit.length = 0;
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      if (!w.enabled[j] || !(w.flags[j] & FLAG_SOLID)) continue;
      // closest point of the box to the hit
      const qx = Math.max(w.minX[j], Math.min(x, w.maxX[j]));
      const qy = Math.max(w.minY[j], Math.min(y, w.maxY[j]));
      const qz = Math.max(w.minZ[j], Math.min(z, w.maxZ[j]));
      const dx = qx - x, dy = qy - y, dz = qz - z;
      const R = r + pad;
      if (dx * dx + dy * dy + dz * dz > R * R) continue;
      const root = this._root(j);
      if (root < 0 || hit.includes(root) || !this._stands(root)) continue;
      hit.push(root);
      // big hits count for more; huge blasts (ultimates) are spread thinner so one
      // doesn't flatten a whole block at once
      const mul = (o?.kb > 10 ? 1.5 : 1) * (r > 10 ? 0.5 : 1);
      this._damage(root, dmg * mul, qx, qy, qz);
    }
  }

  _damage(i, dmg, hx, hy, hz, quiet = false) {
    let h = this.hp.get(i);
    if (!h) {
      const max = this._maxHp(i);
      h = { hp: max, max, t: 0, stage: 0, smokeK: 0, x: hx, y: hy, z: hz, dmg: 0, wx: 0, wz: 0 };
      this.hp.set(i, h);
    }
    this.note?.('hp', i, h.hp, h.stage);
    h.hp -= dmg;
    h.t = this.time;
    h.x = hx; h.y = hy; h.z = hz; h.dmg = dmg;
    // remember which side is taking the beating: that's the way it will fall
    const w = this.world;
    h.wx += (hx - (w.minX[i] + w.maxX[i]) / 2) * dmg;
    h.wz += (hz - (w.minZ[i] + w.maxZ[i]) / 2) * dmg;
    // chips of wall and a puff of dust where it was hit
    if (Math.random() < 0.6) this.fx.burst(hx, hy, hz, 5, 5, 0.6, 0.25, this.builder.boxInfo.get(i).color, false, 12, 2);
    if (Math.random() < 0.3) this.debris.puff(hx, hy, hz, (Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2, 1.3, 0.4, 1.8);
    const f = Math.max(0, h.hp / h.max);
    if (!quiet) this.hud?.structure(f);
    if (this.cracked.has(i)) this._shed(i, h);
    else if (f < 0.94 && h.hp > 0 && !this._crackQ.includes(i)) this._crackQ.push(i);
    const stage = f < 0.34 ? 2 : f < 0.67 ? 1 : 0;
    if (stage > h.stage) {
      h.stage = stage;
      this.popups?.word(hx, hy + 1.5, hz, stage === 1 ? 'CRACK!' : 'CRUMBLING!', '#ffd23f');
      this.shake?.add(0.15);
    }
    if (h.hp <= 0 && !this._pending.includes(i)) this._pending.push(i, 0);
  }

  /** Room for n more pieces: the oldest ruin or damaged building is put back early. */
  _makeRoom(n, keep) {
    while (!this.debris.room(n)) {
      let old = null;
      for (const r of this.ruins) if (r.state === RUINED && (!old || r.seq < old.seq)) old = r;
      if (old) { this._unruin(old, false, true); continue; }
      let ci = -1;
      for (const [i, c] of this.cracked) if (i !== keep && !this._occupied(c, this.hero)) { ci = i; break; }
      if (ci < 0) return false;
      this._heal(ci);
    }
    return true;
  }

  /** Swap building i for the same building in pieces, still standing. */
  _crack(i) {
    const had = this.cracked.get(i);
    if (had) return had;
    const w = this.world;
    const { boxes, vols, top } = this._gather(i);
    const parts = [];
    for (const j of boxes) {
      const info = this.builder.boxInfo.get(j);
      if (!info || w.maxY[j] - w.minY[j] < 0.8 || parts.length >= 8) continue;
      parts.push({ x0: w.minX[j], y0: w.minY[j], z0: w.minZ[j], x1: w.maxX[j], y1: w.maxY[j], z1: w.maxZ[j], style: info.style, color: info.color, roof: info.roof });
    }
    const y0 = w.minY[i], tall = top - y0;
    const budget = Math.round(this.debris.tier.pieces * (tall > 30 ? 1.4 : 1));
    if (this.cracked.size >= MAX_CRACKED) for (const [k, o] of this.cracked) if (!this._occupied(o, this.hero)) { this._heal(k); break; }
    if (!this._makeRoom(budget + 40, i)) return null;
    const cx = (w.minX[i] + w.maxX[i]) / 2, cz = (w.minZ[i] + w.maxZ[i]) / 2;
    const grp = this.debris.add(parts, budget, i % 997, cx, y0, cz);
    if (!grp) return null;
    const saved = this._collect(this.builder.boxInfo.get(i).chunk, vols);
    this._tuck(saved, cx, cz, false); // walls and roofs; lamps, doors and tanks stay until it falls
    const c = { grp, saved, boxes, top, cx, cz, open: false, x0: w.minX[i], y0, z0: w.minZ[i], x1: w.maxX[i], y1: top, z1: w.maxZ[i] };
    this._stuckOn(i, c);
    this.cracked.set(i, c);
    this.note?.('crack', i);
    return c;
  }

  /** Good as new: put the real building back. */
  _heal(i, now = true) {
    this.hp.delete(i);
    const c = this.cracked.get(i);
    if (!c) return;
    this.cracked.delete(i);
    this._restore(c.saved);
    this.debris.remove(c.grp, now);
    if (c.open) {
      c.open = false;
      this._solid(c, true);
      this._lift(c);
    }
  }

  /** Building c's own collision boxes on or off (lamps, tanks and doors on it stay as they are). */
  _solid(c, on) {
    for (const j of c.boxes) {
      if (!this.builder.boxInfo.has(j)) continue;
      this.world.setEnabled(j, on);
      this.physics.setStatic(j, on);
    }
  }

  /** It is solid again: anyone caught inside ends up on the roof. */
  _lift(r) {
    const ts = this.combat.targets;
    for (let k = 0; k < ts.length; k++) {
      const p = ts[k].position;
      if (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && p.y < r.y1 && p.y > r.y0 - 1) p.y = r.y1;
    }
  }

  /**
   * Someone at p (feet) is flying (or run: running) at velocity v. Whatever they are about to hit gets a hole
   * in it, before they reach it, so they don't slow down. mine = this player (it wears the
   * building down too); other players' holes are made here from watching them move.
   */
  flyThrough(p, v, dt, mine, run = false) {
    if (!this.builder) return;
    const sp = Math.hypot(v.x, v.y, v.z);
    if (sp < (run ? RUN_BASH : BASH_SPEED)) return;
    const w = this.world;
    const ox = p.x, oy = p.y + 1, oz = p.z;
    const L = sp * dt * 2 + 0.8, dx = (v.x / sp) * L, dy = (v.y / sp) * L, dz = (v.z / sp) * L;
    const pad = run ? 0.25 : 0.7; // (runners brush past corners)
    const n = w.queryXZ(Math.min(ox, ox + dx) - pad, Math.min(oz, oz + dz) - pad, Math.max(ox, ox + dx) + pad, Math.max(oz, oz + dz) + pad);
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      if (!this.builder.boxInfo.has(j) || (run && w.maxY[j] < p.y + RUN_STEP) || !this._rams(j, ox, oy, oz, dx, dy, dz, v, pad, run)) continue;
      const i = this._root(j);
      if (i < 0 || !w.enabled[i]) continue;
      this._open(i, ox, oy, oz, v, sp, mine);
      break; // one a step (the query's results are gone now)
    }
    // knock out what's in the way
    const R = 1.5 + Math.min(1, sp * 0.008);
    for (const [i, c] of this.cracked) {
      if (!c.open || Math.max(ox, ox + dx) < c.x0 - 2 || Math.min(ox, ox + dx) > c.x1 + 2 || Math.max(oz, oz + dz) < c.z0 - 2 || Math.min(oz, oz + dz) > c.z1 + 2 || Math.min(oy, oy + dy) > c.y1 + 2) continue;
      this._bore(i, c, ox, oy, oz, dx, dy, dz, L, R, v, sp, run ? p.y + 0.4 : -1e9);
    }
  }

  /** Does the path (o, d) run into box j hard enough, on the side it meets first? */
  _rams(j, ox, oy, oz, dx, dy, dz, v, pad, run) {
    const w = this.world;
    let t0 = -1e9, t1 = 1e9, axis = 0;
    for (let a = 0; a < 3; a++) {
      const o = a === 0 ? ox : a === 1 ? oy : oz, d = a === 0 ? dx : a === 1 ? dy : dz;
      const e = a === 1 ? 0.9 : pad;
      const lo = (a === 0 ? w.minX[j] : a === 1 ? w.minY[j] : w.minZ[j]) - e, hi = (a === 0 ? w.maxX[j] : a === 1 ? w.maxY[j] : w.maxZ[j]) + e;
      if (Math.abs(d) < 1e-6) {
        if (o < lo || o > hi) return false;
        continue;
      }
      const u = ((d > 0 ? lo : hi) - o) / d, f = ((d > 0 ? hi : lo) - o) / d;
      if (u > t0) { t0 = u; axis = a; }
      if (f < t1) t1 = f;
    }
    if (t0 > 1 || t1 < 0 || t0 > t1) return false;
    if (axis === 1) return !run && (v.y > BASH_SPEED || (v.y < -22 && Math.hypot(v.x, v.z) > 10)); // (coming down to land on a roof is not a dive)
    return Math.abs(axis === 0 ? v.x : v.z) >= (run ? Math.max(RUN_BASH, Math.hypot(v.x, v.z) * RUN_ANGLE) : BASH_SPEED);
  }

  /** First hole in building i: from now on it is hollow. */
  _open(i, x, y, z, v, sp, mine) {
    const c = this._crack(i);
    if (!c) return false;
    c.open = true;
    if (mine) emit('void', 'smashThrough');
    this.note?.('open', i);
    this._solid(c, false);
    this._harden(i, c);
    return this._bang(i, x, y, z, v, sp, mine);
  }

  _harden(i, c) {
    this.debris.harden(c.grp);
    for (const p of c.grp.pieces) if (p.box >= 0) this._roots.set(p.box, i); // hits on a piece count for the building
  }

  _bang(i, x, y, z, v, sp, mine) {
    const k = 1.2 / sp;
    x += v.x * k; y += v.y * k; z += v.z * k;
    this.fx.ring(x, y, z, 0.6, 5.5, 0.4, 0xe8dfcf, 1.6, 2, true, Math.atan2(v.x, -v.z));
    for (let e = 0; e < 5; e++) this.debris.puff(x + (Math.random() - 0.5) * 3, y + (Math.random() - 0.5) * 2, z + (Math.random() - 0.5) * 3, -v.x * 0.12, 1, -v.z * 0.12, 1.6 + Math.random(), 0.8, 3.4);
    sfx('boom', x, y, z, 0.7);
    let h = this.hp.get(i);
    if (!h) {
      const max = this._maxHp(i);
      h = { hp: max, max, t: 0, stage: 0, smokeK: 0, x, y, z, dmg: 0, wx: 0, wz: 0 };
      this.hp.set(i, h);
    }
    h.t = this.time;
    if (!mine) return true;
    this.popups?.word(x, y + 1.5, z, 'CRASH!', '#ffd23f');
    this.shake?.add(0.35);
    this.combat.hitSphere(x, y, z, 3, 30, BASH_HIT);
    this._damage(i, h.max * 0.12, x, y, z);
    return true;
  }

  /** Break off every piece of building c within R of the path (not the floor: nothing with its top below `floor`). */
  _bore(i, c, ox, oy, oz, dx, dy, dz, L, R, v, sp, floor) {
    const ps = c.grp.pieces, steps = Math.ceil(L);
    const push = Math.min(26, sp * 0.45) / sp;
    let out = 0;
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k];
      if (p.y + p.hy < floor || !this.debris.isFixed(p)) continue;
      let near = false;
      for (let s = 0; s <= steps && !near; s++) {
        const u = s / steps;
        const ex = Math.max(0, Math.abs(ox + dx * u - p.x) - p.hx), ey = Math.max(0, Math.abs(oy + dy * u - p.y) - p.hy), ez = Math.max(0, Math.abs(oz + dz * u - p.z) - p.hz);
        near = ex * ex + ey * ey + ez * ez < R * R;
      }
      if (!near) continue;
      const m = push * (0.6 + Math.random() * 0.6);
      this.debris.release(p, v.x * m + (Math.random() - 0.5) * 6, v.y * m + Math.random() * 4, v.z * m + (Math.random() - 0.5) * 6, 1.6);
      if (++out <= 3) {
        this._shards(p, this.builder.boxInfo.get(i).style);
        this.debris.puff(p.x, p.y, p.z, v.x * 0.08, 0.6, v.z * 0.08, 1.4 + Math.random(), 0.8, Math.min(5, 1.5 + p.r));
      }
    }
    if (!out) return;
    sfx('rubble', ox, oy, oz, 0.8);
    this.shake?.add(0.06);
    const h = this.hp.get(i);
    if (h) h.t = this.time;
    this._unsupported(c.grp);
    this._unstick(i, c, ox, oy, oz, dx, dy, dz, R);
  }

  /** Knock out wall around the last hit, as much as the damage so far has earned. */
  _shed(i, h) {
    const c = this.cracked.get(i);
    const g = c.grp;
    let n = Math.min(6, Math.floor((1 - Math.max(0, h.hp / h.max)) * WALL_LOSS * g.walls) - g.lost);
    if (n <= 0) return;
    const glass = this.builder.boxInfo.get(i).style;
    for (; n > 0; n--) {
      let best = null, bd = 1e9;
      for (const p of g.pieces) {
        if (!p.def.wall || !this.debris.isFixed(p)) continue;
        const dx = p.x - h.x, dy = p.y - h.y, dz = p.z - h.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = p; }
      }
      if (!best) break;
      this._popOut(best, 2 + Math.random() * 3 + Math.min(7, h.dmg * 0.05));
      this._shards(best, glass);
    }
    this._unsupported(g);
    this._unstick(i, c);
  }

  /**
   * Doors, canopies, pipes: they break off when the wall behind them has gone, or (with a path
   * and how wide it is) when someone goes through them. R -1: it's falling, and whatever sticks
   * out comes off. They're back when the building is.
   */
  _unstick(i, c, ox, oy, oz, dx, dy, dz, R = 0) {
    for (let k = c.stuck.length - 1; k >= 0; k--) {
      const q = c.stuck[k], [hw, lo, hi, out] = q.size;
      let off = false;
      if (R > 0) {
        // the path in the door's own directions: along the wall, up, out of it
        const ax = ox - q.x, az = oz - q.z, r = R * 0.7;
        const l0 = ax * q.nz - az * q.nx, l1 = l0 + dx * q.nz - dz * q.nx;
        const n0 = ax * q.nx + az * q.nz, n1 = n0 + dx * q.nx + dz * q.nz;
        off = Math.max(l0, l1) > -hw - r && Math.min(l0, l1) < hw + r && Math.max(n0, n1) > -r && Math.min(n0, n1) < out + r &&
          Math.max(oy, oy + dy) - q.y > lo - r && Math.min(oy, oy + dy) - q.y < hi + r;
      }
      if (!off && (R < 0 ? out < 0.7 : q.free || this._backed(c, q))) continue;
      c.stuck.splice(k, 1);
      const a = q.pos.array, ids = new Uint32Array(q.n), vals = a.slice(q.v * 3, (q.v + q.n) * 3);
      for (let e = 0; e < q.n; e++) ids[e] = q.v + e;
      const sv = { pos: q.pos, ids, vals, lo: q.v, hi: q.v + q.n - 1, prop: true, off: true };
      c.saved.push(sv);
      this._drop(sv, c.cx, c.cz);
      const x = q.x + q.nx * out * 0.6, y = q.y + (lo + hi) / 2, z = q.z + q.nz * out * 0.6;
      this.debris.chip(x, y, z, 4 + Math.round(hw * 1.5), 6, 0.16 + hw * 0.04, c.grp.tint);
      this.debris.puff(x, y, z, q.nx * 2, 0.6, q.nz * 2, 1.4, 0.8, 2 + hw * 0.5);
    }
  }

  /** (REWIND) Everything that had broken off is back on the wall. */
  _restick(c) {
    this._restore(c.saved.filter((sv) => sv.off));
    c.saved = c.saved.filter((sv) => !sv.off);
    c.stuck = c.fixed.slice();
  }

  /** What is fixed to the outside of building i (free: not in front of one of its own walls). */
  _stuckOn(i, c) {
    const list = c.fixed = [];
    this.builder.boxInfo.get(i).chunk.group?.traverse((o) => {
      for (const q of o.geometry?.userData.stuck || []) {
        if (q.x < c.x0 - 0.4 || q.x > c.x1 + 0.4 || q.z < c.z0 - 0.4 || q.z > c.z1 + 0.4) continue;
        list.push({ ...q, pos: o.geometry.attributes.position, free: !this._backed(c, q) });
      }
    });
    c.stuck = list.slice();
  }

  /** Is there still wall behind it? */
  _backed(c, q) {
    const x = q.x - q.nx * 0.15, y = q.y + (q.size[1] + q.size[2]) / 2, z = q.z - q.nz * 0.15;
    for (const p of c.grp.pieces) {
      if (this.debris.isFixed(p) && Math.abs(x - p.x) < p.hx + 0.2 && Math.abs(y - p.y) < p.hy + 0.2 && Math.abs(z - p.z) < p.hz + 0.2) return true;
    }
    return false;
  }

  /** A wall piece bursts outwards (it starts clear of the building, which is still solid). */
  _popOut(p, speed) {
    const d = p.def, out = Math.min(d.nx ? p.hx : p.hz, 1) * 2.4 + 0.1;
    p.x += d.nx * out;
    p.z += d.nz * out;
    this.debris.release(p, d.nx * speed + (Math.random() - 0.5) * 2, Math.random() * 2.5, d.nz * speed + (Math.random() - 0.5) * 2);
    this.debris.puff(p.x, p.y, p.z, d.nx * 3, 0.5, d.nz * 3, 1.2 + Math.random(), Math.min(2, p.r * 0.5), Math.min(5, p.r * 1.5));
    sfx('rubble', p.x, p.y, p.z, 0.6);
  }

  /** Broken windows and chips of wall. */
  _shards(p, style) {
    if (style === 'glass' || style === 'office') {
      sfx('glass', p.x, p.y, p.z, 0.7);
      this.fx.burst(p.x, p.y, p.z, 7, 6, 1.1, 0.13, 0xd6f3ff, false, 20, 2);
    }
    this.debris.chip(p.x, p.y, p.z, 4, 6, 0.1 + Math.min(0.2, p.r * 0.06), p.grp.tint);
  }

  /** Wall left hanging in mid-air with nothing holding it falls too. */
  _unsupported(g) {
    const ps = g.pieces, mark = this._mark, st = this._stack;
    mark.fill(0);
    st.length = 0;
    for (let k = 0; k < ps.length; k++) if (ps[k].def.hold && this.debris.isFixed(ps[k])) { mark[k] = 1; st.push(k); }
    while (st.length) {
      const nb = ps[st.pop()].def.nb;
      for (let e = 0; e < nb.length; e++) {
        const k = nb[e];
        if (mark[k] || !this.debris.isFixed(ps[k])) continue;
        mark[k] = 1;
        st.push(k);
      }
    }
    for (let k = 0; k < ps.length; k++) if (!mark[k] && ps[k].def.wall && this.debris.isFixed(ps[k])) this._popOut(ps[k], 0.8);
  }

  /** Bring building i down. remote = a collapse another player caused (multiplayer). */
  collapse(i, remote = false) {
    const w = this.world;
    if (!this.builder || !this._stands(i) || !this._destructible(i)) return false;
    if (this.ruins.length >= MAX_RUINS) {
      // the oldest ruin is rebuilt early to make room
      let old = null;
      for (const r of this.ruins) if (r.state === RUINED && (!old || r.seq < old.seq)) old = r;
      if (old) this._unruin(old, true);
    }
    const c = this.ruins.length < MAX_RUINS ? this._crack(i) : null;
    if (!c) { // everything is busy falling down: try again in a moment
      this._pending.push(i, remote ? 1 : 0);
      return false;
    }
    const h = this.hp.get(i);
    this.hp.delete(i);
    this.cracked.delete(i);
    const x0 = w.minX[i], y0 = w.minY[i], z0 = w.minZ[i], x1 = w.maxX[i], z1 = w.maxZ[i];
    const { boxes, top, cx, cz } = c;
    this.debris.soften(c.grp);
    this._unstick(i, c, 0, 0, 0, 0, 0, 0, -1);
    for (const j of boxes) {
      w.setEnabled(j, false);
      this.physics.setStatic(j, false);
    }
    // it falls towards the side that was hit most
    let dx = h && !remote ? h.wx : hashed(i) - 0.5, dz = h && !remote ? h.wz : hashed(i + 7) - 0.5;
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const H = top - y0;
    const r = {
      seq: SEQ++, i, remote, boxes, saved: c.saved, color: this.builder.boxInfo.get(i).color, style: this.builder.boxInfo.get(i).style,
      state: FALLING, t: 0, rebuildT: RUIN_REBUILD, grp: c.grp,
      x0, y0, z0, x1, y1: top, z1, cx, cz, w: x1 - x0, d: z1 - z0, h: H, R: Math.max(x1 - x0, z1 - z0) / 2,
      dx, dz, // which way it leans
      groan: Math.min(1.1, 0.3 + H / 130), // how long it holds on, creaking
      s: 0, vs: 0, th: 0.015, om: 0, // how far it has sunk, how far it has tipped
      tip: 0.16 + 0.12 * hashed(i + 3),
      left: c.grp.pieces.filter((p) => this.debris.isFixed(p)), dustK: 0, blowK: 0,
    };
    this.ruins.push(r);
    this.note?.('fall', i, r, c, h);
    this.smashed++; // chaos (threat level)
    this.popups?.word(cx, Math.min(top, y0 + 20), cz, 'COLLAPSE!', '#ff5a3c');
    this.shake?.add(Math.min(0.7, 0.3 + r.R * 0.015));
    sfx('collapse', cx, Math.min(top, y0 + 8), cz, 1);
    this.hud?.structure(0);
    if (!remote) this.onCollapse?.(i, cx, cz);
    return true;
  }

  // ------------------------------------------------------------------ TITAN (game/titan.js)
  /** Buildings with any of their footprint within r of (x, z), and taller than y. Returns how many (in out). */
  near(x, y, z, r, out) {
    out.length = 0;
    if (!this.builder) return 0;
    const w = this.world, n = w.queryXZ(x - r, z - r, x + r, z + r);
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      if (!w.enabled[j] || !(w.flags[j] & FLAG_SOLID) || w.maxY[j] < y + 2) continue;
      const dx = Math.max(w.minX[j] - x, 0, x - w.maxX[j]), dz = Math.max(w.minZ[j] - z, 0, z - w.maxZ[j]);
      if (dx * dx + dz * dz > r * r) continue;
      const i = this._root(j);
      if (i >= 0 && !out.includes(i) && this._stands(i)) out.push(i);
    }
    return out.length;
  }

  /** Bring building i down at once: in pieces while there is room for that, or straight into its own dust. */
  crush(i, remote = false) {
    if (!this.builder || !this._stands(i) || this._crushQ.includes(i) || this._crushQ.includes(~i)) return;
    this._crushQ.push(remote ? ~i : i);
  }

  _crush(i, remote) {
    if (!this._stands(i) || !this._destructible(i)) return;
    let falling = 0;
    for (const r of this.ruins) if (r.state === FALLING) falling++;
    if (falling < 2 && this.ruins.length < MAX_RUINS && (this.cracked.has(i) || this.debris.room(Math.round(this.debris.tier.pieces * 1.4) + 40)) && this._crack(i)) {
      if (this.collapse(i, remote)) {
        const r = this.ruins[this.ruins.length - 1];
        r.groan *= 0.3;
        r.crushed = true;
      }
      return;
    }
    this._sink(i, remote);
  }

  _sink(i, remote) {
    this._heal(i);
    const w = this.world, chunk = this.builder.boxInfo.get(i).chunk;
    const { boxes, vols, top } = this._gather(i);
    const x0 = w.minX[i], y0 = w.minY[i], z0 = w.minZ[i], x1 = w.maxX[i], z1 = w.maxZ[i];
    for (const j of boxes) {
      w.setEnabled(j, false);
      this.physics.setStatic(j, false);
    }
    let busy = 0;
    for (const q of this.sunk) if (q.state === FALLING) busy++;
    const r = {
      i, remote, crushed: true, boxes, saved: this._collect(chunk, vols), state: FALLING, t: 0, rebuildT: RUIN_REBUILD, s: busy > 3 ? 1e3 : 0, vs: 4, lot: -1, dustK: 0,
      x0, y0, z0, x1, y1: top, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: top - y0, R: Math.max(x1 - x0, z1 - z0) / 2,
    };
    this.sunk.push(r);
    this.note?.('sink', i, r);
    this.smashed++;
    this.shake?.add(0.25);
    sfx('collapse', r.cx, Math.min(top, y0 + 8), r.cz, 1);
    if (!remote) this.onCollapse?.(i, r.cx, r.cz);
  }

  _updateSunk(dt, hero) {
    const deb = this.debris;
    for (let k = this.sunk.length - 1; k >= 0; k--) {
      const r = this.sunk[k];
      if (r.state === RUINED) {
        r.rebuildT -= dt;
        if (r.rebuildT <= 0 && !this._occupied(r, hero)) this._unsink(r, true);
        continue;
      }
      r.t += dt;
      r.vs = Math.min(55, r.vs + 30 * dt);
      r.s += r.vs * dt;
      const big = Math.min(3, 1.2 + r.R / 11);
      if (r.s > r.h + 1) {
        for (const sv of r.saved) this._drop(sv, r.cx, r.cz);
        r.state = RUINED;
        this._rubble(r);
        for (let e = 0; e < 9; e++) {
          const a = (e / 9) * 6.28 + Math.random() * 0.4, sp = 8 + Math.random() * 8;
          deb.puff(r.cx + Math.cos(a) * r.w * 0.45, r.y0 + 1 + Math.random() * 3, r.cz + Math.sin(a) * r.d * 0.45, Math.cos(a) * sp, 1 + Math.random() * 2, Math.sin(a) * sp, 3 + Math.random() * 2, 1.5 * big, 4.4 * big);
        }
        this.shake?.add(0.2);
        this.combat.hitSphere(r.cx, r.y0 + 1, r.cz, r.R + 3, 50, r.remote ? REMOTE_HIT : r.crushed ? TITAN_HIT : COLLAPSE_HIT);
        continue;
      }
      const jx = (Math.random() - 0.5) * 0.35, jz = (Math.random() - 0.5) * 0.35, floor = r.y0 - 3;
      for (const sv of r.saved) {
        const a = sv.pos.array, ids = sv.ids, vals = sv.vals;
        for (let e = 0; e < ids.length; e++) {
          const p = ids[e] * 3, y = vals[e * 3 + 1] - r.s;
          a[p] = vals[e * 3] + jx;
          a[p + 1] = y < floor ? floor : y;
          a[p + 2] = vals[e * 3 + 2] + jz;
        }
        this._sent(sv);
      }
      r.dustK -= dt;
      if (r.dustK <= 0) {
        r.dustK = 0.07;
        const a = Math.random() * 6.28, sp = 6 + Math.random() * 8;
        deb.puff(r.cx + Math.cos(a) * r.w * 0.5, r.y0 + 1 + Math.random() * 3, r.cz + Math.sin(a) * r.d * 0.5, Math.cos(a) * sp, 1 + Math.random() * 1.5, Math.sin(a) * sp, 2.4 + Math.random() * 2, 1.3 * big, 4 * big);
        deb.chip(r.cx + Math.cos(a) * r.w * 0.5, r.y0 + 1.5, r.cz + Math.sin(a) * r.d * 0.5, 3, 8, 0.25, this.builder.boxInfo.get(r.i).color);
      }
    }
  }

  /** A low heap of broken blocks where it stood (only to look at: he and everyone else walk over it). */
  _rubble(r) {
    if (!this.rocks) {
      this.rocks = new InstancedMesh(new BoxGeometry(1, 1, 1), toon(0x8d867c), SINK_ROCKS * SINK_LOTS);
      this.rocks.frustumCulled = false;
      this.rocks.instanceMatrix.array.fill(0);
      this.lots = new Array(SINK_LOTS).fill(null);
      this.scene.add(this.rocks);
    }
    const k = this.lots.indexOf(null);
    if (k < 0) return;
    this.lots[k] = r;
    r.lot = k;
    for (let e = 0; e < SINK_ROCKS; e++) {
      const s = 0.7 + Math.random() * Math.min(3, r.R * 0.16);
      _v.set(r.cx + (Math.random() - 0.5) * r.w * 0.85, r.y0 + s * 0.15, r.cz + (Math.random() - 0.5) * r.d * 0.85);
      _q.setFromEuler(_e.set(Math.random() * 0.9, Math.random() * 6, Math.random() * 0.9));
      _m.compose(_v, _q, _s.set(s * (1 + Math.random()), s * 0.6, s)).toArray(this.rocks.instanceMatrix.array, (k * SINK_ROCKS + e) * 16);
    }
    this.rocks.instanceMatrix.needsUpdate = true;
  }

  _unsink(r, effects) {
    const w = this.world;
    this._restore(r.saved);
    for (const j of r.boxes) {
      w.setEnabled(j, true);
      this.physics.setStatic(j, true);
    }
    this._lift(r);
    if (r.lot >= 0) {
      this.lots[r.lot] = null;
      this.rocks.instanceMatrix.array.fill(0, r.lot * SINK_ROCKS * 16, (r.lot + 1) * SINK_ROCKS * 16);
      this.rocks.instanceMatrix.needsUpdate = true;
    }
    if (effects) {
      this.fx.ring(r.cx, r.y0 + 0.3, r.cz, r.R + 4, r.R, 0.8, 0xffd23f, 2, 2);
      for (let k = 0; k < 10; k++) this.fx.particle(r.cx + (Math.random() - 0.5) * r.w, r.y0 + Math.random() * Math.min(r.h, 40), r.cz + (Math.random() - 0.5) * r.d, 0, 3, 0, 0.9, 0.35, 0, 0xffd65a);
    }
    this.sunk.splice(this.sunk.indexOf(r), 1);
  }

  /** Multiplayer: another player brought down building i (checked against where it should be). */
  collapseRemote(i, x, z) {
    const w = this.world;
    if (!this.builder || i < 0 || i >= w.count) return;
    if (Math.abs((w.minX[i] + w.maxX[i]) / 2 - x) > 2 || Math.abs((w.minZ[i] + w.maxZ[i]) / 2 - z) > 2) return;
    this.crush(i, true);
  }

  _updateRuins(dt, hero) {
    for (let k = this.ruins.length - 1; k >= 0; k--) {
      const r = this.ruins[k];
      if (r.state === FALLING) this._comeDown(r, dt);
      else if (r.state === RUINED) {
        r.rebuildT -= dt;
        if (Math.random() < dt * 1.2) this.debris.puff(r.cx + (Math.random() - 0.5) * r.w * 0.7, r.y0 + 1, r.cz + (Math.random() - 0.5) * r.d * 0.7, 0, 1, 0, 3.5, 0.8, 2.6);
        if (r.rebuildT <= 0 && !this._occupied(r, hero)) this._unruin(r, true);
      }
    }
  }

  /**
   * One step of a collapse. Everything that hasn't broken off yet is a single block: it
   * tips towards the weak side and drops, slowed a little by what it is crushing. Pieces
   * leave the block, with the block's own speed, as they are crushed at the bottom.
   */
  _comeDown(r, dt) {
    const deb = this.debris;
    r.t += dt;
    const holding = r.t < r.groan;
    if (holding) {
      // the ground floor on the weak side bursts first
      r.blowK -= dt;
      if (r.blowK <= 0) {
        r.blowK = 0.07;
        let best = -1, bd = -1e9;
        for (let k = 0; k < r.left.length; k++) {
          const p = r.left[k];
          if (!p.def.wall || p.def.row > 0) continue;
          const d = p.def.rx * r.dx + p.def.rz * r.dz + Math.random() * r.R * 0.4;
          if (d > bd) { bd = d; best = k; }
        }
        if (best >= 0 && r.left.length > 6) {
          const p = r.left[best];
          r.left[best] = r.left[r.left.length - 1];
          r.left.pop();
          this._popOut(p, 4 + Math.random() * 5);
          this._shards(p, r.style);
        }
      }
      r.om += 0.03 * dt;
    } else {
      r.om += (r.tip + Math.sin(r.th) * 0.5) * dt; // the weak side can't hold it: over it goes
      r.vs = Math.min(48, r.vs + GRAV * 0.62 * dt);
      r.s += r.vs * dt;
    }
    r.th = Math.min(0.62, r.th + r.om * dt);
    const jig = holding ? 0.05 + 0.1 * (r.t / r.groan) : 0;
    const jx = (Math.random() - 0.5) * jig, jz = (Math.random() - 0.5) * jig;
    const ax = r.dz, az = -r.dx;
    _q.setFromAxisAngle(_v.set(ax, 0, az), r.th);
    const crush = r.y0 + 0.5 + Math.min(5, r.s * 0.09); // the heap grows under it
    this._ride(r, jx, jz);
    let broke = 0;
    for (let k = r.left.length - 1; k >= 0; k--) {
      const p = r.left[k], d = p.def;
      _v.set(d.rx, d.ry, d.rz).applyQuaternion(_q);
      const x = r.cx + _v.x + jx, y = r.y0 + _v.y - r.s, z = r.cz + _v.z + jz;
      deb.pose(p, x, y, z, _q);
      if (holding) continue;
      const crushed = y - (d.wall ? p.hy : 0.2) < crush;
      // some panels shake loose on the way down, and anything that swings into the building next door
      const loose = !crushed && d.wall && Math.random() < dt * 0.22;
      if (!crushed && !loose && !((k + this._tick) % 5 === 0 && this._inside(x, y, z, r))) continue;
      r.left[k] = r.left[r.left.length - 1];
      r.left.pop();
      // the block's own movement at this point: sinking, plus the swing of the lean
      const swing = r.om * d.ry;
      const out = Math.hypot(d.rx, d.rz) || 1;
      const burst = crushed ? (1.5 + Math.random() * 5) * Math.min(1.8, 0.7 + r.vs / 20) : 0.5 + Math.random() * 2;
      deb.release(p, r.dx * swing + (d.rx / out) * burst, -r.vs * (crushed ? 0.55 : 0.9) + Math.random() * 1.5, r.dz * swing + (d.rz / out) * burst, 1.3);
      if (++broke <= 2 && Math.random() < 0.5) this._shards(p, r.style);
    }
    // dust: pushed out along the street at the bottom, trailing off the block above
    r.dustK -= dt;
    if (r.dustK <= 0 && r.t > r.groan * 0.5) {
      r.dustK = 0.05;
      const a = Math.random() * 6.28, sp = (holding ? 3 : 7) + Math.random() * 8, big = Math.min(3.2, 1.3 + r.R / 10);
      deb.chip(r.cx + Math.cos(a) * r.w * 0.5, r.y0 + 1.5, r.cz + Math.sin(a) * r.d * 0.5, 2, 7, 0.17, r.grp.tint);
      deb.puff(r.cx + Math.cos(a) * r.w * 0.5, r.y0 + 1 + Math.random() * 2, r.cz + Math.sin(a) * r.d * 0.5, Math.cos(a) * sp, 0.8 + Math.random() * 1.5, Math.sin(a) * sp, 3 + Math.random() * 3, 1.2 * big, 4 * big);
      if (!holding && r.left.length) {
        const p = r.left[(Math.random() * r.left.length) | 0];
        deb.puff(p.x, p.y, p.z, 0, -r.vs * 0.3, 0, 1.6 + Math.random() * 1.4, big, 2.6 * big);
      }
    }
    if (Math.random() < 0.3) this.shake?.add(0.05);
    if (!r.left.length || r.t > 14) this._landed(r);
  }

  /** Is this point inside a building other than the one coming down? */
  _inside(x, y, z, r) {
    if (x > r.x0 - 0.5 && x < r.x1 + 0.5 && z > r.z0 - 0.5 && z < r.z1 + 0.5) return false;
    const w = this.world;
    const n = w.queryXZ(x - 0.1, z - 0.1, x + 0.1, z + 0.1);
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      if (w.enabled[j] && x > w.minX[j] - 0.4 && x < w.maxX[j] + 0.4 && z > w.minZ[j] - 0.4 && z < w.maxZ[j] + 0.4 && y > w.minY[j] && y < w.maxY[j] + 0.4) return true;
    }
    return false;
  }

  /** The last of it is down: one more surge of dust, and anyone underneath is hurt. */
  _landed(r) {
    r.state = RUINED;
    for (const p of r.left) this.debris.release(p, 0, -5, 0);
    r.left.length = 0;
    this._tuck(r.saved, r.cx, r.cz, true);
    const big = Math.min(3.2, 1.3 + r.R / 10);
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * 6.28 + Math.random() * 0.3, sp = 9 + Math.random() * 9;
      this.debris.puff(r.cx + Math.cos(a) * r.w * 0.45, r.y0 + 1 + Math.random() * 3, r.cz + Math.sin(a) * r.d * 0.45, Math.cos(a) * sp, 1 + Math.random() * 2, Math.sin(a) * sp, 4 + Math.random() * 3.5, 1.6 * big, 4.6 * big);
    }
    this.shake?.add(Math.min(1, 0.4 + r.R * 0.02));
    sfx('boom', r.cx, r.y0 + 2, r.cz, 0.8);
    this.combat.hitSphere(r.cx, r.y0 + 1, r.cz, r.R + 3, 50, r.remote ? REMOTE_HIT : r.crushed ? TITAN_HIT : COLLAPSE_HIT);
  }

  _unruin(r, effects, now = false) {
    const w = this.world;
    this._restore(r.saved);
    for (const j of r.boxes) {
      w.setEnabled(j, true);
      this.physics.setStatic(j, true);
    }
    const ts = this.combat.targets;
    for (let k = 0; k < ts.length; k++) {
      const p = ts[k].position;
      if (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && p.y < r.y1 && p.y > r.y0 - 1) p.y = r.y1;
    }
    this.debris.remove(r.grp, now);
    if (effects) {
      // builders' sparkle: it goes back up
      this.fx.ring(r.cx, r.y0 + 0.3, r.cz, r.R + 4, r.R, 0.8, 0xffd23f, 2, 2);
      for (let k = 0; k < 16; k++) this.fx.particle(r.cx + (Math.random() - 0.5) * r.w, r.y0 + Math.random() * Math.min(r.h, 40), r.cz + (Math.random() - 0.5) * r.d, 0, 3, 0, 0.9, 0.35, 0, 0xffd65a);
    }
    const k = this.ruins.indexOf(r);
    if (k >= 0) this.ruins.splice(k, 1);
  }

  /** Healed after a while without hits; damaged buildings smoke a little. */
  _updateDamage(dt) {
    for (const [i, h] of this.hp) {
      const c = this.cracked.get(i);
      if (this.time - h.t > (c?.open ? HOLE_TIME : HEAL_AFTER)) {
        if (c?.open && this._occupied(c, this.hero)) continue;
        this._heal(i, false);
        continue;
      }
      if (h.stage < 2) continue;
      h.smokeK -= dt;
      if (h.smokeK > 0) continue;
      h.smokeK = 0.35;
      const w = this.world;
      this.debris.puff(w.minX[i] + Math.random() * (w.maxX[i] - w.minX[i]), w.maxY[i], w.minZ[i] + Math.random() * (w.maxZ[i] - w.minZ[i]), 1, 5, 0, 3.4, 1, 3.6, 0.35);
    }
  }

  /** Where the held building should float (smoothly followed). */
  holdAt(r, x, y, z) {
    r.tx = x; r.ty = y; r.tz = z;
  }

  throw(r, vx, vy, vz) {
    if (!r || r.state !== HELD) return;
    r.state = FLYING;
    r.vx = vx; r.vy = vy; r.vz = vz;
    r.t = 0;
    r.wx = (Math.random() - 0.5) * 1.2;
    r.wz = (Math.random() - 0.5) * 1.2;
    r.hitSeq = SEQ++;
  }

  /** Let go without throwing: it drops and smashes. */
  drop(r) {
    if (r && r.state === HELD) this.throw(r, 0, -2, 0);
  }

  clear() {
    for (let k = this.list.length - 1; k >= 0; k--) this._rebuild(this.list[k], false);
    for (let k = this.ruins.length - 1; k >= 0; k--) this._unruin(this.ruins[k], false);
    for (let k = this.sunk.length - 1; k >= 0; k--) this._unsink(this.sunk[k], false);
    this._crushQ.length = 0;
    for (const i of [...this.cracked.keys()]) this._heal(i);
    this.shatters.length = 0;
    this.debris?.clear();
    this.hp.clear();
    this._crackQ.length = 0;
    this._pending.length = 0;
  }

  // ------------------------------------------------------------------ per step
  update(dt, hero, frozen) {
    this.time += dt;
    this.hero = hero;
    this._tick = (this._tick + 1) % 5;
    if (!frozen) { // TIME FREEZE: falling buildings hang in the air
      if (this._crushQ.length && (this._crushK ^= 1)) {
        const i = this._crushQ.shift();
        this._crush(i < 0 ? ~i : i, i < 0);
      } else if (this._pending.length) {
        const i = this._pending.shift(), remote = this._pending.shift();
        this.collapse(i, remote === 1);
      } else if (this._crackQ.length) {
        const i = this._crackQ.shift(), h = this.hp.get(i);
        if (h && h.hp > 0 && this._stands(i) && this._crack(i)) this._shed(i, h);
      }
      if (this.ruins.length) this._updateRuins(dt, hero);
      if (this.sunk.length) this._updateSunk(dt, hero);
      if (this.shatters.length) this._updateShatters(dt);
    }
    if (this.debris) {
      this.debris.update(dt, frozen, hero);
      this.debris.flush();
    }
    if (this.hp.size) this._updateDamage(dt);
    for (let k = this.list.length - 1; k >= 0; k--) {
      const r = this.list[k];
      if (r.state === HELD) {
        const f = Math.min(1, dt * 4);
        r.x += (r.tx - r.x) * f;
        r.y += (r.ty - r.y) * f;
        r.z += (r.tz - r.z) * f;
        r.spin += dt;
        r.q.setFromEuler(_e.set(Math.sin(r.spin * 0.9) * 0.08, Math.sin(r.spin * 0.5) * 0.15, Math.sin(r.spin * 0.7) * 0.08));
        r.glow.visible = true;
        if (Math.random() < 0.5) {
          const a = Math.random() * 6.28;
          this.fx.particle(r.x + Math.cos(a) * (r.R + 1), r.y - r.h / 2 + Math.random() * r.h, r.z + Math.sin(a) * (r.R + 1), 0, 2, 0, 0.6, 0.25, 0, 0x8a3cff);
        }
      } else if (r.state === FLYING) {
        if (frozen) continue; // TIME FREEZE: it hangs in the air
        this._fly(r, dt);
      } else if (r.state === DOWN) {
        r.rebuildT -= dt;
        if (r.rebuildT <= 0 && !this._occupied(r, hero)) this._rebuild(r, true);
      }
      if (r.state === HELD || r.state === FLYING) {
        r.group.position.set(r.x, r.y, r.z);
        r.group.quaternion.copy(r.q);
      }
    }
  }

  _fly(r, dt) {
    r.t += dt;
    r.vy -= 24 * dt;
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.z += r.vz * dt;
    _q.setFromEuler(_e.set(r.wx * dt, 0, r.wz * dt));
    r.q.multiply(_q);
    r.glow.visible = false;
    const hw = r.w * 0.4, hd = r.d * 0.4, hh = r.h * 0.45;
    // knocks over everyone it passes through
    const ts = this.combat.targets;
    const sp = Math.hypot(r.vx, r.vy, r.vz);
    for (let k = 0; k < ts.length; k++) {
      const t = ts[k];
      if (!t.alive || t._bonk === r.hitSeq) continue;
      const p = t.position;
      if (Math.abs(p.x - r.x) > hw + t.radius + 0.5 || Math.abs(p.z - r.z) > hd + t.radius + 0.5 || p.y + t.height < r.y - hh || p.y > r.y + hh) continue;
      t._bonk = r.hitSeq;
      this.combat.damage(t, 60 + sp, RAM, r.x - r.vx * 0.1, r.z - r.vz * 0.1);
    }
    // cars, bins and people in the way
    r.areaK -= dt;
    if (r.areaK <= 0) {
      r.areaK = 0.1;
      if (r.y - hh < 6) this.combat.area(r.x, Math.max(1, r.y - hh), r.z, Math.max(hw, hd) + 1.5, 40, RAM_AREA);
    }
    // hit the ground, another building, or flew off far away?
    const w = this.world;
    const gy = w.groundHeight(r.x, r.z, Math.min(hw, hd) * 0.5, r.y + 0.5);
    let hit = r.y - hh <= gy || r.t > 7;
    if (!hit && r.t > 0.15) {
      const n = w.queryXZ(r.x - hw, r.z - hd, r.x + hw, r.z + hd);
      for (let k = 0; k < n; k++) {
        const j = w.results[k];
        if (!(w.flags[j] & FLAG_SOLID) || w.maxY[j] - w.minY[j] < 1.5) continue;
        if (w.maxY[j] > r.y - hh && w.minY[j] < r.y + hh) {
          hit = true;
          break;
        }
      }
    }
    if (hit) this._smash(r, Math.max(gy, r.y - hh));
  }

  _smash(r, groundY) {
    const fx = this.fx;
    const x = r.x, z = r.z;
    const y = groundY + 0.5;
    r.state = DOWN;
    r.rebuildT = REBUILD;
    this.smashed++; // chaos (threat level)
    r.group.visible = false;
    fx.burst(x, y + 1, z, 24, 14, 0.5, 0.2, 0xffe2a0, true);
    fx.ring(x, y, z, 1, r.R + 14, 0.7, 0xc9c2b6, 3, 1.5);
    fx.ring(x, y + 0.3, z, 1, r.R + 9, 0.5, 0x8a3cff, 2, 2);
    this.shake?.add(Math.min(1, 0.5 + r.R * 0.03));
    this.combat.hitSphere(x, y + 1, z, r.R + 6, 70, SMASH);
    if (r.heavy) { // a titan threw it: whatever it lands on comes down too
      const n = Math.min(3, this.near(x, groundY - 3, z, r.R + 3, this._near || (this._near = [])));
      for (let k = 0; k < n; k++) this.crush(this._near[k]);
      this.onCollapse?.(r.i, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); // (friends saw it standing until now)
    }
    this.note?.('smash', r.i, r);
    this._shatter(r);
  }

  /** A thrown building hits: it breaks up from the side that struck, still carrying its speed. */
  _shatter(r) {
    const deb = this.debris;
    const budget = Math.round(deb.tier.pieces * (r.h > 30 ? 1.3 : 0.9));
    if (!this._makeRoom(budget + 40, -1)) return;
    const grp = deb.add([{ x0: -r.w / 2, y0: -r.h / 2, z0: -r.d / 2, x1: r.w / 2, y1: r.h / 2, z1: r.d / 2, style: r.style, color: r.color, roof: r.roof }], budget, r.i % 997, 0, 0, 0);
    if (!grp) return;
    r.shard = grp;
    const sh = { grp, style: r.style, x: r.x, y: r.y, z: r.z, q: r.q.clone(), vx: r.vx, vy: r.vy, vz: r.vz, t: 0, left: grp.pieces.slice(), low: 1e9 };
    for (const p of sh.left) {
      _v.set(p.def.rx, p.def.ry, p.def.rz).applyQuaternion(sh.q);
      deb.pose(p, r.x + _v.x, r.y + _v.y, r.z + _v.z, sh.q);
      if (p.y < sh.low) sh.low = p.y;
    }
    this.shatters.push(sh);
    deb.mark(grp);
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * 6.28, sp = 8 + Math.random() * 8, big = Math.min(3, 1 + r.R / 12);
      deb.puff(r.x + Math.cos(a) * r.R * 0.4, Math.max(1, sh.low + 1), r.z + Math.sin(a) * r.R * 0.4, Math.cos(a) * sp + r.vx * 0.15, 1.5, Math.sin(a) * sp + r.vz * 0.15, 3 + Math.random() * 3, 1.4 * big, 4 * big);
    }
    sfx('collapse', r.x, r.y, r.z, 0.9);
  }

  _updateShatters(dt) {
    for (let s = this.shatters.length - 1; s >= 0; s--) {
      const h = this.shatters[s];
      h.t += dt;
      const k = Math.exp(-3 * dt);
      h.vx *= k; h.vy *= k; h.vz *= k;
      const mx = h.vx * dt, my = h.vy * dt, mz = h.vz * dt;
      h.y += my;
      const wave = h.t * 45; // how far up the building the shock has travelled
      let n = 0;
      for (let e = h.left.length - 1; e >= 0; e--) {
        const p = h.left[e];
        this.debris.pose(p, p.x + mx, p.y + my, p.z + mz, h.q);
        if (p.y - h.low - my > wave && h.t < 1.5) continue;
        h.left[e] = h.left[h.left.length - 1];
        h.left.pop();
        const dx = p.x - h.x, dy = p.y - h.y, dz = p.z - h.z, L = Math.hypot(dx, dy, dz) || 1, b = 2 + Math.random() * 6;
        if (p.y < 0.4) p.y = 0.4;
        this.debris.release(p, h.vx * 0.7 + (dx / L) * b, Math.max(h.vy * 0.4, -14) + Math.max(0, dy / L) * b + Math.random() * 4, h.vz * 0.7 + (dz / L) * b, 1.6);
        if (++n < 3) this._shards(p, h.style);
      }
      if (!h.left.length) this.shatters.splice(s, 1);
    }
  }

  /** Someone standing where it will reappear? Wait a moment. */
  _occupied(r, hero) {
    for (const g of this.giants) if (g.x > r.x0 - 14 && g.x < r.x1 + 14 && g.z > r.z0 - 14 && g.z < r.z1 + 14) return true;
    if (!hero) return false;
    const p = hero.ctrl.pos, m = hero.giant ? 14 : 1;
    return p.x > r.x0 - m && p.x < r.x1 + m && p.z > r.z0 - m && p.z < r.z1 + m && p.y < r.y1 + 1 && p.y > r.y0 - 3;
  }

  _rebuild(r, effects) {
    const w = this.world;
    this._restore(r.saved);
    for (const j of r.boxes) {
      w.setEnabled(j, true);
      this.physics.setStatic(j, true);
    }
    // anyone caught inside ends up on the roof
    const ts = this.combat.targets;
    for (let k = 0; k < ts.length; k++) {
      const p = ts[k].position;
      if (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && p.y < r.y1 && p.y > r.y0 - 1) p.y = r.y1;
    }
    if (effects) {
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      this.fx.ring(cx, r.y0 + 0.3, cz, r.R + 4, r.R, 0.8, 0x8a3cff, 2, 2);
      for (let k = 0; k < 16; k++) this.fx.particle(cx + (Math.random() - 0.5) * r.w, r.y0 + Math.random() * r.h, cz + (Math.random() - 0.5) * r.d, 0, 3, 0, 0.9, 0.35, 0, 0xffd65a);
    }
    if (r.shard) {
      for (let s = this.shatters.length - 1; s >= 0; s--) if (this.shatters[s].grp === r.shard) this.shatters.splice(s, 1);
      this.debris.remove(r.shard, !effects);
    }
    r.group.removeFromParent();
    r.body.geometry.dispose();
    const k = this.list.indexOf(r);
    if (k >= 0) this.list.splice(k, 1);
  }

  // ------------------------------------------------------------------ REWIND (see game/timeline.js)
  get tlSize() { return 14; }
  get tlMax() { return MAX_RUINS + MAX_LIFTED + 1; }

  /** Collapsing buildings, then lifted ones (their loose pieces are remembered by debris.js). */
  tlSave(a, o) {
    let n = 0;
    for (const r of this.ruins) {
      a[o] = r.seq; a[o + 1] = r.state; a[o + 2] = r.t; a[o + 3] = r.th; a[o + 4] = r.om; a[o + 5] = r.s; a[o + 6] = r.vs;
      o += 14;
      n++;
    }
    for (const r of this.list) {
      if (n >= this.tlMax) break;
      a[o] = r.seq; a[o + 1] = r.state; a[o + 2] = r.t;
      a[o + 3] = r.x; a[o + 4] = r.y; a[o + 5] = r.z;
      a[o + 6] = r.q.x; a[o + 7] = r.q.y; a[o + 8] = r.q.z; a[o + 9] = r.q.w;
      o += 14;
      n++;
    }
    return n;
  }

  tlStart() {
    this._pending.length = 0;
    this._crushQ.length = 0;
    this._crackQ.length = 0;
    this.raised.length = 0;
    this.debris.tlStart();
    for (const r of this.list) r.keep = r.state === HELD; // what he is holding right now stays in his grip
  }

  tlLoad(a, o, n, k, fin, inv) {
    for (let j = 0; j < n; j++, o += 14) {
      const r = this.ruins.find((q) => q.seq === a[o]);
      if (r) {
        r.t += (a[o + 2] - r.t) * k;
        r.th += (a[o + 3] - r.th) * k;
        r.om += (a[o + 4] - r.om) * k;
        r.s += (a[o + 5] - r.s) * k;
        r.vs += (a[o + 6] - r.vs) * k;
        if (fin) r.state = a[o + 1];
        if (a[o + 1] === FALLING) this._ride(r, 0, 0);
        continue;
      }
      const l = this.list.find((q) => q.seq === a[o]);
      if (!l || l.keep || l.state === DOWN) continue;
      const dx = a[o + 3] - l.x, dy = a[o + 4] - l.y, dz = a[o + 5] - l.z;
      l.x += dx * k; l.y += dy * k; l.z += dz * k;
      l.vx = -dx * k * inv; l.vy = -dy * k * inv; l.vz = -dz * k * inv;
      l.q.slerp(_q.set(a[o + 6], a[o + 7], a[o + 8], a[o + 9]), k);
      if (fin) l.t = a[o + 2];
      l.group.position.set(l.x, l.y, l.z);
      l.group.quaternion.copy(l.q);
    }
  }

  /** Undo one thing that happened to a building. */
  tlEvent(e) {
    const i = e.i, c = this.cracked.get(i);
    if (e.type === 'hp') {
      const h = this.hp.get(i);
      if (h) { h.hp = Math.max(h.hp, e.a); h.stage = e.b; }
    } else if (e.type === 'crack') {
      if (c) { this._heal(i); this._outside(c); }
    } else if (e.type === 'open') {
      if (!c?.open) return;
      c.open = false;
      this.debris.soften(c.grp);
      this._restick(c);
      this._solid(c, true);
      this._lift(c);
      this._outside(c);
    } else if (e.type === 'fall') {
      // it stands again, as damaged as it was
      const r = e.a, was = e.b, k = this.ruins.indexOf(r);
      if (k < 0) return; // already rebuilt
      this.ruins.splice(k, 1);
      this.raised.push(i);
      this._restore(r.saved);
      this._tuck(r.saved, r.cx, r.cz, false);
      for (const j of r.boxes) {
        this.world.setEnabled(j, true);
        this.physics.setStatic(j, true);
      }
      this.cracked.set(i, was);
      if (was.open) this._solid(was, false);
      else { this._lift(r); this._outside(r); }
      const max = this._maxHp(i);
      const h = e.c || { hp: max, max, t: 0, stage: 0, smokeK: 0, x: r.cx, y: r.y0, z: r.cz, dmg: 0, wx: 0, wz: 0 };
      h.hp = Math.max(1, h.hp);
      this.hp.set(i, h);
    } else if (e.type === 'sink') {
      if (!this.sunk.includes(e.a)) return;
      this.raised.push(i);
      this._unsink(e.a, true);
      this._outside(e.a);
    } else if (e.type === 'smash') {
      const r = e.a;
      if (!this.list.includes(r) || r.state !== DOWN) return;
      if (r.shard) {
        for (let s = this.shatters.length - 1; s >= 0; s--) if (this.shatters[s].grp === r.shard) this.shatters.splice(s, 1);
        this.debris.remove(r.shard, true);
        r.shard = null;
      }
      r.state = FLYING;
      r.group.visible = true;
    } else if (e.type === 'lift') {
      if (this.list.includes(e.a) && !e.a.keep) { this._rebuild(e.a, false); this._outside(e.a); }
    }
  }

  /** Multiplayer: another player's REWIND undid this collapse. */
  standAgain(i) {
    const u = this.sunk.find((q) => q.i === i);
    if (u) { this._unsink(u, true); this._outside(u); return; }
    const r = this.ruins.find((q) => q.i === i);
    if (!r) return;
    this._unruin(r, true, true);
    this._outside(r);
  }

  /** Solid again with the hero inside: up on the roof. */
  _outside(r) {
    if (!this._occupied(r, this.hero)) return;
    const p = this.hero.ctrl.pos;
    if (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && p.y < r.y1) p.y = r.y1 + 0.05;
  }

  /** Time runs again. */
  tlEnd() {
    for (const r of this.ruins) if (r.state === FALLING) r.left = r.grp.pieces.filter((p) => this.debris.isFixed(p));
    for (const [i, c] of this.cracked) {
      if (c.open) this._harden(i, c);
      const h = this.hp.get(i);
      if (h) h.t = this.time;
    }
    for (const sh of this.shatters) { sh.left = sh.grp.pieces.filter((p) => this.debris.isFixed(p)); sh.t = 2; }
    for (const r of this.list) {
      if (r.state !== FLYING || r.keep) continue;
      const sp = Math.hypot(r.vx, r.vy, r.vz);
      if (sp > 60) { r.vx *= 60 / sp; r.vy *= 60 / sp; r.vz *= 60 / sp; }
      r.hitSeq = SEQ++;
    }
  }

  // ------------------------------------------------------------------ chunk meshes
  /** Move every triangle standing on the footprint underground. Returns what to restore. */
  _hide(chunk, vols, hx, hz) {
    const saved = [];
    const e = 0.3;
    const nv = vols.length;
    const inVol = (X, Y, Z, o) => X >= vols[o] - e && X <= vols[o + 3] + e && Y >= vols[o + 1] - e && Y <= vols[o + 4] + e && Z >= vols[o + 2] - e && Z <= vols[o + 5] + e;
    chunk.group?.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const pos = o.geometry.attributes.position;
      const a = pos.array, idx = o.geometry.index ? o.geometry.index.array : null;
      const nt = idx ? idx.length : pos.count;
      const mark = new Uint8Array(pos.count);
      const inside = (v, o) => inVol(a[v * 3], a[v * 3 + 1], a[v * 3 + 2], o);
      let any = false;
      for (let t = 0; t + 2 < nt; t += 3) {
        const A = idx ? idx[t] : t, B = idx ? idx[t + 1] : t + 1, C = idx ? idx[t + 2] : t + 2;
        let hit = false;
        for (let o = 0; o < nv && !hit; o += 6) hit = inside(A, o) && inside(B, o) && inside(C, o);
        if (hit) {
          mark[A] = mark[B] = mark[C] = 1;
          any = true;
        }
      }
      if (!any) return;
      const list = [];
      for (let v = 0; v < mark.length; v++) if (mark[v]) list.push(v);
      const ids = new Uint32Array(list);
      const vals = new Float32Array(ids.length * 3);
      let lo = 1e9, hi = -1;
      for (let k = 0; k < ids.length; k++) {
        const p = ids[k] * 3;
        vals[k * 3] = a[p]; vals[k * 3 + 1] = a[p + 1]; vals[k * 3 + 2] = a[p + 2];
        a[p] = hx; a[p + 1] = -80; a[p + 2] = hz;
        if (ids[k] < lo) lo = ids[k];
        if (ids[k] > hi) hi = ids[k];
      }
      const sv = { pos, ids, vals, lo, hi };
      this._sent(sv);
      saved.push(sv);
    });
    return saved;
  }

  /** Like _hide, but only remembers the triangles (for a collapse that animates them). */
  _collect(chunk, vols) {
    const saved = [];
    const e = 0.3;
    const nv = vols.length;
    chunk.group?.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const pos = o.geometry.attributes.position;
      const a = pos.array, idx = o.geometry.index ? o.geometry.index.array : null;
      const nt = idx ? idx.length : pos.count;
      const mark = new Uint8Array(pos.count);
      const inside = (v, q) => {
        const X = a[v * 3], Y = a[v * 3 + 1], Z = a[v * 3 + 2];
        return X >= vols[q] - e && X <= vols[q + 3] + e && Y >= vols[q + 1] - e && Y <= vols[q + 4] + e && Z >= vols[q + 2] - e && Z <= vols[q + 5] + e;
      };
      let any = false;
      for (let t = 0; t + 2 < nt; t += 3) {
        const A = idx ? idx[t] : t, B = idx ? idx[t + 1] : t + 1, C = idx ? idx[t + 2] : t + 2;
        let hit = false;
        for (let q = 0; q < nv && !hit; q += 6) hit = inside(A, q) && inside(B, q) && inside(C, q);
        if (hit) {
          mark[A] = mark[B] = mark[C] = 1;
          any = true;
        }
      }
      if (!any) return;
      let cnt = 0;
      for (let v = 0; v < mark.length; v++) cnt += mark[v];
      const ids = new Uint32Array(cnt);
      const vals = new Float32Array(cnt * 3);
      let lo = 1e9, hi = -1, k = 0;
      for (let v = 0; v < mark.length; v++) {
        if (!mark[v]) continue;
        ids[k] = v;
        vals[k * 3] = a[v * 3]; vals[k * 3 + 1] = a[v * 3 + 1]; vals[k * 3 + 2] = a[v * 3 + 2];
        if (v < lo) lo = v;
        hi = v;
        k++;
      }
      // props (doors, awnings, tanks) as opposed to the building's own walls, roof and ink lines
      const at = o.geometry.attributes;
      saved.push({ pos, ids, vals, lo, hi, prop: !at.atlas && !!at.normal });
    });
    return saved;
  }

  /** Hide remembered triangles underground: the walls and roof, or (props) the bits stuck to them. */
  _tuck(saved, cx, cz, prop) {
    for (const sv of saved) {
      if (sv.prop === prop || sv.off) this._drop(sv, cx, cz);
    }
  }

  _drop(sv, cx, cz) {
    const a = sv.pos.array, ids = sv.ids;
    for (let k = 0; k < ids.length; k++) {
      const p = ids[k] * 3;
      a[p] = cx; a[p + 1] = -80; a[p + 2] = cz;
    }
    this._sent(sv);
  }

  /** Doors, awnings and rooftop bits ride down with the block. */
  _ride(r, jx, jz) {
    for (const sv of r.saved) {
      if (sv.off) { // broken off before it fell
        this._drop(sv, r.cx, r.cz);
        continue;
      }
      if (!sv.prop) continue;
      const a = sv.pos.array, ids = sv.ids, vals = sv.vals;
      const m = Math.tan(r.th);
      for (let k = 0; k < ids.length; k++) {
        const p = ids[k] * 3, up = vals[k * 3 + 1] - r.y0;
        a[p] = vals[k * 3] + up * m * r.dx + jx;
        a[p + 1] = vals[k * 3 + 1] - r.s;
        a[p + 2] = vals[k * 3 + 2] + up * m * r.dz + jz;
      }
      this._sent(sv);
    }
  }

  /** (Whatever else changed in the same block since the last frame has to be sent as well.) */
  _sent(sv) {
    let lo = sv.lo * 3, hi = sv.hi * 3 + 3;
    for (const u of sv.pos.updateRanges) { lo = Math.min(lo, u.start); hi = Math.max(hi, u.start + u.count); }
    sv.pos.clearUpdateRanges();
    sv.pos.addUpdateRange(lo, hi - lo);
    sv.pos.needsUpdate = true;
  }

  _restore(saved) {
    for (const s of saved) {
      const a = s.pos.array;
      for (let k = 0; k < s.ids.length; k++) {
        const p = s.ids[k] * 3;
        a[p] = s.vals[k * 3]; a[p + 1] = s.vals[k * 3 + 1]; a[p + 2] = s.vals[k * 3 + 2];
      }
      this._sent(s);
    }
  }
}

