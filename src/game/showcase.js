// Hero showcase stage: a small 3D scene with a comic sun-burst backdrop and a
// platform where one hero model stands. Used by the character select screen (model
// on the left, drag to spin) and the hero intros (centred, cinematic camera).
// Rendered by the main renderer, so no second WebGL context.
import {
  Scene, Color, PerspectiveCamera, HemisphereLight, DirectionalLight, Mesh, BufferGeometry,
  BufferAttribute, MeshBasicMaterial, CylinderGeometry, Vector3,
} from 'three';
import { buildRig } from '../heroes/rig.js';
import { progress } from './progress.js';
import { ROSTER, HEROES } from '../heroes/registry.js';
import { toon, outline } from '../renderer/materials.js';
import { Effects } from '../fx/effects.js';
import { damp } from '../core/math.js';

const NO_WORLD = { raycast: () => 1e9, groundHeight: () => -1e9 };

/** Stand-in for the character controller so the rig plays its idle pose. */
function fakeController() {
  return {
    mode: 0, grounded: true, speed: 0, distance: 0, landImpact: 0, justJumped: 0,
    vel: new Vector3(), pos: new Vector3(), groundY: 0, climbing: false,
    p: { runSpeed: 9, flySpeed: 0 },
  };
}

function burstGeometry(rays = 20, r = 30) {
  const pos = [];
  const col = [];
  for (let i = 0; i < rays; i++) {
    const a0 = (i / rays) * Math.PI * 2;
    const a1 = ((i + 1) / rays) * Math.PI * 2;
    pos.push(0, 0, 0, Math.cos(a0) * r, Math.sin(a0) * r, 0, Math.cos(a1) * r, Math.sin(a1) * r, 0);
    const k = i & 1 ? 1 : 0.72;
    col.push(1, 1, 1, k, k, k, k, k, k);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return g;
}

export class Showcase {
  constructor() {
    this.scene = new Scene();
    this.scene.background = new Color(0x14122b);
    this.camera = new PerspectiveCamera(36, 16 / 9, 0.3, 120);
    this.scene.add(new HemisphereLight(0xfff4e0, 0x403850, 1.6));
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 6, 5);
    this.scene.add(sun);
    const rim = new DirectionalLight(0x9fb4ff, 1.2);
    rim.position.set(-4, 3, -5);
    this.scene.add(rim);

    this.burstMat = new MeshBasicMaterial({ vertexColors: true, fog: false });
    this.burst = new Mesh(burstGeometry(), this.burstMat);
    this.burst.position.set(0, 1.2, -9);
    this.scene.add(this.burst);
    const plat = new CylinderGeometry(1.5, 1.7, 0.3, 32);
    plat.translate(0, -0.15, 0);
    this.platform = new Mesh(plat, toon(0x2a2840));
    this.scene.add(this.platform, new Mesh(plat, outline(0.05)));
    this.rimMat = new MeshBasicMaterial({ color: 0xffd23f, toneMapped: false });
    const rimRing = new Mesh(new CylinderGeometry(1.52, 1.52, 0.06, 32, 1, true), this.rimMat);
    rimRing.position.y = -0.02;
    this.scene.add(rimRing);

    this.fx = new Effects(this.scene, NO_WORLD);
    this.rigs = new Map();
    this.c = fakeController();
    this.rig = null;
    this.def = null;
    this.yaw = 0; // model rotation
    this.spinVel = 0;
    this.autoSpin = true;
    this.time = 0;
    this.layout = 'select'; // select | intro
    // camera rig (intro animates these)
    this.camPos = new Vector3(0, 1.35, 6.2);
    this.camLook = new Vector3(0, 1.05, 0);
    this._dragT = 0;
  }

  _rigFor(def) {
    let r = this.rigs.get(def.id);
    if (r && r.scheme !== progress.schemeOf(def.id)) {
      // colour scheme changed: rebuild the model
      r.root.removeFromParent();
      r.root.traverse((o) => o.geometry?.dispose());
      this.rigs.delete(def.id);
      r = null;
    }
    if (!r) {
      r = buildRig(def);
      r.root.visible = false;
      this.scene.add(r.root);
      this.rigs.set(def.id, r);
    }
    return r;
  }

  /** Build every hero model up front (loading screen) so browsing never stalls. */
  prewarm() {
    for (const def of ROSTER) this._rigFor(def).root.visible = true;
  }

  hideAll() {
    for (const r of this.rigs.values()) r.root.visible = false;
  }

  show(id) {
    const def = HEROES[id];
    this.hideAll();
    this.def = def;
    this.rig = this._rigFor(def);
    this.rig.root.visible = true;
    this.rig.a.action = null;
    this.rig.a.holdName = null;
    this.yaw = Math.PI - 0.45; // models face -Z; the camera looks from +Z
    this.spinVel = 0;
    const col = new Color(def.color);
    this.burstMat.color.copy(col).multiplyScalar(0.32);
    this.scene.background.copy(col).multiplyScalar(0.05);
    this.rimMat.color.copy(col).multiplyScalar(1.6);
  }

  /** Drag to spin (pixels). */
  spinBy(dx) {
    this.yaw += dx * 0.012;
    this.spinVel = dx * 0.012 * 12;
    this._dragT = 2.5; // pause the auto-spin after a drag
  }

  update(dt) {
    this.time += dt;
    if (this._dragT > 0) this._dragT -= dt;
    this.spinVel = damp(this.spinVel, 0, 4, dt);
    this.yaw += this.spinVel * dt + (this.autoSpin && this._dragT <= 0 ? dt * 0.45 : 0);
    if (this.rig) {
      this.rig.root.rotation.y = this.yaw;
      this.rig.animate(this.c, dt, this.time, null);
    }
    this.burst.rotation.z += dt * (this.layout === 'intro' ? 0.5 : 0.08);
    this.fx.update(dt);
  }

  render(gr) {
    const cam = this.camera;
    const w = gr.width;
    const h = gr.height;
    if (this.layout === 'select') {
      // shift the frame so the model sits in the left part of the screen
      const off = w * 0.23;
      cam.aspect = (w + 2 * off) / h;
      cam.setViewOffset(w + 2 * off, h, 2 * off, 0, w, h);
      this.camPos.set(0, 1.35, 6.2 * Math.max(1, 1.45 / (w / h)));
      this.camLook.set(0, 1.05, 0);
    } else {
      cam.aspect = w / h;
      cam.clearViewOffset();
    }
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    cam.updateProjectionMatrix();
    gr.render(this.scene, cam);
  }
}
