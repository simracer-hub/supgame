// Top-down picture of Novaport for the minimap and the full-screen map, drawn once
// from the real collision boxes (so every building is where it really is), the road
// list and the district palettes. Unexplored districts are covered in comic fog.
// Redrawn only when something is revealed (mapState.v changes), never per frame.
import { DISTRICTS, districtAt, CITY_HALF, SEA_EDGE, PLACES } from '../world/map.js';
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

/**
 * Draw the city into ctx (size x size).
 * @param {object} o { world (StaticWorld), builder (CityBuilder|null), explored (Set), detail (bool) }
 */
export function drawCity(ctx, size, { world, builder, explored, detail = true }) {
  const S = size / (CITY_HALF * 2);
  const X = (x) => (x + CITY_HALF) * S;
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  // ---- ground by district
  for (let z = -CITY_HALF; z < CITY_HALF; z += CELL) {
    for (let x = -CITY_HALF; x < CITY_HALF; x += CELL) {
      const d = districtAt(x + CELL / 2, z + CELL / 2);
      ctx.fillStyle = d === 'sea' ? '#2e6fb0' : shade(DISTRICTS[d].palette.ground, 1.12);
      ctx.fillRect(X(x), X(z), CELL * S + 0.6, CELL * S + 0.6);
    }
  }
  // the lake in the park
  const l = PLACES.lake;
  ctx.fillStyle = '#4fa3e0';
  ctx.beginPath();
  ctx.ellipse(X(l.x), X(l.z), 66 * S, 48 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  // ---- roads
  if (builder && builder.mapRoads) {
    const R = builder.mapRoads;
    ctx.fillStyle = '#3d4048';
    for (let i = 0; i < R.length; i += 4) {
      const x0 = Math.min(R[i], R[i + 2]), x1 = Math.max(R[i], R[i + 2]);
      const z0 = Math.min(R[i + 1], R[i + 3]), z1 = Math.max(R[i + 1], R[i + 3]);
      ctx.fillRect(X(x0), X(z0), Math.max(1, (x1 - x0) * S), Math.max(1, (z1 - z0) * S));
    }
  }
  // ---- buildings (low first so towers sit on top), coloured like their facades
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
  ctx.lineWidth = Math.max(1, S * 1.4);
  ctx.strokeStyle = '#111018';
  for (const i of order) {
    const top = world.maxY[i];
    const info = builder?.boxInfo?.get(i);
    let col;
    if (top <= 0.5) col = '#8b6a4a'; // piers
    else if (info && info.color != null) col = shade(info.roof ?? info.color, 0.75 + Math.min(0.45, top / 260));
    else col = shade(0x9a958c, 0.75 + Math.min(0.45, top / 260));
    const x = X(world.minX[i]), z = X(world.minZ[i]);
    const w = (world.maxX[i] - world.minX[i]) * S, d = (world.maxZ[i] - world.minZ[i]) * S;
    ctx.fillStyle = col;
    ctx.fillRect(x, z, w, d);
    if (detail && w > 3 && d > 3) ctx.strokeRect(x, z, w, d);
    // tall towers get a little drop shadow (reads as height)
    if (detail && top > 40) {
      ctx.fillStyle = 'rgba(17,16,24,0.25)';
      ctx.fillRect(x + w, z + 2, 2, d);
      ctx.fillRect(x + 2, z + d, w, 2);
    }
  }
  // ---- fog of war
  if (explored) {
    for (let z = -CITY_HALF; z < CITY_HALF; z += CELL) {
      for (let x = -CITY_HALF; x < CITY_HALF; x += CELL) {
        const d = districtAt(x + CELL / 2, z + CELL / 2);
        if (d === 'sea' || explored.has(d)) continue;
        ctx.fillStyle = '#1b1a33';
        ctx.fillRect(X(x), X(z), CELL * S + 0.6, CELL * S + 0.6);
      }
    }
    // comic dots over the fog
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    const step = Math.max(4, Math.round(10 * S * 2));
    for (let py = 0; py < size; py += step) {
      for (let px = (py / step) % 2 ? step / 2 : 0; px < size; px += step) {
        const wx = px / S - CITY_HALF, wz = py / S - CITY_HALF;
        const d = districtAt(wx, wz);
        if (d === 'sea' || explored.has(d)) continue;
        ctx.fillRect(px, py, 1.5, 1.5);
      }
    }
  }
  ctx.restore();
}

export const districtColor = (d) => hex(DISTRICTS[d].palette.accent);
