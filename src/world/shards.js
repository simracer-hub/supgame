// Data shards: 50 glowing collectibles hidden across Novaport City at every height:
// streets and alleys, rooftops, high in the sky (flyers only), out over the bay,
// on top of landmarks and one on the Sky Fortress deck. Placement is generated
// once from a fixed seed, so every iPad has the same shards in the same places.
// Drawn as one instanced crystal mesh + one instanced outline (2 draw calls).
import { InstancedMesh, OctahedronGeometry, MeshBasicMaterial, Matrix4, Quaternion, Vector3, Euler } from 'three';
import { districtAt, PLACES, SEA_EDGE } from './map.js';
import { outline } from '../renderer/materials.js';
import { progress } from '../game/progress.js';
import { FORT } from './skyFortress.js';

export const SHARD_COUNT = 50;
const COLOR = 0x4dfcff;
const PICK_R = 2.3;

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Can a hero stand at (x, y, z) without being inside a wall? */
function clear(w, x, y, z) {
  _p.set(x, y, z);
  return !w.pushOut(_p, 0.9, 1.6, 0.4, _push);
}

function nearFortress(x, z) {
  return Math.abs(x - FORT.x) < FORT.deckHalf + 12 && Math.abs(z - FORT.z) < FORT.deckHalf + 12;
}

/** Fixed list of shard spots (deterministic). */
export function shardSpots(w) {
  const out = [];
  const far = (x, y, z, d) => out.every((s) => (s.x - x) ** 2 + (s.z - z) ** 2 + ((s.y - y) * 0.5) ** 2 > d * d);
  const add = (x, y, z, kind, where) => out.push({ id: out.length, x, y, z, kind, where });

  // ---- landmarks and secrets ----
  const ground = (name, x, z) => {
    for (let i = 0; i < 30; i++) {
      const a = i * 2.4, r = i === 0 ? 0 : 1.5 + i * 0.7;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const gy = w.groundHeight(px, pz, 0.4, 3);
      if (gy < 1.2 && clear(w, px, gy + 0.2, pz)) return add(px, gy + 1.2, pz, 'street', name);
    }
  };
  ground('the Docks food truck', PLACES.foodTruck.x + 4, PLACES.foodTruck.z);
  ground('the stopwatch stall', PLACES.stopwatchStall.x + 3, PLACES.stopwatchStall.z);
  ground('the petting zoo', PLACES.pettingZoo.x, PLACES.pettingZoo.z);
  ground('the Code 67 takeaway', PLACES.code67.x + 5, PLACES.code67.z);
  ground('the old bunker', PLACES.bunker.x, PLACES.bunker.z);
  ground('the quarry', PLACES.quarry.x, PLACES.quarry.z);
  ground('the scrapyard', PLACES.scrapyard.x, PLACES.scrapyard.z);
  ground('the skatepark', PLACES.skatepark.x, PLACES.skatepark.z);
  ground('the cinema', PLACES.cinema.x, PLACES.cinema.z + 8);
  const top = (name, x, z, maxY) => {
    const gy = w.groundHeight(x, z, 0.3, maxY);
    add(x, gy + 1.3, z, 'roof', name);
  };
  top('the lighthouse', -700, 40, 80);
  top('the station clock tower', 32, 96, 120);
  top('the top of Novaport Tower', 0, -488, 300);
  add(120, 62, 520, 'sky', 'the sky above the lake');
  add(-690, 5, -320, 'sky', 'out over the bay');
  add(-660, 4, 420, 'sky', 'out over the bay');
  add(640, 74, -400, 'sky', 'the wind turbines');
  add(FORT.x + 30, FORT.deckY + 1.3, FORT.z - 30, 'sky', 'the Sky Fortress deck');

  // ---- streets, rooftops and sky in every district ----
  const R = rng(67067);
  const plan = [
    ['docks', 2, 2, 1], ['oldtown', 2, 2, 1], ['downtown', 2, 3, 1], ['heights', 1, 3, 1],
    ['park', 2, 1, 1], ['industrial', 2, 2, 1], ['outskirts', 2, 1, 1],
  ];
  for (const [d, nStreet, nRoof, nSky] of plan) {
    let want = [nStreet, nRoof, nSky];
    for (let tries = 0; tries < 6000 && (want[0] + want[1] + want[2]) > 0 && out.length < SHARD_COUNT; tries++) {
      const x = -740 + R() * 1500, z = -740 + R() * 1480;
      if (districtAt(x, z) !== d || x < SEA_EDGE + 10 || nearFortress(x, z)) continue;
      if (want[1] > 0) {
        const gy = w.groundHeight(x, z, 0.6, 350);
        if (gy > 14 && gy < 260 && far(x, gy, z, 45)) {
          add(x, gy + 1.3, z, 'roof', 'a rooftop');
          want[1]--;
          continue;
        }
      }
      if (want[0] > 0) {
        const gy = w.groundHeight(x, z, 0.6, 3);
        if (gy < 0.6 && clear(w, x, gy + 0.2, z) && far(x, gy, z, 50)) {
          add(x, gy + 1.2, z, 'street', 'a street');
          want[0]--;
          continue;
        }
      }
      if (want[2] > 0 && want[0] === 0 && want[1] === 0) {
        const gy = w.groundHeight(x, z, 0.6, 350);
        const y = Math.max(gy + 30, 75 + R() * 55);
        if (far(x, y, z, 80)) {
          add(x, y, z, 'sky', 'the sky');
          want[2]--;
        }
      }
    }
  }
  // top up with extra rooftops if any district came up short
  const R2 = rng(4242);
  for (let tries = 0; tries < 8000 && out.length < SHARD_COUNT; tries++) {
    const x = -560 + R2() * 1300, z = -740 + R2() * 1480;
    if (nearFortress(x, z)) continue;
    const gy = w.groundHeight(x, z, 0.6, 350);
    if (gy > 10 && gy < 260 && far(x, gy, z, 45)) add(x, gy + 1.3, z, 'roof', 'a rooftop');
  }
  return out.slice(0, SHARD_COUNT);
}

