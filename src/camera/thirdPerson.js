// Third-person follow camera.
// - Orbit (yaw/pitch) driven by right-side drag / right stick / mouse.
// - Damped follow of the hero, gentle auto-recentre behind the hero while running.
// - Pulls in when a building is between the hero and the camera, eases back out.
// - Widens FOV at speed, pulls back while flying high.
// - Lock-on: frames a target between the hero and the camera.
// The camera never rolls.
import { Vector3 } from 'three';
import { clamp, damp, dampAngle, angleDiff, DEG } from '../core/math.js';
import { FLAG_NOCAMERA } from '../physics/staticCollide.js';

const PITCH_MIN = -65 * DEG; // looking down
const PITCH_MAX = 55 * DEG; // looking up
const BASE_FOV = 62;
const MIN_DIST = 1.1;
const CAM_RADIUS = 0.32;

const _fwd = new Vector3();
const _desired = new Vector3();
const _look = new Vector3();
const _toT = new Vector3();

export class ThirdPersonCamera {
  constructor(camera, world, shake) {
    this.camera = camera;
    this.world = world;
    this.shake = shake;
    this.yaw = 0; // 0 = looking towards -Z; + turns right
    this.pitch = -0.22;
    this.targetYaw = 0;
    this.targetPitch = -0.22;
    this.focus = new Vector3();
    this.dist = 6.5;
    this.desiredDist = 6.5;
    this.fov = BASE_FOV;
    this.idleLook = 10;
    this.lockTarget = null; // { position: Vector3, lockHeight?: number }
    this.baseDistance = 6.5;
    this.autoRecenter = true;
  }

