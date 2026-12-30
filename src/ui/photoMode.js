// Photo mode: the city holds still while you orbit the hero, pick a pose, a filter and a
// comic frame, then save the picture (share sheet on iPad and iPhone, download elsewhere).
// Filters are colour matrices: the same numbers drive the live preview and the saved file.
import { html, uiRoot, onPress, toast } from './dom.js';
import { EMOTES, EMOTE_DUR } from '../heroes/emotes.js';
import { track, feats } from '../game/feats.js';
import { sfx } from '../audio/audio.js';
import { KINDS } from '../world/weather.js';
import { settings } from '../core/settings.js';

const FILTERS = [
  ['None', ''], ['Comic', 'saturate(1.7) contrast(1.25)'], ['Sunny', 'sepia(0.3) saturate(1.4) brightness(1.08)'],
  ['Noir', 'grayscale(1) contrast(1.45)'], ['Retro', 'sepia(0.75) contrast(1.05)'], ['Cold', 'saturate(0.8) hue-rotate(-14deg) brightness(1.03)'], ['Neon', 'saturate(2.2) hue-rotate(18deg) contrast(1.15)'],
];
const FRAMES = ['None', 'Comic', 'Polaroid', 'Wide'];
const TIMES = [['Now', -1], ['Dawn', 0.02], ['Day', 0.2], ['Sunset', 0.49], ['Night', 0.75]];
const POSES = [['Hero', null], ...EMOTES.map((e) => [e.name, e.id])];

export class PhotoMode {
  /** @param {object} s session (paused)  @param {() => void} onClose */
  constructor(s, onClose) {
    this.s = s;
    this.onClose = onClose;
    this.yaw = s.ctrl.heading + Math.PI + 0.35; // start in front of the hero
    this.pitch = -0.05;
    this.dist = 5 * s.hero.scale;
    this.big = Math.max(1, s.hero.scale / 1.2); // (a titan needs a longer selfie stick)
    this.up = 0;
    this.fov = 55;
    this.filter = 0;
    this.frame = 0;
    this.pose = 0;
    this.poseT = 0;
    this.day = s.arena.dayNight ? s.arena.dayNight.t : 0;
    this.weather = s.arena.weather?.kind;
    this.ptrs = new Map();
    this.dt = 0; // the game is paused, so poses run on their own clock
    this.clock = s.time;
    this._last = performance.now();
    this._ui();
    s.hud.el.style.visibility = 'hidden';
  }

