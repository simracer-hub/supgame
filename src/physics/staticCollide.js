// Static collision world for heroes, enemies and the camera.
//
// The city's solid geometry is represented as axis-aligned boxes (buildings, walls,
// containers, platforms) plus ramps (a box whose top slopes along one axis). Boxes live
// in flat typed arrays and a uniform grid, so queries are fast and allocation-free.
// Dynamic physics objects (cars, debris) are handled separately by Rapier.

export const RAMP_NONE = 0;
export const RAMP_PX = 1; // rises towards +x
export const RAMP_NX = 2; // rises towards -x
export const RAMP_PZ = 3; // rises towards +z
export const RAMP_NZ = 4; // rises towards -z

export const FLAG_SOLID = 1;
export const FLAG_CLIMBABLE = 2; // wall-runnable
export const FLAG_HAZARD = 4; // toxic pool etc. (trigger, not solid)
export const FLAG_WATER = 8;
export const FLAG_NOCAMERA = 16; // camera ignores (thin props)
export const FLAG_PIECE = 32; // a wall or floor piece (addPiece): its slot is reused, so don't remember it

const MAX_RESULTS = 2048;

export class StaticWorld {
  constructor(capacity = 8192, cellSize = 24) {
    this.heaps = []; // height maps of rubble you can climb (see world/debris.js)
    this.cap = capacity;
    this.cell = cellSize;
    this.inv = 1 / cellSize;
    this.count = 0;
    this.minX = new Float32Array(capacity);
    this.minY = new Float32Array(capacity);
    this.minZ = new Float32Array(capacity);
    this.maxX = new Float32Array(capacity);
    this.maxY = new Float32Array(capacity);
    this.maxZ = new Float32Array(capacity);
    this.ramp = new Uint8Array(capacity);
    this.flags = new Uint8Array(capacity);
    this.enabled = new Uint8Array(capacity); // destructible pieces can be switched off
    this.stamp = new Uint32Array(capacity);
    this.queryId = 1;
    this.cells = new Map(); // key -> number[] (built at load time only)
    this.results = new Int32Array(MAX_RESULTS);
    this.resultCount = 0;
    this.groundY = 0; // flat ground level
    this.seaX = -Infinity; // west of this x the "ground" is the sea floor
    this.seaFloor = 0;
    this.spare = []; // box slots free again (addPiece / removePiece)
    this.hitIndex = -1; // box hit by the last raycast (-1 = ground / nothing)
  }

  // Keys stay well inside V8/JSC's small-integer range so Map lookups never box numbers
  // (a boxed key would allocate on every query). Supports +-2048 cells each way.
  _key(cx, cz) {
    return ((cx + 2048) << 12) | (cz + 2048);
  }

