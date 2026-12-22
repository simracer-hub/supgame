// Procedural textures drawn with 2D canvas at load time. No image files anywhere.
import { CanvasTexture, DataTexture, RedFormat, NearestFilter, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { makeRng } from '../core/math.js';

const cache = new Map();

export function canvasTexture(key, w, h, draw, { repeat = true, srgb = true, mipmaps = true, nearest = false } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.generateMipmaps = mipmaps;
  t.minFilter = nearest ? NearestFilter : mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  t.magFilter = nearest ? NearestFilter : LinearFilter;
  t.anisotropy = 4;
  t.name = key;
  cache.set(key, t);
  return t;
}

/** Stepped light ramp that gives MeshToonMaterial its cel-shaded bands. */
export function toonRamp(steps = 3) {
  const key = 'ramp' + steps;
  if (cache.has(key)) return cache.get(key);
  const data = new Uint8Array(steps);
  for (let i = 0; i < steps; i++) data[i] = Math.round(70 + (185 * i) / Math.max(1, steps - 1));
  const t = new DataTexture(data, steps, 1, RedFormat);
  t.minFilter = t.magFilter = NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  cache.set(key, t);
  return t;
}

/**
 * Building facade: a tile of window cells with dark comic edges. White/grey so it is
 * tinted per building by vertex colour. The alpha channel is unused; lit windows are
 * a separate emissive map so they can glow at night.
 */
export function windowTexture() {
  return canvasTexture('windows', 256, 256, (g, w, h) => {
    g.fillStyle = '#d9d9d9';
    g.fillRect(0, 0, w, h);
    const cols = 4;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = x * cw + cw * 0.16;
        const py = y * ch + ch * 0.18;
        const ww = cw * 0.68;
        const wh = ch * 0.6;
        g.fillStyle = '#1b2233';
        g.fillRect(px - 3, py - 3, ww + 6, wh + 6); // ink outline
        g.fillStyle = '#5d7aa6';
        g.fillRect(px, py, ww, wh);
        g.fillStyle = 'rgba(255,255,255,0.35)'; // glint
        g.beginPath();
        g.moveTo(px, py + wh * 0.55);
        g.lineTo(px + ww * 0.45, py);
        g.lineTo(px + ww * 0.65, py);
        g.lineTo(px, py + wh * 0.85);
        g.fill();
      }
    }
    // Floor lines
    g.fillStyle = '#9a9a9a';
    for (let y = 0; y < rows; y++) g.fillRect(0, y * ch, w, 4);
  });
}

/** Emissive mask for the same window grid: random lit windows (used at night). */
export function windowLitTexture() {
  return canvasTexture('windowsLit', 256, 256, (g, w, h) => {
    const rng = makeRng(67);
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    const cols = 4;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (!rng.chance(0.45)) continue;
        g.fillStyle = rng.pick(['#ffd98a', '#fff1c4', '#ffc56b', '#cfe6ff']);
        g.fillRect(x * cw + cw * 0.16, y * ch + ch * 0.18, cw * 0.68, ch * 0.6);
      }
    }
  });
}

/** Comic halftone dots, for UI-ish surfaces in 3D (billboards, sky accents). */
export function halftoneTexture(color = '#ffffff', bg = '#000000') {
  return canvasTexture('halftone' + color + bg, 64, 64, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        g.beginPath();
        g.arc(x * 16 + 8 + (y % 2) * 8, y * 16 + 8, 5, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

/** Ground tile: asphalt with subtle noise and a soft grid so movement reads clearly. */
export function groundTexture() {
  return canvasTexture('ground', 256, 256, (g, w, h) => {
    const rng = makeRng(7);
    g.fillStyle = '#7f8691';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const v = 110 + rng.int(-22, 22);
      g.fillStyle = `rgb(${v},${v + 4},${v + 12})`;
      g.fillRect(rng() * w, rng() * h, 2, 2);
    }
    g.strokeStyle = 'rgba(30,30,45,0.55)';
    g.lineWidth = 4;
    g.strokeRect(0, 0, w, h);
  });
}

export function getCachedTexture(key) {
  return cache.get(key);
}

export function allTextures() {
  return [...cache.values()];
}

// ---------------------------------------------------------------------------
// City facade / surface textures (stage 4). All tile seamlessly.
// ---------------------------------------------------------------------------

/** Old Town brick with two floors of sash windows per tile (tile = 6 m x 6 m). */
export function brickTexture() {
  return canvasTexture('brick', 256, 256, (g, w, h) => {
    const rng = makeRng(11);
    g.fillStyle = '#c9c1b8'; // mortar
    g.fillRect(0, 0, w, h);
    const bh = 16;
    for (let row = 0; row < h / bh; row++) {
      const off = (row % 2) * 16;
      for (let x = -32; x < w + 32; x += 32) {
        const v = 200 + rng.int(-25, 20);
        g.fillStyle = `rgb(${v},${v - 18},${v - 30})`;
        g.fillRect(x + off + 1.5, row * bh + 1.5, 29, bh - 3);
      }
    }
    // two windows per floor, two floors
    for (let fy = 0; fy < 2; fy++) {
      for (let fx = 0; fx < 2; fx++) {
        const x = fx * 128 + 34;
        const y = fy * 128 + 26;
        g.fillStyle = '#1b1b24';
        g.fillRect(x - 6, y - 6, 72, 92); // ink outline
        g.fillStyle = '#f4f1e8';
        g.fillRect(x - 3, y - 3, 66, 86); // white frame
        g.fillStyle = '#3c5a7a';
        g.fillRect(x + 3, y + 3, 54, 74);
        g.fillStyle = '#f4f1e8';
        g.fillRect(x + 28, y, 4, 80); // sash bars
        g.fillRect(x, y + 38, 60, 5);
        g.fillStyle = 'rgba(255,255,255,0.3)';
        g.fillRect(x + 6, y + 6, 10, 28);
        g.fillStyle = '#e8e2d4'; // sill
        g.fillRect(x - 8, y + 82, 76, 8);
      }
    }
  });
}

/** Skyscraper glass curtain wall (tile = 6 m x 8 m). */
export function glassTexture() {
  return canvasTexture('glass', 256, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#bfe6ff');
    grd.addColorStop(0.5, '#6fa8d8');
    grd.addColorStop(1, '#a5d3f5');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(i * 110 - 40, h);
      g.lineTo(i * 110 + 30, h);
      g.lineTo(i * 110 + 110, 0);
      g.lineTo(i * 110 + 40, 0);
      g.fill();
    }
    g.fillStyle = '#20324a';
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 5, h); // mullions
    for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 7); // floor bands
  });
}

