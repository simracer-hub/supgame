// Eclipse's UMBRA: his shadow powers and the army that lives in his shadow.
//
// A button for each power type (powerTypes.js) switches what the rest of his buttons are. SHADOW is this one:
//   ARISE     enemies knocked out nearby get back up as his shadow soldiers (saved between games)
//   ARMY      calls the army out of his shadow, or back into it
//   ORDER     GUARD him, HUNT everything around, or HOLD this spot
//   SWAP      trades places with the soldier he is looking at
//   SPIKES    a line of shadow spikes tears along the ground
//   GRASP     giant shadow hands grab everyone where he aims
//   SHADE     he melts into a moving shadow nobody can see, and bursts back out
//   GLOAM     a giant made of shadow climbs out of the ground
//   TOTALITY  day turns to night: the army is stronger, everyone else is slow and grabbed at
// The other types (voidcraft.js, ruincraft.js) are looked after from here too: this.sets.
//
// A soldier is an ordinary Enemy (same body, same fighting style) painted black and pointed at
// Eclipse's foes instead of at him, so everything they can do, his army can do. They move even
// while he has time frozen. In multiplayer each Eclipse runs their own army; everyone else is
// sent where the soldiers are (see remote()) and only draws them.
import {
  InstancedMesh, Mesh, ConeGeometry, CircleGeometry, RingGeometry, SphereGeometry, MeshBasicMaterial, MeshToonMaterial,
  Matrix4, Vector3, Quaternion, Euler, Sphere, DynamicDrawUsage, DoubleSide, AdditiveBlending,
} from 'three';
import { Enemy } from '../combat/enemies/enemy.js';
import { KINDS } from '../combat/enemies/kinds.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { box, cap, sph } from '../heroes/parts.js';
import { toonRamp } from '../renderer/textures.js';
import { ICONS } from '../input/icons.js';
import { consume, input } from '../input/inputState.js';
import { sfx } from '../audio/audio.js';
import { toast } from '../ui/dom.js';
import { damp } from '../core/math.js';
import { emit } from '../core/events.js';
import { T_BACK } from './timeline.js';
import { tune, ENDLESS } from '../heroes/eclipseTune.js';
import { Voidcraft } from './voidcraft.js';
import { Adapt } from './adapt.js';
import { Ruincraft } from './ruincraft.js';
import { Titan, TITAN_PAGE, TITAN_LOOK } from './titan.js';
import { POWER_TYPES, SHADOW_PAGE, typeOf } from './powerTypes.js';
import { encAngle8, decAngle8, PKT_SHADES } from '../net/codec.js';

const KEY = 'nvp.umbra.v1';
const PURPLE = 0x8a3cff, VIOLET = 0xb07bff, GOLD = 0xffc533, INK = 0x0b0714;
const KIND_LIST = Object.keys(KINDS);
// There is no limit to his army. This is how many stand on the street at once, so the game stays
// smooth; the rest wait in his shadow and step up the moment one is knocked apart.
const FIELD = { low: 24, medium: 36, high: 50 };
const NAMED = 300; // raised soldiers remembered one by one (the strongest); any more are just counted
const REFORM = 3, STEP_UP = 0.7; // seconds until a beaten soldier is back; until a waiting one takes its place
const RANKS = [0, 3, 10, 25]; // foes beaten to reach each rank
const RANK_HEX = [0, 0x8a3cff, 0xd8dcf0, 0xffc533];
const RANK_POW = [4, 5.2, 6.6, 8];
const GUARD = 0, HUNT = 1, HOLD = 2;
const ORDERS = ['GUARD', 'HUNT', 'HOLD'];
const ORDER_SAY = ['Army: guard me', 'Army: hunt them down', 'Army: hold this spot'];
const ORDER_R = [34, 70, 30];
// his own two guards: always with him, never have to be raised
const GUARDS = [{ kind: 'ninja', name: 'DUSK' }, { kind: 'brute', name: 'NOCTURNE' }];
// when he asks for a set number (Stat control): these make it up until he has raised enough of his own
const RECRUITS = ['grunt', 'gunner', 'ninja', 'grunt', 'brute', 'gunner', 'grunt', 'captain'];
const TITAN = 'GLOAM', TITAN_LIFE = 28, TITAN_SIZE = 2.7;
const DOMAIN_R = 38, DOMAIN_LIFE = 15;
const WALL = 0.7; // TOTALITY's wall: how near its edge anyone can get
const SOUL_LIFE = 25, SOUL_R = 28;
const S_IN = 0, S_RISE = 1, S_UP = 2, S_SINK = 3, S_DOWN = 4; // in his shadow, rising, out, sinking, re-forming
const SEND = 0.1, GHOST_LOST = 1.5;

const SPIKE_HIT = Object.freeze({ kb: 3, up: 10, pop: 'SPIKED!' });
const GRASP_HIT = Object.freeze({ kb: 0, up: 0, stun: 3.2, pop: 'GRABBED!' });
const CRUSH_HIT = Object.freeze({ kb: 2, up: 7, noStop: true });
const DARK_HIT = Object.freeze({ kb: 0, up: 0, slow: 0.4, slowT: 1.6, noStop: true, army: true, noBld: true });
const BURST_HIT = Object.freeze({ kb: 10, up: 6, pop: 'BOO!' });

const _m = new Matrix4(), _p = new Vector3(), _q = new Quaternion(), _s = new Vector3(), _e = new Euler();
const _pt = new Vector3(), _sphere = new Sphere();
const STILL = { x: 0, y: 0, z: 0 };

// ------------------------------------------------------------------ soldiers
const shadeKinds = {};
const INK_PAL = [0.05, 0.02, 0.13, 0.02, 0.01, 0.06, 0.08, 0.03, 0.2]; // jacket, trousers, skin (then darkened)
const EYES = { pal: new Float32Array([1, 0.62, 0.1, 0, 0, 0, 0, 0, 0]), fxFlash: 0.25, fxGlow: 0.35 };
/** The same fighter, quicker and braver. */
function shadeKind(id) {
  if (shadeKinds[id]) return shadeKinds[id];
  const k = KINDS[id];
  return (shadeKinds[id] = {
    ...k, flee: 0, guard: false, evade: 0, sight: 80,
    speed: Math.max(5.5, k.speed * 1.45), windup: k.windup * 0.65, cool: [k.cool[0] * 0.5, k.cool[1] * 0.5], shotHex: PURPLE,
  });
}

class Shade extends Enemy {
  constructor(kindId) {
    super(kindId);
    this.kind = shadeKind(kindId);
    this.rec = null; // its line in the saved roster
    this.state = S_IN;
    this.t = 0;
    this.foe = null;
    this.titan = false;
    this.slot = 0;
    this.lookT = 0;
    this.lostT = 0;
    this.lashT = 0;
    this.hit = { army: true, shade: this, kb: 3, up: 1.2, noStop: true, noBld: true };
    // what this soldier's attacks see: its foe, shaped like a hero
    this.mark = { ctrl: { pos: this.position, vel: STILL, heading: 0 }, ko: 0, rig: { cloaked: false }, takeDamage: (d, x, z, kb) => this._land(d, x, z, kb) };
    // what the enemies see: this soldier, shaped like a hero
    this.bait = { ctrl: { pos: this.position, vel: this.vel, heading: 0 }, ko: 0, rig: { cloaked: false }, eyeHeight: 1.7, takeDamage: (d) => this._hurt(d) };
    this.army = null;
    if (!this.kind.flying) {
      this.eyes = this._node(this.head, 0, 0, 0);
      this.parts.push([this.eyes, 'eyes', EYES]);
    }
    // copies of another player's soldiers
    this.tx = this.ty = this.tz = this.th = 0;
    this.seen = 0;
  }

  /** Out of the ground at (x, y, z). */
  rise(x, y, z, heading, rank, titan = false) {
    this.spawn(x, y, z, heading, null);
    this.titan = titan;
    this.called = true; // (captains don't shout for backup)
    this.setRank(rank);
    this.hp = this.maxHp;
    this.state = S_RISE;
    this.t = 0;
    this.foe = null;
    this.lookT = Math.random() * 0.4;
    this.lostT = 0;
    this.aggro = false;
    this.bait.eyeHeight = this.height;
    this.body.position.y = -2.1;
    if (this.kind.flying) this.position.y = y + 1.5;
  }

  setRank(r) {
    this.rank = r;
    this.maxHp = this.kind.hp;
    if (r > 0 || this.titan) {
      this.setElite(1); // (borrows the crown)
      this._crownHex(this.titan ? GOLD : RANK_HEX[r]);
    } else this.setElite(0);
    this.maxHp = this.kind.hp * (2 + r) * (this.titan ? 6 : 1);
    this.spd = 1 + r * 0.08;
    this.pow = RANK_POW[r];
    this.resize(this.titan ? TITAN_SIZE : 1 + r * 0.07);
  }

  _crownHex(hex) {
    const p = this.crownSelf.pal;
    p[0] = ((hex >> 16) & 255) / 255; p[1] = ((hex >> 8) & 255) / 255; p[2] = (hex & 255) / 255;
  }

  setPalette(seed) {
    this.palSeed = seed;
    this.pal.set(INK_PAL);
  }

  _eliteStep() {} // the crown is only a badge of rank

  /** The giant's fists don't miss. */
  _strikeHero(ctx, hero, dmg, reach, kb) {
    if (!this.titan) return super._strikeHero(ctx, hero, dmg, reach, kb);
    const p = this.position, q = hero.ctrl.pos;
    if (Math.hypot(q.x - p.x, q.z - p.z) < 10 && Math.abs(q.y - p.y) < 9) this._land(dmg * this.pow, p.x, p.z, kb);
  }

