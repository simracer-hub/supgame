// Combat feel: everything that makes a fight flow.
//  - DODGE: a quick sidestep for every hero (own button, X on a keyboard, RB on a pad).
//    Dodge just as an attack is about to land and it's a PERFECT DODGE: the city drops
//    into slow motion for a moment and your next hit is a big COUNTER.
//  - TAKEDOWN: a badly hurt enemy can be finished off with the ACTION button.
//  - STYLE: mix your moves, dodge and never stop, and the rank climbs D, C, B, A, S, NOVA.
//    A high rank earns more XP; getting hit knocks it down.
//  - LOCK-ON: next target on a button, and it hops to the next enemy after a knockout.
// Dodge slow motion is single player only (everyone shares one clock in multiplayer).
// Allocation-free while playing.
import { sfx } from '../audio/audio.js';
import { settings } from '../core/settings.js';
import { input } from '../input/inputState.js';
import { emit } from '../core/events.js';
import { MODE_FLY, MODE_DASH, MODE_AIR, MODE_GROUND, MODE_MANTLE } from '../heroes/controller.js';

const DODGE_TIME = 0.24, DODGE_SPEED = 21, DODGE_CD = 0.75;
const PERFECT_WINDOW = 0.22;
const SLOW_TIME = 1.15, SLOW_SCALE = 0.22;
const COUNTER_TIME = 3;
const COUNTER_MUL = 2;

export const RANKS = ['', 'D', 'C', 'B', 'A', 'S', 'NOVA'];
export const RANK_COLORS = ['#fff', '#b9c4d6', '#7fd3ff', '#7cff6a', '#ffd23f', '#ff8a3a', '#ff5fd0'];
const RANK_AT = [0, 25, 90, 190, 330, 520, 760];
const STYLE_MAX = 900;

const TAKEDOWN_HIT = Object.freeze({ kb: 13, up: 9, pop: 'TAKEDOWN!', noStop: true });
const TAKEDOWN_SPLASH = Object.freeze({ kb: 8, up: 4, noStop: true });
const SLAM_HIT = { kb: 7, up: 6, pop: 'SLAM!' };
/** What each hero shouts when they finish someone off. */
const FINISHERS = {
  glizzy: ['GRILLED!', 'WELL DONE!'], owais: ['MINTY FRESH!', 'BREATHE THAT!'], kid: ['TOO FAST!', 'BOLTED!'],
  helion: ['SUNBURNT!', 'LIGHTS OUT!'], curry: ['EXTRA HOT!', 'ORDER UP!'], timepuh: ['TIME\u2019S UP!', 'PAST TENSE!'],
  ghallung: ['TIMBER!', 'DOWN YOU GO!'], vexmor: ['CHECKMATE!', 'AS PLANNED!'], eclipse: ['LIGHTS OUT.', 'TOTAL ECLIPSE!'],
};
const FALLBACK = ['SEE YA!', 'NIGHTY NIGHT!'];


export class Feel {
  constructor(s) {
    this.s = s;
    this.reset();
  }

  reset() {
    this.slowT = 0;
    this.scale = 1; // how fast the world runs (1 = normal)
    this.dodgeCd = 0;
    this.dodgeT = 0; // > 0 while a dodge is moving
    this.since = 9; // seconds since the last dodge started
    this.perfect = false; // this dodge already counted
    this.backToFly = false;
    this.counterT = 0;
    this.style = 0;
    this.rank = 0;
    this.best = 0; // best rank of this fight
    this.styleXp = 0;
    this.idle = 0;
    this.lastMove = '';
    this.repeat = 0;
    this.down = null; // takedown in progress: { t, target }
    this.target = null; // takedown candidate
    this.scanT = 0;
    this.slamming = false;
    this.slamY = 0;
    this.s.hud?.setStyle?.(0, 0);
  }

  /** Damage multiplier on top of upgrades (a perfect dodge's counter). */
  get mul() {
    return this.counterT > 0 ? COUNTER_MUL : 1;
  }

  /** XP multiplier for knockouts from the style rank. */
  get xpMul() {
    return 1 + this.rank * 0.1;
  }

  // ------------------------------------------------------------------ per step (before the hero moves)
  /** Returns the world's time scale for this step. */
  step(dt, dx, dz, down, consume) {
    const s = this.s, c = s.ctrl, h = s.hero;
    this.since += dt;
    if (this.dodgeCd > 0) this.dodgeCd -= dt;
    if (this.counterT > 0) this.counterT -= dt;

    // ---- a dodge in progress
    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      if (this.dodgeT <= 0 || c.mode !== MODE_DASH) {
        this.dodgeT = 0;
        if (this.backToFly && c.canFly && c.mode !== MODE_GROUND) c.mode = MODE_FLY;
        this.backToFly = false;
      } else if (Math.random() < 0.7) s.fx.particle(c.pos.x, c.pos.y + 0.4 + Math.random(), c.pos.z, 0, 0, 0, 0.28, 0.28, 0.02, h.colorHex, true);
    }
    if (this.down) this._takedownStep(dt);
    else if (consume('dodge') && !down) this._dodge(dx, dz);
    if (this.slamming) this._slamStep();

