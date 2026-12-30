// Hero rig: a bone hierarchy built from primitives, merged per bone into one
// vertex-coloured mesh (+ one outline mesh, + one glow mesh) so a whole hero costs
// ~12-20 draw calls. Procedural animation blends locomotion poses (idle, run, air,
// fly, wall-run) with one-shot / held actions (punch, kick, beam, throw, slam ...).
//
// Bones: root (feet, heading) > body (squash) > hips (lean, flips) > chest > head
//        chest > armL/armR (hang down from the shoulders)   hips > legL/legR (hang down)
// Conventions: the model faces -Z. Positive rotation.x swings a limb FORWARD.
import { Group, Mesh, CylinderGeometry, BufferGeometry, BufferAttribute, MeshBasicMaterial } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PartBuilder, setPaletteTint } from '../renderer/geoKit.js';
import { schemeTint } from './schemes.js';
import { wearHat } from './wardrobe.js';
import { emotePose, EMOTE_DUR } from './emotes.js';
import { progress, CLASSIC } from '../game/progress.js';
import { toon, outline } from '../renderer/materials.js';
import { damp, clamp } from '../core/math.js';
import { MODE_FLY, MODE_WALL, MODE_MANTLE, MODE_DASH } from './controller.js';

const BONES = ['hips', 'chest', 'head', 'armL', 'armR', 'legL', 'legR', 'body'];
let solidMat = null;
let glowMat = null;
let shimmerMat = null;
function mats() {
  if (!solidMat) {
    solidMat = toon(0xffffff, { vertexColors: true });
    glowMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
    glowMat.color.setScalar(2.4);
    shimmerMat = new MeshBasicMaterial({ color: 0x9b6bff, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false });
  }
  return { solidMat, glowMat, shimmerMat };
}

