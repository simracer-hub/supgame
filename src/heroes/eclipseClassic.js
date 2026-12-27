// Eclipse's original outfit: matte black armour with gold lines, a spinning gold core, a horned
// helm, a floating star-flecked cape and orbiting rocks. He can change between this and his new
// look (heroes/eclipseLook.js) on his STAT CONTROL screen; it only changes how he looks.
import { Color, Mesh, Group, MeshBasicMaterial, SphereGeometry, AdditiveBlending, BackSide, CanvasTexture, SRGBColorSpace, DoubleSide } from 'three';
import { box, sph, cyl, cap, cone, tor, ico, oct } from './parts.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline } from '../renderer/materials.js';
import { voidPulse } from '../void/pulse.js';
import { makeCape } from './roster/vexmor.js';
import { fpArm } from './fpArms.js';
import { W, glow, crack, band, driveMarks, driveArmMarks } from './marks.js';
import { syncRig } from './eclipseLook.js';

const MATTE = 0x101014, MATTE2 = 0x1c1c24, GOLD = 0xffc533, VISOR = 0xffd65a, PURPLE = 0x8a3cff, CAPE = 0x4b1a8c, ROCK = 0x3a3440;

export const classic = {
  rig: { hipY: 0.96, hipW: 0.17, chest: [0, 0.08, 0], head: [0, 0.6, 0], shoulder: [0.43, 0.48, 0], eye: 1.75, scale: 1.05, outline: 0.03 },
  hat: ['head', 0.34, 0.01, 0.95], // where a hat sits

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
    const marks = addClassicMarks(rig, cape.mesh); // white markings while RUIN is on
    // spinning gold core ring
    const core = new Mesh(tor(0.2, 0.025, 6, 28), toon(GOLD, { emissive: GOLD, emissiveIntensity: 0.8 }).clone()); // (its own: it pulses when VOID talks)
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
    rig.cloakHide.push(core, rocks, aura);
    const auraA = aura.material.color.clone(), auraB = new Color(0xffffff);
    let spin = 0;
    return (r, c, dt, t, hero) => {
      syncRig(r, hero);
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
        flash.visible = !rig.cloaked;
        const k = Math.max(0, st.novaT / 0.9);
        flash.scale.setScalar(1 + (1 - k) * 2.5 + Math.sin(t * 60) * 0.2);
        flash.material.opacity = k;
      } else flash.visible = false;
      spin += dt * (frozen ? 14 : 2.5);
      const ai = hero ? voidPulse.k : 0; // VOID is talking: the core beats with the words
      core.material.emissiveIntensity = 0.8 + ai * 2.2;
      core.scale.setScalar(1 + ai * 0.16);
      core.rotation.z = spin;
      core.rotation.y = Math.sin(t) * 0.3;
      rocks.rotation.y = t * 0.8;
      rocks.position.y = 1.1 + Math.sin(t * 1.3) * 0.08;
      const pulse = 1 + Math.sin(t * 3) * 0.04;
      aura.scale.set(0.75 * pulse, 1.15 * pulse, 0.75 * pulse);
      aura.material.opacity = (frozen ? 0.2 : 0.1) * (1 - mk * 0.55);
      aura.material.color.copy(auraA).lerp(auraB, mk); // (its light turns white with them)
      // star sparkles drifting off the cape
      if (hero && !rig.cloaked && Math.random() < 0.25) {
        const b = hero.ctrl.pos;
        hero.fx.particle(b.x - hero.fwd.x * 0.5 + (Math.random() - 0.5) * 0.8, b.y + 0.4 + Math.random() * 1.2, b.z - hero.fwd.z * 0.5 + (Math.random() - 0.5) * 0.8, 0, 0.3, 0, 0.8, 0.04, 0, Math.random() < 0.5 ? 0xffffff : GOLD);
      }
      if (hero && !rig.cloaked && c.speed > 30 && Math.random() < 0.6) {
        hero.fx.particle(c.pos.x, c.pos.y + 1.1, c.pos.z, 0, 0, 0, 0.4, 0.3, 0, PURPLE);
      }
    };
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
    const marks = addClassicArmMarks(set);
    return (s, dt, t) => {
      marks(t);
      ring.rotation.z = t * 0.6;
      ring.scale.x = Math.max(1, arms.camera.aspect / 1.33);
    };
  },
};

// ---- the white RUIN markings, fitted to the armour
let capeTex = null;
/** The cape's mark: a big eclipse with cracks running down from it. */
function capeTexture() {
  if (capeTex) return capeTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = g.strokeStyle = '#fff';
  g.beginPath(); g.arc(64, 84, 38, 0, 7); g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(64, 75, 34, 0, 7); g.fill();
  g.globalCompositeOperation = 'source-over';
  g.lineJoin = 'miter';
  for (const [w, ...p] of [
    [7, 64, 120, 58, 146, 70, 168, 60, 196, 66, 232],
    [5, 40, 114, 30, 140, 38, 164, 24, 204], [5, 88, 114, 98, 140, 90, 164, 104, 204],
    [4, 28, 70, 14, 52, 18, 26], [4, 100, 70, 114, 52, 110, 26],
    [4, 60, 168, 46, 186, 48, 208], [4, 68, 170, 82, 186, 80, 208],
  ]) {
    g.lineWidth = w;
    g.beginPath(); g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  }
  // a soft halo round it all
  const d = document.createElement('canvas');
  d.width = 128; d.height = 256;
  const q = d.getContext('2d');
  q.shadowColor = '#fff';
  for (const b of [22, 9]) { q.shadowBlur = b; q.drawImage(c, 0, 0); }
  capeTex = new CanvasTexture(d);
  capeTex.colorSpace = SRGBColorSpace;
  return capeTex;
}

