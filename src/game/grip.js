// Eclipse's GRAVITY GRIP. GRIP turns grab mode on: everything liftable glows purple
// (and the building in the middle of the screen gets a purple box). Tap a car, enemy,
// loose object or building to lift it; swipe (or tap somewhere) to throw it, relative
// to the camera. Grab mode stays on for grab after grab until GRIP is pressed with
// nothing held and nothing under the crosshair. With a keyboard, controller or in first
// person, pressing GRIP again uses whatever is under the crosshair, or throws along the
// aim when something is already held.
import { Vector3, Mesh, BoxGeometry, MeshBasicMaterial, AdditiveBlending, LineSegments, EdgesGeometry, LineBasicMaterial } from 'three';
import { input } from '../input/inputState.js';
import { gripGlow } from '../combat/enemies/crowd.js';

const K_NONE = 0, K_DYN = 1, K_TGT = 2, K_BLD = 3;
const PURPLE = 0x8a3cff;
const REACH = 120; // metres
const IMPACT = { kb: 9, up: 5, pop: 'WHAM!' };
const RAM = { kb: 8, up: 4, pop: 'BONK!' };
const _p = new Vector3();
const _d = new Vector3();
const _r = new Vector3();
const _u = new Vector3();
const _o = new Vector3();
let SEQ = 1;

