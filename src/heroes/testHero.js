// Stage 3 test hero: a simple primitive-built figure with procedural run/jump/land
// animation. It exists to tune movement and the camera; the real heroes (stage 6)
// replace it with full rigs built the same way.
import { Group, Mesh, CapsuleGeometry, SphereGeometry, BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { toon, glow, outline } from '../renderer/materials.js';
import { damp } from '../core/math.js';
import { MODE_FLY, MODE_WALL, MODE_MANTLE, MODE_DASH } from './controller.js';

const OUT = 0.04;

function part(geo, mat, parent, x, y, z, withOutline = true, isBox = false) {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  if (withOutline) {
    const o = new Mesh(geo, isBox ? outline(OUT, 0x111018, 0) : outline(OUT));
    m.add(o);
  }
  return m;
}

export function buildTestHero() {
  const root = new Group(); // positioned at the feet, rotated to heading
  const body = new Group(); // squash/stretch + lean
  root.add(body);

  const suit = toon(0x2f6bff);
  const trim = toon(0xffd23f);
  const skin = toon(0xf1c27d);
  const dark = toon(0x1b1b2a);

  // Torso and hips
  const torso = part(new CapsuleGeometry(0.34, 0.5, 4, 10), suit, body, 0, 1.22, 0);
  part(new BoxGeometry(0.5, 0.12, 0.36), trim, body, 0, 0.92, 0, true, true); // belt
  // chest emblem (glowing, faces -Z = forward)
  const emblem = new Mesh(new CylinderGeometry(0.12, 0.12, 0.04, 12), glow(0xffd23f, 2.2));
  emblem.rotation.x = Math.PI / 2;
  emblem.position.set(0, 1.32, -0.33);
  body.add(emblem);

  // Head with visor showing facing direction
  const head = part(new SphereGeometry(0.27, 16, 12), skin, body, 0, 1.86, 0);
  const visor = part(new BoxGeometry(0.42, 0.11, 0.12), dark, head, 0, 0.03, -0.21, false);
  visor.material = glow(0x7fe8ff, 1.6);
  part(new SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), dark, head, 0, 0.05, 0.02); // hair cap

  // Limbs: pivot groups at shoulders/hips so we can swing them.
  const limbGeo = new CapsuleGeometry(0.1, 0.42, 3, 8);
  const legGeo = new CapsuleGeometry(0.12, 0.48, 3, 8);
  function limb(geo, mat, x, y, len) {
    const pivot = new Group();
    pivot.position.set(x, y, 0);
    body.add(pivot);
    part(geo, mat, pivot, 0, -len / 2, 0);
    return pivot;
  }
  const armL = limb(limbGeo, suit, -0.46, 1.5, 0.62);
  const armR = limb(limbGeo, suit, 0.46, 1.5, 0.62);
  part(new SphereGeometry(0.12, 10, 8), trim, armL, 0, -0.66, 0); // gloves
  part(new SphereGeometry(0.12, 10, 8), trim, armR, 0, -0.66, 0);
  const legL = limb(legGeo, dark, -0.18, 0.9, 0.72);
  const legR = limb(legGeo, dark, 0.18, 0.9, 0.72);
  part(new BoxGeometry(0.2, 0.14, 0.34), trim, legL, 0, -0.82, -0.05, true, true); // boots
  part(new BoxGeometry(0.2, 0.14, 0.34), trim, legR, 0, -0.82, -0.05, true, true);

  // Blob shadow-free: real shadow map handles grounding on medium/high; on low we add a disc.
  const disc = new Mesh(new CylinderGeometry(0.5, 0.5, 0.02, 16), toon(0x000000, { transparent: true, opacity: 0.28, depthWrite: false }));
  disc.position.y = 0.02;
  root.add(disc);

  const anim = {
    squash: 0, // + = squashed (landing), - = stretched (jumping)
    lean: 0,
    punch: 0,
    spin: 0,
  };
  const tmp = new Vector3();

  /**
   * Pose the model for this frame.
   * @param {object} c controller (CharacterController)
   * @param {number} dt frame dt
   * @param {number} t time
   */
  function animate(c, dt, t) {
    // consume one-shot events from the controller
    if (c.landImpact > 0) {
      anim.squash = Math.min(0.35, c.landImpact / 50);
      c.landImpact = 0;
    }
    if (c.justJumped) {
      anim.squash = -0.18;
      if (c.justJumped === 2 || c.justJumped === 3) anim.spin = 1; // flip on double jump / wall jump
      if (c.justJumped === 4) anim.squash = -0.3; // big stretch on springy bounces
      if (c.justJumped === 5) anim.squash = 0.2; // mantle: crouch as we pull up
      c.justJumped = 0;
    }
    anim.squash = damp(anim.squash, 0, 10, dt);
    const sq = anim.squash;
    body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);

    const speedN = Math.min(1, c.speed / c.p.runSpeed);
    const mode = c.mode;
    let leanT = c.grounded ? speedN * 0.18 : 0.05;
    if (mode === MODE_FLY) leanT = 0.25 + Math.min(1, c.speed / c.p.flySpeed) * 1.05 - Math.max(-0.4, Math.min(0.4, c.vel.y / 30));
    else if (mode === MODE_WALL) leanT = -0.12;
    else if (mode === MODE_DASH) leanT = 0.55;
    anim.lean = damp(anim.lean, leanT, 8, dt);
    body.rotation.x = -anim.lean; // lean forward (towards -Z)

    if (anim.spin > 0) {
      anim.spin = Math.max(0, anim.spin - dt * 2.6);
      body.rotation.x = -(1 - anim.spin) * Math.PI * 2;
    }

    if (mode === MODE_FLY) {
      // superhero flight: one fist forward, legs trailing, gentle bob when hovering
      const fast = Math.min(1, c.speed / c.p.flySpeed);
      legL.rotation.x = damp(legL.rotation.x, 0.15 * fast, 8, dt);
      legR.rotation.x = damp(legR.rotation.x, 0.3 * fast, 8, dt);
      armR.rotation.x = damp(armR.rotation.x, -2.9 * fast, 8, dt);
      armR.rotation.z = damp(armR.rotation.z, -0.1, 8, dt);
      armL.rotation.x = damp(armL.rotation.x, 0.4 * fast, 8, dt);
      armL.rotation.z = damp(armL.rotation.z, 0.5 - 0.3 * fast, 8, dt);
      body.position.y = Math.sin(t * 2.4) * 0.08 * (1 - fast);
    } else if (mode === MODE_WALL || mode === MODE_MANTLE) {
      // running up the wall: fast stride, arms reaching up alternately
      const ph = c.distance * 1.6;
      const sw = Math.sin(ph);
      legL.rotation.x = -0.5 + sw * 0.8;
      legR.rotation.x = -0.5 - sw * 0.8;
      armL.rotation.x = -2.2 - sw * 0.6;
      armR.rotation.x = -2.2 + sw * 0.6;
      armL.rotation.z = 0.15;
      armR.rotation.z = -0.15;
      body.position.y = 0;
    } else if (c.grounded) {
      const ph = c.distance * 1.25; // stride frequency follows distance travelled: no foot sliding
      const sw = Math.sin(ph) * 0.9 * speedN;
      legL.rotation.x = sw;
      legR.rotation.x = -sw;
      armL.rotation.x = -sw * 0.8;
      armR.rotation.x = sw * 0.8;
      armL.rotation.z = 0.08;
      armR.rotation.z = -0.08;
      body.position.y = Math.abs(Math.cos(ph)) * 0.07 * speedN;
      // idle breathing
      if (speedN < 0.05) {
        const b = Math.sin(t * 2.2) * 0.02;
        torso.scale.set(1 + b, 1, 1 + b);
        armL.rotation.z = 0.12 + b;
        armR.rotation.z = -0.12 - b;
      }
    } else {
      // airborne pose: knees up, arms out
      const up = c.vel.y > 0 ? 1 : 0.5;
      legL.rotation.x = damp(legL.rotation.x, 0.6 * up, 10, dt);
      legR.rotation.x = damp(legR.rotation.x, -0.25, 10, dt);
      armL.rotation.z = damp(armL.rotation.z, 1.0, 10, dt);
      armR.rotation.z = damp(armR.rotation.z, -1.0, 10, dt);
      armL.rotation.x = damp(armL.rotation.x, -0.3, 10, dt);
      armR.rotation.x = damp(armR.rotation.x, -0.3, 10, dt);
      body.position.y = 0;
    }

    // test punch (attack button)
    if (anim.punch > 0) {
      anim.punch = Math.max(0, anim.punch - dt * 5);
      const k = Math.sin(anim.punch * Math.PI);
      armR.rotation.x = -1.6 * k;
      armR.rotation.z = -0.1;
    }

    // keep the shadow disc on the ground below us
    disc.position.y = c.groundY - c.pos.y + 0.03;
    tmp.set(0, 0, 0);
  }

  return {
    root,
    animate,
    punch() { anim.punch = 1; },
    eyeHeight: 1.7,
  };
}
