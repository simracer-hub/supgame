// OWAIS (Affan): 5 ft of pure attitude in a green-and-black tracksuit. Agile runner
// whose breath is a weapon (and a rocket).
import { Vector3 } from 'three';
import { box, sph, cyl, cap, tor, ico } from '../parts.js';
import { MODE_AIR } from '../controller.js';
import { fpArm } from '../fpArms.js';

const SKIN = 0xc48a5f, HAIR = 0x15110e, GREEN = 0x1f9e4a, GREEN2 = 0x167a38, BLACK = 0x18181c, WHITE = 0xf2f2f2, GLASS = 0x2a2a2a, LENS = 0xbfe6ff;
const STINK = 0x9acd32, STINK2 = 0x6b8e23, FLY = 0x111111;
const _o = new Vector3();

const STINK_HIT = Object.freeze({ tick: true, kb: 5, up: 1, dotT: 2, dotDps: 4 });
const MEGA_HIT = Object.freeze({ tick: true, kb: 9, up: 2, dotT: 3, dotDps: 8 });
const MEGA_KO = Object.freeze({ kb: 6, up: 3, pop: 'PEE-YEW!' });

function breath(h, n, speed, spread, size, flies, range = 0, dmg = 0, hit = null) {
  const o = h.at(0, 1.48, 0.3, _o);
  const a = h.aim;
  if (range) h.cone(o, a, range, 32, dmg, hit);
  h.fx.cone(o.x, o.y, o.z, a.x, a.y - 0.05, a.z, n, speed, spread, 1.1, size * 0.4, size, Math.random() < 0.5 ? STINK : STINK2, false, 2);
  if (flies && Math.random() < flies) {
    // little flies buzzing in the cloud
    h.fx.particle(o.x + a.x * 2, o.y + a.y * 2, o.z + a.z * 2, a.x * speed * 0.5 + (Math.random() - 0.5) * 6, (Math.random() - 0.3) * 4, a.z * speed * 0.5 + (Math.random() - 0.5) * 6, 1.2, 0.05, 0.05, FLY, false, 0.5);
  }
}

