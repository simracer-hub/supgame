// Breaks a building into jagged pieces that fit together exactly: wall panels all the way
// round, a floor every storey or so, and the roof. Whole, the pieces look just like the
// building they replace (same bricks, same windows); apart, each one is a solid slab with
// broken edges. Pure geometry: Debris moves the pieces.
import { BufferGeometry, BufferAttribute, Color } from 'three';
import { STYLES } from './cityBuilder.js';
import { atlasRect, ATLAS_SLOTS } from '../renderer/textures.js';

const _c = new Color();
export const EDGE = { brick: 0x9c5f48, office: 0xb4aea4, glass: 0xa9b0b8, industrial: 0x8c857b, plain: 0xa8a39a };
const INSIDE = [0xdccfb8, 0xc9d3cf, 0xd8c3b4, 0xcfcabb]; // plaster on the inside of the walls
const FLOOR = 0x9a8f80;
const V = 50, I = 96; // vertices and indices per piece (front fan, back fan, eight edges)

const hash = (a, b, c) => {
  const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return v - Math.floor(v) - 0.5;
};

/** How many pieces a part breaks into with cells of size s, and its grid. */
function grid(p, s) {
  const W = p.x1 - p.x0, H = p.y1 - p.y0, D = p.z1 - p.z0;
  const nx = Math.max(1, Math.round(W / s)), ny = Math.max(1, Math.round(H / s)), nz = Math.max(1, Math.round(D / s));
  const sx = Math.max(1, Math.round(nx / 1.5)), sz = Math.max(1, Math.round(nz / 1.5));
  const every = s < 5 ? 2 : s < 9 ? 2 : 3; // a floor every so many rows
  const levels = [];
  for (let r = every; r < ny; r += every) levels.push(r);
  levels.push(ny);
  return { W, H, D, nx, ny, nz, sx, sz, levels, n: 2 * (nx + nz) * ny + sx * sz * levels.length };
}

/**
 * parts: [{ x0, y0, z0, x1, y1, z1, style, color, roof }]; budget: most pieces wanted;
 * (ox, oy, oz): the point piece positions are measured from.
 * Returns { pieces, build(slotOf) } - build makes the mesh once each piece has its slot.
 */
