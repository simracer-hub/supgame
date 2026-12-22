// Trauma-based camera shake. Gameplay adds trauma (0..1); the visible shake is
// trauma^2 so small hits are subtle and big moments really rattle. Scaled by the
// "Screen shake" setting. Smooth multi-sine noise: no randomness, no allocation.
import { settings } from '../core/settings.js';

export class CameraShake {
  constructor() {
    this.trauma = 0;
    this.t = 0;
    this.pitch = 0;
    this.yaw = 0;
    this.offsetY = 0;
    this.maxAngle = 0.045; // radians
    this.decay = 1.5; // trauma per second
  }

  add(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt) {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    const s = this.trauma * this.trauma * settings.screenShake;
    if (s <= 0) {
      this.pitch = this.yaw = this.offsetY = 0;
      return;
    }
    const t = this.t * 38;
    this.pitch = s * this.maxAngle * (Math.sin(t * 1.13) * 0.6 + Math.sin(t * 2.71 + 1.3) * 0.4);
    this.yaw = s * this.maxAngle * (Math.sin(t * 0.97 + 4.1) * 0.6 + Math.sin(t * 2.33 + 2.2) * 0.4);
    this.offsetY = s * 0.12 * Math.sin(t * 1.71 + 0.7);
  }
}
