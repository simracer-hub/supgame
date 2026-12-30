// Eclipse as a TITAN: 60 m of night sky (heroes/titanLook.js), until he turns it off.
//
// The TITAN button makes him grow; while he is that big his buttons are these:
//   PUNCH   one fist comes down in front of him, and so does the building it lands on
//   STOMP   a shockwave along the ground
//   GRAB    rips up a building; tap again to THROW it where he is looking
//   BEAM    (hold) burns whatever his eyes are on
//   ROAR    everyone around is thrown back and stunned
//   LEAP    several blocks in one jump, and a crash at the end of it
// Buildings he walks into come down (Buildings.crush). Landmarks can't be destroyed, so they stop him.
//
// Owned by Shadows (game/shadows.js) as `big`. How he moves is Controller._giantStep. Friends see a
// spare value of his power-type bits and grow their copy of him themselves (GiantBody).
import { Vector3 } from 'three';
import { buildTitan, TITAN_SCALE } from '../heroes/titanLook.js';
import { sfx, ACTION_SFX } from '../audio/audio.js';
import { toast } from '../ui/dom.js';
import { ICONS } from '../input/icons.js';
import { consume, input } from '../input/inputState.js';
import { emit } from '../core/events.js';
import { damp } from '../core/math.js';

const GOLD = 0xffc533, PURPLE = 0x8a3cff, VIOLET = 0xb07bff, DUST = 0x9a948c;
export const TITAN_TYPE = 4; // in the bits that say which power type he has picked
export const TITAN_PAGE = {
  // button: [icon, label]
  nova: ['roar', 'ROAR'], blast: ['eyebeam', 'BEAM'], slam: ['stomp', 'STOMP'], grip: ['lift', 'GRAB'],
};
export const TITAN_LOOK = { bg: ['#4b3aa0', '#07040f'], fg: '#ffd66b' };
/** Not for a titan: hidden, and presses on a keyboard or controller do nothing. */
const HIDDEN = ['warp', 'freeze', 'slow', 'fast', 'rewind', 'descend', 'dodge', 'first', 'shadow', 'void', 'ruin'];
const DEAD = [...HIDDEN, 'umbra', 'jump', 'move'];

const GROW = 2.5, SHRINK = 1.1;
const SMALL = 1.05 / TITAN_SCALE; // his usual size, as a share of the titan's
export const RADIUS = 8;
const STEP = Math.PI; // of the leg swing: one foot after the other
const EYE_X = 1.6, EYE_FWD = 4.4;
const BEAM_R = 340, BEAM_TICK = 0.12, BURN = 0.5; // seconds on a building until it gives way
const HOLD_H = 46, HOLD_W = 46; // the biggest building he can pick up

const TREAD_HIT = Object.freeze({ kb: 9, up: 9, noStop: true, noBld: true, netMax: 16, pop: 'STOMPED!' });
const PUNCH_HIT = Object.freeze({ kb: 20, up: 12, noBld: true, netMax: 30, pop: 'WHAM!' });
const STOMP_HIT = Object.freeze({ kb: 20, up: 15, noBld: true, netMax: 28, pop: 'STOMP!' });
const LAND_HIT = Object.freeze({ kb: 22, up: 16, noBld: true, netMax: 32, pop: 'CRASH!' });
const ROAR_HIT = Object.freeze({ kb: 24, up: 6, stun: 3, noBld: true, netMax: 8, pop: 'ROAR!' });
const BEAM_HIT = Object.freeze({ kb: 4, up: 2, noStop: true, noBld: true, netMax: 5 });

const ease = (k) => k * k * (3 - 2 * k);
const sizeAt = (k) => SMALL + (1 - SMALL) * ease(Math.max(0, Math.min(1, k)));

