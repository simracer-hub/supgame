// Party game modes for multiplayer (free roam and PvP live in netGame.js itself):
//
//  HIDE & SEEK: one seeker (two with 7+ players) counts to 30 with their eyes shut while
//    everyone else hides somewhere in the play zone. Then the seeker hunts: any hit on a
//    hider means FOUND, and found hiders join the seekers. Every minute the hiders glow
//    for a moment. Hiders win if anyone is still hidden when the clock runs out.
//
//  SABOTEUR: one secret saboteur (two with 8+ players) is hiding among the heroes. Heroes
//    fix things around the zone (stand at your glowing task and hold ACTION). The saboteur
//    pretends to, and can take a hero down with any hit (then has to wait before the next).
//    Taken-down heroes become ghosts: nobody alive can see them, but they can still finish
//    their tasks. Find a downed hero and REPORT, or CALL COUNCIL at the zone's centre once
//    per game: everyone meets, talks in chat and votes someone out (or skips).
//    Heroes win when every task is done or every saboteur is voted out; the saboteurs win
//    when there are as many of them as heroes left standing.
//
// The host decides everything (roles, finds, takedowns, votes, wins) and tells the
// others; clients only ask. Nobody takes damage in these modes.
import {
  Group, Mesh, CylinderGeometry, RingGeometry, BoxGeometry, SphereGeometry, MeshBasicMaterial, MeshToonMaterial,
  AdditiveBlending, DoubleSide,
} from 'three';
import { html, onPress } from '../ui/dom.js';
import { input, consume } from '../input/inputState.js';
import { HEROES } from '../heroes/registry.js';
import { MODE_FLY } from '../heroes/controller.js';
import { sfx } from '../audio/audio.js';

/** Where a party game is played: a circle of the city with plenty of corners. */
export const ZONES = {
  oldtown: { name: 'Old Town', x: -272, z: 0, r: 118 },
  downtown: { name: 'Downtown', x: 16, z: 0, r: 118 },
  docks: { name: 'Docks', x: -505, z: 20, r: 110 },
  park: { name: 'Park', x: 0, z: 470, r: 120 },
};
const MAX_ALT = 32; // how far above the ground/roof you may fly (no hiding in the sky)
const HIDE_TIME = 30;
const PING_EVERY = 60;
const KILL_CD = 25;
const KILL_REACH = 9;
const FIND_REACH = 30;
const MEET_TIME = 50;
const TASK_HOLD = 3;
const TASK_NAMES = ['Fix the street light', 'Reset the traffic signal', 'Patch the water main', 'Reboot the camera', 'Sort the parcels', 'Refuel the generator', 'Tune the radio mast', 'Clear the drain', 'Charge the battery', 'Repair the fuse box', 'Calibrate the scanner', 'Restock the kiosk'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function makeMode(net) {
  const m = net.settings.mode;
  if (m === 'hns') return new HideSeek(net);
  if (m === 'sab') return new Saboteur(net);
  return null;
}

export const MODE_NAMES = { coop: 'Free roam', pvp: 'PvP arena', hns: 'Hide & seek', sab: 'Saboteur' };

// ======================================================================== shared
export class PartyMode {
  constructor(net) {
    this.net = net;
    this.zone = ZONES[net.settings.zone] || ZONES.oldtown;
    this.s = null;
    this.el = null; // overlay root (inside the HUD)
    this.ph = 'wait';
    this.left = 0;
    this._tick = 0;
    this._bT = 0;
    this._warnT = 0;
  }

  get isHost() { return this.net.isHost; }
  get mySlot() { return this.net.mySlot; }
  players() { return this.net.list().filter((p) => p.connected !== false); }
  send(m) { if (this.isHost) this.msg(this.net.players[0], m); else this.net.transport.send(m); }
  all(m) { this.net._broadcast(m); }
  to(slot, m) {
    if (slot === this.mySlot) this.msg(this.net.players[0], m, true);
    else { const p = this.net.players[slot]; if (p?.connected !== false && p?.pid) this.net.transport.send(p.pid, m); }
  }
  toast(t) { this.net.ui.toast?.(t); }

  attach(s) {
    this.s = s;
    s.hero.noHurt = true;
    // no traffic in party games: the zone's middle (where the council meets) is a road junction
    if (s.traffic) {
      this._traffic = s.traffic.enabled;
      s.traffic.enabled = false;
      s.traffic.clear();
    }
    this.el = html('<div class="pm-ui"><div class="pm-banner"></div><div class="pm-big" style="display:none"></div></div>');
    s.hud.el.appendChild(this.el);
    this.banner = this.el.querySelector('.pm-banner');
    this.big = this.el.querySelector('.pm-big');
    if (!this.isHost) this.net.transport.send({ t: 'mhello' });
  }

  detach() {
    if (this.s) {
      this.s.hero.noHurt = false;
      if (this.s.traffic && this._traffic !== undefined) this.s.traffic.enabled = this._traffic;
    }
    this.el?.remove();
    this.el = null;
    this.s = null;
  }

  /** A start point in the zone: a ring round the centre, at street level. */
  spawnPoint(out, slot = this.mySlot, r = 10) {
    const n = Math.max(2, this.net.list().length);
    const a = (Math.max(0, slot) / n) * Math.PI * 2;
    out.x = this.zone.x + Math.cos(a) * r;
    out.z = this.zone.z + Math.sin(a) * r;
    out.y = this.s.arena.world.groundHeight(out.x, out.z, 0.4, 3) + 0.2;
    out.heading = Math.atan2(this.zone.x - out.x, -(this.zone.z - out.z));
    return out;
  }

  /** Keep me in the zone and out of the sky. */
  bounds() {
    const s = this.s, c = s.ctrl, z = this.zone;
    const dx = c.pos.x - z.x, dz = c.pos.z - z.z;
    const d = Math.hypot(dx, dz);
    if (d > z.r) {
      c.pos.x = z.x + (dx / d) * z.r;
      c.pos.z = z.z + (dz / d) * z.r;
      c.vel.x *= -0.3;
      c.vel.z *= -0.3;
      this._warn('Stay in the play zone!');
    }
    if (c.mode === MODE_FLY && c.pos.y - c.groundY > MAX_ALT) {
      c.vel.y = Math.min(c.vel.y, -6);
      this._warn('Not so high!');
    }
  }

  _warn(t) {
    const n = performance.now();
    if (n - this._warnT > 2500) {
      this._warnT = n;
      this.s.hud?.say(t, 1200);
    }
  }

  /** The zone edge drawn on the ground for everyone (a ring of posts would cost more). */
  _edge() {
    const g = new Mesh(new RingGeometry(this.zone.r - 0.6, this.zone.r, 96), new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.7, side: DoubleSide, depthWrite: false }));
    g.rotation.x = -Math.PI / 2;
    g.position.set(this.zone.x, 0.35, this.zone.z);
    g.renderOrder = 2;
    this.s.scene.add(g);
    this.edge = g;
  }

  _dropEdge() {
    if (!this.edge) return;
    this.edge.removeFromParent();
    this.edge.geometry.dispose();
    this.edge.material.dispose();
    this.edge = null;
  }

  setBanner(html) {
    if (this._bannerHtml === html) return;
    this._bannerHtml = html;
    this.banner.innerHTML = html;
  }

  showBig(html) {
    this.big.style.display = html ? '' : 'none';
    if (html && this._bigHtml !== html) this.big.innerHTML = html;
    this._bigHtml = html;
  }

  clock(t) {
    t = Math.max(0, Math.round(t));
    return `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`;
  }

  /** Who sees whose name tag and model; called a few times a second. */
  visibility() {}
  mapDots() { return null; }
  ctx() { return false; }
  hittable() { return false; }
  canHit() { return false; }
  hostHit() {}
  step() {}
  msg() {}

  /** Host: game over. rows: [{ slot, role, note }] */
  end(title, sub, color, winners, rows) {
    if (this.net.phase !== 'game') return;
    const mvp = winners[0] ?? 0;
    const w = this.net.players[mvp];
    const info = {
      custom: true, title, sub, color, slot: mvp, name: w?.name, hero: w?.hero, winners,
      rows: rows.map((r) => ({ ...r, name: this.net.players[r.slot]?.name || '?', hero: this.net.players[r.slot]?.hero || 'glizzy' })),
      scores: this.net._scoreList(),
    };
    this.net.phase = 'ended';
    this.net._broadcast({ t: 'end', why: 'win', info });
    this.net._ended({ why: 'win', info });
  }
}

