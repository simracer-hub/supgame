// Alternate colour schemes: 2 per hero, unlocked with data shards. A scheme is a colour
// transform applied while the hero's model is built (hue turn h, saturation x s,
// lightness x l). `keep` lists colours left alone (skin tones). Greys and whites barely
// change because they have no saturation.
import { Color } from 'three';

export const SCHEMES = {
  glizzy: [
    { name: 'Chilli Dog', h: -0.04, s: 1.15, l: 0.8, swatch: '#8f1d12' },
    { name: 'Blue Raspberry', h: 0.55, s: 1, l: 1, swatch: '#2f7bff' },
  ],
  vexmor: [
    { name: 'Crimson Rift', h: 0.2, s: 1.1, l: 1, swatch: '#ff3d5a' },
    { name: 'Emerald Void', h: -0.4, s: 1, l: 1, swatch: '#2fe07a' },
  ],
  ghallung: [
    { name: 'Snow Lion', h: 0, s: 0.15, l: 1.3, swatch: '#f2f0ea' },
    { name: 'Midnight Mane', h: 0.6, s: 0.8, l: 0.75, swatch: '#3e4fa8' },
  ],
  kid: [
    { name: 'Midnight Hoodie', h: 0.62, s: 1, l: 0.9, swatch: '#2a4fd8', keep: [0x9a6a4a] },
    { name: 'Toxic Green', h: 0.3, s: 1, l: 1, swatch: '#3fd24a', keep: [0x9a6a4a] },
  ],
  helion: [
    { name: 'Blue Giant', h: 0.5, s: 1, l: 1.05, swatch: '#3fb6ff' },
    { name: 'Red Dwarf', h: -0.07, s: 1.2, l: 0.85, swatch: '#e0301c' },
  ],
  owais: [
    { name: 'Purple Haze', h: 0.45, s: 1, l: 1, swatch: '#9a3cff', keep: [0xc48a5f] },
    { name: 'Garlic Gold', h: -0.25, s: 1.1, l: 1.15, swatch: '#e6c23a', keep: [0xc48a5f] },
  ],
  eclipse: [
    { name: 'Silver Singularity', h: 0, s: 0.12, l: 1.15, swatch: '#c9cdd6', keep: [0xd39c72] },
    { name: 'Ruby Horizon', h: -0.14, s: 1.1, l: 1, swatch: '#ff3b5c', keep: [0xd39c72] },
  ],
  timepuh: [
    { name: 'Rose Gold', h: 0.45, s: 0.9, l: 1.1, swatch: '#ff7aa8', keep: [0xb07a55] },
    { name: 'Midnight Clock', h: 0.15, s: 1, l: 0.7, swatch: '#1a4a8c', keep: [0xb07a55] },
  ],
  curry: [
    { name: 'Lime Sixes', h: 0.22, s: 1, l: 1, swatch: '#9cff3b', keep: [0x8d5a3b] },
    { name: 'Blue Flame', h: 0.55, s: 1, l: 1, swatch: '#3b9bff', keep: [0x8d5a3b] },
  ],
};

/** Display info for the 3 options (0 = classic). */
export function schemeList(def) {
  return [{ name: 'Classic', swatch: def.color }, ...(SCHEMES[def.id] || [])];
}

const _c = new Color();
const _hsl = { h: 0, s: 0, l: 0 };

/** Colour transform for a hero + scheme index (null for the classic colours). */
export function schemeTint(heroId, i) {
  const sc = i > 0 ? SCHEMES[heroId]?.[i - 1] : null;
  if (!sc) return null;
  const keep = new Set(sc.keep || []);
  const cache = new Map();
  return (hex) => {
    if (keep.has(hex)) return hex;
    let out = cache.get(hex);
    if (out !== undefined) return out;
    _c.setHex(hex).getHSL(_hsl);
    let h = (_hsl.h + sc.h) % 1;
    if (h < 0) h += 1;
    _c.setHSL(h, Math.min(1, _hsl.s * sc.s), Math.min(0.97, _hsl.l * sc.l));
    out = _c.getHex();
    cache.set(hex, out);
    return out;
  };
}
