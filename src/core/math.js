// Shared math helpers and scratch objects.
// Scratch objects let hot code avoid `new` inside update/render (no GC pauses).
// Rule: a scratch value is only valid until the next call that might use the same slot,
// so grab them at the top of a function and never keep references across frames.
import { Vector3, Quaternion, Matrix4, Euler, Color } from 'three';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const _v1 = new Vector3();
export const _v2 = new Vector3();
export const _v3 = new Vector3();
export const _v4 = new Vector3();
export const _v5 = new Vector3();
export const _v6 = new Vector3();
export const _q1 = new Quaternion();
export const _q2 = new Quaternion();
export const _m1 = new Matrix4();
export const _m2 = new Matrix4();
export const _e1 = new Euler();
export const _c1 = new Color();
export const UP = new Vector3(0, 1, 0);

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (v - a) / (b - a);
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential damping. lambda ~ "how fast" (1/s). */
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

/** Shortest signed angle difference b - a in (-PI, PI]. */
export const angleDiff = (a, b) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
};
export const dampAngle = (a, b, lambda, dt) => a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));

/** Damp a Vector3 in place towards target. */
export const dampVec3 = (out, target, lambda, dt) => {
  const t = 1 - Math.exp(-lambda * dt);
  out.x += (target.x - out.x) * t;
  out.y += (target.y - out.y) * t;
  out.z += (target.z - out.z) * t;
  return out;
};

/** Small, fast, seedable RNG (mulberry32). Used for procedural generation so the city is identical on every device. */
export function makeRng(seed) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * rng());
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.chance = (p) => rng() < p;
  return rng;
}