/** Corrugated industrial cladding with a strip of high windows (tile = 10 m x 8 m). */
export function industrialTexture() {
  return canvasTexture('industrial', 256, 256, (g, w, h) => {
    g.fillStyle = '#b7b3ad';
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(x, 0, 3, h);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x + 4, 0, 2, h);
    }
    g.fillStyle = '#1b1b24';
    g.fillRect(0, 34, w, 40);
    for (let x = 0; x < w; x += 64) {
      g.fillStyle = '#4b6a7c';
      g.fillRect(x + 6, 40, 52, 28);
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(x + 10, 44, 10, 20);
    }
    g.fillStyle = 'rgba(70,50,30,0.25)'; // grime at the bottom
    g.fillRect(0, h - 40, w, 40);
  });
}

/** Road: asphalt with white edge lines and a dashed yellow centre line along U. */
export function roadTexture() {
  return canvasTexture('road', 128, 128, (g, w, h) => {
    const rng = makeRng(5);
    g.fillStyle = '#3d4049';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) {
      const v = 55 + rng.int(-12, 14);
      g.fillStyle = `rgb(${v},${v + 2},${v + 8})`;
      g.fillRect(rng() * w, rng() * h, 2, 2);
    }
    g.fillStyle = '#e9e9e9';
    g.fillRect(0, 8, w, 4);
    g.fillRect(0, h - 12, w, 4);
    g.fillStyle = '#ffd23f';
    g.fillRect(0, h / 2 - 3, w / 2, 6);
  });
}

/** Soft paving / grass detail, tinted per district by vertex colour. */
export function groundDetailTexture() {
  return canvasTexture('groundDetail', 128, 128, (g, w, h) => {
    const rng = makeRng(9);
    g.fillStyle = '#e6e6e6';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      const v = 215 + rng.int(-30, 25);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rng() * w, rng() * h, 3, 3);
    }
  });
}

// ---------------------------------------------------------------------------
// Facade atlas: every building surface texture in one image so a chunk's buildings
// and roofs draw in a single call. Each cell keeps a wrapped gutter so tiling (done
// with fract() in the shader) never bleeds into its neighbours.
// ---------------------------------------------------------------------------
export const ATLAS_CELL = 256;
export const ATLAS_GUTTER = 16;
export const ATLAS_COLS = 3;
export const ATLAS_ROWS = 2;
export const ATLAS_SLOTS = { office: 0, glass: 1, brick: 2, industrial: 3, plain: 4 };

export function facadeAtlasTexture() {
  const S = ATLAS_CELL + ATLAS_GUTTER * 2;
  return canvasTexture('facadeAtlas', S * ATLAS_COLS, S * ATLAS_ROWS, (g) => {
    const srcs = [windowTexture(), glassTexture(), brickTexture(), industrialTexture(), groundDetailTexture()];
    srcs.forEach((t, i) => {
      const img = t.image;
      const ox = (i % ATLAS_COLS) * S + ATLAS_GUTTER;
      const oy = Math.floor(i / ATLAS_COLS) * S + ATLAS_GUTTER;
      g.save();
      g.beginPath();
      g.rect(ox - ATLAS_GUTTER, oy - ATLAS_GUTTER, S, S);
      g.clip();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        g.drawImage(img, ox + dx * ATLAS_CELL, oy + dy * ATLAS_CELL, ATLAS_CELL, ATLAS_CELL);
      }
      g.restore();
    });
  }, { repeat: false });
}

/** Atlas rectangle (u0, v0, du, dv) of a slot, in texture UV space (flipY = true). */
export function atlasRect(slot) {
  const S = ATLAS_CELL + ATLAS_GUTTER * 2;
  const W = S * ATLAS_COLS;
  const H = S * ATLAS_ROWS;
  const col = slot % ATLAS_COLS;
  const row = Math.floor(slot / ATLAS_COLS);
  const u0 = (col * S + ATLAS_GUTTER) / W;
  // canvas rows go down; texture v goes up
  const v0 = 1 - (row * S + ATLAS_GUTTER + ATLAS_CELL) / H;
  return [u0, v0, ATLAS_CELL / W, ATLAS_CELL / H];
}
