// Pickups dropped by knocked-out enemies: HEALTH (green), POWER BOOST (orange, more
// damage for a while) and INVINCIBLE (gold, no damage for a while). A small fixed pool
// drawn as one instanced glowing gem + one instanced outline; nothing is allocated
// after construction.
import { InstancedMesh, IcosahedronGeometry, MeshBasicMaterial, Matrix4, Quaternion, Vector3, Euler, Color, InstancedBufferAttribute } from 'three';
import { outline } from '../renderer/materials.js';

export const PICKUP_HEALTH = 0, PICKUP_POWER = 1, PICKUP_SHIELD = 2;
export const PICKUP_INFO = [
  { name: 'HEALTH', color: 0x5cff6a, css: '#5cff6a' },
  { name: 'POWER BOOST', color: 0xff7a2a, css: '#ff7a2a' },
  { name: 'INVINCIBLE', color: 0xffd23f, css: '#ffd23f' },
];
const MAX = 12;
const LIFE = 22;
const PICK_R = 1.9;

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();

export class Pickups {
  constructor({ scene, world, fx }) {
    this.world = world;
    this.fx = fx;
    this.items = [];
    for (let i = 0; i < MAX; i++) this.items.push({ on: false, type: 0, x: 0, y: 0, z: 0, vy: 0, gy: 0, life: 0, t: 0 });
    const geo = new IcosahedronGeometry(0.36, 0);
    const mat = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.mesh = new InstancedMesh(geo, mat, MAX);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.line = new InstancedMesh(geo, outline(0.05, 0x111018, null, true), MAX);
    for (const m of [this.mesh, this.line]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.count = 0;
      scene.add(m);
    }
    this.time = 0;
    this.onPick = null; // (type, item) => void
    this.dropChance = 0.13;
  }

  clear() {
    for (const it of this.items) it.on = false;
  }

  /** Maybe drop something where an enemy went down. */
  maybeDrop(x, y, z) {
    if (Math.random() > this.dropChance) return;
    const r = Math.random();
    this.drop(r < 0.6 ? PICKUP_HEALTH : r < 0.85 ? PICKUP_POWER : PICKUP_SHIELD, x, y, z);
  }

  drop(type, x, y, z) {
    let it = null;
    for (const q of this.items) if (!q.on) { it = q; break; }
    if (!it) {
      // pool full: reuse the oldest
      it = this.items[0];
      for (const q of this.items) if (q.life < it.life) it = q;
    }
    it.on = true;
    it.type = type;
    it.x = x; it.y = y + 0.8; it.z = z;
    it.vy = 6;
    it.gy = this.world.groundHeight(x, z, 0.3, y + 1.5) + 0.9;
    it.life = LIFE;
    it.t = Math.random() * 6;
    return it;
  }

  /** Per step: fall, expire, collect. */
  update(dt, pos, frozen) {
    for (const it of this.items) {
      if (!it.on) continue;
      if (!frozen) {
        it.life -= dt;
        if (it.life <= 0) { it.on = false; continue; }
        if (it.y > it.gy || it.vy > 0) {
          it.vy -= 22 * dt;
          it.y += it.vy * dt;
          if (it.y < it.gy) { it.y = it.gy; it.vy = 0; }
        }
      }
      const dx = pos.x - it.x, dy = pos.y + 0.9 - it.y, dz = pos.z - it.z;
      if (dx * dx + dy * dy + dz * dz < PICK_R * PICK_R) {
        it.on = false;
        const info = PICKUP_INFO[it.type];
        this.fx.burst(it.x, it.y, it.z, 16, 6, 0.5, 0.2, info.color, true, 0, 3);
        this.fx.ring(it.x, it.y, it.z, 0.3, 3, 0.35, info.color, 1.5, 3);
        this.onPick?.(it.type, it);
      }
    }
  }

  render(dt) {
    this.time += dt;
    let n = 0;
    for (const it of this.items) {
      if (!it.on) continue;
      // blink in the last few seconds
      if (it.life < 4 && Math.sin(this.time * 18) < 0) continue;
      it.t += dt;
      _e.set(it.t * 0.7, it.t * 2, 0);
      _q.setFromEuler(_e);
      _p.set(it.x, it.y + (it.vy === 0 ? Math.sin(it.t * 3) * 0.12 : 0), it.z);
      _s.setScalar(1 + Math.sin(it.t * 6) * 0.08);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n, _m);
      this.line.setMatrixAt(n, _m);
      _c.setHex(PICKUP_INFO[it.type].color).multiplyScalar(1.7);
      this.mesh.instanceColor.setXYZ(n, _c.r, _c.g, _c.b);
      n++;
    }
    this.mesh.count = this.line.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.line.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}
