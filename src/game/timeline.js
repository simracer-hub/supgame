// Eclipse's control of time. FREEZE stops it (see eclipse.js), SLOW and FAST change how
// quickly the whole city runs, and holding REWIND plays the last few seconds backwards.
//
// For REWIND the city is written down fifteen times a second while an Eclipse is playing:
// enemies, traffic, people, loose objects and buildings each save their own numbers into a
// ring of plain arrays (tlSave) and can step back towards them (tlLoad). The pieces of
// broken buildings only note down what moved, and one-off changes (a wall cracking, a
// building falling) go on a list that is undone in reverse. Eclipse himself is never moved.
//
// Multiplayer: the Eclipse who does it sends it with his state, and every device slows,
// speeds up or rewinds its own copy of the city; other players are taken back along their
// own path. Allocation-free while recording.
import { sfx } from '../audio/audio.js';
import { toast } from '../ui/dom.js';
import { input } from '../input/inputState.js';
import { MODE_FLY, MODE_AIR } from '../heroes/controller.js';
import { S_FROZEN, S_SLOW, S_FAST, S_BACK } from '../net/codec.js';

export const SLOW = 1, FAST = 2; // hero.state.tm
export const NORMAL = 0, T_SLOW = 1, T_FAST = 2, T_STOP = 3, T_BACK = 4; // timeline.mode
const HZ = 15; // snapshots a second
const FRAMES = 150; // ten seconds
const RATE = 2; // rewinds twice as fast as it happened
const SLOW_SCALE = 0.25, FAST_SCALE = 3;
const LAPSE = 14; // FAST and REWIND: the sun really moves
const MAX_EVENTS = 400;
const ME = 6; // x, y, z, heading, hp, mode
const WORDS = ['TIME RESUMES', 'SLOW MOTION', 'FAST FORWARD', 'TIME FROZEN', 'REWIND'];
const THEIRS = ['', 'Eclipse slowed time!', 'Eclipse sped up time!', 'Eclipse froze time!', 'Eclipse is turning back time!'];
const TINT = ['', 'slow', 'fast', '', 'back'];

export class Timeline {
  constructor(s) {
    this.s = s;
    this.mode = NORMAL;
    this.scale = 1; // how fast the city runs
    this.me = 1; // how fast this player runs (slowed by someone else's Eclipse)
    this.mine = false; // the change of time is this player's own doing
    this.tracks = null;
    this.reset();
  }

  reset() {
    this.count = 0;
    this.head = -1;
    this.serial = 0;
    this.acc = 0;
    this.u = 0;
    this.events = [];
    this.on = false;
  }

  /** Seconds that can still be rewound. */
  get left() {
    return Math.max(0, (this.count - this.u) / HZ);
  }

  _setup() {
    const s = this.s;
    this.tracks = [s.enemies, s.traffic, s.civilians, s.dynamics].concat(s.buildings.builder ? [s.buildings] : []).map((sys) => ({
      sys, n: new Uint16Array(FRAMES), k: sys.tlSize * sys.tlMax, buf: new Float32Array(FRAMES * sys.tlSize * sys.tlMax),
    }));
    this.logAt = new Float64Array(FRAMES);
    this.serials = new Float64Array(FRAMES);
    this.path = new Float32Array(FRAMES * ME);
    this.note = (type, i, a, b, c) => {
      if (this.mode === T_BACK) return;
      if (this.events.length >= MAX_EVENTS) this.events.splice(0, MAX_EVENTS / 4);
      this.events.push({ at: this.serial, type, i, a, b, c });
    };
  }

  /** Time is back to normal (hero swap, leaving the game). */
  clear() {
    const st = this.s.hero?.state;
    if (st) { st.tm = 0; st.back = false; }
    if (this.mode === T_BACK) this._endBack();
    if (this.mode !== NORMAL) this._show(NORMAL, false);
    this.mode = NORMAL;
    this.scale = this.me = 1;
    this.s.fx.back = false;
    if (this.s.arena) this.s.arena.lapse = 1;
    this.reset();
    this._record(false);
  }

