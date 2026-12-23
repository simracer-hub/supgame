// Liftable buildings (Eclipse's GRAVITY GRIP). A city building is part of its chunk's
// merged meshes, so lifting one hides its triangles in place (moved underground,
// remembered for later), switches its collision boxes off, and swaps in a stand-alone
// mesh that floats in the grip. Thrown, it flies on a simple arc until it hits the
// ground or another building, then smashes into dust and rubble. About 30 seconds
// later it rebuilds where it stood.
//
// Destructible buildings: every hero attack that lands on a building chips away at
// it (combat.area tells us where hits land). When its health runs out it collapses:
// its own triangles in the chunk mesh sink into the ground with a lean and a shudder
// (so every window and rooftop detail goes down with it), dust billows, and a rubble
// mound is left behind. About a minute later it is rebuilt.
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, AdditiveBlending, Quaternion, Euler, Matrix4, Color, Vector3, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { liftGeometry, cityMaterials } from './cityBuilder.js';
import { FLAG_SOLID } from '../physics/staticCollide.js';

const HELD = 1, FLYING = 2, DOWN = 3, FALLING = 4, RUINED = 5;
const MAX_RUINS = 6;
const RUIN_REBUILD = 60;
const FALL_TIME = 2.4; // plus a bit for every 60 m of height (towers take longer to come down)
const HEAL_AFTER = 25; // seconds without a hit before a damaged building is good as new
const COLLAPSE_HIT = { kb: 12, up: 8, pop: 'CRUSH!', noBld: true };
const DUST = 0xa39d94;
const MAX_LIFTED = 3;
const REBUILD = 30;
const SMASH = { kb: 16, up: 9, pop: 'SMASH!' };
const RAM = { kb: 14, up: 6, pop: 'CRASH!' };
const RAM_AREA = { kb: 14, up: 6 };
const _e = new Euler();
const _q = new Quaternion();
const _m = new Matrix4();
const _c = new Color();
const _v = new Vector3();
let SEQ = 1;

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
    this.hud = null; // set by the session: shows the building's health bar
    this.popups = combat?.popups || null;
    this.onCollapse = null; // (i, x, z) multiplayer: tell the others
    this.aura = new MeshBasicMaterial({ color: 0x8a3cff, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    this.unit = new BoxGeometry(1, 1, 1);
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
    this.hp.delete(i);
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
      seq: SEQ++, i, boxes, saved, chunk: info.chunk, color: info.color, group: g, glow, body,
      x0, y0, z0, x1, y1, z1, w: W, h: H, d: D, R: Math.max(W, D) / 2,
      x: g.position.x, y: g.position.y, z: g.position.z, vx: 0, vy: 0, vz: 0,
      tx: g.position.x, ty: g.position.y, tz: g.position.z, q: new Quaternion(), spin: 0, wx: 0, wz: 0,
      state: HELD, t: 0, rebuildT: 0, areaK: 0, hitSeq: SEQ++,
    };
    this.list.push(r);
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
      if (!w.enabled[j]) continue;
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
        const n = w.queryXZ(cx - 0.1, cz - 0.1, cx + 0.1, cz + 0.1);
        for (let k = 0; k < n; k++) {
          const q = w.results[k];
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
      if (root < 0 || hit.includes(root) || !w.enabled[root]) continue;
      hit.push(root);
      // big hits count for more; huge blasts (ultimates) are spread thinner so one
      // doesn't flatten a whole block at once
      const mul = (o?.kb > 10 ? 1.5 : 1) * (r > 10 ? 0.5 : 1);
      this._damage(root, dmg * mul, qx, qy, qz);
    }
  }

  _damage(i, dmg, hx, hy, hz) {
    let h = this.hp.get(i);
    if (!h) {
      const max = this._maxHp(i);
      h = { hp: max, max, t: 0, stage: 0, smokeK: 0 };
      this.hp.set(i, h);
    }
    h.hp -= dmg;
    h.t = this.time;
    // chips of wall and a puff of dust where it was hit
    if (Math.random() < 0.6) this.fx.burst(hx, hy, hz, 5, 5, 0.6, 0.25, this.builder.boxInfo.get(i).color, false, 12, 2);
    if (Math.random() < 0.3) this.fx.burst(hx, hy, hz, 3, 2, 1.0, 0.9, DUST, false, 0, 1);
    const f = Math.max(0, h.hp / h.max);
    this.hud?.structure(f);
    const stage = f < 0.34 ? 2 : f < 0.67 ? 1 : 0;
    if (stage > h.stage) {
      h.stage = stage;
      this.popups?.word(hx, hy + 1.5, hz, stage === 1 ? 'CRACK!' : 'CRUMBLING!', '#ffd23f');
      this.shake?.add(0.15);
    }
    if (h.hp <= 0 && !this._pending.includes(i)) this._pending.push(i, 0);
  }

  /** Bring building i down. remote = a collapse another player caused (multiplayer). */
  collapse(i, remote = false) {
    const w = this.world;
    if (!this.builder || !w.enabled[i] || !this._destructible(i)) return false;
    this.hp.delete(i);
    if (this.ruins.length >= MAX_RUINS) {
      // the oldest ruin is rebuilt early to make room
      let old = null;
      for (const r of this.ruins) if (r.state === RUINED && (!old || r.seq < old.seq)) old = r;
      if (old) this._unruin(old, true);
      else return false;
    }
    const info = this.builder.boxInfo.get(i);
    const x0 = w.minX[i], y0 = w.minY[i], z0 = w.minZ[i], x1 = w.maxX[i], z1 = w.maxZ[i];
    const { boxes, vols, top } = this._gather(i);
    for (const j of boxes) {
      w.setEnabled(j, false);
      this.physics.setStatic(j, false);
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const saved = this._collect(info.chunk, vols);
    const r = {
      seq: SEQ++, i, boxes, saved, color: info.color, state: FALLING, t: 0, rebuildT: RUIN_REBUILD,
      x0, y0, z0, x1, y1: top, z1, cx, cz, w: x1 - x0, d: z1 - z0, h: top - y0, R: Math.max(x1 - x0, z1 - z0) / 2,
      // which way it leans as it goes down, and how far it has to sink
      lx: Math.random() - 0.5, lz: Math.random() - 0.5, sink: top - y0 + 3, dustK: 0, pile: null,
      fall: Math.min(5, FALL_TIME + (top - y0) / 60),
    };
    this.ruins.push(r);
    this.smashed++; // chaos (threat level)
    this.popups?.word(cx, Math.min(top, y0 + 20), cz, 'COLLAPSE!', '#ff5a3c');
    this.shake?.add(Math.min(1, 0.45 + r.R * 0.02));
    this.hud?.structure(0);
    // a ring of dust bursting out at street level
    this.fx.ring(cx, y0 + 0.3, cz, r.R, r.R + 12, 0.9, 0xc9c2b6, 3, 1.5);
    if (!remote) this.onCollapse?.(i, cx, cz);
    return true;
  }

  /** Multiplayer: another player brought down building i (checked against where it should be). */
  collapseRemote(i, x, z) {
    const w = this.world;
    if (!this.builder || i < 0 || i >= w.count) return;
    if (Math.abs((w.minX[i] + w.maxX[i]) / 2 - x) > 2 || Math.abs((w.minZ[i] + w.maxZ[i]) / 2 - z) > 2) return;
    if (!this._pending.includes(i)) this._pending.push(i, 1);
  }

  _updateRuins(dt, hero) {
    const fx = this.fx;
    for (let k = this.ruins.length - 1; k >= 0; k--) {
      const r = this.ruins[k];
      if (r.state === FALLING) {
        r.t += dt;
        const u = Math.min(1, r.t / r.fall);
        const s = u * u * (1.6 - 0.6 * u) * r.sink; // slow start, then it drops
        const lean = Math.min(1, u * 1.5) * 0.12;
        const jig = (1 - u) * 0.35;
        this._sink(r, s, lean, (Math.random() - 0.5) * jig, (Math.random() - 0.5) * jig);
        // dust billowing out of the base as it goes
        r.dustK -= dt;
        if (r.dustK <= 0) {
          r.dustK = 0.12;
          const a = Math.random() * 6.28;
          const ex = r.cx + Math.cos(a) * r.w * 0.55, ez = r.cz + Math.sin(a) * r.d * 0.55;
          fx.burst(ex, r.y0 + 1 + Math.random() * 3, ez, 6, 6, 1.6, 2.4, DUST, false, 3, 3);
          if (Math.random() < 0.5) fx.burst(r.cx + (Math.random() - 0.5) * r.w, r.y0 + Math.max(2, r.h - s), r.cz + (Math.random() - 0.5) * r.d, 6, 6, 0.7, 0.35, r.color, false, 16, 2);
        }
        if (Math.random() < 0.3) this.shake?.add(0.06);
        if (u >= 1) this._landed(r);
      } else if (r.state === RUINED) {
        r.rebuildT -= dt;
        if (Math.random() < dt * 1.5) fx.burst(r.cx + (Math.random() - 0.5) * r.w * 0.6, r.y0 + 1, r.cz + (Math.random() - 0.5) * r.d * 0.6, 2, 1.5, 2.2, 1.6, 0x6d6a66, false, -0.5, 2);
        if (r.rebuildT <= 0 && !this._occupied(r, hero)) this._unruin(r, true);
      }
    }
  }

  /** Fully down: hide its triangles, leave a rubble mound, hurt anyone underneath. */
  _landed(r) {
    r.state = RUINED;
    this._sink(r, 0, 0, 0, 0, true);
    const fx = this.fx;
    const big = Math.min(3, 1 + r.R / 10);
    for (let k = 0; k < 6; k++) fx.burst(r.cx + (Math.random() - 0.5) * r.w, r.y0 + 1 + Math.random() * 4, r.cz + (Math.random() - 0.5) * r.d, 14, 8 * big, 1.8, 2.6 * big, DUST, false, 3, 3);
    fx.ring(r.cx, r.y0 + 0.3, r.cz, 1, r.R + 16, 0.8, 0xc9c2b6, 3, 1.5);
    this.shake?.add(Math.min(1, 0.4 + r.R * 0.02));
    this.combat.hitSphere(r.cx, r.y0 + 1, r.cz, r.R + 3, 50, COLLAPSE_HIT);
    r.pile = this._pile(r);
    // a few chunks tumble out into the street
    const n = Math.min(6, 2 + Math.round(r.R / 4));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + Math.random() * 0.5;
      const rec = this.dynamics.place('rubble', r.cx + Math.cos(a) * r.R * 0.5, r.y0 + 2 + Math.random() * 2, r.cz + Math.sin(a) * r.R * 0.5, a, r.color);
      const sp = 5 + Math.random() * 6;
      this.dynamics.launch(rec, Math.cos(a) * sp, 4 + Math.random() * 4, Math.sin(a) * sp);
      rec.hurtT = 1;
    }
  }

  /** A low heap of broken blocks on the footprint: one merged mesh, no collision. */
  _pile(r) {
    const n = Math.max(5, Math.min(14, Math.round((r.w * r.d) / 40)));
    let seed = (r.i * 9301 + 49297) % 233280;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const parts = [];
    for (let k = 0; k < n; k++) {
      const g = new BoxGeometry(1, 1, 1).toNonIndexed();
      const sx = 1.5 + rnd() * Math.min(6, r.w * 0.35), sz = 1.5 + rnd() * Math.min(6, r.d * 0.35), sy = 0.5 + rnd() * 1.1;
      _e.set((rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.5);
      _m.makeRotationFromEuler(_e).scale(_v.set(sx, sy, sz));
      _m.setPosition(r.x0 + 1 + rnd() * (r.w - 2), r.y0 + sy * 0.35, r.z0 + 1 + rnd() * (r.d - 2));
      g.applyMatrix4(_m);
      _c.setHex(k % 3 === 0 ? 0x8f8a84 : r.color).multiplyScalar(0.75 + rnd() * 0.2);
      const cnt = g.attributes.position.count, col = new Float32Array(cnt * 3);
      for (let v = 0; v < cnt; v++) { col[v * 3] = _c.r; col[v * 3 + 1] = _c.g; col[v * 3 + 2] = _c.b; }
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      g.deleteAttribute('uv');
      parts.push(g);
    }
    const geo = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    const m = new Mesh(geo, cityMaterials().props);
    m.castShadow = true;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  _unruin(r, effects) {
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
    if (r.pile) {
      r.pile.removeFromParent();
      r.pile.geometry.dispose();
      r.pile = null;
    }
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
      if (this.time - h.t > HEAL_AFTER) {
        this.hp.delete(i);
        continue;
      }
      if (h.stage < 2) continue;
      h.smokeK -= dt;
      if (h.smokeK > 0) continue;
      h.smokeK = 0.35;
      const w = this.world;
      this.fx.burst(w.minX[i] + Math.random() * (w.maxX[i] - w.minX[i]), w.maxY[i], w.minZ[i] + Math.random() * (w.maxZ[i] - w.minZ[i]), 2, 1.5, 2.4, 1.8, 0x55524f, false, -1, 2);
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
    this.hp.clear();
    this._pending.length = 0;
  }

  // ------------------------------------------------------------------ per step
  update(dt, hero, frozen) {
    this.time += dt;
    if (this._pending.length) {
      const i = this._pending.shift(), remote = this._pending.shift();
      this.collapse(i, remote === 1);
    }
    if (this.ruins.length) this._updateRuins(dt, hero);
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
    const big = Math.min(3, 1 + r.R / 10);
    for (let k = 0; k < 6; k++) fx.burst(x + (Math.random() - 0.5) * r.w, y + Math.random() * Math.min(r.h, 14), z + (Math.random() - 0.5) * r.d, 14, 8 * big, 1.6, 2.2 * big, 0xa39d94, false, 4, 3);
    fx.burst(x, y + 1, z, 40, 18 * big, 0.9, 0.4, r.color, false, 14, 6);
    fx.burst(x, y + 1, z, 24, 14, 0.5, 0.2, 0xffe2a0, true);
    fx.ring(x, y, z, 1, r.R + 14, 0.7, 0xc9c2b6, 3, 1.5);
    fx.ring(x, y + 0.3, z, 1, r.R + 9, 0.5, 0x8a3cff, 2, 2);
    this.shake?.add(Math.min(1, 0.5 + r.R * 0.03));
    this.combat.hitSphere(x, y + 1, z, r.R + 6, 70, SMASH);
    // chunks of rubble tumble out
    const n = Math.min(8, 3 + Math.round(r.R / 3));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + Math.random() * 0.5;
      const rx = x + Math.cos(a) * r.R * 0.4, rz = z + Math.sin(a) * r.R * 0.4;
      const rec = this.dynamics.place('rubble', rx, y + 1 + Math.random() * 3, rz, a, r.color);
      const sp = 7 + Math.random() * 7;
      this.dynamics.launch(rec, Math.cos(a) * sp, 5 + Math.random() * 6, Math.sin(a) * sp);
      rec.hurtT = 1.2;
    }
  }

  /** Someone standing where it will reappear? Wait a moment. */
  _occupied(r, hero) {
    const p = hero.ctrl.pos;
    return p.x > r.x0 - 1 && p.x < r.x1 + 1 && p.z > r.z0 - 1 && p.z < r.z1 + 1 && p.y < r.y1 + 1 && p.y > r.y0 - 3;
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
    r.group.removeFromParent();
    r.body.geometry.dispose();
    const k = this.list.indexOf(r);
    if (k >= 0) this.list.splice(k, 1);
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
      pos.clearUpdateRanges();
      pos.addUpdateRange(lo * 3, (hi - lo + 1) * 3);
      pos.needsUpdate = true;
      saved.push({ pos, ids, vals, lo, hi });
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
      saved.push({ pos, ids, vals, lo, hi });
    });
    return saved;
  }

  /**
   * Move a collapsing building's triangles: sunk by s, leaning (lean per metre of
   * height, along r.lx/r.lz) and jiggled. hide = tuck them away underground for good.
   */
  _sink(r, s, lean, jx, jz, hide = false) {
    const y0 = r.y0;
    for (const sv of r.saved) {
      const a = sv.pos.array, ids = sv.ids, vals = sv.vals;
      for (let k = 0; k < ids.length; k++) {
        const p = ids[k] * 3;
        if (hide) {
          a[p] = r.cx; a[p + 1] = -80; a[p + 2] = r.cz;
          continue;
        }
        const up = vals[k * 3 + 1] - y0;
        a[p] = vals[k * 3] + up * lean * r.lx + jx;
        a[p + 1] = vals[k * 3 + 1] - s;
        a[p + 2] = vals[k * 3 + 2] + up * lean * r.lz + jz;
      }
      sv.pos.clearUpdateRanges();
      sv.pos.addUpdateRange(sv.lo * 3, (sv.hi - sv.lo + 1) * 3);
      sv.pos.needsUpdate = true;
    }
  }

  _restore(saved) {
    for (const s of saved) {
      const a = s.pos.array;
      for (let k = 0; k < s.ids.length; k++) {
        const p = s.ids[k] * 3;
        a[p] = s.vals[k * 3]; a[p + 1] = s.vals[k * 3 + 1]; a[p + 2] = s.vals[k * 3 + 2];
      }
      s.pos.clearUpdateRanges();
      s.pos.addUpdateRange(s.lo * 3, (s.hi - s.lo + 1) * 3);
      s.pos.needsUpdate = true;
    }
  }
}

