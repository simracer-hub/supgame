// First-person arms: each hero's forearms and hands, drawn in a tiny overlay scene
// with its own camera after the main pass (depth cleared), so they never clip into
// walls. Per arm: one merged toon mesh + one outline hull + one glow mesh (~6 draws).
//
// Each hero file supplies def.fpArms(ab, def) (and optionally def.fpExtras(set) for
// animated extras like Eclipse's orbit debris). Arm-local space: the pivot sits near
// the elbow, the forearm points down -Z, the hand ends around z = -0.5. Build the RIGHT
// arm; ab.pair()/glowPair() mirror to the left.
//
// The arms mirror the body rig's action/hold state, so every power that plays a body
// animation (punch, swipe, cast, beams ...) animates the arms too.
import {
  Scene, Group, Mesh, PerspectiveCamera, HemisphereLight, DirectionalLight, MeshToonMaterial,
  MeshBasicMaterial, BufferGeometry, Color,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PartBuilder, setPaletteTint } from '../renderer/geoKit.js';
import { schemeTint } from './schemes.js';
import { progress } from '../game/progress.js';
import { outfitOf } from './rig.js';
import { outline } from '../renderer/materials.js';
import { toonRamp } from '../renderer/textures.js';
import { cap, sph, box, cyl } from './parts.js';
import { damp, clamp } from '../core/math.js';
import { MODE_FLY, MODE_WALL, MODE_DASH } from './controller.js';

const REST_R = { x: 0.24, y: -0.27, z: -0.26, rx: 0.2, ry: 0.12, rz: 0.08 };
const ARM_SCALE = 0.78;

class ArmBuilder {
  constructor() {
    this.R = new PartBuilder();
    this.L = new PartBuilder();
    this.gR = new PartBuilder();
    this.gL = new PartBuilder();
  }
  part(side, geo, color, t = {}) {
    (side === 'L' ? this.L : this.R).add(geo, color, t);
    return this;
  }
  glow(side, geo, color, t = {}) {
    (side === 'L' ? this.gL : this.gR).add(geo, color, t);
    return this;
  }
  pair(geo, color, t = {}) {
    this.R.add(geo.clone(), color, t);
    this.L.add(geo, color, mirror(t));
    return this;
  }
  glowPair(geo, color, t = {}) {
    this.gR.add(geo.clone(), color, t);
    this.gL.add(geo, color, mirror(t));
    return this;
  }
}
const mirror = (t) => ({ ...t, x: -(t.x || 0), ry: -(t.ry || 0), rz: -(t.rz || 0) });

/**
 * Standard forearm + hand (right arm; mirrored). o = { sleeve, len, r, hand, handR, cuff,
 * cuffR, fist: true for a boxy fist, knuckle } — returns the hand's z.
 */
export function fpArm(ab, o) {
  const len = o.len ?? 0.46;
  const r = o.r ?? 0.055;
  ab.pair(cap(r, len), o.sleeve, { rx: Math.PI / 2, z: -len / 2 + 0.05 });
  if (o.cuff !== undefined) ab.pair(cyl((o.cuffR ?? r * 1.25), (o.cuffR ?? r * 1.25), 0.06, 12), o.cuff, { rx: Math.PI / 2, z: -len + 0.06 });
  const hz = -len - 0.02;
  const hr = o.handR ?? r * 1.1;
  if (o.fist) {
    ab.pair(box(hr * 1.9, hr * 1.5, hr * 2), o.hand, { z: hz, y: 0.005 });
    ab.pair(box(hr * 0.55, hr * 0.7, hr * 1.1), o.hand, { x: -hr * 1.05, z: hz + hr * 0.2, y: 0.01, rz: 0.3 }); // thumb
    if (o.knuckle !== undefined) ab.pair(box(hr * 1.95, hr * 0.35, hr * 0.4), o.knuckle, { z: hz - hr * 0.85, y: hr * 0.35 });
  } else {
    ab.pair(sph(hr, 12, 9), o.hand, { z: hz, sx: 1.05, sy: 0.85, sz: 1.15 });
    ab.pair(cap(hr * 0.3, hr * 0.6, 6), o.hand, { x: -hr * 0.9, z: hz + hr * 0.1, rx: Math.PI / 2, ry: 0.5 }); // thumb
  }
  return hz;
}

