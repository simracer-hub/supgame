// City activities: twenty short challenges with bronze, silver and gold medals, each
// with a glowing pad to start from (and an icon on the city map).
//   RACE     through rings along the streets        SKY      rings in the air (flyers)
//   ROOFTOP  from roof to roof                      ERRAND   deliveries and rescues
//   SMASH    pop every balloon                      SURVIVE  waves of enemies
// Medal times come from the length of the course and how fast the hero is, so every
// hero has a fair chance at gold. Medals and best results are kept with your progress.
import { InstancedMesh, Mesh, TorusGeometry, OctahedronGeometry, SphereGeometry, MeshBasicMaterial, Object3D, Color, Vector3 } from 'three';
import { Target } from '../combat/target.js';
import { glow, toon } from '../renderer/materials.js';
import { PLACES, SEA_EDGE, SEA_LEVEL, CITY_HALF } from '../world/map.js';
import { sfx } from '../audio/audio.js';
import { toast } from '../ui/dom.js';
import { progress } from './progress.js';
import { feats, track } from './feats.js';

const _o = new Object3D();
const _c = new Color();
const _v = new Vector3();
const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };

export const MEDALS = ['', '\ud83e\udd49', '\ud83e\udd48', '\ud83e\udd47'];
export const TYPE_INFO = {
  race: { label: 'RACE', icon: '\ud83c\udfc1', color: 0xffd23f, tip: 'Run through every ring.' },
  sky: { label: 'SKY RACE', icon: '\ud83e\udd85', color: 0x63e6ff, tip: 'Fly through every ring.' },
  roof: { label: 'ROOFTOPS', icon: '\ud83c\udfd9\ufe0f', color: 0xff7ac8, tip: 'Reach every rooftop.' },
  errand: { label: 'START', icon: '\ud83d\udce6', color: 0x7cff6a, tip: '' },
  smash: { label: 'START', icon: '\ud83c\udf88', color: 0xff8a3a, tip: 'Pop every balloon.' },
  survive: { label: 'START', icon: '\ud83d\udee1\ufe0f', color: 0xff4a5c, tip: 'How many waves can you beat?' },
};
const SURVIVE_MEDALS = [3, 6, 10]; // waves for bronze, silver, gold

