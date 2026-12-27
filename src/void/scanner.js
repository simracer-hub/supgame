// VOID's scanner. Tap a target (or hold a finger on it, or keep the crosshair on it in first
// person) and a golden beam sweeps it for a second and a half; then its report opens. Things
// already scanned aren't scanned again by a passing tap, only by holding.
import { Vector3 } from 'three';
import { sfx } from '../audio/audio.js';
import { settings } from '../core/settings.js';
import { ScanPanel } from './scanPanel.js';
import { foeReport, foeKey, bossReport, bossIdOf } from './reports.js';

export const RANGE = 60; // metres
const TIME = 1.5;
const HOLD = 0.5; // seconds a finger rests on something
const AIM = 1; // seconds the crosshair rests on something
const AIM_COS = Math.cos((3.2 * Math.PI) / 180);
const RADIUS = 95; // px, the same forgiving touch as locking on
const GOLD = 0xffcf5a;

const _p = new Vector3();
const _f = new Vector3();

export class Scanner {
  constructor(ai) {
    this.ai = ai;
    this.s = ai.s;
    this.panel = new ScanPanel(ai.hud.el);
    this.list = ai.scanned; // key -> { report, at }: everything scanned so far (voidAI keeps it)
    this.target = null;
    this.t = 0;
    this.ringT = 0;
    this.beam = null;
    this.aimT = 0;
    this.aimed = null;
    this.look = 0;
    this.press = { on: false, id: 0, x: 0, y: 0, t: 0 };
    const st = this.press;
    this._down = (e) => {
      if (e.target?.closest?.('.cbtn, button, .screen')) return;
      const right = e.clientX > window.innerWidth * 0.45;
      if (right === settings.leftHanded && e.pointerType === 'touch') return; // the joystick's side
      st.on = true; st.id = e.pointerId; st.x = e.clientX; st.y = e.clientY; st.t = 0;
    };
    this._move = (e) => { if (st.on && e.pointerId === st.id && Math.abs(e.clientX - st.x) + Math.abs(e.clientY - st.y) > 16) st.on = false; };
    this._up = (e) => { if (e.pointerId === st.id) st.on = false; };
    window.addEventListener('pointerdown', this._down, true);
    window.addEventListener('pointermove', this._move, true);
    window.addEventListener('pointerup', this._up, true);
    window.addEventListener('pointercancel', this._up, true);
  }

  destroy() {
    this.cancel();
    this.panel.destroy();
    window.removeEventListener('pointerdown', this._down, true);
    window.removeEventListener('pointermove', this._move, true);
    window.removeEventListener('pointerup', this._up, true);
    window.removeEventListener('pointercancel', this._up, true);
  }

  // ------------------------------------------------------------------ choosing
  /** Which report this target has. */
  key(t) {
    if (t.boss) return 'b:' + bossIdOf(t);
    return this.ai.players?.keyOf(t) || foeKey(t);
  }

  /** The thing nearest a point on the screen (px), or null. */
  at(x, y) {
    const s = this.s, W = s.gr.width, H = s.gr.height, cam = s.camera;
    let best = null, bd = RADIUS * RADIUS;
    const see = (t) => {
      _p.set(t.position.x, t.position.y + (t.lockHeight ?? t.height * 0.6), t.position.z).project(cam);
      if (_p.z > 1) return;
      const d = ((_p.x * 0.5 + 0.5) * W - x) ** 2 + ((-_p.y * 0.5 + 0.5) * H - y) ** 2;
      if (d < bd) { bd = d; best = t; }
    };
    const ts = s.combat.targets;
    for (let i = 0; i < ts.length; i++) if (ts[i].alive && !ts[i].unseen && !ts[i].prop && !ts[i].rp) see(ts[i]);
    this.ai.players?.each(see);
    return best;
  }

  /** A tap on the world. locked: the lock-on it left behind (null: it let go of one). */
  tap(x, y, locked) {
    if (this.panel.hit(x, y)) { this.panel.close(); return; }
    const t = this.at(x, y);
    if (!t) return;
    const pl = this.ai.players?.isPlayer(t);
    if (!pl && !locked) return; // that tap let go of a lock
    if (this.list.has(this.key(t))) return;
    this.start(t);
  }

  _held() {
    const s = this.s, st = this.press;
    if (s.grip.mode || s.hero.wantsTap) return;
    const t = this.at(st.x, st.y);
    if (t) this.start(t);
  }