function hull(geo) {
  const g = new BufferGeometry();
  g.setAttribute('position', geo.attributes.position.clone());
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

/** Simple hero-coloured arms for a hero without its own fpArms. */
function defaultArms(ab, def) {
  const c = new Color(def.color).getHex();
  fpArm(ab, { sleeve: c, hand: 0xe0b08a, cuff: 0x222222 });
}

export class FpArms {
  constructor() {
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(55, 4 / 3, 0.02, 10);
    this.scene.add(new HemisphereLight(0xfff4e8, 0x40384a, 1.6));
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(-0.6, 1, 0.5);
    this.scene.add(sun);
    // dedicated materials: never shared with the main scene (different lights = different programs)
    this.solidMat = new MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(3) });
    this.outlineMat = outline(0.007, 0x111018);
    this.sets = new Map();
    this.cur = null;
    this.vis = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.dip = 0;
  }

  /** Build (once) and return the arm set for a hero. */
  get(def) {
    const scheme = progress.schemeOf(def.id);
    const D = outfitOf(def, progress.lookOf(def.id));
    const key = def.id + ':' + scheme + (D === def ? '' : 'c');
    let set = this.sets.get(key);
    if (set) return set;
    const ab = new ArmBuilder();
    const tint = schemeTint(def.id, scheme);
    setPaletteTint(tint);
    try {
      (D.fpArms || defaultArms)(ab, def);
    } finally {
      setPaletteTint(null);
    }
    const glowMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
    glowMat.color.setScalar(2.2);
    const root = new Group();
    const mk = (pb, gb) => {
      const g = new Group();
      const geo = pb.build();
      if (geo) {
        g.add(new Mesh(geo, this.solidMat));
        g.add(new Mesh(hull(geo), this.outlineMat));
      }
      const gg = gb.build();
      if (gg) g.add(new Mesh(gg, glowMat));
      root.add(g);
      return g;
    };
    set = {
      def, root, glowMat,
      armR: mk(ab.R, ab.gR),
      armL: mk(ab.L, ab.gL),
      pose: { R: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, L: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } },
      update: null,
    };
    setPaletteTint(tint);
    try {
      set.update = D.fpExtras ? D.fpExtras(set, this) : null;
    } finally {
      setPaletteTint(null);
    }
    root.visible = false;
    this.scene.add(root);
    this.sets.set(key, set);
    return set;
  }

  /** Extra animated pieces for fpExtras: one toon mesh + outline (+ glow) in a group. */
  makeMesh(pb, gpb = null, glowMat = null) {
    const g = new Group();
    const geo = pb && pb.build();
    if (geo) {
      g.add(new Mesh(geo, this.solidMat));
      g.add(new Mesh(hull(geo), this.outlineMat));
    }
    const gg = gpb && gpb.build();
    if (gg) g.add(new Mesh(gg, glowMat));
    return g;
  }

  setHero(def) {
    if (this.cur) this.cur.root.visible = false;
    this.cur = this.get(def);
    this.cur.root.visible = this.vis > 0.01;
  }

  /** Build every hero's arms and compile their shaders (loading screen). */
  prewarm(defs, gr) {
    for (const d of defs) this.get(d).root.visible = true;
    gr.renderer.compile(this.scene, this.camera);
    for (const s of this.sets.values()) s.root.visible = s === this.cur;
  }

  /**
   * @param {number} show 0..1 how much first person is on
   * @param {object} hero Hero (rig action state, ctrl)
   */
  update(dt, t, hero, show, lookX, lookY, aspect) {
    const set = this.cur;
    if (!set) return false;
    this.vis = damp(this.vis, show > 0.6 ? 1 : 0, show > 0.6 ? 10 : 18, dt);
    const on = this.vis > 0.01;
    set.root.visible = on;
    if (!on) return false;
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    const c = hero.ctrl;
    const a = hero.rig.a;
    const S = hero.def.rig;
    const R = set.pose.R, L = set.pose.L;
    // ---- base pose: rest + locomotion ----
    let ry = 0, ly = 0, rz = 0, lz = 0, rrx = 0, lrx = 0, rx = 0, lx = 0;
    const speedN = Math.min(1, c.speed / Math.max(1, c.p.runSpeed));
    if (c.mode === MODE_FLY) {
      const fast = Math.min(1, c.speed / Math.max(1, c.p.flySpeed));
      rz = lz = -0.05 * fast; ry = ly = 0.02; rx = lx = 0.03 * fast;
      rrx = lrx = 0.1 * fast;
    } else if (c.mode === MODE_WALL) {
      const sw = Math.sin(c.distance * 1.6);
      ry = 0.09 + sw * 0.05; ly = 0.09 - sw * 0.05; rrx = lrx = 0.7; rz = lz = 0.02;
    } else if (c.mode === MODE_DASH) {
      ry = ly = -0.06; rz = lz = 0.1; rrx = lrx = -0.25;
    } else if (c.grounded) {
      const ph = c.distance * (S.stride || 1.25);
      const sw = Math.sin(ph) * speedN;
      ry = sw * 0.018 + Math.abs(Math.cos(ph)) * 0.01 * speedN;
      ly = -sw * 0.018 + Math.abs(Math.cos(ph)) * 0.01 * speedN;
      rz = -sw * 0.03; lz = sw * 0.03;
      rrx = -sw * 0.06; lrx = sw * 0.06;
      ry += Math.sin(t * 1.7) * 0.005; ly += Math.sin(t * 1.7 + 0.4) * 0.005;
    } else {
      ry = ly = 0.04; rrx = lrx = 0.15; // airborne: arms up a touch
    }
    // landing dip and look sway (arms lag a little behind the view)
    if (c.landImpact > 6) this.dip = Math.min(0.12, this.dip + c.landImpact / 300);
    this.dip = damp(this.dip, 0, 8, dt);
    this.swayX = damp(this.swayX, clamp(-lookX * 1.6, -0.06, 0.06), 9, dt);
    this.swayY = damp(this.swayY, clamp(lookY * 1.6, -0.05, 0.05), 9, dt);
    ry -= this.dip; ly -= this.dip;

    // ---- actions (mirror the body rig) ----
    let Rt = { x: rx, y: ry, z: rz, rx: rrx, ry: 0, rz: 0 };
    let Lt = { x: lx, y: ly, z: lz, rx: lrx, ry: 0, rz: 0 };
    if (a.action) {
      const u = Math.min(1, a.actionT / Math.max(0.01, a.actionDur));
      const p = Math.sin(u * Math.PI);
      const main = a.side > 0 ? Rt : Lt;
      const off = a.side > 0 ? Lt : Rt;
      switch (a.action) {
        case 'punch':
          main.z -= 0.3 * p; main.x -= 0.12 * p; main.y += 0.07 * p; main.rx += 0.2 * p;
          off.z += 0.05 * p;
          break;
        case 'swipe': {
          main.ry += -0.6 + 1.5 * u; main.x += 0.05 - 0.25 * u; main.z -= 0.14 * p; main.y += 0.05 * p;
          main.rz += 0.6 * p;
          break;
        }
        case 'kick': case 'bump':
          Rt.z -= 0.12 * p; Lt.z -= 0.12 * p; Rt.y -= 0.03 * p; Lt.y -= 0.03 * p;
          break;
        case 'throw':
          if (u < 0.35) { const w = u / 0.35; Rt.z += 0.12 * w; Rt.y += 0.12 * w; Rt.rx += 0.7 * w; }
          else { const w = (u - 0.35) / 0.65; const q = Math.sin(w * Math.PI); Rt.z -= 0.32 * q + 0.12 * (1 - w); Rt.y += 0.12 * (1 - w); Rt.rx += 0.7 * (1 - w) - 0.2 * q; Rt.x -= 0.08 * q; }
          break;
        case 'slam':
          if (u < 0.4) { const w = u / 0.4; Rt.y += 0.24 * w; Lt.y += 0.24 * w; Rt.rx += 1.0 * w; Lt.rx += 1.0 * w; Rt.x -= 0.08 * w; Lt.x -= 0.08 * w; }
          else { const w = 1 - (u - 0.4) / 0.6; Rt.y += 0.24 * w - 0.12 * (1 - w) * w * 4; Lt.y += 0.24 * w - 0.12 * (1 - w) * w * 4; Rt.rx += 1.0 * w - 0.4 * (1 - w); Lt.rx += 1.0 * w - 0.4 * (1 - w); Rt.z -= 0.1 * (1 - w); Lt.z -= 0.1 * (1 - w); }
          break;
        case 'cast':
          Rt.z -= 0.22 * p; Lt.z -= 0.22 * p; Rt.x -= 0.11 * p; Lt.x -= 0.11 * p; Rt.y += 0.07 * p; Lt.y += 0.07 * p;
          Rt.rx += 0.3 * p; Lt.rx += 0.3 * p; Rt.rz += 0.5 * p; Lt.rz += 0.5 * p;
          break;
        case 'spin':
          Rt.x += 0.12 * p; Lt.x += 0.12 * p; Rt.ry -= 0.6 * p; Lt.ry -= 0.6 * p; Rt.y += 0.04 * p; Lt.y += 0.04 * p;
          break;
        case 'pose':
          Rt.y += 0.14 * p; Lt.y += 0.14 * p; Rt.rx += 0.8 * p; Lt.rx += 0.8 * p;
          break;
      }
    }
    if (a.holdName) {
      switch (a.holdName) {
        case 'beamBoth':
          Rt.z -= 0.16; Lt.z -= 0.16; Rt.x -= 0.1; Lt.x -= 0.1; Rt.y += 0.05; Lt.y += 0.05; Rt.rx += 0.25; Lt.rx += 0.25;
          Rt.rz += 0.4; Lt.rz += 0.4;
          break;
        case 'beamR': case 'spray':
          Rt.z -= 0.2; Rt.x -= 0.1; Rt.y += 0.06; Rt.rx += 0.25;
          break;
        case 'eyes': case 'buckle':
          Rt.y -= 0.07; Lt.y -= 0.07; Rt.x += 0.04; Lt.x += 0.04;
          break;
        case 'breath':
          Rt.y -= 0.06; Lt.y -= 0.06; Rt.x += 0.07; Lt.x += 0.07; Rt.ry -= 0.3; Lt.ry -= 0.3;
          break;
      }
    }
    // ---- smooth + apply ----
    const k = 1 - Math.exp(-22 * dt);
    const hide = (1 - this.vis) * 0.45;
    for (const key in R) {
      R[key] += (Rt[key] - R[key]) * k;
      L[key] += (Lt[key] - L[key]) * k;
    }
    const sx = this.swayX, sy = this.swayY;
    const scale = Math.min(1.25, Math.max(0.85, 1.33 / aspect)); // keep hands in frame on narrow screens
    setArm(set.armR, R, 1, sx, sy - hide, scale);
    setArm(set.armL, L, -1, sx, sy - hide, scale);
    set.update?.(set, dt, t, hero);
    return true;
  }
}

function setArm(g, P, m, sx, sy, scale) {
  g.position.set((REST_R.x + P.x) * m * scale + sx, REST_R.y + P.y + sy, REST_R.z + P.z);
  g.rotation.set(REST_R.rx + P.rx, (REST_R.ry + P.ry) * m, (REST_R.rz + P.rz) * m);
  g.scale.setScalar(ARM_SCALE);
}

