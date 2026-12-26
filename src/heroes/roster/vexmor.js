// VEXMOR (Adam): 7 ft of obsidian armour and violet power. A slow, heavy flyer with
// seven specials (CYCLE switches), a shield and long cooldowns.
import { Vector3, Mesh, PlaneGeometry, SphereGeometry, DoubleSide, MeshBasicMaterial } from 'three';
import { box, sph, cyl, cap, cone, tor } from '../parts.js';
import { toon } from '../../renderer/materials.js';
import { PROJ_ORB, PROJ_ROCK, END_BOOM, END_NONE } from '../../fx/effects.js';
import { fpArm } from '../fpArms.js';

const OBS = 0x1b1a24, OBS2 = 0x2c2a3a, EDGE = 0x3d3a50, VIOLET = 0xa155ff, CLOAK = 0x2a1238, CLOAK2 = 0x120a18;
const _o = new Vector3();
const _o2 = new Vector3();
const _d = new Vector3();

/**
 * Velocity for a lobbed shot from o at `speed` (m/s) with gravity `grav` that lands on the
 * best target in front (soft auto-aim); without one, along the aim with a small lift.
 */
const _lob = { x: 0, y: 0, z: 0 };
function lobAt(h, o, speed, grav, lift, spreadX = 0, spreadZ = 0) {
  const tg = h.combat?.bestTarget(o.x, o.y, o.z, h.aim.x, 0, h.aim.z, 40, 0.6);
  if (tg) {
    const tx = tg.position.x - o.x, ty = tg.position.y + tg.height * 0.5 - o.y, tz = tg.position.z - o.z;
    const flat = Math.hypot(tx, tz) || 1;
    const t = flat / speed;
    _lob.x = (tx / flat) * speed + spreadX;
    _lob.z = (tz / flat) * speed + spreadZ;
    _lob.y = ty / t + 0.5 * grav * t; // lands on the target after t seconds
    return _lob;
  }
  _lob.x = h.aim.x * speed + spreadX;
  _lob.y = h.aim.y * speed + lift;
  _lob.z = h.aim.z * speed + spreadZ;
  return _lob;
}

export const VEX_SPECIALS = ['EYE LASER', 'CHEST BEAM', 'MISSILES', 'LIGHTNING', 'PULSE', 'TRAP ORBS', 'ROCK THROW'];

/** Animated cape hanging from the shoulders (CPU vertex wave, 70 vertices). */
export function makeCape(rig, { w, h, color, y, z, tatter = 0, segX = 6, segY = 9, extra = null }) {
  const geo = new PlaneGeometry(w, h, segX, segY);
  geo.translate(0, -h / 2, 0);
  const pos = geo.attributes.position;
  const base = Float32Array.from(pos.array);
  if (tatter) {
    for (let i = 0; i <= segX; i++) {
      const idx = segY * (segX + 1) + i; // bottom row
      base[idx * 3 + 1] += (i % 2 ? tatter : -tatter * 0.3);
    }
  }
  pos.setUsage(35048); // DynamicDrawUsage
  const mesh = new Mesh(geo, toon(color, { side: DoubleSide }));
  mesh.position.set(0, y, z);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  rig.bones.chest.add(mesh);
  rig.cloakHide.push(mesh);
  let flow = 0;
  const update = (c, dt, t) => {
    // lying flat in fast flight the cape streams out along the body instead of standing up off it
    const flat = 1 - 0.85 * Math.min(1, Math.max(0, rig.a.lean - 0.25));
    const target = (Math.min(1.3, c.speed / 12) + (c.grounded ? 0 : 0.35)) * flat;
    flow += (target - flow) * Math.min(1, dt * 4);
    const a = pos.array;
    for (let i = 0; i < a.length; i += 3) {
      const bx = base[i], by = base[i + 1];
      const d = -by / h; // 0 at the top, 1 at the bottom
      const wave = Math.sin(t * 5 + d * 5 + bx * 2) * 0.08 * d * (0.4 + flow);
      a[i] = bx * (1 + d * 0.15);
      a[i + 1] = by * (1 - flow * 0.35 * d) + (extra ? extra(t, bx, d) : 0);
      a[i + 2] = d * d * flow * h * 0.7 + wave + d * 0.08;
    }
    pos.needsUpdate = true;
  };
  update.mesh = mesh;
  return update;
}

