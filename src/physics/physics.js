// Main-thread side of the physics: hands out body slots, batches commands, and reads
// back transforms. Prefers the Web Worker; falls back to running Rapier on the main
// thread if the worker or WASM can't start. With no live bodies nothing is stepped.
import { MAX_BODIES, STREET_BODIES, STRIDE, PhysicsCore } from './physicsCore.js';
import { FLAG_SOLID } from './staticCollide.js';

export { MAX_BODIES, STRIDE };

export class Physics {
  constructor() {
    this.state = new Float32Array(MAX_BODIES * STRIDE);
    for (let i = 0; i < MAX_BODIES; i++) this.state[i * STRIDE + 10] = -1;
    this.buf = new ArrayBuffer(MAX_BODIES * STRIDE * 4);
    this.cmds = [];
    this.used = new Uint8Array(MAX_BODIES);
    this.live = 0;
    this.ready = false;
    this.busy = false;
    this.mode = 'off';
    this.started = false;
    this.worker = null;
    this.core = null;
    this.debris = 0; // live bodies that are pieces of buildings (slots after STREET_BODIES)
    this._msg = { t: 'step', cmds: null, buf: null, hx: 0, hy: -100, hz: 0, id: 0, n: 1 };
    this.stepId = 0; // steps sent
    this.owed = 0; // game steps the worker hasn't simulated yet (slow frames run several at once)
    this.doneId = 0; // last step whose state we have
    this.spawnAt = new Float64Array(MAX_BODIES).fill(Infinity); // step that carried each spawn
    this._xfer = [null];
  }

  /** Mirror the static city into the physics world and start the worker. */
  start(world) {
    if (this.started) return;
    this.started = true;
    const n = world.count;
    const boxes = [];
    for (let i = 0; i < n; i++) {
      if (!(world.flags[i] & FLAG_SOLID) || !world.enabled[i]) continue;
      boxes.push(world.minX[i], world.minY[i], world.minZ[i], world.maxX[i], world.maxY[i], world.maxZ[i], world.ramp[i], i);
    }
    const data = new Float32Array(boxes);
    const ground = { groundY: world.groundY, seaX: Number.isFinite(world.seaX) ? world.seaX : -2000, seaFloor: world.seaFloor };
    const fallback = (why) => {
      if (this.mode === 'main' || this.mode === 'starting-main') return;
      this.mode = 'starting-main';
      console.info('[physics] main-thread fallback:', why);
      this.worker?.terminate();
      this.worker = null;
      import('@dimforge/rapier3d-compat').then(async (R) => {
        const RAPIER = R.default || R;
        await RAPIER.init();
        this.core = new PhysicsCore(RAPIER);
        this.core.setStatic(data, ground);
        this.mode = 'main';
        this.ready = true;
      }).catch((e) => {
        console.info('[physics] unavailable:', e?.message || e);
        this.mode = 'off';
      });
    };
    try {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.mode = 'worker-starting';
      const timer = setTimeout(() => !this.ready && fallback('timeout'), 10000);
      this.worker.onmessage = (e) => {
        const m = e.data;
        if (m.t === 'state') {
          this.state.set(new Float32Array(m.buf));
          this.buf = m.buf;
          this.doneId = m.id;
          this.busy = false;
        } else if (m.t === 'ready') {
          clearTimeout(timer);
          this.mode = 'worker';
          this.ready = true;
        } else if (m.t === 'fail') fallback(m.msg);
      };
      this.worker.onerror = (e) => {
        e.preventDefault?.();
        fallback(e.message || 'worker error');
      };
      this.worker.postMessage({ t: 'init', boxes: data, ground });
    } catch (e) {
      fallback(e.message);
    }
  }

  /** A free body slot, or -1. */
  alloc() {
    return this._take(0, STREET_BODIES);
  }

  /** A free slot for a piece of a broken building, or -1 if there are already `most`. */
  allocDebris(most) {
    if (this.debris >= most) return -1;
    const i = this._take(STREET_BODIES, MAX_BODIES);
    if (i >= 0) this.debris++;
    return i;
  }

  _take(from, to) {
    for (let i = from; i < to; i++) {
      if (!this.used[i]) {
        this.used[i] = 1;
        this.live++;
        this.state[i * STRIDE + 10] = 2; // spawning: transform not known yet
        return i;
      }
    }
    return -1;
  }

  /** desc: { shape, a, b, c, density, friction, restitution, cy, p, q, v, w, sleep, ccd } */
  spawn(i, d) {
    d.t = 's';
    d.i = i;
    this.cmds.push(d);
    this.spawnAt[i] = Infinity;
  }

  remove(i) {
    if (i < 0 || !this.used[i]) return;
    this.used[i] = 0;
    this.live--;
    if (i >= STREET_BODIES) this.debris--;
    this.state[i * STRIDE + 10] = -1;
    this.cmds.push({ t: 'r', i });
  }

  impulse(i, x, y, z, ax = 0, ay = 0, az = 0) {
    this.cmds.push({ t: 'i', i, x, y, z, ax, ay, az });
  }

  setVel(i, x, y, z) {
    this.cmds.push({ t: 'v', i, x, y, z });
  }

  /** Switch a mirrored static box (StaticWorld index) off or back on. */
  setStatic(i, on) {
    this.cmds.push({ t: 'so', i, on });
  }

  /** Has this slot's body been simulated at least once? */
  known(i) {
    return this.doneId >= this.spawnAt[i] && this.state[i * STRIDE + 10] >= 0;
  }

  awake(i) {
    return this.state[i * STRIDE + 10] === 1;
  }

  /** Fixed step (main thread side). The hero capsule follows (hx, hy, hz). */
  step(hx, hy, hz) {
    if (!this.ready || (this.live === 0 && this.cmds.length === 0)) return;
    this.owed = Math.min(4, this.owed + 1);
    if (this.mode !== 'main' && (this.busy || !this.worker)) return; // worker still busy: it catches up next time
    this.stepId++;
    for (let k = 0; k < this.cmds.length; k++) if (this.cmds[k].t === 's') this.spawnAt[this.cmds[k].i] = this.stepId;
    if (this.mode === 'main') {
      this.doneId = this.stepId;
      this.core.apply(this.cmds);
      this.cmds.length = 0;
      this.core.step(hx, hy, hz, this.state);
      return;
    }
    const m = this._msg;
    m.cmds = this.cmds;
    m.buf = this.buf;
    m.n = this.owed;
    this.owed = 0;
    m.hx = hx; m.hy = hy; m.hz = hz;
    m.id = this.stepId;
    this._xfer[0] = this.buf;
    this.worker.postMessage(m, this._xfer);
    this.cmds.length = 0;
    this.busy = true;
  }
}
