// Eclipse's ring: every kind of attack that hits him teaches it something. It clunks round a
// notch, lights a moon, and that attack hurts him less; with all six lit it does nothing at
// all. Each kind of attack has to be learned from the start, so mixing them up beats it.
import { sfx } from '../audio/audio.js';

export const NOTCHES = 6;
const LEFT = [1, 0.75, 0.55, 0.35, 0.2, 0.1, 0]; // how much still gets through
const MEMORY = 30; // seconds without that attack before it's forgotten
const GAP = 0.3; // (beams and fires hit many times a second: they don't teach any faster)
const SLOTS = 16;

export class Adapt {
  constructor(session) {
    this.s = session;
    this.list = Array.from({ length: SLOTS }, () => ({ key: null, n: 0, age: 0, gap: 0 }));
    this.last = null;
    this.turns = 0; // clunks so far (the ring on his back follows it)
  }

  /** Moons lit: how well he knows the attack that hit him last. */
  get moons() { return this.last ? this.last.n : 0; }

  /** What hit him, as a name: the same attack always gives the same one. */
  _key(attacker, kb, src) {
    if (src) return src;
    const who = attacker ? attacker.kind?.id || attacker.def?.id || 'foe' : 'world';
    return who + ':' + Math.round(kb);
  }

  _find(key) {
    let old = this.list[0];
    for (const q of this.list) {
      if (q.key === key) return q;
      if (q.key === null) { if (old.key !== null) old = q; } else if (old.key !== null && q.age > old.age) old = q;
    }
    old.key = key;
    old.n = 0;
    old.gap = 0;
    return old;
  }

  /** Something hit him. Returns how much of it gets through (0 = none), then learns from it. */
  hurt(attacker, kb, src) {
    const q = this._find(this._key(attacker, kb, src));
    q.age = 0;
    this.last = q;
    const k = LEFT[q.n];
    if (q.gap <= 0) this._learn(q);
    return k;
  }

  _learn(q) {
    if (q.n >= NOTCHES) return;
    q.n++;
    q.gap = GAP;
    this.turns++;
    const h = this.s.hero, p = h.ctrl.pos, full = q.n === NOTCHES;
    sfx(full ? 'adapted' : 'clunk', p.x, p.y + 1.6, p.z, full ? 0.9 : 0.55);
    if (full) {
      this.s.combat.popups.word(p.x, p.y + 2.7, p.z, 'ADAPTED!', '#ffffff', true);
      h.fx.ring(p.x, p.y + 1.6, p.z, 0.7, 3.4, 0.4, 0xffffff, 1.8, 3, true, h.ctrl.heading);
    }
  }

  /** LEARN: one notch for free against whatever hit him last. False = nothing to learn from. */
  turn() {
    const q = this.last;
    if (!q || q.n >= NOTCHES) return false;
    q.age = 0;
    this._learn(q);
    return true;
  }

  step(dt) {
    if (this.s.hero.ko > 0) { if (this.last) this.clear(); return; }
    for (const q of this.list) {
      if (q.key === null) continue;
      if (q.gap > 0) q.gap -= dt;
      if ((q.age += dt) > MEMORY) {
        q.key = null;
        q.n = 0;
        if (this.last === q) this.last = null;
      }
    }
  }

  clear() {
    for (const q of this.list) { q.key = null; q.n = q.age = q.gap = 0; }
    this.last = null;
  }
}