    // ---- slow motion eases back to normal speed
    let k = 1;
    if (this.slowT > 0) {
      this.slowT -= dt;
      k = this.slowT > 0.25 ? SLOW_SCALE : SLOW_SCALE + (1 - SLOW_SCALE) * (1 - Math.max(0, this.slowT) / 0.25);
    }
    this.scale = (s.net ? 1 : k) * s.timeline.scale; // (and Eclipse's SLOW and FAST)
    this._styleStep(dt);
    if (consume('lock') && !down) this.nextLock();
    return this.scale;
  }

  // ------------------------------------------------------------------ dodge
  _dodge(dx, dz) {
    const s = this.s, c = s.ctrl, h = s.hero;
    if (this.dodgeCd > 0 || h.giant || h.stun > 0 || c.mode === MODE_DASH || c.mode === MODE_MANTLE || s.rides?.seated) return;
    if (h.channel) {
      if (h.channel.ult) return; // ultimates play out
      h.channelEnd();
    }
    let x = dx, z = dz;
    if (x * x + z * z < 0.04) { // no direction held: hop backwards
      x = -Math.sin(c.heading);
      z = Math.cos(c.heading);
    }
    const face = c.heading;
    this.backToFly = c.mode === MODE_FLY;
    c.climbing = false;
    c.dash(x, z, DODGE_SPEED * Math.max(1, Math.min(1.5, h.spdMul)), DODGE_TIME, 0);
    if (x === -Math.sin(face)) c.heading = face; // backwards hop keeps facing the enemy
    this.dodgeT = DODGE_TIME;
    this.dodgeCd = DODGE_CD / s.hero.reflexMul;
    this.since = 0;
    this.perfect = false;
    h.rig.play('spin', 0.26);
    sfx('dodge', c.pos.x, c.pos.y, c.pos.z);
    s.fx.ring(c.pos.x, c.pos.y + 0.15, c.pos.z, 0.3, 1.8, 0.22, h.colorHex, 0.8, 1.6);
    emit('feel', 'dodge');
    if (this._threatened()) this._perfect();
  }

  /** Was something about to hit the hero? (wind-ups about to swing, shots about to land) */
  _threatened() {
    const s = this.s, p = s.ctrl.pos;
    const es = s.enemies.active;
    for (let i = 0; i < es.length; i++) if (es[i].alive && es[i].threatens?.(p)) return true;
    const boss = s.missions.boss;
    if (boss?.threatens?.(p)) return true;
    const pools = s.fx.projPools;
    for (let k = 0; k < pools.length; k++) {
      const rs = pools[k].recs || pools[k].list;
      for (let i = 0; i < rs.length; i++) {
        const q = rs[i];
        if (!q.active || !(q.edmg > 0)) continue;
        const ex = p.x - q.x, ey = p.y + 1 - q.y, ez = p.z - q.z;
        const d = Math.hypot(ex, ey, ez);
        const v = Math.hypot(q.vx, q.vy, q.vz) || 1;
        if (d / v > 0.32) continue;
        if (d < 1.5 || (ex * q.vx + ey * q.vy + ez * q.vz) / (d * v) > 0.86) return true;
      }
    }
    return false;
  }

  /** The hero dashed through an attack (heroBase calls this). */
  dodged() {
    if (this.dodgeT > 0 && this.since < PERFECT_WINDOW && !this.perfect) this._perfect();
  }

  _perfect() {
    const s = this.s, h = s.hero, p = s.ctrl.pos;
    this.perfect = true;
    this.slowT = SLOW_TIME * h.reflexMul;
    this.counterT = COUNTER_TIME;
    this.dodgeCd = 0.25;
    h.chargeUlt(0.08);
    s.combat.popups.word(p.x, p.y + h.eyeHeight + 0.8, p.z, 'PERFECT DODGE!', '#7fe6ff', true);
    s.fx.ring(p.x, p.y + 1, p.z, 0.4, 7, 0.5, 0x7fe6ff, 1.4, 3);
    s._tint(0.9, 'slow');
    sfx('perfect');
    this.addStyle(80, 'dodge');
    emit('feel', 'perfect');
  }

  // ------------------------------------------------------------------ takedowns
  /** ACTION button label when someone nearby is ready to be finished ('' = nobody). */
  ctx(down, consume) {
    if (down || this.down) return this.down ? 'TAKEDOWN' : '';
    const s = this.s;
    this.scanT -= 1;
    if (this.scanT <= 0 || (this.target && !this._ripe(this.target))) {
      this.scanT = 6; // ten times a second
      this.target = this._findRipe();
    }
    if (!this.target) return '';
    if (consume('context')) {
      this._startTakedown(this.target);
      this.target = null;
    }
    return 'TAKEDOWN';
  }

  _ripe(e) {
    if (!e.alive || e.boss || !e.kindId || e.gripped || e.gone) return false;
    if (e.hp > e.maxHp * (e.stun > 0.2 ? 0.45 : 0.28)) return false;
    const p = this.s.ctrl.pos, q = e.position;
    return Math.abs(q.y - p.y) < 3.5 && (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < 5.5 * 5.5;
  }

  _findRipe() {
    const es = this.s.enemies.active, p = this.s.ctrl.pos;
    let best = null, bd = 1e9;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!this._ripe(e)) continue;
      const d = (e.position.x - p.x) ** 2 + (e.position.z - p.z) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  _startTakedown(e) {
    const s = this.s, h = s.hero, c = s.ctrl;
    h.channelEnd();
    this.down = { t: 0, e, x: c.pos.x, y: c.pos.y, z: c.pos.z };
    e.stun = Math.max(e.stun, 1.2);
    h.invuln = Math.max(h.invuln, 1);
    h.rig.play('slam', 0.5);
    this.slowT = Math.max(this.slowT, 0.62);
    s.cam.cinematic(0.8);
    sfx('swing', c.pos.x, c.pos.y, c.pos.z);
  }

  _takedownStep(dt) {
    const s = this.s, h = s.hero, c = s.ctrl, d = this.down, e = d.e;
    d.t += dt;
    const p = c.pos, q = e.position;
    // close in on them (never through a wall: the controller still collides)
    const dx = q.x - p.x, dz = q.z - p.z;
    const L = Math.hypot(dx, dz) || 1;
    c.heading = Math.atan2(dx, -dz);
    if (L > 1.3 && d.t < 0.3) {
      c.vel.x = (dx / L) * Math.min(26, L * 11);
      c.vel.z = (dz / L) * Math.min(26, L * 11);
    } else c.vel.x = c.vel.z = 0;
    if (d.t < 0.34 && e.alive) return;
    this.down = null;
    if (!e.alive || L > 7) return;
    const hy = q.y + 1;
    s.combat.damage(e, 9999, TAKEDOWN_HIT, p.x, p.z);
    s.combat.hitSphere(q.x, hy, q.z, 3.6, 18, TAKEDOWN_SPLASH);
    s.fx.burst(q.x, hy, q.z, 26, 12, 0.5, 0.22, h.colorHex, true, 6, 3);
    s.fx.ring(q.x, q.y + 0.15, q.z, 0.5, 6, 0.45, h.colorHex, 2, 3);
    s.combat.hitstop = 0.09;
    s.shake.add(0.45);
    h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.08);
    h.chargeUlt(0.06);
    const words = FINISHERS[h.def.id] || FALLBACK;
    s.hud?.say(words[(Math.random() * words.length) | 0], 900);
    sfx('hitHeavy', q.x, hy, q.z);
    this.addStyle(70, 'takedown');
    emit('feel', 'takedown');
  }

  // ------------------------------------------------------------------ ground slam (charged heavy in the air)
  /** Returns true if the charged attack became a dive slam. */
  slam() {
    const s = this.s, c = s.ctrl;
    const alt = c.pos.y - c.groundY;
    if (c.mode !== MODE_AIR || alt < 1.6 || s.hero.def.id === 'eclipse') return false;
    this.slamming = true;
    this.slamY = c.pos.y;
    c.vel.set(c.vel.x * 0.2, -48, c.vel.z * 0.2);
    s.hero.rig.play('slam', 0.6);
    s.hero.invuln = Math.max(s.hero.invuln, 0.4);
    sfx('swing', c.pos.x, c.pos.y, c.pos.z);
    return true;
  }

  _slamStep() {
    const s = this.s, c = s.ctrl, h = s.hero;
    if (c.mode === MODE_AIR) {
      c.vel.y = Math.min(c.vel.y, -46);
      s.fx.particle(c.pos.x, c.pos.y + 1.4, c.pos.z, 0, 6, 0, 0.3, 0.3, 0.05, h.colorHex, true);
      return;
    }
    this.slamming = false;
    if (c.mode !== MODE_GROUND) return;
    const fall = Math.min(40, Math.max(0, this.slamY - c.pos.y));
    const r = 4 + fall * 0.09;
    const p = c.pos;
    s.combat.hitSphere(p.x, p.y + 0.6, p.z, r, 26 + fall * 1.1, SLAM_HIT);
    s.fx.ring(p.x, p.y + 0.15, p.z, 0.5, r * 1.5, 0.45, h.colorHex, 2.2, 3);
    s.fx.burst(p.x, p.y + 0.3, p.z, 22, 9, 0.6, 0.35, 0xc9ad88, false, 12, 4);
    s.shake.add(Math.min(0.8, 0.35 + fall * 0.012));
    sfx('whump', p.x, p.y, p.z);
    this.addStyle(18, 'slam');
    emit('feel', 'slam');
  }

  // ------------------------------------------------------------------ style
  /** Every solid hit the hero lands (combat calls this). */
  onHit(t, dmg) {
    const h = this.s.hero;
    const move = h.lastMove || 'attack';
    let v = 5 + Math.min(10, dmg * 0.12);
    if (move === this.lastMove) {
      this.repeat++;
      v *= Math.max(0.25, 1 - this.repeat * 0.07); // the same move over and over gets boring
    } else {
      this.repeat = 0;
      this.lastMove = move;
      v += 14; // variety!
    }
    this.addStyle(v);
    if (this.counterT > 0) {
      this.counterT = 0;
      const p = t.position;
      this.s.combat.popups.word(p.x, p.y + t.height + 1.1, p.z, 'COUNTER!', '#7fe6ff', true);
      this.s.fx.ring(p.x, p.y + 1, p.z, 0.3, 4, 0.35, 0x7fe6ff, 1.6, 3);
      this.s.shake.add(0.3);
      sfx('hitHeavy', p.x, p.y, p.z);
      emit('feel', 'counter');
    }
  }

  onKO() {
    this.addStyle(26);
  }

  onHurt(dmg) {
    this.style = Math.max(0, this.style - 40 - dmg * 5);
  }

  addStyle(v, what = '') {
    this.idle = 0;
    this.style = Math.min(STYLE_MAX, this.style + v);
    if (what) this.lastMove = what;
  }

  _styleStep(dt) {
    if (this.style <= 0 && this.rank === 0) return;
    this.idle += dt;
    // drains slowly in the fight, quickly once it's over
    if (this.idle > 1.2) this.style = Math.max(0, this.style - (this.idle > 3.5 ? 160 : 18 + this.style * 0.05) * dt);
    let r = 0;
    while (r < RANKS.length - 1 && this.style >= RANK_AT[r + 1]) r++;
    if (r > this.rank) {
      if (r >= 3) sfx('rank', undefined, 0, 0, 0.5 + r * 0.08);
      emit('feel', 'rank', r);
    }
    if (r > this.best) this.best = r;
    this.rank = r;
    if (r === 0 && this.best >= 3) {
      const xp = this.best * 12;
      this.s.gainXp(xp, true);
      this.s.hud?.styleDone?.(RANKS[this.best], RANK_COLORS[this.best], xp);
    }
    if (r === 0) this.best = 0;
    const lo = RANK_AT[r], hi = RANK_AT[r + 1] ?? STYLE_MAX;
    this.s.hud?.setStyle(r, (this.style - lo) / (hi - lo));
  }

  // ------------------------------------------------------------------ lock-on
  /** Lock on to the best enemy ahead; again = the next one round; none left = let go. */
  nextLock() {
    const s = this.s, cur = s.cam.lockTarget;
    const t = this._pickLock(cur, 45);
    if (!t || (t === cur)) {
      s.cam.setLockTarget(null);
      s.lockIndex = -1;
      return;
    }
    this._lock(t);
  }

  _lock(t) {
    this.s.cam.setLockTarget(t);
    this.s.lockIndex = this.s.combat.targets.indexOf(t);
    sfx('ui');
  }

  /** After a knockout: hop on to the next enemy close by. */
  afterLockKO(x, z) {
    if (!settings.lockSwitch) return false;
    const s = this.s, es = s.combat.targets;
    let best = null, bd = 16 * 16;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.alive || e.unseen || e.prop || !(e.aggro || e.boss || e.netPlayer)) continue;
      const d = (e.position.x - x) ** 2 + (e.position.z - z) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return false;
    this._lock(best);
    return true;
  }

  _pickLock(cur, range) {
    const s = this.s, p = s.ctrl.pos, yaw = s.cam.yaw;
    const es = s.combat.targets;
    // sweep clockwise from the current target (or straight ahead)
    let from = yaw;
    if (cur) from = Math.atan2(cur.position.x - p.x, -(cur.position.z - p.z));
    let best = null, bs = 1e9;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.alive || e.unseen || e === cur) continue;
      const dx = e.position.x - p.x, dz = e.position.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      let a = Math.atan2(dx, -dz) - from;
      while (a < 0) a += Math.PI * 2;
      while (a >= Math.PI * 2) a -= Math.PI * 2;
      const score = cur ? a + d * 0.01 : Math.min(a, Math.PI * 2 - a) + d * 0.02;
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }
}
