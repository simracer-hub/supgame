// Eclipse as a TITAN: a sixty-metre body with the night sky inside it. His skin is a window:
// the stars behind it stay still while he moves, gold cracks run through it like veins, and
// his ring of six moons hangs behind him. Built on the ordinary skeleton (rig.js), so every
// walk, punch and roar is the same animation as everyone else's, only slower and much bigger.
import {
  Mesh, Group, ShaderMaterial, UniformsUtils, UniformsLib, BufferGeometry, BufferAttribute, CanvasTexture, RepeatWrapping, LinearFilter,
  MeshBasicMaterial, PlaneGeometry, AdditiveBlending, DoubleSide, Color, Vector3, ConeGeometry, TorusGeometry, SphereGeometry, IcosahedronGeometry, CapsuleGeometry, CircleGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { lock, tails, syncRig, MOONS } from './eclipseLook.js';
import { buildRig } from './rig.js';
import { damp } from '../core/math.js';

export const TITAN_SCALE = 30; // his model is two metres tall
const GOLD = new Color(0xffb52e);
const rnd = (i) => { const v = Math.sin(i * 91.17 + 4.3) * 43758.5453; return v - Math.floor(v); };

// ------------------------------------------------------------------ pictures
function canvas(n, f) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  f(c.getContext('2d'), n);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearFilter;
  t.generateMipmaps = false;
  return t;
}
/** Draw something that carries on over the edges, so the picture can be tiled. */
const tiled = (n, x, y, r, f) => { for (const a of [-n, 0, n]) for (const b of [-n, 0, n]) if (x + a > -r && x + a < n + r && y + b > -r && y + b < n + r) f(x + a, y + b); };

let skyTex = null, crackTex = null;
function deepSky() {
  return (skyTex ||= canvas(512, (g, n) => {
    g.fillStyle = '#04040e'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 46; i++) {
      // clouds of dust along a slanting band
      const u = rnd(i) * n, y = (u * 1 + (rnd(i + 50) - 0.5) * 210 + n) % n, r = 40 + rnd(i + 90) * 95;
      tiled(n, u, y, r, (X, Y) => {
        const c = g.createRadialGradient(X, Y, 0, X, Y, r);
        c.addColorStop(0, ['rgba(92,52,210,.30)', 'rgba(34,84,214,.28)', 'rgba(190,58,170,.20)', 'rgba(20,130,190,.2)'][i % 4]);
        c.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = c; g.fillRect(X - r, Y - r, r * 2, r * 2);
      });
    }
    for (let i = 0; i < 620; i++) {
      const big = i % 31 === 0, x = rnd(i + 1000) * n, y = rnd(i + 3000) * n, r = big ? 1.7 : 0.45 + rnd(i + 5000) * 0.6;
      g.fillStyle = ['#ffffff', '#cfe0ff', '#ffe7c4'][i % 3];
      g.globalAlpha = big ? 1 : 0.35 + rnd(i + 7000) * 0.65;
      tiled(n, x, y, 8, (X, Y) => {
        g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill();
        if (big) { g.globalAlpha = 0.7; g.fillRect(X - 6, Y - 0.5, 12, 1); g.fillRect(X - 0.5, Y - 6, 1, 12); g.globalAlpha = 1; }
      });
    }
  }));
}
/** Veins of light: red = the crack itself, green = the soft glow round it. */
function cracks() {
  return (crackTex ||= canvas(512, (g, n) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = g.lineJoin = 'round';
    const run = (x, y, a, len, w, id, depth) => {
      const p = [[x, y]];
      for (let i = 0; i < len; i++) {
        a += (rnd(id * 17 + i) - 0.5) * 1.5;
        x += Math.cos(a) * 15; y += Math.sin(a) * 15;
        p.push([x, y]);
        if (depth < 2 && rnd(id * 29 + i) > 0.68) run(x, y, a + (rnd(id + i * 7) > 0.5 ? 1 : -1) * 0.95, Math.ceil(len * 0.5), w * 0.6, id * 3 + i + 11, depth + 1);
      }
      for (const [ww, col] of [[w * 9, 'rgba(0,26,0,1)'], [w * 5, 'rgba(0,44,0,1)'], [w * 2.4, 'rgba(0,90,0,1)'], [w, 'rgba(255,90,0,1)']]) {
        g.strokeStyle = col; g.lineWidth = ww;
        for (const X of [-n, 0, n]) for (const Y of [-n, 0, n]) {
          g.beginPath(); g.moveTo(p[0][0] + X, p[0][1] + Y);
          for (let i = 1; i < p.length; i++) g.lineTo(p[i][0] + X, p[i][1] + Y);
          g.stroke();
        }
      }
    };
    for (let i = 0; i < 9; i++) run(rnd(i + 11) * n, rnd(i + 31) * n, rnd(i + 51) * 6.28, 11, 3.2, i + 1, 0);
  }));
}

