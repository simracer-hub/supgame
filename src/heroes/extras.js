// A second special ("trick") for every hero: the EXTRA button (H on a keyboard, LB on a
// controller). Vexmor and Eclipse already have seven powers each, so they do without.
// Each entry: label on the button, card text, cooldown (s), fire(h), and optionally
// step(h, dt) for tricks that last a while.
import { Vector3 } from 'three';
import { PROJ_SIX, PROJ_SEVEN, PROJ_ROCK, END_NONE, END_BOOM } from '../fx/effects.js';
import { sfx } from '../audio/audio.js';

const _o = new Vector3();
const _d = new Vector3();
const TICK = { tick: true };
const ROAR = { stun: 1.8, kb: 12, up: 5, pop: 'ROAAAR!' };
const STICKY = { slow: 0.35, slowT: 1.2, tick: true };
const SUN = { kb: 9, up: 8, pop: 'SUNFALL!' };
const BOLT = { stun: 0.7, kb: 2, up: 2 };
const HOP = { kb: 8, up: 6, stun: 0.5 };
const ECHO = { time: true, kb: 1.5, up: 0.5 };

/** Nearest living target within r of (x, y, z) that isn't in `skip`. */
function nearest(h, x, y, z, r, skip, time = false) {
  const ts = h.combat?.targets;
  if (!ts) return null;
  let best = null, bd = r * r;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    if (!t.alive || t.gone || skip?.includes(t) || (time && t.timeProof)) continue;
    const p = t.position;
    const d = (p.x - x) ** 2 + (p.y + 1 - y) ** 2 + (p.z - z) ** 2;
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

/** Where a lobbed or called-down power should land: the target being aimed at, or the ground ahead. */
function groundAim(h, dist, out) {
  const c = h.ctrl.pos;
  let t = h.ctx.cam?.lockTarget;
  if (!t || t.alive === false) t = h.combat?.bestTarget(c.x, c.y + 1, c.z, h.fwd.x, 0, h.fwd.z, dist * 1.7, 0.75);
  if (t) return out.copy(t.position);
  out.set(c.x + h.fwd.x * dist, c.y, c.z + h.fwd.z * dist);
  out.y = h.world.groundHeight(out.x, out.z, 0.3, c.y + 2);
  return out;
}

export const EXTRAS = {
  curry: {
    label: 'ORBIT 67', cd: 11, name: 'Orbit 67', text: 'Sixes and sevens whirl round him for 5 seconds, smacking anyone who gets close.',
    fire(h) {
      h.state.orbT = 5;
      h.state.orbK = 0;
      h.rig.play('cast', 0.4);
      h.say('Six, seven, six, seven!', 1500);
    },
    step(h, dt) {
      const S = h.state;
      if (!(S.orbT > 0)) return;
      S.orbT -= dt;
      S.orbK -= dt;
      if (S.orbK > 0) return;
      S.orbK = 0.1;
      const p = h.ctrl.pos;
      const a0 = h.time * 5;
      for (let i = 0; i < 3; i++) {
        const a = a0 + (i / 3) * Math.PI * 2, r = 2.7;
        h.fx.projectile(i & 1 ? PROJ_SEVEN : PROJ_SIX, p.x + Math.cos(a) * r, p.y + 1.1, p.z + Math.sin(a) * r, h.ctrl.vel.x - Math.sin(a) * r * 5, 0, h.ctrl.vel.z + Math.cos(a) * r * 5, 0.42, 0xff8a1f, 0.16, { end: END_NONE, hitWorld: false });
      }
      if (h.combat.hitSphere(p.x, p.y + 1, p.z, 3.6, 7, TICK)) h.shake(0.03);
      h.combat.area(p.x, p.y + 1, p.z, 3.2, 6, TICK);
    },
  },
  ghallung: {
    label: 'ROAR', cd: 9, name: 'Mighty roar', text: 'A roar so loud that everyone nearby is knocked back and stunned.',
    fire(h) {
      const p = h.ctrl.pos;
      h.rig.play('cast', 0.6);
      h.say('ROOOAAARRR!', 1400);
      for (let i = 0; i < 4; i++) h.fx.ring(p.x, p.y + 0.6 + i * 0.35, p.z, 1 + i, 11 - i, 0.45 + i * 0.07, i & 1 ? 0xffffff : 0xffc040, 1.4, 2.5);
      h.fx.burst(p.x, p.y + 1, p.z, 24, 16, 0.4, 0.16, 0xffe0a0);
      h.strike(p.x, p.y + 1, p.z, 10, 18, 0xffc040, ROAR);
      h.combat.area(p.x, p.y + 1, p.z, 9, 30);
      h.shake(0.6);
      sfx('roar', p.x, p.y, p.z);
    },
  },
  glizzy: {
    label: 'RELISH BOMB', cd: 7, name: 'Relish bomb', text: 'Lobs a jar of relish that explodes and leaves a sticky green puddle.',
    fire(h) {
      groundAim(h, 13, _o);
      const s = h.at(0.3, 1.6, 0.4, _d);
      const d = Math.hypot(_o.x - s.x, _o.z - s.z);
      const T = Math.max(0.35, Math.min(0.9, d / 22)), g = 20;
      h.rig.play('throw', 0.4);
      h.fx.projectile(PROJ_ROCK, s.x, s.y, s.z, (_o.x - s.x) / T, (_o.y + 0.4 - s.y + 0.5 * g * T * T) / T, (_o.z - s.z) / T, 0.34, 0x5cc04a, T + 0.4, { grav: g, dmg: 26, splash: 4.4, splashDmg: 30, end: END_BOOM, spin: 9, trail: 1 });
      const S = h.state;
      S.jarT = T; S.jx = _o.x; S.jy = _o.y; S.jz = _o.z;
      sfx('throw', s.x, s.y, s.z);
    },
    step(h, dt) {
      const S = h.state;
      if (S.jarT > 0) {
        S.jarT -= dt;
        if (S.jarT <= 0) {
          h.fx.burst(S.jx, S.jy + 0.4, S.jz, 34, 9, 0.8, 0.3, 0x6fd04a, false, 14, 4);
          h.fx.ring(S.jx, S.jy + 0.15, S.jz, 1, 4.6, 0.4, 0x6fd04a, 1.6, 2);
          h.zone(S.jx, S.jy + 0.5, S.jz, 4.4, 5, 5, STICKY, 0.3);
          S.puddle = 5;
          sfx('splat', S.jx, S.jy, S.jz);
          h.shake(0.25);
        }
      } else if (S.puddle > 0) {
        S.puddle -= dt;
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 4.2;
        h.fx.particle(S.jx + Math.cos(a) * r, S.jy + 0.12, S.jz + Math.sin(a) * r, 0, 0.5, 0, 0.7, 0.3, 0.1, 0x6fd04a, false);
      }
    },
  },
  helion: {
    label: 'SUNFALL', cd: 8, name: 'Sunfall', text: 'Calls down a pillar of sunfire on whoever he is aiming at.',
    fire(h) {
      groundAim(h, 16, _o);
      const S = h.state;
      S.sunT = 0.55; S.sx = _o.x; S.sy = _o.y; S.sz = _o.z;
      h.rig.play('cast', 0.6);
      h.fx.ring(_o.x, _o.y + 0.2, _o.z, 5, 5.2, 0.55, 0xffb020, 1.4, 3);
      h.fx.ring(_o.x, _o.y + 0.2, _o.z, 5, 0.5, 0.55, 0xffe27a, 1.4, 3);
      if (h.meter) h.meter.value = Math.min(0.99, h.meter.value + 0.18);
      sfx('cast', _o.x, _o.y, _o.z);
    },
    step(h, dt) {
      const S = h.state;
      if (!(S.sunT > 0)) return;
      S.sunT -= dt;
      if (S.sunT > 0) return;
      h.fx.beam(S.sx, S.sy + 70, S.sz, S.sx, S.sy, S.sz, 2.2, 0xffd060, 0.35, 5);
      h.fx.beam(S.sx, S.sy + 70, S.sz, S.sx, S.sy, S.sz, 1, 0xffffff, 0.45, 6);
      h.fx.burst(S.sx, S.sy + 0.5, S.sz, 44, 15, 0.7, 0.28, 0xffb020, true, 8, 5);
      h.fx.ring(S.sx, S.sy + 0.2, S.sz, 0.5, 7, 0.4, 0xffe27a, 1.8, 4);
      h.strike(S.sx, S.sy + 1, S.sz, 5.4, 48, 0xffb020, SUN);
      h.combat.area(S.sx, S.sy + 1, S.sz, 5, 50);
      h.shake(0.5);
      sfx('sunfall', S.sx, S.sy, S.sz);
    },
  },
  kid: {
    label: 'THUNDER', cd: 7, name: 'Thunderbolt', text: 'Lightning that jumps from enemy to enemy, up to six of them.',
    fire(h) {
      h.rig.play('cast', 0.45);
      const from = h.at(0.35, 1.3, 0.7, _o);
      let x = from.x, y = from.y, z = from.z;
      const hit = [];
      const c = h.ctrl.pos;
      let t = h.ctx.cam?.lockTarget;
      if (!t || t.alive === false) t = h.combat.bestTarget(c.x, c.y + 1, c.z, h.aim.x, h.aim.y, h.aim.z, 24, 0.7) || nearest(h, c.x, c.y + 1, c.z, 13);
      sfx('thunder', x, y, z, 0.6);
      sfx('zap', x, y, z);
      if (!t) {
        // nothing to hit: a bolt into the distance
        const d = h.laser(from, h.aim, 22, 0.16, 0xfff04a, 0.2, 0);
        h.fx.burst(from.x + h.aim.x * d, from.y + h.aim.y * d, from.z + h.aim.z * d, 14, 9, 0.35, 0.14, 0xfff04a);
        return;
      }
      for (let i = 0; i < 6 && t; i++) {
        const p = t.position, ty = p.y + t.height * 0.6;
        zig(h.fx, x, y, z, p.x, ty, p.z);
        h.fx.burst(p.x, ty, p.z, 12, 9, 0.35, 0.13, 0xfff04a);
        const dmg = 26 - i * 3;
        const px = x, pz = z;
        x = p.x; y = ty; z = p.z;
        hit.push(t);
        h.combat.damage(t, dmg, BOLT, px, pz);
        t = nearest(h, x, y, z, 11, hit);
      }
      h.shake(0.3);
    },
  },
  owais: {
    label: 'HICCUPS', cd: 6.5, name: 'Super hiccups', text: 'Three unstoppable hiccups, each a hop and a shockwave.',
    fire(h) {
      h.state.hic = 3;
      h.state.hicT = 0;
    },
    step(h, dt) {
      const S = h.state;
      if (!(S.hic > 0)) return;
      S.hicT -= dt;
      if (S.hicT > 0) return;
      S.hicT = 0.36;
      S.hic--;
      const c = h.ctrl, p = c.pos;
      h.combat.popups.word(p.x, p.y + 2.3, p.z, 'HIC!', '#9dff6a', true);
      h.fx.ring(p.x, p.y + 0.2, p.z, 0.5, 4.6, 0.3, 0x9dff6a, 1.4, 2.5);
      h.fx.burst(p.x, p.y + 0.6, p.z, 16, 8, 0.5, 0.35, 0x8fd35a, false, 0, 2);
      h.strike(p.x, p.y + 0.8, p.z, 4.4, 15, 0x9dff6a, HOP);
      h.combat.area(p.x, p.y + 0.8, p.z, 4, 14);
      c.vel.x += h.fwd.x * 9;
      c.vel.z += h.fwd.z * 9;
      c.vel.y = Math.max(c.vel.y, 6.5);
      c.grounded = false;
      h.rig.play('hit', 0.2);
      h.shake(0.22);
      sfx('hic', p.x, p.y, p.z);
    },
  },
  timepuh: {
    label: 'TIME ECHO', cd: 10, name: 'Time echo', text: 'Leaves an echo of himself behind that punches enemies for 5 seconds.',
    fire(h) {
      const p = h.ctrl.pos, S = h.state;
      S.echoT = 5; S.echoK = 0.2;
      S.ex = p.x + h.fwd.x * 1.5; S.ey = p.y; S.ez = p.z + h.fwd.z * 1.5;
      h.rig.play('cast', 0.4);
      h.fx.ring(S.ex, S.ey + 1, S.ez, 0.4, 2.4, 0.4, 0xffd23f, 1.4, 3, true, 0);
      h.fx.burst(S.ex, S.ey + 1, S.ez, 20, 5, 0.6, 0.16, 0x3fe0d0);
      sfx('freeze', S.ex, S.ey, S.ez, 0.5);
    },
    step(h, dt) {
      const S = h.state;
      if (!(S.echoT > 0)) return;
      S.echoT -= dt;
      // a shimmer in the shape of a person
      for (let i = 0; i < 3; i++) {
        const y = Math.random() * 1.8, w = y < 0.9 ? 0.18 : y < 1.45 ? 0.3 : 0.17;
        h.fx.particle(S.ex + (Math.random() - 0.5) * w * 2, S.ey + y, S.ez + (Math.random() - 0.5) * w * 2, 0, 0.3, 0, 0.3, 0.13, 0.04, i ? 0x3fe0d0 : 0xffd23f, true);
      }
      S.echoK -= dt;
      if (S.echoK > 0) return;
      const t = nearest(h, S.ex, S.ey + 1, S.ez, 13, null, true);
      if (!t) { S.echoK = 0.15; return; }
      S.echoK = 0.38;
      const p = t.position;
      const dx = p.x - S.ex, dz = p.z - S.ez, d = Math.hypot(dx, dz) || 1;
      const go = Math.max(0, d - t.radius - 0.9);
      h.fx.beam(S.ex, S.ey + 1, S.ez, S.ex + (dx / d) * go, p.y + 1, S.ez + (dz / d) * go, 0.12, 0x3fe0d0, 0.18, 2.5);
      S.ex += (dx / d) * go; S.ez += (dz / d) * go; S.ey = p.y;
      h.fx.ring(p.x, p.y + 1.1, p.z, 0.3, 1.2, 0.25, 0xffd23f, 1, 3, true, Math.atan2(dx, dz));
      h.combat.damage(t, 12, ECHO, S.ex, S.ez);
      sfx('swing', p.x, p.y + 1, p.z, 0.6);
    },
  },
};

/** A crackling bolt from a to b (three short beams). */
function zig(fx, ax, ay, az, bx, by, bz) {
  let x = ax, y = ay, z = az;
  const L = Math.hypot(bx - ax, by - ay, bz - az) * 0.1;
  for (let i = 1; i <= 3; i++) {
    const u = i / 3, w = i < 3 ? L : 0;
    const nx = ax + (bx - ax) * u + (Math.random() - 0.5) * w * 2, ny = ay + (by - ay) * u + (Math.random() - 0.5) * w * 2, nz = az + (bz - az) * u + (Math.random() - 0.5) * w * 2;
    fx.beam(x, y, z, nx, ny, nz, 0.13, 0xfff04a, 0.2, 5);
    x = nx; y = ny; z = nz;
  }
}
