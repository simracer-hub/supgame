// Three quick-fire party games for multiplayer, built on the same PartyMode base as hide &
// seek and saboteur (see modes.js). Nobody takes damage; hits shove instead.
//
//  CITY RACE: everyone on foot at the same top speed, through the rings of a street
//    course, one to three laps. Jumps, dodges, move powers and shoving are all fair.
//  KING OF THE HILL: stand in the glowing circle on your own to score a point a second.
//    Two heroes in it and nobody scores, so shove them out! The hill moves every 40 s.
//  CROWN CHASE: grab the golden crown and keep it. A point a second while you wear it,
//    but it's too heavy to fly with, and any hit steals it.
//
// The host keeps the score and tells everyone twice a second; clients only report.
import { Group, Mesh, TorusGeometry, CylinderGeometry, ConeGeometry, RingGeometry, MeshBasicMaterial, AdditiveBlending, DoubleSide } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PartyMode, MODE_NAMES, ZONES, makeMode as makeParty } from './modes.js';
import { ACTIVITIES } from '../game/activities.js';
import { track } from '../game/feats.js';
import { sfx } from '../audio/audio.js';

Object.assign(MODE_NAMES, { race: 'City race', koth: 'King of the hill', crown: 'Crown chase' });
export const COURSES = { r_down: 'Downtown Dash', r_old: 'Old Town Scramble', r_ind: 'Factory Circuit', r_park: 'Park Run' };
export const POINTS_TO_WIN = 60;
const RACE_SPEED = 17;
const HILL_TIME = 40, HILL_R = 9;
const nth = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

export function makeMode(net) {
  const M = { race: Race, koth: Hill, crown: Crown }[net.settings.mode];
  return M ? new M(net) : makeParty(net);
}

// ======================================================================== shared
class Arcade extends PartyMode {
  constructor(net) {
    super(net);
    this.pts = new Map(); // slot -> points (or checkpoints passed)
    this.shoved = new Map(); // host: slot -> time of their last shove
    this.time = 0;
    this.count = 4; // the 3-2-1
    this.ph = 'count';
    this.left = net.settings.timeLimit * 60;
    this.group = new Group();
  }

  attach(s) {
    super.attach(s);
    s.scene.add(this.group);
    this.build(s);
  }

  detach() {
    if (this.s) {
      this._foot(0);
      if (this.s.events?.marker) this.s.events.marker.visible = false;
    }
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    super.detach();
  }

  build() {}
  hittable(p) { return this.ph === 'play' && p.slot !== this.mySlot; }
  canHit(t) { return !!t.netPlayer && this.ph === 'play'; }
  scoreOf(slot) { return this.pts.get(slot) | 0; }
  add(slot, n) { this.pts.set(slot, (this.pts.get(slot) || 0) + n); }

  /** Where a player is, as far as the host knows. */
  posOf(p) { return p.slot === this.mySlot ? this.s?.ctrl.pos : p.last || p.rp?.ctrl.pos; }

  /** On foot at a set top speed (0 = back to normal). */
  _foot(v) {
    const h = this.s.hero;
    if ((h.onFoot || 0) === v) return;
    h.onFoot = v;
    h.applyTraversal();
    this.s.buttons?.setVisible('descend', this.s.ctrl.canFly);
  }

  // hits shove (once a second at most, so nobody is stuck)
  hostHit(rec, victim) {
    if (this.ph !== 'play' || rec.slot === victim) return;
    const v = this.net.players[victim];
    if (!v) return;
    const a = this.posOf(rec), b = this.posOf(v);
    if (!a || !b || Math.hypot(a.x - b.x, a.z - b.z) > 45) return;
    if (this.onShove(rec, v) === false) return;
    if (this.time - (this.shoved.get(victim) ?? -9) < 1) return;
    this.shoved.set(victim, this.time);
    const m = { t: 'mpush', v: victim, by: rec.slot, x: Math.round(a.x * 10) / 10, z: Math.round(a.z * 10) / 10 };
    this.all(m);
    this._push(m);
  }

  onShove() {}

