// GLIZZY GOBBLER (Issa): a 6 ft living hot dog. Springy jumper, greasy and loud.
import { Vector3 } from 'three';
import { box, sph, cyl, cap, tor, cone, tet } from '../parts.js';
import { fpArm } from '../fpArms.js';

const SAUSAGE = 0xa8452c, GRILL = 0x4a1f12, BUN = 0xe2a85c, MUSTARD = 0xffd21f, KETCHUP = 0xd8261c;
const RELISH = 0x5dbb3a, WHITE = 0xffffff, RED = 0xe8323c, BELT = 0x161616, GOLD = 0xffc533, ORANGE = 0xff8a1f;
const _o = new Vector3();
const _d = new Vector3();

const SPRAY_HIT = Object.freeze({ tick: true, slow: 0.4, slowT: 2.5, kb: 0.4 });

export default {
  id: 'glizzy',
  name: 'Glizzy Gobbler',
  player: 'Issa',
  color: '#e8323c',
  catchphrase: 'Time to get grilled!',
  role: 'Springy brawler',
  trav: 'springy',
  stats: { health: 110, power: 3, speed: 3, range: 3 },
  cd: { attack: 0.3, special: 4.5 },
  punch: { dmg: 11, up: 1.2, hex: 0xffffff },
  buttons: { attack: 'LASER', special: 'SPRAY', ultimate: 'MEGA', move: 'GREASE' },
  rig: { hipY: 0.75, hipW: 0.16, chest: [0, 0.05, 0], head: [0, 0.95, 0], shoulder: [0.36, 0.7, 0], eye: 1.75, outline: 0.035 },

  build(rb) {
    // The sausage (chest bone) with grill marks
    rb.part('chest', cap(0.33, 0.72, 14), SAUSAGE, { y: 0.62 });
    for (let i = 0; i < 4; i++) {
      rb.part('chest', box(0.5, 0.035, 0.05), GRILL, { y: 0.35 + i * 0.16, z: 0.31, rz: 0.35 });
      rb.pair('chest', 'chest', box(0.05, 0.035, 0.3), GRILL, { x: 0.3, y: 0.45 + i * 0.16, rx: 0.4 });
    }
    // Bun round his sides like a puffy jacket
    rb.pair('chest', 'chest', cap(0.2, 0.7, 10), BUN, { x: 0.3, y: 0.5, z: 0.05, sx: 0.85 });
    rb.part('chest', cap(0.16, 0.5, 8), BUN, { y: 0.48, z: 0.24, rz: Math.PI / 2, sz: 0.6 });
    // Ketchup drizzle on the shoulders, mustard zigzag down the front + drips
    rb.pair('chest', 'chest', sph(0.12, 10, 6), KETCHUP, { x: 0.29, y: 0.92, z: -0.04, sy: 0.35 });
    rb.pair('chest', 'chest', box(0.16, 0.04, 0.04), KETCHUP, { x: 0.22, y: 0.86, z: -0.27, rz: 0.5 });
    for (let i = 0; i < 6; i++) {
      rb.part('chest', box(0.17, 0.045, 0.04), MUSTARD, { x: (i & 1 ? 0.05 : -0.05), y: 0.18 + i * 0.075, z: -0.33, rz: i & 1 ? -0.7 : 0.7 });
    }
    rb.part('chest', cap(0.025, 0.09, 6), MUSTARD, { x: -0.08, y: 0.08, z: -0.32 });
    rb.part('chest', cap(0.022, 0.14, 6), MUSTARD, { x: 0.1, y: 0.05, z: -0.3 });
    // Big wild eyes (mismatched pupils) and a jagged grin
    rb.part('chest', sph(0.11, 12, 10), WHITE, { x: -0.13, y: 0.97, z: -0.25 });
    rb.part('chest', sph(0.125, 12, 10), WHITE, { x: 0.13, y: 1.0, z: -0.24 });
    rb.part('chest', sph(0.045, 8, 6), BELT, { x: -0.11, y: 0.99, z: -0.35 });
    rb.part('chest', sph(0.055, 8, 6), BELT, { x: 0.16, y: 0.98, z: -0.355 });
    rb.part('chest', box(0.36, 0.1, 0.06), 0x3b0d0d, { y: 0.74, z: -0.31 });
    for (let i = 0; i < 5; i++) {
      rb.part('chest', tet(0.04), WHITE, { x: -0.13 + i * 0.065, y: 0.77, z: -0.34, rx: Math.PI });
    }
    // Relish hair
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      rb.part('chest', cone(0.06, 0.18, 5), RELISH, { x: Math.cos(a) * 0.15, y: 1.32, z: Math.sin(a) * 0.15, rz: Math.cos(a) * 0.5, rx: -Math.sin(a) * 0.5 });
    }
    rb.part('chest', box(0.12, 0.1, 0.1), RELISH, { y: 1.36, rz: 0.4 });
    // Belt + hot-dog buckle (its tip glows)
    rb.part('chest', tor(0.335, 0.045, 6, 24), BELT, { y: 0.06, rx: Math.PI / 2 });
    rb.part('chest', cap(0.045, 0.14, 8), GOLD, { y: 0.06, z: -0.37, rz: Math.PI / 2 });
    rb.part('chest', box(0.22, 0.05, 0.03), BUN, { y: 0.03, z: -0.36 });
    rb.glowPart('chest', sph(0.045, 8, 6), ORANGE, { x: 0.12, y: 0.06, z: -0.38 });
    // Arms + white cartoon gloves
    rb.pair('armR', 'armL', cap(0.065, 0.36, 8), SAUSAGE, { y: -0.22 });
    rb.pair('armR', 'armL', sph(0.12, 10, 8), WHITE, { y: -0.5 });
    rb.pair('armR', 'armL', cyl(0.1, 0.1, 0.06, 10), WHITE, { y: -0.4 });
    // Legs + red-and-white sneakers
    rb.pair('legR', 'legL', cap(0.08, 0.5, 8), SAUSAGE, { y: -0.36 });
    rb.pair('legR', 'legL', box(0.22, 0.13, 0.36), RED, { y: -0.67, z: -0.05 });
    rb.pair('legR', 'legL', box(0.23, 0.05, 0.37), WHITE, { y: -0.725, z: -0.05 });
    rb.pair('legR', 'legL', box(0.16, 0.04, 0.12), WHITE, { y: -0.6, z: -0.16 });
  },

  /** Comedic idle: stand still for a while and he jiggles and admires himself. */
  extras() {
    let idle = 0;
    return (rig, c, dt, t) => {
      idle = c.grounded && c.speed < 0.2 && !rig.a.action && !rig.a.holdName ? idle + dt : 0;
      const B = rig.bones;
      if (idle > 5) {
        const k = idle - 5;
        B.chest.rotation.z = Math.sin(k * 14) * 0.12 * Math.min(1, k);
        B.armR.rotation.z = -1.2 - Math.sin(k * 7) * 0.4;
        B.armL.rotation.x = 1.6; // points at himself
        if (k > 2.4) idle = 0;
      } else B.chest.rotation.z *= 0.85;
    };
  },

  fpArms(ab) {
    // sausage arms in white cartoon gloves
    fpArm(ab, { sleeve: SAUSAGE, r: 0.05, hand: WHITE, handR: 0.07, cuff: WHITE, cuffR: 0.078 });
    ab.pair(tor(0.074, 0.017, 6, 16), WHITE, { z: -0.4 });
    for (let i = -1; i <= 1; i++) ab.pair(box(0.008, 0.004, 0.055), 0x222222, { x: i * 0.024, y: 0.06, z: -0.5 });
  },
  powers: {
    // Buckle laser: quick orange bolts from the hot-dog buckle
    attack(h) {
      h.rig.play('bump', 0.22);
      h.laser(h.at(0.1, 0.84, 0.4, _o), h.aim, 22, 0.1, ORANGE, 0.1, 10);
      h.shake(0.05);
    },
    // Mustard + ketchup spray: sticky, slows enemies
    special(h) {
      h.rig.hold('spray');
      h.channelStart('spray', 'special', 1.8, (hh, dt) => {
        const o = hh.at(0, 1.25, 0.55, _o);
        hh.fx.cone(o.x, o.y, o.z, hh.aim.x, hh.aim.y, hh.aim.z, 2, 14, 0.5, 0.6, 0.12, 0.45, MUSTARD, false, 2.5);
        hh.fx.cone(o.x, o.y, o.z, hh.aim.x, hh.aim.y, hh.aim.z, 1, 13, 0.6, 0.6, 0.12, 0.4, KETCHUP, false, 2.5);
        hh.cone(o, hh.aim, 8, 26, 4, SPRAY_HIT);
      }, (hh) => hh.rig.release());
    },
    // Giant sweeping buckle mega-laser
    ultimate(h) {
      h.rig.hold('buckle');
      h.state.beam = h.fx.beam(0, 0, 0, 0, 0, 0, 0.7, ORANGE, -1, 4);
      h.state.baseHeading = h.ctrl.heading;
      h.shake(0.6);
      h.channelStart('mega', null, 3.2, (hh, dt, t) => {
        hh.ctrl.heading = hh.state.baseHeading + Math.sin(t * 1.9) * 1.1;
        hh._updateBasis();
        _d.copy(hh.fwd);
        _d.y = -0.12;
        _d.normalize();
        hh.laser(hh.at(0.1, 0.84, 0.45, _o), _d, 60, 0.7, ORANGE, 0, 30, hh.state.beam);
        hh.shake(0.05);
        if (Math.random() < 0.5) hh.fx.particle(_o.x, _o.y, _o.z, (Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6, 0.4, 0.15, 0, ORANGE);
      }, (hh) => {
        hh.fx.endBeam(hh.state.beam);
        hh.rig.release();
      });
    },
    // Grease slide: hold MOVE on the ground to skate on a slick of grease
    move(h) {
      const c = h.ctrl;
      const on = h.ctx.input.btn.move.held && c.grounded;
      c.speedMul = on ? 1.75 : 1;
      if (on && c.speed > 2 && Math.random() < 0.5) {
        h.fx.particle(c.pos.x, c.pos.y + 0.05, c.pos.z, 0, 0, 0, 0.9, 0.35, 0.05, MUSTARD, false);
      }
    },
  },
};
