// Most Wanted: eight named villains who turn up around Novaport (more often as the
// threat rises), each an oversized enemy with a crew, a health bar and their own
// telegraphed special attacks. Catch one and they go on the wall in your Journal.
import { PROJ_ORB, PROJ_ROCK, END_SPARKS, END_BOOM, END_PUFF } from '../fx/effects.js';
import { sfx } from '../audio/audio.js';
import { progress } from './progress.js';
import { feats, track } from './feats.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const NUKE = { x: 0, y: 0, z: 0, esplash: 3, edmg: 10 };

/** specials: which attacks they pick from. crew: who comes with them. */
export const WANTED = [
  { id: 'barb', name: 'Bulldozer Barb', kind: 'brute', hp: 620, size: 1.35, color: '#ffb020', crew: ['grunt', 'grunt'], specials: ['slam', 'rain'], districts: ['downtown', 'industrial'],
    crime: 'Parked a bulldozer in the bank. While it was open.', lines: ['COMING THROUGH!', 'BEEP BEEP!'] },
  { id: 'vera', name: 'Volt Vera', kind: 'gunner', hp: 480, size: 1.3, color: '#fff04a', crew: ['drone', 'drone'], specials: ['bolts', 'fan'], districts: ['heights', 'downtown'],
    crime: 'Stole the electricity. All of it.', lines: ['SHOCKING, ISN\u2019T IT?', 'FEEL THE BUZZ!'] },
  { id: 'sid', name: 'Shifty Sid', kind: 'ninja', hp: 430, size: 1.25, color: '#b58aff', crew: ['mugger', 'mugger'], specials: ['blink', 'fan'], districts: ['oldtown', 'docks'],
    crime: 'Nobody has ever seen him do it.', lines: ['BEHIND YOU!', 'TOO SLOW!'] },
  { id: 'clank', name: 'Captain Clank', kind: 'robot', hp: 640, size: 1.5, color: '#ff8a3a', crew: ['robot'], specials: ['rain', 'slam'], districts: ['industrial'],
    crime: 'Unionised the toasters, then ran off with the bread.', lines: ['TARGET ACQUIRED.', 'DOES NOT COMPUTE!'] },
  { id: 'howl', name: 'The Howler', kind: 'monster', hp: 600, size: 1.45, color: '#8cff3a', crew: ['monster'], specials: ['leap', 'call'], districts: ['park'],
    crime: 'Ate eleven picnics. And a bench.', lines: ['AWOOOOO!', 'SNACK TIME!'] },
  { id: 'dot', name: 'Diesel Dot', kind: 'biker', hp: 520, size: 1.35, color: '#ff5a3c', crew: ['biker', 'biker'], specials: ['dash', 'slam'], districts: ['outskirts', 'industrial'],
    crime: 'Three hundred speeding tickets, all on the same day.', lines: ['VROOM VROOM!', 'EAT MY DUST!'] },
  { id: 'kate', name: 'Crate Kate', kind: 'smuggler', hp: 500, size: 1.35, color: '#4db8ff', crew: ['smuggler', 'grunt'], specials: ['salvo', 'call'], districts: ['docks'],
    crime: 'Smuggled a whole lighthouse out of the docks.', lines: ['SPECIAL DELIVERY!', 'SIGN HERE!'] },
  { id: 'buzz', name: 'Queen Buzz', kind: 'drone', hp: 420, size: 2.1, color: '#ff7ac8', crew: ['drone', 'drone'], specials: ['bolts', 'call'], districts: ['heights', 'outskirts'],
    crime: 'Taught every drone in the city to be rude.', lines: ['SWARM!', 'BZZZ OFF!'] },
];

export const caught = (id) => progress.extra.wanted?.[id] || 0;

