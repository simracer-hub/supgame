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

/** Register a material made elsewhere, so quality changes recompile it too. */
export const trackMaterial = track;

/**
 * Cel-shaded material, cached by its options.
 * @param {number|string} color
 * @param {object} [o] { emissive, emissiveIntensity, map, vertexColors, transparent, opacity, side, fog, instanced }
 *
 * IMPORTANT: pass `instanced: true` for materials used on InstancedMesh. Sharing one
 * material between instanced and normal meshes makes three.js rebuild the shader
 * parameters on every draw (garbage every frame).
 */
export function toon(color, o = {}) {
  const key = [color, o.emissive, o.emissiveIntensity, o.map?.uuid, o.emissiveMap?.uuid, o.vertexColors, o.transparent, o.opacity, o.side, o.fog, o.depthWrite, o.flat, o.instanced].join('|');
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
  const key = 'glow|' + color + '|' + intensity + '|' + !!o.transparent + '|' + (o.opacity ?? 1) + '|' + !!o.additive + '|' + !!o.instanced;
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
 * Inverted-hull outline: render back faces pushed outwards, in ink.
 * - Smooth shapes (spheres, capsules): push along the vertex normal.
 * - Boxes (boxCenterY given): grow the box away from its centre so corners stay
 *   connected (pushing hard-edged faces along normals leaves gaps and "fins").
 * Thickness is divided by the object's/instance's scale so it stays a constant
 * width in metres, and it works with InstancedMesh.
 */
const outlineCache = new Map();
export function outline(width = 0.035, color = 0x111018, boxCenterY = null, instanced = false) {
  const box = boxCenterY !== null;
  const key = width + '|' + color + '|' + boxCenterY + '|' + instanced;
  let m = outlineCache.get(key);
  if (m) return m;
  m = new MeshBasicMaterial({ color, side: BackSide, fog: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.uniforms.outlineCenter = { value: boxCenterY ?? 0 };
    const offset = box ? 'sign(position - vec3(0.0, outlineCenter, 0.0))' : 'normalize(normal)';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float outlineWidth;\nuniform float outlineCenter;')
      .replace(
        '#include <begin_vertex>',
        `#ifdef USE_INSTANCING
          vec3 olScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vec3 olScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        #endif
        vec3 transformed = position + ${offset} * outlineWidth / max(olScale, vec3(1e-4));`,
      );
  };
  m.customProgramCacheKey = () => (box ? 'outline-box' : 'outline');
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

/**
 * Toon material that samples a texture atlas: the mesh's `uv` is in tile units
 * (repeating) and a per-vertex `atlas` attribute (u0, v0, du, dv) picks the cell.
 * textureGrad with the unwrapped derivatives keeps mipmaps seam-free.
 */
/** 0 = day .. 1 = night (set by the day/night cycle): lights windows and street lamps. */
export const NIGHT = { value: 0 };

export function atlasToon(map) {
  const key = 'atlas|' + map.uuid;
  let m = toonCache.get(key);
  if (m) return m;
  m = new MeshToonMaterial({ color: 0xffffff, gradientMap: toonRamp(3), map, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 atlas;\nvarying vec4 vAtlas;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvAtlas = atlas;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vAtlas;\nuniform float uNight;')
      .replace('#include <map_fragment>', `
        vec2 auv = vAtlas.xy + fract(vMapUv) * vAtlas.zw;
        vec4 sampledDiffuseColor = textureGrad(map, auv, dFdx(vMapUv) * vAtlas.zw, dFdy(vMapUv) * vAtlas.zw);
        diffuseColor *= sampledDiffuseColor;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uNight > 0.01) {
          // night: the blue glass of windows lights up warm, about two in three of them
          float win = smoothstep(0.1, 0.22, sampledDiffuseColor.b - sampledDiffuseColor.r);
          vec2 cell = floor(vMapUv * 4.0);
          float on = step(0.36, fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453));
          totalEmissiveRadiance += vec3(1.0, 0.78, 0.42) * (win * on * uNight * 0.9);
        }`);
  };
  m.customProgramCacheKey = () => 'atlasToon';
  toonCache.set(key, m);
  return track(m);
}