/** Outline hull with normals averaged across coincident vertices (no cracks at box corners). */
function hullGeometry(geo) {
  const g = new BufferGeometry();
  g.setAttribute('position', geo.attributes.position.clone());
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

/** Collects parts per bone in bone-local coordinates. */
export class RigBuilder {
  constructor() {
    this.solid = {};
    this.glow = {};
    for (const b of BONES) {
      this.solid[b] = new PartBuilder();
      this.glow[b] = new PartBuilder();
    }
    this.attachments = [];
  }

  /** Solid toon part. t = { x, y, z, rx, ry, rz, sx, sy, sz, s } in the bone's space. */
  part(bone, geo, color, t = {}) {
    this.solid[bone].add(geo, color, t);
    return this;
  }

  /** Mirrored pair: right side as given, left side with x negated (and ry/rz mirrored). */
  pair(boneR, boneL, geo, color, t = {}) {
    this.solid[boneR].add(geo.clone(), color, t);
    this.solid[boneL].add(geo, color, { ...t, x: -(t.x || 0), ry: -(t.ry || 0), rz: -(t.rz || 0) });
    return this;
  }

  glowPart(bone, geo, color, t = {}) {
    this.glow[bone].add(geo, color, t);
    return this;
  }

  glowPair(boneR, boneL, geo, color, t = {}) {
    this.glow[boneR].add(geo.clone(), color, t);
    this.glow[boneL].add(geo, color, { ...t, x: -(t.x || 0), ry: -(t.ry || 0), rz: -(t.rz || 0) });
    return this;
  }
}

/** What a hero is wearing: the usual model, or the original one if they have two (Eclipse). */
export const outfitOf = (def, look) => (look & CLASSIC && def.classic) || def;

/**
 * Build a rig from a hero definition.
 * def.rig = { hipY, hipW, chest:[x,y,z], head:[x,y,z], shoulder:[x,y,z], outline, eye, scale,
 *             stride, armSwing, bounce, quad }
 * def.build(rb, def) fills a RigBuilder. def.extras(rig) (optional) adds animated objects
 * and returns an update(rig, c, dt, t, hero) function.
 */
export function buildRig(def, look = progress.lookOf(def.id)) {
  const scheme = look & 7;
  const D = outfitOf(def, look), S = D.rig;
  const { solidMat: sm, glowMat: gm } = mats();
  const rb = new RigBuilder();
  const tint = schemeTint(def.id, scheme);
  setPaletteTint(tint);
  try {
    D.build(rb, def);
  } finally {
    setPaletteTint(null);
  }

  const root = new Group();
  const scaleG = new Group(); // per-hero overall scale
  scaleG.scale.setScalar(S.scale || 1);
  root.add(scaleG);
  const bones = {};
  bones.body = new Group();
  scaleG.add(bones.body);
  bones.hips = new Group();
  bones.hips.position.set(0, S.hipY, 0);
  bones.body.add(bones.hips);
  bones.chest = new Group();
  bones.chest.position.set(...S.chest);
  bones.hips.add(bones.chest);
  bones.head = new Group();
  bones.head.position.set(...S.head);
  bones.chest.add(bones.head);
  bones.armR = new Group();
  bones.armR.position.set(S.shoulder[0], S.shoulder[1], S.shoulder[2]);
  bones.armL = new Group();
  bones.armL.position.set(-S.shoulder[0], S.shoulder[1], S.shoulder[2]);
  bones.chest.add(bones.armR, bones.armL);
  bones.legR = new Group();
  bones.legR.position.set(S.hipW, 0, S.legZ || 0);
  bones.legL = new Group();
  bones.legL.position.set(-S.hipW, 0, S.legZ || 0);
  bones.hips.add(bones.legR, bones.legL);

  const meshes = [];
  const outlines = [];
  const glows = [];
  const ow = S.outline ?? 0.035;
  for (const b of BONES) {
    const g = rb.solid[b].build();
    if (g) {
      const m = new Mesh(g, sm);
      m.castShadow = true;
      bones[b].add(m);
      meshes.push(m);
      const o = new Mesh(hullGeometry(g), outline(ow));
      bones[b].add(o);
      outlines.push(o);
    }
    const gg = rb.glow[b].build();
    if (gg) {
      const m = new Mesh(gg, gm);
      bones[b].add(m);
      glows.push(m);
    }
  }

  // Ground disc (stands in for the shadow on Low, where shadow maps are off).
  const disc = new Mesh(new CylinderGeometry(0.55, 0.55, 0.02, 16), toon(0x000000, { transparent: true, opacity: 0.28, depthWrite: false }));
  disc.position.y = 0.02;
  disc.scale.setScalar(S.disc || 1);
  root.add(disc);

  const rig = {
    def, root, bones, meshes, outlines, glows, disc,
    eyeHeight: (S.eye || 1.7) * (S.scale || 1),
    scale: S.scale || 1,
    // animation state
    a: {
      squash: 0, lean: 0, spin: 0, spinAxis: 0, twist: 0,
      action: null, actionT: 0, actionDur: 0, side: 1, hold: 0, holdName: null,
    },
    cloaked: false,
    cloakHide: [], // extra meshes (capes, props) hidden while cloaked
  };
  rig.look = look;
  rig.trail = (look >> 9) & 31;
  rig.tint = tint || ((hex) => hex); // for extras that colour their own materials
  setPaletteTint(tint);
  try {
    rig.update = D.extras ? D.extras(rig) : null;
  } finally {
    setPaletteTint(null);
  }
  wearHat(rig, (look >> 3) & 63, D.hat);
  rig.animate = (c, dt, t, hero) => animate(rig, c, dt, t, hero);
  rig.play = (name, dur = 0.3) => {
    dur = EMOTE_DUR[name] || dur;
    rig.a.action = name;
    rig.a.actionT = 0;
    rig.a.actionDur = dur;
    if (name === 'punch' || name === 'swipe' || name === 'pound') rig.a.side = -rig.a.side;
    rig.onPlay?.(name);
  };
  rig.hold = (name) => { rig.a.holdName = name; };
  rig.release = () => { rig.a.holdName = null; };
  rig.setCloak = (on) => {
    if (on === rig.cloaked) return;
    rig.cloaked = on;
    const { shimmerMat: shm } = mats();
    for (const m of meshes) m.material = on ? shm : sm;
    for (const o of outlines) o.visible = !on;
    for (const g of glows) g.visible = !on;
    disc.visible = !on;
    for (const m of rig.cloakHide) m.visible = !on;
  };
  rig.setVisible = (v) => { root.visible = v; };
  return rig;
}

// ---------------------------------------------------------------------------------- animation
const lerpTo = (obj, key, v, k) => { obj[key] += (v - obj[key]) * k; };

function animate(rig, c, dt, t, hero) {
  const a = rig.a;
  const B = rig.bones;
  const S = rig.def.rig;
  const quad = !!S.quad;

  // one-shot events from the controller
  if (c.landImpact > 0) {
    a.squash = Math.min(0.35, c.landImpact / 50);
    c.landImpact = 0;
  }
  if (c.justJumped) {
    a.squash = -0.18;
    if ((c.justJumped === 2 || c.justJumped === 3) && !quad) a.spin = 1; // flip
    if (c.justJumped === 4) a.squash = -0.32; // springy bounce stretch
    if (c.justJumped === 5) a.squash = 0.2; // mantle crouch
    c.justJumped = 0;
  }
  a.squash = damp(a.squash, 0, 10, dt);
  const sq = a.squash;
  B.body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);

  const mode = c.mode;
  const speedN = Math.min(1, c.speed / c.p.runSpeed);
  const k = 1 - Math.exp(-12 * dt);

  // ---- locomotion pose targets ----
  // arm z: armLz above 0 and armRz below 0 = out, away from the body
  let lean = c.grounded ? speedN * 0.18 : 0.05;
  let armLx = 0, armRx = 0, armLz = 0.1, armRz = -0.1, legLx = 0, legRx = 0, bob = 0, headX = 0;
  if (mode === MODE_FLY) {
    const fast = Math.min(1, c.speed / Math.max(1, c.p.flySpeed));
    lean = 0.2 + fast * 1.15 - clamp(c.vel.y / 30, -0.4, 0.4);
    headX = -lean * 0.6; // keep looking ahead
    armRx = fast > 0.3 ? 2.9 : 0.3;
    // hovering: both arms float out from the sides, swaying a little
    const hang = 0.42 + Math.sin(t * 1.9) * 0.07;
    armRz = -(fast > 0.3 ? 0.1 : hang);
    armLx = fast > 0.3 ? -0.3 * fast : 0.2;
    armLz = fast > 0.3 ? 0.2 : hang;
    legLx = -0.1 * fast;
    legRx = -0.35 * fast;
    bob = Math.sin(t * 2.4) * 0.08 * (1 - fast);
  } else if (mode === MODE_WALL || mode === MODE_MANTLE) {
    const ph = c.distance * 1.6;
    const sw = Math.sin(ph);
    lean = -0.12;
    legLx = 0.6 + sw * 0.8;
    legRx = 0.6 - sw * 0.8;
    armLx = 2.4 + sw * 0.5;
    armRx = 2.4 - sw * 0.5;
    armLz = 0.15;
    armRz = -0.15;
  } else if (mode === MODE_DASH) {
    lean = 0.6;
    armLx = -0.9; armRx = -0.9; legLx = 0.3; legRx = -0.6;
  } else if (c.grounded) {
    const ph = c.distance * (S.stride || 1.25);
    const sw = Math.sin(ph) * 0.9 * speedN;
    legLx = sw;
    legRx = -sw;
    const as = S.armSwing ?? 0.8;
    armLx = quad ? -sw : -sw * as;
    armRx = quad ? sw : sw * as;
    bob = Math.abs(Math.cos(ph)) * (S.bounce ?? 0.07) * speedN;
    if (c.p.superRun && c.speed > 20) {
      // super speed: leaning right into it, arms streaming behind
      const f = Math.min(1, (c.speed - 20) / 14);
      lean += 0.5 * f;
      headX = -lean * 0.6;
      armLx += (-1.25 - armLx) * f; armRx += (-1.25 - armRx) * f;
      armLz = 0.1 + 0.2 * f; armRz = -armLz;
    }
    if (speedN < 0.05) {
      const br = Math.sin(t * 2.2) * 0.02;
      armLz = 0.12 + br;
      armRz = -0.12 - br;
      bob = br * 0.5;
    }
  } else {
    // airborne: knees up, arms out
    const up = c.vel.y > 0 ? 1 : 0.5;
    legLx = 0.6 * up;
    legRx = -0.25;
    armLz = quad ? 0.1 : 1.0;
    armRz = quad ? -0.1 : -1.0;
    armLx = quad ? 0.6 : 0.3;
    armRx = quad ? 0.6 : 0.3;
  }
  if (quad) {
    // four-legged: arms are the front legs, the body stays horizontal
    if (mode === MODE_FLY || mode === MODE_WALL) lean = mode === MODE_WALL ? -1.2 : 0;
    else lean = c.grounded ? 0 : -0.15;
    armLz = 0; armRz = 0;
  }

  if (rig.raise) { armLx = armLx * 0.6 + rig.raise; armRx = armRx * 0.6 + rig.raise; armLz = armRz = 0; } // (a titan looking out of his own eyes: arms in view)

  // ---- actions (blend over locomotion) ----
  if (a.action) {
    a.actionT += dt;
    const u = Math.min(1, a.actionT / a.actionDur);
    const w = Math.sin(u * Math.PI); // 0 -> 1 -> 0
    const side = a.side;
    switch (a.action) {
      case 'punch': {
        // jab: the arm drives straight forward
        const arm = side > 0 ? 'R' : 'L';
        if (arm === 'R') { armRx = armRx + (1.55 - armRx) * w; armRz = 0.05; } else { armLx = armLx + (1.55 - armLx) * w; armLz = -0.05; }
        a.twist = 0.35 * w * side;
        break;
      }
      case 'swipe': {
        const arm = side > 0 ? 'R' : 'L';
        const sweep = -1 + u * 2;
        if (arm === 'R') { armRx = 1.4 * w; armRz = 0.6 + sweep * 0.9 * w; } else { armLx = 1.4 * w; armLz = -0.6 - sweep * 0.9 * w; }
        a.twist = 0.5 * w * side;
        break;
      }
      case 'kick':
        legRx = 1.5 * w;
        lean -= 0.25 * w;
        break;
      case 'bump':
        lean -= 0.4 * w;
        a.squash = Math.max(a.squash, -0.15 * w);
        break;
      case 'throw':
        armRx = u < 0.4 ? -1.6 * (u / 0.4) : -1.6 + 3.4 * ((u - 0.4) / 0.6);
        a.twist = (u < 0.4 ? -0.4 : 0.4) * w;
        break;
      case 'slam':
        armLx = armRx = u < 0.5 ? 3.0 : 3.0 - 4.2 * (u - 0.5) * 2;
        a.squash = Math.max(a.squash, u > 0.5 ? 0.25 * w : 0);
        break;
      // ---- a titan's own (game/titan.js)
      case 'pound': { // one fist comes down on the street
        const up = u < 0.42 ? u / 0.42 : Math.max(0, 1 - (u - 0.42) / 0.1), dn = u < 0.45 ? 0 : Math.min(1, (u - 0.45) / 0.08) * Math.min(1, (1 - u) / 0.3);
        const x = up * 2.9 + dn * 0.95;
        if (side > 0) { armRx = x; armRz = 0.06; armLz = 0.45 * w; } else { armLx = x; armLz = -0.06; armRz = -0.45 * w; }
        lean = 0.62 * dn - 0.12 * up;
        legLx = side * 0.35 * w; legRx = -side * 0.35 * w;
        a.twist = 0.3 * (dn - up) * side;
        break;
      }
      case 'stomp': { // a knee comes up, and the foot goes down
        const up = u < 0.5 ? Math.sin((u / 0.5) * 1.5708) : Math.max(0, 1 - (u - 0.5) / 0.08);
        legRx = 1.25 * up;
        lean = -0.12 * up + (u > 0.55 ? 0.22 * w : 0);
        armLx = armRx = -0.35 * w; armLz = 0.7 * w; armRz = -0.7 * w;
        break;
      }
      case 'roar': {
        const k2 = Math.min(1, u / 0.18) * Math.min(1, (1 - u) / 0.2);
        lean = u < 0.18 ? 0.2 * (u / 0.18) : -0.2 * k2;
        headX = 0.3 * k2;
        armLx = armRx = 0.35 * k2; armLz = 1.15 * k2; armRz = -1.15 * k2;
        legLx = 0.12 * k2; legRx = -0.12 * k2;
        break;
      }
      case 'cast':
        armLx = armRx = 2.8 * w;
        armLz = 0.5 * w; armRz = -0.5 * w;
        break;
      case 'spin':
        a.twist = u * Math.PI * 4;
        armLz = 1.3; armRz = -1.3;
        break;
      case 'pose':
        armRx = 2.9 * w; armRz = -0.2; armLz = 0.9 * w; lean = -0.1;
        break;
      case 'hit': // flinch back
        lean = -0.45 * w; headX = 0.3 * w;
        armLx = -0.5 * w; armRx = -0.5 * w; armLz = 0.6 * w; armRz = -0.6 * w;
        break;
      default: {
        const p = emotePose(a.action, a.actionT, u);
        if (!p) break;
        if (c.speed > 1.5 || !c.grounded) { // walked off: the show's over
          a.actionT = a.actionDur;
          break;
        }
        armLx = p.armLx; armRx = p.armRx; armLz = p.armLz; armRz = p.armRz;
        legLx = p.legLx; legRx = p.legRx;
        lean = p.lean; bob = p.bob * S.hipY; headX = p.headX;
        a.twist = p.twist;
      }
    }
    if (u >= 1 || a.actionT >= a.actionDur) {
      a.action = null;
      if (a.twist && Math.abs(a.twist) > 3) a.twist = 0;
    }
  }
  if (a.holdName) {
    // held poses: beams, breath, spray
    switch (a.holdName) {
      case 'beamBoth': armLx = armRx = 1.55; armLz = -0.25; armRz = 0.25; break;
      case 'beamR': armRx = 1.55; armRz = 0.05; break;
      case 'eyes': headX = -0.05; lean = Math.min(lean, 0.05); break;
      case 'breath': headX = 0.25; lean = 0.15; break;
      case 'buckle': lean = -0.15; armLz = 0.7; armRz = -0.7; break;
      case 'spray': armRx = 1.3; armLx = 1.3; break;
      case 'grip': armRx = 2.3; armRz = -0.2; armLx = 0.5; armLz = 0.45; lean = Math.min(lean, -0.04); break;
      case 'lift': armRx = armLx = 2.9; armLz = 0.35; armRz = -0.35; lean = Math.min(lean, -0.05); break;
      default:
    }
  }
  if (!a.action) a.twist = damp(a.twist, 0, 10, dt);

  // ---- apply ----
  if (rig.raise) lean = Math.min(lean, 0) * 0.3; // (and no neck in the way)
  a.lean = damp(a.lean, lean, 9, dt);
  B.hips.rotation.x = -a.lean;
  B.hips.rotation.y = a.twist * 0.4;
  B.chest.rotation.y = a.twist * 0.6;
  B.hips.position.y = S.hipY + bob;
  lerpTo(B.armL.rotation, 'x', armLx, k);
  lerpTo(B.armR.rotation, 'x', armRx, k);
  lerpTo(B.armL.rotation, 'z', -armLz, k); // (turning the left arm out is a negative angle)
  lerpTo(B.armR.rotation, 'z', -armRz, k);
  lerpTo(B.legL.rotation, 'x', legLx, k);
  lerpTo(B.legR.rotation, 'x', legRx, k);
  lerpTo(B.head.rotation, 'x', headX, k);
  if (c.grounded && speedN < 0.05 && !a.action) B.head.rotation.y = Math.sin(t * 0.5) * 0.15;
  else lerpTo(B.head.rotation, 'y', 0, k);

  // flips (double / wall jump)
  if (a.spin > 0) {
    a.spin = Math.max(0, a.spin - dt * 2.6);
    B.hips.rotation.x = -(1 - a.spin) * Math.PI * 2;
  }

  rig.disc.position.y = c.groundY - c.pos.y + 0.03;
  rig.disc.visible = !rig.cloaked && c.pos.y - c.groundY < 30;
  if (rig.update) rig.update(rig, c, dt, t, hero);
}
