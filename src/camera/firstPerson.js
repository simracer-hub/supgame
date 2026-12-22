// First-person camera: sits at the hero's eyes, yaw/pitch from the same look input as
// third person, with a wider pitch range (±85°). Never rolls: big moves (rolls, surfing,
// rewinds, dashes) are shown with screen effects instead. Optional head bob (default off).
import { clamp, damp, dampAngle, DEG } from '../core/math.js';
import { settings } from '../core/settings.js';

const PITCH_LIMIT = 85 * DEG;

export class FirstPersonCamera {
  constructor(camera, shake) {
    this.camera = camera;
    this.shake = shake;
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.eyeY = 0;
    this.dip = 0; // landing dip (metres)
    this.fov = settings.fov;
    this.x = 0;
    this.y = 0;
    this.z = 0;
  }

  /** Same yaw convention as the third-person camera; pitch 0 = level. */
  sync(yaw, pitch) {
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
  }

  /** Turn towards a world point (lock-on / aim assist). rate: 1/s. */
  steerTo(dx, dy, dz, rate, dt) {
    const horiz = Math.hypot(dx, dz);
    const wantYaw = Math.atan2(dx, -dz);
    const wantPitch = clamp(Math.atan2(dy, Math.max(horiz, 0.01)), -PITCH_LIMIT, PITCH_LIMIT);
    this.targetYaw = dampAngle(this.targetYaw, wantYaw, rate, dt);
    this.targetPitch = damp(this.targetPitch, wantPitch, rate, dt);
  }

  /**
   * @param {object} hero { pos, eye, speed, grounded, distance, stride, landImpact }
   */
  update(dt, hero, lookX, lookY, snap = false) {
    if (dt <= 0) return;
    this.targetYaw += lookX;
    this.targetPitch = clamp(this.targetPitch + lookY, -PITCH_LIMIT, PITCH_LIMIT);
    // very light smoothing: direct for touch, without jitter
    this.yaw = dampAngle(this.yaw, this.targetYaw, 34, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 34, dt);

    // Eye height: follow steps and stairs smoothly, but never lag behind big moves.
    const ey = hero.pos.y + hero.eye;
    if (snap || Math.abs(this.eyeY - ey) > 2.5) this.eyeY = ey;
    else this.eyeY = damp(this.eyeY, ey, hero.grounded ? 22 : 40, dt);
    if (hero.landImpact > 10) this.dip = Math.min(0.22, this.dip + (hero.landImpact - 10) / 120);
    this.dip = damp(this.dip, 0, 9, dt);

    let bobY = 0, bobX = 0;
    if (settings.headBob && hero.grounded && hero.speed > 0.5) {
      const ph = hero.distance * hero.stride;
      const amp = Math.min(1, hero.speed / 8);
      bobY = Math.abs(Math.sin(ph)) * 0.05 * amp;
      bobX = Math.cos(ph) * 0.025 * amp;
    }
    this.x = hero.pos.x + Math.cos(this.yaw) * bobX;
    this.y = this.eyeY - this.dip + bobY + this.shake.offsetY * 0.5;
    this.z = hero.pos.z + Math.sin(this.yaw) * bobX;

    const wantFov = settings.fov + clamp((hero.speed - 12) / 30, 0, 1) * 8;
    this.fov = damp(this.fov, wantFov, 4, dt);
  }

  /** Writes position/orientation/FOV to the camera (no roll). */
  apply(camera = this.camera) {
    camera.position.set(this.x, this.y, this.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(this.pitch + this.shake.pitch, -this.yaw + this.shake.yaw, 0);
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }
}
