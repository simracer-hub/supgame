// Hero beacons: the lighthouse, the station clock tower, the top of Novaport Tower and
// the water tower. Reach the top of one to light it: a column of light shoots up in the
// district's colour, the district appears on the map, and the beacon becomes a fast
// travel point and a hero swap spot. Novaport Tower is the viewpoint: lighting it reveals
// the whole city. Unlit beacons show a faint white column so they can be found.
import { Mesh, CylinderGeometry, TorusGeometry, MeshBasicMaterial, AdditiveBlending, Group } from 'three';
import { BEACONS, DISTRICTS } from './map.js';
import { mapState } from '../map/mapState.js';

// Where the hero has to reach (top), how close (r, horizontally) and where fast travel lands.
const SPOTS = {
  lighthouse: { top: 29, r: 8, land: [-684, 0.1, 40] },
  clocktower: { top: 48, r: 10, land: [32, 0.1, 80] },
  novaporttower: { top: 228, r: 19, land: [0, 228.2, -469], view: true },
  watertower: { top: 38, r: 9, land: [320, 0.1, 142] },
};

export const BEACON_LIST = BEACONS.map((b) => ({ ...b, ...SPOTS[b.id], color: DISTRICTS[b.district].palette.accent }));

export class Beacons {
  constructor({ scene, fx, combat, shake }) {
    this.fx = fx;
    this.combat = combat;
    this.shake = shake;
    this.enabled = true;
    this.list = BEACON_LIST;
    this.near = null; // lit beacon the hero is standing at (hero swap)
    this.time = 0;
    this.onLit = null; // (beacon, revealedAll) => void
    const colGeo = new CylinderGeometry(1, 1, 1, 12, 1, true);
    colGeo.translate(0, 0.5, 0);
    const ringGeo = new TorusGeometry(1, 0.12, 6, 32);
    ringGeo.rotateX(Math.PI / 2);
    this.views = this.list.map((b) => {
      const mat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, blending: AdditiveBlending, depthWrite: false });
      const col = new Mesh(colGeo, mat);
      col.frustumCulled = true; // the bounding sphere scales with the column, so off-screen beacons cost nothing
      const ringMat = new MeshBasicMaterial({ color: b.color, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
      const ring = new Mesh(ringGeo, ringMat);
      ring.frustumCulled = true;
      const g = new Group();
      g.position.set(b.x, b.top, b.z);
      g.add(col, ring);
      scene.add(g);
      return { g, col, mat, ring, ringMat, burst: 0 };
    });
    this.sync();
  }

  /** Match the columns to mapState (after loading or resetting the map). */
  sync() {
    for (let i = 0; i < this.list.length; i++) {
      const b = this.list[i], v = this.views[i];
      const lit = mapState.isLit(b.id);
      v.mat.color.setHex(lit ? b.color : 0xffffff);
      v.col.scale.set(lit ? 2.2 : 0.7, 420, lit ? 2.2 : 0.7);
      v.lit = lit;
    }
  }

  setVisible(on) {
    for (const v of this.views) v.g.visible = on;
  }

  /** Per step: light beacons the hero reaches; remember the lit one they stand at. */
  update(dt, pos) {
    this.time += dt;
    this.near = null;
    if (!this.enabled) return;
    for (let i = 0; i < this.list.length; i++) {
      const b = this.list[i];
      const dx = pos.x - b.x, dz = pos.z - b.z;
      if (dx * dx + dz * dz > b.r * b.r || pos.y < b.top - 4 || pos.y > b.top + 60) continue;
      if (!mapState.isLit(b.id)) this._light(i);
      this.near = b;
    }
  }

  _light(i) {
    const b = this.list[i], v = this.views[i];
    mapState.light(b.id);
    mapState.reveal(b.district);
    const all = b.view ? mapState.revealAll() : false;
    v.burst = 1;
    this.sync();
    const fx = this.fx;
    fx.burst(b.x, b.top + 2, b.z, 50, 16, 1.0, 0.5, b.color, true, 0, 8);
    fx.burst(b.x, b.top + 2, b.z, 30, 9, 0.8, 0.35, 0xffffff, true, 0, 12);
    fx.ring(b.x, b.top + 0.5, b.z, 1, 30, 0.9, b.color, 3, 3);
    fx.ring(b.x, b.top + 0.5, b.z, 1, 18, 0.6, 0xffffff, 2, 3);
    this.shake?.add(0.35);
    this.combat.popups.word(b.x, b.top + 4, b.z, 'BEACON LIT!', '#ffd23f', true);
    this.onLit?.(b, all);
  }

  /** Render rate: pulse the columns, spin the rings of lit beacons. */
  render(dt) {
    const t = this.time;
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i];
      if (v.burst > 0) v.burst = Math.max(0, v.burst - dt * 0.6);
      v.mat.opacity = v.lit ? 0.3 + Math.sin(t * 2 + i) * 0.05 + v.burst * 0.5 : 0.08 + Math.sin(t * 1.5 + i) * 0.03;
      v.ringMat.opacity = v.lit ? 0.7 : 0;
      v.ring.visible = v.lit;
      if (v.lit) {
        const s = 5 + Math.sin(t * 2.4 + i) * 0.8 + v.burst * 20;
        v.ring.scale.set(s, s, s);
        v.ring.position.y = 1 + ((t * 0.8 + i * 0.3) % 1) * 6;
      }
    }
  }
}