/** The big body, his own or a friend's: growing, shrinking, and where his feet come down. */
export class GiantBody {
  constructor(session, x = 0, y = 0, z = 0) {
    this.s = session;
    this.rig = buildTitan();
    this.rig.onPlay = (n) => { const p = this.rig.root.position, q = ACTION_SFX[n]; if (q) sfx(q, p.x, p.y + 30, p.z, 1); };
    this.rig.root.position.set(x, y, z);
    this.k = 0;
    this.up = false;
    this.foot = 0;
    this.setSize();
  }

  setSize() {
    this.size = sizeAt(this.k);
    this.rig.root.scale.setScalar(this.size);
    this.eye = this.rig.eyeHeight * this.size;
  }

  start(x, y, z) {
    this.up = true;
    this.k = 0;
    this.setSize();
    this.rig.root.position.set(x, y, z);
    this.s.scene.add(this.rig.root);
    const fx = this.s.fx;
    for (let i = 0; i < 3; i++) fx.ring(x, y + 0.4 + i, z, 1, 30 + i * 16, 0.8 + i * 0.25, i & 1 ? GOLD : PURPLE, 3, 3);
    fx.beam(x, y, z, x, y + 170, z, 3.2, VIOLET, 1.1, 2.6);
    fx.burst(x, y + 1, z, 50, 26, 1.2, 0.5, PURPLE);
    this.dust(x, y, z, 14, 5, 16);
    this.shake(x, z, 0.7);
    sfx('titan', x, y, z, 1);
  }

  /** true when he is all the way up (or, shrinking, all the way back). */
  step(dt, fast = 1) {
    const was = this.k;
    this.k = this.up ? Math.min(1, was + dt / GROW) : Math.max(0, was - (dt / SHRINK) * fast);
    if (this.k === was) return false;
    this.setSize();
    if (this.up && this.k === 1) {
      const p = this.rig.root.position;
      this.s.fx.ring(p.x, p.y + 1, p.z, 6, 80, 1.1, GOLD, 4, 3);
      this.dust(p.x, p.y, p.z, 22, 10, 24);
      this.shake(p.x, p.z, 0.8);
      sfx('giantRoar', p.x, p.y + 40, p.z, 0.9);
      return true;
    }
    return !this.up && this.k === 0;
  }

  remove() {
    this.k = 0;
    this.up = false;
    this.rig.release?.();
    this.rig.raise = 0;
    this.rig.bones.head.visible = true;
    this.rig.root.removeFromParent();
  }

  /** The feet: which one just came down, or 0. */
  tread(c) {
    const n = Math.floor((c.distance * this.rig.def.rig.stride) / STEP + 0.5);
    if (n === this.foot) return 0;
    this.foot = n;
    if (!c.grounded || this.k < 0.6) return 0;
    const side = n & 1 ? 1 : -1, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    this.fx = c.pos.x + fx * 7 - fz * side * 4.5;
    this.fz = c.pos.z + fz * 7 + fx * side * 4.5;
    const x = this.fx, y = c.pos.y, z = this.fz, F = this.s.fx;
    F.ring(x, y + 0.3, z, 2, 15, 0.5, DUST, 2.4, 1.4);
    this.dust(x, y, z, 7, 4, 9);
    this.shake(x, z, 0.24);
    sfx('tread', x, y, z, 1);
    return side;
  }

  dust(x, y, z, n, r, sp) {
    const D = this.s.buildings.debris;
    if (!D) return;
    const k = this.s.gr.tier?.name === 'low' ? 0.5 : 1;
    n = Math.round(n * k);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.5, v = sp * (0.6 + Math.random() * 0.6);
      D.puff(x + Math.sin(a) * r, y + 0.8 + Math.random() * 1.5, z - Math.cos(a) * r, Math.sin(a) * v, 1 + Math.random() * 2, -Math.cos(a) * v, 1.6 + Math.random() * 1.6, 1.8, 6.5);
    }
  }

  /** Felt less the further off you are. */
  shake(x, z, amt) {
    const p = this.s.ctrl.pos, d = Math.hypot(p.x - x, p.z - z);
    if (d < 180) this.s.shake.add(amt * (1 - d / 180));
  }

  dispose() {
    this.remove();
    this.rig.root.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose?.(); });
  }
}