/** Pick a villain for this district: ones you haven't caught yet first. */
export function pickWanted(did, forced) {
  const f = WANTED.find((w) => w.id === forced);
  if (f) return f;
  const here = WANTED.filter((w) => w.districts.includes(did));
  const list = here.length ? here : WANTED;
  let low = 1e9;
  for (const w of list) low = Math.min(low, caught(w.id));
  const fresh = list.filter((w) => caught(w.id) === low);
  return fresh[(Math.random() * fresh.length) | 0];
}

/** Runs the villain's specials on top of their normal fighting. One at a time. */
export class Bounty {
  constructor(s, def, e) {
    this.s = s;
    this.def = def;
    this.e = e;
    this.cool = 4;
    this.n = 0;
    this.act = null;
    this.t = 0;
    this.k = 0;
    this.phase = 1;
    e.mini = def;
    e.maxHp = e.hp = Math.round(def.hp * (1 + s.events.threat * 0.1 + Math.min(40, progress.level) * 0.03));
    e.resize(def.size);
    e.weight = 7;
    e.aggro = true;
  }

  say(text) {
    const e = this.e, p = e.position;
    this.s.combat.popups.word(p.x, p.y + e.height + 0.7, p.z, text, this.def.color, true);
  }

  update(dt) {
    const e = this.e, s = this.s;
    if (!e.alive || e.gone) return;
    s.hud?.setBossHp(e.hp / e.maxHp, this.phase);
    const ph = e.hp < e.maxHp * 0.33 ? 3 : e.hp < e.maxHp * 0.66 ? 2 : 1;
    if (ph > this.phase) {
      this.phase = ph;
      e.spd = 1 + (ph - 1) * 0.15;
      this.say(ph === 3 ? 'NOW I\u2019M ANGRY!' : 'OW! GET THEM!');
      s.missions.kit.wave(e.position.x, e.position.y, e.position.z, 13, 13, 8);
      sfx('whump', e.position.x, e.position.y, e.position.z);
      this.cool = Math.min(this.cool, 1.5);
    }
    if (this.act) {
      this.t += dt;
      this['_' + this.act](dt);
      return;
    }
    this.cool -= dt * (0.8 + this.phase * 0.2);
    if (this.cool > 0 || !e.canAct || e.gripped) return;
    const hp = s.ctrl.pos, p = e.position;
    const d = Math.hypot(hp.x - p.x, hp.z - p.z);
    if (d > 34 || s.hero.ko > 0) return;
    const list = this.def.specials;
    this.act = list[this.n++ % list.length];
    this.t = 0;
    this.k = 0;
    if (Math.random() < 0.6) this.say(this.def.lines[(Math.random() * this.def.lines.length) | 0]);
  }

  done(cool = 5) {
    this.act = null;
    this.cool = cool;
    this.e.cool = Math.max(this.e.cool, 0.8);
  }

  /** A telegraph ran out: something lands there. */
  onTele(tag, r) {
    const s = this.s, fx = s.fx;
    if (tag === 1) { // lightning
      fx.beam(r.x, r.y + 45, r.z, r.x, r.y, r.z, 0.35, 0xfff6a0, 0.2, 5);
      fx.burst(r.x, r.y + 0.3, r.z, 16, 10, 0.4, 0.16, 0xfff04a, true, 6, 3);
      sfx('zap', r.x, r.y, r.z);
    } else if (tag === 2) { // rocket
      fx.burst(r.x, r.y + 0.5, r.z, 22, 9, 0.5, 0.3, 0xffa030, true, 8, 3);
      fx.ring(r.x, r.y + 0.1, r.z, 0.5, r.r, 0.3, 0xff8a2a, 1.4, 3);
      sfx('boom', r.x, r.y, r.z, 0.7);
      s.shake.add(0.15);
    } else if (tag === 3) { // slam
      fx.ring(r.x, r.y + 0.1, r.z, 0.5, r.r, 0.35, 0xffffff, 1.6, 3);
      fx.burst(r.x, r.y + 0.3, r.z, 26, 9, 0.7, 0.4, 0xc8b8a0, false, 12, 4);
      sfx('whump', r.x, r.y, r.z);
      s.shake.add(0.35);
      s.combat.area(r.x, r.y, r.z, r.r, 30);
      if (this.e.alive) s.missions.kit.wave(r.x, r.y, r.z, 12, 12, 8);
    } else if (tag === 4) { // tyre fire
      fx.burst(r.x, r.y + 0.3, r.z, 14, 5, 0.7, 0.4, 0xff7a2a, true, -1, 3);
    }
    NUKE.x = r.x; NUKE.y = r.y + 0.8; NUKE.z = r.z; NUKE.esplash = r.r + 0.3; NUKE.edmg = r.dmg;
    s.combat.enemySplash(NUKE);
  }

