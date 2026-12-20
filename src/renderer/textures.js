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
