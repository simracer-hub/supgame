// TIMEPUH (Aaryan): teal-and-gold time hero. Rewinds 3 seconds, drops slow-motion
// bubbles and serves a 10/10 glam wave. Fragile, so timing matters.
import { Vector3, Mesh, Group, SphereGeometry, MeshBasicMaterial } from 'three';
import { box, sph, cyl, cap, tor, dome } from '../parts.js';
import { PartBuilder } from '../../renderer/geoKit.js';
import { toon, outline } from '../../renderer/materials.js';
import { fpArm } from '../fpArms.js';

const TEAL = 0x13a8a0, TEAL2 = 0x0b6f6a, GOLD = 0xffc533, WHITE = 0xf6f1e3, DARK = 0x1a2326, SKIN = 0xb07a55, PINK = 0xff5fb0;
const HIST = 180; // 3 s of positions at 60 Hz
const _o = new Vector3();

function gearGeo(r, teeth) {
  const pb = new PartBuilder();
  pb.add(tor(r, r * 0.25, 4, 16), GOLD);
  pb.add(cyl(r * 0.25, r * 0.25, r * 0.3, 8), GOLD, { rx: Math.PI / 2 });
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    pb.add(box(r * 0.3, r * 0.3, r * 0.3), GOLD, { x: Math.cos(a) * r * 1.25, y: Math.sin(a) * r * 1.25, rz: a });
  }
  return pb;
}

const BUBBLE = Object.freeze({ slow: 0.18, slowT: 0.35, time: true });
const GLAM = Object.freeze({ glam: 6, kb: 0, up: 0, pop: 'SLAY!' });

