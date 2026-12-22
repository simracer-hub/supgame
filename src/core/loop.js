// Fixed-timestep game loop with render interpolation.
//
// - Simulation always runs at SIM_HZ (60) for consistent physics, AI and netcode.
// - Rendering runs at the display rate, capped to the chosen frame rate (60 or 120).
// - Frame delta is clamped so a hiccup never teleports anything or tunnels through floors.
// - Nothing in here allocates per frame.

export const SIM_HZ = 60;
export const STEP = 1 / SIM_HZ;
const MAX_FRAME = 0.1; // seconds: clamp for long frames (tab switches, GC, alerts)
const MAX_STEPS = 6; // never spiral: drop time beyond this many steps

export class Loop {
  /**
   * @param {object} hooks
   * @param {(now:number)=>void} [hooks.beginFrame]  read input once per frame
   * @param {(dt:number)=>void} hooks.update        one fixed simulation step
   * @param {(alpha:number, frameDt:number)=>void} hooks.render
   * @param {(cpuMs:number, frameMs:number)=>void} [hooks.endFrame]
   */
  constructor(hooks) {
    this.hooks = hooks;
    this.running = false;
    this.paused = false;
    this.targetFps = 60;
    this.timeScale = 1;
    this.simTime = 0;
    this.frame = 0;
    this.alpha = 0;
    this._acc = 0;
    this._last = 0;
    this._lastRendered = 0;
    this._raf = 0;
    this._tick = this._tick.bind(this);
  }

  setTargetFps(fps) {
    this.targetFps = fps >= 120 ? 120 : 60;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    this._lastRendered = 0;
    this._acc = 0;
    this._raf = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  pause() { this.paused = true; }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    // Forget the time spent paused.
    this._last = performance.now();
    this._acc = 0;
  }

  _tick(now) {
    if (!this.running) return;
    this._raf = requestAnimationFrame(this._tick);

    // Frame-rate cap: on a 120 Hz display in 60 fps mode, skip every other vsync.
    // A 2 ms tolerance keeps us from skipping frames that arrive slightly early.
    const minInterval = 1000 / this.targetFps - 2;
    if (this._lastRendered && now - this._lastRendered < minInterval) return;
    const frameMs = this._lastRendered ? now - this._lastRendered : 1000 / this.targetFps;
    this._lastRendered = now;

    let dt = (now - this._last) / 1000;
    this._last = now;
    if (this.paused) {
      // Still render (menus over the 3D scene), but do not advance the simulation.
      const t0 = performance.now();
      this.hooks.render(this.alpha, 0);
      if (this.hooks.endFrame) this.hooks.endFrame(performance.now() - t0, frameMs);
      return;
    }
    if (dt > MAX_FRAME) dt = MAX_FRAME;
    if (dt < 0) dt = 0;

    const t0 = performance.now();
    if (this.hooks.beginFrame) this.hooks.beginFrame(now);

    this._acc += dt * this.timeScale;
    let steps = 0;
    while (this._acc >= STEP && steps < MAX_STEPS) {
      this.hooks.update(STEP);
      this.simTime += STEP;
      this._acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this._acc = 0;

    this.alpha = this._acc / STEP;
    this.hooks.render(this.alpha, dt);
    this.frame++;
    if (this.hooks.endFrame) this.hooks.endFrame(performance.now() - t0, frameMs);
  }
}
