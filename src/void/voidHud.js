// VOID's holographic overlay: corner brackets and scan lines round the screen, floating tags
// on enemies, a small suit readout, and brackets that close on whatever GRIP or WARP is
// about to use. In first person it all sits inside his visor. Settings > VOID turns it off.
//
// None of it takes touches. Every element exists from the start; per frame it only moves a
// few of them (transforms), and words are rewritten only when they change.
import { Vector3 } from 'three';
import { html, setText } from '../ui/dom.js';
import { ui } from '../ui/uiScale.js';
import { DISTRICTS } from '../world/map.js';
import { ELITES } from '../combat/enemies/kinds.js';
import { MODE_FLY } from '../heroes/controller.js';
import { typeOf } from '../game/powerTypes.js';
import { threatOf, bossTag } from './reports.js';

const TAGS = 6;
const SEE = 40; // metres
const STAY = 5; // seconds a tag stays after an enemy comes into range
const _p = new Vector3();

export class VoidHud {
  constructor(ai) {
    this.ai = ai;
    this.s = ai.s;
    this.el = html(`<div class="void-hud"><i class="vh-lines"></i><i class="vh-sweep"></i><i class="vh-glass"></i><u></u><u></u><u></u><u></u>
      <div class="vh-stat"><b></b><span></span></div>
      <div class="vh-ret"><u></u><u></u><u></u><u></u><b></b></div>
      ${'<div class="vtag"><b></b><span></span></div>'.repeat(TAGS)}</div>`);
    ai.hud.el.prepend(this.el);
    this.a = this.el.querySelector('.vh-stat b');
    this.b = this.el.querySelector('.vh-stat span');
    this.ret = this.el.querySelector('.vh-ret');
    this.retText = this.ret.querySelector('b');
    this.tags = [...this.el.querySelectorAll('.vtag')].map((el) => ({ el, b: el.querySelector('b'), s: el.querySelector('span'), t: null, on: false, x: -1, y: -1 }));
    this.pickT = 0;
    this.statT = 0;
    this.pick = { on: false, x: 0, y: 0, z: 0, r: 1, text: '' };
    this._ret = false;
    this._fp = null;
    this._shown = null;
    this._rs = '';
  }

  destroy() { this.el.remove(); }

  /** on: the overlay is wanted and nothing is covering the game. */
  render(dt, on) {
    if (on !== this._shown) {
      this._shown = on;
      this.el.classList.toggle('on', on);
      this.ai.hud.el.classList.toggle('void-on', on);
    }
    if (!on) return;
    const s = this.s, fp = !!s.cam.inFirst;
    if (fp !== this._fp) {
      this._fp = fp;
      this.el.classList.toggle('visor', fp);
    }
    this.statT -= dt;
    if (this.statT <= 0) {
      this.statT = 0.4;
      this._stat();
      this._choose();
    }
    const W = s.gr.width / ui.hud, H = s.gr.height / ui.hud, cam = s.camera;
    for (let i = 0; i < TAGS; i++) this._place(this.tags[i], cam, W, H);
    this._reticle(dt, cam, W, H);
  }

  // ------------------------------------------------------------------ suit readout
  _stat() {
    const s = this.s, h = s.hero, st = h.state, sh = s.shadows;
    let used = 0, act = '';
    const add = (on, name) => { if (on) { used++; act += (act ? ' + ' : '') + name; } };
    add(st.frozen, 'FREEZE'); add(st.tm === 1, 'SLOW'); add(st.tm === 2, 'FAST'); add(st.back, 'REWIND');
    add(st.far, 'FARAWAY'); add(st.shade, 'SHADE'); add(sh.out, 'ARMY'); add(!!sh.titan, 'GLOAM'); add(sh.domT > 0, 'TOTALITY');
    add(s.grip.mode, 'GRIP'); add(st.warpArmed > 0, 'WARP'); add(s.ctrl.rush > 0.4, 'SPEED'); add(s.ctrl.mode === MODE_FLY, 'FLIGHT');
    const out = Math.max(35, 100 - used * 8 - (st.novaT > 0 ? 40 : 0));
    setText(this.a, `CORE ${out}% \u00b7 ${sh.big.on ? 'TITAN' : typeOf(sh.type).name}${act ? ' \u00b7 ' + act : ''}`);
    const ev = s.events.ev, m = s.missions.active, p = s.ctrl.pos;
    const near = m ? m.mission.name : ev ? `${ev.title || ev.def.title} ${Math.round(Math.hypot(s.events.mx - p.x, s.events.mz - p.z) / 10) * 10} m` : 'All quiet';
    const d = DISTRICTS[s.district];
    setText(this.b, `${d ? d.name : 'Novaport'} \u00b7 ${near}`);
  }