  // ------------------------------------------------------------------ per step
  /** dt: this player's own time. wdt: how much of it passes for the city. */
  step(dt, wdt) {
    const s = this.s, st = s.hero.state;
    // who is doing what to time?
    let bits = 0, eclipse = s.hero.def.id === 'eclipse';
    if (s.net) for (const p of s.net.players) {
      const rp = p?.rp;
      if (!rp?.has) continue;
      bits |= rp.state;
      if (rp.def.id === 'eclipse') eclipse = true;
    }
    const back = !!st.back && input.btn.rewind.held;
    if (!back) st.back = false;
    const mine = back || !!st.frozen || !!st.tm;
    const slow = st.tm === SLOW || (bits & S_SLOW) !== 0;
    const mode = back || (bits & S_BACK) ? T_BACK : st.frozen || (bits & S_FROZEN) ? T_STOP : slow ? T_SLOW : st.tm === FAST || (bits & S_FAST) ? T_FAST : NORMAL;
    s.combat.frozen = mode >= T_STOP;
    this.scale = mode === T_SLOW ? SLOW_SCALE : mode === T_FAST ? FAST_SCALE : 1;
    this.me = mode === T_SLOW && !mine ? SLOW_SCALE : 1;
    if (mode !== this.mode) {
      if (this.mode === T_BACK) this._endBack();
      if (mode === T_BACK) this._startBack();
      this._show(mode, mine);
      this.mode = mode;
      this.mine = mine;
      s.fx.back = mode === T_BACK;
      if (s.arena) s.arena.lapse = mode === T_FAST || mode === T_BACK ? LAPSE : 1;
    }
    this._tag();
    if (eclipse !== this.on) {
      if (eclipse && !this.tracks) this._setup();
      if (!eclipse) this.reset();
      this.on = eclipse;
      this._record(eclipse);
    }
    if (!this.on) return;
    if (mode === T_BACK) this._back(dt);
    else if (mode !== T_STOP) {
      this.acc += wdt;
      if (this.acc >= 1 / HZ) {
        this.acc = Math.min(this.acc - 1 / HZ, 1 / HZ);
        this._save();
      }
    }
  }

  _record(on) {
    const b = this.s.buildings;
    b.note = on ? this.note : null;
    if (b.debris) b.debris.tlOn(on);
  }

  _show(mode, mine) {
    const s = this.s;
    s._tintHold(mode !== NORMAL, TINT[mode]);
    if (mode === T_BACK || mode === T_SLOW) sfx('freeze');
    else if (mode === T_FAST) sfx('unfreeze');
    if (mine || (this.mine && mode === NORMAL)) { if (s.hero.def.id === 'eclipse' && mode !== T_BACK) toast(WORDS[mode]); } else if (THEIRS[mode]) toast(THEIRS[mode]);
  }

  /** The little sign that says what time is doing. */
  _tag() {
    const hud = this.s.hud;
    if (!hud) return;
    const m = this.mode;
    const q = m === T_BACK ? 10 + Math.ceil(this.left * 10) : m;
    if (q === this._tagQ && hud === this._tagHud) return;
    this._tagQ = q;
    this._tagHud = hud;
    hud.setTime(m === T_BACK ? `\u25C0\u25C0 ${this.left.toFixed(1)}s` : m === T_STOP ? 'TIME STOPPED' : m === T_SLOW ? 'SLOW MOTION' : m === T_FAST ? 'FAST FORWARD \u25B6\u25B6' : '');
  }

  // ------------------------------------------------------------------ recording
  _save() {
    const s = this.s;
    const f = (this.head = (this.head + 1) % FRAMES);
    this.count = Math.min(FRAMES, this.count + 1);
    this.serials[f] = ++this.serial;
    for (let t = 0; t < this.tracks.length; t++) {
      const T = this.tracks[t];
      T.n[f] = T.sys.tlSave(T.buf, f * T.k);
    }
    const deb = s.buildings.debris;
    if (deb) {
      deb.tlRecord();
      this.logAt[f] = deb.logEnd;
      // a huge collapse can fill the log: then there are fewer seconds to go back
      while (this.count > 1 && deb.logEnd - this.logAt[(f - this.count + 1 + FRAMES) % FRAMES] > deb.logMax) this.count--;
    }
    const o = f * ME, c = s.ctrl, P = this.path;
    P[o] = c.pos.x; P[o + 1] = c.pos.y; P[o + 2] = c.pos.z; P[o + 3] = c.heading;
    P[o + 4] = s.hero.ko > 0 ? -1 : s.hero.hp;
    P[o + 5] = c.mode;
  }

  // ------------------------------------------------------------------ going back
  _startBack() {
    this.u = 0;
    this._told = false;
    if (!this.on || !this.tracks) return;
    this.s.buildings.debris?.tlRecord();
    for (const T of this.tracks) T.sys.tlStart?.();
  }

  _back(dt) {
    const s = this.s;
    let rem = dt * RATE * HZ;
    while (rem > 1e-6 && this.count > 0) {
      const f = this.head, step = Math.min(rem, 1 - this.u);
      const k = step >= 1 - this.u - 1e-6 ? 1 : step / (1 - this.u);
      const fin = k === 1, inv = HZ / step;
      const deb = s.buildings.debris;
      deb?.tlUndo(this.logAt[f], k, fin, inv);
      if (fin) {
        while (this.events.length && this.events[this.events.length - 1].at >= this.serials[f]) s.buildings.tlEvent(this.events.pop());
      }
      for (let t = 0; t < this.tracks.length; t++) {
        const T = this.tracks[t];
        T.sys.tlLoad(T.buf, f * T.k, T.n[f], k, fin, inv);
      }
      if (s.net?.timeHeld) this._me(f, k, fin);
      this.u += step;
      if (fin) {
        this.u = 0;
        this.serial = this.serials[f] - 1;
        this.head = (f - 1 + FRAMES) % FRAMES;
        this.count--;
      }
      rem -= step;
    }
    if (this.count === 0 && !this._told) {
      this._told = true;
      if (s.hero.state.back) toast('That\u2019s as far back as it goes');
    }
  }

  /** Someone else's Eclipse is rewinding: this player goes back along their own path. */
  _me(f, k, fin) {
    const s = this.s, c = s.ctrl, P = this.path, o = f * ME;
    if (s.hero.ko > 0 || P[o + 4] < 0) return; // a knockout stays a knockout
    const dx = P[o] - c.pos.x, dy = P[o + 1] - c.pos.y, dz = P[o + 2] - c.pos.z;
    if (dx * dx + dy * dy + dz * dz > 400) {
      if (!fin) return;
      s.net._teleported = true;
      k = 1;
    }
    c.pos.x += dx * k; c.pos.y += dy * k; c.pos.z += dz * k;
    c.vel.set(0, 0, 0);
    let dh = (P[o + 3] - c.heading) % (Math.PI * 2);
    if (dh > Math.PI) dh -= Math.PI * 2;
    else if (dh < -Math.PI) dh += Math.PI * 2;
    c.heading += dh * k;
    if (!fin) return;
    s.hero.hp = Math.min(s.hero.maxHp, P[o + 4]);
    c.mode = P[o + 5] === MODE_FLY ? MODE_FLY : MODE_AIR;
  }

  _endBack() {
    if (!this.tracks || !this.on) return;
    this.s.buildings.debris?.tlEnd();
    for (const T of this.tracks) T.sys.tlEnd?.();
    const up = this.s.buildings.raised;
    if (up.length && this.mine) this.s.net?.buildingsBack(up.slice(0, 20));
    this.u = 0;
    this.acc = 0;
  }
}