  /** Forward direction (flattened) for camera-relative movement. */
  forwardXZ(out) {
    return out.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  rightXZ(out) {
    return out.set(Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  /** Instantly place the camera behind a heading (radians, same convention as hero heading). */
  snapBehind(pos, heading, eye = 1.7) {
    this.yaw = this.targetYaw = heading;
    this.pitch = this.targetPitch = -0.22;
    this.focus.set(pos.x, pos.y + eye, pos.z);
    this.dist = this.desiredDist;
    this._place();
  }

  setLockTarget(t) {
    this.lockTarget = t;
  }

  /**
   * @param {number} dt frame time
   * @param {object} hero { pos, vel, heading, eye, scale, moving, altitude }
   * @param {number} lookX radians this frame
   * @param {number} lookY radians this frame
   */
  update(dt, hero, lookX, lookY) {
    if (dt <= 0) return;
    const looking = lookX !== 0 || lookY !== 0;
    this.idleLook = looking ? 0 : this.idleLook + dt;

    // ---- orientation ----
    if (this.lockTarget) {
      const tp = this.lockTarget.position;
      _toT.set(tp.x - hero.pos.x, tp.y + (this.lockTarget.lockHeight ?? 1.2) - (hero.pos.y + hero.eye), tp.z - hero.pos.z);
      const horiz = Math.hypot(_toT.x, _toT.z);
      const wantYaw = Math.atan2(_toT.x, -_toT.z);
      const wantPitch = clamp(Math.atan2(_toT.y, Math.max(horiz, 0.01)) - 0.18, PITCH_MIN, PITCH_MAX * 0.6);
      // Player can still nudge while locked.
      this.targetYaw = dampAngle(this.targetYaw + lookX * 0.3, wantYaw, 9, dt);
      this.targetPitch = damp(this.targetPitch + lookY * 0.3, wantPitch, 7, dt);
    } else {
      this.targetYaw += lookX;
      this.targetPitch = clamp(this.targetPitch + lookY, PITCH_MIN, PITCH_MAX);
      // Gentle recentre behind the direction of travel when the player isn't steering the camera.
      if (this.autoRecenter && hero.moving && this.idleLook > 1.1) {
        const diff = Math.abs(angleDiff(this.targetYaw, hero.heading));
        // don't swing around when running towards the camera
        if (diff < 2.3) this.targetYaw = dampAngle(this.targetYaw, hero.heading, 1.1 * Math.min(1, hero.speed / 8), dt);
        this.targetPitch = damp(this.targetPitch, -0.2, 0.6, dt);
      }
      // Running up a wall: tilt the view up so you can see where you're going.
      if (hero.climbing && this.idleLook > 0.35) this.targetPitch = damp(this.targetPitch, 0.55, 2.5, dt);
    }
    this.targetPitch = clamp(this.targetPitch, PITCH_MIN, PITCH_MAX);
    // Light smoothing keeps touch-drag direct but removes jitter.
    this.yaw = dampAngle(this.yaw, this.targetYaw, 28, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 28, dt);

    // ---- focus (damped follow) ----
    const G = hero.giant || 0; // a titan: 0 .. 1 of full size (look at his middle, so his feet are in view too)
    // while his BEAM is on, over his shoulder: from right behind him it can't be seen
    this.side = damp(this.side || 0, G && hero.beaming ? 26 : 0, 3, dt);
    const fx = hero.pos.x + Math.cos(this.yaw) * this.side, fy = hero.pos.y + hero.eye * (1 - 0.45 * G), fz = hero.pos.z + Math.sin(this.yaw) * this.side;
    this.focus.x = damp(this.focus.x, fx, 16, dt);
    this.focus.z = damp(this.focus.z, fz, 16, dt);
    this.focus.y = damp(this.focus.y, fy, hero.grounded ? 12 : 7, dt);
    // never lag so far that the hero leaves the frame (teleports, fast dashes)
    const lag2 = (this.focus.x - fx) ** 2 + (this.focus.z - fz) ** 2;
    if (lag2 > 900) this.focus.set(fx, fy, fz);
    else if (lag2 > 16) {
      // super speed: trail 4 m behind, steadily
      const k = 4 / Math.sqrt(lag2);
      this.focus.x = fx + (this.focus.x - fx) * k;
      this.focus.z = fz + (this.focus.z - fz) * k;
    }

    // ---- distance: pull back when flying high and at speed ----
    const alt = clamp((hero.altitude - 8) / 40, 0, 1);
    const spd = clamp(hero.speed / 30, 0, 1);
    this.desiredDist = this.baseDistance * hero.scale + (alt * 6 + spd * 1.6) * (1 - G) + G * 88;
    if (this.lockTarget) this.desiredDist += 1.2;

    // ---- collision: raycast from focus back towards the camera ----
    this._dir(_fwd);
    const maxD = this.desiredDist;
    const hit = this.world.raycast(this.focus.x, this.focus.y, this.focus.z, -_fwd.x, -_fwd.y, -_fwd.z, maxD + 0.25, CAM_RADIUS, FLAG_NOCAMERA);
    let allowed = Math.max(MIN_DIST, hit - 0.25);
    if (G > 0) {
      // buildings only draw it in part of the way, and gently (it would jump about all the time); the ground still stops it
      allowed = Math.max(Math.min(maxD, 6.5 + G * 50), hit < maxD ? hit - 2 : maxD);
      const low = _fwd.y > 0.01 ? (this.focus.y - hero.pos.y - 2) / _fwd.y : 1e9;
      this.dist = Math.min(damp(this.dist, allowed, allowed < this.dist ? 3 : 1.6, dt), low);
    } else if (allowed < this.dist) this.dist = damp(this.dist, allowed, 30, dt); // pull in fast
    else this.dist = damp(this.dist, Math.min(allowed, maxD), 3.5, dt); // ease out slowly
    if (this.dist > allowed && !G) this.dist = allowed;

    // ---- FOV ----
    const wantFov = BASE_FOV + clamp((hero.speed * (1 - G * 0.6) - 10) / 30, 0, 1) * 10 + clamp((hero.speed * (1 - G * 0.6) - 45) / 75, 0, 1) * 14;
    this.fov = damp(this.fov, wantFov, 4, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    this.shake.update(dt);
    this._place();
  }

  _dir(out) {
    const cp = Math.cos(this.pitch);
    return out.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  _place() {
    this._dir(_fwd);
    _desired.copy(this.focus).addScaledVector(_fwd, -this.dist);
    _desired.y += this.shake.offsetY;
    this.camera.position.copy(_desired);
    _look.copy(this.focus).addScaledVector(_fwd, 4);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(_look);
    if (this.shake.pitch || this.shake.yaw) {
      this.camera.rotateX(this.shake.pitch);
      this.camera.rotateY(this.shake.yaw);
    }
  }
}
