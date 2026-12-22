// Liftable buildings (Eclipse's GRAVITY GRIP). A city building is part of its chunk's
// merged meshes, so lifting one hides its triangles in place (moved underground,
// remembered for later), switches its collision boxes off, and swaps in a stand-alone
// mesh that floats in the grip. Thrown, it flies on a simple arc until it hits the
// ground or another building, then smashes into dust and rubble. About 30 seconds
// later it rebuilds where it stood.
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, AdditiveBlending, Quaternion, Euler } from 'three';
import { liftGeometry, cityMaterials } from './cityBuilder.js';
import { FLAG_SOLID } from '../physics/staticCollide.js';

const HELD = 1, FLYING = 2, DOWN = 3;
const MAX_LIFTED = 3;
const REBUILD = 30;
const SMASH = { kb: 16, up: 9, pop: 'SMASH!' };
const RAM = { kb: 14, up: 6, pop: 'CRASH!' };
const RAM_AREA = { kb: 14, up: 6 };
const _e = new Euler();
const _q = new Quaternion();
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
    // everything standing on its footprint goes with it (rooftop huts, tanks, signs),
    // and anything stuck to its sides off the ground (canopies, balconies, signs)
    const boxes = [];
    const A = 1.6;
    const n = w.queryXZ(x0 - A, z0 - A, x1 + A, z1 + A);
    for (let k = 0; k < n; k++) {
      const j = w.results[k];
      const onTop = w.minX[j] >= x0 - 0.1 && w.maxX[j] <= x1 + 0.1 && w.minZ[j] >= z0 - 0.1 && w.maxZ[j] <= z1 + 0.1 && w.minY[j] >= y0 - 0.1;
      const stuck = w.minY[j] > y0 + 0.8 && w.maxY[j] <= y1 + 1 && w.maxX[j] > x0 - 0.2 && w.minX[j] < x1 + 0.2 && w.maxZ[j] > z0 - 0.2 && w.minZ[j] < z1 + 0.2 &&
        w.maxX[j] - w.minX[j] <= (x1 - x0) + 2 * A && w.maxZ[j] - w.minZ[j] <= (z1 - z0) + 2 * A;
      if (onTop || stuck) boxes.push(j);
    }
    for (const j of boxes) {
      w.setEnabled(j, false);
      this.physics.setStatic(j, false);
    }
    // triangle-hiding volumes: the footprint (open upwards) plus each stuck-on piece
    const vols = [x0, y0, z0, x1, 1e9, z1];
    for (const j of boxes) if (w.minY[j] > y0 + 0.8) vols.push(w.minX[j], w.minY[j], w.minZ[j], w.maxX[j], w.maxY[j], w.maxZ[j]);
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
  }

  // ------------------------------------------------------------------ per step
  update(dt, hero, frozen) {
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

