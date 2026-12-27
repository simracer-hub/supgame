// Eclipse's VOID powers: one of the power types he can pick (powerTypes.js).
//
//   FARAWAY   everything slows down the closer it gets to him, and never arrives (stays on)
//   SINK      a dark star that drags enemies, cars and rubble into itself; it goes where he looks
//   FLARE     the opposite: a burning star that throws everything away
//   CORONA    the two pressed together: an eclipse that rubs out whatever is in its way
//   STARWELL  opens a place with no edges: whoever is inside just stands and stares
//   ALL-SEE   everyone, even through walls
//   BLINK     straight to whoever he's looking at
//   MEND      heals him
//   CRUSH     punches land heavier, and now and then one of them goes BLACKOUT
//
// Owned by Shadows (game/shadows.js), which hands over the buttons, the clock and the network.
import {
  Mesh, SphereGeometry, TorusGeometry, CapsuleGeometry, CircleGeometry, MeshBasicMaterial, InstancedMesh, Matrix4, Vector3,
  AdditiveBlending, BackSide, GreaterDepth, DynamicDrawUsage,
} from 'three';
import { sfx } from '../audio/audio.js';
import { toast } from '../ui/dom.js';
import { damp } from '../core/math.js';
import { PROJ_ORB, END_BOOM } from '../fx/effects.js';
import { bakeSky, skyMaterials } from './voidSky.js';

const VIOLET = 0x7a3cff, PALE = 0xc9a8ff, GOLD = 0xffc533, HOT = 0xff7a2a;
export const VOID_PAGE = {
  // button: [icon, label, method, cooldown]
  nova: ['well', 'STARWELL', 'starwell', 1], blast: ['flare', 'FLARE', 'flare', 0.35], slam: ['sink', 'SINK', 'sink', 0.5], warp: ['warp', 'BLINK', 'blink', 0.25],
  grip: ['corona', 'CORONA', 'corona', 2.2], freeze: ['far', 'FARAWAY', 'faraway', 0.3], slow: ['allsee', 'ALL-SEE', 'allSee', 0.3], fast: ['mend', 'MEND', 'mend', 3], rewind: ['crush', 'CRUSH', 'crush', 0.3],
};
const KEYS = Object.keys(VOID_PAGE);

const FAR_R = 6, FAR_MIN = 1.7; // where things begin to slow down; as near as they ever get
const SINK_R = 17, SINK_LIFE = 3;
const WELL_R = 34, WELL_LIFE = 11;
const COR_SPEED = 62, COR_RANGE = 170, COR_CHARGE = 0.85, COR_R = 3.4;
const SEE_R = 140, SEE_MAX = 64;

const SINK_HIT = { tick: true, pull: new Vector3(), pullT: 0.3, pullForce: 45, kb: 0, up: 0, noStop: true, noBld: true };
const POP_HIT = Object.freeze({ kb: 4, up: 13, pop: 'CRUNCH!' });
const FLARE_HIT = Object.freeze({ kb: 34, up: 9, pop: 'AWAY!' });
const COR_HIT = Object.freeze({ kb: 6, up: 3, pop: 'ERASED!', noStop: true });
const COR_AREA = Object.freeze({ kb: 14, up: 5, noStop: true });
const WELL_HIT = Object.freeze({ tick: true, kb: 0, up: 0, stun: 1.3, noStop: true, army: true, noBld: true });
const CRUSH_HIT = Object.freeze({ kb: 2, up: 0, noStop: true, army: true, noBld: true });
const BLACK_HIT = Object.freeze({ kb: 15, up: 7, noStop: true, army: true });

const _p = new Vector3(), _v = new Vector3(), _m = new Matrix4();

/** A star: a ball, a glow round it and a ring that always faces the camera. */
class Star {
  constructor(scene, core, glow, ring) {
    const mk = (g, o) => {
      const m = new Mesh(g, new MeshBasicMaterial({ toneMapped: false, fog: false, ...o }));
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    };
    this.parts = [
      mk(new SphereGeometry(1, 20, 14), { color: core }),
      mk(new SphereGeometry(1.5, 20, 14), { color: glow, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false, side: BackSide }),
      mk(new TorusGeometry(1.25, 0.07, 6, 40), { color: ring, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false }),
    ];
    this.x = this.y = this.z = 0;
    this.r = 0;
    this.on = false;
  }

  at(x, y, z, r) {
    this.x = x; this.y = y; this.z = z; this.r = r;
    this.on = true;
  }

  render(cam, t) {
    for (const m of this.parts) {
      m.visible = this.on;
      if (!this.on) continue;
      m.position.set(this.x, this.y, this.z);
      m.scale.setScalar(this.r * (1 + Math.sin(t * 23) * 0.04));
    }
    if (this.on) this.parts[2].quaternion.copy(cam.quaternion);
  }
}

