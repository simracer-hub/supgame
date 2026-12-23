// Fury attacks: once a story boss is hurt (phase 2 and 3) it adds a big signature move on
// top of its normal ones, about every fifteen seconds. All of them are drawn on the floor
// first, so reading the pattern is the way through:
//   Rustjaw  ANCHOR CHAIN   a line of blasts marching through where you stand; sidestep it
//   SCRAPMAW SCRAP STORM    first everything around you, then the safe spot in the middle
//   Malgrath SHADOW SPIRAL  arms of orbs turning round the king, with a shockwave to jump
import { PROJ_ORB, END_SPARKS } from '../fx/effects.js';
import { sfx } from '../audio/audio.js';

const MOVES = {
  rustjaw: { name: 'ANCHOR CHAIN!', first: 5, every: 15 },
  scrapmaw: { name: 'SCRAP STORM!', first: 6, every: 16 },
  malgrath: { name: 'SHADOW SPIRAL!', first: 5, every: 15 },
};
const T_CHAIN = 1, T_RING = 2;

export class Fury {
  constructor(boss, id) {
    this.b = boss;
    this.id = id;
    this.m = MOVES[id];
    this.reset();
  }

  reset() {
    this.cool = this.m.first;
    this.on = 0; // seconds left of the current move
    this.k = 0;
    this.kt = 0;
    this.uses = 0;
  }

  update(dt) {
    const b = this.b;
    if (b.phase < 2 || b.intro) return;
    if (b.roarT > 0) { this.on = 0; return; }
    if (this.on > 0) {
      this.on -= dt;
      this.kt -= dt;
      if (this.kt <= 0) this._beat();
      return;
    }
    this.cool -= dt;
    if (this.cool > 0 || b.act !== 0) return; // never in the middle of a normal attack
    this.cool = this.m.every - (b.phase === 3 ? 4 : 0);
    this.uses++;
    this.k = 0;
    this.kt = 0;
    const p = b.position;
    this.dx = b.dx / b.d;
    this.dz = b.dz / b.d;
    this.x = b.s.ctrl.pos.x;
    this.z = b.s.ctrl.pos.z;
    this.a = b.toHero;
    this.on = this.id === 'malgrath' ? 3.6 : 2.4;
    b.word?.(this.m.name, b.def.color);
    b.s.fx.ring(p.x, p.y + 0.4, p.z, 1, 8, 0.5, b.def.hex, 1.6, 3);
    b.s.hero.shake(0.3);
    sfx('alert');
  }

  _beat() {
    const b = this.b, p = b.position, kit = b.kit, k = this.k++;
    const hard = b.phase === 3;
    if (this.id === 'rustjaw') {
      // two (or three) chains in phase 3, fanned out
      if (k >= 7) { this.kt = 9; return; }
      this.kt = 0.13;
      for (let j = hard ? -1 : 0; j <= (hard ? 1 : 0); j++) {
        const c = Math.cos(j * 0.6), s = Math.sin(j * 0.6);
        const dx = this.dx * c - this.dz * s, dz = this.dx * s + this.dz * c, r = 5 + k * 3.6;
        kit.tele(p.x + dx * r, b.floorY, p.z + dz * r, 2.3, 0.85, this, T_CHAIN, 20);
      }
    } else if (this.id === 'scrapmaw') {
      if (k === 0) { // a ring of blasts around you: stay in the middle
        this.kt = 1.25;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          kit.tele(this.x + Math.cos(a) * 6, b.floorY, this.z + Math.sin(a) * 6, 2.9, 1.15, this, T_RING, 22);
        }
      } else if (k === 1) { // then the middle goes: get out
        this.kt = 9;
        kit.tele(this.x, b.floorY, this.z, 4.2, hard ? 0.85 : 1.05, this, T_RING, 26);
      }
    } else {
      this.kt = 0.16;
      const arms = hard ? 4 : 3;
      this.a += 0.24 * (this.uses & 1 ? 1 : -1);
      for (let i = 0; i < arms; i++) {
        const a = this.a + (i / arms) * Math.PI * 2, x = Math.sin(a), z = -Math.cos(a);
        b.s.fx.projectile(PROJ_ORB, p.x + x * 1.6, b.floorY + 1.2, p.z + z * 1.6, x * 10, 0, z * 10, 0.32, b.def.hex, 3, { edmg: 11, end: END_SPARKS, trail: 1, intensity: 3 });
      }
      if (k === 11) kit.wave(p.x, b.floorY, p.z, 13, b.ar, 14, b.def.hex);
    }
  }

  /** A floor circle has filled up. */
  onTele(tag, t) {
    const b = this.b, fx = b.s.fx;
    if (!b.alive) return;
    fx.ring(t.x, t.y + 0.1, t.z, 0.5, t.r * 1.15, 0.3, b.def.hex, 1.6, 3);
    fx.burst(t.x, t.y + 0.3, t.z, 14, 11, 0.5, 0.24, tag === T_CHAIN ? 0xc8a060 : b.def.hex, tag !== T_CHAIN, 10, 5);
    if (b.heroWithin(t.x, t.y, t.z, t.r)) b._hitHero(t.dmg, 9, t.x, t.z);
    b.s.hero.shake(0.12);
    sfx('whump', t.x, t.y, t.z, 0.6);
  }
}