// ======================================================================== hide & seek
class HideSeek extends PartyMode {
  constructor(net) {
    super(net);
    this.seekers = new Set();
    this.found = new Set(); // hiders who were found (now seekers)
    this.pingT = 0;
    this.glowT = 0;
    if (this.isHost) {
      const l = shuffle(this.players().map((p) => p.slot));
      const n = l.length >= 7 ? 2 : 1;
      for (let i = 0; i < n; i++) this.seekers.add(l[i]);
      this.ph = 'hide';
      this.left = HIDE_TIME;
    }
  }

  get iSeek() { return this.seekers.has(this.mySlot); }
  role(slot) { return this.seekers.has(slot) ? 'seek' : 'hide'; }

  attach(s) {
    super.attach(s);
    this._edge();
    this.blind = html('<div class="pm-blind"><b>COUNT TO 30!</b><span></span><small>Everyone else is hiding\u2026</small></div>');
    this.el.appendChild(this.blind);
    this.blind.style.display = 'none';
    this._roleAlert();
  }

  detach() {
    this._dropEdge();
    super.detach();
  }

  _roleAlert() {
    if (!this.s || this.ph === 'wait') return;
    if (this._alerted === this.role(this.mySlot)) return;
    this._alerted = this.role(this.mySlot);
    if (this.iSeek) this.s.hud?.showAlert('YOU ARE THE SEEKER', this.ph === 'hide' ? 'Count to 30, then find everyone! Hit a hider to find them.' : 'Find the rest! Hit a hider to find them.', 'alert');
    else this.s.hud?.showAlert('HIDE!', `${HIDE_TIME} seconds to hide somewhere in ${this.zone.name}. Don\u2019t get hit!`, 'beacon');
  }

  spawnPoint(out) {
    // seekers start (and count) in the middle; hiders spread out from there
    return super.spawnPoint(out, this.mySlot, this.iSeek ? 3 : 12);
  }

