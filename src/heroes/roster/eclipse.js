// ECLIPSE (created by Ayaan): designed to be the strongest hero on the roster. Matte black armour with gold
// lines, a spinning gold core, horned helm, a floating star-flecked cape and orbiting
// rocks. Fastest flyer in the game with his own seven-power layout.
//
// Powers: FLIGHT, GRAVITY GRIP (lift and throw props, cars, enemies and whole buildings:
// see game/grip.js), control of time (FREEZE, SLOW, FAST and hold to REWIND), WARP STEP, ORBIT SHIELD + SHIELD BLAST,
// EVENT HORIZON (slam chain), SUPERNOVA, and a second page of shadow powers with an army
// of his own (game/shadows.js), and more power types to pick from (game/powerTypes.js). No cooldowns worth the name.
import { sfx } from '../../audio/audio.js';
import { Vector3, Color, Mesh, Group, MeshBasicMaterial, SphereGeometry, AdditiveBlending, BackSide } from 'three';
import { box, sph, cyl, cap, cone, tor, ico, oct } from '../parts.js';
import { PartBuilder } from '../../renderer/geoKit.js';
import { toon, outline } from '../../renderer/materials.js';
import { makeCape } from './vexmor.js';
import { MODE_FLY, MODE_DASH } from '../controller.js';
import { PROJ_ORB, PROJ_ROCK, END_SPARKS, END_NONE } from '../../fx/effects.js';
import { fpArm } from '../fpArms.js';
import { addMarks, addArmMarks } from '../marks.js';
import { tune } from '../eclipseTune.js';
import { boltTrail } from '../traversal.js';

const MATTE = 0x101014, MATTE2 = 0x1c1c24, GOLD = 0xffc533, VISOR = 0xffd65a, PURPLE = 0x8a3cff, CAPE = 0x4b1a8c, ROCK = 0x3a3440;
const _o = new Vector3();

const SLAM_HIT = { kb: 9, up: 5, pop: 'SLAM!' };
const NOVA_HIT = Object.freeze({ kb: 22, up: 12, pop: 'SUPERNOVA!' });
const BLAST_HIT = Object.freeze({ kb: 10, up: 4 });
const NOVA_AREA = Object.freeze({ kb: 22, up: 12 });
const ROCKS = 8;
const RUSH_HIT = Object.freeze({ kb: 13, up: 7, pop: 'ZOOM!', noBld: true });
const BOUNCE = Object.freeze({ kb: 12, up: 4, pop: 'BOUNCE!' });