  /** One of its blows landed. */
  _land(d, x, z, kb) {
    const f = this.foe;
    if (!f || !f.alive) return false;
    this.hit.kb = Math.min(7, kb * 0.5);
    const cb = this.army.s.combat;
    if (this.titan) {
      const q = f.position;
      cb.fx.ring(q.x, q.y + 0.2, q.z, 0.5, 6.5, 0.4, PURPLE, 2, 3);
      this.army.erupt(q.x, q.y, q.z, 5, 3);
      this.army.s.shake.add(0.25);
      return cb.hitSphere(q.x, q.y + 0.8, q.z, 5, d, this.hit) > 0;
    }
    return cb.damage(f, d, this.hit, x, z);
  }

  /** Combat says how much of a foe this hit took off (1 = a whole one). */
  earned(frac) {
    const r = this.rec;
    if (!r) return;
    r.xp += Math.min(1, frac);
    if (this.rank < 3 && r.xp >= RANKS[this.rank + 1]) this.army.promote(this);
  }

  _hurt(d) {
    if (this.state !== S_UP) return false;
    this.hp -= d;
    this.flashT = 0.07;
    if (this.hp <= 0) this.fall();
    return true;
  }

  /** Knocked apart: a puff of shadow, and Eclipse's shadow puts it back together. */
  fall() {
    const p = this.position;
    this.army.smoke(p.x, p.y + this.height * 0.5, p.z, 18);
    this._endAction();
    this._dropBeam();
    this.state = S_DOWN;
    this.t = this.titan ? 1e9 : this.army.reserve ? STEP_UP : REFORM; // (or one of those waiting steps up)
  }

  /** (bombers knock themselves out) */
  knockOut() { this.fall(); }

  _dropBeam() {
    if (this.beam) this.army?.s.fx.endBeam(this.beam);
    this.beam = null;
  }

  sink() {
    if (this.state === S_IN || this.state === S_SINK) return;
    this._endAction();
    this._dropBeam();
    if (this.state === S_DOWN) this.state = S_IN;
    else { this.state = S_SINK; this.t = 0; }
  }

  /** Into one shadow, out of another. */
  step2(x, y, z) {
    const p = this.position;
    this.army.smoke(p.x, p.y + 0.8, p.z, 7);
    p.set(x, y + (this.kind.flying ? this.hoverY * 0.5 : 0), z);
    this.vel.set(0, 0, 0);
    this.body.position.y = -2.1;
    this.state = S_RISE;
    this.t = 0;
    this.lostT = 0;
  }

  think(dt, ctx) {
    const f = this.foe;
    if (f) {
      const k = this.kind, p = this.position, q = f.position;
      this.aggro = true;
      // someone up in the air or on a ledge: a lash of shadow instead of a fist
      const dy = q.y - p.y, d = Math.hypot(q.x - p.x, q.z - p.z);
      if (this.lashT > 0) this.lashT -= dt;
      if (Math.abs(dy) > 2.4 && d < 16 && (k.ai === 'melee' || k.ai === 'brute' || k.ai === 'pounce' || k.ai === 'bomber')) {
        if (this.lashT <= 0) {
          this.lashT = 1.1;
          this.army.s.fx.beam(p.x, p.y + this.height * 0.7, p.z, q.x, q.y + f.height * 0.5, q.z, 0.14, PURPLE, 0.25, 2.5);
          this._land(10 * this.pow, p.x, p.z, 3);
          this.heading = Math.atan2(q.x - p.x, -(q.z - p.z));
        }
        this.clock += dt;
        if (d > 5) this._move(dt, ctx, (q.x - p.x) / d, (q.z - p.z) / d, k.speed);
        return;
      }
      super.think(dt, ctx);
      return;
    }
    this.clock += dt;
    this.ctxFx = ctx.combat.fx;
    this.ctxCombat = ctx.combat;
    this.ctxWorld = ctx.world;
    if (this.act) this._endAction();
    this._dropBeam();
    this.aggro = false;
    this.moveAmt = damp(this.moveAmt, 0, 6, dt);
    this.army.follow(this, dt, ctx);
  }

  pose(dt) {
    super.pose(dt);
    this.fxFlash = this.flashT > 0 ? 0.8 : -0.86; // below zero: a shadow (see crowd.js)
    this.fxGlow = 0;
  }
}

// ------------------------------------------------------------------ props: spikes, hands, pools
class Props {
  constructor(scene, geo, mat, cap) {
    const m = (this.mesh = new InstancedMesh(geo, mat, cap));
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    scene.add(m);
    this.cap = cap;
    this.n = 0;
  }

  push(x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    if (this.n >= this.cap) return;
    _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    _m.toArray(this.mesh.instanceMatrix.array, this.n++ * 16);
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
    this.n = 0;
  }
}

function handGeo() {
  // a great clawed hand on a wrist, reaching up (1 = about 3 m tall)
  const p = new PartBuilder();
  p.add(cap(0.26, 1.5, 8), INK, { y: 0.7 });
  p.add(sph(0.42, 10, 8), INK, { y: 1.75, sz: 0.6 });
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.24;
    p.add(cap(0.09, 0.62, 6), INK, { x: x * 1.2, y: 2.3, rx: -0.15, rz: -x * 0.7 });
    p.add(cap(0.07, 0.5, 6), INK, { x: x * 1.75, y: 2.75, z: -0.24, rx: -0.95, rz: -x * 0.4 });
  }
  p.add(cap(0.1, 0.6, 6), INK, { x: 0.52, y: 1.95, z: -0.12, rz: -0.9, rx: -0.3 });
  p.add(box(0.05, 1.2, 0.05), 0x5a22b8, { y: 0.8, z: -0.26 });
  return p.build();
}

/** A dark dome with a black sun in it (his TOTALITY, or another player's). */
class Dome {
  constructor(scene) {
    const mk = (g, color, opacity, extra) => {
      const m = new Mesh(g, new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide, fog: false, toneMapped: false, ...extra }));
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    };
    this.dome = mk(new SphereGeometry(1, 36, 18), 0x0a0418, 0.5);
    this.dome.renderOrder = 4;
    this.rim = mk(new RingGeometry(0.965, 1, 64), PURPLE, 0.8, { blending: AdditiveBlending });
    this.rim.rotation.x = -Math.PI / 2;
    this.sun = mk(new CircleGeometry(1, 40), 0x000000, 1);
    this.sun.renderOrder = 6;
    this.halo = mk(new RingGeometry(0.97, 1.22, 48), GOLD, 0.95, { blending: AdditiveBlending });
    this.halo.renderOrder = 5;
    this.x = this.y = this.z = this.h = 0;
    this.k = 0;
    this.on = false;
    this.side = new Map(); // who is on which side of the wall: thing -> { in, x, y, z, uid }
  }

  /** Is this point inside? */
  has(x, y, z) {
    return (x - this.x) ** 2 + (y - this.y) ** 2 + (z - this.z) ** 2 < DOMAIN_R * DOMAIN_R;
  }

  at(x, y, z, h) {
    this.x = x; this.y = y; this.z = z; this.h = h;
    this.on = true;
  }

  show(v) {
    this.dome.visible = this.rim.visible = this.sun.visible = this.halo.visible = v;
  }

  render(dt, cam, t) {
    this.k = damp(this.k, this.on ? 1 : 0, this.on ? 5 : 7, dt);
    const v = this.k > 0.01;
    this.show(v);
    if (!v) return;
    const r = DOMAIN_R * this.k;
    this.dome.position.set(this.x, this.y - 1, this.z);
    this.dome.scale.setScalar(r);
    this.dome.material.opacity = 0.5 * this.k;
    this.rim.position.set(this.x, this.y + 0.12, this.z);
    this.rim.scale.setScalar(r);
    const sx = this.x + Math.sin(this.h) * 33, sz = this.z - Math.cos(this.h) * 33; // low enough to see over his shoulder
    this.sun.position.set(sx, this.y + 12.5, sz);
    this.halo.position.copy(this.sun.position);
    this.sun.quaternion.copy(cam.quaternion);
    this.halo.quaternion.copy(cam.quaternion);
    this.sun.scale.setScalar(3 * this.k);
    this.halo.scale.setScalar(3 * this.k * (1 + Math.sin(t * 2.2) * 0.03));
  }
}

// ------------------------------------------------------------------ the page of buttons
const PAGE = SHADOW_PAGE;
const PAGE_KEYS = Object.keys(PAGE);
/** Power -> what VOID calls it (void/lines.js). */
const REMARK = {
  toggleArmy: 'army', shade: 'shade', callTitan: 'titan', totality: 'totality', faraway: 'far', sink: 'sink', corona: 'corona', starwell: 'starwell',
  pyre: 'pyre', shrine: 'shrine', slice: 'cuts', split: 'cuts', carve: 'cuts', web: 'cuts',
};
const CD = { nova: 1, blast: 0.4, slam: 0.45, warp: 0.25, grip: 0.8, freeze: 0.4, slow: 0.15, fast: 0.4, rewind: 1 };