// ------------------------------------------------------------------ skin
/** One material for his whole body (each titan has his own: friends can be titans too). */
function skin() {
  return new ShaderMaterial({
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
      sky: { value: null }, veins: { value: null }, t: { value: 0 }, heat: { value: 1 }, dawn: { value: 1 },
      sun: { value: new Vector3(0.4, 0.8, 0.3) }, gold: { value: GOLD.clone() },
    }]),
    fog: true, side: DoubleSide,
    vertexShader: `
      varying vec3 vN, vW; varying vec2 vU;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vU = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = mat3(modelMatrix) * normal;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D sky, veins; uniform float t, heat, dawn; uniform vec3 sun, gold;
      varying vec3 vN, vW; varying vec2 vU;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec3 d = normalize(vW - cameraPosition), n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        // far, far behind his skin: only the direction you look in matters
        vec2 s = vec2(atan(d.x, -d.z) * 0.9549297, d.y * 1.55) + n.xy * 0.045;
        vec3 deep = texture2D(sky, s + vec2(t * 0.0035, 0.0)).rgb;
        vec3 near = texture2D(sky, s * 2.0 + vec2(-t * 0.006, 0.37)).rgb;
        vec3 c = deep * deep * 2.3 + near * near * 1.0 + pow(near, vec3(4.0)) * 2.5 + vec3(0.006, 0.005, 0.022);
        // enough light on him to see the shape of his muscles
        float l = max(0.0, dot(n, sun)), up = n.y * 0.5 + 0.5, face = max(0.0, dot(n, -d));
        c += (l * l * vec3(0.085, 0.075, 0.135) + up * vec3(0.012, 0.014, 0.036)) * dawn;
        c *= 0.42 + 0.75 * face;
        float rim = pow(1.0 - face, 2.6);
        c += rim * mix(vec3(0.20, 0.10, 0.62), vec3(0.16, 0.42, 0.95), up) * 0.95;
        // the veins, with a pulse running up him from the ground
        vec2 v = texture2D(veins, vU).rg;
        float beat = 0.62 + 0.38 * sin(vW.y * 0.16 - t * 2.1);
        c += (v.r * v.r * 2.6 + v.g * 0.42) * gold * beat * heat;
        gl_FragColor = vec4(c, 1.0);
        #ifdef USE_FOG
          float far = smoothstep(fogNear, fogFar, length(vFogPos));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, far * 0.8);
        #endif
      }`,
  });
}

// ------------------------------------------------------------------ flesh
const cr = (a, b, c, d, u) => 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
/**
 * A smooth limb through rings [y, width, depth, x, z], top to bottom, with muscles pushed out
 * of it: [x, y, z, radius, how far]. Closed at both ends.
 */