export function fracture(parts, budget, seed, ox, oy, oz) {
  let s = 2.3, gs;
  for (;;) {
    gs = parts.map((p) => grid(p, s));
    if (gs.reduce((n, g) => n + g.n, 0) <= budget || s > 60) break;
    s *= 1.1;
  }
  const pieces = [];
  const polys = [];
  parts.forEach((p, pi) => {
    const g = gs[pi];
    const t = Math.min(1.1, 0.24 + s * 0.05, g.W * 0.2, g.D * 0.2);
    const st = STYLES[p.style];
    const rect = atlasRect(ATLAS_SLOTS[p.style]), plain = atlasRect(ATLAS_SLOTS.plain);
    const base = pieces.length;
    const ring = 2 * (g.nx + g.nz);
    // [origin, U axis, normal, length, columns, u direction, shade]
    const faces = [
      [p.x0, p.z1, 1, 0, 0, 1, g.W, g.nx, 1],
      [p.x1, p.z1, 0, -1, 1, 0, g.D, g.nz, 0.96],
      [p.x1, p.z0, -1, 0, 0, -1, g.W, g.nx, 0.92],
      [p.x0, p.z0, 0, 1, -1, 0, g.D, g.nz, 0.88],
    ];
    let col0 = 0;
    faces.forEach(([fx, fz, ux, uz, nx, nz, len, cols, shade], fi) => {
      const u0 = ux ? ux * fx : uz * fz;
      for (let j = 0; j < g.ny; j++) for (let i = 0; i < cols; i++) {
        const poly = cell(i, j, cols, g.ny, len, g.H, seed + fi * 13 + pi * 57);
        // a hair short of the corners and the roof edge, so overlapping faces don't flicker
        for (let k = 0; k < 16; k += 2) {
          poly[k] = Math.max(0.04, Math.min(len - 0.04, poly[k]));
          poly[k + 1] = Math.min(g.H - 0.04, poly[k + 1]);
        }
        const piece = add(poly, (a, b, n) => [fx + ux * a + nx * n, p.y0 + b, fz + uz * a + nz * n], t, nx, 0, nz);
        piece.wall = true;
        piece.row = j;
        piece.hold = j === 0;
        const c = col0 + i;
        piece.nb.push(base + j * ring + ((c + 1) % ring), base + j * ring + ((c + ring - 1) % ring));
        if (j) piece.nb.push(base + (j - 1) * ring + c);
        if (j < g.ny - 1) piece.nb.push(base + (j + 1) * ring + c);
        piece.at = base + j * ring + c;
        polys.push({
          poly, piece, t, U: [ux, 0, uz], W: [0, 1, 0], N: [nx, 0, nz], rect, plain,
          uv: (a, b) => [(u0 + a) / st.tileW, (p.y0 + b) / st.tileH], color: p.color, shade,
          edge: EDGE[p.style] || EDGE.plain, back: INSIDE[(j + pi) % 4],
        });
      }
      col0 += cols;
    });
    // walls were added face by face: put them in ring order, so neighbours can be looked up
    const walls = pieces.splice(base), wp = polys.splice(base);
    walls.forEach((w, k) => { pieces[w.at] = w; polys[w.at] = wp[k]; });
    // floors and roof
    g.levels.forEach((lv, li) => {
      const roof = lv === g.ny;
      const inset = roof ? 0.04 : t * 0.9;
      const w = g.W - inset * 2, d = g.D - inset * 2, y = p.y0 + (lv / g.ny) * g.H;
      const b0 = pieces.length;
      const rc = p.roof !== undefined ? p.roof : _c.setHex(p.color).lerp(new Color(0x6a6f7a), p.style === 'plain' ? 0 : 0.55).getHex();
      for (let j = 0; j < g.sz; j++) for (let i = 0; i < g.sx; i++) {
        const poly = cell(i, j, g.sx, g.sz, w, d, seed + 101 + li * 7 + pi * 57);
        const piece = add(poly, (a, b, n) => [p.x0 + inset + a, y + n, p.z1 - inset - b], t, 0, 1, 0);
        piece.row = lv;
        const link = (k) => { piece.nb.push(k); pieces[k].nb.push(b0 + j * g.sx + i); };
        if (i) piece.nb.push(b0 + j * g.sx + i - 1);
        if (i < g.sx - 1) piece.nb.push(b0 + j * g.sx + i + 1);
        if (j) piece.nb.push(b0 + (j - 1) * g.sx + i);
        if (j < g.sz - 1) piece.nb.push(b0 + (j + 1) * g.sx + i);
        const row = base + (lv - 1) * ring;
        const ci = Math.min(g.nx - 1, Math.floor(((i + 0.5) / g.sx) * g.nx)), cj = Math.min(g.nz - 1, Math.floor(((j + 0.5) / g.sz) * g.nz));
        if (j === 0) link(row + ci);
        if (i === g.sx - 1) link(row + g.nx + cj);
        if (j === g.sz - 1) link(row + g.nx + g.nz + g.nx - 1 - ci);
        if (i === 0) link(row + 2 * g.nx + g.nz + g.nz - 1 - cj);
        polys.push({
          poly, piece, t, U: [1, 0, 0], W: [0, 0, -1], N: [0, 1, 0], rect: plain, plain,
          uv: (a, b) => [(p.x0 + a) / 8, (p.z1 - b) / 8], color: roof ? rc : FLOOR, shade: 1,
          edge: EDGE.plain, back: 0xc9c2b4,
        });
      }
    });
  });

  function add(poly, at, t, nx, ny, nz) {
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let k = 0; k < 8; k++) { const a = poly[k * 2], b = poly[k * 2 + 1]; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; }
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
    const c = at(ca, cb, -t / 2);
    // solid box for the physics, a little inside the jagged outline so pieces don't start jammed
    const ha = Math.max(0.15, (a1 - a0) * 0.41), hb = Math.max(0.15, (b1 - b0) * 0.41), ht = Math.max(0.1, t * 0.45);
    const piece = {
      ca, cb, rx: c[0] - ox, ry: c[1] - oy, rz: c[2] - oz, nx, ny, nz,
      hx: ny ? ha : nx ? ht : ha, hy: ny ? ht : hb, hz: ny ? hb : nx ? ha : ht,
      nb: [], wall: false, hold: false, row: 0, at: 0,
    };
    pieces.push(piece);
    return piece;
  }

  const build = (slotOf) => {
    const n = polys.length;
    const pos = new Float32Array(n * V * 3), nor = new Float32Array(n * V * 3), col = new Float32Array(n * V * 3);
    const uv = new Float32Array(n * V * 2), atl = new Float32Array(n * V * 4), pid = new Float32Array(n * V);
    const idx = n * V > 65535 ? new Uint32Array(n * I) : new Uint16Array(n * I);
    let v = 0, q = 0;
    for (let k = 0; k < n; k++) {
      const { poly, piece, t, U, W, N, rect, plain, uv: fuv, color, shade, edge, back } = polys[k];
      const id = slotOf[k];
      let cr, cg, cb;
      const paint = (hex, m) => { _c.setHex(hex); cr = _c.r * m; cg = _c.g * m; cb = _c.b * m; };
      const vert = (a, b, d, nx, ny, nz, tu, tv, R) => {
        const o = v * 3, da = a - piece.ca, db = b - piece.cb;
        for (let e = 0; e < 3; e++) pos[o + e] = U[e] * da + W[e] * db + N[e] * d;
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        col[o] = cr; col[o + 1] = cg; col[o + 2] = cb;
        uv[v * 2] = tu; uv[v * 2 + 1] = tv;
        atl.set(R, v * 4);
        pid[v] = id;
        return v++;
      };
      // front (the wall you see) and back (the inside)
      paint(color, shade);
      let f = v;
      let w = fuv(piece.ca, piece.cb);
      vert(piece.ca, piece.cb, t / 2, N[0], N[1], N[2], w[0], w[1], rect);
      for (let e = 0; e < 8; e++) { w = fuv(poly[e * 2], poly[e * 2 + 1]); vert(poly[e * 2], poly[e * 2 + 1], t / 2, N[0], N[1], N[2], w[0], w[1], rect); }
      for (let e = 0; e < 8; e++) { idx[q++] = f; idx[q++] = f + 1 + e; idx[q++] = f + 1 + ((e + 1) % 8); }
      paint(back, 0.9);
      f = v;
      vert(piece.ca, piece.cb, -t / 2, -N[0], -N[1], -N[2], piece.ca / 8, piece.cb / 8, plain);
      for (let e = 0; e < 8; e++) vert(poly[e * 2], poly[e * 2 + 1], -t / 2, -N[0], -N[1], -N[2], poly[e * 2] / 8, poly[e * 2 + 1] / 8, plain);
      for (let e = 0; e < 8; e++) { idx[q++] = f; idx[q++] = f + 1 + ((e + 1) % 8); idx[q++] = f + 1 + e; }
      // broken edges
      for (let e = 0; e < 8; e++) {
        const a0 = poly[e * 2], b0 = poly[e * 2 + 1], a1 = poly[((e + 1) % 8) * 2], b1 = poly[((e + 1) % 8) * 2 + 1];
        const L = Math.hypot(a1 - a0, b1 - b0) || 1, na = (b1 - b0) / L, nb = -(a1 - a0) / L;
        const ex = U[0] * na + W[0] * nb, ey = U[1] * na + W[1] * nb, ez = U[2] * na + W[2] * nb;
        paint(edge, 0.82 + (e % 3) * 0.08);
        f = v;
        vert(a0, b0, t / 2, ex, ey, ez, 0, 0, plain);
        vert(a0, b0, -t / 2, ex, ey, ez, 0, t / 8, plain);
        vert(a1, b1, -t / 2, ex, ey, ez, L / 8, t / 8, plain);
        vert(a1, b1, t / 2, ex, ey, ez, L / 8, 0, plain);
        idx[q++] = f; idx[q++] = f + 1; idx[q++] = f + 2; idx[q++] = f; idx[q++] = f + 2; idx[q++] = f + 3;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('atlas', new BufferAttribute(atl, 4));
    g.setAttribute('piece', new BufferAttribute(pid, 1));
    g.setIndex(new BufferAttribute(idx, 1));
    return g;
  };
  return { pieces, build, size: s };
}

/** Outline of cell (i, j): eight points, counter-clockwise, shared exactly with its neighbours. */
function cell(i, j, ni, nj, w, h, seed) {
  const cw = w / ni, ch = h / nj;
  const P = (a, b) => [
    (a + (a > 0 && a < ni ? hash(a, b, seed) * 0.55 : 0)) * cw,
    (b + (b > 0 && b < nj ? hash(b, a, seed + 31) * 0.55 : 0)) * ch,
  ];
  // halfway along an edge, knocked sideways unless it is the outside edge
  const M = (p, q, along, a, b) => {
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (along === 0 && b > 0 && b < nj) m[1] += hash(a, b, seed + 77) * 0.42 * ch;
    if (along === 1 && a > 0 && a < ni) m[0] += hash(a, b, seed + 99) * 0.42 * cw;
    return m;
  };
  const A = P(i, j), B = P(i + 1, j), C = P(i + 1, j + 1), D = P(i, j + 1);
  return [...A, ...M(A, B, 0, i, j), ...B, ...M(B, C, 1, i + 1, j), ...C, ...M(D, C, 0, i, j + 1), ...D, ...M(A, D, 1, i, j)];
}