/** STARWELL: solid black from outside; inside, a black hole and all of space (voidSky.js). */
class Well {
  constructor(scene) {
    const m = (this.look = skyMaterials());
    this.ball = new Mesh(new SphereGeometry(1, 40, 24), m.sky);
    this.floor = new Mesh(new CircleGeometry(1, 64), m.floor);
    this.floor.rotation.x = -Math.PI / 2;
    this.shell = new Mesh(new SphereGeometry(1, 64, 40), new MeshBasicMaterial({ color: 0x000000, fog: false }));
    this.ball.renderOrder = 3;
    this.floor.renderOrder = 2;
    this.parts = [this.ball, this.floor, this.shell];
    for (const q of this.parts) { q.visible = false; q.frustumCulled = false; scene.add(q); }
    this.x = this.y = this.z = 0;
    this.k = 0;
    this.left = 0;
    this.age = 0;
    this.top = 0;
    this.inside = 0; // how much of the light round you is the well's own (0..1)
  }

  open(x, y, z, h, world) {
    this.x = x; this.y = y; this.z = z;
    this.top = y; // the water lies over the highest kerb inside, so the street never pokes through
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4, r = Math.sqrt(i / 40) * WELL_R, g = world.groundHeight(x + Math.sin(a) * r, z + Math.cos(a) * r, 0.2, y + 0.4);
      if (g > this.top && g < y + 0.4) this.top = g;
    }
    this.left = WELL_LIFE;
    this.age = 0;
    this.look.aim(h);
  }

  has(p) {
    return this.left > 0 && (p.x - this.x) ** 2 + (p.y - this.y) ** 2 + (p.z - this.z) ** 2 < WELL_R * WELL_R;
  }

  /** p: where this screen's own hero is. Someone inside sees space; everyone else a black ball. */
  render(dt, gr, cam, p, run) {
    this.k = damp(this.k, this.left > 0 ? 1 : 0, this.left > 0 ? 6 : 9, dt);
    if (this.k <= 0.01) {
      if (this.inside || this.ball.visible || this.shell.visible) for (const m of this.parts) m.visible = false;
      this.inside = 0;
      return;
    }
    this.age += dt;
    const r = WELL_R * (0.15 + 0.85 * this.k), e = cam.position;
    const near = (q, R) => (q.x - this.x) ** 2 + (q.y - this.y) ** 2 + (q.z - this.z) ** 2 < R * R;
    const me = near(p, r);
    this.ball.visible = this.floor.visible = me;
    this.shell.visible = !me && !near(e, r + 0.5); // (the camera can trail in behind him as he walks past)
    this.inside = me ? Math.min(1, this.k * 1.2) : 0;
    for (const m of this.parts) {
      m.position.set(this.x, this.y, this.z);
      m.scale.setScalar(r);
    }
    this.floor.position.y = this.top + 0.06;
    if (!me) return;
    const f = this.look.u.foot.value;
    f.set(p.x, damp(f.y, p.y - this.y < 0.6 ? 0.25 + run * 0.75 : 0, 5, dt), p.z);
    this.look.frame(this.age, Math.min(1, this.k * 1.6), cam.fov, gr.height * Math.min(window.devicePixelRatio || 1, gr.tier.pixelRatio) * gr.scale);
  }
}