export default {
  id: 'owais',
  name: 'Owais',
  player: 'Affan',
  color: '#1f9e4a',
  catchphrase: 'Say ahhh!',
  role: 'Close-range scrapper',
  trav: 'agile',
  stats: { health: 105, power: 3, speed: 4, range: 1 },
  cd: { attack: 0.13, special: 4, move: 2.2 },
  buttons: { attack: 'PUNCH', special: 'STINKY BREATH', ultimate: 'MEGA BREATH', move: 'BREATH JUMP' },
  rig: { hipY: 0.9, hipW: 0.16, chest: [0, 0.08, 0], head: [0, 0.54, 0], shoulder: [0.37, 0.44, 0], eye: 1.6, scale: 0.84, outline: 0.034, stride: 1.4 },

  build(rb) {
    // tracksuit bottoms
    rb.part('hips', box(0.4, 0.2, 0.26), BLACK, { y: 0 });
    rb.pair('legR', 'legL', cap(0.1, 0.6, 8), BLACK, { y: -0.4 });
    rb.pair('legR', 'legL', box(0.035, 0.62, 0.02), GREEN, { x: 0.105, y: -0.4 });
    rb.pair('legR', 'legL', box(0.2, 0.13, 0.34), WHITE, { y: -0.84, z: -0.05 });
    rb.pair('legR', 'legL', box(0.21, 0.04, 0.35), GREEN, { y: -0.79, z: -0.05 });
    // jacket with cloud emblem and zip
    rb.part('chest', box(0.54, 0.56, 0.3), GREEN, { y: 0.26 });
    rb.part('chest', box(0.56, 0.08, 0.32), BLACK, { y: 0.0 });
    rb.pair('chest', 'chest', box(0.08, 0.56, 0.31), BLACK, { x: 0.24, y: 0.27 });
    rb.part('chest', box(0.02, 0.5, 0.02), 0xcfcfcf, { y: 0.27, z: -0.16 });
    rb.part('chest', box(0.36, 0.08, 0.32), GREEN2, { y: 0.52 }); // collar
    for (const [x, y, r] of [[0.1, 0.36, 0.055], [0.15, 0.39, 0.045], [0.06, 0.39, 0.045], [0.12, 0.42, 0.04]]) {
      rb.part('chest', sph(r, 8, 6), WHITE, { x: x - 0.02, y, z: -0.155, sz: 0.4 });
    }
    // head: wavy black hair, glasses
    rb.part('head', sph(0.18, 14, 10), SKIN, { y: 0.15 });
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI;
      rb.part('head', ico(0.075, 1), HAIR, { x: Math.cos(a) * 0.15, y: 0.27 + Math.sin(a) * 0.05, z: -0.02 + Math.sin(i * 1.9) * 0.08 });
    }
    rb.part('head', sph(0.17, 12, 8), HAIR, { y: 0.22, z: 0.05, sy: 0.7 });
    rb.part('head', box(0.24, 0.06, 0.12), HAIR, { y: 0.29, z: -0.08, rx: 0.25 });
    rb.pair('head', 'head', tor(0.045, 0.012, 4, 14), GLASS, { x: 0.07, y: 0.15, z: -0.17 });
    rb.pair('head', 'head', cyl(0.04, 0.04, 0.01, 12), LENS, { x: 0.07, y: 0.15, z: -0.17, rx: Math.PI / 2 });
    rb.part('head', box(0.05, 0.012, 0.012), GLASS, { y: 0.16, z: -0.175 });
    rb.pair('head', 'head', box(0.012, 0.012, 0.16), GLASS, { x: 0.15, y: 0.16, z: -0.09 });
    rb.part('head', box(0.07, 0.02, 0.02), 0x6b3a2a, { y: 0.06, z: -0.17 });
    rb.pair('head', 'head', sph(0.035, 6, 4), SKIN, { x: 0.18, y: 0.14 });
    // sleeves (black stripe) + hands
    rb.pair('armR', 'armL', cap(0.085, 0.42, 8), GREEN, { y: -0.28 });
    rb.pair('armR', 'armL', box(0.03, 0.44, 0.02), BLACK, { x: 0.085, y: -0.28 });
    rb.pair('armR', 'armL', sph(0.085, 10, 8), SKIN, { y: -0.58 });
  },

  fpArms(ab) {
    // green-and-black sleeves
    fpArm(ab, { sleeve: GREEN, r: 0.058, hand: SKIN, handR: 0.055, cuff: BLACK, cuffR: 0.068 });
    for (const z of [-0.12, -0.27]) ab.pair(cyl(0.061, 0.061, 0.035, 12), BLACK, { rx: Math.PI / 2, z });
  },
  powers: {
    // quick punches, every third a kick
    attack(h) {
      if (h.combo % 3 === 0) {
        h.rig.play('kick', 0.17);
        h.melee(1.0, 0.7, 13, 0xffffff, 3);
      } else {
        h.rig.play('punch', 0.13);
        h.melee(0.9, 1.1, 9, 0xffffff, 1.5);
      }
    },
    special(h) {
      h.rig.hold('breath');
      h.channelStart('stink', 'special', 1.8, (hh) => breath(hh, 2, 9, 0.6, 1.0, 0.35, 7.5, 5, STINK_HIT), (hh) => hh.rig.release());
    },
    ultimate(h) {
      h.rig.hold('breath');
      h.shake(0.4);
      h.channelStart('mega', null, 3.2, (hh, dt, t, ch) => {
        breath(hh, 5, 17, 0.9, 2.4, 0.8, 13, 8, MEGA_HIT);
        hh.shake(0.05);
        ch.k = (ch.k || 0) - dt;
        if (ch.k <= 0) {
          ch.k = 0.3;
          const p = hh.at(0, 1.2, 6);
          hh.strike(p.x, p.y, p.z, 4, 14, STINK);
          // plants in the breath wilt (city only)
          const c = hh.ctrl.pos;
          hh.ctx.arena?.wilt?.(c.x, c.z, hh.fwd.x, hh.fwd.z, 19, 0.55);
        }
      }, (hh) => {
        hh.rig.release();
        // the cloud settles: everyone caught in it keels over holding their nose
        const p = hh.ctrl.pos;
        hh.strike(p.x, p.y + 1, p.z, 13, 180, STINK, MEGA_KO);
      });
    },
    // Breath boost jump: blast stinky breath at the ground to rocket upward
    move(h) {
      const c = h.ctrl;
      if (h.cd.move === 0 && !h.channel && h.ctx.consume('move')) {
        h.cd.move = h.cdMax.move;
        c.vel.y = 19;
        c.mode = MODE_AIR;
        c.grounded = false;
        c.justJumped = 2; // flip
        const p = c.pos;
        h.fx.cone(p.x, p.y + 0.2, p.z, 0, -1, 0, 14, 8, 1.6, 1.1, 0.4, 1.3, STINK, false, 3);
        h.fx.ring(p.x, p.y + 0.1, p.z, 0.4, 3.5, 0.4, STINK, 1.2, 1.5);
        h.shake(0.15);
      }
    },
  },
};