export default {
  id: 'eclipse',
  name: 'Eclipse',
  player: 'Ayaan',
  creator: true,
  color: '#8a3cff',
  catchphrase: "Your time's up.",
  noDamage: true, // ORBIT SHIELD: HUD shows ∞ instead of health and energy
  role: '\u2588\u2588\u2588\u2588\u2588\u2588',
  trav: 'eclipse',
  layout: 'eclipse',
  stats: { health: 400, power: 6, speed: 6, range: 6 },
  cd: { attack: 0, special: 0 },
  buttons: {},
  punch: { dmg: 16, up: 1.35, hex: GOLD },
  rig: { hipY: 0.96, hipW: 0.17, chest: [0, 0.08, 0], head: [0, 0.6, 0], shoulder: [0.43, 0.48, 0], eye: 1.75, scale: 1.05, outline: 0.03 },

  build(rb) {
    rb.part('hips', box(0.42, 0.22, 0.28), MATTE, { y: 0 });
    rb.glowPart('hips', box(0.44, 0.02, 0.3), GOLD, { y: 0.08 });
    rb.part('chest', box(0.4, 0.26, 0.26), MATTE, { y: 0.1 });
    rb.part('chest', box(0.64, 0.38, 0.36), MATTE, { y: 0.39 });
    rb.part('chest', cyl(0.15, 0.15, 0.06, 16), MATTE2, { y: 0.4, z: -0.18, rx: Math.PI / 2 });
    rb.glowPart('chest', sph(0.07, 12, 8), VISOR, { y: 0.4, z: -0.2 });
    // gold lines
    rb.glowPart('chest', box(0.02, 0.36, 0.02), GOLD, { x: 0.22, y: 0.32, z: -0.185, rz: 0.35 });
    rb.glowPart('chest', box(0.02, 0.36, 0.02), GOLD, { x: -0.22, y: 0.32, z: -0.185, rz: -0.35 });
    rb.glowPart('chest', box(0.4, 0.02, 0.02), GOLD, { y: 0.58, z: -0.185 });
    rb.glowPart('chest', box(0.02, 0.22, 0.02), GOLD, { y: 0.1, z: -0.135 });
    rb.pair('chest', 'chest', sph(0.18, 12, 8), MATTE2, { x: 0.43, y: 0.52, sy: 0.75 });
    rb.glowPair('chest', 'chest', tor(0.15, 0.012, 4, 16), GOLD, { x: 0.43, y: 0.52, rx: Math.PI / 2 });
    // helm: horn fins + gold visor
    rb.part('head', box(0.28, 0.32, 0.3), MATTE, { y: 0.17 });
    rb.part('head', box(0.24, 0.12, 0.06), MATTE2, { y: 0.06, z: -0.15 });
    rb.glowPart('head', box(0.24, 0.07, 0.03), VISOR, { y: 0.2, z: -0.155 });
    rb.pair('head', 'head', cone(0.05, 0.34, 4), MATTE2, { x: 0.15, y: 0.42, z: 0.04, rz: -0.55, rx: 0.35 });
    rb.glowPair('head', 'head', box(0.015, 0.2, 0.015), GOLD, { x: 0.16, y: 0.38, z: 0.02, rz: -0.55, rx: 0.35 });
    rb.part('head', box(0.04, 0.12, 0.26), MATTE2, { y: 0.36, z: 0.02 });
    // gold gauntlets and boots
    rb.pair('armR', 'armL', cap(0.085, 0.46, 8), MATTE, { y: -0.3 });
    rb.pair('armR', 'armL', cyl(0.11, 0.1, 0.24, 10), GOLD, { y: -0.53 });
    rb.pair('armR', 'armL', sph(0.1, 10, 8), GOLD, { y: -0.7 });
    rb.pair('legR', 'legL', cap(0.1, 0.62, 8), MATTE, { y: -0.42 });
    rb.glowPair('legR', 'legL', box(0.02, 0.5, 0.02), GOLD, { x: 0.1, y: -0.4 });
    rb.pair('legR', 'legL', cyl(0.12, 0.12, 0.26, 10), GOLD, { y: -0.76 });
    rb.pair('legR', 'legL', box(0.22, 0.13, 0.36), GOLD, { y: -0.89, z: -0.05 });
  },

  extras(rig) {
    // floating cape: slow ripple even when standing still
    const cape = makeCape(rig, { w: 0.95, h: 1.5, color: CAPE, y: 0.58, z: 0.26, segX: 6, segY: 9, extra: (t, bx, d) => Math.sin(t * 2 + bx * 3) * 0.05 * d });
    const marks = addMarks(rig, cape.mesh); // white markings while RUIN is on
    // spinning gold core ring
    const core = new Mesh(tor(0.2, 0.025, 6, 28), toon(GOLD, { emissive: GOLD, emissiveIntensity: 0.8 }));
    core.position.set(0, 0.4, -0.2);
    rig.bones.chest.add(core);
    // orbiting rocks
    const pb = new PartBuilder();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      pb.add(ico(0.09 + (i % 3) * 0.03, 0), ROCK, { x: Math.cos(a) * 1.05, y: Math.sin(i * 2.3) * 0.35, z: Math.sin(a) * 1.05, rx: i, ry: i * 2 });
    }
    const rg = pb.build();
    const rocks = new Group();
    const rm = new Mesh(rg, toon(0xffffff, { vertexColors: true }));
    rocks.add(rm, new Mesh(rg, outline(0.02)));
    rocks.position.y = 1.1;
    rig.root.add(rocks);
    // aura
    const aura = new Mesh(new SphereGeometry(1, 16, 12), new MeshBasicMaterial({ color: PURPLE, transparent: true, opacity: 0.1, blending: AdditiveBlending, depthWrite: false, side: BackSide, toneMapped: false }));
    aura.scale.set(0.75, 1.15, 0.75);
    aura.position.y = 1.0;
    rig.root.add(aura);
    // white flash ball in the core for SUPERNOVA
    const flash = new Mesh(new SphereGeometry(0.3, 14, 10), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    flash.position.set(0, 0.4, -0.2);
    flash.visible = false;
    rig.bones.chest.add(flash);
    rig.cloakHide.push(rocks, aura);
    const auraA = aura.material.color.clone(), auraB = new Color(0xffffff);
    let spin = 0;
    return (r, c, dt, t, hero) => {
      cape(c, dt, t);
      const mk = marks(r, dt, t, hero);
      const st = hero?.state;
      const frozen = !!st?.frozen;
      // SHIELD BLAST fired the rocks: new ones grow straight back
      const grow = st && st.blastT > 0 ? 1 - st.blastT / 0.3 : 1;
      rocks.scale.setScalar(Math.max(0.05, grow));
      if (st && st.blastT > 0) st.blastT -= dt;
      // SUPERNOVA: the core flashes white
      if (st && st.novaT > 0) {
        st.novaT -= dt;
        flash.visible = true;
        const k = Math.max(0, st.novaT / 0.9);
        flash.scale.setScalar(1 + (1 - k) * 2.5 + Math.sin(t * 60) * 0.2);
        flash.material.opacity = k;
      } else flash.visible = false;
      spin += dt * (frozen ? 14 : 2.5);
      core.rotation.z = spin;
      core.rotation.y = Math.sin(t) * 0.3;
      rocks.rotation.y = t * 0.8;
      rocks.position.y = 1.1 + Math.sin(t * 1.3) * 0.08;
      const pulse = 1 + Math.sin(t * 3) * 0.04;
      aura.scale.set(0.75 * pulse, 1.15 * pulse, 0.75 * pulse);
      aura.material.opacity = (frozen ? 0.2 : 0.1) * (1 - mk * 0.55);
      aura.material.color.copy(auraA).lerp(auraB, mk); // (its light turns white with them)
      // star sparkles drifting off the cape
      if (hero && Math.random() < 0.25) {
        const b = hero.ctrl.pos;
        hero.fx.particle(b.x - hero.fwd.x * 0.5 + (Math.random() - 0.5) * 0.8, b.y + 0.4 + Math.random() * 1.2, b.z - hero.fwd.z * 0.5 + (Math.random() - 0.5) * 0.8, 0, 0.3, 0, 0.8, 0.04, 0, Math.random() < 0.5 ? 0xffffff : GOLD);
      }
      if (hero && c.speed > 30 && Math.random() < 0.6) {
        hero.fx.particle(c.pos.x, c.pos.y + 1.1, c.pos.z, 0, 0, 0, 0.4, 0.3, 0, PURPLE);
      }
    };
  },

  init(h) {
    Object.assign(h.cd, { warp: 0, slam: 0, nova: 0, blast: 0, freeze: 0, grip: 0 });
    // No real cooldowns (he's the deliberate exception): just enough gap to spam cleanly.
    Object.assign(h.cdMax, { warp: 0.15, slam: 0.3, nova: 0.6, blast: 0.12, freeze: 0.5, grip: 0 });
    h.state.warpArmed = 0;
    h.state.warpChain = 0;
    h.state.warpChainT = 0;
    h.state.slamN = 0;
    h.state.slamT = 0;
    h.state.slamPending = false;
    h.state.frozen = false;
    h.state.tm = 0; // 1 SLOW, 2 FAST
    h.state.back = false; // holding REWIND
    h.state.umbra = false; // the buttons are turned over to his shadow powers (game/shadows.js)
    h.state.far = false; // FARAWAY is on (game/voidcraft.js)
    h.state.shade = false; // melted into the ground
    h.state.blastT = 0;
    h.state.novaT = 0;
    h.wantsTap = false;
  },

  /** ORBIT SHIELD: always on. No damage, and attacks bounce back at the attacker. */
  onDamage(h, dmg, fx, fz, attacker) {
    if (h.state.far) { // FARAWAY: it never gets here
      h.ctx.shadows?.void.held(h, fx, fz);
      return false;
    }
    if (h.ctx.shadows?.ruin.hurt(h) && !tune.shield) return false; // LEARN: used to it by now
    if (!tune.shield) return true; // switched off on his STAT CONTROL screen: he takes hits like anyone
    const p = h.ctrl.pos;
    h.fx.ring(p.x, p.y + 1.2, p.z, 0.8, 1.8, 0.25, GOLD, 1.5, 3, true, Math.atan2(p.x - fx, -(p.z - fz)));
    if (attacker && h.combat) h.combat.damage(attacker, dmg * 2, BOUNCE, p.x, p.z);
    return false;
  },

  /** Black-hole mark left where he warped from. */
  blackHole(h, x, y, z) {
    h.fx.projectile(PROJ_ORB, x, y, z, 0, 0, 0, 0.55, 0x000000, 1.1, { end: END_NONE, hitWorld: false, spin: 1 });
    h.fx.ring(x, y, z, 1.6, 0.2, 0.5, PURPLE, 1.5, 3, true, Math.random() * 6);
    h.fx.ring(x, y, z, 0.3, 1.8, 0.4, GOLD, 1, 2);
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() - 0.5;
      const px = x + Math.cos(a) * 1.8, py = y + e * 1.8, pz = z + Math.sin(a) * 1.8;
      h.fx.particle(px, py, pz, (x - px) * 3, (y - py) * 3, (z - pz) * 3, 0.33, 0.07, 0.01, PURPLE);
    }
    // pulls nearby enemies in for a second
    const zz = h.zone(x, y, z, 5, 1, 4, null, 0.2);
    if (zz) {
      zz.opts = zz.pullOpts || (zz.pullOpts = { tick: true, pull: new Vector3(), pullT: 0.25, pullForce: 55, kb: 0 });
      zz.opts.pull.set(x, y - 1, z);
    }
  },

  warpTo(h, x, y, z) {
    const c = h.ctrl;
    const s = h.state;
    this.blackHole(h, c.pos.x, c.pos.y + 1, c.pos.z);
    const heading = Math.atan2(x - c.pos.x, -(z - c.pos.z));
    c.teleport(x, y, z, heading);
    c.mode = MODE_FLY; // arrive hovering
    h.fx.burst(x, y + 1, z, 16, 6, 0.35, 0.1, PURPLE);
    h.fx.ring(x, y + 1, z, 0.2, 2.2, 0.3, PURPLE, 1.2, 2.5, true, heading);
    h.shake(0.12);
    // warp mode stays on for chained teleports until WARP is pressed again
    s.warpChain++;
    s.warpChainT = 3;
    h.cd.warp = h.cdMax.warp; // chain as many as you like
  },

  /** Screen tap while WARP is armed (session passes a world point). */
  onTapPoint(h, x, y, z) {
    if (h.state.warpArmed > 0) this.warpTo(h, x, y, z);
  },

  /**
   * SUPER SPEED: a boom as it kicks in, lightning behind him, whatever he runs into goes
   * flying, and holding PUNCH throws a blur of punches.
   */
  superSpeed(h, dt) {
    const c = h.ctrl, s = h.state, p = c.pos;
    const can = c.p.superRun > 0;
    h.cdMax.punch = can ? 0.05 : 0.15;
    if (!can) return;
    boltTrail(h.fx, c, s);
    const on = c.rush > 0.35 && c.speed > 22;
    if (on && !s.rushOn) {
      h.fx.ring(p.x, p.y + 1, p.z, 0.4, 7, 0.4, GOLD, 1.8, 3, true, c.heading);
      h.fx.ring(p.x, p.y + 0.2, p.z, 0.4, 8, 0.45, PURPLE, 1.6, 3);
      sfx('whoosh', p.x, p.y + 1, p.z, 1);
      h.shake(0.18);
    }
    s.rushOn = on;
    // flat out: a second, bigger boom
    const top = c.rush > 0.97 && c.speed > 80;
    if (top && !s.rushTop) {
      h.fx.ring(p.x, p.y + 1, p.z, 1, 16, 0.5, 0xffffff, 2, 3, true, c.heading);
      h.fx.ring(p.x, p.y + 1, p.z, 1, 11, 0.4, GOLD, 2, 3, true, c.heading);
      sfx('boom', p.x, p.y + 1, p.z, 0.5);
      h.shake(0.25);
    }
    s.rushTop = top;
    if (!on || c.mode === MODE_FLY) return;
    s.rushHit = (s.rushHit || 0) - dt;
    if (s.rushHit > 0) return;
    s.rushHit = c.speed > 45 ? 0 : 0.06; // fast enough to skip past someone between two checks
    const k = Math.min(1, c.speed / 20);
    h.combat?.hitSphere(p.x + h.fwd.x * 1.2 * k, p.y + 1, p.z + h.fwd.z * 1.2 * k, 2.1, 14 + c.speed * 0.25, RUSH_HIT);
  },

  slamWave(h) {
    const s = h.state;
    const p = h.ctrl.pos;
    const n = s.slamN;
    const R = (6 + n * 3.5) * h.areaMul;
    for (let i = 0; i <= Math.min(n, 3); i++) h.fx.ring(p.x, p.y + 0.15 + i * 0.25, p.z, 0.5, R * (1 - i * 0.18), 0.45 + i * 0.08, i & 1 ? GOLD : PURPLE, 1.5 + n * 0.3, 3);
    h.fx.burst(p.x, p.y + 0.3, p.z, 18 + n * 6, 10 + n * 2, 0.6, 0.18, PURPLE, true, 10, 5);
    h.fx.burst(p.x, p.y, p.z, 8 + n * 2, 5, 1, 0.6, 0x5a5560, false, 0, 3);
    SLAM_HIT.kb = 9 + n * 3;
    SLAM_HIT.up = 5 + n;
    h.strike(p.x, p.y + 0.5, p.z, R, 20 + n * 10, PURPLE, SLAM_HIT);
    h.shake(0.35 + n * 0.12);
    h.ctx.toast(n ? 'SLAM x' + (n + 1) : 'SLAM');
    s.slamN = Math.min(5, n + 1);
    s.slamT = 3;
  },

  fpArms(ab) {
    // solid gold gauntlets
    fpArm(ab, { sleeve: MATTE, r: 0.06, hand: GOLD, handR: 0.066, fist: true, knuckle: VISOR, cuff: GOLD, cuffR: 0.08 });
    ab.pair(box(0.14, 0.06, 0.24), GOLD, { y: 0.03, z: -0.32 });
    ab.pair(box(0.15, 0.02, 0.05), MATTE2, { y: 0.06, z: -0.22 });
    ab.glowPair(box(0.01, 0.005, 0.2), VISOR, { y: 0.062, z: -0.33 });
  },
  fpExtras(set, arms) {
    // orbit debris circling into view around the edges of the screen
    const pb = new PartBuilder();
    const gb = new PartBuilder();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (i % 3) * 0.2;
      const r = 0.5 + (i % 3) * 0.05;
      if (i % 4 === 3) gb.add(oct(0.018), GOLD, { x: Math.cos(a) * r, y: Math.sin(a) * r, rz: a });
      else pb.add(ico(0.018 + (i % 3) * 0.006), ROCK, { x: Math.cos(a) * r, y: Math.sin(a) * r, rx: a, ry: a * 2 });
    }
    const ring = arms.makeMesh(pb, gb, set.glowMat);
    ring.position.z = -0.85;
    set.root.add(ring);
    const marks = addArmMarks(set);
    return (s, dt, t) => {
      marks(t);
      ring.rotation.z = t * 0.6;
      ring.scale.x = Math.max(1, arms.camera.aspect / 1.33);
    };
  },
  powers: {
    buttons(h, dt) {
      const def = h.def;
      const s = h.state;
      const c = h.ctrl;
      def.superSpeed(h, dt);
      const consume = h.ctx.consume;
      h.ctx.shadows?.buttons(h, dt); // first: on the shadow page it takes these buttons for itself
      // WARP STEP (toggle): press to turn warp mode on (the button lights up), then tap
      // anywhere, as often as you like, to teleport there; press again to turn it off.
      // First person: while it's on, pressing again warps to what's under the crosshair.
      // Keyboard / controller: warps straight ahead along your aim.
      if (h.cd.warp === 0 && consume('warp')) {
        if (h.ctx.input.source !== 'touch' && !s.warpArmed) {
          const o = h.at(0, 1.2, 0, _o);
          const d = h.cast(o, h.aim, 32);
          const len = Math.max(0, d - 1.2);
          def.warpTo(h, o.x + h.aim.x * len, Math.max(c.groundY, o.y + h.aim.y * len - 1.2), o.z + h.aim.z * len);
        } else if (s.warpArmed && h.ctx.cam.fpWanted && h.ctx.crosshairPoint(_o, 220)) {
          def.warpTo(h, _o.x, _o.y, _o.z);
        } else if (s.warpArmed) {
          s.warpArmed = 0;
          h.wantsTap = false;
        } else {
          if (h.ctx.grip?.mode) h.ctx.grip.off(h); // one targeting mode at a time
          s.warpArmed = 1;
          h.wantsTap = true;
          h.ctx.toast(h.ctx.cam.fpWanted ? 'Aim and press WARP again' : 'Tap where to WARP');
        }
      }
      if (s.warpChainT > 0) {
        s.warpChainT -= dt;
        if (s.warpChainT <= 0) s.warpChain = 0;
      }
      // SLAM: each slam in a chain is bigger; the chain resets after 3 s
      if (h.cd.slam === 0 && !s.slamPending && consume('slam')) {
        h.cd.slam = h.cdMax.slam;
        h.rig.play('slam', 0.45);
        if (c.pos.y - c.groundY > 1.5) {
          const hd = c.heading;
          c.dash(0, 0, 0, 2.5, -75);
          c.heading = c.prevHeading = hd;
          s.slamPending = true;
        } else def.slamWave(h);
      }
      if (s.slamPending && (c.pos.y - c.groundY < 0.4 || c.mode !== MODE_DASH)) {
        s.slamPending = false;
        c.dashT = 0;
        def.slamWave(h);
      }
      if (s.slamT > 0) {
        s.slamT -= dt;
        if (s.slamT <= 0) s.slamN = 0;
      }
      // SUPERNOVA: every enemy on screen is defeated
      if (h.cd.nova === 0 && consume('nova')) {
        h.cd.nova = h.cdMax.nova;
        h.rig.play('cast', 0.8);
        s.novaT = 0.9;
        const p = h.ctrl.pos;
        h.fx.ring(p.x, p.y + 1, p.z, 0.5, 60, 1, 0xffffff, 4, 3);
        h.fx.ring(p.x, p.y + 1, p.z, 0.5, 40, 0.8, PURPLE, 3, 3);
        h.fx.ring(p.x, p.y + 1, p.z, 0.5, 30, 0.7, GOLD, 2, 3, true, c.heading);
        h.fx.ring(p.x, p.y + 1, p.z, 0.5, 30, 0.7, GOLD, 2, 3, true, c.heading + Math.PI / 2);
        h.fx.burst(p.x, p.y + 1, p.z, 90, 34, 1, 0.26, GOLD);
        h.fx.burst(p.x, p.y + 1, p.z, 50, 22, 0.9, 0.18, 0xffffff);
        h.fx.burst(p.x, p.y + 1, p.z, 40, 16, 1.1, 0.2, PURPLE);
        const cb = h.combat;
        if (cb) {
          const ts = cb.targets;
          for (let i = 0; i < ts.length; i++) {
            const t = ts[i];
            if (!t.alive) continue;
            const tp = t.position;
            const dx = tp.x - p.x, dz = tp.z - p.z, d2 = dx * dx + dz * dz;
            // everything in view (or close by, even behind him); multiplayer: a big circle round him
            if (cb.net) {
              if (d2 > 70 * 70) continue;
            } else if (d2 > 260 * 260 || (d2 > 30 * 30 && !h.ctx.onScreen(tp.x, tp.y + t.height * 0.5, tp.z, t.height))) continue;
            h.fx.burst(tp.x, tp.y + t.height * 0.5, tp.z, 10, 8, 0.5, 0.2, i & 1 ? GOLD : 0xffffff);
            cb.damage(t, 9999, NOVA_HIT, p.x, p.z + 0.01);
          }
          cb.area(p.x, p.y + 1, p.z, 45, 80, NOVA_AREA); // cars, bins and people get blown about
        }
        h.ctx.flash(0.9);
        h.shake(1.2);
        sfx('nova');
        h.say(def.catchphrase);
        h.ctx.cinematic?.(1.8);
      }
      // SHIELD BLAST: every orbiting rock flies outwards; new ones grow straight back
      if (h.cd.blast === 0 && consume('blast')) {
        h.cd.blast = h.cdMax.blast;
        h.faceAim();
        h.rig.play('cast', 0.3);
        s.blastT = 0.3;
        const p = c.pos;
        const y = p.y + 1.1 * h.scale;
        const base = Math.atan2(h.aim.x, -h.aim.z);
        for (let i = 0; i < ROCKS; i++) {
          const a = base + (i / ROCKS) * Math.PI * 2;
          let dx = Math.sin(a), dy = 0.04, dz = -Math.cos(a);
          if (i === 0) { dx = h.aim.x; dy = h.aim.y; dz = h.aim.z; } // one straight down the aim
          h.fx.projectile(PROJ_ROCK, p.x + dx * 1.05, y + dy, p.z + dz * 1.05, dx * 42, dy * 42, dz * 42, 0.24, 0x8a8094, 1.1, { end: END_SPARKS, trail: 1, dmg: 26, hit: BLAST_HIT });
        }
        h.fx.ring(p.x, y, p.z, 0.8, 7, 0.3, GOLD, 1.5, 3);
        h.shake(0.12);
      }
      // TIME FREEZE: toggle. Enemies, cars, people and shots stop dead; only he moves.
      if (h.cd.freeze === 0 && consume('freeze')) {
        h.cd.freeze = h.cdMax.freeze;
        s.frozen = !s.frozen;
        s.tm = 0;
        h.rig.play('cast', 0.5);
        const p = c.pos;
        h.fx.ring(p.x, p.y + 1, p.z, s.frozen ? 40 : 0.5, s.frozen ? 0.5 : 40, 0.5, PURPLE, 2, 3);
      }
      // SLOW and FAST (toggles): the whole city runs at another speed; he doesn't. (game/timeline.js)
      for (let i = 1; i <= 2; i++) {
        if (!consume(i === 1 ? 'slow' : 'fast')) continue;
        s.tm = s.tm === i ? 0 : i;
        s.frozen = false;
        h.rig.play('cast', 0.4);
        const p = c.pos;
        h.fx.ring(p.x, p.y + 1, p.z, s.tm === 1 ? 26 : 0.5, s.tm === 1 ? 0.5 : 26, 0.5, s.tm === 1 ? 0x7fd3ff : GOLD, 2, 3);
      }
      // REWIND (hold): everything but him goes backwards, falling buildings included
      const back = !s.umbra && h.ctx.input.btn.rewind.held;
      if (consume('rewind')) {
        h.rig.play('pose', 0.6);
        h.fx.ring(c.pos.x, c.pos.y + 1, c.pos.z, 34, 0.5, 0.6, GOLD, 2, 3);
        h.fx.ring(c.pos.x, c.pos.y + 1, c.pos.z, 20, 0.5, 0.5, PURPLE, 2, 3, true, c.heading);
      }
      s.back = back;
      // GRAVITY GRIP: grab mode on/off, or use what's under the crosshair
      if (consume('grip')) {
        if (s.warpArmed) { s.warpArmed = 0; h.wantsTap = false; } // one targeting mode at a time
        h.ctx.grip?.press(h);
      }
    },
  },
};
