// VOID: the intelligence inside Eclipse's singularity core. Only the player who is Eclipse
// has it: it watches the game, remarks on it (brain.js + lines.js), speaks (voice.js) and
// shows its words (panel.js), while the core on his chest pulses along (pulse.js).
//
// Most of what it notices it sees for itself, five times a second, by comparing the game
// with how it was a moment ago. Things that happen in an instant (a power going off, a
// building coming down) are sent as emit('void', topic, data).
import { on } from '../core/events.js';
import { input } from '../input/inputState.js';
import { MODE_FLY } from '../heroes/controller.js';
import { ELITES } from '../combat/enemies/kinds.js';
import { SEA_EDGE } from '../world/map.js';
import { Brain } from './brain.js';
import { Voice, armUnlock } from './voice.js';
import { SpeechPanel } from './panel.js';
import { voidPulse } from './pulse.js';
import { VoidHud } from './voidHud.js';
import { Scanner } from './scanner.js';
import { bossIdOf } from './reports.js';
import { PlayerScans } from './playerReport.js';
import { settings } from '../core/settings.js';

const LOOK = 0.2; // seconds between looks at the game
const SEE = 48; // metres: near enough to remark on an enemy
let booted = false; // the start-up line plays once per visit

export class VoidAI {
  constructor(session) {
    this.s = session;
    this.voice = new Voice();
    this.brain = new Brain((text) => this._speak(text));
    this.panel = null;
    this.on = false; // playing as Eclipse right now
    this.met = new Set(); // enemy kinds seen this visit
    this.scanned = new Map(); // reports so far, oldest first
    this.players = new PlayerScans(this); // scanning other players (multiplayer only)
    this.now = { // how things were at the last look
      district: '', night: null, event: null, done: 0, failed: 0, mission: null, boss: null, phase: 1, weather: '',
      turns: 0, warp: 0, ko: false, lit: 0, friends: 0, kind: 0,
    };
    this._reset();
    this._off = null;
  }

  _reset() {
    this.t = 0;
    this.lookT = 0;
    this.idleT = 0;
    this.flyT = 0;
    this.frozenT = 0;
    this.fastT = 0;
    this.calmT = 0;
    this.near = 0; // awake enemies close by
    this.peak = 0;
    this.kos = 0;
    this.warps = 0;
    this.tipN = 0;
  }

  /** The game started (or came back from choosing a hero). */
  attach(hud) {
    this.detach();
    this.hud = hud;
    this._off = [
      on('void', (topic, data) => this.on && this.hear(topic, data)),
      on('feel', (w, v) => this.on && this._feel(w, v)),
      on('feat', () => this.on && this.brain.say('feat')),
      on('level-up', (L) => this.on && this.brain.say('level', L)),
      on('settings', (k, v) => { if (k === 'voidVoice' && !v) this.quiet(); }),
    ];
    this._hide = () => { if (document.hidden) this.quiet(); };
    document.addEventListener('visibilitychange', this._hide);
    this.heroChanged();
  }

  detach() {
    if (this._off) for (const f of this._off) f();
    this._off = null;
    if (this._hide) document.removeEventListener('visibilitychange', this._hide);
    this.quiet();
    this._drop();
    this.hud = null;
    this.on = false;
    voidPulse.k = 0;
  }

  /** Take his screens away. */
  _drop() {
    this.players.stop();
    this.scanner?.destroy();
    this.overlay?.destroy();
    this.panel?.destroy();
    this.scanner = this.overlay = this.panel = null;
    this.hud?.el.classList.remove('void-on');
  }

  /** He became Eclipse, or stopped being him. */
  heroChanged() {
    const is = !!this.hud && this.s.hero?.def.id === 'eclipse';
    if (is === this.on) return;
    this.on = is;
    this.quiet();
    if (!is) { this._drop(); return; }
    armUnlock();
    this.panel = new SpeechPanel(this.hud.el);
    this.overlay = new VoidHud(this);
    this.scanner = new Scanner(this);
    this._reset();
    this._sync();
    this.brain.say(booted ? 'back' : 'boot');
    booted = true;
  }