  /** Add an axis-aligned box. Returns its index. Load-time only. */
  addBox(minX, minY, minZ, maxX, maxY, maxZ, flags = FLAG_SOLID | FLAG_CLIMBABLE, ramp = RAMP_NONE) {
    if (this.count >= this.cap) throw new Error('StaticWorld capacity exceeded');
    const i = this.count++;
    this.minX[i] = minX; this.minY[i] = minY; this.minZ[i] = minZ;
    this.maxX[i] = maxX; this.maxY[i] = maxY; this.maxZ[i] = maxZ;
    this.flags[i] = flags;
    this.ramp[i] = ramp;
    this.enabled[i] = 1;
    const c0x = Math.floor(minX * this.inv), c1x = Math.floor(maxX * this.inv);
    const c0z = Math.floor(minZ * this.inv), c1z = Math.floor(maxZ * this.inv);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const k = this._key(cx, cz);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(i);
      }
    }
    return i;
  }

  /** A small box that can go again while playing (a wall or floor piece of a building with a hole in it). -1 = no room. */
  addPiece(minX, minY, minZ, maxX, maxY, maxZ) {
    const flags = FLAG_SOLID | FLAG_CLIMBABLE | FLAG_NOCAMERA | FLAG_PIECE;
    if (!this.spare.length) return this.count < this.cap ? this.addBox(minX, minY, minZ, maxX, maxY, maxZ, flags) : -1;
    // reuse a slot: put it at the end just long enough for addBox to fill it in
    const i = this.spare.pop(), n = this.count;
    this.count = i;
    this.addBox(minX, minY, minZ, maxX, maxY, maxZ, flags);
    this.count = n;
    return i;
  }

  removePiece(i) {
    this.enabled[i] = 0;
    const c0x = Math.floor(this.minX[i] * this.inv), c1x = Math.floor(this.maxX[i] * this.inv);
    const c0z = Math.floor(this.minZ[i] * this.inv), c1z = Math.floor(this.maxZ[i] * this.inv);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = this.cells.get(this._key(cx, cz));
        const k = list ? list.lastIndexOf(i) : -1;
        if (k >= 0) list.splice(k, 1);
      }
    }
    this.spare.push(i);
  }

  addRamp(minX, minY, minZ, maxX, maxY, maxZ, dir, flags = FLAG_SOLID) {
    return this.addBox(minX, minY, minZ, maxX, maxY, maxZ, flags, dir);
  }

  setEnabled(i, on) {
    this.enabled[i] = on ? 1 : 0;
  }

  /** Collect enabled boxes overlapping an XZ rectangle into this.results. */
  queryXZ(minX, minZ, maxX, maxZ) {
    const q = ++this.queryId;
    let n = 0;
    const c0x = Math.floor(minX * this.inv), c1x = Math.floor(maxX * this.inv);
    const c0z = Math.floor(minZ * this.inv), c1z = Math.floor(maxZ * this.inv);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = this.cells.get(this._key(cx, cz));
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const i = list[j];
          if (this.stamp[i] === q || !this.enabled[i]) continue;
          this.stamp[i] = q;
          if (this.maxX[i] < minX || this.minX[i] > maxX || this.maxZ[i] < minZ || this.minZ[i] > maxZ) continue;
          if (n < MAX_RESULTS) this.results[n++] = i;
        }
      }
    }
    this.resultCount = n;
    return n;
  }

  /** Top surface height of box i at (x, z) (ramps slope; boxes are flat). */
  topAt(i, x, z) {
    const r = this.ramp[i];
    if (r === RAMP_NONE) return this.maxY[i];
    let t;
    if (r === RAMP_PX) t = (x - this.minX[i]) / (this.maxX[i] - this.minX[i]);
    else if (r === RAMP_NX) t = (this.maxX[i] - x) / (this.maxX[i] - this.minX[i]);
    else if (r === RAMP_PZ) t = (z - this.minZ[i]) / (this.maxZ[i] - this.minZ[i]);
    else t = (this.maxZ[i] - z) / (this.maxZ[i] - this.minZ[i]);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return this.minY[i] + (this.maxY[i] - this.minY[i]) * t;
  }

  /**
   * Highest walkable surface under (x, z) at or below `maxY`, considering a footprint
   * of radius r. Returns -Infinity if nothing (falls to ground plane handled by caller).
   */
  groundHeight(x, z, r, maxY) {
    let best = x < this.seaX ? this.seaFloor : this.groundY;
    const n = this.queryXZ(x - r, z - r, x + r, z + r);
    for (let k = 0; k < n; k++) {
      const i = this.results[k];
      if (!(this.flags[i] & FLAG_SOLID)) continue;
      // footprint must overlap the box
      const cx = x < this.minX[i] ? this.minX[i] : x > this.maxX[i] ? this.maxX[i] : x;
      const cz = z < this.minZ[i] ? this.minZ[i] : z > this.maxZ[i] ? this.maxZ[i] : z;
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz > r * r) continue;
      const top = this.topAt(i, cx, cz);
      if (top <= maxY && top > best) best = top;
    }
    if (this.heaps.length) {
      // rubble: from inside a heap you are lifted out of it bit by bit
      const h = this.heapAt(x, z);
      const top = h <= maxY ? h : maxY - 0.9;
      if (top > best) best = top;
    }
    return best;
  }

  /** Top of the rubble at (x, z), or -Infinity where there is none. */
  heapAt(x, z) {
    let best = -Infinity;
    for (let i = 0; i < this.heaps.length; i++) {
      const g = this.heaps[i];
      const u = (x - g.x0) / g.cell, v = (z - g.z0) / g.cell;
      const a = Math.floor(u), b = Math.floor(v);
      if (a < 0 || b < 0 || a >= g.nx - 1 || b >= g.nz - 1) continue;
      const k = b * g.nx + a, fu = u - a, fv = v - b, H = g.h;
      const y = (H[k] * (1 - fu) + H[k + 1] * fu) * (1 - fv) + (H[k + g.nx] * (1 - fu) + H[k + g.nx + 1] * fu) * fv;
      if (y > 0.15 && g.y0 + y > best) best = g.y0 + y;
    }
    return best;
  }

  /** Lowest ceiling above y (bottom of a box overlapping the footprint). */
  ceilingHeight(x, z, r, y) {
    let best = Infinity;
    const n = this.queryXZ(x - r, z - r, x + r, z + r);
    for (let k = 0; k < n; k++) {
      const i = this.results[k];
      if (!(this.flags[i] & FLAG_SOLID) || this.ramp[i]) continue;
      const cx = x < this.minX[i] ? this.minX[i] : x > this.maxX[i] ? this.maxX[i] : x;
      const cz = z < this.minZ[i] ? this.minZ[i] : z > this.maxZ[i] ? this.maxZ[i] : z;
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz > r * r * 0.81) continue;
      const b = this.minY[i];
      if (b >= y - 0.01 && b < best) best = b;
    }
    return best;
  }

  /**
   * Push a vertical cylinder (feet at y, height h, radius r) out of walls in XZ.
   * Boxes whose top is within `step` of the feet are ignored (they are stepped onto).
   * Writes the push into out {x, z, nx, nz, hit, climbable}. Returns true if pushed.
   * only: (i) => does box i count? (a titan is only stopped by some things)
   */
  pushOut(pos, r, h, step, out, only = null) {
    out.hit = false;
    out.climbable = false;
    out.nx = 0;
    out.nz = 0;
    const n = this.queryXZ(pos.x - r, pos.z - r, pos.x + r, pos.z + r);
    for (let k = 0; k < n; k++) {
      const i = this.results[k];
      if (!(this.flags[i] & FLAG_SOLID)) continue;
      if (this.ramp[i]) {
        // A ramp only blocks from its sides/back if we're well below its surface there.
        const cx = pos.x < this.minX[i] ? this.minX[i] : pos.x > this.maxX[i] ? this.maxX[i] : pos.x;
        const cz = pos.z < this.minZ[i] ? this.minZ[i] : pos.z > this.maxZ[i] ? this.maxZ[i] : pos.z;
        if (this.topAt(i, cx, cz) <= pos.y + step) continue;
      } else if (this.maxY[i] <= pos.y + step) continue;
      if (this.minY[i] >= pos.y + h) continue; // above our head
      if (only && !only(i)) continue;
      const minX = this.minX[i], maxX = this.maxX[i], minZ = this.minZ[i], maxZ = this.maxZ[i];
      const cx = pos.x < minX ? minX : pos.x > maxX ? maxX : pos.x;
      const cz = pos.z < minZ ? minZ : pos.z > maxZ ? maxZ : pos.z;
      let dx = pos.x - cx;
      let dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      let nx, nz, pen;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nx = dx / d;
        nz = dz / d;
        pen = r - d;
      } else {
        // Centre inside the box: push out along the shallowest axis.
        const l = pos.x - minX, rr = maxX - pos.x, b = pos.z - minZ, f = maxZ - pos.z;
        const m = Math.min(l, rr, b, f);
        if (m === l) { nx = -1; nz = 0; pen = l + r; }
        else if (m === rr) { nx = 1; nz = 0; pen = rr + r; }
        else if (m === b) { nx = 0; nz = -1; pen = b + r; }
        else { nx = 0; nz = 1; pen = f + r; }
      }
      pos.x += nx * pen;
      pos.z += nz * pen;
      out.hit = true;
      out.nx += nx;
      out.nz += nz;
      if (this.flags[i] & FLAG_CLIMBABLE) out.climbable = true;
    }
    if (out.hit) {
      const l = Math.hypot(out.nx, out.nz) || 1;
      out.nx /= l;
      out.nz /= l;
    }
    return out.hit;
  }

  /**
   * Ray (or fat ray, radius r) vs boxes. Returns distance to first hit, or maxDist.
   * Used for camera collision, aiming and the ground under a tap.
   * ignoreFlags: boxes with any of these flags are skipped.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxDist, r = 0, ignoreFlags = 0) {
    const ex = ox + dx * maxDist, ez = oz + dz * maxDist;
    const n = this.queryXZ(Math.min(ox, ex) - r, Math.min(oz, ez) - r, Math.max(ox, ex) + r, Math.max(oz, ez) + r);
    let best = maxDist;
    this.hitIndex = -1;
    const idx = dx !== 0 ? 1 / dx : Infinity;
    const idy = dy !== 0 ? 1 / dy : Infinity;
    const idz = dz !== 0 ? 1 / dz : Infinity;
    for (let k = 0; k < n; k++) {
      const i = this.results[k];
      if (!(this.flags[i] & FLAG_SOLID) || (this.flags[i] & ignoreFlags)) continue;
      // Slab test against the box expanded by r (ramps approximated by their bounds).
      let t1 = (this.minX[i] - r - ox) * idx, t2 = (this.maxX[i] + r - ox) * idx;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
      t1 = (this.minY[i] - r - oy) * idy; t2 = (this.maxY[i] + r - oy) * idy;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (this.minZ[i] - r - oz) * idz; t2 = (this.maxZ[i] + r - oz) * idz;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      // Skip boxes we start inside (e.g. focus point hugging a wall) so the ray can escape.
      if (tmax < 0 || tmin > tmax || tmin < 0) continue;
      if (tmin < best) {
        best = tmin;
        this.hitIndex = i;
      }
    }
    // ground plane
    if (dy < 0) {
      const tg = (this.groundY + r - oy) / dy;
      if (tg >= 0 && tg < best) {
        best = tg;
        this.hitIndex = -1;
      }
    }
    return best;
  }
}