  _tele(x, z, r, dur, tag, dmg) {
    const w = this.s.arena.world, hp = this.s.ctrl.pos;
    const y = w.groundHeight(x, z, 0.3, Math.max(hp.y, this.e.position.y) + 1.5);
    this.s.missions.kit.tele(x, y, z, r, dur, this, tag, dmg);
  }

  // ---- specials
  _slam() {
    const p = this.e.position;
    if (this.k === 0) {
      this.k = 1;
      this.e.vel.y = 9;
      this.e.grounded = false;
      this._tele(p.x, p.z, 5.5, 0.85, 3, 16);
    }
    if (this.t > 1.3) this.done(5);
  }

  _leap() {
    const e = this.e, p = e.position, hp = this.s.ctrl.pos;
    if (this.k === 0) {
      this.k = 1;
      this.lx = hp.x; this.lz = hp.z;
      this._tele(hp.x, hp.z, 4.6, 1.05, 3, 18);
      const T = 1;
      e.vel.set((hp.x - p.x) / T, 13, (hp.z - p.z) / T);
      e.grounded = false;
    }
    if (this.k === 1 && this.t < 1) { // hold the line through the air
      e.vel.x = (this.lx - p.x) / Math.max(0.08, 1 - this.t);
      e.vel.z = (this.lz - p.z) / Math.max(0.08, 1 - this.t);
    } else e.vel.x = e.vel.z = 0;
    if (this.t > 1.4) this.done(4.5);
  }

  _strikes(tag, n, r, dmg, gap) {
    if (this.t > this.k * gap && this.k < n) {
      this.k++;
      const hp = this.s.ctrl.pos, v = this.s.ctrl.vel;
      const spread = this.k === 1 ? 0 : 5;
      const x = hp.x + v.x * 0.35 + rnd(-spread, spread), z = hp.z + v.z * 0.35 + rnd(-spread, spread);
      this._tele(x, z, r, 1, tag, dmg);
      if (tag === 2) {
        const p = this.e.position;
        this.s.fx.projectile(PROJ_ROCK, p.x, p.y + this.e.height, p.z, 0, 40, 0, 0.22, 0xff6a2a, 0.5, { trail: 1, end: 0, hitWorld: false, edmg: 0 });
      }
    }
    if (this.k >= n && this.t > n * gap + 0.8) this.done(5);
  }

  _bolts() { this._strikes(1, 3 + this.phase, 2.6, 13, 0.32); }
  _rain() { this._strikes(2, 3 + this.phase, 3, 13, 0.28); }

  _fan() {
    if (this.k === 0 && this.t > 0.45) {
      this.k = 1;
      const e = this.e, p = e.position, hp = this.s.ctrl.pos;
      const y = p.y + e.height * 0.65, a = Math.atan2(hp.x - p.x, -(hp.z - p.z));
      const n = 5 + this.phase * 2;
      const d = Math.hypot(hp.x - p.x, hp.z - p.z) || 1, vy = ((hp.y + 1 - y) / d) * 20;
      for (let i = 0; i < n; i++) {
        const b = a + (i - (n - 1) / 2) * 0.17;
        this.s.fx.projectile(PROJ_ORB, p.x + Math.sin(b), y, p.z - Math.cos(b), Math.sin(b) * 20, vy, -Math.cos(b) * 20, 0.22, parseInt(this.def.color.slice(1), 16), 2, { edmg: 7, end: END_SPARKS, trail: 1, intensity: 3 });
      }
    }
    if (this.t > 0.8) this.done(4);
  }