  hittable(p) { return this.ph === 'seek' && this.iSeek && !this.seekers.has(p.slot); }
  canHit(t) { const rp = t.netPlayer; return !!rp && this.hittable(this.net.players[rp.slot] || {}); }

  hostHit(rec, victim) {
    if (this.ph !== 'seek' || !this.seekers.has(rec.slot) || this.seekers.has(victim)) return;
    const v = this.net.players[victim];
    if (!v) return;
    // close enough to have really found them (no sniping hiders from across the zone)
    const a = rec.slot === 0 ? this.s?.ctrl.pos : rec.last, b = victim === 0 ? this.s?.ctrl.pos : v.last;
    if (!a || !b || Math.hypot(a.x - b.x, a.z - b.z) > FIND_REACH) return;
    this.seekers.add(victim);
    this.found.add(victim);
    this.all({ t: 'mfound', v: victim, by: rec.slot });
    this._found(victim, rec.slot);
    this._state();
    this._check();
  }

  _found(v, by) {
    const vp = this.net.players[v], bp = this.net.players[by];
    this.toast(`${bp?.name || 'The seeker'} found ${vp?.name || 'someone'}!`);
    if (v === this.mySlot) {
      this.s?.hud?.showAlert('FOUND!', 'Now you\u2019re a seeker too: help find the others!', 'fail');
      sfx('fail');
    } else if (by === this.mySlot) {
      const rp = vp?.rp;
      if (rp && this.s) this.s.combat.popups.word(rp.ctrl.pos.x, rp.ctrl.pos.y + 2.4, rp.ctrl.pos.z, 'FOUND!', '#ffd23f', true);
      sfx('win');
    }
    this._refreshHittable();
  }

  _refreshHittable() {
    for (const p of this.net.list()) if (p.rp) p.rp.setHittable(this.hittable(p));
  }

  step(dt) {
    const s = this.s;
    if (!s) return;
    s.hero.noHurt = true;
    // host: the clock
    if (this.isHost && this.net.phase === 'game') {
      this.left -= dt;
      if (this.ph === 'hide' && this.left <= 0) {
        this.ph = 'seek';
        this.left = this.net.settings.timeLimit * 60;
        this.pingT = PING_EVERY;
        this.all({ t: 'mgo' });
        this._go();
      } else if (this.ph === 'seek') {
        this.pingT -= dt;
        if (this.pingT <= 0) {
          this.pingT = PING_EVERY;
          this.all({ t: 'mping' });
          this._ping();
        }
        if (this.left <= 0) this._check(true);
      }
      this._tick -= dt;
      if (this._tick <= 0) {
        this._tick = 1;
        this._state();
        this._check();
      }
    } else if (this.ph !== 'wait') this.left = Math.max(0, this.left - dt);
    // counting seekers stay put with their eyes shut
    const counting = this.ph === 'hide' && this.iSeek;
    if (counting !== this._blindOn) {
      this._blindOn = counting;
      this.blind.style.display = counting ? '' : 'none';
    }
    if (counting) {
      const n = Math.ceil(this.left);
      if (n !== this._blindN) { this._blindN = n; this.blind.querySelector('span').textContent = n; }
      const c = s.ctrl, sp = this._seat || (this._seat = this.spawnPoint({}));
      if (Math.hypot(c.pos.x - sp.x, c.pos.z - sp.z) > 0.5 || c.pos.y > sp.y + 2) c.teleport(sp.x, sp.y, sp.z, c.heading);
    }
    // the hiders' glow every minute
    if (this.glowT > 0) {
      this.glowT -= dt;
      if (this.iSeek && Math.random() < 0.5) {
        for (const p of this.net.list()) {
          if (this.seekers.has(p.slot) || !p.rp?.has) continue;
          const q = p.rp.ctrl.pos;
          s.fx.particle(q.x + (Math.random() - 0.5), q.y + Math.random() * 3, q.z + (Math.random() - 0.5), 0, 6, 0, 0.8, 0.5, 0, 0xffd23f);
        }
      }
    }
    this.bounds();
    if ((this._bT -= dt) > 0) return; // the banner: a few times a second is plenty
    this._bT = 0.2;
    const hidersLeft = this.net.list().filter((p) => !this.seekers.has(p.slot) && p.connected !== false).length;
    const phase = this.ph === 'hide' ? `Hiding: ${Math.ceil(this.left)}` : this.ph === 'seek' ? `\u23f1 ${this.clock(this.left)}` : 'Getting ready\u2026';
    this.setBanner(`<b class="pm-mode">HIDE & SEEK</b> ${phase} \u00b7 ${hidersLeft} hiding \u00b7 you are <b class="${this.iSeek ? 'pm-red' : 'pm-green'}">${this.iSeek ? 'SEEKING' : 'HIDING'}</b>${this.glowT > 0 ? ' \u00b7 <b class="pm-gold">HIDERS GLOWING!</b>' : ''}`);
  }

  _go() {
    if (!this.s) return;
    if (this.iSeek) {
      this.s.hud?.showAlert('READY OR NOT\u2026', 'Here I come! Hit hiders to find them.', 'alert');
      sfx('alert');
    } else this.s.hud?.showAlert('THE SEEKER IS COMING!', 'Stay hidden\u2026', 'alert');
    this._refreshHittable();
  }