export class Shadows {
  constructor(session) {
    const s = (this.s = session);
    this.units = []; // every soldier with a body (his guards first, then the raised, then the giant)
    this.pool = {};
    this.out = false;
    this.hidden = false; // tucked away while he flies off at speed
    this.order = GUARD;
    this.post = new Vector3();
    this.focus = null; // who Eclipse hit last: everyone on them
    this.focusT = 0;
    this.time = 0;
    this.cd = {};
    for (const k of PAGE_KEYS) this.cd[k] = 0;
    this.type = 'first'; // which power type his buttons are
    this.souls = [];
    for (let i = 0; i < 24; i++) this.souls.push({ on: false, x: 0, y: 0, z: 0, t: 0, kind: '', elite: 0, e: null, uid: 0 });
    this.titan = null;
    this.titanT = 0;
    this.domT = 0; // seconds of TOTALITY left
    this.domK = 0;
    this.dome = new Dome(s.scene);
    this._wallT = -9;
    this.others = new Map(); // other players' armies: slot -> { units, dome, at }
    this.sendT = 0;
    this.quiet = 0;
    this._line = null; // the SPIKES tearing along right now
    this._soulsNear = 0;
    this._awayT = 0;
    this._own = false;
    // ---- spikes and hands: { t, x, y, z, s, a, wait, life, kind }
    this.props = [];
    for (let i = 0; i < 90; i++) this.props.push({ on: false, hand: false, x: 0, y: 0, z: 0, s: 1, a: 0, lean: 0, wait: 0, t: 0, life: 1, dmg: 0, who: null });
    const ramp = toonRamp(3);
    const sg = new ConeGeometry(0.42, 3.2, 5);
    sg.translate(0, 1.6, 0);
    this.spikes = new Props(s.scene, sg, new MeshToonMaterial({ color: 0x1b0f33, emissive: 0x4a16a8, emissiveIntensity: 0.55, gradientMap: ramp }), 80);
    this.hands = new Props(s.scene, handGeo(), new MeshToonMaterial({ color: 0xffffff, vertexColors: true, emissive: 0x3a1090, emissiveIntensity: 0.5, gradientMap: ramp }), 40);
    const pg = new CircleGeometry(1, 24);
    pg.rotateX(-Math.PI / 2);
    this.pools = new Props(s.scene, pg, new MeshBasicMaterial({ color: 0x07030f, transparent: true, opacity: 0.82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 64);
    // the soldiers' view of the fight: the same effects, but their shots hurt his foes
    const self = this;
    const fx = Object.create(s.fx);
    this._shot = { dmg: 0, splash: 0, hit: null, end: 0, trail: 0, intensity: 2.5, grav: 0, spin: 8 };
    fx.projectile = (kind, x, y, z, vx, vy, vz, size, hex, life, o) => {
      const q = self._shot;
      q.dmg = o.edmg || 0;
      q.splash = o.esplash || 0;
      q.hit = self._who.hit;
      q.end = o.end; q.trail = o.trail || 0; q.intensity = o.intensity ?? 2.5; q.grav = o.grav || 0; q.spin = o.spin ?? 8;
      q.hit.kb = 3;
      return s.fx.projectile(kind, x, y, z, vx, vy, vz, size, hex, life, q);
    };
    this._who = null;
    this.ctx = {
      world: s.arena.world, frozen: false, hero: null,
      combat: {
        fx, popups: s.combat.popups, tokens: { melee: 99, ranged: 99 }, director: { active: this.units, spawnGroup: () => 0 },
        takeToken: () => true, releaseToken() {}, enemySplash() {}, shake: null,
        hitSphere: (x, y, z, r, d) => s.combat.hitSphere(x, y, z, r, d, self._who.hit),
        area: (x, y, z, r, d) => s.combat.area(x, y, z, r, d, self._who.hit),
      },
    };
    this._heroes = [];
    this.roster = { g: [0, 0], r: [], m: 0 }; // knockouts of the two guards; the raised: { k: kind, xp }; how many more
    this._load();
    this.void = new Voidcraft(s, this);
    this.ruin = new Ruincraft(s, this);
    this.sets = { void: this.void, ruin: this.ruin };
    this._sets = Object.values(this.sets);
    this.big = new Titan(s, this); // (this.titan is GLOAM; this is him)
    this.adapt = new Adapt(s); // the ring on his back
  }

  // ------------------------------------------------------------------ saving
  _load() {
    try {
      if (new URLSearchParams(location.search).has('freshsave')) return;
      const o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!o) return;
      const num = (v) => Math.max(0, Math.min(9999, +v || 0));
      this.roster.g = [num(o.g?.[0]), num(o.g?.[1])];
      if (Array.isArray(o.r)) this.roster.r = o.r.filter((q) => q && Object.hasOwn(KINDS, q.k)).slice(0, NAMED).map((q) => ({ k: q.k, xp: num(q.xp) }));
      this.roster.m = Math.max(0, Math.floor(+o.m || 0));
    } catch { /* a broken save: start with just the guards */ }
  }

  save() {
    if (this.s.hero?.def.id !== 'eclipse') return;
    this._sort();
    try { localStorage.setItem(KEY, JSON.stringify(this.roster)); } catch { /* private browsing */ }
  }

  /** How many he has (not counting the giant): what he asked for in Stat control, or all he has raised. */
  get size() { return tune.soldiers === ENDLESS ? Infinity : tune.soldiers ?? GUARDS.length + this.roster.r.length + this.roster.m; }

  /** Are there more waiting in his shadow? */
  get reserve() { return this.size > this.field; }

  /** How many of them are on the street at once. */
  get field() { return Math.min(this.size, FIELD[this.s.gr.tier?.name] ?? FIELD.medium); }

  get sizeText() {
    const n = this.size;
    return n === Infinity ? '\u221e' : n < 10000 ? String(n) : n < 1e6 ? Math.floor(n / 1000) + 'K' : Math.floor(n / 1e6) + 'M';
  }

  // ------------------------------------------------------------------ calling them out
  _body(kind) {
    const l = this.pool[kind];
    const u = l && l.length ? l.pop() : new Shade(kind);
    u.army = this;
    return u;
  }

  _free(i) {
    const u = this.units[i];
    u._dropBeam();
    u.state = S_IN;
    u.foe = null;
    u.rec = null;
    (this.pool[u.kindId] || (this.pool[u.kindId] = [])).push(u);
    this.units.splice(i, 1);
  }

  _spot(u, out) {
    // a wedge on either side of him, clear of the camera; the giant further out
    const c = this.s.ctrl, n = u.slot, k = n >> 1;
    let back = u.titan ? -5 : (k % 3) * 1.7 - 0.4, side = u.titan ? 8.5 : 2.9 + (k % 3) * 1.5 + Math.floor(k / 3) * 2.8;
    if (!u.titan && this.units.length > 14) { // a big army: ranks and files
      back = Math.floor(k / 5) * 2.3 - 1.5;
      side = 2.9 + (k % 5) * 1.9;
    }
    if (this.big.on) side += 13; // (not under his feet)
    if (n & 1) side = -side;
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    out.set(c.pos.x - fx * back - fz * side, 0, c.pos.z - fz * back + fx * side);
    const w = this.ctx.world;
    out.y = w.groundHeight(out.x, out.z, 0.4, c.pos.y + 1.4);
    // off the edge of his roof, or inside a wall: right beside him instead
    if (out.y < c.groundY - 4 || (c.pos.y - c.groundY < 3 && Math.abs(out.y - c.groundY) > 3)) out.set(c.pos.x - fx * 1.2, c.groundY, c.pos.z - fz * 1.2);
    return out;
  }

  _rank(xp) {
    return xp >= RANKS[3] ? 3 : xp >= RANKS[2] ? 2 : xp >= RANKS[1] ? 1 : 0;
  }

  _muster(rec, kind, at = null) {
    const u = this._body(kind);
    u.rec = rec;
    let n = 0;
    while (this.units.some((q) => !q.titan && q.slot === n)) n++; // the first free place
    u.slot = n;
    if (!at) at = this._spot(u, _pt);
    u.rise(at.x, at.y, at.z, this.s.ctrl.heading, this._rank(rec.xp));
    this.units.push(u);
    return u;
  }

  call() {
    if (this.out || !this.size) return;
    this.out = true;
    this.hidden = false;
    for (let i = this.units.length - 1; i >= 0; i--) if (!this.units[i].titan) this._free(i);
    this._g = [this._guardRec(0), this._guardRec(1)];
    const total = this.field;
    this._sort();
    for (let i = 0; i < Math.min(total, GUARDS.length); i++) this._muster(this._g[i], GUARDS[i].kind);
    const n = Math.max(0, Math.min(total - GUARDS.length, this.roster.r.length));
    for (let i = 0; i < n; i++) this._muster(this.roster.r[i], this.roster.r[i].k);
    for (let i = GUARDS.length + n, k = 0; i < total; i++, k++) this._muster({ xp: 0, recruit: true }, RECRUITS[k % RECRUITS.length]);
    const p = this.s.ctrl.pos;
    this.s.fx.ring(p.x, this.s.ctrl.groundY + 0.2, p.z, 0.5, 12, 0.7, PURPLE, 2, 3);
    sfx('umbra', p.x, p.y, p.z);
  }

  /** The strongest first: they are the ones who come out. */
  _sort() {
    const r = this.roster.r;
    r.sort((a, b) => b.xp - a.xp);
    if (r.length > NAMED) { this.roster.m += r.length - NAMED; r.length = NAMED; }
  }

  /** He changed how many soldiers he wants (Stat control). */
  refit() {
    if (!this.out) return;
    this.out = false;
    if (this.size) this.call();
    else {
      for (const u of this.units) if (!u.titan) u.sink();
    }
  }

  _guardRec(i) {
    const g = this.roster.g;
    return { get xp() { return g[i]; }, set xp(v) { g[i] = v; }, name: GUARDS[i].name };
  }

  recall() {
    if (!this.out) return;
    this.out = false;
    for (const u of this.units) if (!u.titan) u.sink();
    this.save();
    const p = this.s.ctrl.pos;
    this.s.fx.ring(p.x, this.s.ctrl.groundY + 0.2, p.z, 10, 0.4, 0.5, PURPLE, 2, 3);
    sfx('umbra', p.x, p.y, p.z, 0.6);
  }

  /** Hero swap, new game, leaving: everything goes at once. */
  clear() {
    this.big.clear();
    for (let i = this.units.length - 1; i >= 0; i--) this._free(i);
    this.out = false;
    this.titan = null;
    this.titanT = 0;
    this.domT = 0;
    this.dome.on = false;
    for (const p of this.props) { p.on = false; p.who = null; }
    for (const q of this.souls) { q.on = false; q.e = null; }
    for (const q of this._sets) q.clear();
    this.adapt.clear();
    this.focus = null;
    this.quiet = 0;
    const h = this.s.hero;
    if (h?.state.shade) this._unshade(h, false);
    this.setType('first');
    if (this._own && !this.s.net) this.s.combat.heroes = null;
    this._own = false;
    if (this.s._cctx) this.s._cctx.shades = null;
  }

  /** Leaving multiplayer: other players' armies go too. */
  clearOthers() {
    for (const [slot, a] of this.others) this._dropArmy(slot, a);
    for (const q of this._sets) q.clearOthers();
  }

  forget() {
    this.roster.g[0] = this.roster.g[1] = 0;
    this.roster.r.length = 0;
    this.roster.m = 0;
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  }

  promote(u) {
    u.setRank(u.rank + 1);
    u.hp = u.maxHp;
    u.bait.eyeHeight = u.height;
    const p = u.position;
    this.s.fx.ring(p.x, p.y + 0.2, p.z, 0.3, 3.5, 0.5, RANK_HEX[u.rank], 1.6, 3);
    this.s.combat.popups.word(p.x, p.y + u.height + 0.6, p.z, (u.rec.name ? u.rec.name + ' ' : '') + 'RANK UP!', '#c79bff', true);
    sfx('rank', p.x, p.y, p.z);
  }

  // ------------------------------------------------------------------ effects
  smoke(x, y, z, n) {
    this.s.fx.burst(x, y, z, n, 3.2, 0.8, 0.55, 0x1a0f2c, false, -1, 0.8);
    this.s.fx.burst(x, y, z, (n >> 1) + 2, 4, 0.5, 0.1, PURPLE);
  }

  _prop(hand, x, y, z, s, wait, life, dmg = 0, who = null) {
    for (const p of this.props) {
      if (p.on) continue;
      p.on = true; p.hand = hand; p.x = x; p.y = y; p.z = z; p.s = s; p.wait = wait; p.t = 0; p.life = life; p.dmg = dmg; p.who = who;
      p.uid = who ? who.uid : 0;
      p.a = Math.random() * 6.283;
      p.lean = hand ? 0 : (Math.random() - 0.3) * 0.5;
      return p;
    }
    return null;
  }

  /** A ring of spikes round a point (only to look at). */
  erupt(x, y, z, n, r) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random();
      const q = this._prop(false, x + Math.sin(a) * r, y, z - Math.cos(a) * r, 0.5 + Math.random() * 0.4, i * 0.015, 0.7);
      if (q) { q.a = -a; q.lean = 0.45; }
    }
  }

  /** The look of a power, here and on everyone else's screen. */
  _fx(k, x, y, z, h, n = 0) {
    this.showFx(k, x, y, z, h, n);
    this.s.net?.shadeFx?.(k, x, y, z, h, n);
  }

  showFx(k, x, y, z, h, n) {
    const fx = this.s.fx;
    if (k === 'spk') {
      const w = this.ctx.world, sx = Math.sin(h), sz = -Math.cos(h);
      let gy = y;
      for (let i = 0; i < 13; i++) {
        const d = 2 + i * 2.1, px = x + sx * d, pz = z + sz * d;
        gy = w.groundHeight(px, pz, 0.2, gy + 2);
        for (let j = -1; j <= 1; j++) {
          const q = this._prop(false, px - sz * j * 0.95, gy, pz + sx * j * 0.95, (j ? 0.62 : 1) * (0.8 + i * 0.03 + Math.random() * 0.25), i * 0.03, 0.9);
          if (q) { q.a = -h + (Math.random() - 0.5) * 0.5; q.lean = -0.3; }
        }
      }
      sfx('spike', x, y, z);
    } else if (k === 'grab') {
      fx.ring(x, y + 0.2, z, 9, 1, 0.6, PURPLE, 2, 3);
      if (n) for (let i = 0; i < 5; i++) {
        const a = (i / 5) * 6.283 + 0.4;
        this._prop(true, x + Math.sin(a) * 6, y, z - Math.cos(a) * 6, 0.8, i * 0.05, 2.2);
      }
      sfx('grasp', x, y, z);
    } else if (k === 'hand') this._prop(true, x, y, z, 0.95, 0, n || 2.6);
    else if (k === 'up') {
      this.smoke(x, y + 0.6, z, 12);
      fx.ring(x, y + 0.15, z, 2.4, 0.3, 0.6, PURPLE, 1.4, 3);
      this._prop(true, x + 0.7, y, z, 0.6, 0, 0.8);
      this._prop(true, x - 0.7, y, z, 0.6, 0.05, 0.8);
    } else if (k === 'titan') {
      this.erupt(x, y, z, 14, 5);
      fx.ring(x, y + 0.3, z, 1, 22, 0.8, PURPLE, 3, 3);
      this.smoke(x, y + 2, z, 40);
      sfx('titan', x, y, z);
    } else if (k === 'dark') {
      fx.ring(x, y + 0.5, z, 1, DOMAIN_R, 0.8, PURPLE, 3, 3);
      sfx('titan', x, y, z, 0.7);
      sfx('umbra', x, y, z);
    } else if (!this.big.showFx(k, x, y, z) && !this.ruin.showFx(k, x, y, z, h, n)) this.void.showFx(k, x, y, z, h, n);
  }

  // ------------------------------------------------------------------ the powers
  /** Are his buttons something other than the ones he starts with? */
  get page() { return this.type !== 'first' || this.big.on; }

  setType(id) {
    const h = this.s.hero;
    this.type = id;
    if (h?.def.id === 'eclipse') {
      h.state.umbra = this.page;
      if (this.page) {
        h.ctx.grip?.off?.(h);
        h.state.warpArmed = 0;
        h.wantsTap = false;
      }
    }
    this.dress();
  }

  /** He picked a power type (its own button, or the next one along on a keyboard or controller). */
  pick(id) {
    const h = this.s.hero, p = h.ctrl.pos;
    if (h.def.id !== 'eclipse' || !this.allowed) return;
    this.setType(id);
    h.fx.ring(p.x, p.y + 1, p.z, 2.4, 0.4, 0.35, parseInt(typeOf(id).bg[0].slice(1), 16), 1.4, 3);
    sfx('umbra', p.x, p.y, p.z, 0.4);
    emit('void', 'type_' + id);
  }

  /** Only one of his skies at a time (TOTALITY, STARWELL, SHRINE). */
  closeSkies() {
    this.domT = 0;
    for (const q of this._sets) q.closeSky();
  }

  /** Put the right names and pictures on the buttons. */
  dress() {
    const B = this.s.buttons;
    if (!B || B.layoutName !== 'eclipse') return;
    const on = this.page, big = this.big.on, T = big ? TITAN_LOOK : typeOf(this.type), P = big ? TITAN_PAGE : T.page, st = B.root.style;
    B.root.classList.toggle('umbra', on);
    st.setProperty('--pa', T.bg[0]);
    st.setProperty('--pb', T.bg[1]);
    st.setProperty('--pc', T.fg);
    for (const k of PAGE_KEYS) {
      const v = B.get(k);
      v.setIcon(ICONS[on && P[k] ? P[k][0] : k]);
      v.setLabel(on && P[k] ? P[k][1] : v.def.label);
      v.setActive(false);
    }
    const h = this.s.hero;
    if (h?.def.id === 'eclipse') h.state.umbra = on;
  }

  updateHud(B) {
    for (const q of POWER_TYPES) {
      const v = B.get(q.id);
      v.setActive(q.id === this.type);
      v.setVisible(this.allowed);
    }
    this.big.updateHud(B);
    if (!this.page || this.big.on) return;
    const set = this.sets[this.type];
    if (set) { set.updateHud(B); return; }
    for (const k of PAGE_KEYS) B.get(k).setCooldown(this.cd[k] / CD[k]);
    B.get('nova').setActive(this.domT > 0);
    B.get('freeze').setActive(this.out);
    B.get('freeze').setLabel('ARMY ' + this.sizeText);
    B.get('fast').setActive(!!this.s.hero.state.shade);
    B.get('rewind').setActive(!!this.titan);
    B.get('slow').setActive(this.order !== GUARD);
    B.get('slow').setLabel(ORDERS[this.order]);
    B.get('grip').setActive(false);
    B.get('warp').setActive(false);
    B.get('blast').setActive(this._soulsNear > 0);
    B.get('blast').setLabel(this._soulsNear > 0 ? 'ARISE ' + this._soulsNear : 'ARISE');
  }

  /** Party games (hide and seek and so on) are played without an army. */
  get allowed() { return !(this.s.net && this.s.net.party); }

  /** From Eclipse's own button code, before his other powers look at the buttons. */
  buttons(h, dt) {
    if (consume('colossus')) this.big.toggle(h);
    if (this.big.on) return this.big.buttons(h, dt);
    for (const k of PAGE_KEYS) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
    for (const q of POWER_TYPES) if (consume(q.id) && q.id !== this.type) this.pick(q.id);
    if (consume('umbra')) {
      if (!this.allowed) toast('Only your first powers in this game mode');
      else {
        const T = POWER_TYPES[(POWER_TYPES.findIndex((t) => t.id === this.type) + 1) % POWER_TYPES.length];
        this.pick(T.id);
        toast(`${T.name}: ${T.about}`);
      }
    }
    if (h.state.shade) this._shadeStep(h, dt);
    if (!this.page) return;
    const set = this.sets[this.type];
    for (const k of PAGE_KEYS) {
      if (!consume(k)) continue;
      if (set) {
        set.press(k, h);
        this._remark(typeOf(this.type).page[k][2], h);
        continue;
      }
      if (this.cd[k] > 0) continue;
      this.cd[k] = CD[k];
      this[PAGE[k][2]](h);
      this._remark(PAGE[k][2], h);
    }
  }

  /** VOID (his suit AI) may have something to say about that one. */
  _remark(m, h) {
    const on = m === 'toggleArmy' ? this.out : m === 'shade' ? h.state.shade : m === 'callTitan' ? this.titan : m === 'faraway' ? h.state.far : true;
    if (on && REMARK[m]) emit('void', REMARK[m]);
  }

  /** ARMY: out, or back in. */
  toggleArmy() {
    if (this.out) this.recall();
    else if (!this.size) toast('Your army is set to 0 (Stat control, next to the emotes)');
    else {
      this.call();
      this.s.hero.rig.play('cast', 0.5);
      toast(this.size > GUARDS.length || tune.soldiers !== null ? this.size === Infinity ? 'Your endless army answers' : `${this.sizeText} shadow${this.size > 1 ? 's answer' : ' answers'}` : `${GUARDS[0].name} and ${GUARDS[1].name} answer. Knock enemies out and tap ARISE for more!`);
    }
  }

  /** ARISE: whoever was knocked out close by gets back up on his side. */
  raise(h) {
    const c = h.ctrl.pos;
    let n = 0;
    const fresh = [];
    if (!this.out) this.call();
    for (const q of this.souls) {
      if (!q.on || (q.x - c.x) ** 2 + (q.z - c.z) ** 2 > SOUL_R * SOUL_R) continue;
      q.on = false;
      if (q.e && q.e.uid === q.uid && !q.e.alive && !q.e.ghost && !q.e.event) q.e.gone = true; // the body gets up
      this._fx('up', q.x, q.y, q.z, 0);
      const rec = { k: q.kind, xp: q.elite ? RANKS[1] : 0 };
      this.roster.r.push(rec);
      // a full street: the newcomer takes the place of a stand-in, or of the weakest one out
      if (this.units.length - (this.titan ? 1 : 0) >= this.field) {
        let low = -1;
        for (let i = 0; i < this.units.length; i++) {
          const u = this.units[i];
          if (u.titan || u.rec?.name || fresh.includes(u.rec)) continue;
          if (low < 0 || (u.rec?.recruit ? -1 : u.rec.xp) < (this.units[low].rec.recruit ? -1 : this.units[low].rec.xp)) low = i;
        }
        if (low >= 0) this._free(low);
      }
      if (this.units.length - (this.titan ? 1 : 0) < this.field) this._muster(rec, q.kind, q);
      fresh.push(rec);
      n++;
    }
    if (!n) {
      toast('Knock some enemies out, then tap ARISE');
      this.cd.blast = 0;
      return;
    }
    h.rig.play('pose', 0.8);
    h.shake(0.3);
    sfx('raise', c.x, c.y, c.z);
    h.say('Night falls. You stand.', 1500);
    emit('void', 'arise');
    toast(`${n} new shadow${n > 1 ? 's' : ''}! Army: ${this.sizeText}`);
    this.save();
  }

  /** ORDER */
  nextOrder(h) {
    this.order = (this.order + 1) % 3;
    if (this.order === HOLD) this.post.copy(h.ctrl.pos);
    for (const u of this.units) u.lookT = 0;
    toast(ORDER_SAY[this.order]);
    if (!this.out) this.call();
  }

  /** SWAP: trade places with the soldier nearest to where he's looking. */
  swap(h) {
    const c = h.ctrl, p = c.pos;
    let best = null, bs = -1e9;
    for (const u of this.units) {
      if (u.state !== S_UP) continue;
      const q = u.position, dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.hypot(dx, dy, dz);
      if (d < 2) continue;
      const sc = ((dx * h.aim.x + dz * h.aim.z) / d) * 2 + Math.min(1, d / 30);
      if (sc > bs) { bs = sc; best = u; }
    }
    if (!best) return toast(this.out ? 'Nobody to swap with' : 'Call your ARMY first');
    const x = p.x, y = p.y, z = p.z, q = best.position, tx = q.x, tz = q.z, ty = best.kind.flying ? c.groundY : q.y;
    this.smoke(x, y + 1, z, 16);
    this.smoke(tx, ty + 1, tz, 16);
    c.teleport(tx, best.kind.flying ? q.y : ty, tz, c.heading);
    const gy = this.ctx.world.groundHeight(x, z, 0.4, y + 1);
    best.position.set(x, y - gy < 6 || best.kind.flying ? y : gy, z);
    best.vel.set(0, 0, 0);
    h.fx.ring(tx, ty + 1, tz, 2.6, 0.3, 0.35, PURPLE, 1.5, 3, true, c.heading);
    h.fx.beam(x, y + 1, z, tx, ty + 1, tz, 0.1, PURPLE, 0.25, 2.5);
    h.shake(0.12);
    sfx('dodge', tx, ty, tz);
  }

  /** SPIKES: tear along the ground the way he's looking. */
  spikeLine(h) {
    h.faceAim();
    h.rig.play('slam', 0.4);
    const p = h.ctrl.pos, a = Math.atan2(h.aim.x, -h.aim.z);
    const gy = this.ctx.world.groundHeight(p.x, p.z, 0.3, p.y + 1);
    this._fx('spk', p.x, gy, p.z, a);
    // the damage runs along with them
    this._line = { x: p.x, y: gy, z: p.z, sx: Math.sin(a), sz: -Math.cos(a), i: 0, t: 0 };
    h.shake(0.3);
  }

  /** GRASP: giant hands grab everyone round the point he aims at, then crush. */
  grasp(h) {
    h.rig.play('cast', 0.6);
    const p = h.ctrl.pos;
    if (!h.ctx.crosshairPoint(_pt, 60)) _pt.set(p.x + h.fwd.x * 14, p.y, p.z + h.fwd.z * 14);
    // nobody there? wherever he's facing them from: the nearest crowd
    const cb = h.combat;
    let near = null, nd = 40 * 40;
    for (const t of cb.targets) {
      if (!this._hostile(t, true)) continue;
      const d = (t.position.x - _pt.x) ** 2 + (t.position.z - _pt.z) ** 2;
      if (d < nd) { nd = d; near = t; }
    }
    if (near) _pt.copy(near.position);
    _pt.y = this.ctx.world.groundHeight(_pt.x, _pt.z, 0.3, _pt.y + 1.5);
    const x = _pt.x, y = _pt.y, z = _pt.z;
    this._fx('grab', x, y, z, 0, near ? 0 : 1);
    let n = 0;
    for (const t of cb.targets) {
      if (n >= 14 || !this._hostile(t, true)) continue;
      const q = t.position;
      if ((q.x - x) ** 2 + (q.z - z) ** 2 > 100 || Math.abs(q.y - y) > 14) continue;
      n++;
      const gy = this.ctx.world.groundHeight(q.x, q.z, 0.3, q.y + 1);
      this._prop(true, q.x, gy, q.z, 0.95 + (q.y - gy) * 0.35, 0, 2.6, 34, t);
      this.s.net?.shadeFx?.('hand', q.x, gy, q.z, 0, 2.6);
      cb.damage(t, 12, GRASP_HIT, q.x, q.z + 0.01);
      if (t.vel?.set) t.vel.set(0, 0, 0);
    }
    h.shake(0.25);
  }

  /** SHADE: nothing left of him but a patch of dark on the ground. */
  shade(h) {
    const s = h.state;
    if (s.shade) return this._unshade(h, true);
    s.shade = true;
    s.shadeCd = 0.3;
    h.rig.setCloak(true);
    h.ctrl.speedMul = 1.5;
    const p = h.ctrl.pos;
    this.smoke(p.x, p.y + 1, p.z, 22);
    sfx('umbra', p.x, p.y, p.z, 0.7);
    toast('Nobody can see you. Tap SHADE (or attack) to burst out');
  }

  _shadeStep(h, dt) {
    const s = h.state, p = h.ctrl.pos;
    s.shadeCd -= dt;
    if (Math.random() < 0.5) h.fx.particle(p.x + (Math.random() - 0.5), p.y + 0.2, p.z + (Math.random() - 0.5), 0, 0.8, 0, 0.6, 0.3, 0.05, 0x1a0f2c, false);
    // hitting someone gives him away
    if (h.ko > 0 || (s.shadeCd <= 0 && (input.btn.punch.pressed || h.cd.nova > 0 || h.cd.blast > 0))) this._unshade(h, h.ko <= 0);
  }

  _unshade(h, burst) {
    h.state.shade = false;
    h.rig.setCloak(false);
    h.ctrl.speedMul = 1;
    if (!burst) return;
    const p = h.ctrl.pos;
    this.erupt(p.x, h.ctrl.groundY, p.z, 10, 2.6);
    this.smoke(p.x, p.y + 1, p.z, 20);
    h.fx.ring(p.x, p.y + 0.3, p.z, 0.4, 7, 0.4, PURPLE, 2, 3);
    h.strike(p.x, p.y + 0.8, p.z, 6, 30, PURPLE, BURST_HIT);
    h.shake(0.25);
    sfx('spike', p.x, p.y, p.z);
  }

  /** GLOAM: a giant climbs out of the ground (again: sends it back). */
  callTitan(h) {
    if (this.titan) {
      this.titan.sink();
      this.titan = null;
      return;
    }
    const c = h.ctrl, u = this._body('brute');
    u.rec = null;
    u.titan = true;
    u.slot = 0;
    const x = c.pos.x + h.fwd.x * 8, z = c.pos.z + h.fwd.z * 8;
    const y = this.ctx.world.groundHeight(x, z, 0.5, c.pos.y + 1.5);
    u.rise(x, y, z, c.heading, 3, true);
    this.units.push(u);
    this.titan = u;
    this.titanT = TITAN_LIFE;
    this._fx('titan', x, y, z, 0);
    h.rig.play('cast', 0.8);
    h.shake(0.8);
    this.s.combat.popups.word(x, y + 7.5, z, TITAN, '#c79bff', true);
    h.strike(x, y + 1, z, 7, 45, PURPLE, BURST_HIT);
  }

  /** TOTALITY: the sun goes out over this part of the city (again: ends it). */
  totality(h) {
    if (this.domT > 0) { this.domT = 0; return; }
    const c = h.ctrl;
    this.closeSkies(); // one at a time
    this.domT = DOMAIN_LIFE;
    this.domK = 0.5;
    this.dome.at(c.pos.x, c.groundY > c.pos.y - 25 ? c.groundY : c.pos.y - 2, c.pos.z, Math.atan2(h.aim.x, -h.aim.z));
    this._fx('dark', this.dome.x, this.dome.y, this.dome.z, 0);
    h.rig.play('pose', 1);
    h.shake(0.6);
    h.say('Look up. No more sun.', 1800);
    h.ctx.cinematic?.(1.2);
    if (!this.out) this.call();
    for (const u of this.units) if (u.state === S_DOWN && !u.titan) u.t = 0; // straight back up
  }

  // ------------------------------------------------------------------ TOTALITY's wall
  /** A jump from p to (x, y, z) that would go through the wall of a TOTALITY (his or anyone's)? */
  walled(p, x, y, z) {
    let hit = this.dome.on && this.dome.has(p.x, p.y, p.z) !== this.dome.has(x, y, z);
    for (const a of this.others.values()) if (a.dome?.on && a.dome.has(p.x, p.y, p.z) !== a.dome.has(x, y, z)) hit = true;
    if (hit) toast('Nothing gets through TOTALITY');
    return hit;
  }

  /** Nobody gets in or out while it's up: heroes, enemies, soldiers, people on the street. */
  _stepWalls(dt) {
    this._wall(this.dome, dt);
    for (const a of this.others.values()) if (a.dome) this._wall(a.dome, dt);
  }

  _wall(d, dt) {
    const s = this.s, side = d.side;
    if (!d.on || s.timeline.mode === T_BACK || s.net?.timeHeld) { // (time running backwards: see who's where afterwards)
      if (side.size) side.clear();
      return;
    }
    const h = s.hero, c = s.ctrl;
    if (h.ko > 0 || s.rides?.seated) side.delete(c);
    else this._hold(d, c, c.pos, c.vel, 0, 120, true);
    const net = s.net;
    if (!net || net.isHost) { // (in multiplayer the host moves the enemies)
      const ts = s.combat.targets;
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i];
        if (t.netPlayer || t.prop || t.ghost) continue;
        if (!t.alive) side.delete(t);
        else this._hold(d, t, t.position, t.vel, t.uid, 120, false);
      }
    }
    for (let i = 0; i < this.units.length; i++) { // his own can still sink into the ground and come up elsewhere
      const u = this.units[i];
      if (u.state === S_UP) this._hold(d, u, u.position, u.vel, 0, 4, false);
      else side.delete(u);
    }
    const cv = s.civilians.list;
    for (let i = 0; i < cv.length; i++) {
      const q = cv[i];
      if (q.active) this._hold(d, q, q.position, null, 0, 6, false);
      else side.delete(q);
    }
  }

  /** Keep one thing on its side of the wall. A single move longer than `far` is a fresh start somewhere else. */
  _hold(d, key, p, vel, uid, far, me) {
    let r = d.side.get(key);
    const X = p.x - d.x, Y = p.y - d.y, Z = p.z - d.z;
    if (!r) d.side.set(key, (r = { in: d.has(p.x, p.y, p.z), x: p.x, y: p.y, z: p.z, uid }));
    else if (r.uid !== uid || (p.x - r.x) ** 2 + (p.y - r.y) ** 2 + (p.z - r.z) ** 2 > far * far) {
      r.in = d.has(p.x, p.y, p.z);
      r.uid = uid;
    } else {
      const R = DOMAIN_R + (r.in ? -WALL : WALL), D = Math.hypot(X, Y, Z) || 1;
      if (r.in ? D > R : D < R) {
        const nx = X / D, ny = Y / D, nz = Z / D;
        if (Math.abs(D - R) > 1.5) { p.x = r.x; p.y = r.y; p.z = r.z; } // too quick: back to where it was
        else if (Math.abs(ny) < 0.8) { // sideways only, so feet stay on the ground
          const k = Math.sqrt(Math.max(1, R * R - Y * Y)) / (Math.hypot(X, Z) || 1);
          p.x = d.x + X * k;
          p.z = d.z + Z * k;
        } else {
          p.x = d.x + nx * R;
          p.y = d.y + ny * R;
          p.z = d.z + nz * R;
        }
        if (vel) {
          const v = vel.x * nx + vel.y * ny + vel.z * nz;
          if (r.in ? v > 0 : v < 0) { vel.x -= nx * v; vel.y -= ny * v; vel.z -= nz * v; }
        }
        if (me && this.time - this._wallT > 0.35) {
          this._wallT = this.time;
          const x = d.x + nx * DOMAIN_R, y = p.y + 1.1, z = d.z + nz * DOMAIN_R, yaw = Math.atan2(nx, -nz);
          this.s.fx.ring(x, y, z, 0.3, 3.4, 0.45, PURPLE, 1.6, 3, true, yaw);
          this.s.fx.ring(x, y, z, 0.2, 1.8, 0.35, GOLD, 1.4, 3, true, yaw);
          sfx('block', x, y, z, 0.7);
        }
      }
    }
    r.x = p.x; r.y = p.y; r.z = p.z;
  }

  _inDome(p) {
    return this.domT > 0 && (p.x - this.dome.x) ** 2 + (p.z - this.dome.z) ** 2 < DOMAIN_R * DOMAIN_R && Math.abs(p.y - this.dome.y) < DOMAIN_R;
  }

  // ------------------------------------------------------------------ who to fight
  /** Practice bots are left alone unless he starts on them himself. */
  _hostile(t, any) {
    if (!t.alive || t.gripped || t.gone) return false;
    if (t.netPlayer) return this.s.net?.canHit(t);
    return any || !!t.kindId || !!t.boss || t === this.focus;
  }

  onHit(t, dmg) {
    if (this.s.hero.def.id === 'eclipse') for (const q of this._sets) q.onHit(t, dmg);
    this.focus = t;
    this.focusT = 6;
  }

  _pick(u) {
    const s = this.s, lock = s.cam.lockTarget;
    const c = this.order === HOLD ? this.post : s.ctrl.pos, R = ORDER_R[this.order], p = u.position;
    let best = null, bs = 1e9;
    const ts = s.combat.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!this._hostile(t, t === lock)) continue;
      const q = t.position;
      const dh = Math.hypot(q.x - c.x, q.z - c.z);
      if (dh > (t === lock || t === this.focus ? 70 : R) || Math.abs(q.y - p.y) > 30) continue;
      let d = Math.hypot(q.x - p.x, q.z - p.z) + Math.abs(q.y - p.y) * 1.5;
      if (t === lock) d -= 25;
      if (t === this.focus) d -= 12;
      if (t === u.foe) d -= 3;
      for (let j = 0; j < this.units.length; j++) if (this.units[j] !== u && this.units[j].foe === t) d += 5; // spread out
      if (d < bs) { bs = d; best = t; }
    }
    return best;
  }

  /** An enemy is choosing who to go for: a soldier in its face, or him? (called from Enemy.think) */
  lure(e, hero) {
    const p = e.position, hp = hero.ctrl.pos;
    const cloaked = hero.rig.cloaked || hero.ko > 0;
    let bd = cloaked ? 900 : Math.min(200, ((hp.x - p.x) ** 2 + (hp.z - p.z) ** 2) * 0.7), best = null;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.state !== S_UP) continue;
      const d = (u.position.x - p.x) ** 2 + (u.position.z - p.z) ** 2;
      if (d < bd && Math.abs(u.position.y - p.y) < 8) { bd = d; best = u; }
    }
    return best ? best.bait : hero;
  }

  /** Nobody to fight: keep up with him, or stand guard on the spot. */
  follow(u, dt, ctx) {
    const s = this.s, c = s.ctrl, p = u.position, k = u.kind;
    if (this.order === HOLD) {
      const a = (u.slot / Math.max(1, this.units.length)) * 6.283, r = u.titan ? 0 : Math.max(5, this.units.length * 0.32);
      _pt.set(this.post.x + Math.sin(a) * r, this.post.y, this.post.z - Math.cos(a) * r);
    } else this._spot(u, _pt);
    const dx = _pt.x - p.x, dz = _pt.z - p.z, d = Math.hypot(dx, dz), dy = _pt.y - p.y;
    if (k.flying) u._hover(dt, ctx, _pt.x, _pt.z, _pt.y + 3.4);
    else if (d > 1.1) u._move(dt, ctx, dx / d, dz / d, Math.min(k.speed * 2.4, Math.max(k.speed * 0.6, d * 1.6)));
    else u._face(this.order === HOLD ? Math.atan2(dx, -dz) + Math.PI : c.heading, 5, dt);
    // left behind (or on another level): step through the shadows
    const far = d > 24 || (Math.abs(dy) > 2.5 && !k.flying);
    u.lostT = far ? u.lostT + dt : 0;
    if (u.lostT > (d > 40 ? 0.15 : 0.8) && (this.order === HOLD || c.pos.y - c.groundY < 12)) u.step2(_pt.x, _pt.y, _pt.z);
  }

  // ------------------------------------------------------------------ per step
  /** dt: Eclipse's own time (his army keeps going when he stops everyone else's). */
  step(dt) {
    const s = this.s, h = s.hero;
    const mine = h.def.id === 'eclipse';
    this.time += dt;
    this._stepOthers(dt);
    this._stepProps(dt);
    this._stepWalls(dt);
    for (const q of this._sets) q.stepOthers(dt);
    this.big.stepOthers();
    if (!mine) return;
    if (!this.allowed && (this.page || this.out || this.titan || this.domT > 0 || this.big.on || h.state.shade || this._sets.some((q) => q.busy))) this.clear();
    if (s.net?.timeHeld || s.timeline.mode === T_BACK) dt = 0;
    if (this.focusT > 0 && (this.focusT -= dt) <= 0) this.focus = null;
    this._stepSouls(dt);
    this._stepLine(dt);
    this._stepDome(dt);
    for (const q of this._sets) q.step(dt);
    this.big.step(dt);
    this.adapt.step(dt);
    if (this.titan && (this.titanT -= dt) <= 0) { this.titan.sink(); this.titan = null; }
    // off at super speed or high up: the army rides along in his shadow until he stops
    const c = s.ctrl;
    const away = this.order !== HOLD && !this.big.on && (c.pos.y - c.groundY > 14 || c.speed > 42);
    this._awayT = away ? (this._awayT || 0) + dt : 0;
    this.hidden = this._awayT > 0.6;
    const ctx = this.ctx;
    ctx.frozen = false;
    let up = 0;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      this._who = u;
      switch (u.state) {
        case S_RISE:
          u.t += dt * (u.titan ? 0.8 : 1.9);
          u.body.position.y = -2.1 * (1 - Math.min(1, u.t));
          if (u.t >= 1) { u.state = S_UP; u.body.position.y = 0; }
          break;
        case S_SINK:
          u.t += dt * 2.4;
          u.body.position.y = -2.1 * Math.min(1, u.t);
          if (u.t >= 1) {
            u.state = S_IN;
            if (u.titan || !this.out) this._free(i);
          }
          break;
        case S_DOWN:
          u.t -= dt;
          if (u.titan) { this.titan = null; this._free(i); } else if (u.t <= 0 && !this.hidden) this._reform(u);
          break;
        case S_UP: {
          up++;
          if (this.hidden && !u.foe && !u.titan) { u.sink(); break; }
          u.lookT -= dt;
          if (u.lookT <= 0) { u.lookT = 0.4 + Math.random() * 0.2; u.foe = this._pick(u); if (u.foe) u.foeId = u.foe.uid; }
          const f = u.foe;
          if (f && (!this._hostile(f, true) || f.uid !== u.foeId)) { u.foe = null; u.lookT = Math.min(u.lookT, 0.1); }
          if (u.foe) {
            const m = u.mark.ctrl;
            m.pos = u.foe.position;
            m.vel = u.foe.vel || STILL;
            m.heading = u.foe.heading || 0;
            // too far off to walk: step through the shadows to them
            const q = u.foe.position, p = u.position;
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (d > 22 && !u.kind.flying && (u.kind.ai === 'melee' || u.kind.ai === 'pounce' || u.kind.ai === 'brute' || u.kind.ai === 'bomber')) {
              u.lostT += dt;
              if (u.lostT > 0.5) {
                const a = Math.random() * 6.283, r = u.titan ? 6 : 3, x = q.x + Math.sin(a) * r, z = q.z - Math.cos(a) * r;
                const gy = ctx.world.groundHeight(x, z, 0.4, q.y + 1.5);
                if (Math.abs(gy - q.y) < 12) u.step2(x, gy, z);
                else u.lostT = 0;
              }
            } else u.lostT = 0;
            const dark = this._inDome(p);
            u.pow = RANK_POW[u.rank] * (dark ? 1.6 : 1) * (u.foe?.netPlayer ? 0.2 * Math.min(1, 8 / this.units.length) : 1) * (u.titan ? 0.8 : 1);
            u.spd = (1 + u.rank * 0.08) * (dark ? 1.35 : 1);
          }
          if (dt > 0 && u.state === S_UP) {
            ctx.hero = u.mark;
            u.update(dt, ctx);
            if (u.titan) this._aside(u, dt);
            if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + dt * Math.max(4, u.maxHp * 0.04));
            if (u.position.y < -20 || !Number.isFinite(u.position.x)) this._reform(u);
          }
          break;
        }
        default:
          if (!this.out) this._free(i);
          else if (!this.hidden) this._reform(u);
      }
    }
    // the enemies can go for the soldiers, and their shots can hit them
    const host = !s.net || s.net.isHost;
    s._cctx.shades = up && host ? this : null;
    if (host && !(s.net && !s.combat.heroes)) {
      let l = s.combat.heroes;
      if (!s.net) {
        l = up ? this._heroes : null;
        if (l) { l.length = 0; l.push(h); }
        s.combat.heroes = l;
        this._own = !!l;
      }
      if (l) for (const u of this.units) if (u.state === S_UP) l.push(u.bait);
    }
    this._send(dt || 1 / 60);
  }

  /** The giant doesn't stand between him and the camera. */
  _aside(u, dt) {
    const c = this.s.ctrl.pos, cp = this.s.camera.position, p = u.position;
    const lx = cp.x - c.x, lz = cp.z - c.z, L = Math.hypot(lx, lz) || 1;
    const along = ((p.x - c.x) * lx + (p.z - c.z) * lz) / L, side = ((p.x - c.x) * -lz + (p.z - c.z) * lx) / L;
    if (along < -1 || along > L + 4 || Math.abs(side) > 5) return;
    const v = (side < 0 ? -1 : 1) * dt * 12;
    p.x += (-lz / L) * v;
    p.z += (lx / L) * v;
  }

  _reform(u) {
    this._spot(u, _pt);
    u.rise(_pt.x, _pt.y, _pt.z, this.s.ctrl.heading, this._rank(u.rec ? u.rec.xp : 0));
  }

  /** Remember where enemies went down, for ARISE. */
  _stepSouls(dt) {
    const c = this.s.ctrl.pos, act = this.s.enemies.active;
    for (let i = 0; i < act.length; i++) {
      const e = act[i];
      if (e.alive || e.gone) { if (e.alive) e.soulAt = 0; continue; }
      if (e.soulAt === e.uid) continue;
      e.soulAt = e.uid;
      let q = null, old = this.souls[0];
      for (const o of this.souls) {
        if (!o.on) { q = o; break; }
        if (o.t < old.t) old = o;
      }
      q = q || old;
      q.on = true; q.t = SOUL_LIFE; q.kind = e.kindId; q.elite = e.elite || (e.mini ? 1 : 0); q.e = e; q.uid = e.uid;
      q.x = e.position.x; q.y = e.position.y; q.z = e.position.z;
    }
    let near = 0;
    for (const q of this.souls) {
      if (!q.on) continue;
      q.t -= dt;
      const e = q.e;
      if (e && e.uid === q.uid) {
        if (e.alive) { q.on = false; continue; } // (REWIND stood it back up)
        if (!e.gone) { q.x = e.position.x; q.z = e.position.z; }
        else q.e = null;
      } else q.e = null;
      if (q.t <= 0) { q.on = false; continue; }
      const d2 = (q.x - c.x) ** 2 + (q.z - c.z) ** 2;
      if (d2 < SOUL_R * SOUL_R) near++;
      if (!q.e || q.e.grounded) q.y = this.ctx.world.groundHeight(q.x, q.z, 0.3, q.y + 1);
      // a wisp hangs over the spot
      if (d2 < 60 * 60 && Math.random() < 0.25) this.s.fx.particle(q.x + (Math.random() - 0.5) * 0.7, q.y + 0.2, q.z + (Math.random() - 0.5) * 0.7, 0, 1.3, 0, 1, 0.16, 0.02, VIOLET, true, 0.4, -0.4);
    }
    this._soulsNear = near;
  }

  _stepLine(dt) {
    const l = this._line;
    if (!l) return;
    l.t += dt;
    while (l.i < 13 && l.t >= l.i * 0.03) {
      const d = 2 + l.i * 2.1, x = l.x + l.sx * d, z = l.z + l.sz * d;
      l.y = this.ctx.world.groundHeight(x, z, 0.2, l.y + 2);
      this.s.combat.hitSphere(x, l.y + 1.2, z, 2, 38, SPIKE_HIT);
      l.i++;
    }
    if (l.i >= 13) this._line = null;
  }

  _stepDome(dt) {
    const s = this.s;
    if (this.domT > 0) {
      this.domT -= dt;
      this.domK -= dt;
      if (this.domK <= 0) {
        this.domK = 0.9;
        const ts = s.combat.targets;
        let n = 0;
        for (let i = 0; i < ts.length; i++) {
          const t = ts[i];
          if (!this._hostile(t, false) || !this._inDome(t.position)) continue;
          const q = t.position;
          s.combat.damage(t, 7, DARK_HIT, q.x, q.z + 0.01);
          if (n++ < 6 && Math.random() < 0.6) {
            const gy = this.ctx.world.groundHeight(q.x, q.z, 0.3, q.y + 1);
            this._prop(true, q.x + 0.6, gy, q.z + 0.3, 0.6, 0, 0.8);
          }
        }
      }
    }
    this.dome.on = this.domT > 0;
  }

  _stepProps(dt) {
    const back = this.s.net?.timeHeld;
    if (back) return;
    for (const p of this.props) {
      if (!p.on) continue;
      if (p.wait > 0) { p.wait -= dt; continue; }
      p.t += dt;
      const t = p.who;
      if (t) {
        if (!t.alive || t.gone || t.uid !== p.uid) p.who = null;
        else if (p.t < p.life - 0.25) { p.x = t.position.x; p.z = t.position.z; } else {
          // squeezed, and let go
          p.who = null;
          const q = t.position;
          this.s.combat.damage(t, p.dmg, CRUSH_HIT, q.x, q.z + 0.01);
          this.s.fx.burst(q.x, q.y + 1, q.z, 12, 7, 0.4, 0.14, PURPLE);
        }
      }
      if (p.t >= p.life) { p.on = false; p.who = null; }
    }
  }

  // ------------------------------------------------------------------ multiplayer
  _send(dt) {
    const net = this.s.net;
    if (!net?.sendShades) return;
    const on = this.units.length > 0 || this.domT > 0;
    if (on) this.quiet = 5; // (a few empty ones at the end, in case one gets lost)
    else if (this.quiet <= 0) return;
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = this.units.length > 24 ? SEND * 2 : SEND;
    if (!on) this.quiet--;
    net.sendShades(this);
  }

  write(w, slot) {
    w.u8(PKT_SHADES);
    w.u8(slot);
    const dark = this.domT > 0;
    w.u8(dark ? 1 : 0);
    if (dark) { w.f32(this.dome.x); w.f32(this.dome.y); w.f32(this.dome.z); w.u8(encAngle8(this.dome.h)); }
    // places are measured from him, in 1/16 m
    const c = this.s.ctrl.pos, q = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 16)));
    w.f32(c.x); w.f32(c.y); w.f32(c.z);
    const at = w.o;
    let n = 0;
    w.u8(0);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.state === S_IN || u.state === S_DOWN) continue;
      w.u8(u.titan ? 255 : u.slot);
      w.u8(KIND_LIST.indexOf(u.kindId) | (u.rank << 5));
      w.i16(q(u.position.x - c.x)); w.i16(q(u.position.y - c.y)); w.i16(q(u.position.z - c.z));
      w.u8(encAngle8(u.heading));
      w.u8((u.act | 0) | (u.state === S_SINK ? 8 : 0) | (u.aggro ? 16 : 0) | (u.charging ? 32 : 0) | (u.hasCarry ? 64 : 0));
      w.u8(Math.round(Math.min(1, u.moveAmt || 0) * 255));
      w.i8(Math.max(-127, Math.min(127, Math.round((u.aimPitch || 0) * 60))));
      n++;
    }
    w.setU8(at, n);
  }

  /** Where another player's soldiers are. r is just past the packet type and their slot. */
  remote(slot, r) {
    let a = this.others.get(slot);
    if (!a) this.others.set(slot, (a = { units: new Map(), dome: null, at: 0, tick: 0 }));
    a.at = this.time;
    a.tick++;
    if (r.u8() & 1) {
      a.dome = a.dome || new Dome(this.s.scene);
      const x = r.f32(), y = r.f32(), z = r.f32();
      a.dome.at(x, y, z, decAngle8(r.u8()));
    } else if (a.dome) a.dome.on = false;
    const cx = r.f32(), cy = r.f32(), cz = r.f32();
    const n = Math.min(FIELD.high + 2, r.u8());
    for (let i = 0; i < n; i++) {
      const id = r.u8(), kb = r.u8(), kind = KIND_LIST[kb & 31], rank = (kb >> 5) & 3;
      const x = cx + r.i16() / 16, y = cy + r.i16() / 16, z = cz + r.i16() / 16, h = decAngle8(r.u8()), f = r.u8(), mv = r.u8() / 255, aim = r.i8() / 60;
      if (!kind || !(Math.abs(x) < 5000 && Math.abs(y) < 5000 && Math.abs(z) < 5000)) continue;
      let u = a.units.get(id);
      if (u && u.kindId !== kind) { this._dropShade(a, id, u); u = null; }
      if (!u) {
        u = this._body(kind);
        u.rise(x, y, z, h, rank, id === 255);
        u.position.y = y;
        a.units.set(id, u);
      }
      if (u.rank !== rank) u.setRank(rank);
      if ((x - u.position.x) ** 2 + (y - u.position.y) ** 2 + (z - u.position.z) ** 2 > 100) {
        this.smoke(u.position.x, u.position.y + 1, u.position.z, 6);
        u.position.set(x, y, z);
        u.t = 0;
      }
      if (f & 8) { if (u.state !== S_SINK) { u.state = S_SINK; u.t = 0; } } else if (u.state === S_SINK) { u.state = S_RISE; u.t = 0; }
      u.tx = x; u.ty = y; u.tz = z; u.th = h;
      u.act = f & 7;
      u.aggro = (f & 16) !== 0;
      u.charging = (f & 32) !== 0;
      u.hasCarry = (f & 64) !== 0;
      u.moveAmt = mv;
      u.aimPitch = aim;
      u.seen = a.tick;
    }
    for (const [id, u] of a.units) if (u.seen !== a.tick) this._dropShade(a, id, u);
  }

  _dropShade(a, id, u) {
    if (u.state !== S_SINK) this.smoke(u.position.x, u.position.y + 1, u.position.z, 8);
    a.units.delete(id);
    u.state = S_IN;
    (this.pool[u.kindId] || (this.pool[u.kindId] = [])).push(u);
  }

  _dropArmy(slot, a) {
    for (const [id, u] of a.units) this._dropShade(a, id, u);
    if (a.dome) {
      a.dome.on = false;
      a.dome.k = 0;
      a.dome.show(false);
      for (const m of [a.dome.dome, a.dome.rim, a.dome.sun, a.dome.halo]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
    }
    this.others.delete(slot);
  }

  _stepOthers(dt) {
    if (!this.others.size) return;
    for (const [slot, a] of this.others) {
      if (this.time - a.at > GHOST_LOST) { this._dropArmy(slot, a); continue; }
      for (const u of a.units.values()) {
        const p = u.position;
        p.x = damp(p.x, u.tx, 11, dt); p.y = damp(p.y, u.ty, 11, dt); p.z = damp(p.z, u.tz, 11, dt);
        let d = (u.th - u.heading) % 6.2832;
        if (d > Math.PI) d -= 6.2832; else if (d < -Math.PI) d += 6.2832;
        u.heading += d * Math.min(1, dt * 11);
        u.clock += dt;
        u.walk += u.moveAmt * dt * 11;
        u.grounded = true;
        if (u.state !== S_UP) {
          u.t = Math.min(1, u.t + dt * 2.2);
          u.body.position.y = -2.1 * (u.state === S_SINK ? u.t : 1 - u.t);
          if (u.t >= 1 && u.state === S_RISE) u.state = S_UP;
        }
        u._pose(dt);
      }
    }
  }

  // ------------------------------------------------------------------ drawing
  _draw(u, dt, cp, frustum) {
    if (u.state === S_IN || u.state === S_DOWN) return;
    const p = u.position, dx = p.x - cp.x, dz = p.z - cp.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 150 * 150 || (d2 < (u.radius + (u.titan ? 2.8 : 0.7)) ** 2 && cp.y > p.y - 1 && cp.y < p.y + u.height + 1)) return; // (never a face full of soldier)
    _sphere.center.set(p.x, p.y + u.height * 0.5, p.z);
    _sphere.radius = u.height + 0.4;
    if (!frustum.intersectsSphere(_sphere)) return;
    if (u.state !== S_UP) {
      const k = Math.sin(Math.min(1, u.t) * Math.PI) * 1.3 * u.sizeMul;
      this.pools.push(p.x, p.y + 0.05, p.z, k, 1, k);
    }
    u.pose(dt);
    u.object.rotation.y = -u.heading;
    u.object.updateMatrixWorld(true);
    const parts = u.parts, B = this.s.crowd.batches;
    for (let j = 0; j < parts.length; j++) {
      const q = parts[j];
      if (q[0].visible) B[q[1]].push(q[0].matrixWorld, q[2] || u);
    }
  }

  /** Between the enemies and crowd.end(). dt 0 = paused. */
  render(dt, cam, frustum) {
    const cp = cam.position;
    for (let i = 0; i < this.units.length; i++) this._draw(this.units[i], dt, cp, frustum);
    let dark = 0;
    this.dome.render(dt, cam, this.time);
    dark = this._darkAt(this.dome, cp);
    for (const a of this.others.values()) {
      for (const u of a.units.values()) this._draw(u, dt, cp, frustum);
      if (a.dome) { a.dome.render(dt, cam, this.time); dark = Math.max(dark, this._darkAt(a.dome, cp)); }
    }
    for (const q of this._sets) dark = Math.max(dark, q.render(dt, cam));
    dark = Math.max(dark, this.big.render(this.s.cam.inFirst));
    const dn = this.s.arena.dayNight;
    if (dn) dn.dark = dark;
    for (const p of this.props) {
      if (!p.on || p.wait > 0) continue;
      const u = p.t / p.life;
      if (p.hand) {
        const k = Math.min(1, p.t / 0.18) * Math.min(1, (p.life - p.t) / 0.22);
        const sq = p.who && p.life - p.t < 0.6 ? 0.88 : 1;
        this.hands.push(p.x, p.y - (1 - k) * 3 * p.s, p.z, p.s * sq, p.s, p.s * sq, Math.sin(p.t * 5 + p.a) * 0.06, p.a, Math.cos(p.t * 4 + p.a) * 0.06);
        this.pools.push(p.x, p.y + 0.05, p.z, p.s * k, 1, p.s * k);
      } else {
        const k = Math.min(1, p.t / 0.08) * Math.min(1, ((1 - u) * p.life) / 0.3);
        this.spikes.push(p.x, p.y - (1 - k) * 3.3 * p.s, p.z, p.s, p.s, p.s, p.lean, p.a, 0);
      }
    }
    const h = this.s.hero;
    if (h.state.shade) {
      const c = this.s.ctrl;
      this.pools.push(this._hx ?? c.pos.x, Math.max(c.groundY, c.pos.y - 0.4) + 0.06, this._hz ?? c.pos.z, 1.1 + Math.sin(this.time * 7) * 0.08, 1, 1.1 + Math.cos(this.time * 6) * 0.08);
    }
    this.spikes.end();
    this.hands.end();
    this.pools.end();
  }

  _darkAt(d, cp) {
    if (d.k < 0.01) return 0;
    const r = Math.hypot(cp.x - d.x, cp.z - d.z);
    return d.k * Math.max(0, Math.min(1, (DOMAIN_R + 45 - r) / 45));
  }

  /** Loading screen: get every shader and buffer ready. */
  warm() {
    for (const q of [this.spikes, this.hands, this.pools]) { q.push(0, -60, 0, 1, 1, 1); q.end(); }
    const d = this.dome;
    for (const m of [d.dome, d.rim, d.sun, d.halo]) { m.position.set(0, -60, 0); m.scale.setScalar(0.1); }
    d.show(true);
    for (const q of this._sets) q.warm();
    return this.big.warm();
  }
}
