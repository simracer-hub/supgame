// HELION (Huzzy): molten bronze with glowing cracks, plasma wings and a face of light.
// The fastest flyer after Eclipse. Every power builds HEAT; at 100% he overheats and
// is stunned for a moment.
import { Vector3, Mesh, Group, MeshBasicMaterial, AdditiveBlending } from 'three';
import { box, sph, cap, cone, ico } from '../parts.js';
import { PartBuilder } from '../../renderer/geoKit.js';
import { MODE_FLY, MODE_DASH } from '../controller.js';
import { fpArm } from '../fpArms.js';

const BRONZE = 0x9c5a2a, BRONZE2 = 0x6e3a1a, CRACK = 0xffb238, FACE = 0xfff3d6, SUN = 0xffd65a, FLARE = 0xff8a1f;
const _o = new Vector3();
const _d = new Vector3();

function cracks(rb, bone, n, w, h, y, z, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    rb.glowPart(bone, box(0.018, 0.08 + rnd() * 0.14, 0.018), CRACK, {
      x: (rnd() - 0.5) * w, y: y + (rnd() - 0.5) * h, z, rz: (rnd() - 0.5) * 1.6,
    });
  }
}

export default {
  id: 'helion',
  name: 'Helion',
  player: 'Huzzy',
  color: '#ffb238',
  catchphrase: 'Let there be light.',
  role: 'Blazing speedster',
  trav: 'fastFlyer',
  stats: { health: 115, power: 4, speed: 5, range: 4 },
  cd: { attack: 0.28, special: 3, move: 1.2 },
  buttons: { attack: 'SOLAR PUNCH', special: 'SOLAR BEAM', ultimate: 'FLARE', move: 'LIGHT DASH' },
  rig: { hipY: 0.95, hipW: 0.17, chest: [0, 0.08, 0], head: [0, 0.6, 0], shoulder: [0.42, 0.48, 0], eye: 1.72, outline: 0.03 },

  build(rb) {
    rb.part('hips', box(0.42, 0.22, 0.28), BRONZE2, { y: 0.0 });
    rb.part('chest', box(0.4, 0.26, 0.26), BRONZE, { y: 0.1 });
    rb.part('chest', box(0.62, 0.36, 0.36), BRONZE, { y: 0.38 });
    rb.part('chest', sph(0.12, 10, 8), BRONZE2, { y: 0.4, z: -0.15, sz: 0.5 });
    rb.glowPart('chest', sph(0.06, 10, 8), SUN, { y: 0.4, z: -0.2 });
    cracks(rb, 'chest', 9, 0.5, 0.5, 0.3, -0.185, 7);
    cracks(rb, 'chest', 5, 0.5, 0.5, 0.3, 0.185, 3);
    rb.pair('chest', 'chest', sph(0.17, 10, 8), BRONZE2, { x: 0.42, y: 0.5, sy: 0.8 });
    // head: a molten helm with a glowing white face
    rb.part('head', sph(0.2, 14, 10), BRONZE, { y: 0.17, z: 0.03 });
    rb.glowPart('head', sph(0.155, 14, 10), FACE, { y: 0.16, z: -0.07, sz: 0.75 });
    for (let i = 0; i < 5; i++) {
      const a = -0.9 + i * 0.45;
      rb.part('head', cone(0.04, 0.22, 4), BRONZE2, { x: Math.sin(a) * 0.16, y: 0.36, z: 0.06 + Math.cos(a) * 0.02, rz: -a * 0.8, rx: 0.4 });
    }
    // arms and legs (cracked bronze)
    rb.pair('armR', 'armL', cap(0.085, 0.48, 8), BRONZE, { y: -0.32 });
    rb.pair('armR', 'armL', sph(0.1, 10, 8), BRONZE2, { y: -0.68 });
    cracks(rb, 'armR', 3, 0.1, 0.4, -0.3, -0.085, 11);
    cracks(rb, 'armL', 3, 0.1, 0.4, -0.3, -0.085, 13);
    rb.pair('legR', 'legL', cap(0.1, 0.62, 8), BRONZE, { y: -0.42 });
    rb.pair('legR', 'legL', box(0.2, 0.14, 0.34), BRONZE2, { y: -0.88, z: -0.05 });
    cracks(rb, 'legR', 3, 0.12, 0.5, -0.4, -0.1, 17);
    cracks(rb, 'legL', 3, 0.12, 0.5, -0.4, -0.1, 19);
  },

  extras(rig) {
    // plasma wings: two fans of glowing feathers that flap
    const pb = new PartBuilder();
    for (let i = 0; i < 5; i++) {
      const a = 0.25 + i * 0.28;
      pb.add(cone(0.09, 1.0 - i * 0.1, 4), i & 1 ? FLARE : SUN, { x: Math.sin(a) * 0.45, y: Math.cos(a) * 0.45, rz: -a, sz: 0.25 });
    }
    const wg = pb.build();
    const wm = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    wm.color.setScalar(1.6);
    const wingR = new Mesh(wg, wm);
    const wingL = new Mesh(wg, wm);
    wingL.scale.x = -1;
    const wings = new Group();
    wings.add(wingR, wingL);
    wings.position.set(0, 0.45, 0.22);
    rig.bones.chest.add(wings);
    // orbiting sparks
    const sp = new PartBuilder();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      sp.add(ico(0.04, 0), i & 1 ? SUN : 0xffffff, { x: Math.cos(a) * 0.75, y: Math.sin(i * 1.7) * 0.3, z: Math.sin(a) * 0.75 });
    }
    const sparkMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
    sparkMat.color.setScalar(2.5);
    const sparks = new Mesh(sp.build(), sparkMat);
    sparks.position.y = 1.15;
    rig.root.add(sparks);
    rig.cloakHide.push(wings, sparks);
    return (r, c, dt, t, hero) => {
      const fly = c.mode === MODE_FLY ? 1 : 0;
      const flap = Math.sin(t * (fly ? 7 : 2.5)) * (fly ? 0.35 : 0.12);
      wingR.rotation.y = -0.35 - flap;
      wingL.rotation.y = 0.35 + flap;
      const spread = 0.7 + fly * 0.3;
      wings.scale.set(spread, spread, spread);
      sparks.rotation.y = t * 2.2;
      sparks.rotation.x = Math.sin(t * 0.7) * 0.3;
      // light trail at speed
      if (hero && (c.speed > 14 || c.mode === MODE_DASH)) {
        hero.fx.particle(c.pos.x, c.pos.y + 1.1, c.pos.z, 0, 0, 0, 0.35, 0.3, 0, c.mode === MODE_DASH ? 0xffffff : SUN, true);
      }
    };
  },

  init(h) {
    const m = (h.meter = { label: 'HEAT', value: 0, color: '#ff7a1a' });
    h.state.heat = (v) => {
      m.value = Math.min(1, m.value + v);
      if (m.value >= 1 && h.stun <= 0) {
        h.stun = 2.2;
        h.channelEnd();
        h.ctx.toast('OVERHEATED!');
        const p = h.ctrl.pos;
        h.fx.burst(p.x, p.y + 1.2, p.z, 16, 3, 1.4, 0.5, 0x555555, false, -2, 2);
      }
    };
  },

  fpArms(ab) {
    // molten bronze hands glowing gold through the cracks
    fpArm(ab, { sleeve: BRONZE2, r: 0.064, hand: BRONZE, handR: 0.066, fist: true, knuckle: BRONZE2 });
    ab.glowPair(box(0.012, 0.006, 0.17), CRACK, { x: 0.018, y: 0.064, z: -0.26, ry: 0.35 });
    ab.glowPair(box(0.01, 0.006, 0.1), CRACK, { x: -0.02, y: 0.064, z: -0.15, ry: -0.5 });
    ab.glowPair(box(0.1, 0.006, 0.012), SUN, { y: 0.07, z: -0.5 });
    ab.glowPair(box(0.01, 0.006, 0.07), CRACK, { x: 0.03, y: 0.07, z: -0.46, ry: 0.4 });
  },
  fpExtras(set) {
    return (s, dt, t, h) => s.glowMat.color.setScalar(2 + Math.sin(t * 5) * 0.35 + (h.meter ? h.meter.value * 1.2 : 0));
  },
  powers: {
    attack(h) {
      h.rig.play('punch', 0.24);
      h.melee(1.2, 1.3, 12, SUN, 2.5);
      const p = h.at(0, 1.3, 1.2, _o);
      h.fx.burst(p.x, p.y, p.z, 6, 5, 0.3, 0.12, FLARE);
      h.state.heat(0.05);
    },
    special(h) {
      h.rig.hold('beamBoth');
      const b = h.fx.beam(0, 0, 0, 0, 0, 0, 0.3, SUN, -1, 4);
      const core = h.fx.beam(0, 0, 0, 0, 0, 0, 0.12, 0xffffff, -1, 5);
      h.channelStart('solar', 'special', 2.6, (hh, dt) => {
        const o = hh.at(0, 1.38, 0.9, _o);
        hh.laser(o, hh.aim, 50, 0.3, SUN, 0, 14, b);
        hh.laser(hh.at(0, 1.38, 0.9, _o), hh.aim, 50, 0.12, 0xffffff, 0, 0, core);
        hh.state.heat(0.38 * dt);
        hh.shake(0.02);
      }, (hh) => { hh.fx.endBeam(b); hh.fx.endBeam(core); hh.rig.release(); });
    },
    // Radial flare: a blinding star-burst in every direction
    ultimate(h) {
      h.rig.play('cast', 0.7);
      const p = h.ctrl.pos;
      const y = p.y + 1.2 * h.scale;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        _d.set(Math.cos(a), (i & 1) * 0.25 - 0.08, Math.sin(a)).normalize();
        _o.set(p.x, y, p.z);
        h.laser(_o, _d, 26, 0.22, i & 1 ? SUN : FLARE, 0.5, 20);
      }
      h.fx.ring(p.x, y, p.z, 0.5, 22, 0.7, SUN, 2.5);
      h.fx.ring(p.x, y, p.z, 0.5, 14, 0.55, 0xffffff, 2, 3, true, h.ctrl.heading);
      h.fx.burst(p.x, y, p.z, 60, 22, 0.8, 0.2, SUN);
      h.ctx.flash(0.7);
      h.shake(0.8);
      h.state.heat(0.3);
    },
    // Light-speed dash (works in the air and in flight)
    move(h) {
      const c = h.ctrl;
      if (h.cd.move === 0 && !h.channel && h.ctx.consume('move')) {
        h.cd.move = h.cdMax.move;
        const fly = h.flying;
        const mx = c.moving ? c.vel.x : h.fwd.x;
        const mz = c.moving ? c.vel.z : h.fwd.z;
        c.dash(mx, mz, 70, 0.17, fly ? h.aim.y * 40 : 0);
        h.state.dashFly = fly;
        h.fx.burst(c.pos.x, c.pos.y + 1, c.pos.z, 14, 6, 0.35, 0.15, 0xffffff);
        h.fx.ring(c.pos.x, c.pos.y + 1, c.pos.z, 0.3, 2.5, 0.25, SUN, 1.5, 3, true, c.heading);
        h.state.heat(0.12);
        h.shake(0.15);
      }
      if (h.state.dashFly && c.mode !== MODE_DASH) {
        h.state.dashFly = false;
        c.mode = MODE_FLY;
      }
    },
    step(h, dt) {
      const m = h.meter;
      if (!h.channel) m.value = Math.max(0, m.value - dt * (h.stun > 0 ? 0.28 : 0.12));
      if (h.stun > 0 && Math.random() < 0.3) {
        const p = h.ctrl.pos;
        h.fx.particle(p.x, p.y + 1.8, p.z, (Math.random() - 0.5), 2, (Math.random() - 0.5), 1, 0.2, 0.6, 0x666666, false);
      }
    },
  },
};