  _push(m) {
    if (m.v !== this.mySlot || !this.s) return;
    const s = this.s, c = s.ctrl;
    if (s.feel?.dodgeT > 0) { s.combat.popups.word(c.pos.x, c.pos.y + 2.4, c.pos.z, 'DODGED!', '#7fe6ff', true); return; }
    let dx = c.pos.x - m.x, dz = c.pos.z - m.z;
    if (dx * dx + dz * dz < 0.01) dx = 1;
    const face = c.heading;
    c.dash(dx, dz, this.shove || 20, 0.3, 5);
    c.heading = face;
    s.hero.rig.play('hit', 0.4);
    s.hero.shake(0.5);
    s.combat.popups.word(c.pos.x, c.pos.y + 2.4, c.pos.z, 'SHOVED!', '#ff8a5a', true);
    sfx('hurt', c.pos.x, c.pos.y, c.pos.z);
  }

  step(dt) {
    const s = this.s;
    if (!s) return;
    this.time += dt;
    s.hero.noHurt = true;
    if (this.ph === 'count') {
      const was = Math.ceil(this.count);
      this.count -= dt;
      const n = Math.ceil(this.count);
      if (n !== was && n > 0 && n <= 3) { this.showBig(`<span class="pm-count">${n}</span>`); sfx('beacon'); }
      // on your marks: everyone waits at their own spot
      const sp = this._seat || (this._seat = this.spawnPoint({}));
      if (Math.hypot(s.ctrl.pos.x - sp.x, s.ctrl.pos.z - sp.z) > 0.6) s.ctrl.teleport(sp.x, sp.y, sp.z, s.ctrl.heading);
      if (this.count <= 0) {
        this.ph = 'play';
        this.showBig('<span class="pm-count pm-go">GO!</span>');
        sfx('win');
        setTimeout(() => this.el && this.showBig(''), 900);
        for (const p of this.net.list()) if (p.rp) p.rp.setHittable(true);
      }
    } else if (this.ph === 'play') {
      this.left = Math.max(0, this.left - dt);
      this.play(dt);
      if (this.isHost && this.net.phase === 'game' && this.left <= 0) this.finish();
    }
    if (this.isHost && this.net.phase === 'game' && (this._tick -= dt) <= 0) {
      this._tick = 0.5;
      this.all(this.state());
    }
    if ((this._bT -= dt) <= 0) {
      this._bT = 0.2;
      this.setBanner(this.line());
    }
  }

  state() {
    return { t: 'mst', ph: this.ph, c: +this.count.toFixed(1), left: Math.round(this.left), pts: [...this.pts].map(([k, v]) => [k, Math.floor(v)]) };
  }

  gotState(m) {
    if (this.ph !== m.ph && m.ph === 'play' && m.left < this.net.settings.timeLimit * 60 - 3) { this.ph = 'play'; this.showBig(''); } // joined late
    if (Math.abs(this.left - m.left) > 2) this.left = m.left;
    if (this.ph === 'count' && Math.abs(this.count - m.c) > 0.6) this.count = m.c;
    for (const [k, v] of m.pts) this.pts.set(k, v);
  }

  msg(rec, m) {
    if (m.t === 'mhello' && this.isHost) this.to(rec.slot, this.state());
    else if (m.t === 'mst' && !this.isHost) this.gotState(m);
    else if (m.t === 'mpush' && !this.isHost) this._push(m);
    else this.other(rec, m);
  }

  other() {}

  leader() {
    let b = null, bv = 0;
    for (const p of this.net.list()) {
      const v = this.pts.get(p.slot) || 0;
      if (v > bv) { bv = v; b = p; }
    }
    return b;
  }

  /** Host: most points wins. */
  finish() {
    const l = [...this.net.list()].sort((a, b) => (this.pts.get(b.slot) || 0) - (this.pts.get(a.slot) || 0));
    const top = Math.floor(this.pts.get(l[0].slot) || 0);
    const win = l.filter((p) => Math.floor(this.pts.get(p.slot) || 0) === top && top > 0).map((p) => p.slot);
    this.end(win.length > 1 ? 'IT\u2019S A TIE!' : win.length ? `${l[0].name.toUpperCase()} WINS!` : 'NOBODY SCORED!', this.wonBy, '#ffd23f', win, l.map((p, i) => ({ slot: p.slot, role: nth(i + 1), note: `${Math.floor(this.pts.get(p.slot) || 0)} points` })));
  }

  _marker(camera, x, y, z) {
    const E = this.s.events;
    E.mx = x; E.my = y; E.mz = z;
    E.marker.visible = true;
    E.point(camera);
  }
}

// ======================================================================== city race
class Race extends Arcade {
  constructor(net) {
    super(net);
    this.a = ACTIVITIES.find((a) => a.id === net.settings.course) || ACTIVITIES.find((a) => a.id === 'r_down');
    this.laps = net.settings.laps || 2;
    this.next = 0; // my next ring, counted over all laps
    this.done = new Map(); // slot -> finishing time
    this.endT = 0;
    this.shove = 15;
    this.fastest = 45; // m/s, on average, with every power and dodge
    this._tellT = 0;
  }