  _ping() {
    this.glowT = 3;
    if (!this.s) return;
    if (!this.iSeek) this.s.hud?.say('You\u2019re glowing! Move if you\u2019re spotted!', 1800);
    else sfx('beacon');
  }

  _state() {
    this.all({ t: 'mst', ph: this.ph, left: Math.round(this.left), seek: [...this.seekers] });
  }

  _check(timeUp = false) {
    if (this.ph !== 'seek' || this.net.phase !== 'game') return;
    const l = this.players();
    const hiders = l.filter((p) => !this.seekers.has(p.slot));
    const seekers = l.filter((p) => this.seekers.has(p.slot));
    const rows = () => this.net.list().map((p) => ({ slot: p.slot, role: this.found.has(p.slot) ? 'Found' : this.seekers.has(p.slot) ? 'Seeker' : 'Hider', note: this.found.has(p.slot) ? 'joined the seekers' : this.seekers.has(p.slot) ? '' : 'never found!' }));
    if (!hiders.length) this.end('SEEKERS WIN!', 'Everyone was found', '#ff5a3c', seekers.map((p) => p.slot), rows());
    else if (timeUp || !seekers.length) this.end('HIDERS WIN!', `${hiders.length} still hidden when time ran out`, '#5cdc4a', hiders.map((p) => p.slot), rows());
  }

  visibility() {
    // name tags only for your own side, so nobody gives the hiders away
    for (const p of this.net.list()) {
      const rp = p.rp;
      if (!rp) continue;
      rp.noTag = this.seekers.has(p.slot) !== this.iSeek;
      rp.tagColor = this.seekers.has(p.slot) ? '#ff5a3c' : null;
    }
  }

  mapDots(list) {
    // the minimap shows only your own side
    for (let i = list.length - 1; i >= 0; i--) if (this.seekers.has(list[i].slot) !== this.iSeek) list.splice(i, 1);
    return list;
  }

  msg(rec, m) {
    switch (m.t) {
      case 'mhello':
        if (this.isHost) this.to(rec.slot, { t: 'mst', ph: this.ph, left: Math.round(this.left), seek: [...this.seekers] });
        break;
      case 'mst': {
        if (this.isHost) break;
        const was = this.iSeek;
        this.ph = m.ph;
        this.left = m.left;
        this.seekers = new Set(m.seek);
        if (was !== this.iSeek || !this._alerted) this._roleAlert();
        this._refreshHittable();
        break;
      }
      case 'mgo':
        if (!this.isHost) { this.ph = 'seek'; this.left = this.net.settings.timeLimit * 60; this._go(); }
        break;
      case 'mping':
        if (!this.isHost) this._ping();
        break;
      case 'mfound':
        if (!this.isHost) {
          this.seekers.add(m.v);
          this.found.add(m.v);
          this._found(m.v, m.by);
        }
        break;
    }
  }
}

// ======================================================================== saboteur
class Saboteur extends PartyMode {
  constructor(net) {
    super(net);
    this.sabs = new Set(); // host: every saboteur; client: only filled in for saboteurs
    this.dead = new Set();
    this.bodies = []; // { slot, x, y, z, mesh }
    this.tasks = []; // mine: { i, x, y, z, name, done }
    this.done = 0;
    this.total = 1;
    this.voted = new Set();
    this.myVote = null;
    this.called = false; // used my council call
    this.cd = 10; // saboteur: seconds until a takedown is possible
    this.holdT = 0;
    if (this.isHost) {
      const l = shuffle(this.players().map((p) => p.slot));
      const n = l.length >= 8 ? 2 : 1;
      for (let i = 0; i < n; i++) this.sabs.add(l[i]);
      this.lastKill = new Map(); // slot -> time of their last takedown
      this.calls = new Set();
      this.votes = new Map();
      this.assigned = new Map(); // slot -> [{ x, y, z, name, done }]
      this.ph = 'play';
      this._pendingHello = [];
      this.t0 = performance.now();
    }
  }

  get iSab() { return this.sabs.has(this.mySlot); }
  get iDead() { return this.dead.has(this.mySlot); }

  attach(s) {
    super.attach(s);
    this._edge();
    // the council table in the middle of the zone
    const g = new Group();
    const top = new Mesh(new CylinderGeometry(3.2, 3.2, 0.4, 20), new MeshToonMaterial({ color: 0x6b3fd6 }));
    top.position.y = 1;
    const leg = new Mesh(new CylinderGeometry(0.6, 0.9, 1, 10), new MeshToonMaterial({ color: 0x2b2f3a }));
    leg.position.y = 0.5;
    const bell = new Mesh(new SphereGeometry(0.5, 12, 8), new MeshToonMaterial({ color: 0xffd23f }));
    bell.position.y = 1.5;
    g.add(top, leg, bell);
    const y = s.arena.world.groundHeight(this.zone.x, this.zone.z, 0.4, 3);
    g.position.set(this.zone.x, y, this.zone.z);
    s.scene.add(g);
    this.table = g;
    this.pillarGeo = new CylinderGeometry(0.9, 0.9, 30, 10, 1, true);
    this.pillarMat = new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
    this.pillarMat.toneMapped = false;
    for (const t of this.tasks) if (!t.done) this._pillar(t); // a role that came before the session started
    if (this.isHost) {
      this._makeTasks();
      for (const slot of this._pendingHello) this._sendRole(slot);
      this._pendingHello.length = 0;
      this._sendRole(0);
    }
  }