export class Titan {
  constructor(session, army) {
    this.s = session;
    this.army = army;
    this.body = null; // made the first time (or on the loading screen)
    this.on = false; // big, or on the way there
    this.small = null; // his usual body, put away
    this.radius = RADIUS;
    this.cd = { nova: 0, blast: 0, slam: 0, grip: 0, leap: 0 };
    this.held = null; // the building in his hands
    this.beams = null;
    this.beamT = 0;
    this.burn = { i: -1, t: 0 };
    this.todo = null; // a blow on its way: { t, what }
    this._todo = { t: 0, what: '' };
    this.air = false;
    this.pushT = 0;
    this.freeT = 0;
    this.fast = 1;
    this._hit = [];
    this._blocks = (i) => this.stops(i);
  }

  get k() { return this.body && this.on ? ease(this.body.k) : 0; }

  /** Is this box too much even for him? (landmarks, the edge of the map; he steps over anything low or thin) */
  stops(i) {
    const w = this.s.arena.world, h = w.maxY[i] - w.minY[i];
    if (h < 9 || w.minY[i] > 9) return false;
    if (Math.min(w.maxX[i] - w.minX[i], w.maxZ[i] - w.minZ[i]) < 3) return false;
    return !this.s.buildings.builder || this.s.buildings._root(i) < 0;
  }

  // ------------------------------------------------------------------ up and down
  toggle(h) {
    if (this.on) {
      if (this.body.up && this.body.k >= 1) this.shrink();
      return;
    }
    const s = this.s, m = s.missions;
    if (!this.army.allowed) return toast('Only your first powers in this game mode');
    if (!s.isCity || s.rides?.seated || m.locked || m._onFortress?.()) return toast('Not enough room here');
    if (h.ko > 0 || h.awe > 0) return;
    this.grow(h);
  }

  grow(h) {
    const s = this.s, c = h.ctrl, a = this.army;
    // everything else he had going ends here (his army stays)
    h.channelEnd();
    s.grip.reset(h);
    if (h.state.shade) a._unshade(h, false);
    a.closeSkies();
    for (const q of a._sets) q.clear();
    Object.assign(h.state, { frozen: false, tm: 0, back: false, warpArmed: 0, slamPending: false, rushOn: false, rushTop: false });
    h.wantsTap = false;
    s._unfreeze();
    if (!this.body) this.body = new GiantBody(s);
    const b = this.body, p = c.pos;
    this.on = true;
    this.fast = 1;
    this.small = h.rig;
    this.small.root.removeFromParent();
    b.rig.ptype = 0;
    h.rig = b.rig;
    h.giant = this;
    b.foot = Math.floor((c.distance * b.rig.def.rig.stride) / STEP + 0.5);
    b.start(p.x, p.y, p.z);
    c.dashT = 0;
    c.vel.set(0, Math.min(0, c.vel.y), 0);
    c.giant = { blocks: this._blocks };
    c.giantHold = true;
    if (c.pos.y - c.groundY > 5) c.grounded = false;
    c.sprint = false;
    this.air = !c.grounded;
    h.applyTraversal();
    s.cam.setLockTarget(null);
    a.dress();
    toast('TITAN');
    emit('void', 'grow');
  }

  shrink(fast = 1) {
    if (!this.on || !this.body.up) return;
    const h = this.s.hero, p = h.ctrl.pos;
    this.body.up = false;
    this.fast = fast;
    this.letGo(h);
    this.todo = null;
    h.ctrl.giantHold = true;
    this.s.fx.ring(p.x, p.y + 0.5, p.z, 40, 1, 0.9, PURPLE, 3, 3);
    this.s.fx.ring(p.x, p.y + 30, p.z, 24, 1, 0.9, GOLD, 2, 3);
    this.body.dust(p.x, p.y, p.z, 12, 6, 12);
    sfx('umbra', p.x, p.y, p.z, 1);
    if (h.ko <= 0) emit('void', 'shrink');
  }