  get n() { return this.a.course.length / 3; }
  get total() { return this.n * this.laps; }

  build(s) {
    const g = new TorusGeometry(4, 0.35, 6, 24);
    this.rings = [0, 1].map((k) => {
      const m = new Mesh(g, new MeshBasicMaterial({ color: k ? 0xb98a1f : 0xffe04a, toneMapped: false }));
      this.group.add(m);
      return m;
    });
    s.hud?.showAlert('CITY RACE', `${this.a.name}, ${this.laps} lap${this.laps > 1 ? 's' : ''}. Run through the rings!`, 'beacon');
  }

  // the starting grid: rows of three behind the line, facing the first ring
  spawnPoint(out) {
    const P = this.a.course, a = this.a, w = this.s.arena.world;
    const l = Math.hypot(P[0] - a.x, P[2] - a.z) || 1;
    const fx = (P[0] - a.x) / l, fz = (P[2] - a.z) / l;
    const i = Math.max(0, this.net.list().findIndex((p) => p.slot === this.mySlot));
    const side = ((i % 3) - 1) * 2.6, back = Math.floor(i / 3) * 2.6;
    out.x = a.x - fx * back - fz * side;
    out.z = a.z - fz * back + fx * side;
    out.y = w.groundHeight(out.x, out.z, 0.4, 3) + 0.2;
    out.heading = Math.atan2(fx, -fz);
    return out;
  }

  play(dt) {
    const s = this.s, P = this.a.course, me = this.mySlot;
    this._foot(this.done.has(me) ? 0 : RACE_SPEED);
    if (this.next < this.total) {
      const o = (this.next % this.n) * 3, c = s.ctrl.pos;
      const dx = c.x - P[o], dz = c.z - P[o + 2];
      if (dx * dx + dz * dz < 5.6 * 5.6 && c.y < P[o + 1] + 6) {
        this.next++;
        s.fx.ring(P[o], P[o + 1], P[o + 2], 3, 6, 0.35, 0xffe04a, 1.2, 3);
        sfx(this.next % this.n === 0 ? 'win' : 'coin');
        if (this.next % this.n === 0 && this.next < this.total) s.hud?.say(this.total - this.next === this.n ? 'FINAL LAP!' : `Lap ${this.next / this.n + 1}!`, 1400);
        this._tellT = 0;
      }
    }
    // tell the host how far I am, and keep telling them until they agree
    if ((this.pts.get(me) || 0) < this.next && !this.done.has(me) && (this._tellT -= dt) <= 0) {
      this._tellT = 0.4;
      if (this.isHost) this._pass(this.net.players[0], this.next);
      else this.send({ t: 'mcp', n: this.next });
    }
    if (this.isHost && this.endT > 0) {
      this.endT -= dt;
      if (this.endT <= 0) this.finish();
    }
  }

  /** Host: a player says they are through ring n (believed if nobody could have been faster). */
  _pass(rec, n) {
    if (this.ph !== 'play' || this.done.has(rec.slot) || !(n > (this.pts.get(rec.slot) || 0)) || n > this.total) return;
    const gone = this.net.settings.timeLimit * 60 - this.left;
    if (gone * this.fastest < (this.a.len / this.n) * (n - 1)) return;
    this.pts.set(rec.slot, n);
    if (n < this.total) return;
    const t = this.net.settings.timeLimit * 60 - this.left;
    this.done.set(rec.slot, t);
    const m = { t: 'mfin', s: rec.slot, n: this.done.size, tm: +t.toFixed(1) };
    this.all(m);
    this._fin(m);
    if (this.done.size === 1) this.endT = 30;
    if (this.players().every((p) => this.done.has(p.slot))) this.endT = Math.min(this.endT, 1.5);
  }

  _fin(m) {
    this.done.set(m.s, m.tm);
    const p = this.net.players[m.s];
    if (m.s === this.mySlot) {
      this.s?.hud?.showAlert(m.n === 1 ? 'YOU WIN!' : `${nth(m.n).toUpperCase()} PLACE!`, `Finished in ${this.clock(m.tm)}`, 'win');
      if (m.n === 1) track('races');
    } else this.toast(`${p?.name || 'Someone'} finished ${nth(m.n)}!${m.n === 1 ? ' 30 seconds left!' : ''}`);
  }