export class Grip {
  /** s: the Session (camera, cam, combat, dynamics, traffic, buildings, world, fx, gr) */
  constructor(s) {
    this.s = s;
    this.mode = false;
    this.kind = K_NONE;
    this.ref = null;
    this.beam = null;
    this.hold = new Vector3();
    this.flung = [];
    this.pickBox = -1;
    this.pickT = 0;
    this.time = 0;
    this.grabbed = 0; // count (tests / stats)
    this.thrown = 0;
    // which-building highlight
    const unit = new BoxGeometry(1, 1, 1);
    this.hl = new Mesh(unit, new MeshBasicMaterial({ color: PURPLE, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.hl.add(new LineSegments(new EdgesGeometry(unit), new LineBasicMaterial({ color: 0xc58cff, transparent: true, opacity: 0.9, toneMapped: false })));
    this.hl.visible = false;
    this.hl.frustumCulled = false;
    s.scene.add(this.hl);
    // pick result scratch (no allocation per pick)
    this._pk = K_NONE;
    this._pr = null;
    this._pcar = false;
  }

  get holding() {
    return this.kind !== K_NONE;
  }

  // ------------------------------------------------------------------ buttons and touches
  /** GRIP button. */
  press(h) {
    const s = this.s;
    if (!this.mode) {
      this.mode = true;
      s.hud?.say('GRIP', 700);
      // keyboard / controller / first person: grab what's under the crosshair straight away
      if (input.source !== 'touch' || s.cam.fpWanted) this._grabAt(h, 0.5, 0.5, 140);
      if (!this.holding) s.ctx.toast(input.source === 'touch' && !s.cam.fpWanted ? 'Tap something to lift it' : 'Aim at something and press GRIP');
      return;
    }
    if (this.holding) {
      this.throwAlong(h, h.aim.x, h.aim.y + 0.08, h.aim.z);
      return;
    }
    if (this._grabAt(h, 0.5, 0.5, 140)) return;
    this.off(h);
  }

  off(h) {
    if (this.holding) this.release(h, true);
    this.mode = false;
    this.hl.visible = false;
    gripGlow.on = false;
    input.swipeMode = false;
  }

  /** Screen tap (0..1) in grip mode. */
  onTap(h, u, v) {
    if (!this.holding) {
      if (!this._grabAt(h, u, v, 90)) this.s.ctx.toast('Nothing to lift there');
      return;
    }
    // throw at the tapped thing / point
    const s = this.s;
    if (this._pickAt(u, v, 90, true)) {
      this._pickPos(_p);
    } else if (!s._screenPoint(u, v, _p, 260)) return;
    const c = this._heldPos(_o);
    _d.set(_p.x - c.x, _p.y - c.y, _p.z - c.z).normalize();
    this.throwAlong(h, _d.x, _d.y + 0.06, _d.z);
  }

  /** Quick flick on the look side while holding: throw that way, relative to the camera. */
  onSwipe(h, dx, dy) {
    if (!this.holding) return;
    const cam = this.s.camera;
    _r.set(1, 0, 0).applyQuaternion(cam.quaternion);
    _u.set(0, 0, -1).applyQuaternion(cam.quaternion); // camera forward
    const len = Math.hypot(dx, dy) || 1;
    const sx = dx / len, sy = -dy / len; // +sy = flick up the screen
    // up = away from the camera, down = slam it down, sideways = left/right
    _d.set(_r.x * sx, 0, _r.z * sx);
    if (sy > 0) _d.addScaledVector(_u, sy);
    else _d.y += sy;
    _d.normalize();
    if (sy > 0) _d.y = Math.max(_d.y, 0.05);
    this.throwAlong(h, _d.x, _d.y, _d.z, true);
  }

  // ------------------------------------------------------------------ grabbing
  /** Find the best thing near screen point (u, v) within rad px. Sets _pk/_pr. */
  _pickAt(u, v, rad, targetsOnly = false) {
    const s = this.s;
    const cam = s.camera;
    const W = s.gr.width, H = s.gr.height;
    const tx = u * W, ty = v * H;
    const hp = s.ctrl.pos;
    let best = rad * rad;
    this._pk = K_NONE;
    this._pr = null;
    const consider = (x, y, z, kind, ref, car) => {
      const dx = x - hp.x, dz = z - hp.z;
      if (dx * dx + dz * dz > REACH * REACH) return;
      _p.set(x, y, z).project(cam);
      if (_p.z > 1) return;
      const sx = (_p.x * 0.5 + 0.5) * W - tx, sy = (-_p.y * 0.5 + 0.5) * H - ty;
      const d = sx * sx + sy * sy;
      if (d < best) {
        best = d;
        this._pk = kind;
        this._pr = ref;
        this._pcar = car;
      }
    };
    const ts = s.combat.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive || t.gripped || t.prop || t.boss) continue; // event props (carts, getaway cars) stay put
      consider(t.position.x, t.position.y + t.height * 0.5, t.position.z, K_TGT, t, false);
    }
    if (!targetsOnly) {
      const recs = s.dynamics.recs;
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        if (r.state !== 1 && r.state !== 3) continue; // LIVE / PENDING
        consider(r.x, r.y, r.z, K_DYN, r, false);
      }
      const cars = s.traffic.cars;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (c.state) consider(c.x, c.y + 0.5, c.z, K_DYN, c, true);
      }
    }
    return this._pk !== K_NONE;
  }

  _pickPos(out) {
    const r = this._pr;
    if (this._pk === K_TGT) return out.set(r.position.x, r.position.y + r.height * 0.5, r.position.z);
    return out.set(r.x, r.y, r.z);
  }

  /** Building under screen point (u, v), or -1. */
  _buildingAt(u, v) {
    const s = this.s;
    if (!s.buildings.builder) return -1;
    const cam = s.camera;
    _d.set(u * 2 - 1, -(v * 2 - 1), 0.5).unproject(cam).sub(cam.position).normalize();
    const w = s.arena.world;
    const o = cam.position;
    const t = w.raycast(o.x, o.y, o.z, _d.x, _d.y, _d.z, 220, 0, 16);
    const i = w.hitIndex;
    if (t >= 220 || i < 0) return -1;
    const hp = s.ctrl.pos;
    const cx = (w.minX[i] + w.maxX[i]) / 2, cz = (w.minZ[i] + w.maxZ[i]) / 2;
    if (Math.hypot(cx - hp.x, cz - hp.z) > REACH + 40) return -1;
    return s.buildings.canLift(i) ? i : -1;
  }

  _grabAt(h, u, v, rad) {
    if (this._pickAt(u, v, rad)) return this._grab(h, this._pk, this._pr, this._pcar);
    const b = this._buildingAt(u, v);
    if (b >= 0) return this._grab(h, K_BLD, b, false);
    return false;
  }

  _grab(h, kind, ref, car) {
    const s = this.s;
    if (kind === K_DYN) {
      const r = car ? s.traffic.launchCar(ref, 0, 0, 0) : ref;
      s.dynamics.grab(r);
      s.dynamics.holdPos = this.hold;
      ref = r;
      if (r.T.car) s.combat.popups.word(r.x, r.y + 1.6, r.z, 'HEY!', '#ffffff');
    } else if (kind === K_TGT) {
      const t = ref;
      t.gripped = true;
      t._endAction?.();
      if (t.beam) {
        s.fx.endBeam(t.beam);
        t.beam = null;
      }
      s.combat.popups.word(t.position.x, t.position.y + t.height + 0.5, t.position.z, 'WHOA!', '#c58cff');
    } else if (kind === K_BLD) {
      const r = s.buildings.lift(ref);
      if (!r) return false;
      ref = r;
      s.hud?.say('UP YOU GO.', 1000);
    }
    this.kind = kind;
    this.ref = ref;
    this.grabbed++;
    this._heldPos(_p);
    s.fx.ring(_p.x, _p.y, _p.z, 0.3, kind === K_BLD ? ref.R + 4 : 3, 0.35, PURPLE, 1.5, 3);
    s.fx.burst(_p.x, _p.y, _p.z, 14, 6, 0.4, 0.12, PURPLE);
    h.rig.hold('grip');
    h.faceAim();
    const o = h.at(0.35, 1.55, 0.35, _o);
    this.beam = s.fx.beam(o.x, o.y, o.z, _p.x, _p.y, _p.z, 0.14, PURPLE, -1, 2.5);
    this.hl.visible = false;
    return true;
  }

  /** Centre of whatever is held. */
  _heldPos(out) {
    const r = this.ref;
    if (this.kind === K_TGT) return out.set(r.position.x, r.position.y + r.height * 0.5, r.position.z);
    return out.set(r.x, r.y, r.z);
  }

  /** Throw along a direction (normalised). Bends onto a target near the line. */
  throwAlong(h, dx, dy, dz, swiped = false) {
    if (!this.holding) return;
    const s = this.s;
    const c = this._heldPos(_o);
    _d.set(dx, dy, dz).normalize();
    const t = s.combat.bestTarget(c.x, c.y, c.z, _d.x, _d.y, _d.z, 90, swiped ? 0.9 : 0.94);
    if (t && t !== this.ref) {
      _p.set(t.position.x - c.x, t.position.y + t.height * 0.5 - c.y, t.position.z - c.z);
      const dist = _p.length();
      _p.y += dist * 0.012 * dist / 40; // a little lift against gravity
      _d.lerp(_p.normalize(), 0.8).normalize();
    }
    const kind = this.kind, ref = this.ref;
    this._letGo(h);
    if (kind === K_DYN) {
      s.dynamics.held = ref;
      s.dynamics.throwHeld(_d.x, _d.y, _d.z, 46);
    } else if (kind === K_TGT) {
      ref.vel.set(_d.x * 38, _d.y * 38 + 3, _d.z * 38);
      ref.grounded = false;
      ref.stun = Math.max(ref.stun, 2);
      ref.spinV = 14;
      ref._flingT = 3;
      ref._flingSeq = SEQ++;
      ref._flingSp = 38;
      if (this.flung.indexOf(ref) < 0) this.flung.push(ref);
    } else if (kind === K_BLD) {
      s.buildings.throw(ref, _d.x * 34, _d.y * 34 + 5, _d.z * 34);
    }
    this.thrown++;
    h.rig.play('throw', 0.3);
    s.fx.ring(c.x, c.y, c.z, 0.5, 4, 0.3, PURPLE, 1.5, 3, true, Math.atan2(_d.x, -_d.z));
    h.shake(kind === K_BLD ? 0.4 : 0.15);
  }

  /** Let go without throwing (swap hero, grip off). drop: let it fall. */
  release(h, drop = true) {
    if (!this.holding) return;
    const s = this.s;
    const kind = this.kind, ref = this.ref;
    this._letGo(h);
    if (kind === K_DYN) {
      s.dynamics.held = ref;
      if (drop) s.dynamics.dropHeld();
    } else if (kind === K_TGT) {
      ref.vel.set(0, 0, 0);
      ref.grounded = false;
    } else if (kind === K_BLD) s.buildings.drop(ref);
  }

  _letGo(h) {
    const s = this.s;
    s.dynamics.holdPos = null;
    if (this.kind === K_DYN) s.dynamics.held = null;
    if (this.kind === K_TGT) this.ref.gripped = false;
    if (this.beam) s.fx.endBeam(this.beam);
    this.beam = null;
    this.kind = K_NONE;
    this.ref = null;
    h?.rig.release();
  }

  /** Session reset / hero swap: everything back to normal. */
  reset(h) {
    this.release(h, true);
    this.off(h);
    this.flung.length = 0;
  }

  // ------------------------------------------------------------------ per step
  step(dt, h, frozen) {
    const s = this.s;
    this.time += dt;
    if (this.holding) this._carry(dt, h);
    if (!frozen) this._flight(dt);
    input.swipeMode = this.mode && this.holding;
    gripGlow.on = this.mode && !this.holding;
    gripGlow.v = -(0.22 + 0.1 * Math.sin(this.time * 6));
    // which building would GRIP take (middle of the screen)?
    if (this.mode && !this.holding && s.buildings.builder) {
      this.pickT -= dt;
      if (this.pickT <= 0) {
        this.pickT = 0.12;
        this.pickBox = this._buildingAt(0.5, 0.5);
      }
      const i = this.pickBox;
      if (i >= 0 && s.arena.world.enabled[i]) {
        const w = s.arena.world;
        this.hl.position.set((w.minX[i] + w.maxX[i]) / 2, (w.minY[i] + w.maxY[i]) / 2, (w.minZ[i] + w.maxZ[i]) / 2);
        this.hl.scale.set(w.maxX[i] - w.minX[i] + 0.8, w.maxY[i] - w.minY[i] + 0.8, w.maxZ[i] - w.minZ[i] + 0.8);
        this.hl.material.opacity = 0.12 + 0.06 * Math.sin(this.time * 6);
        this.hl.visible = true;
      } else this.hl.visible = false;
    } else this.hl.visible = false;
  }

  /** Float the held thing in front of Eclipse, tethered by a purple beam. */
  _carry(dt, h) {
    const s = this.s;
    const p = h.ctrl.pos;
    const f = h.fwd;
    const bob = Math.sin(this.time * 2.2) * 0.15;
    const r = this.ref;
    if (this.kind === K_DYN) {
      const R = r.T.r;
      this.hold.set(p.x + f.x * (2.6 + R), p.y + h.eyeHeight + 0.7 + R * 0.5 + bob, p.z + f.z * (2.6 + R));
    } else if (this.kind === K_TGT) {
      if (!r.alive) {
        this.release(h, false);
        return;
      }
      _p.set(p.x + f.x * 3.4, p.y + 1.6 + bob, p.z + f.z * 3.4);
      const k = Math.min(1, dt * 10);
      r.position.x += (_p.x - r.position.x) * k;
      r.position.y += (_p.y - r.position.y) * k;
      r.position.z += (_p.z - r.position.z) * k;
      r.heading += dt * 2;
      r.body.rotation.z = Math.sin(this.time * 7) * 0.3; // flailing
    } else if (this.kind === K_BLD) {
      if (r.state !== 1) {
        this._letGo(h);
        return;
      }
      const d = r.R + 5;
      s.buildings.holdAt(r, p.x + f.x * d, p.y + r.h / 2 + 2.5 + bob, p.z + f.z * d);
    }
    if (this.beam) {
      const o = h.at(0.35, 1.55, 0.35, _o);
      this._heldPos(_p);
      s.fx.setBeam(this.beam, o.x, o.y, o.z, _p.x, _p.y, _p.z);
    }
    if (Math.random() < 0.3) {
      this._heldPos(_p);
      const a = Math.random() * 6.28;
      s.fx.particle(_p.x + Math.cos(a) * 1.2, _p.y + (Math.random() - 0.5), _p.z + Math.sin(a) * 1.2, 0, 1.2, 0, 0.5, 0.12, 0, PURPLE);
    }
  }

  /** Thrown enemies: knock over whoever they fly into, then hit the ground hard. */
  _flight(dt) {
    const s = this.s;
    const cb = s.combat;
    for (let i = this.flung.length - 1; i >= 0; i--) {
      const t = this.flung[i];
      t._flingT -= dt;
      const p = t.position;
      const sp = Math.hypot(t.vel.x, t.vel.y, t.vel.z);
      const ts = cb.targets;
      for (let k = 0; k < ts.length; k++) {
        const o = ts[k];
        if (o === t || !o.alive || o._bonk === t._flingSeq) continue;
        const dx = o.position.x - p.x, dz = o.position.z - p.z, dy = o.position.y - p.y;
        const rr = o.radius + t.radius + 0.4;
        if (dx * dx + dz * dz > rr * rr || dy > 1.8 || dy < -2.2) continue;
        o._bonk = t._flingSeq;
        cb.damage(o, 32, RAM, p.x, p.z);
      }
      // landed, hit a wall (speed dropped), or flew long enough
      const wall = sp < t._flingSp * 0.45 && !t.grounded;
      t._flingSp = Math.max(sp, 6);
      if ((t.grounded && t._flingT < 2.85) || wall || t._flingT <= 0 || p.y < -20) {
        this.flung.splice(i, 1);
        s.fx.burst(p.x, p.y + 0.5, p.z, 18, 8, 0.5, 0.2, PURPLE);
        s.fx.burst(p.x, p.y + 0.2, p.z, 8, 4, 0.8, 0.6, 0x8a8580, false, 0, 2);
        s.fx.ring(p.x, p.y + 0.2, p.z, 0.5, 5, 0.4, PURPLE, 1.5);
        t.spinV = 0;
        cb.hitSphere(p.x, p.y + 0.8, p.z, 3.5, 45, IMPACT);
        s.shake.add(0.2);
      }
    }
  }
}