function addClassicMarks(rig, cape) {
  const mat = glow();
  const list = [];
  const on = (bone, pb) => { const m = new Mesh(pb.build(), mat); rig.bones[bone].add(m); list.push(m); };

  let p = new PartBuilder();
  for (const s of [1, -1]) {
    crack(p, -0.19, 0.03, [0.09, 0.45, 0.17, 0.5, 0.2, 0.44, 0.29, 0.48], s);
    crack(p, -0.19, 0.03, [0.08, 0.33, 0.15, 0.3, 0.14, 0.24, 0.26, 0.23], s);
    // over the shoulder pads, so they show from behind too
    p.add(band(0.17, 0.014, Math.PI * 0.8), W, { x: s * 0.4, y: 0.55, ry: Math.PI / 2, rz: 0.3 });
    p.add(band(0.17, 0.011, Math.PI * 0.7), W, { x: s * 0.49, y: 0.53, ry: Math.PI / 2, rz: 0.5 });
  }
  on('chest', p);

  p = new PartBuilder();
  // one crescent on the brow, a crack down past each eye, and lines on the back of the helm
  p.add(band(0.05, 0.012, Math.PI), W, { y: 0.31, z: -0.155, rz: Math.PI });
  for (const s of [1, -1]) {
    crack(p, -0.158, 0.02, [0.09, 0.15, 0.115, 0.1, 0.08, 0.06, 0.1, 0.02], s);
    crack(p, 0.156, 0.024, [0.03, 0.29, 0.09, 0.22, 0.06, 0.15, 0.11, 0.05], s);
    p.add(box(0.014, 0.024, 0.18), W, { x: s * 0.146, y: 0.12, z: 0.02, rx: 0.35 });
  }
  on('head', p);

  for (const [bone, s] of [['armR', 1], ['armL', -1]]) {
    p = new PartBuilder();
    p.add(band(0.093, 0.014, 5.2), W, { y: -0.16, rx: Math.PI / 2, rz: 0.4 });
    p.add(band(0.093, 0.01, 5.2), W, { y: -0.215, rx: Math.PI / 2, rz: 2 });
    p.add(band(0.112, 0.013, 5.4), W, { y: -0.52, rx: Math.PI / 2, rz: 1 });
    for (const z of [-0.09, 0.09]) crack(p, z, 0.022, [0, -0.23, 0.03, -0.29, -0.02, -0.34, 0.015, -0.41], s);
    on(bone, p);
  }
  for (const [bone, s] of [['legR', 1], ['legL', -1]]) {
    p = new PartBuilder();
    p.add(band(0.108, 0.013, 5.2), W, { y: -0.24, rx: Math.PI / 2, rz: 0.8 });
    for (const z of [-0.106, 0.106]) crack(p, z, 0.026, [0, -0.27, 0.04, -0.36, -0.03, -0.44, 0.02, -0.52, 0, -0.6], s);
    on(bone, p);
  }

  // the cape's own mark shares the cape's moving points, so it ripples with it
  const cm = new MeshBasicMaterial({ map: capeTexture(), transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const back = new Mesh(cape.geometry, cm);
  back.frustumCulled = false;
  cape.add(back);
  list.push(back);
  return driveMarks(mat, cm, list);
}

function addClassicArmMarks(set) {
  const mat = glow();
  const list = [];
  for (const [arm, s] of [[set.armR, 1], [set.armL, -1]]) {
    const p = new PartBuilder();
    for (const [z, r, a] of [[-0.06, 0.066, 0.4], [-0.11, 0.066, 2], [-0.44, 0.084, 1]]) p.add(band(r, 0.006, 5.2), W, { z, rz: a });
    const q = [0, -0.13, 0.025, -0.17, -0.015, -0.2]; // along the top of the forearm
    for (let i = 0; i + 3 < q.length; i += 2) {
      const dx = (q[i + 2] - q[i]) * s, dz = q[i + 3] - q[i + 1];
      p.add(box(0.012, 0.006, Math.hypot(dx, dz) + 0.006), W, { x: q[i] * s + dx / 2, y: 0.062, z: q[i + 1] + dz / 2, ry: Math.atan2(dx, dz) });
    }
    for (const x of [-0.045, 0.045]) p.add(box(0.01, 0.006, 0.16), W, { x, y: 0.063, z: -0.34, ry: x * 4 });
    const m = new Mesh(p.build(), mat);
    arm.add(m);
    list.push(m);
  }
  return driveArmMarks(mat, list);
}