  _ui() {
    const city = !!this.s.arena.dayNight;
    const el = (this.el = html(`
      <div class="photo">
        <div class="ph-drag"></div>
        <div class="ph-frame"></div>
        <div class="ph-side">
          <button class="btn small" data-c="pose"></button>
          <button class="btn small" data-c="filter"></button>
          <button class="btn small" data-c="frame"></button>
          ${city ? '<button class="btn small" data-c="time"></button><button class="btn small" data-c="weather"></button>' : ''}
          <label>Zoom <input type="range" data-r="dist" min="${1.6 * this.big}" max="${16 * this.big}" step="0.1"></label>
          <label>Lens <input type="range" data-r="fov" min="22" max="95" step="1"></label>
          <label>Height <input type="range" data-r="up" min="-1" max="3" step="0.05"></label>
        </div>
        <button class="btn small ph-exit">Back</button>
        <button class="ph-shutter" aria-label="Take the photo"><i></i></button>
        <div class="ph-tip">Drag to look around, pinch to zoom</div>
      </div>`));
    uiRoot().appendChild(el);
    this.canvas = this.s.gr.renderer.domElement;
    const names = { pose: () => 'Pose: ' + POSES[this.pose][0], filter: () => 'Filter: ' + FILTERS[this.filter][0], frame: () => 'Frame: ' + FRAMES[this.frame], time: () => 'Time: ' + TIMES[this.time][0], weather: () => KINDS[this.weather]?.name || 'Weather' };
    this.time = 0;
    const label = (b) => { b.textContent = names[b.dataset.c](); };
    for (const b of el.querySelectorAll('[data-c]')) {
      label(b);
      onPress(b, () => {
        sfx('ui');
        const c = b.dataset.c;
        if (c === 'pose') {
          this.pose = (this.pose + 1) % POSES.length;
          this.poseT = 0;
          this._pose();
        } else if (c === 'filter') {
          this.filter = (this.filter + 1) % FILTERS.length;
          this.canvas.style.filter = FILTERS[this.filter][1];
        } else if (c === 'frame') {
          this.frame = (this.frame + 1) % FRAMES.length;
          this._frame();
        } else if (c === 'time') {
          this.time = (this.time + 1) % TIMES.length;
          const D = this.s.arena.dayNight, t = TIMES[this.time][1];
          D.t = t < 0 ? this.day : t;
          this._light();
        } else {
          const ks = Object.keys(KINDS);
          this.weather = ks[(ks.indexOf(this.weather) + 1) % ks.length];
          this._light();
        }
        label(b);
      });
    }
    for (const r of el.querySelectorAll('[data-r]')) {
      r.value = this[r.dataset.r];
      r.addEventListener('input', () => { this[r.dataset.r] = +r.value; });
    }
    this.zoomEl = el.querySelector('[data-r=dist]');
    // orbit with one finger (or the mouse), pinch with two
    const pad = el.querySelector('.ph-drag');
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { pad.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      this.pinch = 0;
      el.querySelector('.ph-tip').classList.add('gone');
    });
    pad.addEventListener('pointermove', (e) => {
      const p = this.ptrs.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      p[0] = e.clientX; p[1] = e.clientY;
      if (this.ptrs.size === 1) {
        this.yaw += dx * 0.0055 * settings.camSensitivity;
        this.pitch = Math.max(-1.35, Math.min(1.2, this.pitch - dy * 0.0045 * settings.camSensitivity));
      } else if (this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (this.pinch) this._zoom(this.pinch / d);
        this.pinch = d;
      }
    });
    const up = (e) => { this.ptrs.delete(e.pointerId); this.pinch = 0; };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad.addEventListener('wheel', (e) => { e.preventDefault(); this._zoom(1 + e.deltaY * 0.001); }, { passive: false });
    onPress(el.querySelector('.ph-exit'), () => this.close());
    onPress(el.querySelector('.ph-shutter'), () => this.snap());
    this._key = (e) => {
      if (e.code === 'Escape') { e.stopPropagation(); this.close(); }
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); this.snap(); }
    };
    window.addEventListener('keydown', this._key, true);
  }

  _zoom(f) {
    this.dist = Math.max(1.6 * this.big, Math.min(16 * this.big, this.dist * f));
    this.zoomEl.value = this.dist;
  }

  _light() {
    const a = this.s.arena, W = a.weather;
    a.dayNight.apply();
    if (W) {
      W.kind = this.weather;
      W._snap = true;
      W.apply(0);
    }
  }

  _pose() {
    const id = POSES[this.pose][1];
    this.s.hero.rig.play(id || 'none', id ? 99 : 0.01);
  }

  _frame() {
    this.el.querySelector('.ph-frame').className = 'ph-frame f' + this.frame;
  }

  /** Every rendered frame: replaces the normal camera. */
  apply(cam, focus) {
    const s = this.s, id = POSES[this.pose][1], now = performance.now();
    this.dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this.clock += this.dt;
    this.poseT += this.dt;
    if (id && this.poseT > EMOTE_DUR[id] - 0.05) { this.poseT = 0; this._pose(); }
    const cp = Math.cos(this.pitch), eye = s.hero.eyeHeight * 0.72 + this.up;
    const dx = Math.sin(this.yaw) * cp, dy = Math.sin(this.pitch), dz = -Math.cos(this.yaw) * cp;
    // don't go through walls or the ground
    const fy = focus.y + eye;
    const d = Math.max(1.2, Math.min(this.dist, s.arena.world.raycast(focus.x, fy, focus.z, -dx, -dy, -dz, this.dist + 0.3, 0.2, 0) - 0.25));
    cam.position.set(focus.x - dx * d, fy - dy * d, focus.z - dz * d);
    cam.up.set(0, 1, 0);
    cam.lookAt(focus.x, fy, focus.z);
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  snap() {
    if (this.busy) return;
    this.busy = true;
    // draw a fresh frame and copy it straight away (the canvas isn't kept between frames)
    const s = this.s, src = this.canvas;
    s.render(1, 0);
    const wide = this.frame === 3, pol = this.frame === 2;
    const W = src.width, H = src.height, pad = this.frame === 1 ? Math.round(W * 0.018) : pol ? Math.round(W * 0.035) : 0;
    const cv = document.createElement('canvas');
    cv.width = W + pad * 2;
    cv.height = H + pad * 2 + (pol ? Math.round(H * 0.13) : 0);
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = this.frame === 1 ? '#111018' : '#fffaf0';
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(src, pad, pad);
    const f = FILTERS[this.filter][1];
    if (f) {
      const im = g.getImageData(pad, pad, W, H);
      recolour(im.data, matrixOf(f));
      g.putImageData(im, pad, pad);
    }
    const name = s.hero.def.name, font = (px) => `italic 900 ${Math.round(px)}px "Arial Black", Impact, sans-serif`;
    if (wide) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, H * 0.11);
      g.fillRect(0, H * 0.89, W, H * 0.11);
    }
    if (this.frame === 1) {
      g.font = font(H * 0.055);
      const t = name.toUpperCase() + '!', w = g.measureText(t).width + H * 0.06;
      g.save();
      g.translate(pad * 1.6, pad * 1.6);
      g.rotate(-0.015);
      g.fillStyle = '#ffd23f';
      g.strokeStyle = '#111018';
      g.lineWidth = H * 0.007;
      g.fillRect(0, 0, w, H * 0.085);
      g.strokeRect(0, 0, w, H * 0.085);
      g.fillStyle = '#111018';
      g.fillText(t, H * 0.03, H * 0.063);
      g.restore();
    }
    g.fillStyle = pol ? '#111018' : '#ffffff';
    g.font = font(pol ? H * 0.06 : H * 0.026);
    g.textAlign = pol ? 'center' : 'right';
    if (!pol) { g.shadowColor = '#000'; g.shadowBlur = H * 0.008; }
    g.fillText(pol ? `${name}, Novaport City` : 'NOVAPORT HEROES', pol ? cv.width / 2 : W + pad - H * 0.02, pol ? H + pad * 2 + H * 0.06 : H + pad - H * (wide ? 0.04 : 0.02));
    sfx('shutter');
    const fl = html('<div class="ph-flash"></div>');
    this.el.appendChild(fl);
    setTimeout(() => fl.remove(), 350);
    cv.toBlob((blob) => this._save(blob), 'image/jpeg', 0.92);
    track('photos');
    feats.flush();
  }

  _save(blob) {
    this.busy = false;
    if (!blob || !this.el.isConnected) return;
    this.el.querySelector('.ph-result')?.remove();
    const url = URL.createObjectURL(blob);
    const file = typeof File === 'function' ? new File([blob], 'novaport-heroes.jpg', { type: 'image/jpeg' }) : null;
    const share = !!(file && navigator.canShare?.({ files: [file] }));
    const r = html(`<div class="ph-result"><img alt="Your photo"><div><button class="btn small" data-a="save">${share ? 'Save or share' : 'Download'}</button><button class="btn small" data-a="x">Another</button></div></div>`);
    r.querySelector('img').src = url;
    this.el.appendChild(r);
    const gone = () => { r.remove(); URL.revokeObjectURL(url); };
    // the share sheet needs a real tap (click), not a pointerdown
    r.querySelector('[data-a=save]').addEventListener('click', () => {
      if (share) navigator.share({ files: [file] }).then(() => toast('Photo saved!'), () => {});
      else {
        const a = document.createElement('a');
        a.href = url;
        a.download = 'novaport-heroes.jpg';
        a.click();
        toast('Photo saved!');
      }
    });
    onPress(r.querySelector('[data-a=x]'), gone);
  }

  close() {
    const s = this.s, a = s.arena;
    window.removeEventListener('keydown', this._key, true);
    this.canvas.style.filter = '';
    this.el.remove();
    s.hud && (s.hud.el.style.visibility = '');
    s.photo = null;
    s.hero.rig.play('none', 0.01);
    if (a.dayNight) {
      if (this.time) a.dayNight.t = this.day;
      if (a.weather) { a.weather.checkT = 0; a.weather._snap = true; }
      a.dayNight.apply();
      a.weather?.update(0);
    }
    this.onClose?.();
  }
}

// ------------------------------------------------------------------ CSS filter -> colour matrix
const mul = (a, b) => {
  const o = new Array(12).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  return o;
};
const lerpId = (m, k) => m.map((v, i) => (i % 5 === 0 ? 1 : 0) * (1 - k) + v * k);
const SEPIA = [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0];
const sat = (s) => [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0];
const FN = {
  saturate: sat,
  grayscale: (v) => sat(1 - v),
  sepia: (v) => lerpId(SEPIA, v),
  brightness: (v) => [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0],
  contrast: (v) => { const o = 127.5 * (1 - v); return [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o]; },
  'hue-rotate': (deg) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0,
      0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0,
      0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0];
  },
};
export function matrixOf(css) {
  let m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  for (const [, f, v] of css.matchAll(/([a-z-]+)\((-?[\d.]+)/g)) m = mul(FN[f](+v), m);
  return m;
}
function recolour(d, m) {
  // d is a Uint8ClampedArray: writes clamp by themselves
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
    d[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
    d[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
  }
}