function flesh(rings, seg, sub, muscles = [], square = 2) {
  const at = (i, k) => rings[Math.max(0, Math.min(rings.length - 1, i))][k] ?? 0;
  const rows = [];
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < sub; j++) rows.push([0, 1, 2, 3, 4].map((k) => cr(at(i - 1, k), at(i, k), at(i + 1, k), at(i + 2, k), j / sub)));
  rows.push([0, 1, 2, 3, 4].map((k) => at(rings.length - 1, k)));
  const pos = [], uv = [], idx = [];
  const e = 2 / square;
  for (const [y, w, d, cx, cz] of rows) for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
    let x = cx + Math.sign(sa) * Math.pow(Math.abs(sa), e) * Math.max(0.002, w), z = cz + Math.sign(ca) * Math.pow(Math.abs(ca), e) * Math.max(0.002, d), Y = y;
    for (const [mx, my, mz, r, amt] of muscles) {
      const q = ((x - mx) ** 2 + (y - my) ** 2 + (z - mz) ** 2) / (r * r);
      if (q >= 1) continue;
      const f = (1 - q) * (1 - q) * amt, L = Math.hypot(sa, ca * 1.2);
      x += (sa / L) * f; z += (ca * 1.2 / L) * f;
    }
    pos.push(x, Y, z);
    uv.push((i / seg) * Math.max(1, Math.round(Math.max(at(0, 1), at(2, 1)) * 4)) * 0.5, y * 0.75);
  }
  const N = seg + 1;
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * N + i, b = a + 1, c = a + N, f = c + 1;
    idx.push(a, c, b, b, c, f);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // no seam where the ring closes
  const m = g.attributes.normal;
  for (let j = 0; j < rows.length; j++) {
    const a = j * N, b = a + seg, x = m.getX(a) + m.getX(b), y = m.getY(a) + m.getY(b), z = m.getZ(a) + m.getZ(b), L = Math.hypot(x, y, z) || 1;
    m.setXYZ(a, x / L, y / L, z / L); m.setXYZ(b, x / L, y / L, z / L);
  }
  return g;
}
/** Everything in one bone, as one mesh. */
function join(list) {
  const flat = list.map((g) => {
    const q = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    return q;
  });
  const g = mergeGeometries(flat, false);
  g.computeBoundingSphere();
  return g;
}
const put = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
/** A plain part: hardly any veins on it (its picture is one spot between them). */
const calm = (g, k = 0.25) => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * k, u.getY(i) * k); return g; };