const ZAP = Object.freeze({ tick: true, stun: 0.25, pop: 'ZAP!' });
const PULSE = Object.freeze({ kb: 11, up: 4, pop: 'ZZZAP!' });
const ROCK_HIT = Object.freeze({ kb: 12, up: 5, pop: 'CRUNCH!' });
const BH_PULL = { tick: true, pull: new Vector3(), pullT: 0.3, pullForce: 60, kb: 0 };
const BH_BANG = Object.freeze({ kb: 16, up: 8, pop: 'KA-BLAM!', hitDowned: false });

export default {
  id: 'vexmor',
  name: 'Vexmor',
  player: 'Adam',
  color: '#a155ff',
  catchphrase: 'Kneel.',
  ultTime: 4.8, // the black hole pulls for 4.2 s and then detonates
  role: 'Heavy caster',
  trav: 'flyer',
  move: { runSpeed: 6.5, accel: 40, flySpeed: 24 },
  stats: { health: 160, power: 5, speed: 2, range: 4 },
  cd: { attack: 0.27, special: 6, move: 14 },
  buttons: { attack: 'STRIKE', special: 'EYE LASER', ultimate: 'BLACK HOLE', move: 'CLOAK', cycle: 'CYCLE', shield: 'SHIELD' },
  rig: { hipY: 0.95, hipW: 0.18, chest: [0, 0.08, 0], head: [0, 0.6, 0], shoulder: [0.46, 0.48, 0], eye: 1.75, scale: 1.16, stride: 1.05, armSwing: 0.5, outline: 0.03, disc: 1.2 },

  build(rb) {
    // pelvis + armour skirt plates
    rb.part('hips', box(0.46, 0.24, 0.3), OBS, { y: 0.02 });
    rb.part('hips', box(0.2, 0.3, 0.06), OBS2, { y: -0.12, z: -0.16 });
    rb.pair('hips', 'hips', box(0.16, 0.3, 0.26), OBS2, { x: 0.24, y: -0.1, rz: 0.15 });
    // torso: broad chest, narrow waist, violet veins and core
    rb.part('chest', box(0.42, 0.26, 0.28), OBS, { y: 0.1 });
    rb.part('chest', box(0.7, 0.36, 0.4), OBS, { y: 0.38 });
    rb.part('chest', box(0.5, 0.2, 0.06), OBS2, { y: 0.4, z: -0.21 });
    rb.part('chest', tor(0.11, 0.035, 6, 16), EDGE, { y: 0.4, z: -0.25 });
    rb.glowPart('chest', sph(0.085, 12, 8), VIOLET, { y: 0.4, z: -0.24 });
    rb.glowPart('chest', box(0.02, 0.3, 0.02), VIOLET, { x: 0.2, y: 0.32, z: -0.205, rz: 0.4 });
    rb.glowPart('chest', box(0.02, 0.3, 0.02), VIOLET, { x: -0.2, y: 0.32, z: -0.205, rz: -0.4 });
    rb.glowPart('chest', box(0.02, 0.2, 0.02), VIOLET, { x: 0.08, y: 0.1, z: -0.145, rz: 0.2 });
    rb.glowPart('chest', box(0.02, 0.2, 0.02), VIOLET, { x: -0.08, y: 0.1, z: -0.145, rz: -0.2 });
    // shoulder pauldrons + missile pods
    rb.pair('chest', 'chest', sph(0.22, 12, 8), OBS2, { x: 0.46, y: 0.52, sy: 0.75 });
    rb.pair('chest', 'chest', cone(0.05, 0.18, 5), EDGE, { x: 0.52, y: 0.68, rz: -0.5 });
    rb.pair('chest', 'chest', box(0.2, 0.16, 0.32), OBS, { x: 0.46, y: 0.72, z: 0.02 });
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        rb.glowPair('chest', 'chest', cyl(0.03, 0.03, 0.02, 8), VIOLET, { x: 0.42 + i * 0.08, y: 0.69 + j * 0.07, z: -0.15, rx: Math.PI / 2 });
      }
    }
    // helmet: faceplate, eye slits, spiked crown
    rb.part('head', box(0.3, 0.34, 0.32), OBS, { y: 0.18 });
    rb.part('head', box(0.26, 0.2, 0.05), OBS2, { y: 0.12, z: -0.17 });
    rb.part('head', cyl(0.12, 0.15, 0.12, 6), OBS, { y: -0.02 });
    rb.glowPart('head', box(0.09, 0.025, 0.02), VIOLET, { x: 0.065, y: 0.22, z: -0.165, rz: -0.15 });
    rb.glowPart('head', box(0.09, 0.025, 0.02), VIOLET, { x: -0.065, y: 0.22, z: -0.165, rz: 0.15 });
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + ((i - 3) / 3) * 1.4;
      rb.part('head', cone(0.035, 0.2 + (i === 3 ? 0.1 : 0), 4), EDGE, { x: Math.cos(a) * 0.15, y: 0.42, z: Math.sin(a) * 0.15, rz: -Math.cos(a) * 0.25, rx: Math.sin(a) * 0.25 });
    }
    rb.part('head', tor(0.16, 0.025, 4, 16), EDGE, { y: 0.34, rx: Math.PI / 2 });
    // arms with rune gauntlets
    rb.pair('armR', 'armL', cap(0.09, 0.45, 8), OBS2, { y: -0.3 });
    rb.pair('armR', 'armL', box(0.2, 0.3, 0.2), OBS, { y: -0.56 });
    rb.glowPair('armR', 'armL', box(0.21, 0.025, 0.21), VIOLET, { y: -0.5 });
    rb.glowPair('armR', 'armL', box(0.03, 0.12, 0.21), VIOLET, { x: 0.1, y: -0.6 });
    rb.pair('armR', 'armL', sph(0.12, 8, 6), OBS2, { y: -0.75 });
    // legs + heavy boots
    rb.pair('legR', 'legL', cap(0.1, 0.62, 8), OBS2, { y: -0.4 });
    rb.pair('legR', 'legL', box(0.18, 0.2, 0.16), OBS, { y: -0.45, z: -0.05 });
    rb.pair('legR', 'legL', box(0.24, 0.16, 0.38), OBS, { y: -0.87, z: -0.05 });
    rb.glowPair('legR', 'legL', box(0.02, 0.16, 0.02), VIOLET, { x: 0.05, y: -0.44, z: -0.135 });
  },

  extras(rig) {
    const cape = makeCape(rig, { w: 0.9, h: 1.45, color: CLOAK, y: 0.58, z: 0.22, tatter: 0.12 });
    // shield dome (shown while SHIELD is held)
    const shield = new Mesh(new SphereGeometry(1.35, 20, 14), new MeshBasicMaterial({ color: 0x9b6bff, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
    shield.position.y = 1.0;
    shield.visible = false;
    rig.root.add(shield);
    rig.shieldMesh = shield;
    return (r, c, dt, t, hero) => {
      cape(c, dt, t);
      const on = !!hero?.state.shield;
      shield.visible = on && !r.cloaked;
      if (on) {
        const s = 1 + Math.sin(t * 9) * 0.03;
        shield.scale.set(s, s, s);
        shield.rotation.y = t;
      }
    };
  },

  init(h) {
    h.state.special = 0;
  },

  fpArms(ab) {
    // black gauntlets with glowing violet runes
    fpArm(ab, { sleeve: OBS2, r: 0.058, hand: OBS, handR: 0.062, fist: true, knuckle: EDGE, cuff: EDGE, cuffR: 0.076 });
    ab.pair(box(0.13, 0.05, 0.2), OBS, { y: 0.035, z: -0.3 });
    ab.glowPair(box(0.012, 0.006, 0.15), VIOLET, { y: 0.062, z: -0.3 });
    ab.glowPair(box(0.07, 0.006, 0.012), VIOLET, { y: 0.062, z: -0.26, ry: 0.6 });
    ab.glowPair(box(0.07, 0.006, 0.012), VIOLET, { y: 0.062, z: -0.26, ry: -0.6 });
    ab.glowPair(box(0.1, 0.006, 0.01), VIOLET, { y: 0.06, z: -0.53 });
  },
  fpExtras(set) {
    return (s, dt, t) => s.glowMat.color.setScalar(2 + Math.sin(t * 2.2) * 0.5);
  },
  /** Holding SHIELD blocks every hit. */
  onDamage(h, dmg, fx, fz) {
    if (!h.state.shield) return true;
    const p = h.ctrl.pos;
    h.fx.burst(p.x + (fx - p.x) * 0.3, p.y + 1.3, p.z + (fz - p.z) * 0.3, 8, 5, 0.3, 0.12, 0x9b6bff);
    return false;
  },
  powers: {
    attack(h) {
      h.rig.setCloak(false);
      const c = h.ctrl.pos, big = h.combo % 3 === 0;
      if (big && h.combat?.bestTarget(c.x, c.y + 1, c.z, h.fwd.x, 0, h.fwd.z, 4, 0.5)) {
        // someone right in front: a crushing punch (the laser would start behind them)
        h.rig.play('punch', 0.21);
        h.melee(1.4, 1.3, 20, VIOLET, 4);
      } else if (big) {
        h.rig.play('punch', 0.19);
        const p = h.at(h.rig.a.side * 0.4, 1.3, 0.6, _o);
        h.laser(p, h.aim, 24, 0.12, VIOLET, 0.12, 14);
      } else {
        h.rig.play('punch', 0.19);
        h.melee(1.4, 1.3, 14, VIOLET, 1.5);
      }
    },
    cycle(h) {
      h.state.special = (h.state.special + 1) % VEX_SPECIALS.length;
      h.ctx.setButtonLabel('special', VEX_SPECIALS[h.state.special]);
    },
    special(h) {
      h.rig.setCloak(false);
      const fx = h.fx;
      switch (h.state.special) {
        case 0: { // eye lasers
          h.rig.hold('eyes');
          const b1 = fx.beam(0, 0, 0, 0, 0, 0, 0.07, VIOLET, -1, 4);
          const b2 = fx.beam(0, 0, 0, 0, 0, 0, 0.07, VIOLET, -1, 4);
          h.channelStart('eyes', 'special', 1.6, (hh) => {
            hh.laser(hh.at(0.065, 1.69, 0.2, _o), hh.aim, 40, 0.07, VIOLET, 0, 9, b1);
            hh.laser(hh.at(-0.065, 1.69, 0.2, _o), hh.aim, 40, 0.07, VIOLET, 0, 9, b2);
          }, (hh) => { fx.endBeam(b1); fx.endBeam(b2); hh.rig.release(); });
          break;
        }
        case 1: { // chest beam
          h.rig.hold('beamBoth');
          const b = fx.beam(0, 0, 0, 0, 0, 0, 0.35, VIOLET, -1, 4);
          h.channelStart('chest', 'special', 2, (hh) => {
            hh.laser(hh.at(0, 1.34, 0.35, _o), hh.aim, 45, 0.35, VIOLET, 0, 16, b);
            hh.shake(0.03);
          }, (hh) => { fx.endBeam(b); hh.rig.release(); });
          break;
        }
        case 2: // shoulder missiles
          h.channelStart('missiles', null, 0.62, (hh, dt, t, ch) => {
            ch.n = ch.n || 0;
            if (t > ch.n * 0.1 && ch.n < 6) {
              const side = ch.n & 1 ? -1 : 1;
              const o = hh.at(side * 0.46, 1.78, 0.1, _o);
              const spread = (ch.n - 2.5) * 0.12;
              const v = lobAt(hh, o, 30, 4, 6, hh.right.x * spread * 6, hh.right.z * spread * 6);
              fx.projectile(PROJ_ORB, o.x, o.y, o.z, v.x, v.y, v.z, 0.14, VIOLET, 1.6, { grav: 4, end: END_BOOM, trail: 1, dmg: 9, splash: 2.2, splashDmg: 6 });
              ch.n++;
            }
          });
          break;
        case 3: // lightning from the gauntlets
          h.rig.hold('beamBoth');
          h.channelStart('lightning', 'special', 1.3, (hh, dt, t, ch) => {
            ch.k = (ch.k || 0) - dt;
            if (ch.k > 0) return;
            ch.k = 0.06;
            const o = hh.at(0, 1.25, 0.8, _o2);
            let px = o.x, py = o.y, pz = o.z;
            let len = hh.cast(o, hh.aim, 22);
            // the bolt strikes the enemy in front (not just wherever the aim meets a wall)
            let ax = hh.aim.x, ay = hh.aim.y, az = hh.aim.z;
            const tg = hh.combat?.bestTarget(o.x, o.y, o.z, hh.aim.x, hh.aim.y, hh.aim.z, 22, 0.75);
            if (tg) {
              const tx = tg.position.x - o.x, ty = tg.position.y + tg.height * 0.5 - o.y, tz = tg.position.z - o.z;
              const d = Math.hypot(tx, ty, tz) || 1;
              if (d <= len + 1) { ax = tx / d; ay = ty / d; az = tz / d; len = d; }
            }
            for (let s = 1; s <= 5; s++) {
              const f = (len * s) / 5;
              const j = s === 5 ? 0 : 0.9;
              const nx = o.x + ax * f + (Math.random() - 0.5) * j;
              const ny = o.y + ay * f + (Math.random() - 0.5) * j;
              const nz = o.z + az * f + (Math.random() - 0.5) * j;
              fx.beam(px, py, pz, nx, ny, nz, 0.05, 0xd9c2ff, 0.08, 5);
              px = nx; py = ny; pz = nz;
            }
            hh.strike(px, py, pz, 1.2, 7, 0xd9c2ff, ZAP);
          }, (hh) => hh.rig.release());
          break;
        case 4: { // pulse
          h.rig.play('cast', 0.5);
          const p = h.ctrl.pos;
          fx.ring(p.x, p.y + 0.3, p.z, 0.5, 10, 0.5, VIOLET, 2);
          fx.ring(p.x, p.y + 1.2, p.z, 0.5, 7, 0.4, 0xd9c2ff, 1);
          fx.burst(p.x, p.y + 1, p.z, 30, 14, 0.5, 0.15, VIOLET);
          h.strike(p.x, p.y + 1, p.z, 8, 24, VIOLET, PULSE);
          h.shake(0.4);
          break;
        }
        case 5: // trap orbs
          h.rig.play('cast', 0.4);
          for (let i = -1; i <= 1; i++) {
            const o = h.at(i * 2.5, 0.8, 4 + Math.abs(i) * -1, _o);
            // each orb drifts towards the nearest enemy ahead of it (they still sit and wait if there's none)
            let vx = 0, vy = 0, vz = 0;
            const tg = h.combat?.bestTarget(o.x, o.y, o.z, h.fwd.x, 0, h.fwd.z, 18, 0.2);
            if (tg) {
              const tx = tg.position.x - o.x, ty = tg.position.y + tg.height * 0.5 - o.y, tz = tg.position.z - o.z;
              const d = Math.hypot(tx, ty, tz) || 1;
              vx = (tx / d) * 7; vy = (ty / d) * 7; vz = (tz / d) * 7;
            }
            fx.projectile(PROJ_ORB, o.x, o.y, o.z, vx, vy, vz, 0.35, VIOLET, 8, { end: END_BOOM, hitWorld: false, spin: 2, trap: 1.6, trapDmg: 30 });
            fx.ring(o.x, o.y, o.z, 0.2, 1.2, 0.4, VIOLET, 1);
          }
          break;
        default: // rock throw: rip a boulder out of the ground and hurl it
          h.rig.play('throw', 0.6);
          h.channelStart('rock', null, 0.4, (hh, dt, t, ch) => {
            const o = hh.at(0.3, 2.6, 0.3, _o);
            if (!ch.lifted) {
              ch.lifted = true;
              const g = hh.at(0, 0.1, 1.5, _o2);
              fx.burst(g.x, g.y, g.z, 10, 5, 0.7, 0.25, 0x6b6257, false, 10, 4);
            }
            if (t >= 0.38 && !ch.thrown) {
              ch.thrown = true;
              const v = lobAt(hh, o, 28, 14, 4);
              fx.projectile(PROJ_ROCK, o.x, o.y, o.z, v.x, v.y, v.z, 0.75, 0x6b6257, 3, { grav: 14, end: END_BOOM, spin: 4, dmg: 32, splash: 3.5, splashDmg: 16, hit: ROCK_HIT });
            }
          });
      }
    },
    // Mini black hole: pulls everything in, then collapses with a bang
    ultimate(h) {
      h.rig.setCloak(false);
      h.rig.play('cast', 0.8);
      const o = h.at(0, 2.5, 14, _o);
      h.state.bh = { x: o.x, y: o.y, z: o.z, t: 0, ring: 0 };
      h.fx.projectile(PROJ_ORB, o.x, o.y, o.z, 0, 0, 0, 1.3, 0x000000, 4.2, { end: END_NONE, hitWorld: false, spin: 1 });
      h.shake(0.5);
    },
    // (shield blocking is in onDamage below)
    shield(h, held, dt) {
      h.state.shield = held;
      if (held) {
        h.ctrl.speedMul = 0.5;
        h.rig.setCloak(false);
      } else if (!h.rig.cloaked) h.ctrl.speedMul = 1;
    },
    // Cloak: invisible for 6 s (attacking reveals him)
    move(h) {
      if (h.cd.move === 0 && h.ctx.consume('move') && !h.flying) {
        h.cd.move = h.cdMax.move;
        h.rig.setCloak(true);
        h.state.cloakT = 6;
        const p = h.ctrl.pos;
        h.fx.burst(p.x, p.y + 1, p.z, 16, 4, 0.6, 0.2, 0x6b3fa0, false);
      }
    },
    step(h, dt) {
      if (h.state.cloakT > 0) {
        h.state.cloakT -= dt;
        if (h.state.cloakT <= 0) h.rig.setCloak(false);
      }
      const bh = h.state.bh;
      if (bh) {
        bh.t += dt;
        const fx = h.fx;
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2;
          const e = Math.random() * 2 - 1;
          const r = 6 + Math.random() * 4;
          const s = Math.sqrt(1 - e * e);
          const px = bh.x + Math.cos(a) * s * r, py = bh.y + e * r * 0.6, pz = bh.z + Math.sin(a) * s * r;
          fx.particle(px, py, pz, (bh.x - px) * 2.2, (bh.y - py) * 2.2, (bh.z - pz) * 2.2, 0.45, 0.1, 0.02, i ? VIOLET : 0xffffff);
        }
        bh.ring -= dt;
        if (bh.ring <= 0) {
          bh.ring = 0.18;
          fx.ring(bh.x, bh.y, bh.z, 4, 1.4, 0.35, VIOLET, 1.5, 3, true, Math.random() * 6);
          BH_PULL.pull.set(bh.x, bh.y - 1, bh.z);
          h.strike(bh.x, bh.y, bh.z, 9, 6, VIOLET, BH_PULL);
        }
        h.shake(0.02);
        if (bh.t > 4) {
          fx.burst(bh.x, bh.y, bh.z, 50, 20, 0.7, 0.25, VIOLET);
          fx.ring(bh.x, bh.y, bh.z, 1, 16, 0.6, VIOLET, 2);
          h.strike(bh.x, bh.y, bh.z, 10, 60, VIOLET, BH_BANG);
          h.shake(0.7);
          h.state.bh = null;
        }
      }
    },
  },
};
