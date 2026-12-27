// Weather over Novaport: sunshine, cloud, fog, rain and thunderstorms. The forecast is
// worked out from the clock (a new one every three minutes), so everyone in a
// multiplayer game gets the same weather without sending anything.
//
// Rain is one mesh of thin streaks animated entirely on the GPU: the streaks live in a
// box that follows the camera, so it costs one draw call and no per-frame uploads.
import { BufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Vector3, Color } from 'three';
import { settings } from '../core/settings.js';
import { sfx, setRain } from '../audio/audio.js';
import { NIGHT } from '../renderer/materials.js';

const SLOT = 180; // seconds per forecast
const BOX = 30; // the rain box (m)
const COUNTS = { low: 1100, medium: 2200, high: 3400 };

// grey: how much the sky and light dull. far: fog distance multiplier.
export const KINDS = {
  clear: { grey: 0, rain: 0, far: 1, name: 'Clear skies' },
  cloudy: { grey: 0.45, rain: 0, far: 0.95, name: 'Cloudy' },
  fog: { grey: 0.6, rain: 0, far: 0.42, name: 'Sea fog' },
  rain: { grey: 0.7, rain: 0.65, far: 0.8, name: 'Rain' },
  storm: { grey: 0.95, rain: 1, far: 0.68, name: 'Thunderstorm' },
};
const ODDS = ['clear', 'clear', 'clear', 'clear', 'cloudy', 'cloudy', 'rain', 'rain', 'fog', 'storm'];

/** What the clock says it should be right now. */
export function forecast(ms = Date.now()) {
  let n = Math.floor(ms / 1000 / SLOT) | 0;
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return ODDS[((n ^ (n >>> 15)) >>> 0) % ODDS.length];
}

const GREY = new Color(0x8d99a8);
const GREY_N = new Color(0x161b2c);
const _g = new Color();

export class Weather {
  constructor(city) {
    this.city = city;
    this.kind = 'clear';
    this.grey = 0;
    this.rain = 0;
    this.far = 1;
    this.checkT = 0;
    this.flash = 0;
    this.boltT = 5;
    this.thunderT = 0;
    this.cover = 1; // 0 when there's a roof over the camera
    this.coverT = 0;
    this.forced = new URLSearchParams(location.search).get('weather'); // debug
    this.mesh = null;
    this.time = 0;
    this._strike = false; // lightning to draw next frame
    this._snap = true;
  }

  setTier(name) {
    const n = COUNTS[name] ?? 520;
    if (this.n === n) return;
    this.n = n;
    this._build(n);
  }

