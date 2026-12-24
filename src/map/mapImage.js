// Top-down picture of Novaport for the minimap and the full-screen map, drawn once
// from the real collision boxes (so every building is where it really is), the road
// list and the district palettes. Unexplored districts are covered in comic fog.
// Redrawn only when something is revealed (mapState.v changes), never per frame.
import { DISTRICTS, districtAt, CITY_HALF, SEA_EDGE, PLACES } from '../world/map.js';
import { MARKET } from '../world/districts/market.js';
import { FLAG_SOLID } from '../physics/staticCollide.js';

const CELL = 16;
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

function shade(n, k) {
  const r = Math.min(255, Math.round(((n >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * k));
  const b = Math.min(255, Math.round((n & 255) * k));
  return `rgb(${r},${g},${b})`;
}

/** World (x, z) -> map pixel for a picture `size` pixels across. */
export const toMap = (v, size) => ((v + CITY_HALF) / (CITY_HALF * 2)) * size;

// cheap repeatable "random" for a world position (same picture every time)
const hash = (x, z) => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** A small repeating tile of comic halftone dots, used as a fill pattern. */
function dotPattern(ctx, tilePx, color, r) {
  const n = Math.max(4, Math.round(tilePx));
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = color;
  const rr = Math.max(0.6, r * n);
  g.beginPath();
  g.arc(n * 0.25, n * 0.25, rr, 0, Math.PI * 2);
  g.arc(n * 0.75, n * 0.75, rr, 0, Math.PI * 2);
  g.fill();
  return ctx.createPattern(c, 'repeat');
}

/**
 * Draw the city into ctx (size x size).
 * @param {object} o { world (StaticWorld), builder (CityBuilder|null), explored (Set), detail (bool) }
 */
export function drawCity(ctx, size, { world, builder, explored, detail = true }) {
  const S = size / (CITY_HALF * 2);
  const X = (x) => (x + CITY_HALF) * S;
  const N = (CITY_HALF * 2) / CELL;
  const cellD = new Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cellD[j * N + i] = districtAt(-CITY_HALF + i * CELL + CELL / 2, -CITY_HALF + j * CELL + CELL / 2);
  const dAt = (i, j) => (i < 0 || j < 0 || i >= N || j >= N ? null : cellD[j * N + i]);
  const cs = CELL * S + 0.6;
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.lineJoin = 'round';

  // ---- the bay: deep water out west, lighter near the quay, with wave marks
  const seaX = X(SEA_EDGE);
  const sea = ctx.createLinearGradient(0, 0, seaX, 0);
  sea.addColorStop(0, '#1f5590');
  sea.addColorStop(1, '#3d8fd1');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, seaX + 1, size);
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = Math.max(1, 1.6 * S);
  ctx.beginPath();
  for (let z = -CITY_HALF + 10; z < CITY_HALF; z += 22) {
    for (let x = -CITY_HALF + 8; x < SEA_EDGE - 14; x += 26) {
      const h = hash(x, z);
      if (h > 0.55) continue;
      const cx = X(x + h * 14), cz = X(z + hash(z, x) * 10), w = (5 + h * 6) * S;
      ctx.moveTo(cx - w, cz);
      ctx.quadraticCurveTo(cx - w / 2, cz - w * 0.55, cx, cz);
      ctx.quadraticCurveTo(cx + w / 2, cz - w * 0.55, cx + w, cz);
    }
  }
  ctx.stroke();
  // foam along the quay
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(seaX - 3 * S, 0, Math.max(1, 1.5 * S), size);

  // ---- ground by district, with a faint halftone so it reads as print, not flat colour
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const d = cellD[j * N + i];
      if (d === 'sea') continue;
      ctx.fillStyle = shade(DISTRICTS[d].palette.ground, 1.12);
      ctx.fillRect(X(-CITY_HALF + i * CELL), X(-CITY_HALF + j * CELL), cs, cs);
    }
  }
  ctx.fillStyle = dotPattern(ctx, 7 * S, 'rgba(17,16,24,0.10)', 0.12);
  ctx.fillRect(seaX, 0, size - seaX, size);

  // Market Square's paving
  ctx.fillStyle = '#e6d3ad';
  ctx.fillRect(X(MARKET.x0), X(MARKET.z0), (MARKET.x1 - MARKET.x0) * S, (MARKET.z1 - MARKET.z0) * S);

  // the lake in the park, with a sandy rim and ripples
  const l = PLACES.lake;
  ctx.fillStyle = '#e8d9a0';
  ctx.beginPath();
  ctx.ellipse(X(l.x), X(l.z), 70 * S, 52 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4fa3e0';
  ctx.strokeStyle = '#111018';
  ctx.lineWidth = Math.max(1, 1.2 * S);
  ctx.beginPath();
  ctx.ellipse(X(l.x), X(l.z), 66 * S, 48 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  if (detail) ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.ellipse(X(l.x - 12), X(l.z - 8), 30 * S, 18 * S, 0, Math.PI * 1.1, Math.PI * 1.7);
  ctx.stroke();

  // ---- park trees (drawn before the roads and buildings, which cover any in the way)
  const inLake = (x, z) => ((x - l.x) / 74) ** 2 + ((z - l.z) / 56) ** 2 < 1;
  const trees = [];
  for (let z = -CITY_HALF; z < CITY_HALF; z += 9) {
    for (let x = SEA_EDGE; x < CITY_HALF; x += 9) {
      const d = districtAt(x, z);
      const h = hash(x, z);
      if (d === 'park' ? h > 0.42 : d === 'outskirts' ? h > 0.05 : true) continue;
      const tx = x + hash(z, x) * 7, tz = z + hash(x + 1, z) * 7;
      if (d === 'park' && inLake(tx, tz)) continue;
      trees.push(tx, tz, 2.6 + h * 3);
    }
  }
  ctx.fillStyle = 'rgba(17,16,24,0.25)';
  ctx.beginPath();
  for (let i = 0; i < trees.length; i += 3) { ctx.moveTo(X(trees[i] + 1.2) + trees[i + 2] * S, X(trees[i + 1] + 1.2)); ctx.arc(X(trees[i] + 1.2), X(trees[i + 1] + 1.2), trees[i + 2] * S, 0, Math.PI * 2); }
  ctx.fill();
  ctx.fillStyle = '#3e9a3c';
  ctx.strokeStyle = '#1d3d1c';
  ctx.lineWidth = Math.max(0.8, 0.7 * S);
  ctx.beginPath();
  for (let i = 0; i < trees.length; i += 3) { ctx.moveTo(X(trees[i]) + trees[i + 2] * S, X(trees[i + 1])); ctx.arc(X(trees[i]), X(trees[i + 1]), trees[i + 2] * S, 0, Math.PI * 2); }
  ctx.fill();
  if (detail) ctx.stroke();
  ctx.fillStyle = 'rgba(190,240,140,0.55)';
  ctx.beginPath();
  for (let i = 0; i < trees.length; i += 3) { const r = trees[i + 2] * 0.4 * S; ctx.moveTo(X(trees[i] - trees[i + 2] * 0.3) + r, X(trees[i + 1] - trees[i + 2] * 0.3)); ctx.arc(X(trees[i] - trees[i + 2] * 0.3), X(trees[i + 1] - trees[i + 2] * 0.3), r, 0, Math.PI * 2); }
  ctx.fill();

  // ---- roads: asphalt, then dashed centre lines
  if (builder && builder.mapRoads) {
    const R = builder.mapRoads;
    ctx.fillStyle = '#383b44';
    for (let i = 0; i < R.length; i += 4) {
      const x0 = Math.min(R[i], R[i + 2]), x1 = Math.max(R[i], R[i + 2]);
      const z0 = Math.min(R[i + 1], R[i + 3]), z1 = Math.max(R[i + 1], R[i + 3]);
      ctx.fillRect(X(x0), X(z0), Math.max(1, (x1 - x0) * S), Math.max(1, (z1 - z0) * S));
    }
    if (detail) {
      ctx.strokeStyle = 'rgba(244,214,92,0.75)';
      ctx.lineWidth = Math.max(1, 0.9 * S);
      ctx.setLineDash([4 * S, 4 * S]);
      ctx.beginPath();
      for (let i = 0; i < R.length; i += 4) {
        const x0 = Math.min(R[i], R[i + 2]), x1 = Math.max(R[i], R[i + 2]);
        const z0 = Math.min(R[i + 1], R[i + 3]), z1 = Math.max(R[i + 1], R[i + 3]);
        if (x1 - x0 >= z1 - z0) { ctx.moveTo(X(x0), X((z0 + z1) / 2)); ctx.lineTo(X(x1), X((z0 + z1) / 2)); }
        else { ctx.moveTo(X((x0 + x1) / 2), X(z0)); ctx.lineTo(X((x0 + x1) / 2), X(z1)); }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ---- buildings (low first, so a tower's shadow falls across the roofs beside it)
  const n = world.count;
  const order = [];
  for (let i = 0; i < n; i++) {
    if (!(world.flags[i] & FLAG_SOLID)) continue;
    const top = world.maxY[i];
    const w = world.maxX[i] - world.minX[i], d = world.maxZ[i] - world.minZ[i];
    if (w > 400 || d > 400) continue; // quay wall and other huge slabs
    if (top <= 0.5 && world.minX[i] > SEA_EDGE) continue; // flat plazas
    if (top - Math.max(0, world.minY[i]) < 0.4 && top > 0.5) continue; // thin ledges
    if (w * d < 2.5) continue; // posts and poles
    order.push(i);
  }
  order.sort((a, b) => world.maxY[a] - world.maxY[b]);
  const ink = Math.max(1, S * 1.4);
  for (const i of order) {
    const top = world.maxY[i];
    const info = builder?.boxInfo?.get(i);
    const k = 0.78 + Math.min(0.42, top / 240);
    const base = top <= 0.5 ? 0x8b6a4a : info && info.color != null ? (info.roof ?? info.color) : 0x9a958c;
    const x = X(world.minX[i]), z = X(world.minZ[i]);
    const w = (world.maxX[i] - world.minX[i]) * S, d = (world.maxZ[i] - world.minZ[i]) * S;
    // drop shadow, longer for taller buildings (light from the top left)
    if (top > 1.5) {
      const o = Math.min(14, 1.5 + top / 9) * S;
      ctx.fillStyle = 'rgba(17,16,24,0.32)';
      ctx.beginPath();
      ctx.moveTo(x + w, z);
      ctx.lineTo(x + w + o, z + o);
      ctx.lineTo(x + w + o, z + d + o);
      ctx.lineTo(x + o, z + d + o);
      ctx.lineTo(x, z + d);
      ctx.lineTo(x + w, z + d);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = shade(base, k);
    ctx.fillRect(x, z, w, d);
    if (detail && w > 4 && d > 4) {
      // lit top and left edges, darker bottom and right: a bevelled roof
      const e = Math.max(1, Math.min(w, d) * 0.09);
      ctx.fillStyle = shade(base, k * 1.22);
      ctx.fillRect(x, z, w, e);
      ctx.fillRect(x, z, e, d);
      ctx.fillStyle = shade(base, k * 0.72);
      ctx.fillRect(x, z + d - e, w, e);
      ctx.fillRect(x + w - e, z, e, d);
      // a rooftop unit on the bigger roofs
      if (w > 14 && d > 14 && top > 6) {
        const h = hash(world.minX[i], world.minZ[i]);
        const uw = w * (0.18 + h * 0.14), ud = d * (0.18 + hash(world.minZ[i], world.minX[i]) * 0.14);
        const ux = x + e * 2 + (w - uw - e * 4) * h, uz = z + e * 2 + (d - ud - e * 4) * (1 - h);
        ctx.fillStyle = shade(base, k * 0.62);
        ctx.fillRect(ux, uz, uw, ud);
        ctx.fillStyle = shade(base, k * 1.1);
        ctx.fillRect(ux, uz, uw, Math.max(1, ud * 0.25));
      }
      ctx.lineWidth = ink;
      ctx.strokeStyle = '#111018';
      ctx.strokeRect(x, z, w, d);
    }
  }

  // ---- district borders: a dashed line where one district meets another
  if (detail) {
    const seg = new Path2D();
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = cellD[j * N + i];
        if (a === 'sea') continue;
        const r = dAt(i + 1, j), b = dAt(i, j + 1);
        const x1 = X(-CITY_HALF + (i + 1) * CELL), z1 = X(-CITY_HALF + (j + 1) * CELL);
        if (r && r !== 'sea' && r !== a) { seg.moveTo(x1, z1 - CELL * S); seg.lineTo(x1, z1); }
        if (b && b !== 'sea' && b !== a) { seg.moveTo(x1 - CELL * S, z1); seg.lineTo(x1, z1); }
      }
    }
    ctx.setLineDash([5 * S, 3.5 * S]);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(17,16,24,0.7)';
    ctx.lineWidth = Math.max(2, 3.2 * S);
    ctx.stroke(seg);
    ctx.strokeStyle = 'rgba(255,248,230,0.95)';
    ctx.lineWidth = Math.max(1, 1.6 * S);
    ctx.stroke(seg);
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
  }

  // ---- fog of war: storm clouds with billowing, inked edges
  if (explored) {
    const fogged = (i, j) => { const d = dAt(i, j); return d && d !== 'sea' && !explored.has(d); };
    const open = (i, j) => { const d = dAt(i, j); return d && d !== 'sea' && explored.has(d); };
    const cells = new Path2D(), puffs = new Path2D();
    let any = false;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!fogged(i, j)) continue;
        any = true;
        const x = X(-CITY_HALF + i * CELL), z = X(-CITY_HALF + j * CELL);
        cells.rect(x, z, cs, cs);
        if (open(i - 1, j) || open(i + 1, j) || open(i, j - 1) || open(i, j + 1)) {
          const r = (13 + hash(i, j) * 9) * S, cx = x + CELL * S / 2, cz = z + CELL * S / 2;
          puffs.moveTo(cx + r, cz);
          puffs.arc(cx, cz, r, 0, Math.PI * 2);
        }
      }
    }
    if (any) {
      ctx.strokeStyle = '#0c0b19';
      ctx.lineWidth = Math.max(2, 3 * S);
      ctx.stroke(puffs);
      const fog = '#1e1c3c';
      ctx.fillStyle = fog;
      ctx.fill(cells);
      ctx.fill(puffs);
      // lighter cloud shapes inside the fog
      const clouds = new Path2D();
      for (let j = 0; j < N; j += 3) {
        for (let i = 0; i < N; i += 3) {
          if (!fogged(i, j) || hash(i * 7, j * 3) > 0.35) continue;
          const cx = X(-CITY_HALF + i * CELL), cz = X(-CITY_HALF + j * CELL);
          for (let k = 0; k < 3; k++) {
            const r = (14 + hash(i + k, j) * 14) * S, ox = (k - 1) * r * 0.9;
            clouds.moveTo(cx + ox + r, cz);
            clouds.arc(cx + ox, cz + (k === 1 ? -r * 0.35 : 0), r, 0, Math.PI * 2);
          }
        }
      }
      ctx.save();
      ctx.clip(cells);
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fill(clouds);
      ctx.restore();
      ctx.fillStyle = dotPattern(ctx, 9 * S, 'rgba(255,255,255,0.09)', 0.09);
      ctx.fill(cells);
      ctx.fill(puffs);
    }
  }
  ctx.restore();
}

export const districtColor = (d) => hex(DISTRICTS[d].palette.accent);
