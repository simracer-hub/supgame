// The quarry's breakable boulders. While a hero is nearby, a handful of boulders sit
// on the quarry floor as hittable targets. Smash one and it bursts into dust and
// chunks of rubble you can pick up and throw (Vexmor's ROCK THROW, Eclipse's GRIP,
// any hero's grab). A smashed boulder grows back a while later, when nobody is
// standing on its spot. Pooled: no allocation while playing.
import { PLACES } from './map.js';

const Q = PLACES.quarry;
const SPOTS = [
  [-26, -6], [-14, 8], [-2, -10], [10, 6], [22, -4], [30, 12], [-30, 14], [4, 16], [16, -14],
];
const NEAR = 170; // boulders exist only while a hero is this close (m)
const REGROW = 40; // s
const HP = 70;

export class Quarry {
  constructor(s) {
    this.s = s;
    this.on = false;
    this.slots = SPOTS.map(([dx, dz], i) => ({
      x: Q.x + dx, z: Q.z + dz, heading: i * 1.7, scale: 0.85 + ((i * 37) % 10) / 22, prop: null, regrow: 0,
    }));
    this.broken = 0; // total smashed (for fun / stats)
  }

  update(dt) {
    const s = this.s;
    const hp = s.ctrl.pos;
    const dx = hp.x - Q.x, dz = hp.z - Q.z;
    const near = dx * dx + dz * dz < NEAR * NEAR && !s.missions?.active;
    if (near !== this.on) {
      this.on = near;
      if (!near) this._despawnAll();
    }
    if (!near) return;
    const w = s.arena.world;
    for (let i = 0; i < this.slots.length; i++) {
      const sl = this.slots[i];
      const p = sl.prop;
      if (p) {
        if (!p.alive) this._smash(sl);
        continue;
      }
      if (sl.regrow > 0) {
        sl.regrow -= dt;
        continue;
      }
      // grow back only when nobody is standing right there
      const ox = hp.x - sl.x, oz = hp.z - sl.z;
      if (ox * ox + oz * oz < 6 * 6) continue;
      const b = s.events._prop('boulder', { hp: HP * sl.scale, r: 1.3 * sl.scale, h: 1.9 * sl.scale });
      b.position.set(sl.x, w.groundHeight(sl.x, sl.z, 0.5, 30), sl.z);
      b.heading = sl.heading;
      b.object.scale.setScalar(sl.scale);
      b.setColors(0xa88a68, 0x7d6650);
      sl.prop = b;
      s.fx.burst(sl.x, b.position.y + 0.5, sl.z, 6, 2, 0.6, 0.3, 0xb59a78, false);
    }
  }

  _smash(sl) {
    const s = this.s;
    const p = sl.prop;
    const x = p.position.x, y = p.position.y, z = p.position.z;
    s.events._dropProp(p);
    p.object.scale.setScalar(1);
    sl.prop = null;
    sl.regrow = REGROW;
    this.broken++;
    // dust, chips and a crunch
    s.fx.burst(x, y + 1, z, 22, 7, 0.9, 0.35, 0xb59a78, false, 10, 4);
    s.fx.burst(x, y + 1.2, z, 12, 10, 0.5, 0.12, 0x6b5a48, true, 12, 3);
    s.fx.ring(x, y + 0.2, z, 0.5, 4.5 * sl.scale, 0.4, 0xc9ad88, 1.5);
    s.shake.add(0.2);
    s.combat.popups.word(x, y + 2.4, z, 'CRUNCH!', '#e8c99a');
    // two chunks of rubble pop out: pick them up and throw them
    const dyn = s.dynamics;
    for (let k = 0; k < 2; k++) {
      const a = sl.heading + k * Math.PI + 0.6;
      const r = dyn.place('rubble', x + Math.cos(a) * 0.8, y + 1 + k * 0.6, z + Math.sin(a) * 0.8, a, 0x9a8f86, 0x7d6650);
      if (r) dyn.launch(r, Math.cos(a) * 4, 5 + k * 2, Math.sin(a) * 4);
    }
  }

  _despawnAll() {
    for (const sl of this.slots) {
      if (sl.prop) {
        this.s.events._dropProp(sl.prop);
        sl.prop.object.scale.setScalar(1);
        sl.prop = null;
      }
    }
  }

  clear() {
    this._despawnAll();
    for (const sl of this.slots) sl.regrow = 0;
    this.on = false;
  }
}
