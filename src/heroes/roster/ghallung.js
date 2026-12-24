// GHALLUNGSWAGILIGI (Subhan): a round, fluffy lion with an enormous mane.
// Fast runner; rolls into a ball, swipes, belly-bumps and breathes poison.
import { Vector3, Mesh, Group } from 'three';
import { box, sph, cap, cone, ico, tet } from '../parts.js';
import { PartBuilder } from '../../renderer/geoKit.js';
import { toon, outline } from '../../renderer/materials.js';
import { fpArm } from '../fpArms.js';

const FUR = 0xe8a83a, BELLY = 0xf6d58e, MANE = 0xb5541c, MANE2 = 0xd8742a, DARK = 0x2a1a10, WHITE = 0xfff4e0, POISON = 0x7cff4a, POISON2 = 0x3fae2a;
const _o = new Vector3();

const POISON_HIT = Object.freeze({ tick: true, kb: 0.3, dotT: 3, dotDps: 7 });
const TORNADO = { pull: new Vector3(), pullT: 0.3, pullForce: 30, kb: 2, up: 5, dotT: 2, dotDps: 6 };

export default {
  id: 'ghallung',
  name: 'Ghallungswagiligi',
  player: 'Subhan',
  color: '#e8a83a',
  catchphrase: 'ROARRR \u2014 move out the way!',
  role: 'Rolling bruiser',
  trav: 'sprinter',
  stats: { health: 140, power: 4, speed: 5, range: 2 },
  cd: { attack: 0.32, special: 5 },
  buttons: { attack: 'PAW PUNCH', special: 'POISON', ultimate: 'TORNADO', move: 'ROLL' },
  rig: { hipY: 0.62, hipW: 0.2, chest: [0, 0.02, 0], head: [0, 0.82, -0.04], shoulder: [0.46, 0.58, -0.05], eye: 1.6, stride: 1.6, bounce: 0.1, outline: 0.035, disc: 1.3 },

  build(rb) {
    // round body + belly
    rb.part('chest', sph(0.52, 16, 12), FUR, { y: 0.4 });
    rb.part('chest', sph(0.4, 14, 10), BELLY, { y: 0.32, z: -0.2, sz: 0.7 });
    rb.part('hips', sph(0.4, 12, 8), FUR, { y: 0.05 });
    // tail with a tuft
    rb.part('hips', cap(0.05, 0.5, 6), FUR, { y: 0.1, z: 0.5, rx: -1.1 });
    rb.part('hips', ico(0.12, 1), MANE, { y: 0.32, z: 0.72 });
    // the huge mane (behind and around the face)
    for (let ring = 0; ring < 2; ring++) {
      const n = ring ? 11 : 14;
      const r = ring ? 0.28 : 0.4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ring * 0.2;
        rb.part('head', ico(ring ? 0.17 : 0.2, 1), (i + ring) & 1 ? MANE : MANE2, { x: Math.cos(a) * r, y: 0.18 + Math.sin(a) * r, z: 0.08 + ring * 0.06 });
      }
    }
    rb.part('head', ico(0.36, 1), MANE, { y: 0.18, z: 0.18 });
    // face
    rb.part('head', sph(0.27, 14, 10), FUR, { y: 0.17, z: -0.06 });
    rb.part('head', sph(0.14, 10, 8), WHITE, { y: 0.08, z: -0.26, sx: 1.3, sy: 0.8 });
    rb.part('head', tet(0.06), DARK, { y: 0.13, z: -0.36, rx: 0.6, ry: Math.PI / 4 });
    rb.pair('head', 'head', sph(0.05, 8, 6), DARK, { x: 0.1, y: 0.24, z: -0.27 });
    rb.pair('head', 'head', sph(0.018, 6, 4), WHITE, { x: 0.115, y: 0.26, z: -0.315 });
    rb.pair('head', 'head', box(0.1, 0.025, 0.03), DARK, { x: 0.1, y: 0.32, z: -0.27, rz: -0.25 });
    rb.pair('head', 'head', sph(0.08, 8, 6), FUR, { x: 0.22, y: 0.4, z: 0.0 });
    rb.part('head', box(0.12, 0.03, 0.03), DARK, { y: 0.0, z: -0.31 });
    // short thick arms with big paws
    rb.pair('armR', 'armL', cap(0.12, 0.26, 8), FUR, { y: -0.2 });
    rb.pair('armR', 'armL', sph(0.16, 10, 8), BELLY, { y: -0.44 });
    for (let k = -1; k <= 1; k++) rb.pair('armR', 'armL', cone(0.022, 0.08, 4), WHITE, { x: k * 0.06, y: -0.5, z: -0.13, rx: -1.4 });
    // stubby legs and paws
    rb.pair('legR', 'legL', cap(0.14, 0.3, 8), FUR, { y: -0.3 });
    rb.pair('legR', 'legL', sph(0.17, 10, 8), BELLY, { y: -0.53, z: -0.06, sy: 0.55, sz: 1.3 });
  },

  extras(rig) {
    // the rolling ball form
    const pb = new PartBuilder();
    pb.add(ico(0.78, 2), FUR);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pb.add(ico(0.22, 1), i & 1 ? MANE : MANE2, { x: Math.cos(a) * 0.7, y: Math.sin(a) * 0.7 });
    }
    pb.add(sph(0.05, 8, 6), DARK, { x: 0.1, y: 0.2, z: -0.74 });
    pb.add(sph(0.05, 8, 6), DARK, { x: -0.1, y: 0.2, z: -0.74 });
    const g = pb.build();
    const ball = new Group();
    const bm = new Mesh(g, toon(0xffffff, { vertexColors: true }));
    bm.castShadow = true;
    ball.add(bm, new Mesh(g, outline(0.035)));
    ball.position.y = 0.8;
    ball.visible = false;
    rig.root.add(ball);
    let roll = 0;
    return (r, c, dt, t, hero) => {
      const on = !!hero?.state.rolling;
      ball.visible = on;
      r.bones.hips.visible = !on;
      if (on) {
        roll += (c.speed * dt) / 0.8;
        ball.rotation.x = -roll;
        ball.rotation.z = Math.sin(t * 3) * 0.1;
      }
    };
  },

  fpArms(ab) {
    // big fluffy lion paws
    ab.pair(cap(0.085, 0.4), FUR, { rx: Math.PI / 2, z: -0.18 });
    for (let i = 0; i < 4; i++) ab.pair(ico(0.055), i % 2 ? FUR : BELLY, { x: 0.05 * (i % 2 ? 1 : -1), y: 0.05, z: -0.06 - i * 0.09, s: 1 });
    ab.pair(sph(0.12, 12, 9), FUR, { z: -0.5, sx: 1.1, sy: 0.72, sz: 1.05 });
    for (let i = 0; i < 4; i++) {
      const x = -0.075 + i * 0.05;
      ab.pair(sph(0.038, 8, 6), FUR, { x, y: 0.02, z: -0.61 });
      ab.pair(cone(0.011, 0.05, 6), WHITE, { x, y: 0.015, z: -0.66, rx: -Math.PI / 2 });
    }
  },
  powers: {
    attack(h) {
      if (h.combo % 3 === 0) {
        h.rig.play('bump', 0.35);
        h.melee(1.0, 0.9, 18, BELLY, 6);
        const p = h.at(0, 0.6, 1.1, _o);
        h.fx.ring(p.x, p.y, p.z, 0.3, 2.2, 0.25, 0xffffff, 1, 2, true, h.ctrl.heading);
      } else {
        h.rig.play(h.combo % 3 === 1 ? 'swipe' : 'punch', 0.26);
        h.melee(1.2, 1.0, 11, 0xffffff, 2);
        const p = h.at(h.rig.a.side * -0.4, 1.0, 1.0, _o);
        h.fx.cone(p.x, p.y, p.z, h.right.x * h.rig.a.side, 0, h.right.z * h.rig.a.side, 4, 6, 0.4, 0.2, 0.08, 0, 0xffffff, true, 4);
      }
    },
    // Poison breath: a lingering green cloud
    special(h) {
      h.rig.hold('breath');
      h.channelStart('poison', 'special', 1.5, (hh) => {
        const o = hh.at(0, 1.5, 0.5, _o);
        hh.fx.cone(o.x, o.y, o.z, hh.aim.x, hh.aim.y - 0.15, hh.aim.z, 2, 8, 0.7, 2.4, 0.25, 1.3, Math.random() < 0.5 ? POISON : POISON2, false, 2.2);
        hh.cone(o, hh.aim, 7, 30, 2, POISON_HIT);
      }, (hh) => {
        hh.rig.release();
        // the cloud lingers where the breath landed and keeps poisoning
        const p = hh.at(0, 1, 4.5, _o);
        hh.zone(p.x, p.y, p.z, 2.8, 4, 2, POISON_HIT, 0.4);
      });
    },
    // Poison tornado: spin through the street in a toxic whirlwind
    ultimate(h) {
      h.shake(0.4);
      h.channelStart('tornado', null, 3.6, (hh, dt, t, ch) => {
        hh.ctrl.speedMul = 1.35;
        if (!hh.rig.a.action) hh.rig.play('spin', 0.5);
        const p = hh.ctrl.pos;
        for (let i = 0; i < 2; i++) {
          const a = t * 9 + i * 3.1;
          const y = Math.random() * 3.5;
          const r = 1.3 + y * 0.6;
          hh.fx.particle(p.x + Math.cos(a) * r, p.y + y, p.z + Math.sin(a) * r, -Math.sin(a) * 9, 2.5, Math.cos(a) * 9, 0.6, 0.2, 0.45, i ? POISON2 : POISON, false, 1);
        }
        if (Math.random() < 0.5) {
          const a = Math.random() * 6.28;
          hh.fx.particle(p.x + Math.cos(a) * 1.5, p.y + Math.random() * 3, p.z + Math.sin(a) * 1.5, -Math.sin(a) * 10, 3, Math.cos(a) * 10, 0.5, 0.08, 0, POISON, true);
        }
        ch.k = (ch.k || 0) - dt;
        if (ch.k <= 0) {
          ch.k = 0.25;
          hh.fx.ring(p.x, p.y + 0.4, p.z, 0.8, 4.5, 0.4, POISON, 1.5);
          TORNADO.pull.set(p.x, p.y + 2, p.z);
          hh.strike(p.x, p.y + 1, p.z, 4.5, 10, POISON, TORNADO);
        }
      }, (hh) => { hh.ctrl.speedMul = 1; });
    },
    // Roll into a ball while MOVE is held
    move(h) {
      const c = h.ctrl;
      const on = h.ctx.input.btn.move.held && !h.channel;
      if (on !== !!h.state.rolling) {
        h.state.rolling = on;
        h.fx.burst(c.pos.x, c.pos.y + 0.8, c.pos.z, 10, 4, 0.4, 0.2, FUR, false);
      }
      if (!h.channel) c.speedMul = on ? 1.7 : 1;
      if (on && c.grounded && c.speed > 4 && Math.random() < 0.25) {
        h.fx.particle(c.pos.x, c.pos.y + 0.08, c.pos.z, (Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2, 0.4, 0.1, 0.3, 0xc9b79a, false);
      }
    },
  },
};