export class Voidcraft {
  constructor(session, shadows) {
    const s = (this.s = session);
    this.army = shadows;
    this.time = 0;
    this.cd = {};
    for (const k of KEYS) this.cd[k] = 0;
    this.far = false;
    this.farK = 0;
    this.see = false;
    this.heavy = false;
    this.mendT = 0;
    this.critT = 0;
    this.wellK = 0; // until the next hold on everyone inside
    // the dark star (mine, and the last one another Eclipse has out)
    this.sinkT = 0;
    this.sinkD = 20;
    this.sinkK = this.sinkA = this.sinkN = 0;
    this.star = new Star(s.scene, 0x05020c, VIOLET, PALE);
    this.starO = new Star(s.scene, 0x05020c, VIOLET, PALE);
    this.starOT = 0;
    // CORONA: two stars closing in, then the eclipse itself
    this.hot = new Star(s.scene, 0xffe2a0, HOT, GOLD);
    this.chargeT = 0;
    this.shots = [];
    for (let i = 0; i < 2; i++) this.shots.push({ on: false, mine: i === 0, star: new Star(s.scene, 0x000000, GOLD, 0xffe08a), x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, d: 0, k: 0, hit: [] });
    this.well = new Well(s.scene);
    this.wellO = new Well(s.scene);
    this.wellMine = false;
    // FARAWAY: a breath of colour round him
    const sg = new SphereGeometry(1, 28, 18), sm = new MeshBasicMaterial({ color: PALE, transparent: true, opacity: 0.07, blending: AdditiveBlending, depthWrite: false, side: BackSide, fog: false });
    this.shell = new Mesh(sg, sm);
    this.shellO = new Mesh(sg, sm); // another Eclipse's
    this.shell.visible = this.shellO.visible = false;
    s.scene.add(this.shell, this.shellO);
    this.farN = 0; // until I next tell the others where it is
    this.farO = { t: 0, x: 0, y: 0, z: 0 };
    // ALL-SEE: shapes that only show where something is in the way
    this.ghosts = new InstancedMesh(new CapsuleGeometry(0.42, 1, 4, 10), new MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.75, depthWrite: false, depthFunc: GreaterDepth, fog: false, toneMapped: false }), SEE_MAX);
    this.ghosts.instanceMatrix.setUsage(DynamicDrawUsage);
    this.ghosts.frustumCulled = false;
    this.ghosts.renderOrder = 8;
    this.ghosts.count = 0;
    s.scene.add(this.ghosts);
    this.rippleT = 0;
  }

  /** Anything going on that a party game shouldn't have? */
  get busy() { return this.far || this.see || this.heavy || this.sinkT > 0 || this.chargeT > 0 || this.shots[0].on || (this.wellMine && this.well.left > 0); }

  clear() {
    this.far = this.see = this.heavy = false;
    this.sinkT = this.chargeT = this.mendT = 0;
    this.shots[0].on = this.star.on = this.hot.on = false;
    this.closeSky();
    if (this.s.hero) this.s.hero.state.far = false;
  }

  /** Leaving multiplayer. */
  clearOthers() {
    this.starOT = 0;
    this.shots[1].on = false;
    this.wellO.left = this.farO.t = 0;
  }

  // ------------------------------------------------------------------ buttons
  cool(dt) {
    for (const k of KEYS) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
  }

  press(k, h) {
    if (this.cd[k] > 0) return;
    this.cd[k] = VOID_PAGE[k][3];
    this[VOID_PAGE[k][2]](h);
  }

  updateHud(B) {
    for (const k of KEYS) B.get(k).setCooldown(this.cd[k] / VOID_PAGE[k][3]);
    B.get('nova').setActive(this.wellMine && this.well.left > 0);
    B.get('freeze').setActive(this.far);
    B.get('slow').setActive(this.see);
    B.get('rewind').setActive(this.heavy);
    B.get('slam').setActive(this.sinkT > 0);
    B.get('grip').setActive(this.chargeT > 0);
    B.get('fast').setActive(this.mendT > 0);
    B.get('blast').setActive(false);
    B.get('warp').setActive(false);
  }

  _hurts(t) { return this.army._hostile(t, true); }

  // ------------------------------------------------------------------ the powers
  faraway(h) {
    this.far = h.state.far = !this.far;
    const p = h.ctrl.pos;
    h.fx.ring(p.x, p.y + 1, p.z, this.far ? 0.4 : FAR_R, this.far ? FAR_R : 0.4, 0.5, PALE, 1.2, 3);
    sfx('far', p.x, p.y, p.z);
    toast(this.far ? 'Nothing can reach you now' : 'FARAWAY off');
  }

  allSee(h) {
    this.see = !this.see;
    const p = h.ctrl.pos;
    if (this.see) h.fx.ring(p.x, p.y + 1, p.z, 1, 60, 0.9, GOLD, 1.4, 2.5);
    sfx('far', p.x, p.y, p.z, 0.6);
    toast(this.see ? 'You can see everyone, even through walls' : 'ALL-SEE off');
  }

  crush() {
    this.heavy = !this.heavy;
    toast(this.heavy ? 'Heavy punches on' : 'Heavy punches off');
  }

  mend(h) {
    this.mendT = 1.1;
    h.rig.play('pose', 0.8);
    const p = h.ctrl.pos;
    h.fx.ring(p.x, p.y + 0.2, p.z, 2.6, 0.4, 0.7, 0x9dffb0, 1.4, 3);
    sfx('mend', p.x, p.y, p.z);
  }

  /** Who he's looking at (locked on to first), or null. */
  _aimed(h, range) {
    const lock = h.ctx.cam.lockTarget;
    if (lock && this._hurts(lock)) return lock;
    const p = h.ctrl.pos;
    const t = this.s.combat.bestTarget(p.x, p.y + 1.4, p.z, h.aim.x, h.aim.y, h.aim.z, range, 0.8);
    return t && this._hurts(t) ? t : null;
  }

  blink(h) {
    const c = h.ctrl, t = this._aimed(h, 120), w = this.army.ctx.world;
    if (t) {
      const q = t.position, d = Math.hypot(q.x - c.pos.x, q.z - c.pos.z) || 1;
      const ux = (q.x - c.pos.x) / d, uz = (q.z - c.pos.z) / d;
      // just behind them; in front if there's a wall there
      let k = t.radius + 1.6;
      if (w.raycast(q.x, q.y + 1, q.z, ux, 0, uz, k + 0.6, 0, 16) < k + 0.5) k = -k;
      const x = q.x + ux * k, z = q.z + uz * k;
      h.def.warpTo(h, x, Math.max(q.y, w.groundHeight(x, z, 0.4, q.y + 1.5)), z);
      c.heading = c.prevHeading = Math.atan2(q.x - x, -(q.z - z));
    } else {
      _p.set(c.pos.x, c.pos.y + 1.2, c.pos.z);
      const d = Math.max(0, h.cast(_p, h.aim, 45) - 1.2);
      const x = _p.x + h.aim.x * d, z = _p.z + h.aim.z * d;
      h.def.warpTo(h, x, Math.max(w.groundHeight(x, z, 0.4, _p.y + h.aim.y * d + 1), _p.y + h.aim.y * d - 1.2), z);
    }
    sfx('whoosh', c.pos.x, c.pos.y, c.pos.z, 0.6);
  }

  /** SINK (again: closes it early). */
  sink(h) {
    if (this.sinkT > 0) { this.sinkT = 0.001; return; }
    h.faceAim();
    h.rig.play('cast', 0.6);
    const p = h.ctrl.pos;
    const t = this._aimed(h, 55);
    this.sinkD = t ? Math.max(7, Math.hypot(t.position.x - p.x, t.position.y - p.y, t.position.z - p.z)) : h.ctx.crosshairPoint(_p, 32) ? Math.max(8, Math.hypot(_p.x - p.x, _p.y - p.y, _p.z - p.z) - 1.5) : 24;
    this.sinkT = SINK_LIFE;
    this.sinkK = this.sinkA = this.sinkN = 0;
    this.star.at(p.x + h.aim.x * 1.5, p.y + 1.4, p.z + h.aim.z * 1.5, 0.2);
    sfx('sink', p.x, p.y, p.z);
  }

  flare(h) {
    h.faceAim();
    h.rig.play('cast', 0.3);
    const p = h.ctrl.pos, a = h.aim;
    const x = p.x + a.x * 1.4, y = p.y + 1.4 * h.scale + a.y * 1.4, z = p.z + a.z * 1.4;
    this._flare(x, y, z, a.x, a.y, a.z, true);
    this.s.net?.shadeFx?.('flare', x, y, z, Math.atan2(a.x, -a.z), Math.asin(a.y));
    h.shake(0.2);
  }

  _flare(x, y, z, dx, dy, dz, mine) {
    const fx = this.s.fx;
    fx.projectile(PROJ_ORB, x, y, z, dx * 78, dy * 78, dz * 78, 0.55, HOT, 1.4, mine ? { end: END_BOOM, trail: 1, intensity: 4, dmg: 45, splash: 9, splashDmg: 90, hit: FLARE_HIT } : { end: END_BOOM, trail: 1, intensity: 4 });
    fx.ring(x, y, z, 0.3, 3.4, 0.3, GOLD, 1.6, 3, true, Math.atan2(dx, -dz));
    sfx('flare', x, y, z);
  }

  corona(h) {
    h.faceAim();
    h.rig.play('pose', COR_CHARGE + 0.2);
    this.chargeT = COR_CHARGE;
    const p = h.ctrl.pos;
    sfx('corona', p.x, p.y, p.z);
    h.say('Dark and light. Watch closely.', 1500);
    h.ctx.cinematic?.(0.7);
  }

  _fire(shot, x, y, z, dx, dy, dz) {
    shot.on = true;
    shot.x = x; shot.y = y; shot.z = z; shot.dx = dx; shot.dy = dy; shot.dz = dz;
    shot.d = shot.k = 0;
    shot.hit.length = 0;
    const fx = this.s.fx, a = Math.atan2(dx, -dz);
    fx.ring(x, y, z, 0.5, 14, 0.5, GOLD, 3, 3, true, a);
    fx.ring(x, y, z, 0.5, 9, 0.4, VIOLET, 3, 3, true, a);
    fx.burst(x, y, z, 40, 18, 0.7, 0.2, GOLD);
    sfx('nova', x, y, z, 0.7);
  }

  /** STARWELL (again: closes it). */
  starwell(h) {
    if (this.wellMine && this.well.left > 0) return this._endWell();
    const c = h.ctrl, a = Math.atan2(h.aim.x, -h.aim.z);
    this.army.closeSkies(); // one at a time
    const y = c.groundY > c.pos.y - 20 ? c.groundY : c.pos.y - 2;
    this.well.open(c.pos.x, y, c.pos.z, a, this.army.ctx.world);
    this.wellMine = true;
    this.wellK = 0.25;
    this.s.net?.shadeFx?.('well', c.pos.x, y, c.pos.z, a, 1);
    this._wellFx(c.pos.x, y, c.pos.z);
    h.rig.play('pose', 1.1);
    h.shake(0.5);
    h.ctx.flash(0.5);
    h.say('Look at it. All of it.', 1800);
    h.ctx.cinematic?.(1.3);
  }

  _wellFx(x, y, z) {
    this.s.fx.ring(x, y + 1, z, 1, WELL_R, 0.7, GOLD, 3, 3);
    this.s.fx.ring(x, y + 1, z, 1, WELL_R, 0.6, VIOLET, 3, 3, true, 0.6);
    sfx('well', x, y, z);
  }

  closeSky() {
    if (this.wellMine && this.well.left > 0) this._endWell();
  }

  _endWell() {
    this.well.left = 0;
    this.s.net?.shadeFx?.('well', this.well.x, this.well.y, this.well.z, 0, 0);
  }

  /** Another player's Eclipse did this. n: pitch for the shots, on/off for the well. */
  showFx(k, x, y, z, h, n) {
    const c = Math.cos(n), dx = Math.sin(h) * c, dy = Math.sin(n), dz = -Math.cos(h) * c;
    if (k === 'flare') this._flare(x, y, z, dx, dy, dz, false);
    else if (k === 'corona') this._fire(this.shots[1], x, y, z, dx, dy, dz);
    else if (k === 'well') {
      if (n > 0) { this.wellO.open(x, y, z, h, this.army.ctx.world); this._wellFx(x, y, z); } else this.wellO.left = 0;
    } else if (k === 'sink') {
      if (this.starOT <= 0) { this.starO.at(x, y, z, 0.4); sfx('sink', x, y, z); }
      this.starOT = 0.6;
      this.ox = x; this.oy = y; this.oz = z;
    } else if (k === 'far') {
      const o = this.farO;
      o.x = x; o.y = y; o.z = z;
      o.t = 0.7;
    } else if (k === 'crunch') { this.starOT = 0; this._crunch(x, y, z); }
  }

  _crunch(x, y, z) {
    const fx = this.s.fx;
    fx.ring(x, y, z, SINK_R * 0.6, 0.4, 0.3, PALE, 2, 3);
    fx.ring(x, y, z, 0.4, 10, 0.45, VIOLET, 2.5, 3, true, this.time);
    fx.burst(x, y, z, 36, 15, 0.6, 0.2, VIOLET);
    sfx('boom', x, y, z, 0.8);
  }

  /** One of his blows landed (Combat.onHit). */
  onHit(t, dmg) {
    const h = this.s.hero, q = t.position, p = h.ctrl.pos;
    if (!this.heavy || h.lastMove !== 'punch' || h.cd.punch <= 0 || (q.x - p.x) ** 2 + (q.z - p.z) ** 2 > 30) return;
    const cb = this.s.combat, y = q.y + t.height * 0.55;
    if (this.critT <= 0 && Math.random() < 0.22) {
      this.critT = 0.5;
      // BLACKOUT: black and gold lightning
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * 6.283, r = 1.5 + Math.random() * 2;
        this.s.fx.beam(q.x, y, q.z, q.x + Math.sin(a) * r, y + (Math.random() - 0.4) * 2.6, q.z - Math.cos(a) * r, 0.07, i & 1 ? GOLD : 0x2a0a55, 0.22, 3);
      }
      this.s.fx.burst(q.x, y, q.z, 14, 9, 0.7, 0.4, 0x08040f, false, 0, 1);
      this.s.fx.ring(q.x, y, q.z, 0.3, 5, 0.3, GOLD, 2, 3, true, h.ctrl.heading);
      cb.popups.word(q.x, q.y + t.height + 1, q.z, 'BLACKOUT!', '#ffc533', true);
      cb.damage(t, dmg * 2.5 + 30, BLACK_HIT, p.x, p.z);
      cb.hitstop = Math.max(cb.hitstop, 0.07);
      h.shake(0.35);
      sfx('zap', q.x, q.y, q.z, 1);
      sfx('hitHeavy', q.x, q.y, q.z, 1);
    } else {
      cb.damage(t, dmg * 0.5, CRUSH_HIT, p.x, p.z);
      this.s.fx.ring(q.x, y, q.z, 1.6, 0.2, 0.18, VIOLET, 1, 3, true, h.ctrl.heading);
    }
  }

  // ------------------------------------------------------------------ per step
  /** Things only to look at: other players' powers. */
  stepOthers(dt) {
    this.time += dt;
    if (this.wellO.left > 0) this.wellO.left -= dt;
    if (this.starOT > 0) {
      this.starOT -= dt;
      const o = this.starO, k = Math.min(1, dt * 9);
      o.x += (this.ox - o.x) * k; o.y += (this.oy - o.y) * k; o.z += (this.oz - o.z) * k;
      o.r = Math.min(1.5, o.r + dt * 2);
    }
    this.starO.on = this.starOT > 0;
    if (this.farO.t > 0) { // (the host's enemies have to slow down for a guest's FARAWAY too)
      this.farO.t -= dt;
      if (dt > 0) this._keepAway(this.farO, dt);
    }
    if (this.shots[1].on) this._stepShot(this.shots[1], dt);
  }

  step(dt) {
    const h = this.s.hero;
    this.cool(dt);
    if (this.critT > 0) this.critT -= dt;
    if (this.rippleT > 0) this.rippleT -= dt;
    if (h.ko > 0) { this.sinkT = this.chargeT = this.mendT = 0; }
    if (this.mendT > 0) {
      this.mendT -= dt;
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * dt);
      const p = h.ctrl.pos;
      if (Math.random() < 0.6) h.fx.particle(p.x + (Math.random() - 0.5) * 1.4, p.y + Math.random(), p.z + (Math.random() - 0.5) * 1.4, 0, 2, 0, 0.7, 0.07, 0, 0x9dffb0);
    }
    if (dt <= 0) return;
    if (this.far) {
      this._keepAway(h.ctrl.pos, dt);
      this.farN -= dt;
      if (this.farN <= 0) {
        this.farN = 0.2;
        this.s.net?.shadeFx?.('far', h.ctrl.pos.x, h.ctrl.pos.y, h.ctrl.pos.z, 0, 0);
      }
    }
    this._stepSink(h, dt);
    this._stepCharge(h, dt);
    if (this.shots[0].on) this._stepShot(this.shots[0], dt);
    this._stepWell(dt);
  }

  /** FARAWAY: half the way there, then half of what's left, and so on for ever. */
  _keepAway(c, dt) {
    const s = this.s, cy = c.y + 1;
    const pools = s.fx.projPools;
    for (let i = 0; i < pools.length; i++) {
      const rs = pools[i].recs;
      for (let j = 0; j < rs.length; j++) {
        const p = rs[j];
        if (!p.active || (p.edmg <= 0 && p.esplash <= 0)) continue;
        const dx = p.x - c.x, dy = p.y - cy, dz = p.z - c.z, d = Math.hypot(dx, dy, dz);
        if (d > FAR_R + 4 || d < 0.01) continue;
        const inw = -(p.vx * dx + p.vy * dy + p.vz * dz) / d;
        const most = Math.max(0, d - FAR_MIN) * 7;
        if (inw <= most) continue;
        const k = most / inw;
        p.vx *= k; p.vy *= k; p.vz *= k;
        p.grav = 0;
        if (k < 0.2 || d < FAR_MIN + 0.5) { // as good as stopped: it hangs there, then fades
          p.edmg = p.esplash = 0;
          p.end = 0;
          p.life = Math.min(p.life, 0.8);
          this._ripple(p.x, p.y, p.z, dx, dz);
        }
      }
    }
    if (s.combat.frozen) return;
    const ts = s.combat.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive || t.gripped || t.netPlayer || t.ghost || t.boss || (c !== this.farO && !this._hurts(t))) continue;
      const q = t.position, dx = q.x - c.x, dz = q.z - c.z, d = Math.hypot(dx, dz);
      if (d > FAR_R || d < 0.01 || q.y > c.y + 3 || q.y + t.height < c.y - 1) continue;
      const k = Math.max(0.12, (d - FAR_MIN) / (FAR_R - FAR_MIN));
      t.slowMul = Math.min(t.slowT > 0 ? t.slowMul : 1, k);
      t.slowT = Math.max(t.slowT, 0.12);
      if (d < FAR_MIN) {
        const out = Math.min(FAR_MIN - d, 5 * dt);
        q.x += (dx / d) * out;
        q.z += (dz / d) * out;
        this._ripple(q.x, q.y + 1.2, q.z, dx, dz);
      }
    }
  }

  _ripple(x, y, z, dx, dz) {
    if (this.rippleT > 0) return;
    this.rippleT = 0.12;
    this.s.fx.ring(x, y, z, 0.1, 0.9, 0.35, PALE, 0.6, 2.5, true, Math.atan2(dx, -dz));
  }

  /** Something hit him while FARAWAY was on (Eclipse's onDamage). */
  held(h, fx, fz) {
    const p = h.ctrl.pos, d = Math.hypot(fx - p.x, fz - p.z) || 1;
    this._ripple(p.x + ((fx - p.x) / d) * FAR_MIN, p.y + 1.2, p.z + ((fz - p.z) / d) * FAR_MIN, fx - p.x, fz - p.z);
  }

  _stepSink(h, dt) {
    const o = this.star;
    if (this.sinkT <= 0) { o.on = false; return; }
    this.sinkT -= dt;
    const s = this.s, cb = s.combat, p = h.ctrl.pos;
    // it goes where he looks
    const w = this.army.ctx.world;
    const tx = p.x + h.aim.x * this.sinkD, tz = p.z + h.aim.z * this.sinkD;
    const ty = Math.max(p.y + 1.4 + h.aim.y * this.sinkD, w.groundHeight(tx, tz, 0.3, p.y + 3 + h.aim.y * this.sinkD) + 2.4);
    const k = Math.min(1, dt * 7);
    o.at(o.x + (tx - o.x) * k, o.y + (ty - o.y) * k, o.z + (tz - o.z) * k, Math.min(1.5, o.r + dt * 2.4));
    const x = o.x, y = o.y, z = o.z;
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * 6.283, r = 4 + Math.random() * 8, e = (Math.random() - 0.4) * 6;
      const px = Math.sin(a) * r, pz = -Math.cos(a) * r;
      s.fx.particle(x + px, y + e, z + pz, -px * 2.6 - pz * 1.4, -e * 2.6, -pz * 2.6 + px * 1.4, 0.36, 0.09, 0.02, i ? VIOLET : PALE);
    }
    this.sinkK -= dt;
    if (this.sinkK <= 0) {
      this.sinkK = 0.18;
      SINK_HIT.pull.set(x, y - 0.8, z);
      for (const t of cb.targets) {
        if (!this._hurts(t)) continue;
        const q = t.position, dx = q.x - x, dy = q.y + t.height * 0.5 - y, dz = q.z - z, d = Math.hypot(dx, dy, dz);
        if (d > SINK_R) continue;
        // (backwards knockback: towards the star, and up off the ground)
        SINK_HIT.kb = -Math.min(9, 2 + d * 1.1);
        SINK_HIT.up = dy < -0.6 ? Math.min(7, 1.5 - dy * 1.6) : 0;
        cb.damage(t, 4, SINK_HIT, x, z);
      }
    }
    this.sinkA -= dt;
    if (this.sinkA <= 0) {
      this.sinkA = 0.3;
      s.dynamics.pull(x, y, z, SINK_R * 0.9);
      s.traffic.pull(x, y, z, SINK_R * 0.7);
      s.buildings.debris?.kick(x, y, z, SINK_R, -11, -0.5);
    }
    this.sinkN -= dt;
    if (this.sinkN <= 0) {
      this.sinkN = 0.2;
      s.net?.shadeFx?.('sink', x, y, z, 0, 0);
    }
    if (this.sinkT <= 0) {
      cb.hitSphere(x, y, z, 7, 70, POP_HIT);
      this._crunch(x, y, z);
      s.net?.shadeFx?.('crunch', x, y, z, 0, 0);
      h.shake(0.35);
      o.on = false;
    }
  }

  _stepCharge(h, dt) {
    this.hot.on = false;
    if (this.chargeT <= 0) return;
    this.chargeT -= dt;
    const c = h.ctrl, p = c.pos, a = h.aim, k = Math.max(0, this.chargeT / COR_CHARGE);
    c.heading = Math.atan2(a.x, -a.z);
    // dark on one side, light on the other, closing in
    const cx = p.x + a.x * 2.2, cy = p.y + 1.9 + a.y * 1.5, cz = p.z + a.z * 2.2;
    const r = 2.3 * k, rx = Math.cos(c.heading), rz = Math.sin(c.heading), sp = (1 - k) * (1 - k) * 9;
    const u = Math.cos(sp) * r, v = Math.sin(sp) * r * 0.7;
    if (this.sinkT <= 0) this.star.at(cx - rx * u, cy - v, cz - rz * u, 0.42);
    this.hot.at(cx + rx * u, cy + v, cz + rz * u, 0.42);
    if (this.chargeT > 0) return;
    this.star.on = this.sinkT > 0;
    this.hot.on = false;
    const d = 3.5;
    this._fire(this.shots[0], cx + a.x * d, cy + a.y * d, cz + a.z * d, a.x, a.y, a.z);
    this.s.net?.shadeFx?.('corona', cx + a.x * d, cy + a.y * d, cz + a.z * d, c.heading, Math.asin(a.y));
    h.rig.play('cast', 0.5);
    h.shake(0.9);
    h.ctx.flash(0.35);
  }

  _stepShot(q, dt) {
    const s = this.s, cb = s.combat, L = COR_SPEED * dt;
    // straight through buildings (the hole is bored just ahead of it)
    _p.set(q.x, q.y - 1, q.z);
    _v.set(q.dx * COR_SPEED, q.dy * COR_SPEED, q.dz * COR_SPEED);
    s.buildings.flyThrough(_p, _v, dt, q.mine);
    q.x += q.dx * L; q.y += q.dy * L; q.z += q.dz * L;
    q.d += L;
    const gy = this.army.ctx.world.groundHeight(q.x, q.z, 0.3, q.y + 1);
    if (q.y < gy + 1.2 && q.y > gy - 4) q.y = gy + 1.2; // skims along the street
    const r = COR_R * Math.min(1, 0.4 + q.d / 12) * Math.min(1, (COR_RANGE - q.d) / 14);
    q.star.at(q.x, q.y, q.z, Math.max(0.05, r * 0.8));
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 6.283;
      s.fx.particle(q.x + Math.sin(a) * r, q.y + Math.cos(a) * r, q.z + (Math.random() - 0.5) * r, -q.dx * 6, 0, -q.dz * 6, 0.5, 0.22, 0, i ? GOLD : VIOLET);
    }
    if (q.mine) {
      for (const t of cb.targets) {
        if (q.hit.includes(t) || !this._hurts(t)) continue;
        const o = t.position, dx = o.x - q.x, dy = Math.max(o.y, Math.min(o.y + t.height, q.y)) - q.y, dz = o.z - q.z, R = r + t.radius + 0.6;
        if (dx * dx + dy * dy + dz * dz > R * R) continue;
        q.hit.push(t);
        cb.damage(t, 900, COR_HIT, q.x - q.dx * 3, q.z - q.dz * 3);
        s.fx.burst(o.x, o.y + 1, o.z, 14, 9, 0.6, 0.16, GOLD);
      }
      q.k -= dt;
      if (q.k <= 0) {
        q.k = 0.09;
        cb.area(q.x, q.y, q.z, r + 0.6, 90, COR_AREA);
      }
    }
    if (q.d >= COR_RANGE) {
      q.on = q.star.on = false;
      s.fx.ring(q.x, q.y, q.z, 0.4, 12, 0.5, GOLD, 2.5, 3);
      s.fx.burst(q.x, q.y, q.z, 30, 16, 0.7, 0.22, VIOLET);
    }
  }

  _stepWell(dt) {
    const o = this.well;
    if (o.left <= 0) return;
    o.left -= dt;
    this.wellK -= dt;
    if (this.wellK > 0) return;
    this.wellK = 0.4;
    const cb = this.s.combat;
    for (const t of cb.targets) {
      if (!this._hurts(t) || !o.has(t.position)) continue;
      const q = t.position;
      cb.damage(t, 3, WELL_HIT, q.x, q.z + 0.01);
      if (!t.ghost && !t.netPlayer) { t.vel.x = t.vel.z = 0; }
      if (Math.random() < 0.25) cb.popups.word(q.x, q.y + t.height + 0.5, q.z, '\u2026', '#c9a8ff');
    }
  }

  // ------------------------------------------------------------------ drawing
  /** Returns how dark the sky should be (0..1). */
  render(dt, cam) {
    const s = this.s, h = s.hero;
    if (this.well.k > 0.01 || this.wellO.k > 0.01) bakeSky(s.gr); // (only does anything if the picture was lost)
    if (!this.shots[0].on) this.shots[0].star.on = false;
    if (!this.shots[1].on) this.shots[1].star.on = false;
    this.star.render(cam, this.time);
    this.starO.render(cam, this.time);
    this.hot.render(cam, this.time);
    for (const q of this.shots) q.star.render(cam, this.time);
    const me = s.ctrl.pos, run = Math.min(1, s.ctrl.speed / 8), dn = s.arena.dayNight;
    this.well.render(dt, s.gr, cam, me, run);
    this.wellO.render(dt, s.gr, cam, me, run);
    if (dn) { // in there, the only light is the ring of fire round the hole
      const w = this.wellO.inside > this.well.inside ? this.wellO : this.well;
      dn.well = w.inside;
      if (w.inside) dn.wellDir.copy(w.look.u.face.value);
    }
    this.farK = damp(this.farK, this.far && h.ko <= 0 && !s.cam.fpWanted ? 1 : 0, 8, dt);
    this.shell.visible = this.farK > 0.02 && !h.rig.cloaked;
    if (this.shell.visible) {
      const p = h.rig.root.position;
      this.shell.position.set(p.x, p.y + 1.05, p.z);
      this.shell.scale.setScalar((1.6 + Math.sin(this.time * 2) * 0.05) * this.farK);
    }
    const fo = this.farO, sh = this.shellO;
    sh.visible = fo.t > 0 && !this._shaded(fo);
    if (sh.visible) {
      const k = Math.min(1, dt * 8);
      if (sh.position.distanceToSquared(_p.set(fo.x, fo.y + 1.05, fo.z)) > 400) sh.position.copy(_p);
      else sh.position.lerp(_p, k);
      sh.scale.setScalar(1.6);
    }
    let n = 0;
    if (this.see && h.def.id === 'eclipse') {
      const ts = s.combat.targets, c = h.ctrl.pos;
      for (let i = 0; i < ts.length && n < SEE_MAX; i++) {
        const t = ts[i], q = t.position;
        if (!t.alive || t.unseen || (q.x - c.x) ** 2 + (q.z - c.z) ** 2 > SEE_R * SEE_R) continue;
        const e = cam.position, dx = e.x - q.x, dy = e.y - q.y - t.height * 0.5, dz = e.z - q.z, d = Math.hypot(dx, dy, dz) || 1;
        // not through his own back: anyone right behind him on the screen is in plain sight anyway
        const hx = c.x - e.x, hy = c.y + 1.1 - e.y, hz = c.z - e.z, al = -(hx * dx + hy * dy + hz * dz) / d;
        if (al > 0 && al < d && hx * hx + hy * hy + hz * hz - al * al < 1.4) continue;
        // a step nearer the camera, so only real walls count as in the way; far ones a bit bigger, to be seen at all
        const f = Math.min(d * 0.5, t.radius + 1.2) / d, k = (t.height / 1.84) * Math.max(1, d / 40);
        _m.makeScale(Math.max(k, t.radius), k, Math.max(k, t.radius));
        _m.setPosition(q.x + dx * f, q.y + t.height * 0.5 + dy * f, q.z + dz * f);
        this.ghosts.setMatrixAt(n++, _m);
      }
    }
    this.ghosts.visible = n > 0;
    if (n !== this.ghosts.count || n) {
      this.ghosts.count = n;
      this.ghosts.instanceMatrix.needsUpdate = true;
    }
    let dark = 0;
    for (const w of [this.well, this.wellO]) if (w.k > 0.01) dark = Math.max(dark, w.k * Math.max(0, Math.min(1, (WELL_R + 20 - Math.hypot(cam.position.x - w.x, cam.position.z - w.z)) / 20)));
    return dark;
  }

  /** Is that spot another player's Eclipse in SHADE? (then nothing may give them away) */
  _shaded(p) {
    const l = this.s.net?.players;
    if (l) for (const q of l) if (q?.rp?.unseen && (q.rp.ctrl.pos.x - p.x) ** 2 + (q.rp.ctrl.pos.z - p.z) ** 2 < 400) return true;
    return false;
  }

  /** Loading screen: every shader ready before the first use. */
  warm() {
    bakeSky(this.s.gr);
    this.well.look.frame(0, 1, 60, 800);
    for (const o of [this.star, this.hot]) for (const m of o.parts) { m.visible = true; m.position.set(0, -60, 0); m.scale.setScalar(0.1); }
    for (const m of [...this.well.parts, this.shell]) { m.visible = true; m.position.set(0, -60, 0); m.scale.setScalar(0.1); }
    _m.makeTranslation(0, -60, 0);
    this.ghosts.setMatrixAt(0, _m);
    this.ghosts.count = 1;
    this.ghosts.visible = true;
  }
}