  /** His usual size again, right now. land: find him somewhere to stand. */
  end(land = true) {
    if (!this.on) return;
    const s = this.s, h = s.hero, c = h.ctrl;
    this.letGo(h);
    this.on = false;
    this.todo = null;
    this.body.remove();
    h.rig = this.small;
    this.small = null;
    h.giant = null;
    h.eyeHeight = h.rig.eyeHeight;
    c.giant = null;
    c.giantHold = false;
    c.sprint = false;
    s.scene.add(h.rig.root);
    h.rig.root.position.copy(c.pos);
    h.applyTraversal();
    if (land) this.settle(c);
    this.army.dress();
    for (const k of HIDDEN) this.s.buttons?.setVisible(k, true);
  }

  /** Never inside a building or a heap of rubble. */
  settle(c) {
    const w = this.s.arena.world, p = c.pos, x0 = p.x, z0 = p.z;
    c.vel.set(0, 0, 0);
    for (let r = 0; r <= 90; r += 3) {
      const n = r ? 12 : 1;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + r, x = x0 + Math.sin(a) * r, z = z0 - Math.cos(a) * r;
        if (Math.abs(z) > 760 || x > 760) continue;
        const g = w.groundHeight(x, z, 0.9, 3.5);
        if (w.groundHeight(x, z, 1.2, 1e3) > g + 1.2) continue;
        const y = Math.max(p.y, g) > g + 3 ? p.y : g + 0.02; // (still falling: carry on from there)
        c.teleport(x, y, z, c.heading);
        return;
      }
    }
  }

  clear() {
    this.end(false);
    if (this.army.others.size === 0) this.s.arena.setGiant?.(0);
  }

  letGo(h) {
    this.beamOff(h);
    if (this.held) { this.s.buildings.drop(this.held); this.held = null; }
    h.rig.release?.();
  }

  // ------------------------------------------------------------------ buttons
  /** From Shadows.buttons, in place of everything else. */
  buttons(h, dt) {
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
    const ready = this.body.up && this.body.k >= 1 && !this.todo;
    const leap = consume('fly') || input.btn.jump.buffer > 0;
    for (const k of DEAD) consume(k);
    for (const k of ['nova', 'slam', 'grip', 'blast']) if (consume(k) && ready && !this.cd[k]) this.press(k, h);
    if (leap && ready && !this.cd.leap && h.ctrl.grounded) this.leap(h);
    const beam = ready && h.stun <= 0 && input.btn.blast.held && !this.held;
    if (beam) this.beam(h, dt);
    else this.beamOff(h);
  }

  press(k, h) {
    if (k === 'nova') this.blow(h, 'roar', 1.5, 0.28, 2.2);
    else if (k === 'slam') this.blow(h, 'stomp', 1, 0.52, 1.1);
    else if (k === 'grip') this.held ? this.hurl(h) : this.grab(h);
  }

  /** Start a move whose blow lands `at` (0..1) of the way through it. */
  blow(h, name, dur, at, cd) {
    if (this.held && name !== 'roar') return;
    h.faceAim();
    h.rig.play(name, dur);
    this.todo = this._todo;
    this.todo.t = dur * at;
    this.todo.what = name;
    const key = name === 'roar' ? 'nova' : 'slam';
    this.cd[key] = this.max = cd;
    h.ctrl.giantHold = h.ctrl.grounded;
  }

  /** The PUNCH button (Hero._punch asks him first). */
  punch(h) {
    h.cd.punch = 0.75;
    if (this.todo || !this.body.up || this.body.k < 1 || this.held) return;
    h.faceAim();
    h.rig.play('pound', 0.8);
    this.todo = this._todo;
    this.todo.t = 0.8 * 0.5;
    this.todo.what = 'pound';
  }

  leap(h) {
    const c = h.ctrl, m = input.moveMag > 0.2;
    if (m) this.s.cam.forwardXZ(_f), this.s.cam.rightXZ(_r);
    let x = m ? _r.x * input.moveX + _f.x * input.moveY : Math.sin(c.heading), z = m ? _r.z * input.moveX + _f.z * input.moveY : -Math.cos(c.heading);
    const L = Math.hypot(x, z) || 1;
    x /= L; z /= L;
    c.heading = Math.atan2(x, -z);
    c.vel.set(x * 48, 60, z * 48);
    c.grounded = false;
    c.pos.y += 0.2;
    this.air = true;
    this.cd.leap = 0.5;
    const p = c.pos;
    this.s.fx.ring(p.x, p.y + 0.4, p.z, 3, 34, 0.6, DUST, 3, 1.6);
    this.body.dust(p.x, p.y, p.z, 14, 5, 16);
    this.s.shake.add(0.4);
    sfx('whump', p.x, p.y, p.z, 1);
    sfx('tread', p.x, p.y, p.z, 1);
    this.army.s.net?.shadeFx?.('tleap', p.x, p.y, p.z, c.heading, 0);
  }

  grab(h) {
    const s = this.s, B = s.buildings, w = s.arena.world, p = h.ctrl.pos;
    h.faceAim();
    const n = B.near(p.x + h.fwd.x * 26, p.y, p.z + h.fwd.z * 26, 26, this._hit);
    let best = -1, bd = 1e9;
    for (let k = 0; k < n; k++) {
      const i = this._hit[k];
      if (!B.canLift(i) || w.maxY[i] - w.minY[i] > HOLD_H || Math.max(w.maxX[i] - w.minX[i], w.maxZ[i] - w.minZ[i]) > HOLD_W) continue;
      const d = Math.hypot((w.minX[i] + w.maxX[i]) / 2 - p.x - h.fwd.x * 22, (w.minZ[i] + w.maxZ[i]) / 2 - p.z - h.fwd.z * 22);
      if (d < bd) { bd = d; best = i; }
    }
    const r = best >= 0 ? B.lift(best) : null;
    if (!r) return toast(n ? 'That one is too big to pick up' : 'Walk up to a building to grab it');
    this.held = r;
    r.heavy = true;
    this.cd.grip = 0.6;
    h.rig.hold('lift');
    this.body.dust(r.x, p.y, r.z, 12, r.R, 10);
    s.shake.add(0.5);
    sfx('collapse', r.x, p.y + 4, r.z, 0.7);
  }

  hurl(h) {
    const r = this.held, a = h.aim;
    this.held = null;
    this.cd.grip = 0.8;
    h.rig.release();
    h.faceAim();
    h.rig.play('throw', 0.6);
    // a flat, heavy throw; looking up sends it further
    this.s.buildings.throw(r, a.x * 82, a.y * 70 + 13, a.z * 82);
    this.s.shake.add(0.3);
    sfx('throw', r.x, r.y, r.z, 1);
  }

  // ------------------------------------------------------------------ BEAM
  beam(h, dt) {
    const s = this.s, p = h.ctrl.pos, w = s.arena.world, a = _aim.copy(h.aim);
    if (!s.cam.fpWanted && !s.cam.lockTarget) a.y -= 0.24; // (his chin down: a level look goes over the rooftops)
    a.normalize();
    if (!this.beams) {
      h.faceAim();
      h.rig.hold('eyes');
      const f = () => s.fx.beam(p.x, p.y + 58, p.z, p.x, p.y, p.z, 0.95, GOLD, -0.2, 4);
      this.beams = [f(), f(), s.fx.beam(p.x, p.y + 58, p.z, p.x, p.y, p.z, 2.4, PURPLE, -0.2, 1.6)];
      this.beamT = 0;
      emit('void', 'eyebeam');
    }
    h.ctrl.heading = Math.atan2(h.aim.x, -h.aim.z);
    const ex = p.x + a.x * EYE_FWD, ey = p.y + this.body.eye - 1.4, ez = p.z + a.z * EYE_FWD;
    const d = Math.min(BEAM_R, w.raycast(ex, ey, ez, a.x, a.y, a.z, BEAM_R, 0.6, 16)), box = d < BEAM_R - 0.5 ? w.hitIndex : -1;
    const x = ex + a.x * d, y = ey + a.y * d, z = ez + a.z * d;
    const L = Math.hypot(a.x, a.z) || 1, rx = -a.z / L, rz = a.x / L;
    for (let i = 0; i < 3; i++) {
      const o = i === 0 ? EYE_X : i === 1 ? -EYE_X : 0;
      s.fx.setBeam(this.beams[i], ex + rx * o, ey, ez + rz * o, x, y, z);
    }
    h.rig.heat = damp(h.rig.heat || 0, 1, 8, dt);
    if (Math.random() < 0.7) s.fx.burst(x, y, z, 5, 14, 0.5, 0.35, Math.random() < 0.5 ? GOLD : VIOLET);
    this.beamT -= dt;
    if (this.beamT > 0) return;
    this.beamT = BEAM_TICK;
    s.shake.add(0.05);
    if (d < BEAM_R - 0.5) {
      s.combat.hitSphere(x, y, z, 5.5, 26, BEAM_HIT);
      s.fx.ring(x, y + 0.3, z, 1, 8, 0.35, GOLD, 2, 3, box >= 0, Math.atan2(a.x, -a.z));
      this.body.dust(x, y, z, 1, 1, 6);
    }
    // whoever is in the way of it, further up
    const ts = s.combat.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i], q = t.position;
      if (!t.alive) continue;
      const ty = q.y + t.height * 0.5, u = Math.max(0, Math.min(d, (q.x - ex) * a.x + (ty - ey) * a.y + (q.z - ez) * a.z));
      const e = (ex + a.x * u - q.x) ** 2 + (ey + a.y * u - ty) ** 2 + (ez + a.z * u - q.z) ** 2;
      if (e < (2.5 + t.radius) ** 2 && u < d - 5) s.combat.damage(t, t.netPlayer ? BEAM_HIT.netMax : 26, BEAM_HIT, ex, ez);
    }
    // a building only lasts so long
    const root = box >= 0 && s.buildings.builder ? s.buildings._root(box) : -1;
    if (root !== this.burn.i) { this.burn.i = root; this.burn.t = 0; }
    this.burn.t += BEAM_TICK;
    if (root >= 0 && this.burn.t >= BURN) { s.buildings.crush(root); this.burn.i = -1; }
    s.net?.shadeFx?.('tbeam', x, y, z, 0, 0);
  }

  beamOff(h) {
    if (!this.beams) return;
    for (const b of this.beams) this.s.fx.endBeam(b);
    this.beams = null;
    this.burn.i = -1;
    if (h.rig.a.holdName === 'eyes') h.rig.release();
  }

  // ------------------------------------------------------------------ blows
  strike(what, h) {
    const s = this.s, p = h.ctrl.pos, cb = s.combat;
    let x = p.x, z = p.z;
    if (what === 'pound') { x += h.fwd.x * 24; z += h.fwd.z * 24; }
    if (what === 'stomp') { x += h.fwd.x * 6 + h.right.x * 4; z += h.fwd.z * 6 + h.right.z * 4; }
    const y = p.y;
    this.show(what, x, y, z);
    s.net?.shadeFx?.('t' + what, x, y, z, h.ctrl.heading, 0);
    if (what === 'pound') {
      cb.hitSphere(x, y + 1, z, 15, 80, PUNCH_HIT);
      this.fell(x, y, z, 11, 2);
    } else if (what === 'stomp') {
      cb.hitSphere(x, y + 1, z, 40, 60, STOMP_HIT);
      this.fell(x, y, z, 20, 4);
    } else if (what === 'land') {
      cb.hitSphere(x, y + 1, z, 44, 80, LAND_HIT);
      this.fell(x, y, z, 19, 5);
    } else cb.hitSphere(x, y + 3, z, 88, 14, ROAR_HIT);
  }

  /** Bring down whatever stands within r. */
  fell(x, y, z, r, max) {
    const B = this.s.buildings, n = Math.min(max, B.near(x, y, z, r, this._hit));
    for (let k = 0; k < n; k++) B.crush(this._hit[k]);
  }

  /** What a blow looks like (his own, or a friend's). */
  show(what, x, y, z) {
    const fx = this.s.fx, b = this.body || (this.body = new GiantBody(this.s));
    if (what === 'roar') {
      for (let i = 0; i < 4; i++) fx.ring(x, y + 2 + i * 14, z, 4, 92 - i * 8, 0.8 + i * 0.12, i & 1 ? GOLD : VIOLET, 3, 3);
      b.dust(x, y, z, 24, 10, 34);
      b.shake(x, z, 1);
      sfx('giantRoar', x, y + 40, z, 1);
      return;
    }
    const R = what === 'pound' ? 20 : 44;
    fx.ring(x, y + 0.4, z, 1.5, R, 0.6, PURPLE, 4, 3);
    fx.ring(x, y + 0.6, z, 1, R * 0.7, 0.5, GOLD, 3, 3);
    fx.ring(x, y + 0.3, z, 2, R * 1.15, 0.9, DUST, 4, 1.4);
    fx.burst(x, y + 1, z, 34, 24, 0.9, 0.7, DUST, false, 14, 10);
    fx.burst(x, y + 1, z, 20, 30, 0.6, 0.3, GOLD, true, 8, 6);
    b.dust(x, y, z, what === 'pound' ? 12 : 22, 4, what === 'pound' ? 14 : 26);
    this.s.buildings.debris?.chip(x, y + 1, z, 16, 18, 0.5, 0x6b655e);
    b.shake(x, z, what === 'pound' ? 0.6 : 0.9);
    sfx('boom', x, y + 2, z, 1);
    sfx('tread', x, y, z, 1);
  }

  /** Something a friend's titan did (see Shadows.showFx). */
  showFx(k, x, y, z) {
    if (k === 'tpound' || k === 'tstomp' || k === 'tland' || k === 'troar') this.show(k.slice(1), x, y, z);
    else if (k === 'tleap') {
      this.s.fx.ring(x, y + 0.4, z, 3, 34, 0.6, DUST, 3, 1.6);
      sfx('tread', x, y, z, 1);
    } else if (k === 'tbeam') {
      const p = this.nearest(x, z);
      if (p) for (let i = 0; i < 2; i++) this.s.fx.beam(p.x, p.y + 57, p.z, x, y, z, i ? 2.4 : 1, i ? PURPLE : GOLD, 0.2, i ? 1.6 : 4);
      this.s.fx.burst(x, y, z, 6, 14, 0.5, 0.35, GOLD);
    } else return false;
    return true;
  }

  /** The nearest titan that is someone else. */
  nearest(x, z) {
    let best = null, bd = 1e12;
    for (const q of this.s.net?.players || []) {
      const rp = q?.rp;
      if (!rp?.big) continue;
      const p = rp.ctrl.pos, d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ------------------------------------------------------------------ per step
  step(dt) {
    if (!this.on) return;
    const s = this.s, h = s.hero, c = h.ctrl, b = this.body, p = c.pos;
    if (!this.army.allowed || s.missions._onFortress?.() || s.rides?.seated) return this.end();
    if (h.ko > 0 && b.up) this.shrink(2);
    const done = b.step(dt, this.fast);
    h.eyeHeight = b.eye;
    if (done && !b.up) return this.end();
    if (done) c.giantHold = false;
    if (dt <= 0) return;
    if (this.todo && (this.todo.t -= dt) <= 0) {
      this.strike(this.todo.what, h);
      this.todo = null;
      this.freeT = 0.3;
    }
    if (b.up && b.k >= 1 && c.giantHold && !this.todo && (this.freeT -= dt) <= 0) c.giantHold = false;
    // coming down from a LEAP (or from wherever he was when he grew)
    if (!c.grounded) this.air = true;
    else if (this.air) {
      this.air = false;
      if (b.k > 0.5) this.strike('land', h);
    }
    if (b.tread(c)) s.combat.hitSphere(b.fx, p.y + 1, b.fz, 11, 45, TREAD_HIT);
    // whatever his legs run into
    if (b.k > 0.35) {
      this.fell(p.x, p.y, p.z, RADIUS * ease(b.k) + 0.5, 1);
      this.pushT -= dt;
      if (this.pushT <= 0) {
        this.pushT = 0.2;
        if (p.y - c.groundY < 4) s.combat.hitSphere(p.x, p.y + 1, p.z, 9, 12, TREAD_HIT);
      }
    }
    if (this.held) {
      const r = this.held;
      if (r.state !== 1) this.held = null;
      else s.buildings.holdAt(r, p.x + h.fwd.x * 6, p.y + 71 + r.h / 2, p.z + h.fwd.z * 6);
    }
    if (!this.beams && h.rig.heat) h.rig.heat = damp(h.rig.heat, 0, 4, dt);
  }

  /** Nothing is rebuilt where a friend's titan is standing. */
  stepOthers() {
    const l = this.s.buildings.giants;
    l.length = 0;
    const ps = this.s.net?.players;
    if (ps) for (let i = 0; i < ps.length; i++) if (ps[i]?.rp?.big) l.push(ps[i].rp.ctrl.pos);
  }

  updateHud(B) {
    B.get('colossus').setVisible(this.army.allowed && this.s.isCity);
    B.get('colossus').setActive(this.on);
    B.get('colossus').setLabel(this.on ? 'SHRINK' : 'TITAN');
    B.get('fly').setLabel(this.on ? 'LEAP' : 'FLY');
    for (const k of HIDDEN) B.get(k).setVisible(!this.on && (this.army.allowed || !TYPE_KEYS.includes(k)));
    if (!this.on) return;
    B.get('nova').setCooldown(this.cd.nova / 2.2);
    B.get('slam').setCooldown(this.cd.slam / 1.1);
    B.get('grip').setCooldown(this.cd.grip / 0.8);
    B.get('grip').setLabel(this.held ? 'THROW' : 'GRAB');
    B.get('grip').setActive(!!this.held);
    B.get('blast').setCooldown(0);
    B.get('blast').setActive(!!this.beams);
    B.get('warp').setCooldown(0);
  }

  /** How dark the sky is while he grows. first: the camera is in his eyes. */
  render(first) {
    const s = this.s, b = this.body;
    s.arena.setGiant?.(this.k);
    if (!this.on) return 0;
    const r = b.rig;
    r.sunDir = s.arena.dayNight?.sunDir;
    r.bones.head.visible = !first;
    r.raise = first ? 1.2 : 0;
    return Math.sin(Math.PI * Math.min(1, b.k * 0.92)) * 0.8;
  }

  /** Loading screen: a finished body, so nothing has to be made or compiled in the middle of a fight. */
  warm() {
    this.body = this.body || new GiantBody(this.s);
    const r = this.body.rig.root;
    r.scale.setScalar(0.03);
    this.s.scene.add(r);
    r.position.copy(this.s.ctrl.pos);
    return () => this.body.remove();
  }
}
const TYPE_KEYS = ['first', 'shadow', 'void', 'ruin'];
const _f = new Vector3(), _r = new Vector3(), _aim = new Vector3();