  // ------------------------------------------------------------------ scanning
  start(t) {
    if (this.target === t) return;
    const p = this.s.ctrl.pos, ai = this.ai;
    if ((t.position.x - p.x) ** 2 + (t.position.y - p.y) ** 2 + (t.position.z - p.z) ** 2 > RANGE * RANGE) {
      ai.hear('scanFar');
      return;
    }
    const pl = ai.players?.isPlayer(t);
    if (pl && !ai.players.may(t)) return; // (says why)
    this.cancel();
    this.target = t;
    this.uid = t.uid;
    this.t = 0;
    this.ringT = 0;
    if (pl) ai.players.begin(t);
    sfx('scan', undefined, undefined, undefined, 0.6);
  }

  cancel() {
    this.target = null;
    if (this.beam) this.s.fx.endBeam(this.beam);
    this.beam = null;
  }

  _finish() {
    const t = this.target, ai = this.ai;
    this.cancel();
    sfx('scanDone', undefined, undefined, undefined, 0.5);
    const r = ai.players?.isPlayer(t) ? ai.players.report(t) : t.boss ? bossReport(t) : foeReport(t);
    if (!r) return;
    this.list.delete(r.key); // newest last
    this.list.set(r.key, r);
    _p.copy(t.position).project(this.s.camera);
    ai.showReport(r, _p.z < 1 ? Math.min(1, Math.max(0, _p.x * 0.5 + 0.5)) : 0.5);
  }

  /** Every frame. */
  update(dt) {
    this.panel.update(dt);
    const st = this.press;
    if (st.on && (st.t += dt) >= HOLD) {
      st.on = false;
      this._held();
    }
    if (this.target) this._sweep(dt);
    else {
      this.look -= dt;
      if (this.look <= 0) {
        this.look = 0.1;
        this._aim(0.1);
      }
    }
  }

  /** First person: resting the crosshair on something new. */
  _aim(dt) {
    const s = this.s;
    if (!s.cam.inFirst || s.grip.mode || s.hero.wantsTap || this.panel.open) { this.aimT = 0; return; }
    const cam = s.camera;
    cam.getWorldDirection(_f);
    let best = null, bd = AIM_COS;
    const see = (t) => {
      _p.set(t.position.x - cam.position.x, t.position.y + (t.lockHeight ?? t.height * 0.6) - cam.position.y, t.position.z - cam.position.z);
      const d = _p.length();
      if (d > RANGE || d < 1) return;
      const k = _p.dot(_f) / d;
      if (k > bd) { bd = k; best = t; }
    };
    const ts = s.combat.targets;
    for (let i = 0; i < ts.length; i++) if (ts[i].alive && !ts[i].unseen && !ts[i].prop && !ts[i].rp) see(ts[i]);
    this.ai.players?.each(see);
    if (!best || best !== this.aimed || this.list.has(this.key(best))) {
      this.aimed = best;
      this.aimT = 0;
      return;
    }
    this.aimT += dt;
    if (this.aimT >= AIM) {
      this.aimT = -3; // (don't try again at once if it was refused)
      this.start(best);
    }
  }

  _sweep(dt) {
    const s = this.s, t = this.target, p = s.ctrl.pos;
    const d2 = (t.position.x - p.x) ** 2 + (t.position.z - p.z) ** 2;
    if (t.alive === false || t.unseen || t.uid !== this.uid || d2 > (RANGE * 1.4) ** 2) { this.cancel(); return; }
    this.t += dt;
    if (this.t >= TIME) { this._finish(); return; }
    // the light runs up and down it twice, from the core on his chest
    const k = 0.5 - 0.5 * Math.cos((this.t / TIME) * Math.PI * 4);
    const y = t.position.y + 0.1 + (t.height || 1.8) * k;
    const h = s.hero, hd = s.cam.inFirst ? s.cam.yaw : s.ctrl.heading;
    const ox = p.x + Math.sin(hd) * 0.3, oz = p.z - Math.cos(hd) * 0.3, oy = p.y + 1.18 * h.scale;
    if (!this.beam) {
      const was = s.fx.sound;
      s.fx.sound = false; // (it has a sound of its own)
      this.beam = s.fx.beam(ox, oy, oz, t.position.x, y, t.position.z, 0.05, GOLD, -1, 2.4);
      s.fx.sound = was;
    } else s.fx.setBeam(this.beam, ox, oy, oz, t.position.x, y, t.position.z);
    this.ringT -= dt;
    if (this.ringT <= 0) {
      this.ringT = 0.07;
      const r = (t.radius || 0.5) + 0.45;
      s.fx.ring(t.position.x, y, t.position.z, r, r * 1.04, 0.16, GOLD, 1.6, 2);
    }
  }
}