  // ------------------------------------------------------------------ enemy tags
  _choose() {
    const s = this.s, p = s.ctrl.pos, now = this.ai.t, tags = this.tags;
    for (const g of tags) {
      const t = g.t;
      if (t && (!this._wants(t, p, now) || t.uid !== g.uid)) g.t = null;
    }
    const boss = s.missions.boss;
    if (boss?.alive && !tags.some((g) => g.t === boss)) this._give(boss);
    const es = s.enemies.active;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!this._wants(e, p, now) || tags.some((g) => g.t === e)) continue;
      if (!this._give(e)) break;
    }
    for (const g of tags) if (g.t) this._words(g);
  }

  _give(t) {
    const g = this.tags.find((q) => !q.t);
    if (!g) return false;
    g.t = t;
    g.uid = t.uid;
    return true;
  }

  /** A tag shows for a few seconds after something comes into range; the one locked on to keeps it. */
  _wants(t, p, now) {
    if (!t.alive || t.unseen) return false;
    if (t.boss) return this.s.missions.boss === t;
    if (t.prop) return false;
    const d2 = (t.position.x - p.x) ** 2 + (t.position.z - p.z) ** 2;
    if (d2 > SEE * SEE) {
      if (t._vu === t.uid && d2 > SEE * SEE * 1.7) t._vu = -1; // gone far enough to be news again
      return false;
    }
    if (t === this.s.cam.lockTarget) return true;
    if (t._vu !== t.uid) { t._vu = t.uid; t._vt = now; }
    return now - t._vt < STAY;
  }

  _words(g) {
    const t = g.t;
    if (t.boss) {
      setText(g.b, t.def.name.toUpperCase());
      setText(g.s, bossTag(t));
      return;
    }
    const k = t.kind;
    setText(g.b, (t.elite ? ELITES[t.elite].name + ' ' : '') + (k?.name || 'Bot').toUpperCase());
    setText(g.s, k?.guard ? (t.stun > 0 ? 'OPEN' : 'SHIELDED') : 'THREAT ' + threatOf(t));
  }

  _place(g, cam, W, H) {
    const t = g.t;
    let on = !!t && t.alive;
    let x = 0, y = 0;
    if (on) {
      _p.set(t.position.x, t.position.y + (t.height || 1.8) + (t.boss ? 0.6 : 0.95), t.position.z).project(cam);
      on = _p.z < 1 && _p.x > -1 && _p.x < 1 && _p.y > -1 && _p.y < 1;
      x = Math.round((_p.x * 0.5 + 0.5) * W);
      y = Math.round(Math.max(this.s.missions.boss ? 206 : 150, (-_p.y * 0.5 + 0.5) * H));
      // side by side in the distance: stack them instead of printing one over another
      for (let i = 0; i < TAGS; i++) {
        const o = this.tags[i];
        if (o === g) break;
        if (o.on && Math.abs(o.x - x) < 150 && Math.abs(o.y - y) < 42) y = o.y - 42;
      }
      if (y < (this.s.missions.boss ? 200 : 120)) on = false; // no room left up there
    }
    if (on !== g.on) {
      g.on = on;
      g.el.classList.toggle('on', on);
    }
    if (on && (x !== g.x || y !== g.y)) {
      g.x = x; g.y = y;
      g.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
  }

  // ------------------------------------------------------------------ GRIP and WARP brackets
  _target() {
    const s = this.s, G = s.grip, q = this.pick;
    q.on = false;
    if (s.hero.state.warpArmed > 0) {
      if (!s._screenPoint(0.5, 0.5, _p, 220)) return;
      const p = s.ctrl.pos;
      q.on = true; q.x = _p.x; q.y = _p.y + 0.9; q.z = _p.z; q.r = 1.1;
      q.text = `WARP ${Math.round(Math.hypot(_p.x - p.x, _p.y - p.y, _p.z - p.z))} m`;
      return;
    }
    if (!G.mode) return;
    if (G.holding) {
      const r = G.ref;
      q.on = true;
      q.r = G.kind === 3 ? r.R : r.radius ? r.radius + 0.8 : 1.6;
      q.text = 'HELD';
      return;
    }
    if (G._pickAt(0.5, 0.5, 170)) {
      G._pickPos(_p);
      const r = G._pr;
      q.on = true; q.x = _p.x; q.y = _p.y; q.z = _p.z;
      q.r = r.height ? r.height * 0.6 : G._pcar || r.T?.car ? 2.4 : 0.8;
      q.text = r.kind?.name ? r.kind.name.toUpperCase() : G._pcar || r.T?.car ? 'VEHICLE' : 'OBJECT';
    } else if (G.pickBox >= 0) {
      const w = s.arena.world, i = G.pickBox;
      q.on = true; q.x = (w.minX[i] + w.maxX[i]) / 2; q.y = (w.minY[i] + w.maxY[i]) / 2; q.z = (w.minZ[i] + w.maxZ[i]) / 2;
      q.r = Math.max(w.maxX[i] - w.minX[i], w.maxY[i] - w.minY[i]) * 0.5;
      q.text = 'BUILDING';
    }
  }

  _reticle(dt, cam, W, H) {
    const s = this.s, q = this.pick;
    this.pickT -= dt;
    if (this.pickT <= 0) {
      this.pickT = 0.12;
      if (s.grip.mode || s.hero.state.warpArmed > 0) this._target();
      else q.on = false;
    }
    let on = q.on;
    if (on) {
      if (s.grip.holding) { s.grip._heldPos(_p); q.x = _p.x; q.y = _p.y; q.z = _p.z; }
      _p.set(q.x, q.y, q.z);
      const d = _p.distanceTo(cam.position);
      _p.project(cam);
      on = _p.z < 1;
      if (on) {
        const x = Math.round((_p.x * 0.5 + 0.5) * W), y = Math.round((-_p.y * 0.5 + 0.5) * H);
        const size = Math.round(Math.min(H * 0.5, Math.max(56, (q.r * 2.3 * H) / (d * 2 * Math.tan((cam.fov * Math.PI) / 360)))));
        const key = `translate(${x - size / 2}px,${y - size / 2}px)`;
        if (key !== this._rs) { this._rs = key; this.ret.style.transform = key; }
        if (size !== this._rz) { this._rz = size; this.ret.style.width = this.ret.style.height = size + 'px'; }
        setText(this.retText, q.text);
      }
    }
    if (on !== this._ret) {
      this._ret = on;
      this.ret.classList.toggle('on', on);
    }
  }
}