  _blink() {
    const e = this.e, hp = this.s.ctrl.pos;
    if (this.t > this.k * 0.75 && this.k < this.phase + 1) {
      this.k++;
      e.vanish(hp.x, hp.z);
      e.cool = 0.15;
    }
    if (this.t > (this.phase + 1) * 0.75 + 0.5) this.done(4.5);
  }

  _call() {
    const e = this.e, s = this.s;
    if (this.k === 0) {
      this.k = 1;
      let n = 0;
      for (const q of s.events.ev?.enemies || []) if (q.alive && q !== e) n++;
      if (n < 4) {
        const p = e.position, a = Math.random() * 6.283;
        s.enemies.spawnGroup(this.def.crew, p.x + Math.cos(a) * 6, p.z + Math.sin(a) * 6, a, s.events.ev.enemies, true, p.y + 3);
        for (const q of s.events.ev.enemies) q.aggro = true;
        s.fx.ring(p.x, p.y + 0.3, p.z, 1, 9, 0.5, 0xffd23f, 1.4, 2);
      }
      sfx('horn', e.position.x, e.position.y, e.position.z);
    }
    if (this.t > 0.7) this.done(6);
  }

  _dash() {
    const e = this.e, p = e.position, hp = this.s.ctrl.pos;
    if (this.k === 0) {
      this.k = 1;
      const d = Math.hypot(hp.x - p.x, hp.z - p.z) || 1;
      this.dx = (hp.x - p.x) / d; this.dz = (hp.z - p.z) / d;
      this.len = Math.min(20, d + 7);
      for (let i = 1; i <= 5; i++) this._tele(p.x + this.dx * this.len * i / 5, p.z + this.dz * this.len * i / 5, 2, 0.75 + i * 0.07, 4, 14);
      e.heading = Math.atan2(this.dx, -this.dz);
    }
    if (this.t > 0.75 && this.t < 1.1) {
      e.vel.x = this.dx * this.len / 0.35;
      e.vel.z = this.dz * this.len / 0.35;
      this.s.arena.world.pushOut(p, e.radius, e.height, 0.6, PUSH);
      if (PUSH.hit) this.t = 1.1;
    } else if (this.t >= 1.1) {
      e.vel.x *= 0.5; e.vel.z *= 0.5;
      if (this.t > 1.5) this.done(4);
    }
  }

  _salvo() {
    const e = this.e, p = e.position, hp = this.s.ctrl.pos;
    if (this.t > 0.35 + this.k * 0.2 && this.k < 4 + this.phase) {
      this.k++;
      const T = 1.1, g = 18, oy = p.y + e.height;
      const tx = hp.x + rnd(-3.5, 3.5), tz = hp.z + rnd(-3.5, 3.5);
      this.s.fx.projectile(PROJ_ROCK, p.x, oy, p.z, (tx - p.x) / T, (hp.y + 0.4 - oy + 0.5 * g * T * T) / T, (tz - p.z) / T, 0.36, 0x9a6a3a, 3, { grav: g, edmg: 9, esplash: 2.4, end: this.phase > 2 ? END_BOOM : END_PUFF, spin: 4 });
    }
    if (this.t > 0.8 + (4 + this.phase) * 0.2) this.done(4.5);
  }

  /** Caught! */
  win() {
    const x = progress.extra, id = this.def.id;
    const first = !caught(id);
    (x.wanted ||= {})[id] = caught(id) + 1;
    track('bounties');
    const coins = first ? 150 : 75;
    feats.addCoins(coins);
    return coins;
  }
}
const PUSH = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };
