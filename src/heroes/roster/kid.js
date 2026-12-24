// THE KID (Jiva): red hoodie, gold bolt, gold visor. Flies, punches fast, laser eyes,
// and a sky-high slam for an ultimate.
import { Vector3 } from 'three';
import { box, sph, cyl, cap, dome } from '../parts.js';
import { MODE_FLY } from '../controller.js';
import { fpArm } from '../fpArms.js';

const HOOD = 0xd8262c, HOOD2 = 0xa81a20, GOLD = 0xffc533, BLACK = 0x1a1a1f, WHITE = 0xf4f4f4, SKIN = 0x9a6a4a, LASER = 0xff3b2f, HAIR = 0x1b120c;
const _o = new Vector3();
const _d = new Vector3();

const SLAM_HIT = Object.freeze({ kb: 14, up: 7, pop: 'SKY SLAM!' });

export default {
  id: 'kid',
  name: 'The Kid',
  player: 'Jiva',
  color: '#d8262c',
  catchphrase: 'Watch and learn.',
  role: 'All-rounder flyer',
  trav: 'flyer',
  stats: { health: 120, power: 3, speed: 4, range: 3 },
  cd: { attack: 0.14, special: 4 },
  buttons: { attack: 'COMBO', special: 'LASER EYES', ultimate: 'SKY SLAM', move: 'BOOST' },
  rig: { hipY: 0.92, hipW: 0.16, chest: [0, 0.08, 0], head: [0, 0.56, 0], shoulder: [0.38, 0.46, 0], eye: 1.62, scale: 0.94, outline: 0.032 },

  build(rb) {
    // joggers
    rb.part('hips', box(0.4, 0.2, 0.26), BLACK, { y: 0.0 });
    rb.pair('legR', 'legL', cap(0.1, 0.62, 8), BLACK, { y: -0.42 });
    rb.pair('legR', 'legL', box(0.04, 0.6, 0.02), WHITE, { x: 0.1, y: -0.4 }); // side stripe
    // white high-tops
    rb.pair('legR', 'legL', cyl(0.11, 0.12, 0.18, 10), WHITE, { y: -0.8 });
    rb.pair('legR', 'legL', box(0.21, 0.12, 0.36), WHITE, { y: -0.86, z: -0.06 });
    rb.pair('legR', 'legL', box(0.22, 0.04, 0.37), 0xc8c8c8, { y: -0.905, z: -0.06 });
    rb.pair('legR', 'legL', box(0.14, 0.03, 0.12), GOLD, { y: -0.78, z: -0.12 });
    // hoodie with gold bolt + pocket + drawstrings
    rb.part('chest', box(0.56, 0.58, 0.32), HOOD, { y: 0.27 });
    rb.part('chest', box(0.58, 0.1, 0.34), HOOD2, { y: 0.0 });
    rb.part('chest', box(0.34, 0.14, 0.04), HOOD2, { y: 0.1, z: -0.17 });
    rb.part('chest', box(0.06, 0.2, 0.03), GOLD, { x: 0.03, y: 0.38, z: -0.17, rz: -0.5 });
    rb.part('chest', box(0.16, 0.05, 0.03), GOLD, { x: 0.0, y: 0.3, z: -0.17, rz: 0.15 });
    rb.part('chest', box(0.06, 0.2, 0.03), GOLD, { x: -0.03, y: 0.22, z: -0.17, rz: -0.5 });
    rb.pair('chest', 'chest', cyl(0.012, 0.012, 0.18, 4), WHITE, { x: 0.07, y: 0.44, z: -0.17 });
    // head: hood up, face, gold visor
    rb.part('head', sph(0.19, 14, 10), SKIN, { y: 0.16 });
    rb.part('head', box(0.2, 0.06, 0.1), HAIR, { y: 0.31, z: -0.1 });
    rb.part('head', dome(0.23, 14, 6), HOOD, { y: 0.16, z: 0.02, sz: 1.1 });
    rb.part('head', cap(0.07, 0.3, 6), HOOD, { y: 0.06, z: 0.12, rz: Math.PI / 2 });
    rb.part('head', box(0.36, 0.06, 0.3), HOOD2, { y: 0.0, z: 0.02 });
    rb.part('head', box(0.32, 0.075, 0.08), GOLD, { y: 0.18, z: -0.16 });
    rb.glowPart('head', box(0.26, 0.02, 0.02), 0xffe08a, { y: 0.18, z: -0.205 });
    rb.part('head', box(0.08, 0.02, 0.02), 0x5a2f22, { y: 0.07, z: -0.18 });
    // sleeves + hands
    rb.pair('armR', 'armL', cap(0.09, 0.46, 8), HOOD, { y: -0.3 });
    rb.pair('armR', 'armL', cyl(0.095, 0.095, 0.06, 10), HOOD2, { y: -0.56 });
    rb.pair('armR', 'armL', sph(0.09, 10, 8), SKIN, { y: -0.65 });
  },

  fpArms(ab) {
    // red hoodie sleeves and fists
    fpArm(ab, { sleeve: HOOD, r: 0.062, hand: SKIN, handR: 0.052, fist: true, cuff: HOOD2, cuffR: 0.068 });
    ab.pair(box(0.005, 0.004, 0.3), HOOD2, { x: 0.03, y: 0.06, z: -0.22 });
  },
  powers: {
    // 3-hit combo: jab, cross, flying kick
    attack(h) {
      const n = h.combo % 3;
      if (n === 0) {
        h.rig.play('kick', 0.19);
        h.melee(1.3, 0.9, 16, GOLD, 4);
      } else {
        h.rig.play('punch', 0.14);
        h.melee(1.1, 1.3, 10, 0xffffff, 2);
      }
    },
    special(h) {
      h.rig.hold('eyes');
      const b1 = h.fx.beam(0, 0, 0, 0, 0, 0, 0.06, LASER, -1, 4);
      const b2 = h.fx.beam(0, 0, 0, 0, 0, 0, 0.06, LASER, -1, 4);
      h.channelStart('eyes', 'special', 1.6, (hh) => {
        hh.laser(hh.at(0.07, 1.62, 0.2, _o), hh.aim, 38, 0.06, LASER, 0, 8, b1);
        hh.laser(hh.at(-0.07, 1.62, 0.2, _o), hh.aim, 38, 0.06, LASER, 0, 8, b2);
      }, (hh) => { hh.fx.endBeam(b1); hh.fx.endBeam(b2); hh.rig.release(); });
    },
    // Rocket up, hang, then slam down: shockwave + laser sweep
    ultimate(h) {
      const c = h.ctrl;
      h.rig.play('pose', 0.6);
      h.channelStart('skyslam', null, 4.5, (hh, dt, t, ch) => {
        const fx = hh.fx;
        if (!ch.phase) {
          c.mode = MODE_FLY;
          c.vel.set(0, 30, 0);
          fx.particle(c.pos.x, c.pos.y, c.pos.z, 0, -6, 0, 0.4, 0.4, 0, GOLD);
          if (t > 0.75) {
            ch.phase = 1;
            c.dash(hh.fwd.x, hh.fwd.z, 6, 3, -60);
            hh.rig.play('slam', 0.5);
          }
        } else if (ch.phase === 1) {
          fx.particle(c.pos.x, c.pos.y + 1, c.pos.z, 0, 8, 0, 0.3, 0.5, 0, LASER);
          if (c.pos.y - c.groundY < 0.4 || t > 3) {
            c.dashT = 0;
            c.vel.set(0, 0, 0);
            ch.phase = 2;
            ch.t2 = t;
            const p = c.pos;
            fx.ring(p.x, p.y + 0.2, p.z, 0.5, 16, 0.6, GOLD, 2.5);
            fx.ring(p.x, p.y + 0.3, p.z, 0.5, 10, 0.45, 0xffffff, 1.5);
            fx.burst(p.x, p.y + 0.5, p.z, 40, 16, 0.7, 0.25, GOLD, true, 10, 6);
            fx.burst(p.x, p.y, p.z, 14, 6, 1, 0.7, 0x8a8072, false, 0, 3);
            hh.strike(p.x, p.y, p.z, 10, 40, GOLD, SLAM_HIT);
            hh.shake(0.9);
            ch.b = fx.beam(0, 0, 0, 0, 0, 0, 0.12, LASER, -1, 4);
            hh.rig.hold('eyes');
          }
        } else {
          // laser sweep: one full turn
          const k = (t - ch.t2) / 1.3;
          c.heading = ch.h0 === undefined ? (ch.h0 = c.heading) : ch.h0 + k * Math.PI * 2;
          hh._updateBasis();
          _d.set(hh.fwd.x, -0.05, hh.fwd.z).normalize();
          hh.laser(hh.at(0, 1.62, 0.2, _o), _d, 40, 0.12, LASER, 0, 14, ch.b);
          if (k >= 1) hh.channelEnd();
        }
      }, (hh, ch) => {
        if (ch.b) hh.fx.endBeam(ch.b);
        hh.rig.release();
      });
    },
    // BOOST: hold to fly faster (session); on the ground it launches him into the air
    move(h) {
      const c = h.ctrl;
      if (!h.flying && !h.channel && h.ctx.consume('move')) {
        c.mode = MODE_FLY;
        c.grounded = false;
        c.vel.y = 20;
        h.fx.ring(c.pos.x, c.pos.y + 0.1, c.pos.z, 0.3, 3, 0.35, GOLD, 1.5);
        h.fx.burst(c.pos.x, c.pos.y + 0.2, c.pos.z, 12, 6, 0.4, 0.15, GOLD);
        h.shake(0.15);
      }
      if (h.flying && h.ctx.input.btn.move.held && Math.random() < 0.6) {
        h.fx.particle(c.pos.x, c.pos.y + 0.6, c.pos.z, -c.vel.x * 0.2, -c.vel.y * 0.2, -c.vel.z * 0.2, 0.3, 0.2, 0, GOLD);
      }
    },
  },
};
