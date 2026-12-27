// Random city events: every minute or so something kicks off in the hero's district
// (a bank robbery, a runaway market cart, people trapped on a burning roof...). Each
// one pops up as an ALERT with an objective panel, a timer, a 3D beacon beam and an
// on-screen waypoint with the distance. Win and the city cheers (+XP); run out of time
// and the bad guys get away. Chaos (knockouts, wrecked cars, thrown buildings, failed
// events) raises the THREAT level, and higher threat brings more, tougher enemies.
//
// Allocation: an event record is made when an event starts (once a minute); per-frame
// work only touches preallocated objects.
import { Group, Mesh, CylinderGeometry, OctahedronGeometry, MeshBasicMaterial, AdditiveBlending, Vector3, Sphere } from 'three';
import { feats, track } from './feats.js';
import { progress } from './progress.js';
import { sfx } from '../audio/audio.js';
import { PROJ_ROCK } from '../fx/effects.js';
import { Target } from '../combat/target.js';
import { DISTRICTS, districtAt, BLOCK, CITY_HALF, SEA_EDGE, SEA_LEVEL, PLACES } from '../world/map.js';
import { Bounty, pickWanted } from './bounties.js';
import { FERRIS } from '../world/landmarks.js';

const _p = new Vector3();
const _sph = new Sphere();
const _c = { r: 0, g: 0, b: 0 };
const line = (k) => -CITY_HALF + k * BLOCK;
const pick = (a) => a[(Math.random() * a.length) | 0];
const rnd = (a, b) => a + Math.random() * (b - a);
const CAR_WHEELS = [[-0.86, -0.41, -1.32], [0.86, -0.41, -1.32], [-0.86, -0.41, 1.32], [0.86, -0.41, 1.32]];

// ------------------------------------------------------------------ props
/** Something an event needs on the street that heroes can hit: a runaway cart, a getaway car, a ride control box. */
class EventProp extends Target {
  constructor(part, o) {
    super();
    this.crowdDrawn = true;
    this.prop = true;
    this.pal = new Float32Array(9);
    this.fxFlash = 0;
    this.fxGlow = 0;
    this.part = part;
    this.maxHp = this.hp = o.hp;
    this.radius = o.r;
    this.height = o.h;
    this.lockHeight = o.h * 0.6;
    this.weight = 50;
    this.koDur = 1e9; // stays down: the event decides what happens next
    this.grounded = false; // not pushed around by crowds
    this.hittable = o.hittable !== false;
    this.parts = [];
    this.wheels = null;
    if (part === 'car') {
      // getaway car: same model as traffic, origin at the road
      const b = new Group();
      b.position.y = 0.75;
      this.body.add(b);
      this.parts.push([b, 'car']);
      this.wheels = [];
      for (let i = 0; i < 4; i++) {
        const w = new Group();
        w.position.set(CAR_WHEELS[i][0], CAR_WHEELS[i][1], CAR_WHEELS[i][2]);
        b.add(w);
        this.wheels.push(w);
        this.parts.push([w, 'wheel']);
      }
    } else this.parts.push([this.body, part]);
    this.on = false;
    this.speed = 0; // m/s along its path (event-driven)
    this.roll = 0;
    this.shake = 0;
  }

  setColors(prim, sec) {
    hexTo(prim, this.pal, 0);
    hexTo(sec, this.pal, 3);
    hexTo(0xf1c7a0, this.pal, 6);
  }

  knockOut() {
    super.knockOut();
    this.koT = 1e9;
  }

  /** Props are moved by their event, not by knockback or gravity. */
  update(dt) {
    if (this.flashT > 0) this.flashT -= dt;
    this.vel.set(0, 0, 0);
  }

  pose(dt) {
    this.fxFlash = this.flashT > 0 ? 1 : 0;
    this.object.rotation.y = -this.heading;
    if (this.wheels) {
      this.roll += this.speed * dt * 2.9;
      for (let i = 0; i < 4; i++) this.wheels[i].rotation.x = -this.roll;
    }
    this.body.rotation.z = this.shake > 0 ? Math.sin(this.roll * 7) * 0.04 * this.shake : 0;
    this.body.rotation.x = this.alive ? 0 : 0.08;
  }
}

function hexTo(hex, arr, o) {
  _c.r = ((hex >> 16) & 255) / 255;
  _c.g = ((hex >> 8) & 255) / 255;
  _c.b = (hex & 255) / 255;
  // the crowd shader works in linear colour
  arr[o] = Math.pow(_c.r, 2.2);
  arr[o + 1] = Math.pow(_c.g, 2.2);
  arr[o + 2] = Math.pow(_c.b, 2.2);
}

// ------------------------------------------------------------------ event types
// district: where it happens. gang: enemy recipe (knock them all out to win). time: seconds.
const TYPES = {
  smugglers: { district: 'docks', title: 'Smugglers at the Quay', sub: 'Stop them loading the stolen goods!', gang: ['smuggler', 'smuggler', 'smuggler', 'grunt'], time: 75, xp: 150 },
  mugging: { district: 'oldtown', title: 'Mugging in Progress', sub: 'Save the victim!', gang: ['mugger', 'mugger'], time: 45, xp: 100 },
  cart: { district: 'oldtown', title: 'Runaway Market Cart', sub: 'Stop the cart before it crashes!', time: 0, xp: 120 },
  bank: { district: 'downtown', title: 'Bank Robbery', sub: 'Stop the robbers at Novaport Bank!', gang: ['gunner', 'grunt', 'grunt', 'gunner', 'brute'], time: 80, xp: 200 },
  chase: { district: 'downtown', title: 'Car Chase', sub: 'Wreck the getaway car!', time: 60, xp: 180 },
  fire: { district: 'heights', title: 'Tower Fire', sub: 'Rescue the people on the roof!', time: 75, xp: 200 },
  drones: { district: 'heights', title: 'Drone Attack', sub: 'Take down the rooftop drones!', gang: ['drone', 'drone', 'drone', 'drone', 'drone'], time: 75, xp: 160 },
  monsters: { district: 'park', title: 'Monsters on the Loose', sub: 'Round up the escaped monsters!', gang: ['monster', 'monster', 'monster'], time: 75, xp: 160 },
  ride: { district: 'park', title: 'Ride Out of Control', sub: 'Smash the Ferris wheel control boxes!', time: 60, xp: 180 },
  robots: { district: 'industrial', title: 'Factory Bots Rampage', sub: 'Shut down the rampaging bots!', gang: ['robot', 'robot', 'robot', 'robot'], time: 75, xp: 160 },
  bounty: { district: 'any', title: 'Wanted!', sub: '', time: 170, xp: 350 },
  bombs: { district: 'any', title: 'Bomb Scare', sub: 'Four bombs are ticking! Run up to each one to defuse it.', time: 45, xp: 200 },
  meteors: { district: 'any', title: 'Meteor Shower', sub: 'Dodge the falling rocks and grab the star fragments!', time: 70, xp: 220 },
  squad: { district: 'any', title: 'Elite Squad', sub: 'A trained crew is in town. Take out the medic first!', gang: ['captain', 'medic', 'gunner', 'grunt', 'ninja'], time: 100, xp: 260 },
  bikers: { district: 'outskirts', title: 'Biker Gang', sub: 'Stop the biker gang!', gang: ['biker', 'biker', 'biker', 'biker'], time: 70, xp: 140 },
};
/** The kind of event with this title (multiplayer guests only hear the title). */
export const eventType = (title) => Object.keys(TYPES).find((k) => TYPES[k].title === title) || '';
const BY_DISTRICT = {};
for (const id of Object.keys(TYPES)) (BY_DISTRICT[TYPES[id].district] ||= []).push(id);