  other(rec, m) {
    if (m.t === 'mcp' && this.isHost) this._pass(rec, m.n | 0);
    else if (m.t === 'mfin' && !this.isHost) this._fin(m);
  }

  /** Race order: finished first, then rings passed, then who is nearest the next ring. */
  order() {
    const P = this.a.course;
    const key = (p) => {
      if (this.done.has(p.slot)) return 1e6 - this.done.get(p.slot);
      const n = this.pts.get(p.slot) || 0, o = (n % this.n) * 3, q = p.slot === this.mySlot ? this.s.ctrl.pos : p.rp?.ctrl.pos;
      return n * 100 - (q ? Math.min(99, Math.hypot(q.x - P[o], q.z - P[o + 2]) / 4) : 99);
    };
    return this.net.list().map((p) => ({ p, k: key(p) })).sort((a, b) => b.k - a.k).map((r) => r.p);
  }

  line() {
    if (!this.s) return '';
    const l = this.order(), i = l.findIndex((p) => p.slot === this.mySlot) + 1;
    const lap = Math.min(this.laps, Math.floor(this.next / this.n) + 1);
    return `<b class="pm-mode">CITY RACE</b> <b class="pm-gold">${nth(i)}</b> of ${l.length} \u00b7 lap ${lap}/${this.laps} \u00b7 ring ${this.next >= this.total ? this.n : this.next % this.n}/${this.n} \u00b7 \u23f1 ${this.clock(this.left)}`;
  }

  finish() {
    const l = this.order(), T = this.done, w = l[0];
    this.end(`${w.name.toUpperCase()} WINS!`, `${this.a.name}${T.has(w.slot) ? ` in ${this.clock(T.get(w.slot))}` : ''}`, '#ffd23f', [w.slot], l.map((p, i) => ({ slot: p.slot, role: nth(i + 1), note: T.has(p.slot) ? this.clock(T.get(p.slot)) : `${this.pts.get(p.slot) || 0} of ${this.total} rings` })));
  }

  scoreOf(slot) { return this.pts.get(slot) || 0; }

  render(dt, camera) {
    const P = this.a.course;
    const on = this.next < this.total && this.ph !== 'wait';
    for (let k = 0; k < 2; k++) {
      const m = this.rings[k], i = this.next + k;
      m.visible = on && i < this.total;
      if (!m.visible) continue;
      const o = (i % this.n) * 3, q = ((i + this.n - 1) % this.n) * 3;
      m.position.set(P[o], P[o + 1], P[o + 2]);
      m.rotation.y = i ? Math.atan2(P[o] - P[q], P[o + 2] - P[q + 2]) : Math.atan2(P[0] - this.a.x, P[2] - this.a.z);
      m.scale.setScalar(k ? 0.6 : 1.1);
    }
    if (on) {
      const o = (this.next % this.n) * 3;
      this._marker(camera, P[o], P[o + 1] - 1, P[o + 2]);
    } else this.s.events.marker.visible = false;
  }

  mapDots(list) {
    const o = (this.next % this.n) * 3;
    if (this.next < this.total) list.push({ x: this.a.course[o], z: this.a.course[o + 2], color: '#ffd23f' });
    return list;
  }
}

// ======================================================================== king of the hill
class Hill extends Arcade {
  constructor(net) {
    super(net);
    this.wonBy = 'Longest on the hill';
    this.h = 0;
    this.hillT = HILL_TIME;
    this.who = -1; // who is scoring (-1 nobody, -2 a fight over it)
    this.shove = 26;
  }

