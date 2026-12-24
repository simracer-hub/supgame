// Physics Web Worker: owns the Rapier world and steps it whenever the main thread asks,
// sending body transforms back in a transferable buffer (ping-pong, no copies).
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsCore } from './physicsCore.js';

let core = null;

self.onmessage = async (e) => {
  const m = e.data;
  if (m.t === 'init') {
    try {
      await RAPIER.init();
      core = new PhysicsCore(RAPIER);
      core.setStatic(m.boxes, m.ground);
      self.postMessage({ t: 'ready' });
    } catch (err) {
      self.postMessage({ t: 'fail', msg: String(err && err.message || err) });
    }
  } else if (m.t === 'step' && core) {
    core.apply(m.cmds);
    core.step(m.hx, m.hy, m.hz, new Float32Array(m.buf), m.n);
    self.postMessage({ t: 'state', buf: m.buf, id: m.id }, [m.buf]);
  }
};