  detach() {
    this._dropEdge();
    this.table?.removeFromParent();
    for (const t of this.tasks) t.mesh?.removeFromParent();
    for (const b of this.bodies) b.mesh.removeFromParent();
    this.bodies.length = 0;
    this.vote?.remove();
    super.detach();
  }

  // ---------------------------------------------------------------- host: setup
  _makeTasks() {
    // stations at street level round the zone (not on roofs, not out of bounds)
    const w = this.s.arena.world, z = this.zone;
    const spots = [];
    for (let k = 0; k < 400 && spots.length < 14; k++) {
      const a = Math.random() * Math.PI * 2, d = z.r * (0.2 + Math.random() * 0.72);
      const x = z.x + Math.cos(a) * d, zz = z.z + Math.sin(a) * d;
      const gy = w.groundHeight(x, zz, 0.6, 3);
      if (gy > 0.6) continue;
      if (spots.some((p) => Math.hypot(p.x - x, p.z - zz) < 22)) continue;
      spots.push({ x: Math.round(x * 10) / 10, y: Math.round(gy * 100) / 100, z: Math.round(zz * 10) / 10 });
    }
    const names = shuffle([...TASK_NAMES]);
    spots.forEach((p, i) => { p.name = names[i % names.length]; });
    const per = this.net.settings.tasks || 4;
    let total = 0;
    for (const p of this.players()) {
      const mine = shuffle([...spots.keys()]).slice(0, Math.min(per, spots.length)).map((i) => ({ ...spots[i], done: false }));
      this.assigned.set(p.slot, mine);
      if (!this.sabs.has(p.slot)) total += mine.length;
    }
    this.total = Math.max(1, total);
    this.done = 0;
  }

  /** Host: the shared task bar. A hero who left only counts for what they finished. */
  _count() {
    let done = 0, total = 0;
    for (const [slot, list] of this.assigned) {
      if (this.sabs.has(slot)) continue;
      const here = this.net.players[slot]?.connected !== false && this.net.players[slot];
      for (const t of list) {
        if (t.done) done++;
        if (t.done || here) total++;
      }
    }
    this.done = done;
    this.total = Math.max(1, total);
  }

  _sendRole(slot) {
    const mine = this.assigned.get(slot) || [];
    const sab = this.sabs.has(slot);
    this.to(slot, {
      t: 'mrole', sab, mates: sab ? [...this.sabs].filter((q) => q !== slot) : [],
      tasks: mine.map((q) => [q.x, q.y, q.z, q.name, q.done ? 1 : 0]),
    });
    this.to(slot, this._stateMsg());
  }

  _stateMsg() {
    return { t: 'mst', ph: this.ph, left: Math.round(this.left), done: this.done, total: this.total, dead: [...this.dead] };
  }

  // ---------------------------------------------------------------- roles
  _gotRole(m) {
    if (!this.isHost) this.sabs = new Set(m.sab ? [this.mySlot, ...m.mates] : []); // the host (the referee) already knows them all
    for (const t of this.tasks) t.mesh?.removeFromParent();
    this.tasks = m.tasks.map(([x, y, z, name, done], i) => ({ i, x, y, z, name, done: !!done, mesh: null }));
    for (const t of this.tasks) if (!t.done) this._pillar(t);
    if (!this._alerted && this.s) {
      this._alerted = true;
      if (m.sab) {
        const mates = m.mates.map((q) => this.net.players[q]?.name).filter(Boolean);
        this.s.hud?.showAlert('YOU ARE THE SABOTEUR', `Pretend to do tasks. Hit a hero to take them down (then wait ${KILL_CD} s). Don\u2019t get voted out!${mates.length ? ' Your partner: ' + mates.join(', ') : ''}`, 'fail');
      } else this.s.hud?.showAlert('YOU ARE A HERO', 'Do your tasks (the glowing pillars). Someone here is a saboteur\u2026 REPORT anyone you find knocked down.', 'beacon');
    }
    this._refreshHittable();
  }

  _pillar(t) {
    if (!this.s || t.mesh) return;
    const m = new Mesh(this.pillarGeo, this.pillarMat);
    m.position.set(t.x, t.y + 15, t.z);
    m.renderOrder = 3;
    this.s.scene.add(m);
    t.mesh = m;
  }

  hittable(p) {
    return this.ph === 'play' && this.iSab && !this.iDead && !this.sabs.has(p.slot) && !this.dead.has(p.slot);
  }

  canHit(t) { const rp = t.netPlayer; return !!rp && this.hittable(this.net.players[rp.slot] || {}); }

  _refreshHittable() {
    for (const p of this.net.list()) if (p.rp) p.rp.setHittable(this.hittable(p));
  }

