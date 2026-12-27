// What STARWELL looks like from inside: deep space, as real as a phone can draw it.
//
// - The dust clouds and the faint stars are worked out once, while the game loads, into a
//   cube map, so looking at them costs one texture read.
// - The black hole is traced: light is bent round it step by step, so the glowing disc behind
//   it shows over the top and underneath, and the stars near it smear into arcs.
// - The floor is still, black water that mirrors all of it.
import {
  BackSide, CubeCamera, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLCubeRenderTarget,
} from 'three';
import { on } from '../core/events.js';

const NOISE = `
  float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

const BAKE = `
  varying vec3 vD;
  ${NOISE}
  const mat3 M = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * vn(p); p = M * p * 2.03 + 7.1; a *= 0.5; } return s; }
  void main() {
    vec3 d = normalize(vD), q = d * 2.1 + 40.0;
    vec3 w = vec3(fbm(q), fbm(q + 11.3), fbm(q + 23.7)) - 0.5;
    float n = fbm(q * 1.25 + w * 2.6), m = fbm(q * 2.6 + w * 3.4 + 5.0);
    float fil = pow(clamp(1.0 - abs(n - 0.5) * 4.2, 0.0, 1.0), 2.2); // thin bright sheets of gas
    float s = dot(d, normalize(vec3(0.42, 0.78, 0.46))) + w.x * 0.16;
    float band = exp(-s * s * 11.0), core = exp(-s * s * 46.0);
    float dust = smoothstep(0.42, 0.66, fbm(q * 3.4 + w * 2.2 + 17.0)); // dark lanes across the band
    vec3 c = vec3(0.0011, 0.0013, 0.0026);
    c += band * vec3(0.040, 0.034, 0.038) * (0.35 + m) + core * vec3(0.150, 0.105, 0.066) * (0.3 + m * 1.1);
    c += fil * (0.05 + band) * mix(vec3(0.020, 0.075, 0.115), vec3(0.190, 0.070, 0.034), smoothstep(0.40, 0.62, m)) * 1.25;
    c += smoothstep(0.50, 0.78, n) * (0.2 + band) * vec3(0.060, 0.022, 0.095);
    c *= 1.0 - dust * (0.35 + 0.6 * band) * 0.92;
    c += pow(max(0.0, fil * m), 4.0) * vec3(0.9, 0.55, 0.35) * band; // where it is dense enough to shine
    // stars too small to pick out one by one
    vec3 g = d * 150.0; float r = h3(floor(g));
    c += step(0.955 - band * 0.05, r) * smoothstep(0.5, 0.1, length(fract(g) - 0.5)) * (0.05 + 0.25 * fract(r * 91.7)) * (1.0 - dust * band * 0.8) * vec3(0.95, 0.92, 1.0);
    gl_FragColor = vec4(sqrt(clamp(c, 0.0, 1.0)), 1.0);
  }`;

// shared by the sky and the floor's reflection. STEPS: how finely light is traced round the hole
const SKY = `
  uniform float t, k, px; uniform vec3 face, up2; uniform samplerCube neb;
  ${NOISE}
  const float DIST = 17.0, NEAR = 13.0, IN = 2.7, OUT = 8.6; // measured in black holes
  vec3 star(vec3 d, float n, float keep, float gain) {
    vec3 c = floor(d * n); float r = h3(c);
    if (r < keep) return vec3(0.0);
    float a = h3(c + 19.7), b = h3(c + 47.1);
    vec3 p = (c + 0.5 + (vec3(a, b, h3(c + 71.9)) - 0.5) * 0.4) / n;
    if (abs(length(p) - 1.0) * n > 0.32) return vec3(0.0);
    float e = length(d - normalize(p)), m = pow(b, 5.0);
    float w = px * (0.62 + m * 0.5);
    float tw = 0.82 + 0.18 * sin(t * (2.0 + a * 5.0) + a * 40.0);
    float v = (exp(-e * e / (w * w)) * (0.16 + 2.4 * m) + m * 0.022 * w / (e + w)) * smoothstep(0.30, 0.12, e * n);
    vec3 tint = a < 0.3 ? vec3(1.0, 0.72, 0.48) : a < 0.65 ? vec3(1.0, 0.95, 0.88) : vec3(0.68, 0.80, 1.0);
    return tint * v * tw * gain;
  }
  vec3 space(vec3 d, float lod) {
    vec3 c = textureLod(neb, d, lod).rgb;
    c *= c;
    if (lod < 1.0) c += star(d, 21.0, 0.80, 1.0) + star(d.yzx, 47.0, 0.72, 0.4);
    return c * 1.5;
  }
  // the disc of glowing gas at p (distance r out): rgb and how solid it is
  vec4 gas(vec3 p, float r, vec3 ax, vec3 az, vec3 nrm, vec3 rd) {
    float u = (r - IN) / (OUT - IN);
    float a = atan(dot(p, az), dot(p, ax)) - t * 2.1 * pow(IN / r, 1.5) - 9.0 * pow(IN / r, 1.5);
    vec2 s = vec2(cos(a), sin(a));
    float n = vn(vec3(s * 2.2, r * 3.1)) * 0.55 + vn(vec3(s * 5.0 + 9.0, r * 9.0)) * 0.3 + vn(vec3(s * 9.0, r * 23.0)) * 0.15;
    float body = smoothstep(0.0, 0.07, u) * pow(1.0 - u, 1.35);
    vec3 col = mix(vec3(1.0, 0.86, 0.68), vec3(1.0, 0.50, 0.17), smoothstep(0.0, 0.34, u));
    col = mix(col, vec3(0.62, 0.13, 0.03), smoothstep(0.3, 1.0, u));
    // the side coming towards you is brighter and whiter than the side going away
    float g = 1.0 / (1.0 + 0.42 * sqrt(IN / r) * dot(normalize(cross(nrm, p)), rd));
    float gl = 0.18 + 1.7 * n * n;
    return vec4(col * body * gl * g * g * g * 3.4, clamp(body * (0.25 + n * 1.3), 0.0, 0.96));
  }
  vec3 sky(vec3 d, float lod) {
    float cd = dot(d, face);
    vec3 o = -face * DIST;
    float b = length(cross(o, d));
    vec3 toHole = face - d * cd; float tl = length(toHole);
    toHole = tl > 1e-4 ? toHole / tl : up2;
    float q = clamp(1.0 - b * b / (NEAR * NEAR), 0.0, 1.0);
    float bend = 2.0 / max(b, 0.6) * (1.0 - sqrt(q)) * smoothstep(-0.1, 0.75, cd); // far from it: a slight pull
    if (cd <= 0.0 || b >= NEAR) return space(normalize(d + toHole * bend), lod);
    vec3 p = o + d * (dot(-o, d) - sqrt(NEAR * NEAR - b * b)), v = d;
    vec3 hv = cross(p, v); float h2 = dot(hv, hv);
    vec3 nrm = up2, ax = normalize(cross(nrm, face)), az = cross(ax, nrm);
    vec3 c = vec3(0.0); float left = 1.0, y0 = dot(p, nrm);
    bool gone = false; int hits = 0;
    for (int i = 0; i < STEPS; i++) {
      float r = length(p);
      if (r < 1.02) { gone = true; break; }
      if (r > NEAR + 0.3 && dot(p, v) > 0.0) break;
      float ds = clamp((r - 0.8) * STRIDE, 0.05, 1.6);
      vec3 p1 = p;
      v += p * (-1.5 * h2 / (r * r * r * r * r)) * ds;
      p += v * ds;
      float y1 = dot(p, nrm);
      if (y0 * y1 < 0.0 && hits < 2) { // (the third time round is a line too thin to draw)
        vec3 x = mix(p1, p, y0 / (y0 - y1)); float xr = length(x);
        hits++;
        if (xr > IN && xr < OUT) { vec4 s = gas(x, xr, ax, az, nrm, normalize(v)); c += left * s.rgb; left *= 1.0 - s.a; }
      }
      y0 = y1;
    }
    if (!gone && length(p) > 3.0) c += left * space(normalize(normalize(v) + toHole * bend), lod);
    return c;
  }
  vec3 film(vec3 c) { return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0) * 1.05; }`;

const VS = 'varying vec3 vD, vW; void main() { vD = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';

const SKY_FS = `
  varying vec3 vW;
  ${SKY}
  void main() {
    vec3 c = film(sky(normalize(vW - cameraPosition), 0.0) * 1.15);
    c += (h3(gl_FragCoord.xyx + t) - 0.5) / 255.0;
    gl_FragColor = vec4(c, k);
    #include <colorspace_fragment>
  }`;

const FLOOR_FS = `
  varying vec3 vW, vD; uniform vec3 foot;
  ${SKY}
  void main() {
    vec3 e = vW - cameraPosition; float dist = length(e); e /= dist;
    vec2 q = vW.xz;
    float f = 1.0 / (1.0 + dist * dist * 0.004); // ripples too fine to see far off
    vec2 n = vec2(vn(vec3(q * 0.9, t * 0.35)) - 0.5, vn(vec3(q * 0.9 + 31.0, t * 0.35)) - 0.5) * 0.030 * f;
    vec2 a = q - foot.xz; float r = length(a) + 1e-3; // rings spreading from his feet
    n += a / r * sin(r * 5.2 - t * 6.5) * exp(-r * 0.42) * 0.045 * foot.y;
    vec3 nn = normalize(vec3(n.x, 1.0, n.y));
    vec3 rd = reflect(e, nn); rd.y = abs(rd.y);
    float fr = 0.05 + 0.95 * pow(1.0 - max(dot(-e, nn), 0.0), 4.0);
    vec3 c = film(sky(rd, 1.4) * 1.15 * (0.16 + 0.70 * fr)) + vec3(0.0012, 0.0012, 0.0022);
    c += (h3(gl_FragCoord.xyx + t) - 0.5) / 255.0;
    gl_FragColor = vec4(c, k * smoothstep(1.0, 0.985, length(vD)));
    #include <colorspace_fragment>
  }`;

let cube = null, stale = true;

/** The clouds, worked out once (and again if the phone throws its graphics memory away). */
export function bakeSky(gr) {
  if (!stale || !gr) return;
  if (!cube) {
    cube = new WebGLCubeRenderTarget(gr.tier.name === 'low' ? 512 : 768, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, colorSpace: NoColorSpace, depthBuffer: false });
    on('gl-restored', () => { stale = true; });
  }
  const m = new Mesh(new SphereGeometry(5, 24, 16), new ShaderMaterial({ side: BackSide, depthTest: false, depthWrite: false, vertexShader: 'varying vec3 vD; void main() { vD = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: BAKE }));
  const sc = new Scene();
  sc.add(m);
  new CubeCamera(0.1, 10, cube).update(gr.renderer, sc);
  m.geometry.dispose();
  m.material.dispose();
  stale = false;
}

/** Materials for the inside of one STARWELL: { sky, floor, u } sharing their numbers. */
export function skyMaterials() {
  const u = {
    t: { value: 0 }, k: { value: 0 }, px: { value: 0.002 }, neb: { value: null },
    face: { value: new Vector3(0, 0.3, -1).normalize() }, up2: { value: new Vector3(0, 1, 0) }, foot: { value: new Vector3() },
  };
  const mk = (fragmentShader, STEPS, STRIDE, o) => new ShaderMaterial({ uniforms: u, defines: { STEPS, STRIDE }, vertexShader: VS, fragmentShader, transparent: true, depthWrite: false, ...o });
  return {
    u,
    sky: mk(SKY_FS, 96, '0.1', { side: BackSide }),
    floor: mk(FLOOR_FS, 60, '0.16', { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    /** Point it: the hole hangs at angle h, a little above the horizon, its disc tipped to one side. */
    aim(h) {
      const f = u.face.value.set(Math.sin(h), 0.2, -Math.cos(h)).normalize();
      const n = u.up2.value.set(Math.cos(h) * 0.24, 1, Math.sin(h) * 0.24); // tipped sideways...
      n.addScaledVector(f, -n.dot(f)).normalize().addScaledVector(f, -0.13).normalize(); // ...and seen from just above
    },
    frame(age, k, fov, h) {
      u.neb.value = cube.texture;
      u.t.value = age;
      u.k.value = k;
      u.px.value = Math.max(0.0011, (2 * Math.tan((fov * Math.PI) / 360)) / h);
    },
  };
}