// Courses. Street nodes are in road-grid units (64 m); others are metres.
const g = (...p) => p.map(([x, z]) => [x * 64, z * 64]);
export const ACTIVITIES = [
  { id: 'r_down', type: 'race', name: 'Downtown Dash', pts: g([1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [-1, 2], [0, 2], [1, 2], [1, 1]) },
  { id: 'r_old', type: 'race', name: 'Old Town Scramble', pts: g([-4, 0], [-4, 1], [-4, 2], [-5, 2], [-6, 2], [-6, 1], [-6, 0], [-6, -1], [-5, -1], [-5, -2], [-4, -2], [-4, -1], [-4, 0]) },
  { id: 'r_dock', type: 'race', name: 'Dockside Sprint', pts: g([-8, -4], [-8, -3], [-8, -2], [-8, -1], [-8, 0], [-7, 0], [-7, 1], [-7, 2], [-7, 3], [-8, 3], [-8, 4], [-8, 5]) },
  { id: 'r_ind', type: 'race', name: 'Factory Circuit', pts: g([4, 1], [4, 0], [5, 0], [5, -1], [6, -1], [6, 0], [6, 1], [6, 2], [5, 2], [5, 3], [4, 3], [4, 2], [4, 1]) },
  { id: 'r_park', type: 'race', name: 'Park Run', pts: [[0, 330], [60, 360], [110, 410], [60, 460], [0, 440], [-60, 410], [-120, 440], [-150, 500], [-90, 540], [-20, 520], [0, 450], [0, 380], [0, 330]] },
  { id: 's_tower', type: 'sky', name: 'Skyline Slalom', at: [130, -300], air: spiral(0, -480, 130, 40, 210, 14, 1.6) },
  { id: 's_bay', type: 'sky', name: 'Bay Flyover', at: [-590, 240], air: [...Array(12)].map((_, i) => [-655 - Math.sin(i * 1.1) * 45, 10 + (i % 3) * 14, 190 - i * 55]) },
  { id: 's_cloud', type: 'sky', name: 'Cloud Chaser', at: [420, 200], air: spiral(150, 100, 270, 90, 260, 14, 1.15) },
  { id: 'f_down', type: 'roof', name: 'Downtown Rooftops', at: [-64, 64], seed: 11, dir: [1, -0.5], maxH: 75, n: 8 },
  { id: 'f_old', type: 'roof', name: 'Chimney Hop', at: [-320, -64], seed: 5, dir: [0.2, 1], maxH: 40, n: 9 },
  { id: 'f_high', type: 'roof', name: 'Heights Climb', at: [-128, -256], seed: 23, dir: [0.8, -0.8], maxH: 170, n: 7 },
  { id: 'e_dog', type: 'errand', name: 'Hot Dog Delivery', at: [-548, 170], stops: g([-8, 2], [-7, 1], [-6, 2], [-5, 1], [-5, 3], [-7, 3]), order: true, thing: 'Hot dog', words: ['YUM!', 'STILL HOT!', 'MY LUNCH!', 'EXTRA MUSTARD!'], tip: 'Deliver every hot dog before it gets cold.' },
  { id: 'e_curry', type: 'errand', name: 'Code 67 Takeaway', at: [120, 60], stops: g([1, -1], [-1, 0], [0, 2], [2, 2], [2, -2], [0, -2], [-1, -3]), order: true, thing: 'Order', words: ['SPICY!', 'FIVE STARS!', 'SIX SEVEN!', 'DELICIOUS!'], tip: 'Deliver every order while it is hot.' },
  { id: 'e_lost', type: 'errand', name: 'Lost Tourists', at: [30, 300], stops: [[-120, 400], [90, 470], [170, 330], [-190, 520], [60, 610], [-30, 520], [200, 560], [-240, 390]], order: false, thing: 'Tourist', words: ['FOUND ME!', 'THANK YOU!', 'SELFIE?', 'PHEW!'], tip: 'Find all the lost tourists in the park.' },
  { id: 'b_dock', type: 'smash', name: 'Balloon Bash: Docks', at: [-512, -20], n: 14, r: 44 },
  { id: 'b_down', type: 'smash', name: 'Balloon Bash: Downtown', at: [0, 70], n: 16, r: 48 },
  { id: 'b_out', type: 'smash', name: 'Balloon Bash: Outskirts', at: [576, 60], n: 18, r: 58 },
  { id: 'w_old', type: 'survive', name: 'Hold Market Square', at: [-256, 70], kinds: ['mugger', 'grunt', 'gunner', 'brute'] },
  { id: 'w_ind', type: 'survive', name: 'Factory Night Shift', at: [320, 60], kinds: ['robot', 'grunt', 'gunner', 'brute'] },
  { id: 'w_out', type: 'survive', name: 'Scrapyard Showdown', at: [448, 330], kinds: ['biker', 'grunt', 'gunner', 'brute'] },
];

function spiral(x, z, r, y0, y1, n, turns) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), a = u * Math.PI * 2 * turns + 0.8;
    out.push([x + Math.cos(a) * r, y0 + (y1 - y0) * (0.5 - 0.5 * Math.cos(u * Math.PI)), z + Math.sin(a) * r]);
  }
  return out;
}
function rng(s) {
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Something to pop. Floats on the spot; drawn by Activities (one instanced mesh). */
class Balloon extends Target {
  constructor() {
    super();
    this.prop = true;
    this.crowdDrawn = true;
    this.maxHp = this.hp = 1;
    this.radius = 1.1;
    this.height = 2;
    this.lockHeight = 1.1;
    this.weight = 50;
    this.koDur = 1e9;
    this.hue = 0;
  }

  update(dt) {
    if (this.flashT > 0) this.flashT -= dt;
    this.vel.set(0, 0, 0);
  }

  pose() {}
}
const BALLOON_COLORS = [0xff3b5c, 0x3a9bff, 0xffd23f, 0x4adf5a, 0xff7ac0, 0xa65aff];
const MAX_BALLOONS = 20;

export class Activities {
  constructor(s) {
    this.s = s;
    this.run = null; // the activity being played
    this.near = null;
    this.retryT = 0;
    this.last = null;
    this.t = 0;
    const w = s.arena.world;
    for (const a of ACTIVITIES) this._place(a, w);
    // start pads: a flat glowing ring and a spinning diamond (2 draw calls for all of them)
    const n = ACTIVITIES.length;
    this.pads = new InstancedMesh(new TorusGeometry(2.4, 0.16, 5, 28).rotateX(Math.PI / 2), new MeshBasicMaterial({ toneMapped: false }), n);
    this.gems = new InstancedMesh(new OctahedronGeometry(0.75, 0), new MeshBasicMaterial({ toneMapped: false }), n);
    for (let i = 0; i < n; i++) {
      const a = ACTIVITIES[i];
      _c.setHex(TYPE_INFO[a.type].color).multiplyScalar(1.7);
      this.pads.setColorAt(i, _c);
      this.gems.setColorAt(i, _c);
      _o.position.set(a.x, a.y + 0.2, a.z);
      _o.rotation.set(0, 0, 0);
      _o.scale.setScalar(1);
      _o.updateMatrix();
      this.pads.setMatrixAt(i, _o.matrix);
    }
    // course rings: the next one bright and big, then two smaller ones to show the way
    this.rings = new InstancedMesh(new TorusGeometry(4, 0.35, 6, 24), glow(0xffd23f, 2.2, { instanced: true }), 3);
    this.balloons = new InstancedMesh(new SphereGeometry(1, 12, 9), toon(0xffffff), MAX_BALLOONS);
    this.balloons.setColorAt(0, _c.setHex(0xffffff));
    this.pops = [];
    for (let i = 0; i < MAX_BALLOONS; i++) this.pops.push(new Balloon());
    for (const m of [this.pads, this.gems, this.rings, this.balloons]) {
      m.frustumCulled = false;
      s.scene.add(m);
    }
    this.rings.visible = false;
    this.balloons.visible = false;
  }

  // ------------------------------------------------------------------ laying out the courses
  _free(w, x, y, z, r = 0.9) {
    _v.set(x, y, z);
    return !w.pushOut(_v, r, 1.8, 0.4, _push);
  }

  /** Nearest clear bit of ground to (x, z). */
  _ground(w, x, z, maxY = 4) {
    for (let i = 0; i < 60; i++) {
      const a = i * 2.4, r = i === 0 ? 0 : 1 + i * 0.5;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const y = w.groundHeight(px, pz, 0.5, maxY);
      if (y > -0.5 && this._free(w, px, y + 0.1, pz)) return [px, y, pz];
    }
    return [x, 0, z];
  }

  _place(a, w) {
    if (a.placed) return;
    a.placed = true;
    const P = (a.course = []);
    let start = a.at;
    if (a.type === 'race') {
      start = a.pts[0];
      for (let i = 1; i < a.pts.length; i++) {
        const [x, y, z] = this._ground(w, a.pts[i][0], a.pts[i][1]);
        P.push(x, y + 3.2, z);
      }
    } else if (a.type === 'sky') {
      for (const [x, y, z] of a.air) {
        // lift a ring that would sit in a building
        let yy = y;
        while (yy < 420 && !this._free(w, x, yy - 3, z, 5)) yy += 8;
        P.push(x, yy, z);
      }
    } else if (a.type === 'roof') this._roofs(a, w, P);
    else if (a.type === 'errand') {
      for (const [x, z] of a.stops) {
        const p = this._ground(w, x + 8, z + 8);
        P.push(p[0], p[1], p[2]);
      }
    } else if (a.type === 'smash') {
      const R = rng(a.n * 7919 + 3);
      for (let i = 0, tries = 0; i < a.n && tries < 400; tries++) {
        const an = R() * 6.283, r = 8 + R() * (a.r - 8);
        const x = a.at[0] + Math.cos(an) * r, z = a.at[1] + Math.sin(an) * r;
        if (x < SEA_EDGE + 4) continue;
        const gy = w.groundHeight(x, z, 0.4, 16);
        const y = gy + (i % 3 === 2 ? 4.5 + R() * 2.5 : 0.8);
        if (!this._free(w, x, y, z, 1.4)) continue;
        P.push(x, y, z);
        i++;
      }
    }
    const [sx, sy, sz] = this._ground(w, start[0], start[1]);
    a.x = sx; a.y = sy; a.z = sz;
    let L = 0, climb = 0, px = sx, py = sy, pz = sz;
    for (let i = 0; i < P.length; i += 3) {
      L += Math.hypot(P[i] - px, P[i + 2] - pz);
      climb += Math.max(0, P[i + 1] - py);
      px = P[i]; py = P[i + 1]; pz = P[i + 2];
    }
    a.len = L;
    a.climb = climb;
  }

  /** A trail of flat roofs leading away from the start, the same every time. */
  _roofs(a, w, P) {
    const R = rng(a.seed * 101 + 7);
    const dl = Math.hypot(a.dir[0], a.dir[1]);
    let dx = a.dir[0] / dl, dz = a.dir[1] / dl;
    let x = a.at[0], z = a.at[1], y = 0;
    for (let i = 0; i < a.n; i++) {
      let best = null, bs = 1e9;
      for (let k = 0; k < 160; k++) {
        const an = R() * 6.283, d = 26 + R() * 38;
        const nx = x + Math.cos(an) * d, nz = z + Math.sin(an) * d;
        if (Math.abs(nx) > CITY_HALF - 20 || Math.abs(nz) > CITY_HALF - 20 || nx < SEA_EDGE + 10) continue;
        const h = w.groundHeight(nx, nz, 0.4, 400);
        if (h < 9 || h > a.maxH) continue;
        if (Math.abs(w.groundHeight(nx + 2, nz, 0.2, 400) - h) > 0.4 || Math.abs(w.groundHeight(nx, nz + 2, 0.2, 400) - h) > 0.4) continue;
        let clash = false;
        for (let q = 0; q < P.length; q += 3) if (Math.hypot(P[q] - nx, P[q + 2] - nz) < 24) clash = true;
        if (clash) continue;
        const along = (Math.cos(an) * dx + Math.sin(an) * dz);
        const score = Math.abs(h - y) * (i ? 1 : 0.2) - along * 24;
        if (score < bs) { bs = score; best = [nx, h, nz]; }
      }
      if (!best) break;
      [x, y, z] = best;
      P.push(x, y + 0.1, z);
      if (i % 3 === 2) { const t = dx; dx = -dz; dz = t; } // bend round now and then
    }
  }

  // ------------------------------------------------------------------ medals
  medal(a) { return progress.extra.med?.[a.id] || 0; }
  best(a) { return progress.extra.best?.[a.id] || 0; }
  total() { return ACTIVITIES.reduce((n, a) => n + (this.medal(a) ? 1 : 0), 0); }

  /** Gold time for this hero on this course (s). */
  gold(a) {
    const s = this.s, p = s.ctrl.p, n = a.course.length / 3;
    const fly = s.ctrl.canFly;
    let v = fly ? p.flySpeed * 1.05 : p.runSpeed * (s.hero.def.trav === 'sprinter' ? 1.15 : 0.85);
    v *= 1.25; // you're expected to SPRINT
    if (a.type === 'smash') return 6 + n * (fly ? 1.9 : 2.5);
    let t = a.len / v + (fly ? n * 0.45 : 1.5);
    if (!fly) t += (a.climb / Math.max(8, p.wallRunSpeed || 8)) * 1.2 + (a.type === 'roof' ? n * 1 : 0);
    if (a.type === 'errand') t = t * 1.15 + n * 0.8 + (a.order ? 0 : 6);
    return Math.round(t * 2) / 2;
  }

  /** One line about an activity: best result and what gold needs. */
  line(a) {
    const b = this.best(a), m = MEDALS[this.medal(a)];
    if (a.type === 'survive') return `${m ? m + ' ' : ''}${b ? `Best: wave ${b}` : 'Not tried yet'} \u00b7 gold: wave ${SURVIVE_MEDALS[2]}`;
    return `${m ? m + ' ' : ''}${b ? `Best: ${b.toFixed(1)} s` : 'Not tried yet'} \u00b7 gold: ${this.gold(a).toFixed(1)} s`;
  }

  _allowed(a) {
    const net = this.s.net;
    if (net && (!net.coop || a.type === 'survive' || a.type === 'smash')) return false; // shared enemies and targets: single player
    return true;
  }

  // ------------------------------------------------------------------ context button
  /** Label for the context button (null = nothing here). */
  ctx(down, consume) {
    const s = this.s;
    if (down || s.missions.active || s.rides?.race || s.rides?.seated) return null;
    if (this.run) return null;
    const p = s.ctrl.pos;
    if (this.retryT > 0 && this.last) {
      if (consume('context')) this.start(this.last, true);
      return 'TRY AGAIN';
    }
    let near = null;
    for (let i = 0; i < ACTIVITIES.length; i++) {
      const a = ACTIVITIES[i];
      const dx = p.x - a.x, dz = p.z - a.z;
      if (dx * dx + dz * dz < 3.6 * 3.6 && Math.abs(p.y - a.y) < 5) near = a;
    }
    if (near !== this.near) {
      this.near = near;
      if (near && this._allowed(near)) toast(`${TYPE_INFO[near.type].icon} ${near.name} \u00b7 ${this.line(near)}`, 3800);
    }
    if (!near || !this._allowed(near)) return null;
    if (near.type === 'sky' && !s.ctrl.canFly) {
      if (consume('context')) toast('You need a hero who can fly for this one!');
      return 'FLYERS ONLY';
    }
    if (consume('context')) this.start(near);
    return TYPE_INFO[near.type].label;
  }

  // ------------------------------------------------------------------ start / finish
  start(a, again = false) {
    const s = this.s, c = s.ctrl;
    if (s.events.ev) s.events._end(0, true);
    this.retryT = 0;
    this.last = a;
    const P = a.course;
    const gold = a.type === 'survive' ? 0 : this.gold(a);
    this.run = { a, i: 0, t: -3, count: 4, gold, key: '', wave: 0, waitT: 0, foes: [], civs: [], got: 0, n: P.length / 3 };
    const tx = P.length ? P[0] : a.x, tz = P.length ? P[2] : a.z + 10;
    const h = Math.atan2(tx - a.x, -(tz - a.z));
    if (again) s.hero.channelEnd();
    c.teleport(a.x, a.y + 0.1, a.z, h);
    s.cam.snapBehind(c.pos, h, s.hero.eyeHeight);
    s.hud?.setEvent(a.name);
    s.hud?.setEventState(a.tip || TYPE_INFO[a.type].tip, -1);
    if (a.type === 'smash') this._hangBalloons(a);
    if (a.type === 'errand') {
      const w = s.arena.world;
      for (let i = 0; i < P.length; i += 3) this.run.civs.push(s.civilians.trap(P[i], w.groundHeight(P[i], P[i + 2], 0.3, P[i + 1] + 1), P[i + 2], i));
    }
  }

  _hangBalloons(a) {
    const P = a.course;
    for (let i = 0; i < P.length / 3; i++) {
      const b = this.pops[i];
      b.reset();
      b.position.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      b.seen = true;
      this.s.combat.add(b);
      this.balloons.setColorAt(i, _c.setHex(BALLOON_COLORS[i % BALLOON_COLORS.length]));
    }
    this.balloons.instanceColor.needsUpdate = true;
  }

  /** Put everything away. */
  _tidy() {
    const r = this.run, s = this.s;
    this.run = null;
    this.rings.visible = this.balloons.visible = false;
    if (!r) return;
    for (const b of this.pops) {
      if (!b.seen) continue;
      b.seen = false;
      s.combat.remove(b);
      if (s.cam.lockTarget === b) s.cam.setLockTarget(null);
    }
    for (const c of r.civs) if (c) s.civilians.release(c, false);
    for (const e of r.foes) e.event = false;
    s.events.marker.visible = false;
    s.hud?.setEvent(null);
    s.hud?.setMarker(false);
  }

  clear() {
    this._tidy();
    this.retryT = 0;
  }

  _finish(result) {
    const r = this.run, a = r.a, s = this.s;
    this._tidy();
    this.retryT = 9;
    const x = progress.extra;
    const survive = a.type === 'survive';
    const old = this.medal(a), was = this.best(a);
    let medal = 0;
    if (survive) for (const w of SURVIVE_MEDALS) { if (result >= w) medal++; }
    else if (result > 0) medal = result <= r.gold ? 3 : result <= r.gold * 1.3 ? 2 : result <= r.gold * 1.75 ? 1 : 0;
    const record = result > 0 && (!was || (survive ? result > was : result < was));
    if (record) (x.best ||= {})[a.id] = survive ? result : Math.round(result * 100) / 100;
    if (result > 0) {
      track('activities');
      if (a.type === 'race' || a.type === 'sky' || a.type === 'roof') track('races');
      if (survive) track('bestWave', result);
    }
    let coins = result > 0 ? 15 : 0;
    if (medal > old) {
      const PAY = [0, 40, 80, 150];
      coins += PAY[medal] - PAY[old];
      (x.med ||= {})[a.id] = medal;
      if (!old) track('medals');
      if (medal === 3) track('golds');
    }
    if (coins) feats.addCoins(coins);
    const xp = result > 0 ? 40 + medal * 40 : 0;
    if (xp) s.gainXp(xp, true);
    feats.flush(true);
    const score = survive ? `Wave ${result}` : result > 0 ? `${result.toFixed(1)} s` : '';
    if (!result) s.hud?.showAlert(a.name, 'So close! Try again?', 'fail', 'OUT OF TIME');
    else {
      s.hud?.showAlert(`${MEDALS[medal]} ${score}`, `${record && was ? 'NEW BEST! \u00b7 ' : ''}+${xp} XP \u00b7 +${coins} coins`, medal ? 'win' : 'fail', medal ? ['', 'BRONZE MEDAL!', 'SILVER MEDAL!', 'GOLD MEDAL!'][medal] : 'FINISHED!');
      if (medal && s.hero.ko <= 0) s.victory?.();
    }
  }

  // ------------------------------------------------------------------ playing
  update(dt) {
    const s = this.s;
    this.t += dt;
    if (this.retryT > 0) this.retryT -= dt;
    const r = this.run;
    if (!r) return;
    const a = r.a, c = s.ctrl, p = c.pos;
    if (s.missions.active) return this.clear();
    r.t += dt;
    if (r.t < 0) {
      // 3, 2, 1: held on the start line
      const n = Math.ceil(-r.t);
      if (n !== r.count) {
        r.count = n;
        s.hud?.say(n + '...', 900);
        sfx('alert');
      }
      if ((p.x - a.x) ** 2 + (p.z - a.z) ** 2 > 9) c.teleport(a.x, a.y + 0.1, a.z);
      return;
    }
    if (r.count) {
      r.count = 0;
      s.hud?.say('GO!', 900);
      sfx('win');
    }
    if (a.type === 'survive') return this._survive(r, dt);
    if (s.hero.ko > 0) return this._finish(0);
    const P = a.course;
    let done = false;
    if (a.type === 'smash') {
      let left = 0, bd = 1e12;
      for (let i = 0; i < r.n; i++) {
        const b = this.pops[i];
        if (!b.seen) continue;
        if (!b.alive) {
          b.seen = false;
          s.combat.remove(b);
          s.fx.burst(b.position.x, b.position.y + 1, b.position.z, 14, 8, 0.5, 0.18, BALLOON_COLORS[i % BALLOON_COLORS.length], true, 10, 2);
          sfx('coin', b.position.x, b.position.y, b.position.z);
          continue;
        }
        left++;
        const d = b.position.distanceToSquared(p);
        if (d < bd) { bd = d; r.x = b.position.x; r.y = b.position.y; r.z = b.position.z; }
      }
      r.got = r.n - left;
      done = left === 0;
    } else if (a.type === 'errand' && !a.order) {
      let bd = 1e12;
      for (let i = 0; i < r.n; i++) {
        if (!r.civs[i]) continue;
        const d = (P[i * 3] - p.x) ** 2 + (P[i * 3 + 2] - p.z) ** 2;
        if (d < 9 && Math.abs(P[i * 3 + 1] - p.y) < 4) { this._deliver(r, i); continue; }
        if (d < bd) { bd = d; r.x = P[i * 3]; r.y = P[i * 3 + 1]; r.z = P[i * 3 + 2]; }
      }
      done = r.got >= r.n;
    } else {
      const o = r.i * 3;
      r.x = P[o]; r.y = P[o + 1]; r.z = P[o + 2];
      const dx = p.x - r.x, dy = p.y + 1 - r.y, dz = p.z - r.z;
      const ring = a.type === 'race' || a.type === 'sky';
      if (ring ? dx * dx + dy * dy * (a.type === 'race' ? 0.25 : 0.6) + dz * dz < 5.4 * 5.4 : dx * dx + dz * dz < 3.4 * 3.4 && Math.abs(p.y - r.y) < 3) {
        if (a.type === 'errand') this._deliver(r, r.i);
        else {
          r.got++;
          sfx('shard', p.x, p.y, p.z);
          s.fx.ring(r.x, r.y, r.z, 1, 6, 0.4, TYPE_INFO[a.type].color, 1.4, 3);
        }
        r.i++;
        done = r.i >= r.n;
      }
    }
    if (done) return this._finish(r.t);
    if (r.t > r.gold * 2.4 + 12) return this._finish(0);
    // text changes ten times a second at most
    const tq = Math.floor(r.t * 10);
    if (tq !== r.tq) {
      r.tq = tq;
      const m = r.t <= r.gold ? 3 : r.t <= r.gold * 1.3 ? 2 : r.t <= r.gold * 1.75 ? 1 : 0;
      const lim = m === 3 ? r.gold : m === 2 ? r.gold * 1.3 : r.gold * 1.75;
      s.hud?.setEventState(`${r.got}/${r.n} \u00b7 ${r.t.toFixed(1)} s${m ? ` \u00b7 ${MEDALS[m]} ${lim.toFixed(1)}` : ''}`, m ? Math.max(0, 1 - (r.t - (m === 3 ? 0 : m === 2 ? r.gold : r.gold * 1.3)) / (lim - (m === 3 ? 0 : m === 2 ? r.gold : r.gold * 1.3))) : 0);
    }
  }

  _deliver(r, i) {
    const s = this.s, c = r.civs[i], a = r.a;
    r.got++;
    r.civs[i] = null;
    const q = c.position;
    s.combat.popups.word(q.x, q.y + 2.5, q.z, a.words[(Math.random() * a.words.length) | 0], '#7cff6a', true);
    s.civilians.release(c, false);
    s.fx.burst(q.x, q.y + 1.2, q.z, 16, 5, 0.6, 0.2, 0xffd23f, true, 8, 4);
    sfx('coin', q.x, q.y, q.z);
  }

  _survive(r, dt) {
    const s = this.s, a = r.a, p = s.ctrl.pos;
    if (s.hero.ko > 0) return this._finish(Math.max(0, r.wave - 1));
    if (Math.hypot(p.x - a.x, p.z - a.z) > 95) {
      if (r.wave > 1) return this._finish(r.wave - 1);
      s.hud?.showAlert(a.name, 'You left the fight!', 'fail', 'OUT OF BOUNDS');
      return this._tidy();
    }
    let n = 0, bd = 1e12;
    for (let i = 0; i < r.foes.length; i++) {
      const e = r.foes[i];
      if (!e.alive || e.gone) continue;
      n++;
      const d = e.position.distanceToSquared(p);
      if (d < bd) { bd = d; r.x = e.position.x; r.y = e.position.y; r.z = e.position.z; }
    }
    if (n === 0) {
      r.x = a.x; r.y = a.y; r.z = a.z;
      if (r.waitT <= 0) {
        // wave cleared (or the first one): a breather, then the next
        r.waitT = r.wave ? 3.2 : 0.6;
        if (r.wave) {
          s.hud?.say(`WAVE ${r.wave} CLEAR!`, 1400);
          sfx('win');
          s.hero.hp = Math.min(s.hero.maxHp, s.hero.hp + s.hero.maxHp * 0.2);
          for (const e of r.foes) e.event = false;
          r.foes.length = 0;
          if (r.wave >= 25) return this._finish(r.wave);
        }
      }
      r.waitT -= dt;
      if (r.waitT <= 0) this._wave(r);
    }
    const key = r.wave * 100 + n;
    if (key !== r.key) {
      r.key = key;
      const m = SURVIVE_MEDALS.findIndex((w) => r.wave <= w);
      s.hud?.setEventState(n ? `Wave ${r.wave} \u00b7 ${n} left${m >= 0 ? ` \u00b7 ${MEDALS[m + 1]} wave ${SURVIVE_MEDALS[m]}` : ''}` : 'Get ready\u2026', -1);
    }
  }

  _wave(r) {
    const s = this.s, a = r.a;
    r.wave++;
    r.waitT = 0;
    const W = r.wave;
    const size = Math.min(9, 2 + Math.floor(W * 0.8));
    const list = [];
    for (let i = 0; i < size; i++) {
      const k = W >= 4 && i === size - 1 && W % 2 === 0 ? 3 : W >= 2 && i % 3 === 2 ? 2 : i % 2;
      list.push(a.kinds[k]);
    }
    const old = s.enemies.threat;
    s.enemies.threat = Math.min(12, W * 0.8); // tougher every wave
    // from two or three sides
    const parts = Math.min(3, 1 + Math.floor(size / 3));
    for (let k = 0; k < parts; k++) {
      const kinds = list.filter((_, i) => i % parts === k);
      for (let t = 0; t < 14; t++) {
        const an = Math.random() * 6.283, d = 16 + Math.random() * 14;
        const x = a.x + Math.cos(an) * d, z = a.z + Math.sin(an) * d;
        if (s.arena.world.groundHeight(x, z, 0.5, 4) > 2) continue;
        if (s.enemies.spawnGroup(kinds, x, z, Math.atan2(a.x - x, -(a.z - z)), r.foes, true) > 0) break;
      }
    }
    s.enemies.threat = old;
    for (const e of r.foes) e.aggro = true;
    s.hud?.say(`WAVE ${W}`, 1200);
    sfx('alert');
  }

  // ------------------------------------------------------------------ drawing
  render(dt, camera) {
    const s = this.s, r = this.run;
    const show = !r && !s.missions.active && (!s.net || s.net.coop);
    this.pads.visible = this.gems.visible = show;
    if (show) {
      for (let i = 0; i < ACTIVITIES.length; i++) {
        const a = ACTIVITIES[i];
        _o.position.set(a.x, a.y + 3.1 + Math.sin(this.t * 2 + i) * 0.2, a.z);
        _o.rotation.set(0, this.t * 1.6 + i, 0);
        const d = Math.hypot(camera.position.x - a.x, camera.position.z - a.z);
        _o.scale.setScalar(0.65 + Math.min(2.6, d / 80)); // findable from far away
        _o.updateMatrix();
        this.gems.setMatrixAt(i, _o.matrix);
      }
      this.gems.instanceMatrix.needsUpdate = true;
      return;
    }
    if (!r) return;
    const a = r.a, P = a.course;
    const lined = a.type !== 'smash' && a.type !== 'survive' && !(a.type === 'errand' && !a.order);
    this.rings.visible = lined;
    if (lined) {
      const flat = a.type === 'roof' || a.type === 'errand';
      for (let k = 0; k < 3; k++) {
        const i = r.i + k;
        if (i >= r.n || (a.type === 'errand' && k)) _o.scale.setScalar(0.0001);
        else {
          const o = i * 3;
          const px = i ? P[o - 3] : a.x, pz = i ? P[o - 1] : a.z;
          _o.position.set(P[o], P[o + 1] + (flat ? 0.4 : Math.sin(this.t * 3 + k) * 0.2), P[o + 2]);
          _o.rotation.set(flat ? Math.PI / 2 : 0, flat ? 0 : Math.atan2(P[o] - px, P[o + 2] - pz), 0);
          _o.scale.setScalar((k ? 0.55 : 1.1) * (flat ? 0.75 : 1));
        }
        _o.updateMatrix();
        this.rings.setMatrixAt(k, _o.matrix);
      }
      this.rings.instanceMatrix.needsUpdate = true;
    }
    if (a.type === 'smash') {
      this.balloons.visible = true;
      this.balloons.count = r.n;
      for (let i = 0; i < r.n; i++) {
        const b = this.pops[i];
        _o.position.set(b.position.x, b.position.y + 1.1 + Math.sin(this.t * 2.2 + i) * 0.12, b.position.z);
        _o.rotation.set(0, 0, 0);
        _o.scale.set(1, b.seen && b.alive ? 1.2 : 0.0001, 1);
        if (!b.seen || !b.alive) _o.scale.setScalar(0.0001);
        _o.updateMatrix();
        this.balloons.setMatrixAt(i, _o.matrix);
      }
      this.balloons.instanceMatrix.needsUpdate = true;
    }
    if (r.t > 0 && r.x !== undefined) {
      const E = s.events;
      E.mx = r.x; E.my = r.y - (lined && a.type !== 'errand' ? 1 : 0); E.mz = r.z;
      E.marker.visible = true;
      E.point(camera);
    }
  }
}