export default {
  id: 'timepuh',
  name: 'Timepuh',
  player: 'Aaryan',
  color: '#13a8a0',
  catchphrase: "It's about time.",
  role: 'Time trickster',
  trav: 'agile',
  stats: { health: 85, power: 3, speed: 4, range: 3 },
  cd: { attack: 0.14, special: 9, move: 8 },
  buttons: { attack: 'PUNCH', special: 'SLOW-MO', ultimate: 'GLAM WAVE', move: 'REWIND' },
  rig: { hipY: 0.94, hipW: 0.16, chest: [0, 0.08, 0], head: [0, 0.58, 0], shoulder: [0.39, 0.47, 0], eye: 1.7, outline: 0.03 },

  build(rb) {
    rb.part('hips', box(0.4, 0.2, 0.26), TEAL2, { y: 0 });
    rb.part('hips', box(0.42, 0.06, 0.28), GOLD, { y: 0.08 });
    rb.part('chest', box(0.54, 0.6, 0.3), TEAL, { y: 0.28 });
    rb.pair('chest', 'chest', box(0.04, 0.6, 0.31), GOLD, { x: 0.2, y: 0.28 });
    // clock emblem face (hands are animated, see extras)
    rb.part('chest', cyl(0.14, 0.14, 0.03, 20), WHITE, { y: 0.36, z: -0.16, rx: Math.PI / 2 });
    rb.part('chest', tor(0.14, 0.02, 4, 20), GOLD, { y: 0.36, z: -0.165 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rb.part('chest', box(0.012, 0.03, 0.01), DARK, { x: Math.sin(a) * 0.11, y: 0.36 + Math.cos(a) * 0.11, z: -0.18, rz: -a });
    }
    rb.pair('chest', 'chest', sph(0.13, 10, 8), TEAL2, { x: 0.39, y: 0.5, sy: 0.7 });
    // head: teal cowl with gold visor band
    rb.part('head', sph(0.19, 14, 10), SKIN, { y: 0.16 });
    rb.part('head', dome(0.205, 14, 6), TEAL, { y: 0.17, z: 0.02 });
    rb.part('head', box(0.34, 0.06, 0.3), TEAL2, { y: 0.15, z: 0.04 });
    rb.part('head', box(0.3, 0.065, 0.07), GOLD, { y: 0.19, z: -0.15 });
    rb.glowPart('head', box(0.24, 0.02, 0.02), 0x7ffff0, { y: 0.19, z: -0.19 });
    rb.part('head', box(0.06, 0.018, 0.02), 0x6b3a2a, { y: 0.07, z: -0.18 });
    // arms: right has the gold watch gauntlet
    rb.pair('armR', 'armL', cap(0.085, 0.46, 8), TEAL, { y: -0.3 });
    rb.part('armR', cyl(0.12, 0.11, 0.24, 12), GOLD, { y: -0.5 });
    rb.part('armR', cyl(0.08, 0.08, 0.03, 16), WHITE, { y: -0.5, z: -0.12, rx: Math.PI / 2 });
    rb.glowPart('armR', box(0.01, 0.06, 0.01), 0x7ffff0, { y: -0.48, z: -0.14 });
    rb.part('armL', cyl(0.095, 0.095, 0.08, 10), TEAL2, { y: -0.55 });
    rb.pair('armR', 'armL', sph(0.09, 10, 8), WHITE, { y: -0.67 });
    rb.pair('legR', 'legL', cap(0.1, 0.62, 8), TEAL, { y: -0.42 });
    rb.pair('legR', 'legL', box(0.035, 0.62, 0.02), GOLD, { x: 0.1, y: -0.42 });
    rb.pair('legR', 'legL', box(0.2, 0.14, 0.34), GOLD, { y: -0.87, z: -0.05 });
  },

  extras(rig) {
    // clock hands on the emblem
    const hm = toon(DARK);
    const hour = new Mesh(box(0.016, 0.07, 0.01).translate(0, 0.035, 0), hm);
    const minute = new Mesh(box(0.012, 0.1, 0.01).translate(0, 0.05, 0), hm);
    hour.position.set(0, 0.36, -0.185);
    minute.position.set(0, 0.36, -0.19);
    rig.bones.chest.add(hour, minute);
    // floating gears
    const gears = new Group();
    const pb = gearGeo(0.12, 8);
    const g1 = pb.build();
    const g2 = gearGeo(0.08, 6).build();
    const gm = toon(0xffffff, { vertexColors: true });
    const list = [];
    for (let i = 0; i < 4; i++) {
      const m = new Mesh(i & 1 ? g2 : g1, gm);
      const a = (i / 4) * Math.PI * 2;
      m.position.set(Math.cos(a) * 0.65, 0.3 + (i % 2) * 0.5, Math.sin(a) * 0.65);
      gears.add(m);
      list.push(m);
    }
    gears.position.y = 1.0;
    rig.root.add(gears);
    rig.cloakHide.push(gears);
    return (r, c, dt, t, hero) => {
      const fast = hero?.state.rewinding ? -12 : 1;
      minute.rotation.z = -t * 1.2 * fast;
      hour.rotation.z = -t * 0.1 * fast;
      gears.rotation.y = t * 0.6 * fast;
      for (let i = 0; i < list.length; i++) {
        list[i].rotation.z = t * (i & 1 ? -2 : 1.4) * fast;
        list[i].position.y = 0.3 + (i % 2) * 0.5 + Math.sin(t * 1.5 + i) * 0.06;
      }
    };
  },

  init(h) {
    h.state.hist = new Float32Array(HIST * 4);
    h.state.hi = 0;
    h.state.hn = 0;
    const bubble = new Mesh(new SphereGeometry(1, 24, 16), new MeshBasicMaterial({ color: 0x7ffff0, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }));
    bubble.visible = false;
    h.ctx.scene.add(bubble);
    h.state.bubble = bubble;
    h.state.bubbleT = 0;
  },
  dispose(h) {
    h.state.bubble.removeFromParent();
  },

  fpArms(ab) {
    // teal sleeves; a gold wristwatch gauntlet ticking on the left arm
    fpArm(ab, { sleeve: TEAL, r: 0.058, hand: SKIN, handR: 0.055, cuff: WHITE, cuffR: 0.066 });
    ab.part('L', cyl(0.074, 0.074, 0.1, 16), GOLD, { rx: Math.PI / 2, z: -0.36 });
    ab.part('L', cyl(0.052, 0.052, 0.02, 20), GOLD, { y: 0.074, z: -0.36 });
    ab.part('L', cyl(0.044, 0.044, 0.022, 20), WHITE, { y: 0.077, z: -0.36 });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ab.part('L', box(0.006, 0.004, 0.012), DARK, { x: Math.sin(a) * 0.034, y: 0.089, z: -0.36 - Math.cos(a) * 0.034, ry: -a });
    }
  },
  fpExtras(set, arms) {
    const pb = new PartBuilder();
    pb.add(box(0.005, 0.004, 0.036), DARK, { z: -0.016 });
    pb.add(box(0.007, 0.004, 0.024), PINK, { y: -0.001, z: -0.01, ry: 2.1 });
    const hand = arms.makeMesh(pb);
    hand.children[1].visible = false; // too small for an outline
    hand.position.set(0, 0.091, -0.36);
    set.armL.add(hand);
    return (s, dt, t, h) => {
      const fast = h.state.rewinding ? -12 : 1; // spins backwards while rewinding
      const sec = Math.floor(t * Math.abs(fast));
      const tick = Math.min(1, (t * Math.abs(fast) - sec) * 8);
      hand.rotation.y = -Math.sign(fast) * ((sec + tick) % 60) * (Math.PI / 30);
    };
  },
  powers: {
    // punches leave golden clock-face afterimages
    attack(h) {
      h.rig.play('punch', 0.14);
      h.melee(1.1, 1.3, 9, GOLD, 2);
      const p = h.at(h.rig.a.side * -0.2, 1.3, 1.2, _o);
      h.fx.ring(p.x, p.y, p.z, 0.15, 0.6, 0.45, GOLD, 1.2, 2.5, true, h.ctrl.heading);
      h.fx.ring(p.x, p.y, p.z, 0.05, 0.35, 0.35, 0x7ffff0, 1, 2, true, h.ctrl.heading);
    },
    // Slow-motion bubble: everything inside slows to a crawl
    special(h) {
      h.rig.play('cast', 0.5);
      const p = h.at(0, 1, 3, _o);
      h.state.bubble.position.copy(p);
      h.state.bubbleT = 6;
      h.fx.ring(p.x, p.y, p.z, 0.5, 6, 0.5, 0x7ffff0, 1.5);
      h.zone(p.x, p.y, p.z, 5.5, 6, 0, BUBBLE, 0.2);
    },
    // 10/10 BADDIE glam wave
    ultimate(h) {
      h.rig.play('pose', 1.2);
      h.say('10/10 BADDIE!', 1800);
      const p = h.ctrl.pos;
      for (let i = 0; i < 3; i++) h.fx.ring(p.x, p.y + 0.4 + i * 0.6, p.z, 0.5, 14 + i * 3, 0.8 + i * 0.15, i === 1 ? PINK : GOLD, 2, 2.5);
      h.fx.burst(p.x, p.y + 1.5, p.z, 40, 12, 1.2, 0.12, PINK, true, 2, 3);
      h.fx.burst(p.x, p.y + 1.5, p.z, 40, 12, 1.2, 0.1, GOLD, true, 2, 3);
      h.strike(p.x, p.y + 1, p.z, 12, 30, PINK, GLAM);
      h.ctx.flash(0.35);
      h.shake(0.5);
    },
    // REWIND: jump back to where you were 3 seconds ago (health too)
    move(h) {
      const s = h.state;
      const c = h.ctrl;
      if (h.cd.move === 0 && !h.channel && s.hn > 30 && h.ctx.consume('move')) {
        h.cd.move = h.cdMax.move;
        const n = s.hn;
        const oldest = (s.hi - n + HIST) % HIST;
        // afterimage trail along the path
        for (let k = 0; k < n; k += 8) {
          const j = ((oldest + k) % HIST) * 4;
          h.fx.particle(s.hist[j], s.hist[j + 1] + 1, s.hist[j + 2], 0, 0.5, 0, 0.6 + k / n * 0.4, 0.25, 0, 0x7ffff0, true);
        }
        const j = oldest * 4;
        c.teleport(s.hist[j], s.hist[j + 1], s.hist[j + 2]);
        h.hp = Math.max(h.hp, s.hist[j + 3]);
        s.hn = 0;
        s.rewinding = 0.6;
        h.fx.ring(c.pos.x, c.pos.y + 1, c.pos.z, 2.5, 0.3, 0.5, 0x7ffff0, 1.5, 2.5, true, c.heading);
        h.fx.burst(c.pos.x, c.pos.y + 1, c.pos.z, 20, 6, 0.5, 0.12, GOLD);
        h.ctx.tint(0.35, 0x13a8a0);
      }
    },
    /** Damage from Eclipse is permanent: take it out of the remembered health too. */
    scar(h, lost) {
      const a = h.state.hist;
      for (let i = 3; i < a.length; i += 4) a[i] = Math.max(0, a[i] - lost);
    },
    step(h, dt) {
      const s = h.state;
      const c = h.ctrl;
      const j = s.hi * 4;
      s.hist[j] = c.pos.x;
      s.hist[j + 1] = c.pos.y;
      s.hist[j + 2] = c.pos.z;
      s.hist[j + 3] = h.hp;
      s.hi = (s.hi + 1) % HIST;
      if (s.hn < HIST) s.hn++;
      if (s.rewinding > 0) s.rewinding = Math.max(0, s.rewinding - dt);
      const b = s.bubble;
      if (s.bubbleT > 0) {
        s.bubbleT -= dt;
        const grow = Math.min(1, (6 - s.bubbleT) * 4) * (s.bubbleT < 0.3 ? s.bubbleT / 0.3 : 1);
        b.visible = true;
        b.scale.setScalar(5.5 * grow);
        b.rotation.y += dt;
        if (Math.random() < 0.2) h.fx.particle(b.position.x + (Math.random() - 0.5) * 8, b.position.y + Math.random() * 4 - 1, b.position.z + (Math.random() - 0.5) * 8, 0, 0.2, 0, 1.2, 0.08, 0, 0x7ffff0);
      } else b.visible = false;
    },
  },
};