  // ---------------------------------------------------------------- host: takedowns, tasks, meetings
  hostHit(rec, victim) {
    if (this.ph !== 'play' || !this.sabs.has(rec.slot) || this.dead.has(rec.slot)) return;
    if (this.sabs.has(victim) || this.dead.has(victim)) return;
    const t = performance.now();
    if (t - this.t0 < 10000 || t - (this.lastKill.get(rec.slot) || -1e9) < KILL_CD * 1000) return;
    const a = rec.slot === 0 ? this.s.ctrl.pos : rec.last, v = victim === 0 ? this.s.ctrl.pos : this.net.players[victim]?.last;
    if (!a || !v || Math.hypot(a.x - v.x, a.z - v.z) > KILL_REACH) return;
    this.lastKill.set(rec.slot, t);
    this.to(rec.slot, { t: 'mcd', s: KILL_CD });
    const m = { t: 'mdead', v: victim, x: Math.round(v.x * 10) / 10, y: Math.round(v.y * 10) / 10, z: Math.round(v.z * 10) / 10 };
    this.all(m);
    this._died(m);
    this._check();
  }

  _died(m) {
    this.dead.add(m.v);
    const p = this.net.players[m.v];
    if (this.s) {
      const body = this._body(m.x, m.y, m.z, HEROES[p?.hero]?.color || '#ffffff');
      this.bodies.push({ slot: m.v, x: m.x, y: m.y, z: m.z, mesh: body });
    }
    if (m.v === this.mySlot) {
      this.s?.hud?.showAlert('YOU WERE TAKEN DOWN!', 'You\u2019re a ghost now: nobody alive can see you, but you can still finish your tasks.', 'fail');
      sfx('ko_me');
      this.s?.cam.cinematic(2);
    }
    this._refreshHittable();
  }