  build(s) {
    const z = this.zone, A = s.activities;
    this.hills = [[0, 0], [62, 6], [-6, 62], [-62, -6], [6, -62], [44, -44]].map(([x, d]) => A._ground(s.arena.world, z.x + x, z.z + d));
    const mat = (o) => new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: o, side: DoubleSide, depthWrite: false, blending: AdditiveBlending });
    this.disc = new Mesh(new RingGeometry(HILL_R - 0.7, HILL_R, 48).rotateX(-Math.PI / 2), mat(0.9));
    this.wall = new Mesh(new CylinderGeometry(HILL_R, HILL_R, 7, 40, 1, true).translate(0, 3.5, 0), mat(0.22));
    this.group.add(this.disc, this.wall);
    this._edge();
    this._move();
    s.hud?.showAlert('KING OF THE HILL', `Stand in the glowing circle on your own to score. First to ${POINTS_TO_WIN} wins!`, 'beacon');
  }

  detach() {
    this._dropEdge();
    super.detach();
  }

  spawnPoint(out) { return super.spawnPoint(out, this.mySlot, 24); }

  _move() {
    const p = this.hills[this.h % this.hills.length];
    this.group.position.set(p[0], p[1] + 0.25, p[2]);
    this._warp = 0.6;
  }

  inside(q) {
    const p = this.hills[this.h % this.hills.length];
    return !!q && (q.x - p[0]) ** 2 + (q.z - p[2]) ** 2 < HILL_R * HILL_R && q.y > p[1] - 2 && q.y < p[1] + 7;
  }

  play(dt) {
    this.bounds();
    if (!this.isHost) return;
    this.hillT -= dt;
    if (this.hillT <= 0) {
      this.hillT = HILL_TIME;
      this._newHill(this.h + 1);
      this.all(this.state());
    }
    let who = -1;
    for (const p of this.net.list()) if (p.connected !== false && this.inside(this.posOf(p))) who = who === -1 ? p.slot : -2;
    this.who = who;
    if (who >= 0) {
      this.add(who, dt);
      if (this.pts.get(who) >= POINTS_TO_WIN) this.finish();
    }
  }

  _newHill(h) {
    this.h = h;
    this._move();
    sfx('beacon');
    this.s.hud?.say('The hill has moved!', 1500);
  }

  state() { return { ...super.state(), h: this.h, w: this.who, ht: Math.round(this.hillT) }; }
  gotState(m) {
    super.gotState(m);
    this.who = m.w;
    this.hillT = m.ht;
    if (m.h !== this.h && this.s) this._newHill(m.h);
  }

  line() {
    const w = this.net.players[this.who], me = this.who === this.mySlot;
    const st = this.who === -2 ? '<b class="pm-red">FIGHT FOR IT!</b>' : me ? '<b class="pm-green">YOU\u2019RE SCORING!</b>' : 'Nobody on the hill';
    const t = this.leader();
    return `<b class="pm-mode">KING OF THE HILL</b> \u23f1 ${this.clock(this.left)} \u00b7 you <b class="pm-gold">${this.scoreOf(this.mySlot)}</b>/${POINTS_TO_WIN} \u00b7 ${t && t.slot !== this.mySlot ? `${esc(t.name)} ${this.scoreOf(t.slot)} \u00b7 ` : ''}${w && !me ? `${esc(w.name)} is scoring` : st}`;
  }

  render(dt, camera) {
    const t = this.time, c = this.who === -2 ? 0xff5a3c : this.who === this.mySlot ? 0x5cdc4a : this.who >= 0 ? 0x4aa8ff : 0xffd23f;
    this.disc.material.color.setHex(c);
    this.wall.material.color.setHex(c);
    const inn = this.inside(this.s.ctrl.pos);
    this.wall.material.opacity = inn ? 0.05 : 0.17 + Math.sin(t * 4) * 0.05;
    if (this._warp > 0) this._warp = Math.max(0, this._warp - dt);
    this.wall.scale.y = 1 + this._warp * 8; // a tall flash when it moves
    const p = this.group.position;
    if (inn) this.s.events.marker.visible = false;
    else this._marker(camera, p.x, p.y + 2, p.z);
  }

  mapDots(list) {
    list.push({ x: this.group.position.x, z: this.group.position.z, color: '#ffd23f' });
    return list;
  }
}

// ======================================================================== crown chase
class Crown extends Arcade {
  constructor(net) {
    super(net);
    this.wonBy = 'Wore the crown the longest';
    this.holder = -1;
    this.safeT = 0; // a moment's grace after taking it
    this.shove = 22;
    this.at = [0, 0, 0];
  }

