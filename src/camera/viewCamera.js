// View director: owns the third-person and first-person cameras, switches between them
// with a short zoom into / out of the hero's head, and plays brief cinematic third-person
// moments (ultimates) while in first person. Exposes the same small interface the game
// uses everywhere (yaw, aimPitch, lock target, camera-relative movement axes).
import { Vector3, Quaternion } from 'three';
import { ThirdPersonCamera } from './thirdPerson.js';
import { FirstPersonCamera } from './firstPerson.js';
import { clamp, DEG } from '../core/math.js';

const TP_LEVEL = 0.2; // third-person resting pitch (-0.2) counts as level
const SWITCH_TIME = 0.42;
const _p = new Vector3();
const _q = new Quaternion();
const _to = new Vector3();

export class ViewCamera {
  constructor(camera, world, shake) {
    this.camera = camera;
    this.shake = shake;
    this.tp = new ThirdPersonCamera(camera, world, shake);
    this.fp = new FirstPersonCamera(camera, shake);
    this.first = false; // the player's chosen view
    this.blend = 0; // 0 third person .. 1 first person (eased)
    this._b = 0; // linear transition progress
    this.cineT = 0; // cinematic third-person time left
    this.assistTarget = null; // set by the session each frame (aim assist)
    this.assistStrength = 0;
  }

  /** True when the first-person camera is (becoming) the active one. */
  get fpWanted() {
    return this.first && this.cineT <= 0;
  }
  /** First person fully on: hide the body, show arms + crosshair. */
  get inFirst() {
    return this.blend > 0.6;
  }
  get yaw() {
    return this.fpWanted ? this.fp.yaw : this.tp.yaw;
  }
  get pitch() {
    return this.fpWanted ? this.fp.pitch - TP_LEVEL : this.tp.pitch;
  }
  /** Pitch used for aiming/flight: 0 = level. */
  get aimPitch() {
    return this.fpWanted ? this.fp.pitch : this.tp.pitch + TP_LEVEL;
  }
  get lockTarget() {
    return this.tp.lockTarget;
  }
  setLockTarget(t) {
    this.tp.setLockTarget(t);
  }
  forwardXZ(out) {
    const y = this.yaw;
    return out.set(Math.sin(y), 0, -Math.cos(y));
  }
  rightXZ(out) {
    const y = this.yaw;
    return out.set(Math.cos(y), 0, Math.sin(y));
  }

  snapBehind(pos, heading, eye) {
    this.tp.snapBehind(pos, heading, eye);
    this.fp.sync(heading, 0);
    this.fp.eyeY = pos.y + eye;
    this._b = this.blend = this.fpWanted ? 1 : 0;
  }

  /** Switch view; instant skips the zoom. */
  setFirst(on, instant = false) {
    if (on === this.first) return;
    this._handover(on && this.cineT <= 0);
    this.first = on;
    if (instant) this._b = this.blend = this.fpWanted ? 1 : 0;
  }

  toggle() {
    this.setFirst(!this.first);
  }

  /** Brief third-person shot (ultimates) while in first person, then back. */
  cinematic(sec) {
    if (!this.first) return;
    if (this.cineT <= 0) this._handover(false);
    this.cineT = Math.max(this.cineT, sec);
  }

  /** Carry the look direction across when the controlling camera changes. */
  _handover(toFirst) {
    if (toFirst) this.fp.sync(this.tp.yaw, this.tp.pitch + TP_LEVEL);
    else {
      const t = this.tp;
      t.yaw = t.targetYaw = this.fp.yaw;
      t.pitch = t.targetPitch = clamp(this.fp.pitch - TP_LEVEL, -60 * DEG, 50 * DEG);
      t.idleLook = 0;
    }
  }

  update(dt, hero, lookX, lookY) {
    if (this.cineT > 0) {
      this.cineT -= dt;
      if (this.cineT <= 0 && this.first) this._handover(true);
    }
    const want = this.fpWanted ? 1 : 0;
    if (this._b !== want) {
      this._b = want > this._b ? Math.min(1, this._b + dt / SWITCH_TIME) : Math.max(0, this._b - dt / SWITCH_TIME);
    }
    const b = this._b;
    this.blend = b * b * (3 - 2 * b);

    const fpCtl = this.fpWanted;
    // aim assist / lock-on steering for the first-person camera
    const fp = this.fp;
    if (fpCtl) {
      const lt = this.tp.lockTarget;
      const at = lt || this.assistTarget;
      if (at) {
        _to.set(at.position.x - hero.pos.x, at.position.y + (at.lockHeight ?? 1.2) - (hero.pos.y + hero.eye), at.position.z - hero.pos.z);
        fp.steerTo(_to.x, _to.y, _to.z, lt ? 7 : this.assistStrength, dt);
      }
    }
    if (b < 1) this.tp.update(dt, hero, fpCtl ? 0 : lookX, fpCtl ? 0 : lookY); // also advances the shake
    else this.shake.update(dt);
    if (b > 0 || fpCtl) fp.update(dt, hero, fpCtl ? lookX : 0, fpCtl ? lookY : 0, b === 0);

    if (b >= 1) fp.apply();
    else if (b > 0) {
      // Third-person placement is on the camera now; mix towards the eyes.
      _p.copy(this.camera.position);
      _q.copy(this.camera.quaternion);
      const tpFov = this.camera.fov;
      fp.apply();
      const e = this.blend;
      this.camera.position.lerpVectors(_p, this.camera.position, e);
      this.camera.quaternion.slerpQuaternions(_q, this.camera.quaternion, e);
      this.camera.fov = tpFov + (fp.fov - tpFov) * e;
      this.camera.updateProjectionMatrix();
    }
  }
}