  _body(x, y, z, color) {
    const g = new Group();
    const torso = new Mesh(new BoxGeometry(0.9, 0.35, 1.7), new MeshToonMaterial({ color }));
    torso.position.y = 0.2;
    const head = new Mesh(new SphereGeometry(0.32, 10, 8), new MeshToonMaterial({ color: 0xf1c7a0 }));
    head.position.set(0, 0.25, 1.1);
    const ring = new Mesh(new RingGeometry(1.4, 1.75, 24), new MeshBasicMaterial({ color: 0xff3b2f, side: DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    g.add(torso, head, ring);
    g.position.set(x, y, z);
    g.rotation.y = Math.random() * 6.28;
    this.s.scene.add(g);
    return g;
  }

  _hostTask(rec, i) {
    const list = this.assigned.get(rec.slot);
    const t = list?.[i];
    if (!t || t.done || this.ph !== 'play') return;
    const p = rec.slot === 0 ? this.s.ctrl.pos : rec.last;
    if (!p || Math.hypot(p.x - t.x, p.z - t.z) > 4) return;
    t.done = true;
    this._count();
    this.all(this._stateMsg());
    this._gotState(this._stateMsg());
    this._check();
  }

  _hostMeet(rec, body) {
    if (this.ph !== 'play' || this.dead.has(rec.slot)) return;
    if (body < 0) {
      if (this.calls.has(rec.slot)) return;
      const p = rec.slot === 0 ? this.s.ctrl.pos : rec.last;
      if (!p || Math.hypot(p.x - this.zone.x, p.z - this.zone.z) > 7) return;
      this.calls.add(rec.slot);
    } else if (!this.bodies.some((b) => b.slot === body)) return;
    this.ph = 'meet';
    this.left = MEET_TIME;
    this.votes.clear();
    const m = { t: 'mmeet', by: rec.slot, body, left: MEET_TIME };
    this.all(m);
    this._meet(m);
  }

  _hostVote(rec, v) {
    if (this.ph !== 'meet' || this.dead.has(rec.slot) || this.votes.has(rec.slot)) return;
    if (v !== -1 && (!this.net.players[v] || this.dead.has(v))) return;
    this.votes.set(rec.slot, v);
    const m = { t: 'mvoted', who: [...this.votes.keys()] };
    this.all(m);
    this._voted(m);
    const alive = this.players().filter((p) => !this.dead.has(p.slot));
    if (alive.every((p) => this.votes.has(p.slot))) this.left = Math.min(this.left, 3);
  }

  _tally() {
    const count = new Map();
    for (const v of this.votes.values()) count.set(v, (count.get(v) || 0) + 1);
    let best = -1, bn = 0, tie = false;
    for (const [v, n] of count) {
      if (n > bn) { best = v; bn = n; tie = false; } else if (n === bn) tie = true;
    }
    const out = tie || best < 0 ? -1 : best;
    const m = { t: 'meject', v: out, sab: out >= 0 && this.sabs.has(out) ? 1 : 0, left: [...this.sabs].filter((q) => !this.dead.has(q) && q !== out).length };
    this.ph = 'play';
    this.t0 = performance.now() - 5000; // a short pause before anyone can be taken down again
    for (const q of this.sabs) this.lastKill.set(q, Math.max(this.lastKill.get(q) || 0, performance.now() - (KILL_CD - 12) * 1000));
    this.all(m);
    this._ejected(m);
    this._check();
  }

  _check() {
    if (this.net.phase !== 'game' || this.ph === 'meet' || !this.assigned.size) return;
    this._count();
    const l = this.players();
    const heroes = l.filter((p) => !this.sabs.has(p.slot) && !this.dead.has(p.slot)).length;
    const sabs = l.filter((p) => this.sabs.has(p.slot) && !this.dead.has(p.slot)).length;
    const rows = () => this.net.list().map((p) => ({ slot: p.slot, role: this.sabs.has(p.slot) ? 'Saboteur' : 'Hero', note: this.dead.has(p.slot) ? (this._out?.has(p.slot) ? 'voted out' : 'taken down') : 'standing' }));
    const heroSlots = () => this.net.list().filter((p) => !this.sabs.has(p.slot)).map((p) => p.slot);
    if (!sabs) this.end('HEROES WIN!', 'The saboteur was found out', '#5cdc4a', heroSlots(), rows());
    else if (this.done >= this.total) this.end('HEROES WIN!', 'Every task got done', '#5cdc4a', heroSlots(), rows());
    else if (sabs >= heroes) this.end('SABOTEUR WINS!', sabs > 1 ? 'The saboteurs took over' : 'Not enough heroes left standing', '#ff3b2f', [...this.sabs], rows());
  }

  // ---------------------------------------------------------------- client side (also runs on the host)
  _gotState(m) {
    this.ph = m.ph;
    this.left = m.left;
    this.done = m.done;
    this.total = m.total;
    for (const v of m.dead || []) this.dead.add(v);
  }

  _meet(m) {
    this.ph = 'meet';
    this.left = m.left;
    this.myVote = null;
    this.voted = new Set();
    for (const b of this.bodies) b.mesh.removeFromParent();
    this.bodies.length = 0;
    const by = this.net.players[m.by]?.name || 'Someone';
    const why = m.body >= 0 ? `${esc(by)} found ${esc(this.net.players[m.body]?.name || 'someone')} knocked down!` : `${esc(by)} called the council!`;
    sfx('alert');
    if (this.s && !this.iDead) {
      const sp = this.spawnPoint({}, this.mySlot, 7);
      this.s.ctrl.teleport(sp.x, sp.y, sp.z, sp.heading);
      this.s.cam.snapBehind(this.s.ctrl.pos, sp.heading, this.s.hero.eyeHeight);
      this._seat = sp;
    }
    this._voteUi(why);
    this._refreshHittable();
  }

  _voteUi(why) {
    this.vote?.remove();
    const alive = this.net.list().filter((p) => !this.dead.has(p.slot));
    const el = html(`
      <div class="pm-vote panel">
        <div class="pv-title">COUNCIL</div>
        <div class="pv-why">${why}</div>
        <div class="pv-help">${this.iDead ? 'Ghosts can\u2019t vote. Watch and wait.' : 'Talk it over in chat (\ud83d\udcac), then vote. Who\u2019s the saboteur?'}</div>
        <div class="pv-list">${alive.map((p) => `<button class="pv-p" data-v="${p.slot}" style="--hc:${(HEROES[p.hero] || HEROES.glizzy).color}"><b>${esc(p.name)}</b><span>${esc((HEROES[p.hero] || HEROES.glizzy).name)}</span><i class="pv-ok">\u2714</i></button>`).join('')}<button class="pv-p pv-skip" data-v="-1"><b>Skip vote</b><span>not sure</span></button></div>
        <div class="pv-time"></div>
      </div>`);
    this.el.appendChild(el);
    this.vote = el;
    for (const b of el.querySelectorAll('.pv-p')) {
      onPress(b, () => {
        if (this.iDead || this.myVote !== null) return;
        this.myVote = +b.dataset.v;
        b.classList.add('mine');
        el.classList.add('done');
        this.send({ t: 'mvote', v: this.myVote });
      });
    }
  }

  _voted(m) {
    this.voted = new Set(m.who);
    if (!this.vote) return;
    for (const b of this.vote.querySelectorAll('.pv-p')) b.classList.toggle('has', this.voted.has(+b.dataset.v));
  }

  _ejected(m) {
    this.ph = 'play';
    this.vote?.remove();
    this.vote = null;
    this._seat = null;
    if (m.v < 0) {
      this.s?.hud?.showAlert('NOBODY WAS VOTED OUT', m.left ? 'The saboteur is still out there\u2026' : '', 'alert');
    } else {
      (this._out || (this._out = new Set())).add(m.v);
      this.dead.add(m.v);
      const n = this.net.players[m.v]?.name || 'Someone';
      this.s?.hud?.showAlert(`${n.toUpperCase()} WAS VOTED OUT`, m.sab ? `${n} WAS the saboteur!${m.left ? ` ${m.left} left\u2026` : ''}` : `${n} was not the saboteur.`, m.sab ? 'win' : 'fail');
      if (m.v === this.mySlot) this.s?.hud?.say('Voted out! You can still finish tasks as a ghost.', 2500);
    }
    this._refreshHittable();
  }

  step(dt) {
    const s = this.s;
    if (!s) return;
    s.hero.noHurt = true;
    if (this.cd > 0) this.cd -= dt;
    if (this.isHost && this.net.phase === 'game') {
      if (this.ph === 'meet') {
        this.left -= dt;
        if (this.left <= 0) this._tally();
      }
      this._tick -= dt;
      if (this._tick <= 0) {
        this._tick = 1;
        this.all(this._stateMsg());
        this._check();
      }
    } else if (this.ph === 'meet') this.left = Math.max(0, this.left - dt);
    // in a meeting the living sit at the table
    if (this.ph === 'meet' && this._seat && !this.iDead) {
      const c = s.ctrl, sp = this._seat;
      if (Math.hypot(c.pos.x - sp.x, c.pos.z - sp.z) > 0.6 || c.pos.y > sp.y + 2) c.teleport(sp.x, sp.y, sp.z, c.heading);
    }
    this.bounds();
    if ((this._bT -= dt) > 0) return; // the banner: a few times a second is plenty
    this._bT = 0.2;
    if (this.vote) this.vote.querySelector('.pv-time').textContent = `Voting ends in ${Math.ceil(this.left)}`;
    // banner
    const left = this.tasks.filter((t) => !t.done).length;
    const pct = Math.round((this.done / this.total) * 100);
    let me;
    if (this.iDead) me = '<b class="pm-grey">GHOST</b>';
    else if (this.iSab) me = `<b class="pm-red">SABOTEUR</b> \u00b7 takedown ${this.cd > 0 ? `in ${Math.ceil(this.cd)} s` : '<b class="pm-red">READY</b>'}`;
    else me = '<b class="pm-green">HERO</b>';
    this.setBanner(`<b class="pm-mode">SABOTEUR</b> Tasks <span class="pm-bar"><i style="width:${pct}%"></i></span> ${pct}% \u00b7 ${me}${left ? ` \u00b7 ${left} task${left > 1 ? 's' : ''} left${this.iSab ? ' (pretend!)' : ''}` : ''}`);
  }

  /** The ACTION button: task, REPORT, CALL COUNCIL. */
  ctx(down) {
    const s = this.s;
    if (!s || this.ph !== 'play' || down) { this.holdT = 0; return this.ph === 'meet'; }
    const p = s.ctrl.pos;
    let label = '', act = null, t = null, b = null;
    // a task right here
    for (const q of this.tasks) if (!q.done && Math.hypot(q.x - p.x, q.z - p.z) < 2.6 && Math.abs(q.y - p.y) < 2.5) { t = q; break; }
    if (t) { label = 'DO TASK'; act = 'task'; }
    // a body nearby (the living only)
    if (!this.iDead) for (const q of this.bodies) if (Math.hypot(q.x - p.x, q.z - p.z) < 4) { b = q; break; }
    if (b) { label = 'REPORT'; act = 'report'; }
    if (!act && !this.iDead && !this.called && Math.hypot(p.x - this.zone.x, p.z - this.zone.z) < 5) { label = 'CALL COUNCIL'; act = 'call'; }
    if (!act) { this.holdT = 0; return false; }
    if (act === 'task') {
      consume('context');
      if (input.btn.context.held) {
        this.holdT += 1 / 60;
        if (this.holdT >= TASK_HOLD) {
          this.holdT = 0;
          t.done = true;
          t.mesh?.removeFromParent();
          t.mesh = null;
          this.send({ t: 'mtask', i: t.i });
          sfx('pickup');
          s.hud?.say(`${t.name}: done!`, 1400);
        }
      } else this.holdT = 0;
      const pc = Math.round((this.holdT / TASK_HOLD) * 100);
      s._setCtx(pc > 0 ? `${t.name.toUpperCase()} ${pc}%` : 'DO TASK');
      return true;
    }
    if (consume('context')) {
      if (act === 'report') this.send({ t: 'mmeetreq', body: b.slot });
      else { this.called = true; this.send({ t: 'mmeetreq', body: -1 }); }
    }
    s._setCtx(label);
    return true;
  }

  visibility() {
    const meDead = this.iDead;
    for (const p of this.net.list()) {
      const rp = p.rp;
      if (!rp) continue;
      // ghosts are invisible to the living; tags never point through walls (no edge arrows)
      rp.hidden = this.dead.has(p.slot) && !meDead;
      rp.noArrow = true;
      rp.tagColor = this.iSab && this.sabs.has(p.slot) ? '#ff3b2f' : null;
    }
  }

  mapDots(list) {
    // no minimap dots for other players: you have to look; your tasks are shown instead
    list.length = 0;
    for (const t of this.tasks) if (!t.done) list.push({ x: t.x, z: t.z, color: '#ffd23f' });
    return list;
  }

  msg(rec, m, self = false) {
    switch (m.t) {
      // ---- the host hears
      case 'mhello':
        if (!this.isHost) break;
        if (this.assigned.size) this._sendRole(rec.slot);
        else this._pendingHello.push(rec.slot);
        break;
      case 'mtask':
        if (this.isHost) this._hostTask(rec, m.i | 0);
        break;
      case 'mmeetreq':
        if (this.isHost) this._hostMeet(rec, m.body | 0);
        break;
      case 'mvote':
        if (this.isHost) this._hostVote(rec, m.v | 0);
        break;
      // ---- everyone hears (the host already applied its own)
      case 'mrole':
        if (!this.isHost || self) this._gotRole(m);
        break;
      case 'mst':
        if (!this.isHost) this._gotState(m);
        break;
      case 'mcd':
        this.cd = m.s;
        break;
      case 'mdead':
        if (!this.isHost) this._died(m);
        break;
      case 'mmeet':
        if (!this.isHost) this._meet(m);
        break;
      case 'mvoted':
        if (!this.isHost) this._voted(m);
        break;
      case 'meject':
        if (!this.isHost) this._ejected(m);
        break;
    }
  }
}