  build(s) {
    const gs = [new CylinderGeometry(0.42, 0.36, 0.3, 10, 1, true)];
    for (let i = 0; i < 5; i++) gs.push(new ConeGeometry(0.13, 0.34, 4).translate(Math.cos((i / 5) * 6.283) * 0.38, 0.3, Math.sin((i / 5) * 6.283) * 0.38));
    this.mesh = new Mesh(mergeGeometries(gs), new MeshBasicMaterial({ color: 0xffcf30, side: DoubleSide, toneMapped: false }));
    this.beam = new Mesh(new CylinderGeometry(0.5, 0.9, 40, 10, 1, true).translate(0, 20, 0), new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.25, side: DoubleSide, depthWrite: false, blending: AdditiveBlending }));
    this.group.add(this.mesh, this.beam);
    this._drop(this.zone.x, this.zone.z);
    this._edge();
    s.hud?.showAlert('CROWN CHASE', `Grab the crown and keep it! Hit the wearer to steal it. First to ${POINTS_TO_WIN} wins!`, 'beacon');
  }

  detach() {
    this._dropEdge();
    super.detach();
  }

  spawnPoint(out) { return super.spawnPoint(out, this.mySlot, 26); }

  _drop(x, z) { this.at = this.s.activities._ground(this.s.arena.world, x, z); }

  _give(slot) {
    const old = this.holder;
    this.holder = slot;
    if (!this.s || slot === old) return;
    const p = this.net.players[slot];
    if (slot === this.mySlot) {
      this.s.hud?.showAlert('YOU HAVE THE CROWN!', 'Run! It\u2019s too heavy to fly with.', 'win');
      sfx('level');
    } else if (old === this.mySlot) {
      this.s.hud?.say(`${p?.name || 'Someone'} stole the crown!`, 1600);
      sfx('fail');
    } else if (p) this.toast(`${p.name} has the crown!`);
  }

  onShove(rec, v) {
    if (v.slot !== this.holder) return true;
    if (this.safeT > 0) return false;
    this.safeT = 1.5;
    this._give(rec.slot);
    this.all(this.state());
    return true;
  }

  play(dt) {
    this.bounds();
    this._foot(this.holder === this.mySlot ? RACE_SPEED : 0);
    if (!this.isHost) return;
    if (this.safeT > 0) this.safeT -= dt;
    const l = this.net.list();
    if (this.holder >= 0) {
      const p = this.net.players[this.holder];
      if (!p || p.connected === false) { // they left: the crown goes back to the middle
        this.holder = -1;
        this._drop(this.zone.x, this.zone.z);
        return;
      }
      this.add(this.holder, dt);
      if (this.pts.get(this.holder) >= POINTS_TO_WIN) this.finish();
      return;
    }
    for (const p of l) {
      const q = this.posOf(p);
      if (p.connected === false || !q || Math.hypot(q.x - this.at[0], q.z - this.at[2]) > 2.4 || Math.abs(q.y - this.at[1]) > 3) continue;
      this.safeT = 1.5;
      this._give(p.slot);
      this.all(this.state());
      break;
    }
  }

  state() { return { ...super.state(), h: this.holder }; }
  gotState(m) {
    super.gotState(m);
    if (m.h !== this.holder) {
      if (m.h < 0 && this.s) this._drop(this.zone.x, this.zone.z);
      this._give(m.h);
    }
  }

  line() {
    const w = this.net.players[this.holder], t = this.leader();
    return `<b class="pm-mode">CROWN CHASE</b> \u23f1 ${this.clock(this.left)} \u00b7 you <b class="pm-gold">${this.scoreOf(this.mySlot)}</b>/${POINTS_TO_WIN} \u00b7 ${t && t.slot !== this.mySlot ? `${esc(t.name)} ${this.scoreOf(t.slot)} \u00b7 ` : ''}${this.holder === this.mySlot ? '<b class="pm-green">KEEP RUNNING!</b>' : w ? `<b class="pm-red">Catch ${esc(w.name)}!</b>` : 'Grab the crown!'}`;
  }

  render(dt, camera) {
    const g = this.group.position, H = this.holder, me = H === this.mySlot;
    let marker = true;
    if (H >= 0) {
      const root = me ? this.s.hero.rig.root : this.net.players[H]?.rp?.rig.root;
      if (root) g.set(root.position.x, root.position.y + (me ? this.s.hero.eyeHeight : 1.75) + 0.5, root.position.z);
      marker = !me;
    } else g.set(this.at[0], this.at[1] + 1.4 + Math.sin(this.time * 2.5) * 0.15, this.at[2]);
    this.mesh.rotation.y = this.time * 1.5;
    this.mesh.scale.setScalar(H >= 0 ? 1 : 2);
    this.mesh.visible = !(me && this.s.cam.inFirst);
    this.beam.visible = !me;
    this.beam.material.opacity = Math.max(0, Math.min(0.25, (Math.hypot(camera.position.x - g.x, camera.position.z - g.z) - 12) / 160)); // not in your face up close
    if (marker) this._marker(camera, g.x, g.y - 1, g.z);
    else this.s.events.marker.visible = false;
  }

  mapDots(list) {
    list.push({ x: this.group.position.x, z: this.group.position.z, color: '#ffd23f' });
    return list;
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { ZONES };