export class Shards {
  constructor({ scene, world, fx, combat }) {
    this.fx = fx;
    this.combat = combat;
    this.enabled = true;
    this.list = shardSpots(world);
    this.time = 0;
    this.onFound = null; // (shard, foundCount) => void
    const geo = new OctahedronGeometry(0.42, 0);
    geo.scale(1, 1.6, 1);
    const mat = new MeshBasicMaterial({ color: COLOR, toneMapped: false, fog: false });
    mat.color.multiplyScalar(1.8);
    const n = this.list.length;
    this.mesh = new InstancedMesh(geo, mat, n);
    this.line = new InstancedMesh(geo, outline(0.05, 0x0b2a3a, null, true), n);
    for (const m of [this.mesh, this.line]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      scene.add(m);
    }
    this.sync();
  }

  get found() {
    let n = 0;
    for (const s of this.list) if (progress.hasShard(s.id)) n++;
    return n;
  }

  /** Match visibility to the save (after loading / resetting). */
  sync() {
    for (const s of this.list) s.taken = progress.hasShard(s.id);
    this._v = -1;
  }

  setVisible(on) {
    this.mesh.visible = this.line.visible = on;
  }

  /** Per step: collect shards the hero touches. */
  update(dt, pos) {
    if (!this.enabled) return;
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      if (s.taken) continue;
      const dx = pos.x - s.x, dy = pos.y + 1 - s.y, dz = pos.z - s.z;
      if (dx * dx + dy * dy + dz * dz < PICK_R * PICK_R) this._take(s);
    }
  }

  _take(s) {
    s.taken = true;
    if (!progress.findShard(s.id)) return;
    const fx = this.fx;
    fx.burst(s.x, s.y, s.z, 30, 9, 0.7, 0.25, COLOR, true, 0, 4);
    fx.ring(s.x, s.y, s.z, 0.4, 5, 0.45, COLOR, 2, 3);
    const n = this.found;
    this.combat.popups.word(s.x, s.y + 1.2, s.z, `DATA SHARD ${n}/${SHARD_COUNT}`, '#4dfcff', true);
    this.onFound?.(s, n);
  }

  /** Render: spin + bob; collected shards shrink away. */
  render(dt) {
    this.time += dt;
    const t = this.time;
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      if (s.taken) {
        s.k = Math.max(0, (s.k ?? 1) - dt * 3);
      } else s.k = 1;
      const k = s.k;
      _e.set(0, t * 1.6 + i, 0.25);
      _q.setFromEuler(_e);
      _p.set(s.x, s.y + Math.sin(t * 2 + i * 1.3) * 0.18 + (1 - k) * 1.5, s.z);
      _s.setScalar(k * (1 + Math.sin(t * 5 + i) * 0.06));
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
      this.line.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.line.instanceMatrix.needsUpdate = true;
  }
}