  _build(n) {
    const old = this.mesh;
    // each streak is a quad: 4 vertices sharing a random home position
    const base = new Float32Array(n * 12), corner = new Float32Array(n * 8), idx = new Uint16Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * BOX, y = Math.random() * BOX, z = Math.random() * BOX;
      for (let k = 0; k < 4; k++) {
        base[i * 12 + k * 3] = x; base[i * 12 + k * 3 + 1] = y; base[i * 12 + k * 3 + 2] = z;
        corner[i * 8 + k * 2] = k & 1 ? 1 : -1;
        corner[i * 8 + k * 2 + 1] = k >> 1;
      }
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(base, 3));
    g.setAttribute('corner', new BufferAttribute(corner, 2));
    g.setIndex(new BufferAttribute(idx, 1));
    if (!this.mat) {
      this.mat = new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { t: { value: 0 }, eye: { value: new Vector3() }, amount: { value: 0 }, tint: { value: new Color(0xbfd4ea) } },
        vertexShader: `
          attribute vec2 corner; uniform float t; uniform vec3 eye; uniform float amount; varying float vA;
          void main() {
            float id = fract(position.x * 7.13 + position.z * 3.71);
            vec3 fall = vec3(-3.0, -30.0 - id * 8.0, 1.5);
            vec3 p = mod(position + fall * t - eye, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + eye;
            vec3 along = normalize(fall);
            vec3 side = normalize(cross(along, p - eye));
            float d = length(p - eye);
            p += along * corner.y * -1.15 + side * corner.x * (0.007 + d * 0.0016);
            vA = step(id, amount) * smoothstep(1.2, 3.5, d) * (1.0 - smoothstep(9.0, 15.0, d));
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: 'uniform vec3 tint; varying float vA; void main() { if (vA < 0.02) discard; gl_FragColor = vec4(tint, vA * 0.6); }',
      });
    }
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.city.scene.add(this.mesh);
    if (old) {
      old.removeFromParent();
      old.geometry.dispose();
    }
  }

  get name() {
    return KINDS[this.kind].name;
  }

  /** Simulation step, straight after DayNight has set the light for this moment. */
  update(dt) {
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 2;
      const w = this.forced || (settings.weather !== 'auto' ? settings.weather : forecast());
      this.kind = KINDS[w] ? w : 'clear';
    }
    this.apply(dt);
    // lightning
    if (this.kind === 'storm' && this.rain > 0.7) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = 5 + Math.random() * 9;
        this.flash = 1;
        this.thunderT = 0.5 + Math.random() * 1.3;
        this._strike = true;
      }
    }
    if (this.thunderT > 0) {
      this.thunderT -= dt;
      if (this.thunderT <= 0) sfx('thunder');
    }
  }

  /** Blend towards the forecast and dull (or flash) the light. */
  apply(dt) {
    const K = KINDS[this.kind];
    const k = this._snap ? 1 : 1 - Math.exp(-dt * 0.35);
    this._snap = false;
    this.grey += (K.grey - this.grey) * k;
    this.rain += (K.rain - this.rain) * k;
    this.far += (K.far - this.far) * k;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.6);
    const c = this.city, g = this.grey;
    const fog = c.scene.fog;
    if (g > 0.004) {
      _g.copy(GREY).lerp(GREY_N, NIGHT.value);
      fog.color.lerp(_g, g * 0.85);
      c.scene.background.copy(fog.color);
      c.sky.material.color.lerp(_g, g * 0.7);
      c.sun.intensity *= 1 - g * 0.42;
      c.hemi.intensity *= 1 - g * 0.12;
    }
    if (this.flash > 0) {
      const f = this.flash * (Math.sin(this.flash * 26) * 0.4 + 0.6);
      c.hemi.intensity += f * 1.6;
      c.sky.material.color.addScalar(f * 0.35);
    }
    if (c.fogFar) {
      fog.far = c.fogFar * this.far;
      fog.near = c.fogFar * 0.5 * this.far * (this.far < 0.6 ? 0.35 : 1);
    }
  }

  /** A forked bolt from the clouds, somewhere ahead of the camera. */
  _bolt(cam, fx) {
    this._strike = false;
    const e = cam.matrixWorld.elements;
    const a = Math.atan2(-e[8], -e[10]) + (Math.random() - 0.5) * 1.1, r = 130 + Math.random() * 90;
    let x = cam.position.x + Math.sin(a) * r, y = 190, z = cam.position.z + Math.cos(a) * r;
    for (let i = 0; i < 6; i++) {
      const nx = x + (Math.random() - 0.5) * 26, ny = y - 32, nz = z + (Math.random() - 0.5) * 26;
      fx.beam(x, y, z, nx, ny, nz, 1.1 - i * 0.1, 0xe8f0ff, 0.28, 6);
      if (i === 2) fx.beam(nx, ny, nz, nx + 24, ny - 34, nz + 10, 0.5, 0xc8d8ff, 0.22, 4);
      x = nx; y = ny; z = nz;
    }
  }

  /** Render rate: the streaks follow the camera; no rain under a roof. */
  render(dt, cam, world, fx, hero) {
    const amt = this.rain;
    const m = this.mesh;
    if (!m) return;
    if (this._strike) this._bolt(cam, fx);
    if (amt < 0.02) {
      if (m.visible) { m.visible = false; setRain(0); }
      return;
    }
    this.time = (this.time + dt) % 3600;
    const p = cam.position;
    this.coverT -= dt;
    if (this.coverT <= 0) {
      this.coverT = 0.25;
      this.covered = p.y < 200 && world.raycast(p.x, p.y + 0.3, p.z, 0, 1, 0, 60, 0, 0) < 59;
      setRain(amt * (this.covered ? 0.35 : 1));
    }
    this.cover += ((this.covered ? 0 : 1) - this.cover) * Math.min(1, dt * 5);
    const u = this.mat.uniforms;
    u.t.value = this.time;
    u.eye.value.copy(p);
    u.amount.value = amt * this.cover;
    u.tint.value.setHex(NIGHT.value > 0.5 ? 0x7f93b8 : 0xcfe0f2);
    m.visible = this.cover > 0.03 && !(this.city.dayNight?.well > 0); // (no rain in STARWELL)
    // little splashes on the ground around the hero
    if (dt > 0 && m.visible && hero && Math.random() < dt * 30 * amt) {
      const a = Math.random() * 6.283, r = 2 + Math.random() * 9;
      const x = hero.x + Math.cos(a) * r, z = hero.z + Math.sin(a) * r;
      const y = world.groundHeight(x, z, 0.2, hero.y + 3);
      if (Math.abs(y - hero.y) < 5) fx.particle(x, y + 0.05, z, (Math.random() - 0.5) * 1.5, 1.8, (Math.random() - 0.5) * 1.5, 0.22, 0.05, 0.015, 0xdcebfa, false, 0, 9);
    }
  }
}