function arm(s) {
  const body = flesh([
    [0.125, 0.01, 0.01, s * -0.03], [0.108, 0.085, 0.085, s * -0.03], [0.05, 0.122, 0.128, s * -0.012], [-0.04, 0.12, 0.125], [-0.15, 0.094, 0.104], [-0.24, 0.092, 0.106], [-0.33, 0.068, 0.076],
    [-0.4, 0.078, 0.086], [-0.47, 0.08, 0.082], [-0.58, 0.056, 0.056], [-0.66, 0.046, 0.05], [-0.69, 0.04, 0.045],
  ], 20, 3, [[0, -0.19, -0.1, 0.13, 0.03], [0, -0.17, 0.1, 0.14, 0.024], [s * 0.09, 0.02, 0, 0.14, 0.018], [s * 0.07, -0.43, -0.03, 0.12, 0.014]]);
  const list = [body, put(calm(flesh([[0.07, 0.03, 0.03], [0.05, 0.044, 0.05], [-0.02, 0.05, 0.075], [-0.075, 0.042, 0.075], [-0.095, 0.01, 0.03]], 12, 2, [], 2.6)), s * 0.002, -0.71, -0.005)];
  // fingers, a little curled, and a thumb
  for (let i = 0; i < 4; i++) {
    const z = -0.056 + i * 0.036, L = [0.062, 0.072, 0.07, 0.056][i];
    list.push(put(calm(new CapsuleGeometry(0.0175, L, 3, 7)), s * 0.002, -0.825, z, 0, 0, s * 0.14));
    list.push(put(calm(new CapsuleGeometry(0.0155, L * 0.75, 3, 7)), s * -0.026, -0.895, z, 0, 0, s * -0.42));
  }
  list.push(put(calm(new CapsuleGeometry(0.02, 0.05, 3, 7)), s * -0.018, -0.765, -0.09, 0.55, 0, 0), put(calm(new CapsuleGeometry(0.0175, 0.045, 3, 7)), s * -0.03, -0.825, -0.108, 0.12, 0, s * -0.2));
  return join(list);
}
function leg(s) {
  return join([
    flesh([
      [0.1, 0.02, 0.02], [0.07, 0.09, 0.095], [-0.04, 0.122, 0.132, s * 0.008], [-0.18, 0.126, 0.14, s * 0.01], [-0.34, 0.108, 0.118], [-0.47, 0.08, 0.09], [-0.54, 0.08, 0.086, 0, 0.004],
      [-0.64, 0.088, 0.1, 0, 0.022], [-0.74, 0.078, 0.086, 0, 0.02], [-0.87, 0.053, 0.057, 0, 0.012], [-0.95, 0.055, 0.062, 0, 0.012], [-1.0, 0.05, 0.06],
    ], 20, 3, [[s * 0.06, -0.2, -0.13, 0.19, 0.026], [s * -0.07, -0.33, -0.1, 0.13, 0.024], [0, -0.17, 0.14, 0.2, 0.02], [0, -0.5, -0.09, 0.075, 0.018], [s * 0.05, -0.65, 0.1, 0.13, 0.022]]),
    // foot
    put(calm(flesh([[0.17, 0.012, 0.012, 0, 0.012], [0.155, 0.05, 0.04, 0, 0.004], [0.08, 0.066, 0.056], [-0.04, 0.082, 0.046, 0, 0.008], [-0.12, 0.078, 0.034, 0, 0.02], [-0.165, 0.05, 0.02, 0, 0.03], [-0.175, 0.01, 0.008, 0, 0.034]], 14, 2, [], 2.5), 0.5), 0, -0.975, -0.055, Math.PI / 2),
  ]);
}
function torso() {
  const m = [];
  for (const s of [1, -1]) {
    m.push([s * 0.135, 0.4, -0.17, 0.155, 0.05], [s * 0.27, 0.27, 0.05, 0.19, 0.03], [s * 0.15, 0.5, 0.12, 0.17, 0.032], [s * 0.1, 0.2, 0.14, 0.17, 0.016]);
    for (const y of [0.205, 0.11, 0.015]) m.push([s * 0.052, y, -0.14, 0.06, 0.017]);
    m.push([s * 0.16, 0.13, -0.09, 0.1, 0.012]);
  }
  return join([flesh([
    [-0.16, 0.14, 0.11], [-0.08, 0.182, 0.134], [0.02, 0.178, 0.13], [0.12, 0.2, 0.14], [0.24, 0.262, 0.158], [0.36, 0.318, 0.172], [0.47, 0.345, 0.165, 0, 0.005],
    [0.545, 0.3, 0.14, 0, 0.012], [0.6, 0.185, 0.12, 0, 0.012], [0.655, 0.108, 0.105, 0, 0.004], [0.74, 0.086, 0.09, 0, -0.012], [0.78, 0.03, 0.03, 0, -0.012],
  ], 32, 4, m, 2.25)]);
}
/** A belt with a long torn cloth hanging from it, front and back. */
function sash() {
  const list = [calm(new TorusGeometry(0.19, 0.022, 6, 36).rotateX(Math.PI / 2).scale(1, 1.5, 0.78).translate(0, 0.075, 0))];
  for (const z of [-1, 1]) {
    const g = new PlaneGeometry(1, 1, 8, 9), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2, d = 0.5 - p.getY(i), rag = 1 - Math.abs(u) * 0.42 - (Math.round((u + 1) * 4) % 2) * 0.09;
      p.setXYZ(i, u * (0.15 - d * 0.03), 0.08 - d * 0.7 * rag, z * (0.172 + Math.sin(d * 2.4) * 0.075 - u * u * 0.05 + Math.cos(u * 7) * 0.008 * d));
    }
    g.computeVertexNormals();
    list.push(calm(g, 0.16));
  }
  for (const s of [1, -1]) list.push(put(calm(flesh([[0.1, 0.02, 0.02], [0.05, 0.075, 0.1], [-0.08, 0.082, 0.125], [-0.17, 0.05, 0.08], [-0.24, 0.004, 0.004]], 10, 2, [], 1.6)), s * 0.165, 0.02, 0, 0, 0, s * 0.2));
  return join(list);
}
const hips = () => join([flesh([[0.12, 0.05, 0.05], [0.08, 0.178, 0.132], [0, 0.198, 0.146], [-0.08, 0.196, 0.15], [-0.15, 0.13, 0.12], [-0.2, 0.04, 0.05]], 24, 3, [[0.09, -0.06, 0.14, 0.13, 0.03], [-0.09, -0.06, 0.14, 0.13, 0.03]])]);
function skull() {
  const list = [
    flesh([
      [0.335, 0.012, 0.012, 0, 0.02], [0.32, 0.062, 0.075, 0, 0.018], [0.27, 0.106, 0.128, 0, 0.012], [0.19, 0.118, 0.14, 0, 0.004], [0.13, 0.112, 0.132, 0, -0.002], [0.07, 0.1, 0.12, 0, -0.012],
      [0.02, 0.082, 0.096, 0, -0.03], [-0.02, 0.054, 0.056, 0, -0.058], [-0.032, 0.01, 0.01, 0, -0.06],
    ], 24, 4, [
      [0, 0.2, -0.14, 0.09, 0.02], [0.055, 0.205, -0.13, 0.055, 0.016], [-0.055, 0.205, -0.13, 0.055, 0.016], // brow
      [0.052, 0.16, -0.14, 0.045, -0.022], [-0.052, 0.16, -0.14, 0.045, -0.022], // sockets
      [0, 0.125, -0.15, 0.04, 0.026], [0.075, 0.11, -0.1, 0.05, 0.01], [-0.075, 0.11, -0.1, 0.05, 0.01], [0, 0.0, -0.1, 0.05, 0.012],
    ], 2.2),
  ];
  return join(list.map((g) => calm(g, 0.8)));
}
/** The same wild hair, only of the night, and streaming backwards. */
function mane() {
  const list = [];
  const add = (g, c, t) => { const m = new Mesh(g); m.position.set(t.x, t.y, t.z); m.rotation.set(t.rx, t.ry, t.rz); m.updateMatrix(); list.push(calm(g.applyMatrix4(m.matrix), 0.3)); };
  let n = 0;
  for (const [el, num, len, w, arc, lift, down, bend] of [
    [1.35, 6, 0.24, 0.09, 6.283, 1, 0.5, -0.3], [0.95, 11, 0.26, 0.084, 4.9, 1, 0.2, -0.22], [0.55, 12, 0.26, 0.08, 4.3, 1, -0.2, -0.1],
    [0.15, 11, 0.24, 0.072, 3.7, 0.9, -0.6, 0.05], [-0.25, 9, 0.22, 0.062, 3, 0.6, -0.9, 0.12],
  ]) for (let i = 0; i < num; i++) {
    const j = rnd(++n + 40) - 0.5, a = ((i + 0.5) / num - 0.5) * arc + j * 0.25, ce = Math.cos(el), sx = Math.sin(a), sz = Math.cos(a);
    lock(add, 0, sx * ce * 0.1, 0.2 + Math.sin(el) * 0.115, sz * ce * 0.12 + 0.02, sx * lift, down + j * 0.4, sz * lift + 0.35, len * (1 + j * 0.6), w, bend);
  }
  for (const [x, dx, len] of [[0.02, -0.2, 0.17], [-0.04, -0.35, 0.18], [0.065, 0.35, 0.18], [-0.085, -0.6, 0.17], [0.1, 0.6, 0.16]]) lock(add, 0, x, 0.29, -0.09, dx, -0.62, -0.42, len, 0.042, 0.05);
  return join(list);
}

// ------------------------------------------------------------------ all of him
const DEF = {
  id: 'eclipse',
  rig: { hipY: 1.02, hipW: 0.125, chest: [0, 0.12, 0], head: [0, 0.668, -0.02], shoulder: [0.348, 0.47, 0.005], eye: 1.98, scale: TITAN_SCALE, outline: 0.03, stride: 2.35 / TITAN_SCALE, bounce: 0.03, armSwing: 0.55, disc: 7 },
  build() {},
  extras,
};
export const buildTitan = () => buildRig(DEF, 0);

let geos = null;
// (shared: a friend's titan leaving must not throw them away)
const keep = (o) => { for (const g of Object.values(o)) g.userData.shared = true; return o; };
const shapes = () => (geos ||= keep({ torso: torso(), hips: hips(), sash: sash(), head: skull(), hair: mane(), armR: arm(1), armL: arm(-1), legR: leg(1), legL: leg(-1) }));

function extras(rig) {
  const B = rig.bones, G = shapes(), mat = skin();
  const U = mat.uniforms;
  U.sky.value = deepSky();
  U.veins.value = cracks();
  const body = [];
  for (const [bone, k] of [['chest', 'torso'], ['hips', 'hips'], ['hips', 'sash'], ['head', 'head'], ['head', 'hair'], ['armR', 'armR'], ['armL', 'armL'], ['legR', 'legR'], ['legL', 'legL']]) {
    const m = new Mesh(G[k], mat);
    B[bone].add(m);
    body.push(m);
  }
  const lightM = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  const hot = (bone, f) => { const p = new PartBuilder(); f(p); const m = new Mesh(p.build(), lightM); B[bone].add(m); return m; };

  // burning eyes, and the light that spills out of them
  hot('head', (p) => {
    for (const s of [1, -1]) {
      p.add(new CircleGeometry(1, 5).scale(0.034, 0.0125, 1).rotateY(Math.PI), 0xffffff, { x: s * 0.052, y: 0.158, z: -0.139, ry: s * -0.32, rz: s * 0.3 });
    }
  });
  // the black sun in his chest
  const glowTex = canvas(128, (g) => {
    const c = g.createRadialGradient(64, 64, 12, 64, 64, 64);
    c.addColorStop(0, 'rgba(255,255,255,1)'); c.addColorStop(0.25, 'rgba(255,255,255,.55)'); c.addColorStop(0.55, 'rgba(255,255,255,.14)'); c.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = c; g.fillRect(0, 0, 128, 128);
  });
  const haze = new MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false, fog: false });
  const core = new Group();
  const cp = new PartBuilder();
  cp.add(new TorusGeometry(0.062, 0.006, 6, 40), 0xffffff, {});
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.283, L = i % 3 ? 0.035 : 0.075;
    cp.add(new ConeGeometry(0.0055, L, 4), 0xffffff, { x: Math.sin(a) * (0.068 + L / 2), y: Math.cos(a) * (0.068 + L / 2), rz: -a });
  }
  const black = new Mesh(new CircleGeometry(0.06, 28).rotateY(Math.PI), new MeshBasicMaterial({ color: 0x000000 }));
  black.position.z = -0.008;
  const coreHaze = new Mesh(new PlaneGeometry(0.42, 0.42), haze);
  coreHaze.position.z = -0.004;
  core.add(new Mesh(cp.build(), lightM), black, coreHaze);
  core.position.set(0, 0.365, -0.222);
  core.rotation.x = 0.06;
  B.chest.add(core);
  for (const s of [1, -1]) {
    const h = new Mesh(new PlaneGeometry(0.2, 0.1), haze);
    h.position.set(s * 0.056, 0.158, -0.15);
    h.rotation.set(0, s * -0.32, s * 0.3);
    B.head.add(h);
  }

  // what is left of his coat: long torn tails of night
  const [tg, tailStep] = tails();
  const coat = new Mesh(tg, mat);
  coat.scale.set(1.02, 0.98, 1.05);
  coat.position.y = 0.05;
  coat.frustumCulled = false;
  B.hips.add(coat);

  // the ring, and rocks that have come loose from the ground and never fallen back
  const ring = new Group(), turn = new Group();
  const R = 0.72, rp = new PartBuilder(), lp = new PartBuilder();
  const band = join([calm(new TorusGeometry(R, 0.026, 8, 72))]);
  rp.add(new TorusGeometry(R - 0.034, 0.0055, 5, 72), 0xffffff, {});
  rp.add(new TorusGeometry(R + 0.034, 0.0045, 5, 72), 0xffffff, {});
  rp.add(new TorusGeometry(R + 0.11, 0.0025, 4, 72), 0xffffff, {});
  const moon = [];
  for (let i = 0; i < MOONS; i++) {
    const a = (i / MOONS) * Math.PI * 2, x = Math.sin(a) * R, y = Math.cos(a) * R;
    moon.push(calm(new SphereGeometry(0.078, 16, 12)).translate(x, y, 0));
    lp.add(new TorusGeometry(0.086, 0.0055, 5, 28), 0xffffff, { x, y });
    for (let k = 1; k < 5; k++) {
      const b = a + (k / 5) * (Math.PI * 2 / MOONS);
      rp.add(new ConeGeometry(0.008, k === 2 || k === 3 ? 0.09 : 0.05, 4), 0xffffff, { x: Math.sin(b) * (R + 0.075), y: Math.cos(b) * (R + 0.075), rz: -b });
    }
  }
  turn.add(new Mesh(band, mat), new Mesh(join(moon), mat), new Mesh(rp.build(), lightM), new Mesh(lp.build(), lightM));
  ring.add(turn);
  ring.position.set(0, 0.5, 0.42);
  B.chest.add(ring);
  const rocks = new Group(), rl = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 6.283 + rnd(i) * 0.4, r = 1.0 + rnd(i + 9) * 0.6, g = new IcosahedronGeometry(0.02 + rnd(i + 20) * 0.036, 0);
    g.scale(1, 0.7 + rnd(i + 5) * 0.9, 0.8);
    rl.push(g.rotateZ(rnd(i + 60) * 6).translate(Math.cos(a) * r, (rnd(i + 70) - 0.5) * 1.5, Math.sin(a) * r));
  }
  rocks.add(new Mesh(join(rl), mat));
  B.hips.add(rocks);

  for (const m of body) m.castShadow = true;
  let spin = 0, flow = 0;
  const fake = { speed: 0, grounded: true };
  return (r, c, dt, t, hero) => {
    syncRig(r, hero);
    U.t.value = t;
    U.heat.value = 1 + (r.heat || 0) * 1.6;
    if (r.sunDir) U.sun.value.copy(r.sunDir);
    lightM.color.copy(GOLD).multiplyScalar(2.3 + Math.sin(t * 2.1) * 0.35 + (r.heat || 0) * 2);
    haze.color.copy(GOLD).multiplyScalar(0.8 + Math.sin(t * 2.1) * 0.15 + (r.heat || 0));
    flow = damp(flow, Math.min(1, c.speed / 30), 2, dt);
    fake.speed = 4 + flow * 7;
    fake.grounded = c.grounded;
    tailStep(fake, dt, t * 0.55, r.a.lean);
    spin += dt * 0.09;
    turn.rotation.z = -spin;
    rocks.rotation.y = t * 0.08;
    rocks.position.y = 0.5 + Math.sin(t * 0.5) * 0.04;
    ring.position.y = 0.5 + Math.sin(t * 0.7) * 0.02;
    core.scale.setScalar(1 + Math.sin(t * 2.1) * 0.05 + (r.heat || 0) * 0.3);
  };
}
