// CURRY MUNCHER (Zain): tracksuit, backwards cap and a glowing "67" chain. Hurls
// boomerang 6s and 7s, surfs on a giant 7. Deadly at range, weak up close.
import { Vector3, Mesh, Group, MeshBasicMaterial } from 'three';
import { box, sph, cyl, cap, tor, dome } from '../parts.js';
import { toon, outline } from '../../renderer/materials.js';
import { digitGeometry } from '../../fx/digits.js';
import { PROJ_SIX, PROJ_SEVEN, END_SPARKS, END_DIGITS, END_BOOM } from '../../fx/effects.js';
import { fpArm } from '../fpArms.js';

const BLACK = 0x17171b, ORANGE = 0xff7a1a, ORANGE2 = 0xd9600e, WHITE = 0xf4f4f4, SKIN = 0x8d5a3b, GOLD = 0xffc533, HAIR = 0x120d0a, DIGIT = 0xff8a1f;
const _o = new Vector3();

const COMBO_HIT = Object.freeze({ kb: 7, up: 3, pop: '67!' });

export default {
  id: 'curry',
  name: 'Curry Muncher',
  player: 'Zain',
  color: '#ff7a1a',
  catchphrase: 'Six... SEVENNN!',
  ultTime: 4.8, // numbers are still falling for a moment after the storm ends
  role: 'Long-range thrower',
  trav: 'sprinter',
  stats: { health: 100, power: 4, speed: 5, range: 5 },
  cd: { attack: 0.34, special: 5 },
  punch: { dmg: 9, up: 1.3, hex: DIGIT },
  buttons: { attack: 'THROW 6/7', special: '67 COMBO', ultimate: '67 STORM', move: 'NUMBER SURF' },
  rig: { hipY: 0.94, hipW: 0.16, chest: [0, 0.08, 0], head: [0, 0.57, 0], shoulder: [0.39, 0.46, 0], eye: 1.7, outline: 0.032, stride: 1.3 },

  build(rb) {
    rb.part('hips', box(0.4, 0.2, 0.26), BLACK, { y: 0 });
    rb.pair('legR', 'legL', cap(0.1, 0.62, 8), BLACK, { y: -0.42 });
    rb.pair('legR', 'legL', box(0.035, 0.62, 0.02), ORANGE, { x: 0.105, y: -0.42 });
    rb.pair('legR', 'legL', box(0.21, 0.14, 0.36), WHITE, { y: -0.87, z: -0.06 });
    rb.pair('legR', 'legL', box(0.22, 0.04, 0.37), 0xd0d0d0, { y: -0.92, z: -0.06 });
    // jacket: black body, orange panels
    rb.part('chest', box(0.54, 0.58, 0.3), BLACK, { y: 0.27 });
    rb.part('chest', box(0.55, 0.16, 0.31), ORANGE, { y: 0.47 });
    rb.part('chest', box(0.56, 0.06, 0.32), ORANGE2, { y: 0.0 });
    rb.part('chest', box(0.02, 0.5, 0.02), 0xbdbdbd, { y: 0.27, z: -0.16 });
    // gold chain + "67" pendant (glowing)
    rb.part('chest', tor(0.17, 0.018, 4, 20), GOLD, { y: 0.46, z: -0.06, rx: 1.25 });
    rb.part('chest', box(0.2, 0.13, 0.03), GOLD, { y: 0.3, z: -0.17 });
    rb.glowPart('chest', digitGeometry(6, 0.2).clone(), DIGIT, { x: -0.045, y: 0.3, z: -0.19, s: 0.04 });
    rb.glowPart('chest', digitGeometry(7, 0.2).clone(), DIGIT, { x: 0.045, y: 0.3, z: -0.19, s: 0.04 });
    // head + backwards cap
    rb.part('head', sph(0.19, 14, 10), SKIN, { y: 0.15 });
    rb.part('head', box(0.22, 0.05, 0.1), HAIR, { y: 0.24, z: -0.12 });
    rb.part('head', dome(0.2, 14, 6), ORANGE, { y: 0.2, z: 0.01 });
    rb.part('head', box(0.22, 0.03, 0.17), BLACK, { y: 0.2, z: 0.23, rx: -0.15 });
    rb.part('head', cyl(0.03, 0.03, 0.02, 8), BLACK, { y: 0.4 });
    rb.part('head', box(0.07, 0.018, 0.02), 0x5a2f22, { y: 0.07, z: -0.18 });
    rb.pair('head', 'head', sph(0.028, 6, 4), 0x111111, { x: 0.07, y: 0.16, z: -0.17 });
    // sleeves + hands
    rb.pair('armR', 'armL', cap(0.085, 0.46, 8), BLACK, { y: -0.3 });
    rb.pair('armR', 'armL', box(0.03, 0.46, 0.02), ORANGE, { x: 0.085, y: -0.3 });
    rb.pair('armR', 'armL', sph(0.085, 10, 8), SKIN, { y: -0.64 });
  },

  extras(rig) {
    const glowMat = new MeshBasicMaterial({ color: DIGIT, toneMapped: false, fog: false });
    glowMat.color.multiplyScalar(2.2);
    const orbit = [];
    for (const side of ['armR', 'armL']) {
      const g = new Group();
      const six = new Mesh(digitGeometry(6), glowMat);
      const seven = new Mesh(digitGeometry(7), glowMat);
      six.scale.setScalar(0.07);
      seven.scale.setScalar(0.07);
      six.position.x = 0.2;
      seven.position.x = -0.2;
      g.add(six, seven);
      g.position.y = -0.66;
      rig.bones[side].add(g);
      orbit.push(g);
      rig.cloakHide.push(g);
    }
    // the giant surfing 7
    const board = new Group();
    const bg = digitGeometry(7, 0.35);
    const bm = new Mesh(bg, toon(ORANGE, { emissive: ORANGE, emissiveIntensity: 0.6 }));
    bm.castShadow = true;
    board.add(bm, new Mesh(bg, outline(0.04)));
    board.rotation.x = -Math.PI / 2;
    board.rotation.z = Math.PI / 2;
    board.scale.setScalar(0.55);
    board.position.y = 0.12;
    board.visible = false;
    rig.root.add(board);
    return (r, c, dt, t, hero) => {
      for (let i = 0; i < orbit.length; i++) {
        orbit[i].rotation.y = t * 4 * (i ? -1 : 1);
        orbit[i].rotation.x = Math.sin(t * 2 + i) * 0.4;
      }
      const surf = !!hero?.state.surfing;
      board.visible = surf;
      if (surf) {
        r.bones.body.position.y = 0.28;
        board.position.y = 0.16 + Math.sin(t * 6) * 0.04;
        board.rotation.y = Math.sin(t * 3) * 0.08;
        r.bones.legL.rotation.x = 0.35;
        r.bones.legR.rotation.x = -0.35;
      } else r.bones.body.position.y = 0;
    };
  },

  fpArms(ab) {
    // hands holding glowing 6s and 7s
    fpArm(ab, { sleeve: BLACK, r: 0.056, hand: SKIN, handR: 0.055, cuff: ORANGE, cuffR: 0.066 });
    ab.pair(cyl(0.059, 0.059, 0.03, 12), ORANGE, { rx: Math.PI / 2, z: -0.2 });
    ab.glow('R', digitGeometry(7, 0.25).clone(), DIGIT, { s: 0.05, x: -0.01, y: 0.1, z: -0.5 });
    ab.glow('L', digitGeometry(6, 0.25).clone(), DIGIT, { s: 0.05, x: 0.01, y: 0.1, z: -0.5 });
  },
  fpExtras(set) {
    return (s, dt, t) => s.glowMat.color.setScalar(2.2 + Math.sin(t * 4) * 0.5);
  },
  powers: {
    // boomerang 6s and 7s
    attack(h) {
      h.rig.play('throw', 0.32);
      const o = h.at(0.35, 1.45, 0.5, _o);
      const a = h.aim;
      h.fx.projectile(h.combo & 1 ? PROJ_SIX : PROJ_SEVEN, o.x, o.y, o.z, a.x * 28, a.y * 28 + 1, a.z * 28, 0.32, DIGIT, 1.1, { boomerang: h.ctrl.pos, end: END_SPARKS, spin: 14, trail: 1, dmg: 11, pierce: true });
    },
    // 67 COMBO: a 6 then a 7 that both explode into a shower of digits
    special(h) {
      h.rig.play('throw', 0.5);
      h.channelStart('combo', null, 0.32, (hh, dt, t, ch) => {
        if (!ch.n || (ch.n === 1 && t > 0.22)) {
          const o = hh.at(0.35, 1.5, 0.5, _o);
          const a = hh.aim;
          hh.fx.projectile(ch.n ? PROJ_SEVEN : PROJ_SIX, o.x, o.y, o.z, a.x * 22, a.y * 22 + 3, a.z * 22, 0.5, DIGIT, 0.75, { end: END_DIGITS, spin: 10, trail: 1, grav: 4, dmg: 16, splash: 3, splashDmg: 12, hit: COMBO_HIT });
          ch.n = (ch.n || 0) + 1;
          if (ch.n === 2) hh.say('SIX... SEVEN!', 1000);
        }
      });
    },
    // 67 STORM: digits rain from the sky all around
    ultimate(h) {
      h.rig.play('cast', 0.6);
      h.shake(0.3);
      h.channelStart('storm', null, 3.6, (hh, dt, t, ch) => {
        ch.k = (ch.k || 0) - dt;
        if (ch.k > 0) return;
        ch.k = 0.07;
        const p = hh.ctrl.pos;
        const ang = Math.random() * Math.PI * 2;
        const r = 3 + Math.random() * 15;
        let x = p.x + Math.cos(ang) * r + hh.fwd.x * 6, z = p.z + Math.sin(ang) * r + hh.fwd.z * 6;
        // most of the numbers home in on enemies in the area, so every one of them gets hit
        const ts = hh.combat?.targets;
        if (ts && ts.length && Math.random() < 0.65) {
          for (let k = 0; k < 4; k++) {
            const tg = ts[(Math.random() * ts.length) | 0];
            if (!tg || !tg.alive) continue;
            const dx = tg.position.x - p.x, dz = tg.position.z - p.z;
            if (dx * dx + dz * dz > 26 * 26) continue;
            x = tg.position.x + (Math.random() - 0.5) * 2;
            z = tg.position.z + (Math.random() - 0.5) * 2;
            break;
          }
        }
        hh.fx.projectile(Math.random() < 0.5 ? PROJ_SIX : PROJ_SEVEN, x, p.y + 20, z, 0, -28, 0, 0.6, DIGIT, 2, { end: END_BOOM, spin: 6, trail: 1, dmg: 14, splash: 2.6, splashDmg: 10 });
        if (Math.random() < 0.15) hh.shake(0.08);
      });
    },
    // NUMBER SURF: hold MOVE to ride a giant 7
    move(h) {
      const c = h.ctrl;
      const on = h.ctx.input.btn.move.held && !h.channel;
      if (on !== !!h.state.surfing) {
        h.state.surfing = on;
        h.fx.burst(c.pos.x, c.pos.y + 0.3, c.pos.z, 12, 5, 0.35, 0.12, DIGIT);
      }
      c.speedMul = on ? 1.9 : 1;
      if (on && c.speed > 3 && Math.random() < 0.6) {
        h.fx.particle(c.pos.x - h.fwd.x * 0.7, c.pos.y + 0.15, c.pos.z - h.fwd.z * 0.7, 0, 0.5, 0, 0.35, 0.14, 0, DIGIT);
      }
    },
  },
};