const FIRST_DELAY = 20;
const WIN_WORDS = ['THANK YOU!', 'MY HERO!', 'HOORAY!', 'YOU SAVED US!'];

export class Events {
  constructor(s) {
    this.s = s;
    this.enabled = s.isCity;
    const q = new URLSearchParams(location.search);
    this.forced = TYPES[q.get('event')] ? q.get('event') : null;
    this.wanted = q.get('wanted'); // debug: which villain
    this.sinceB = 0; // events since the last wanted villain
    this.nextT = this.forced ? 2 : FIRST_DELAY;
    this.ev = null;
    this.threat = 0;
    this._smashed = 0;
    this._wrecked = 0;
    this.done = 0; // events completed (stats)
    this.failed = 0;
    this.time = 0;
    this._fireK = 0;
    // prop pools
    this.props = [];
    // 3D beacon: tall additive beam + spinning diamond
    const mat = new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false });
    const beamGeo = new CylinderGeometry(0.9, 0.9, 140, 10, 1, true);
    beamGeo.translate(0, 70, 0);
    this.beam = new Mesh(beamGeo, mat);
    this.diamond = new Mesh(new OctahedronGeometry(1.6, 0), new MeshBasicMaterial({ color: 0xffd23f }));
    this.marker = new Group();
    this.marker.add(this.beam, this.diamond);
    this.marker.visible = false;
    this.marker.frustumCulled = false;
    this.beam.frustumCulled = false;
    s.scene.add(this.marker);
    this.beamMat = mat;
    this.mx = 0; this.my = 0; this.mz = 0; // where the marker points
  }

  // ------------------------------------------------------------------ hooks
  onKO(t) {
    if (!t.prop) this.threat = Math.min(5, this.threat + 0.06);
  }

  clear() {
    if (this.ev) this._end(0, true);
    this.nextT = this.forced ? 2 : FIRST_DELAY;
    this.threat = 0;
    this._smashed = this.s.buildings.smashed;
    this._wrecked = this.s.dynamics.wrecked;
    FERRIS.mul = 1;
    this.s.enemies.threat = 0;
    this.s.hud?.setEvent(null);
  }

  _prop(part, o) {
    let p = null;
    for (const q of this.props) if (!q.on && q.part === part) { p = q; break; }
    if (!p) {
      p = new EventProp(part, o);
      this.props.push(p);
    }
    p.on = true;
    p.maxHp = o.hp;
    p.hittable = o.hittable !== false;
    p.speed = 0;
    p.shake = 0;
    p.reset();
    p.grounded = false;
    if (p.hittable) this.s.combat.add(p);
    return p;
  }

  _dropProp(p) {
    if (!p.on) return;
    p.on = false;
    if (p.hittable) this.s.combat.remove(p);
    if (this.s.cam.lockTarget === p) this.s.cam.setLockTarget(null);
  }

  // ------------------------------------------------------------------ per step
  update(dt, frozen) {
    if (!this.enabled) return;
    const s = this.s;
    // chaos → threat
    const sm = s.buildings.smashed, wr = s.dynamics.wrecked;
    if (sm !== this._smashed || wr !== this._wrecked) {
      this.threat = Math.min(5, this.threat + (sm - this._smashed) * 0.35 + (wr - this._wrecked) * 0.2);
      this._smashed = sm;
      this._wrecked = wr;
    }
    if (frozen) return; // TIME FREEZE holds every event still
    if (s.missions?.active) {
      // story missions pause random events
      if (this.ev) this._end(0, true);
      return;
    }
    this.time += dt;
    if (s.activities?.run) {
      this.nextT = Math.max(this.nextT, 20); // one thing at a time
      s.enemies.threat = this.threat;
      return;
    }
    this.threat = Math.max(0, this.threat - dt * 0.01);
    s.enemies.threat = this.threat;
    const ev = this.ev;
    if (!ev) {
      if (s.hero.ko > 0) return;
      this.nextT -= dt;
      if (this.nextT <= 0) {
        if (!this._start(this.forced || this._choose())) this.nextT = 5;
      }
      return;
    }
    ev.t += dt;
    if (ev.limit > 0) ev.left -= dt;
    const r = ev.step.call(this, ev, dt);
    if (r) this._end(r);
    else if (ev.limit > 0 && ev.left <= 0) this._end(-1);
  }

  _choose() {
    const s = this.s;
    const did = districtAt(s.ctrl.pos.x, s.ctrl.pos.z);
    const list = BY_DISTRICT[did] || BY_DISTRICT.downtown;
    // don't repeat the last one when there's a choice
    // now and then somebody famous turns up (more often when the city is in a mess)
    if (!s.net && ++this.sinceB > 2 && Math.random() < 0.3 + this.threat * 0.12) {
      this.sinceB = 0;
      return 'bounty';
    }
    // things that can happen anywhere (the squad waits until you've had some practice)
    if (Math.random() < 0.3) {
      const any = s.net ? (this._last === 'bombs' ? 'squad' : 'bombs') : pick(['bombs', 'meteors', 'squad']);
      if (any !== this._last && !(any === 'squad' && progress.level < 3)) return any;
    }
    let id = pick(list);
    if (id === this._last && list.length > 1) id = pick(list);
    return id;
  }

  _start(type) {
    const s = this.s;
    const def = TYPES[type];
    const ev = {
      type, def, t: 0, limit: def.time, left: def.time,
      x: 0, y: 0, z: 0,
      enemies: [], props: [], civs: [],
      n: 0, k: 0, obj: '', objKey: -1, step: this['_step_' + type], path: null, seg: 0, roofY: 0,
      bx0: 0, bx1: 0, bz0: 0, bz1: 0,
    };
    if (!this['_setup_' + type](ev)) {
      this._cleanup(ev);
      return false;
    }
    // far away? more time to get there
    const d = Math.hypot(ev.x - s.ctrl.pos.x, ev.z - s.ctrl.pos.z);
    if (ev.limit > 0) ev.left = ev.limit = ev.limit + Math.max(0, d - 120) / 10;
    this.ev = ev;
    this._last = type;
    this.mx = ev.x; this.my = ev.y; this.mz = ev.z;
    s.hud?.showAlert(ev.title || def.title, ev.sub || def.sub);
    s.net?.eventAlert(def.title, def.sub, 'alert');
    s.hud?.setEvent(def.title);
    this.marker.visible = true;
    return true;
  }

  /** result: 1 win, -1 fail, 0 cancelled. */
  _end(result, silent = false) {
    const ev = this.ev;
    const s = this.s;
    this.ev = null;
    this.marker.visible = false;
    s.hud?.setEvent(null);
    s.hud?.setMarker(false);
    if (result > 0) {
      this.done++;
      const xp = ev.def.xp + Math.round(this.threat * 20);
      s.gainXp(xp, true);
      feats.addCoins(20);
      ev.bonus = ev.bounty ? ev.bounty.win() : 0;
      track('events');
      s.net?.eventXp(xp);
      if (!silent) {
        s.hud?.showAlert(ev.title || ev.def.title, `+${xp} XP · +${20 + ev.bonus} coins`, 'win', ev.title ? 'CAUGHT!' : undefined);
        s.victory?.();
        s.net?.eventAlert(ev.def.title, `+${xp} XP`, 'win');
        const hp = s.ctrl.pos;
        s.combat.popups.word(hp.x, hp.y + 2.6, hp.z, `+${xp} XP`, '#7cff6a', true);
        s.civilians.cheer(hp.x, hp.z, hp);
        s.combat.popups.word(ev.x, ev.y + 3, ev.z, pick(WIN_WORDS), '#ffd23f', true);
      }
      this.threat = Math.max(0, this.threat - 0.5);
    } else if (result < 0) {
      this.failed++;
      this.threat = Math.min(5, this.threat + 1);
      if (!silent) {
        s.hud?.showAlert(ev.title || ev.def.title, ev.failText || 'They got away!', 'fail');
        s.net?.eventAlert(ev.def.title, ev.failText || 'They got away!', 'fail');
      }
    }
    this['_finish_' + ev.type]?.(ev, result);
    this._cleanup(ev);
    this.nextT = this.forced ? 8 : rnd(45, 75);
  }

  _cleanup(ev) {
    for (const e of ev.enemies) e.event = false; // the director tidies them up when far
    for (const p of ev.props) this._dropProp(p);
    for (const c of ev.civs) this.s.civilians.release(c, false);
    ev.enemies.length = 0;
    ev.props.length = 0;
    ev.civs.length = 0;
  }

  // ------------------------------------------------------------------ shared helpers
  /** A clear street spot in district `did`, minD..maxD from the hero (on a road line). */
  _streetSpot(did, minD, maxD, out) {
    const hp = this.s.ctrl.pos;
    const world = this.s.arena.world;
    for (let tries = 0; tries < 40; tries++) {
      const a = Math.random() * Math.PI * 2;
      const d = rnd(minD, maxD);
      let x = hp.x + Math.cos(a) * d, z = hp.z + Math.sin(a) * d;
      if (Math.random() < 0.5) x = Math.round((x + CITY_HALF) / BLOCK) * BLOCK - CITY_HALF;
      else z = Math.round((z + CITY_HALF) / BLOCK) * BLOCK - CITY_HALF;
      if (x < SEA_EDGE + 8 || Math.abs(x) > CITY_HALF - 12 || Math.abs(z) > CITY_HALF - 12) continue;
      if (did && districtAt(x, z) !== did) continue;
      if (Math.hypot(x - PLACES.start.x, z - PLACES.start.z) < 40) continue;
      const gy = world.groundHeight(x, z, 0.4, 3);
      if (gy > 1.5) continue;
      _p.set(x, gy, z);
      const push = this._pushRec || (this._pushRec = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false });
      if (world.pushOut(_p, 1.2, 1.8, 0.4, push)) continue;
      out.x = x; out.y = gy; out.z = z;
      return true;
    }
    return false;
  }

  _gang(ev, kinds, x, z, maxY = 3) {
    const s = this.s;
    const extra = Math.floor(this.threat / 2);
    const list = kinds.slice();
    for (let i = 0; i < extra; i++) list.push(this.threat >= 3 && i === 0 ? 'brute' : kinds[i % kinds.length]);
    const h = Math.atan2(s.ctrl.pos.x - x, -(s.ctrl.pos.z - z));
    s.enemies.spawnGroup(list, x, z, h, ev.enemies, true, maxY);
    return ev.enemies.length > 0;
  }

  _aliveEnemies(ev) {
    let n = 0;
    for (const e of ev.enemies) if (e.alive && !e.gone) n++;
    return n;
  }

  /** Marker on the alive enemy nearest the hero. */
  _markGang(ev) {
    const hp = this.s.ctrl.pos;
    let bd = 1e12;
    for (const e of ev.enemies) {
      if (!e.alive || e.gone) continue;
      const dx = e.position.x - hp.x, dz = e.position.z - hp.z;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        this.mx = e.position.x; this.my = e.position.y; this.mz = e.position.z;
      }
    }
  }

  _gangStep(ev, label) {
    const n = this._aliveEnemies(ev);
    this._markGang(ev);
    if (n !== ev.objKey) {
      ev.objKey = n; // only build the text when it changes (no per-frame strings)
      ev.obj = `${label}: ${n} left`;
    }
    return n === 0 ? 1 : 0;
  }

  /** A flat rooftop in district `did`: returns the roof height or -1. */
  _roof(did, minH, maxH, out) {
    const hp = this.s.ctrl.pos;
    const world = this.s.arena.world;
    for (let tries = 0; tries < 60; tries++) {
      const a = Math.random() * Math.PI * 2, d = rnd(50, 200);
      const x = hp.x + Math.cos(a) * d, z = hp.z + Math.sin(a) * d;
      if (districtAt(x, z) !== did) continue;
      const gy = world.groundHeight(x, z, 0.4, 400);
      if (gy < minH || gy > maxH) continue;
      let flat = true;
      for (let k = 0; k < 4 && flat; k++) {
        const ox = k === 0 ? 3.5 : k === 1 ? -3.5 : 0, oz = k === 2 ? 3.5 : k === 3 ? -3.5 : 0;
        if (Math.abs(world.groundHeight(x + ox, z + oz, 0.2, 400) - gy) > 0.3) flat = false;
      }
      if (!flat) continue;
      // the building under the roof (for flames up the walls)
      world.raycast(x, gy + 2, z, 0, -1, 0, 4, 0, 0);
      const i = world.hitIndex;
      if (i >= 0) {
        out.bx0 = world.minX[i]; out.bx1 = world.maxX[i]; out.bz0 = world.minZ[i]; out.bz1 = world.maxZ[i];
      } else {
        out.bx0 = x - 6; out.bx1 = x + 6; out.bz0 = z - 6; out.bz1 = z + 6;
      }
      out.x = x; out.y = gy; out.z = z;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ gang events
  _setup_mugging(ev) {
    if (!this._streetSpot(TYPES.mugging.district, 50, 130, ev)) return false;
    const s = this.s;
    // the victim stands on the pavement beside the road
    const vx = ev.x + 3, vz = ev.z + 3;
    const c = s.civilians.trap(vx, s.arena.world.groundHeight(vx, vz, 0.2, 2), vz, 0);
    ev.civs.push(c);
    ev.failText = 'The muggers got away with the bag!';
    return this._gang(ev, TYPES.mugging.gang, ev.x - 1, ev.z - 1);
  }

  _step_mugging(ev, dt) {
    ev.k -= dt;
    if (ev.k <= 0 && ev.civs.length) {
      ev.k = 2.5;
      const c = ev.civs[0];
      this.s.combat.popups.word(c.position.x, c.position.y + 2.3, c.position.z, 'HELP!', '#ffffff', true);
    }
    return this._gangStep(ev, 'Muggers');
  }

  _setup_bank(ev) {
    const b = PLACES.bank;
    ev.x = b.x; ev.z = b.z + 32; ev.y = 0; // the road in front of the bank
    ev.failText = 'The robbers escaped with the cash!';
    return this._gang(ev, TYPES.bank.gang, ev.x, ev.z);
  }

  _step_bank(ev, dt) {
    ev.k -= dt;
    if (ev.k <= 0) {
      // alarm bell flashes
      ev.k = 0.6;
      this.s.fx.burst(PLACES.bank.x, 9, PLACES.bank.z + 14, 3, 2, 0.4, 0.5, (ev.n++ & 1) ? 0xff3b30 : 0x2f6bff, true);
    }
    return this._gangStep(ev, 'Robbers');
  }

  // ------------------------------------------------------------------ a wanted villain and their crew
  _setup_bounty(ev) {
    const s = this.s, hp = s.ctrl.pos;
    const did = districtAt(hp.x, hp.z);
    if (!this._streetSpot(did === 'sea' ? 'docks' : did, 45, 110, ev) && !this._streetSpot(null, 45, 140, ev)) return false;
    const def = pickWanted(did, this.wanted);
    const h = Math.atan2(hp.x - ev.x, -(hp.z - ev.z));
    const el = s.enemies.elites;
    s.enemies.elites = 0;
    s.enemies.spawnGroup([def.kind], ev.x, ev.z, h, ev.enemies, true);
    s.enemies.elites = el;
    const e = ev.enemies[0];
    if (!e) return false;
    s.enemies.spawnGroup(def.crew, ev.x, ev.z, h, ev.enemies, true, 3, e.group);
    ev.bounty = new Bounty(s, def, e);
    ev.title = def.name;
    ev.sub = def.crime;
    ev.boss = e;
    ev.failText = `${def.name} slipped away!`;
    return true;
  }

  _step_bounty(ev, dt) {
    const s = this.s, e = ev.boss, hp = s.ctrl.pos;
    const near = Math.hypot(e.position.x - hp.x, e.position.z - hp.z) < 60;
    if (near !== ev.near) {
      ev.near = near;
      s.hud?.setBoss(near ? ev.bounty.def.name : null, ev.bounty.def.color);
      ev.obj = near ? 'Bring them in!' : 'Get over there!';
    }
    ev.bounty.update(dt);
    this.mx = e.position.x; this.my = e.position.y; this.mz = e.position.z;
    return e.alive && !e.gone ? 0 : 1;
  }

  _finish_bounty(ev, result) {
    const s = this.s;
    s.hud?.setBoss(null);
    s.missions.kit.clear();
    if (result <= 0) {
      const p = ev.boss.position;
      s.fx.burst(p.x, p.y + 1, p.z, 30, 5, 0.9, 0.8, 0xdddddd, false, 0, 2);
      for (const e of ev.enemies) e.gone = true; // off they go
    } else {
      s.shake.add(0.5);
      s.fx.burst(ev.boss.position.x, ev.boss.position.y + 1.5, ev.boss.position.z, 40, 10, 0.9, 0.3, 0xffd23f, true, 8, 5);
      for (let i = 0; i < 2; i++) s.pickups.drop(i, ev.boss.position.x + i * 2 - 1, ev.boss.position.y, ev.boss.position.z);
    }
  }

  _setup_monsters(ev) {
    if (!this._streetSpot('park', 50, 160, ev)) {
      const z0 = PLACES.pettingZoo;
      ev.x = z0.x + 20; ev.z = z0.z; ev.y = 0;
    }
    ev.failText = 'The monsters escaped into the woods!';
    return this._gang(ev, TYPES.monsters.gang, ev.x, ev.z);
  }

  _step_monsters(ev) {
    return this._gangStep(ev, 'Monsters');
  }

  _setup_robots(ev) {
    if (!this._streetSpot('industrial', 50, 150, ev)) return false;
    ev.failText = 'The bots smashed up the factory!';
    return this._gang(ev, TYPES.robots.gang, ev.x, ev.z);
  }

  _step_robots(ev) {
    return this._gangStep(ev, 'Factory bots');
  }

  _setup_bikers(ev) {
    if (!this._streetSpot('outskirts', 50, 150, ev)) return false;
    ev.failText = 'The biker gang roared off!';
    return this._gang(ev, TYPES.bikers.gang, ev.x, ev.z);
  }

  _step_bikers(ev) {
    return this._gangStep(ev, 'Bikers');
  }

  _setup_drones(ev) {
    if (!this._roof('heights', 18, 140, ev)) return false;
    ev.failText = 'The drones flew off!';
    return this._gang(ev, TYPES.drones.gang, ev.x, ev.z, ev.y + 1);
  }

  _step_drones(ev) {
    return this._gangStep(ev, 'Drones');
  }

  // ------------------------------------------------------------------ smugglers: stop the boat being loaded
  _setup_smugglers(ev) {
    const s = this.s;
    const hp = s.ctrl.pos;
    // on the quay edge, near the hero (but not on top of them)
    let z = 0, ok = false;
    for (let tries = 0; tries < 40 && !ok; tries++) {
      z = Math.max(-700, Math.min(700, hp.z + (Math.random() < 0.5 ? -1 : 1) * rnd(60, 150)));
      if (Math.abs(z - PLACES.start.z) < 30) continue;
      const x = SEA_EDGE + 7;
      const gy = s.arena.world.groundHeight(x, z, 0.4, 3);
      _p.set(x, gy, z);
      ok = gy < 1.5 && !s.arena.world.pushOut(_p, 1.2, 1.8, 0.4, this._pushRec || (this._pushRec = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false }));
    }
    if (!ok) return false;
    ev.x = SEA_EDGE + 7; ev.z = z; ev.y = 0;
    const boat = this._prop('boat', { hp: 1, r: 3, h: 2, hittable: false });
    boat.position.set(SEA_EDGE - 4.5, SEA_LEVEL + 0.25, z);
    boat.heading = 0;
    boat.setColors(0x2f6fd8, 0xf2f2f2);
    ev.props.push(boat);
    ev.loaded = 0;
    ev.k = 9;
    ev.failText = 'The boat sailed off with the goods!';
    return this._gang(ev, TYPES.smugglers.gang, ev.x + 3, z);
  }

  _step_smugglers(ev, dt) {
    const boat = ev.props[0];
    boat.position.y = SEA_LEVEL + 0.25 + Math.sin(this.time * 1.6) * 0.15;
    const n = this._aliveEnemies(ev);
    ev.k -= dt;
    if (ev.k <= 0 && n > 0) {
      ev.k = 9;
      ev.loaded++;
      const p = boat.position;
      this.s.fx.burst(p.x, p.y + 1.6, p.z, 10, 3, 0.5, 0.3, 0xb08a5a, false, 6);
      this.s.combat.popups.word(p.x, p.y + 3, p.z, ev.loaded >= 3 ? 'ALL ABOARD!' : 'LOADED!', '#ffb020', true);
      if (ev.loaded >= 3) return -1;
    }
    this._markGang(ev);
    if (n * 10 + ev.loaded !== ev.objKey) {
      ev.objKey = n * 10 + ev.loaded;
      ev.obj = `Smugglers: ${n} left · crates loaded ${ev.loaded}/3`;
    }
    return n === 0 ? 1 : 0;
  }

  _finish_smugglers(ev, result) {
    const p = ev.props[0].position;
    if (result < 0) this.s.fx.burst(p.x, p.y + 0.5, p.z - 3, 20, 4, 0.8, 0.5, 0xffffff, false, 2);
  }

  // ------------------------------------------------------------------ runaway cart: chase it down the street
  _setup_cart(ev) {
    const s = this.s;
    const world = s.arena.world;
    const hp = s.ctrl.pos;
    // an east-west road through Old Town, clear end to end
    const order = [];
    for (let k = 0; k <= 24; k++) order.push(k);
    order.sort((a, b) => Math.abs(line(a) - hp.z) - Math.abs(line(b) - hp.z) + (Math.random() - 0.5) * 80);
    const x0 = -396, x1 = -150;
    for (const k of order) {
      const z = line(k) + 3.4; // in the side lane: the train line's pillars stand mid-road
      if (Math.abs(z) > CITY_HALF - 20) continue;
      if (districtAt(x0, z) !== 'oldtown' || districtAt(x1, z) !== 'oldtown') continue;
      if (world.groundHeight(x0, z, 0.5, 3) > 1 || world.groundHeight(x1, z, 0.5, 3) > 1) continue;
      const L = x1 - x0;
      if (world.raycast(x0, 1, z, 1, 0, 0, L, 1.2, 0) < L) continue;
      // start at the end furthest from the hero so it comes past them
      const fromWest = Math.abs(hp.x - x0) > Math.abs(hp.x - x1);
      ev.ax = fromWest ? x0 : x1;
      ev.bx = fromWest ? x1 : x0;
      ev.z = z;
      ev.x = ev.ax; ev.y = 0;
      const cart = this._prop('cart', { hp: 90 + this.threat * 10, r: 1.4, h: 2.1 });
      cart.position.set(ev.ax, 0, z);
      cart.heading = fromWest ? Math.PI / 2 : -Math.PI / 2;
      cart.setColors(pick([0xe8323c, 0x2f6fd8, 0x3bb273]), 0xffffff);
      cart.speed = 9;
      ev.props.push(cart);
      ev.limit = 0;
      ev.failText = 'The cart crashed into the market stalls!';
      return true;
    }
    return false;
  }

  _step_cart(ev, dt) {
    const s = this.s;
    const cart = ev.props[0];
    if (!cart.alive) {
      s.combat.popups.word(cart.position.x, 3, cart.position.z, 'STOPPED!', '#7cff6a', true);
      return 1;
    }
    // hits slow it down
    const want = 3 + 7 * (cart.hp / cart.maxHp);
    cart.speed += (want - cart.speed) * Math.min(1, dt * 2);
    cart.shake = 1;
    const dir = Math.sign(ev.bx - ev.ax);
    cart.position.x += dir * cart.speed * dt;
    this._bump(cart, dt);
    if (Math.random() < dt * 8) s.fx.particle(cart.position.x - dir * 1.2, 0.3, cart.position.z + (Math.random() - 0.5) * 1.4, -dir, 1.5, 0, 0.5, 0.3, 0.6, 0xbfb6a8, false, 1.5);
    if (Math.random() < dt * 0.8) {
      s.combat.popups.word(cart.position.x, 2.8, cart.position.z, pick(['LOOK OUT!', 'MY APPLES!', 'STOP IT!']), '#ffffff');
      s.civilians.area(cart.position.x, 0, cart.position.z, 2, 0, NO_OPTS);
    }
    this.mx = cart.position.x; this.my = 0; this.mz = cart.position.z;
    const left = Math.abs(ev.bx - cart.position.x);
    const lq = Math.round(left);
    if (lq !== ev.objKey) {
      ev.objKey = lq;
      ev.obj = `Hit the cart to slow it down! ${lq}m to the market`;
    }
    if (left < 0.5) {
      s.fx.burst(cart.position.x, 1, cart.position.z, 30, 9, 0.9, 0.35, 0xffb020, false, 12, 4);
      s.shake.add(0.3);
      return -1;
    }
    return 0;
  }

  /** A moving prop shoves the hero aside (and hurts a little). */
  _bump(p, dt) {
    const s = this.s;
    const hp = s.ctrl.pos;
    const dx = hp.x - p.position.x, dz = hp.z - p.position.z;
    const R = p.radius + 0.5;
    if (dx * dx + dz * dz > R * R || hp.y - p.position.y > p.height || p.speed < 3) return;
    this._bumpT = (this._bumpT || 0) - dt;
    if (this._bumpT > 0) return;
    this._bumpT = 1.2;
    const d = Math.hypot(dx, dz) || 1;
    s.ctrl.vel.x += (dx / d) * 9;
    s.ctrl.vel.z += (dz / d) * 9;
    s.ctrl.vel.y = Math.max(s.ctrl.vel.y, 5);
    s._hurt(5);
  }

  // ------------------------------------------------------------------ car chase: the getaway car loops the block
  _setup_chase(ev) {
    const s = this.s;
    const world = s.arena.world;
    const hp = s.ctrl.pos;
    const ci = Math.round((hp.x + CITY_HALF) / BLOCK), cj = Math.round((hp.z + CITY_HALF) / BLOCK);
    for (let tries = 0; tries < 30; tries++) {
      const i0 = ci + ((Math.random() * 5) | 0) - 3, j0 = cj + ((Math.random() * 5) | 0) - 3;
      const w = 2, h = 1 + ((Math.random() * 2) | 0);
      const xs = [line(i0), line(i0 + w)], zs = [line(j0), line(j0 + h)];
      // keep right of the centre line, clockwise loop
      const path = [xs[0] + 3, zs[0] + 3, xs[1] - 3, zs[0] + 3, xs[1] - 3, zs[1] - 3, xs[0] + 3, zs[1] - 3];
      let ok = true;
      for (let k = 0; k < 4 && ok; k++) {
        const ax = path[k * 2], az = path[k * 2 + 1], bx = path[((k + 1) % 4) * 2], bz = path[((k + 1) % 4) * 2 + 1];
        if (districtAt(ax, az) !== 'downtown' && districtAt(ax, az) !== districtAt(hp.x, hp.z)) ok = false;
        if (Math.abs(ax) > CITY_HALF - 16 || Math.abs(az) > CITY_HALF - 16 || ax < SEA_EDGE + 10) ok = false;
        if (!ok) break;
        if (world.groundHeight(ax, az, 0.5, 3) > 1) ok = false;
        const L = Math.hypot(bx - ax, bz - az);
        if (world.raycast(ax, 0.9, az, (bx - ax) / L, 0, (bz - az) / L, L, 1.1, 0) < L) ok = false;
      }
      if (!ok) continue;
      ev.path = path;
      ev.seg = 0;
      ev.u = 0;
      const car = this._prop('car', { hp: 150 + this.threat * 20, r: 1.7, h: 1.6 });
      car.position.set(path[0], 0, path[1]);
      car.setColors(pick([0x24222b, 0x5c1f1f, 0x3a3f4a]), 0xffffff);
      car.speed = 15;
      ev.props.push(car);
      ev.x = path[0]; ev.z = path[1]; ev.y = 0;
      ev.failText = 'The getaway car escaped!';
      return true;
    }
    return false;
  }

  _step_chase(ev, dt) {
    const s = this.s;
    const car = ev.props[0];
    if (!car.alive) return 1;
    const P = ev.path;
    const k = ev.seg, n = (k + 1) % 4;
    const ax = P[k * 2], az = P[k * 2 + 1], bx = P[n * 2], bz = P[n * 2 + 1];
    const L = Math.hypot(bx - ax, bz - az);
    const want = 11 + 7 * (car.hp / car.maxHp);
    car.speed += (want - car.speed) * Math.min(1, dt * 1.5);
    ev.u += (car.speed * dt) / L;
    if (ev.u >= 1) {
      ev.u -= 1;
      ev.seg = n;
      s.combat.popups.word(bx, 2.4, bz, 'SKRRT!', '#ffffff');
    }
    const u = Math.min(1, ev.u);
    car.position.x = ax + (bx - ax) * u;
    car.position.z = az + (bz - az) * u;
    car.position.y = 0;
    car.heading = Math.atan2(bx - ax, -(bz - az));
    car.shake = 1 - car.hp / car.maxHp;
    this._bump(car, dt);
    // smoking when hurt
    if (car.hp < car.maxHp * 0.5 && Math.random() < dt * 10) s.fx.particle(car.position.x, 1.4, car.position.z, (Math.random() - 0.5), 2, (Math.random() - 0.5), 1.2, 0.5, 1.2, 0x5a5560, false, 0.6, -1);
    if (Math.random() < dt * 0.5) s.combat.popups.word(car.position.x, 2.5, car.position.z, pick(['GO GO GO!', 'FLOOR IT!', 'HONK!']), '#ff8a3a');
    this.mx = car.position.x; this.my = 0; this.mz = car.position.z;
    const pc = Math.round((car.hp / car.maxHp) * 100);
    if (pc !== ev.objKey) {
      ev.objKey = pc;
      ev.obj = `Getaway car ${pc}%`;
    }
    return 0;
  }

  _finish_chase(ev, result) {
    const s = this.s;
    const car = ev.props[0];
    const p = car.position;
    if (result > 0) {
      // the car becomes a real wreck that tumbles over; the robbers bail out
      const r = s.dynamics.place('car', p.x, 0.76, p.z, car.heading, 0x3a3f4a);
      if (r) {
        const fx = Math.sin(car.heading) * car.speed, fz = -Math.cos(car.heading) * car.speed;
        s.dynamics.launch(r, fx * 0.6, 7, fz * 0.6);
      }
      s.fx.burst(p.x, 1, p.z, 30, 10, 0.7, 0.4, 0xffb020, true);
      s.combat.popups.word(p.x, 3, p.z, 'BUSTED!', '#ffd23f', true);
      s.shake.add(0.35);
    }
  }

  // ------------------------------------------------------------------ fire: people trapped on a burning roof
  _setup_fire(ev) {
    const s = this.s;
    if (!this._roof('heights', 24, 160, ev)) return false;
    const world = s.arena.world;
    const offs = [[2.6, 1.8], [-2.4, 2.2], [0.4, -2.8]];
    for (let i = 0; i < 3; i++) {
      const x = ev.x + offs[i][0], z = ev.z + offs[i][1];
      const gy = world.groundHeight(x, z, 0.2, ev.y + 1);
      if (Math.abs(gy - ev.y) > 0.4) continue;
      ev.civs.push(s.civilians.trap(x, gy, z, Math.random() * 6));
    }
    if (ev.civs.length === 0) return false;
    ev.total = ev.civs.length;
    ev.saved = 0;
    ev.failText = 'The fire crew had to step in!';
    return true;
  }

  _step_fire(ev, dt) {
    const s = this.s;
    const hp = s.ctrl.pos;
    // rescue: reach someone
    for (let i = ev.civs.length - 1; i >= 0; i--) {
      const c = ev.civs[i];
      const dx = c.position.x - hp.x, dz = c.position.z - hp.z, dy = c.position.y - hp.y;
      if (dx * dx + dz * dz < 2.6 * 2.6 && Math.abs(dy) < 2.6) {
        s.combat.popups.word(c.position.x, c.position.y + 2.4, c.position.z, 'SAVED!', '#7cff6a', true);
        s.civilians.release(c, true);
        ev.civs[i] = ev.civs[ev.civs.length - 1];
        ev.civs.pop();
        ev.saved++;
      }
    }
    if (ev.civs.length === 0) return 1;
    // marker on the nearest person still waiting
    let bd = 1e12;
    for (const c of ev.civs) {
      const dx = c.position.x - hp.x, dz = c.position.z - hp.z;
      const d = dx * dx + dz * dz + (c.position.y - hp.y) ** 2;
      if (d < bd) {
        bd = d;
        this.mx = c.position.x; this.my = c.position.y; this.mz = c.position.z;
      }
    }
    ev.k -= dt;
    if (ev.k <= 0) {
      ev.k = 2.2;
      const c = ev.civs[(Math.random() * ev.civs.length) | 0];
      s.combat.popups.word(c.position.x, c.position.y + 2.3, c.position.z, pick(['HELP!', 'UP HERE!', 'HURRY!']), '#ffffff', true);
    }
    this._flames(ev, dt);
    if (ev.saved !== ev.objKey) {
      ev.objKey = ev.saved;
      ev.obj = `Reach the people on the roof: ${ev.saved}/${ev.total} saved`;
    }
    return 0;
  }

  // ------------------------------------------------------------------ elite squad
  _setup_squad(ev) {
    if (!this._streetSpot(null, 45, 130, ev)) return false;
    ev.failText = 'The squad finished their job and vanished!';
    return this._gang(ev, TYPES.squad.gang, ev.x, ev.z);
  }

  _step_squad(ev) {
    return this._gangStep(ev, 'Elite squad');
  }

  // ------------------------------------------------------------------ bomb scare
  /** Is any hero (me, or a friend in co-op) within r of here? */
  _heroNear(x, y, z, r) {
    const s = this.s, p = s.ctrl.pos;
    if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r && Math.abs(p.y - y) < 4) return true;
    if (s.net) {
      for (const q of s.net.players) {
        const c = q?.rp?.ctrl?.pos;
        if (c && (c.x - x) ** 2 + (c.z - z) ** 2 < r * r && Math.abs(c.y - y) < 4) return true;
      }
    }
    return false;
  }

  _setup_bombs(ev) {
    const at = {};
    for (let i = 0, tries = 0; i < 4 && tries < 30; tries++) {
      if (!this._streetSpot(null, 25 + i * 14, 70 + i * 26, at)) continue;
      if (ev.props.some((q) => Math.hypot(q.position.x - at.x, q.position.z - at.z) < 28)) continue;
      const p = this._prop('bomb', { hp: 1, r: 0.6, h: 1.2, hittable: false });
      p.position.set(at.x, at.y + 0.35, at.z);
      p.body.scale.setScalar(2.4);
      p.setColors(0x2b2f3a, 0xff3b30);
      ev.props.push(p);
      i++;
    }
    if (ev.props.length < 3) return false;
    const q = ev.props[0].position;
    ev.x = q.x; ev.y = q.y; ev.z = q.z;
    ev.n = ev.props.length;
    ev.failText = 'BOOM! Too late!';
    return true;
  }

  _step_bombs(ev, dt) {
    const s = this.s, hp = s.ctrl.pos;
    // the beeping gets faster as time runs out
    ev.k -= dt;
    const beep = ev.k <= 0;
    if (beep) ev.k = Math.max(0.15, ev.left / ev.limit);
    let bd = 1e12;
    for (const p of ev.props) {
      if (!p.alive) continue;
      const q = p.position;
      if (this._heroNear(q.x, q.y, q.z, 2.8)) {
        p.alive = false;
        p.on = false; // gone
        ev.n--;
        s.combat.popups.word(q.x, q.y + 2, q.z, 'SNIP!', '#7cff6a', true);
        s.fx.burst(q.x, q.y + 0.6, q.z, 16, 7, 0.5, 0.18, 0x7cff6a, true);
        s.fx.ring(q.x, q.y + 0.2, q.z, 0.4, 3, 0.4, 0x7cff6a, 1.4, 3);
        sfx('pickup', q.x, q.y, q.z);
        continue;
      }
      if (beep) {
        s.fx.ring(q.x, q.y + 0.2, q.z, 0.4, 2.2, 0.25, 0xff3b30, 1.2, 3);
        s.fx.particle(q.x, q.y + 1.5, q.z, 0, 1, 0, 0.25, 0.35, 0.1, 0xff3b30, true);
      }
      const d = (q.x - hp.x) ** 2 + (q.z - hp.z) ** 2;
      if (d < bd) { bd = d; this.mx = q.x; this.my = q.y; this.mz = q.z; }
    }
    if (beep && bd < 60 * 60) sfx('tick', this.mx, this.my, this.mz);
    if (ev.n !== ev.objKey) {
      ev.objKey = ev.n;
      ev.obj = `Bombs left: ${ev.n}`;
    }
    return ev.n === 0 ? 1 : 0;
  }

  _finish_bombs(ev, result) {
    if (result >= 0) return;
    const s = this.s;
    for (const p of ev.props) {
      if (!p.alive) continue;
      const q = p.position;
      s.fx.burst(q.x, q.y + 1, q.z, 40, 16, 0.8, 0.5, 0xff8a2a, true, 8, 6);
      s.fx.ring(q.x, q.y + 0.3, q.z, 1, 12, 0.5, 0xffb020, 2, 3);
      s.combat.area(q.x, q.y + 1, q.z, 7, 60);
      sfx('boom', q.x, q.y, q.z);
    }
    s.shake.add(0.4);
  }

  // ------------------------------------------------------------------ meteor shower (single player)
  _setup_meteors(ev) {
    if (this.s.net || !this._streetSpot(null, 25, 90, ev)) return false;
    ev.stars = []; // { x, y, z, on }
    ev.got = 0;
    ev.hitT = 0;
    ev.failText = 'The fragments burned out!';
    return true;
  }

  _step_meteors(ev, dt) {
    const s = this.s, hp = s.ctrl.pos, fx = s.fx;
    const d = Math.hypot(hp.x - ev.x, hp.z - ev.z);
    // rocks fall round the hero while they're in the area
    ev.k -= dt;
    if (ev.k <= 0 && d < 55 && ev.stars.length < 6 + ev.got) {
      ev.k = rnd(0.45, 0.8);
      const lead = Math.random() < 0.45;
      const x = lead ? hp.x + s.ctrl.vel.x * 0.9 : ev.x + rnd(-28, 28), z = lead ? hp.z + s.ctrl.vel.z * 0.9 : ev.z + rnd(-28, 28);
      const y = s.arena.world.groundHeight(x, z, 0.3, 6);
      if (y > -0.5 && s.missions.kit.tele(x, y, z, 2.8, 1.15, this, 0, 14)) {
        fx.projectile(PROJ_ROCK, x + 14, y + 46, z - 8, -14 / 1.15, -46 / 1.15, 8 / 1.15, 1.1, 0xff8a3a, 1.15, { spin: 5, trail: 2, hitWorld: false });
      }
    }
    // star fragments: run through them
    let bd = 1e12;
    for (const st of ev.stars) {
      if (!st.on) continue;
      if (Math.random() < dt * 14) fx.particle(st.x + rnd(-0.4, 0.4), st.y + rnd(0.2, 1.4), st.z + rnd(-0.4, 0.4), 0, 1.5, 0, 0.6, 0.3, 0.05, 0xffe27a, true);
      const q = (st.x - hp.x) ** 2 + (st.z - hp.z) ** 2;
      if (q < 2.6 * 2.6 && Math.abs(st.y - hp.y) < 4) {
        st.on = false;
        ev.got++;
        fx.burst(st.x, st.y + 1, st.z, 18, 8, 0.6, 0.2, 0xffe27a, true);
        s.combat.popups.word(st.x, st.y + 2.2, st.z, `${ev.got}/5`, '#ffe27a', true);
        sfx('shard', st.x, st.y, st.z);
      } else if (q < bd) { bd = q; this.mx = st.x; this.my = st.y; this.mz = st.z; }
    }
    if (bd === 1e12) { this.mx = ev.x; this.my = ev.y; this.mz = ev.z; }
    if (ev.got !== ev.objKey) {
      ev.objKey = ev.got;
      ev.obj = `Star fragments: ${ev.got}/5`;
    }
    return ev.got >= 5 ? 1 : 0;
  }

  /** A meteor lands (called by the floor circle). */
  onTele(tag, t) {
    const s = this.s, ev = this.ev;
    s.fx.burst(t.x, t.y + 0.4, t.z, 26, 13, 0.6, 0.35, 0xff8a3a, true, 10, 5);
    s.fx.ring(t.x, t.y + 0.1, t.z, 0.5, 5, 0.35, 0xffb020, 1.6, 3);
    s.shake.add(0.12);
    sfx('whump', t.x, t.y, t.z);
    const hp = s.ctrl.pos;
    if ((hp.x - t.x) ** 2 + (hp.z - t.z) ** 2 < t.r * t.r && Math.abs(hp.y - t.y) < 2.5) s.hero.takeDamage(t.dmg, t.x, t.z, 9, null);
    if (ev?.type === 'meteors' && ev.stars.length < 12 && Math.random() < 0.5) ev.stars.push({ x: t.x, y: t.y, z: t.z, on: true });
  }

  _finish_meteors() {
    this.s.missions.kit.clear();
  }

  /** Flames up the walls and round the roof edge, smoke above. Only when near enough to see. */
  _flames(ev, dt) {
    const s = this.s;
    const hp = s.ctrl.pos;
    const dx = ev.x - hp.x, dz = ev.z - hp.z;
    if (dx * dx + dz * dz > 300 * 300) return;
    const fx = s.fx;
    this._fireK += dt * 70;
    while (this._fireK >= 1) {
      this._fireK -= 1;
      // a point on the building's outline, on the roof edge or up a wall
      const side = (Math.random() * 4) | 0;
      const u = Math.random();
      let x = side < 2 ? ev.bx0 + (ev.bx1 - ev.bx0) * u : side === 2 ? ev.bx0 - 0.3 : ev.bx1 + 0.3;
      let z = side >= 2 ? ev.bz0 + (ev.bz1 - ev.bz0) * u : side === 0 ? ev.bz0 - 0.3 : ev.bz1 + 0.3;
      const y = Math.random() < 0.5 ? ev.y + 0.3 : ev.y - Math.random() * Math.min(30, ev.y - 2);
      fx.particle(x, y, z, (Math.random() - 0.5) * 1.2, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 0.4, 0.9, 0.2, Math.random() < 0.5 ? 0xff6a1a : 0xffb020, true, 0.5, -2);
      // smoke rises from the edges, well clear of the people on the roof
      if (Math.random() < 0.12) fx.particle(x, ev.y + 3, z, (Math.random() - 0.5) * 1.5, 5, (Math.random() - 0.5) * 1.5, 2.4, 0.5, 1.7, 0x6a6570, false, 0.3, -2);
    }
  }

  // ------------------------------------------------------------------ ride: Ferris wheel spinning too fast
  _setup_ride(ev) {
    const s = this.s;
    const f = PLACES.ferrisWheel;
    const spots = [[-13, 10], [13, 10], [0, -11]];
    for (let i = 0; i < 3; i++) {
      const x = f.x + spots[i][0], z = f.z + spots[i][1];
      const p = this._prop('panel', { hp: 45 + this.threat * 8, r: 0.7, h: 1.6 });
      p.position.set(x, s.arena.world.groundHeight(x, z, 0.3, 3), z);
      p.heading = Math.atan2(f.x - x, -(f.z - z)) + Math.PI;
      p.setColors(0xff7ac8, 0xffd23f);
      ev.props.push(p);
    }
    ev.x = f.x; ev.z = f.z; ev.y = 0;
    ev.failText = 'The ride had to be shut down!';
    return true;
  }

  _step_ride(ev, dt) {
    const s = this.s;
    let n = 0;
    for (const p of ev.props) {
      if (p.alive) n++;
      else if (p.shake === 0) {
        p.shake = 1; // just broken
        s.fx.burst(p.position.x, 1.2, p.position.z, 16, 6, 0.5, 0.2, 0x63e6ff, true);
        s.combat.popups.word(p.position.x, 2.4, p.position.z, 'FZZT!', '#63e6ff', true);
      }
      if (!p.alive && Math.random() < dt * 4) s.fx.particle(p.position.x, 1.4, p.position.z, (Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2, 0.3, 0.12, 0.05, 0x9ad8ff, true, 0, 9);
    }
    // the wheel speeds up until the boxes are broken, then winds down
    const want = n === 0 ? 1 : 2 + 5 * Math.min(1, ev.t / 6) + (3 - n);
    FERRIS.mul += (want - FERRIS.mul) * Math.min(1, dt * 0.8);
    ev.k -= dt;
    if (ev.k <= 0 && n > 0) {
      ev.k = 1.6;
      const f = PLACES.ferrisWheel;
      const a = Math.random() * Math.PI * 2;
      s.combat.popups.word(f.x + Math.cos(a) * 22, 29 + Math.sin(a) * 22, f.z, pick(['WHEEEE!', 'TOO FAST!', 'AAAH!', 'HELP!']), '#ffffff', true);
    }
    // marker: nearest unbroken box
    const hp = s.ctrl.pos;
    let bd = 1e12;
    for (const p of ev.props) {
      if (!p.alive) continue;
      const dx = p.position.x - hp.x, dz = p.position.z - hp.z;
      if (dx * dx + dz * dz < bd) {
        bd = dx * dx + dz * dz;
        this.mx = p.position.x; this.my = p.position.y; this.mz = p.position.z;
      }
    }
    if (n !== ev.objKey) {
      ev.objKey = n;
      ev.obj = `Control boxes left: ${n}`;
    }
    if (n === 0) return 1;
    return 0;
  }

  _finish_ride(ev, result) {
    if (result < 0) {
      FERRIS.mul = 0; // shut down for a while
      this._rideOffT = 25;
    } else FERRIS.mul = Math.min(FERRIS.mul, 2.5);
  }

  // ------------------------------------------------------------------ drawing
  render(dt, camera, frustum) {
    const s = this.s;
    // the Ferris wheel coasts back to normal after a ride event
    if (!this.ev && FERRIS.mul !== 1 && dt > 0) {
      if (this._rideOffT > 0) this._rideOffT -= dt;
      else FERRIS.mul += (1 - FERRIS.mul) * Math.min(1, dt * 0.5);
      if (Math.abs(FERRIS.mul - 1) < 0.01) FERRIS.mul = 1;
    }
    // props into the instanced crowd
    const crowd = s.crowd;
    const cp = camera.position;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (!p.on) continue;
      const dx = p.position.x - cp.x, dz = p.position.z - cp.z;
      if (dx * dx + dz * dz > 200 * 200) continue;
      _sph.center.set(p.position.x, p.position.y + 1, p.position.z);
      _sph.radius = p.radius + 2;
      if (!frustum.intersectsSphere(_sph)) continue;
      p.pose(dt);
      p.object.updateMatrixWorld(true);
      const parts = p.parts;
      for (let j = 0; j < parts.length; j++) crowd.batches[parts[j][1]].push(parts[j][0].matrixWorld, p);
    }
    const hud = s.hud;
    if (hud) hud.setThreat(this.threat);
    const ev = this.ev;
    if (!ev) return;
    this.point(camera);
    hud?.setEventState(ev.obj, ev.limit > 0 ? Math.max(0, ev.left / ev.limit) : -1);
  }

  /** The beam, the diamond and the on-screen pin over (mx, my, mz). */
  point(camera) {
    const s = this.s, hud = s.hud;
    // 3D beacon over the objective: fades out as the hero gets close
    const hp = s.ctrl.pos;
    const dx = this.mx - hp.x, dz = this.mz - hp.z;
    const dist = Math.sqrt(dx * dx + dz * dz + (this.my - hp.y) * (this.my - hp.y));
    this.marker.position.set(this.mx, this.my, this.mz);
    this.diamond.position.y = 5 + Math.sin(this.time * 3) * 0.4;
    this.diamond.rotation.y = this.time * 2.5;
    const near = Math.min(1, Math.max(0, (dist - 12) / 40));
    this.beamMat.opacity = 0.3 * near;
    this.beam.visible = near > 0.02;
    this.diamond.visible = dist > 18; // close up the on-screen pin is enough
    this.beam.scale.x = this.beam.scale.z = 1 + dist / 120;
    this.diamond.scale.setScalar(1 + dist / 90);
    if (!hud) return;
    // on-screen waypoint (clamped to the screen edges when off-screen or behind)
    const W = s.gr.width, H = s.gr.height;
    _p.set(this.mx, this.my + 3.5, this.mz).project(camera);
    let sx = (_p.x * 0.5 + 0.5) * W, sy = (-_p.y * 0.5 + 0.5) * H;
    const behind = _p.z > 1;
    const m = 60;
    let edge = behind || sx < m || sx > W - m || sy < m + 30 || sy > H - m;
    const bottom = H * 0.62; // edge pins stay above the touch buttons
    if (behind) {
      sx = W - sx;
      sy = bottom;
    }
    if (edge) {
      sx = Math.min(W - m, Math.max(m, sx));
      sy = Math.min(bottom, Math.max(m + 30, sy));
    }
    hud.setMarker(dist > 6, sx, sy, dist, edge);
  }
}

const NO_OPTS = {};