  /** Say something from a topic (a report the player asked for goes through here too). */
  hear(topic, data) {
    this.brain.say(topic, data);
    if (topic === 'nova' || topic === 'warp') this.idleT = 0;
  }

  _feel(w, v) {
    if (w === 'rank' && v >= 4) this.brain.say('rank');
    else if (w === 'perfect' || w === 'takedown') this.brain.say(w);
  }

  _speak(text) {
    if (!this.on || !this.panel) return;
    this.voice.speak(text);
    this.panel.show(text);
    this.text = text;
    this.hold = 1.1;
  }

  /** Stop talking and forget what was coming. */
  quiet() {
    this.brain.hush();
    this.voice.stop();
    this.panel?.hide();
    this.scanner?.cancel();
    this.scanner?.panel.close();
    voidPulse.k = 0;
  }

  /** A scan is done: open the report and read the short version out. */
  showReport(r, sx) {
    this.scanner.panel.show(r, sx, r.player ? 11 : 7);
    this.brain.say('say', r.say);
  }

  /** A tap on the world (session._handleTaps). True if it was only to close a report. */
  tapped(x, y) {
    if (!this.on || !this.scanner.panel.hit(x, y)) return false;
    this.scanner.panel.close();
    return true;
  }

  /** Someone else is talking, or it isn't the moment. */
  get held() {
    const s = this.s, m = s.missions;
    return m.locked || !!m.speech?.busy || !!s.tutorial || !!s.photo || !!s._mapUi || document.hidden;
  }

  /** Once per drawn frame. */
  render(dt) {
    if (!this.on) return;
    const v = this.voice;
    if (this.s.paused) {
      this.overlay.render(dt, false);
      if (v.on || this.panel.shown || this.brain.wait) this.quiet();
      return;
    }
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.players.update(dt);
    this.scanner.update(dt);
    this.overlay.render(dt, settings.voidHud && !this.s.missions.locked && !this.s.photo);
    v.update(dt);
    voidPulse.k = v.level;
    if (v.on) this.panel.level(v.level);
    else if (this.panel.shown) {
      this.panel.level(0);
      this.hold -= dt;
      if (this.hold <= 0) this.panel.hide();
    }
    // a villain or a mission call starts talking over VOID: let them
    if (v.on && this.s.missions.speech?.busy) { v.stop(); this.panel.hide(); }
    this.brain.update(dt, v.on || (this.panel.shown && this.hold > 0), this.held || (this.scanner.panel.open && this.brain.wait?.p !== 3));
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT += LOOK;
      if (this.lookT < 0) this.lookT = 0;
      this._look(LOOK);
    }
  }

  /** Take things as they are, without remarking on them. */
  _sync() {
    const s = this.s, n = this.now;
    n.district = '';
    n.night = s.arena.dayNight ? s.arena.dayNight.isNight : null;
    n.weather = s.arena.weather?.kind || '';
    n.event = s.events.ev;
    n.done = s.events.done || 0;
    n.failed = s.events.failed || 0;
    n.mission = s.missions.active;
    n.boss = s.missions.boss;
    n.phase = n.boss ? n.boss.phase : 1;
    n.turns = s.shadows.adapt.turns;
    n.ko = s.hero.ko > 0;
    n.kind = s.grip.kind;
  }

  _look(dt) {
    const s = this.s, n = this.now, say = this.brain, h = s.hero, c = s.ctrl, st = h.state;

    // where he is
    if (s.district && s.district !== n.district) {
      n.district = s.district;
      say.say('d_' + s.district);
    }
    const dn = s.arena.dayNight;
    if (dn && dn.isNight !== n.night) {
      n.night = dn.isNight;
      if (s.isCity) say.say(n.night ? 'night' : 'day');
    }
    const we = s.arena.weather?.kind || '';
    if (we !== n.weather) {
      n.weather = we;
      if (we === 'rain' || we === 'storm') say.say(we);
    }

    // what's going on
    const E = s.events, M = s.missions;
    if (E.ev !== n.event) {
      n.event = E.ev;
      if (E.ev) say.say('ev_' + E.ev.type);
    }
    if (E.done !== n.done) { n.done = E.done; say.say('eventWin'); }
    if (E.failed !== n.failed) { n.failed = E.failed; say.say('eventFail'); }
    if (M.active !== n.mission) {
      n.mission = M.active;
      if (M.active) say.say('mission', M.active.mission.name);
    }
    if (M.boss !== n.boss) {
      n.boss = M.boss;
      n.phase = 1;
      if (M.boss) say.say('boss_' + bossIdOf(M.boss));
    } else if (n.boss && n.boss.phase > n.phase) {
      n.phase = n.boss.phase;
      say.say('phase' + n.phase);
    }

    // who's about
    this._enemies(c.pos);

    // what he's doing
    const flying = c.mode === MODE_FLY;
    this.flyT = flying ? this.flyT + dt : 0;
    if (this.flyT > 28) { this.flyT = 0; say.say('flight'); }
    if (c.pos.y > 330) say.say('high');
    if (c.rush > 0.7) say.say(c.pos.x < SEA_EDGE - 6 && c.pos.y < 2 ? 'water' : 'speed');
    if (s._onTrain) say.say('train');
    this.frozenT = st.frozen ? this.frozenT + dt : 0;
    if (this.frozenT > 13) say.say('longFreeze');
    if (st.warpChain !== n.warp) {
      n.warp = st.warpChain | 0;
      if (n.warp >= 6) say.say('warpMany', n.warp);
    }
    const k = s.grip.kind;
    if (k !== n.kind) {
      n.kind = k;
      if (k) say.say(k === 3 ? 'liftBld' : k === 2 ? 'liftFoe' : 'liftCar');
    }
    if (s.shadows.adapt.turns !== n.turns) { n.turns = s.shadows.adapt.turns; say.say('adapt'); }
    const down = h.ko > 0;
    if (down !== n.ko) { n.ko = down; if (down) say.say('down'); }
    if (!down && h.hp < h.maxHp * 0.3) say.say('lowHp');

    // quiet moments: chatter, and hints for new players
    const still = !input.moveX && !input.moveY && !input.lookX && !input.lookY && !flying && c.grounded;
    this.idleT = still ? this.idleT + dt : 0;
    if (this.idleT > 38) { this.idleT = 0; say.say('idle'); }
    this.calmT = this.near || E.ev || M.active || this.voice.on ? 0 : this.calmT + dt;
    if (this.calmT > 24) { this.calmT = 0; this._tip(); }
  }

  _enemies(p) {
    const es = this.s.enemies.active, say = this.brain;
    let near = 0;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.alive || e.ghost) continue;
      const d2 = (e.position.x - p.x) ** 2 + (e.position.z - p.z) ** 2;
      if (d2 > SEE * SEE) continue;
      if (!this.met.has(e.kindId)) {
        if (say.say('see_' + e.kindId)) this.met.add(e.kindId);
      } else if (e.elite) say.say('elite', ELITES[e.elite]?.name);
      if (e.aggro && d2 < 30 * 30) near++;
    }
    if (near >= 7 && this.near < 7) say.say('crowd', near);
    this.peak = Math.max(this.peak, near);
    if (!near && this.near && this.peak >= 4) say.say('clear');
    if (!near) this.peak = 0;
    this.near = near;
  }

  /** An enemy went down. */
  knockedOut() {
    if (this.on && ++this.kos % 40 === 0) this.brain.say('koStreak', this.kos);
  }

  _tip() {
    const L = ['tip_scan', 'tip_grip', 'tip_types', 'tip_warp', 'tip_beacon', 'tip_stats'];
    for (let i = 0; i < L.length; i++) if (this.brain.say(L[this.tipN++ % L.length])) return;
  }
}

