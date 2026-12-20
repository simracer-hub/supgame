// Shared materials. Everything that looks the same uses the *same* material instance
// so three.js can batch state changes and we compile each shader exactly once.
import { MeshToonMaterial, MeshBasicMaterial, BackSide, Color } from 'three';
import { toonRamp } from './textures.js';

const toonCache = new Map();
const all = new Set();

function track(m) {
  all.add(m);
  return m;
}

/**
 * Cel-shaded material, cached by its options.
 * @param {number|string} color
 * @param {object} [o] { emissive, emissiveIntensity, map, vertexColors, transparent, opacity, side, fog }
 */
export function toon(color, o = {}) {
  const key = [color, o.emissive, o.emissiveIntensity, o.map?.uuid, o.emissiveMap?.uuid, o.vertexColors, o.transparent, o.opacity, o.side, o.fog, o.depthWrite, o.flat].join('|');
  let m = toonCache.get(key);
  if (m) return m;
  m = new MeshToonMaterial({
    color: new Color(color),
    gradientMap: toonRamp(3),
    emissive: o.emissive !== undefined ? new Color(o.emissive) : new Color(0x000000),
    emissiveIntensity: o.emissiveIntensity ?? 1,
    map: o.map || null,
    emissiveMap: o.emissiveMap || null,
    vertexColors: !!o.vertexColors,
    transparent: !!o.transparent,
    opacity: o.opacity ?? 1,
    side: o.side ?? 0,
    fog: o.fog !== false,
    depthWrite: o.depthWrite !== false,
  });
  toonCache.set(key, m);
  return track(m);
}

/** Unlit glowing material for power effects; values above 1 feed the bloom pass. */
export function glow(color, intensity = 2.5, o = {}) {
  const key = 'glow|' + color + '|' + intensity + '|' + !!o.transparent + '|' + (o.opacity ?? 1) + '|' + !!o.additive;
  let m = toonCache.get(key);
  if (m) return m;
  const c = new Color(color).multiplyScalar(intensity);
  m = new MeshBasicMaterial({
    color: c,
    transparent: !!o.transparent || !!o.additive,
    opacity: o.opacity ?? 1,
    depthWrite: !(o.transparent || o.additive),
    blending: o.additive ? 2 /* AdditiveBlending */ : 1,
    fog: o.fog ?? false,
    toneMapped: false,
  });
  toonCache.set(key, m);
  return track(m);
}

/**
 * Inverted-hull outline: render back faces pushed out along their normals, in ink.
 * Works with InstancedMesh because the offset happens before instance/model transforms.
 */
const outlineCache = new Map();
export function outline(width = 0.035, color = 0x111018) {
  const key = width + '|' + color;
  let m = outlineCache.get(key);
  if (m) return m;
  m = new MeshBasicMaterial({ color, side: BackSide, fog: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float outlineWidth;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * outlineWidth;');
  };
  m.customProgramCacheKey = () => 'outline';
  outlineCache.set(key, m);
  return track(m);
}

/** Mark all materials for recompilation (e.g. when shadows are toggled by a quality change). */
export function invalidateAllMaterials() {
  for (const m of all) m.needsUpdate = true;
}

export function allMaterials() {
  return [...all];
}
