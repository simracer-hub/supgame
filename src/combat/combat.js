// Combat: every hit in the game goes through here.
// - Hit shapes: sphere (punches, blasts), cone (sprays, breath), ray (lasers),
//   projectile spheres (called by Effects) and lingering zones (clouds, bubbles).
// - Forgiving radii, short hit-stop (40-80 ms), knockback + tumble, status effects,
//   combo counter, ultimate charge, POW pops and damage numbers.
// - Soft auto-aim: bestTarget() finds the target nearest the aim direction.
// Allocation-free in the loop: fixed pools, module scratch vectors.
import { sfx } from '../audio/audio.js';
import {
  InstancedMesh, PlaneGeometry, MeshBasicMaterial, Object3D, Color, Vector3, DynamicDrawUsage,
  InstancedBufferAttribute, MeshToonMaterial, Mesh, SphereGeometry,
} from 'three';
import { Popups } from '../ui/popups.js';

const MAX_BARS = 48;
const TICK = 0.16; // continuous damage (held beams, clouds) hits each target at most this often
const POW_WORDS = ['POW!', 'BAM!', 'WHAM!', 'THWACK!', 'KAPOW!', 'BOOM!', 'ZAP!', 'SMASH!'];
const _o = new Object3D();
const _c = new Color();
const _v = new Vector3();
const _right = new Vector3();
const NO_OPTS = Object.freeze({});

export class Combat {
  constructor(scene, fx, world) {
    this.scene = scene;
    this.fx = fx;
    this.world = world;
    fx.combat = this;
    this.targets = [];
    this.time = 0;
    this.hitstop = 0;
    this.combo = 0;
    this.comboT = 0;
    this.bestCombo = 0;
    this.frozen = false; // Eclipse's TIME FREEZE
    this.player = null; // the local hero (ultimate charge, combo)
    this.hero = null;
    this.kos = 0;
    this.dmgMul = 1;
    this.net = null; // multiplayer: hits on shared enemies / other players go through here
    this.heroes = null; // multiplayer host: every hero enemy shots can hit
    this.flashMat = new MeshToonMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9 });
    this.popups = new Popups();
    // a speck far below the world so the flash shader compiles during warm-up
    const speck = new Mesh(new SphereGeometry(0.01, 4, 3), this.flashMat);
    speck.position.set(0, -500, 0);
    speck.frustumCulled = true;
    scene.add(speck);
    this.onCombo = null; // (n) => HUD
    this.onHit = null; // (target, damage) every solid hit the hero lands
    // attack tokens: how many enemies may attack at once (keeps crowds fair)
    this.tokens = { melee: 2, ranged: 3 };
    this.areaListeners = []; // objects with area(x, y, z, r, dmg, opts)
    this.onKO = null; // (target) => cheering crowds
    this.blocks = 0;
    // ---- zones: lingering clouds / bubbles ----
    this.zones = [];
    for (let i = 0; i < 24; i++) this.zones.push({ active: false, x: 0, y: 0, z: 0, r: 0, life: 0, k: 0, dmg: 0, every: 0.25, opts: NO_OPTS });
    // ---- health bars: two instanced quads for every target (2 draw calls) ----
    const g = new PlaneGeometry(1, 1);
    const mk = (color, order) => {
      const m = new InstancedMesh(g, new MeshBasicMaterial({ color, toneMapped: false, fog: false, depthWrite: false }), MAX_BARS);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.renderOrder = order;
      m.count = 0;
      scene.add(m);
      return m;
    };
    this.barBg = mk(0x15131c, 10);
    this.barFg = mk(0xffffff, 11);
    this.barFg.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX_BARS * 3), 3);
    this.barFg.instanceColor.setUsage(DynamicDrawUsage);
  }

  add(t) {
    this.targets.push(t);
    if (!t.crowdDrawn) this.scene.add(t.object); // crowd enemies are drawn by instancing
    return t;
  }

  remove(t) {
    const i = this.targets.indexOf(t);
    if (i >= 0) this.targets.splice(i, 1);
    t.object.removeFromParent();
  }

  clear() {
    while (this.targets.length) this.remove(this.targets[this.targets.length - 1]);
    for (const z of this.zones) z.active = false;
    this.popups.clear();
    this.tokens.melee = 2;
    this.tokens.ranged = 3;
    this.combo = 0;
    this.hitstop = 0;
    this.frozen = false;
  }

  // ------------------------------------------------------------------ hit shapes
  /** Everything within r of a point. Returns how many were hit. */
  hitSphere(x, y, z, r, dmg, o = NO_OPTS) {
    this.area(x, y, z, r, dmg, o);
    let n = 0;
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive && !o.hitDowned) continue;
      const p = t.position;
      // vertical capsule: closest point on the target's centre line
      const cy = Math.max(p.y + t.radius, Math.min(p.y + t.height - t.radius, y));
      const dx = p.x - x, dy = cy - y, dz = p.z - z;
      const R = r + t.radius;
      if (dx * dx + dy * dy + dz * dz > R * R) continue;
      if (this.damage(t, o.netMax !== undefined && t.netPlayer ? Math.min(dmg, o.netMax) : dmg, o, x, z)) n++; // (netMax: the most it does to another player)
    }
    return n;
  }

  /** Cone from o along a unit dir (sprays, breath). */
  hitCone(ox, oy, oz, dx, dy, dz, range, cosHalf, dmg, o = NO_OPTS) {
    const hr = range * 0.5;
    this.area(ox + dx * hr, oy + dy * hr, oz + dz * hr, hr, dmg, o);
    let n = 0;
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive) continue;
      const p = t.position;
      const tx = p.x - ox, ty = p.y + t.height * 0.5 - oy, tz = p.z - oz;
      const d = Math.hypot(tx, ty, tz);
      if (d > range + t.radius) continue;
      if (d > t.radius + 0.5 && (tx * dx + ty * dy + tz * dz) / d < cosHalf) continue;
      if (this.damage(t, dmg, o, ox, oz)) n++;
    }
    return n;
  }

  /**
   * First target along a ray (lasers). Returns its distance (or max) and leaves the
   * target in this.rayTarget. width = beam radius (added to the target's).
   */
  rayTest(ox, oy, oz, dx, dy, dz, max, width = 0) {
    let best = max;
    this.rayTarget = null;
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive) continue;
      const p = t.position;
      const cx = p.x - ox, cy = p.y + t.height * 0.5 - oy, cz = p.z - oz;
      const along = cx * dx + cy * dy + cz * dz;
      if (along < 0 || along > best + t.radius) continue;
      // distance from the ray to the centre line, allowing for the capsule height
      const px = ox + dx * along - p.x;
      const pz = oz + dz * along - p.z;
      const py = oy + dy * along;
      const yOff = py < p.y ? p.y - py : py > p.y + t.height ? py - (p.y + t.height) : 0;
      const R = t.radius + width + 0.25; // forgiving
      if (px * px + pz * pz + yOff * yOff > R * R) continue;
      const hitAt = Math.max(0, along - t.radius * 0.6);
      if (hitAt < best) {
        best = hitAt;
        this.rayTarget = t;
      }
    }
    return best;
  }

  /** Ray hit with damage; returns the distance the beam reaches. */
  hitRay(ox, oy, oz, dx, dy, dz, max, width, dmg, o = NO_OPTS) {
    const d = this.rayTest(ox, oy, oz, dx, dy, dz, max, width);
    if (this.rayTarget && dmg > 0) this.damage(this.rayTarget, dmg, o, ox, oz);
    this.area(ox + dx * d, oy + dy * d, oz + dz * d, 1 + width, dmg, o);
    return d;
  }

  /** Called by Effects for projectiles that carry damage. true = stop the projectile. */
  projectileHit(p, px, py, pz) {
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive || t === p.lastHit) continue;
      const tp = t.position;
      // segment (previous -> current position) vs the target's capsule
      const sx = p.x - px, sy = p.y - py, sz = p.z - pz;
      const l2 = sx * sx + sy * sy + sz * sz || 1;
      const cx = tp.x - px, cyy = tp.y + t.height * 0.5 - py, cz = tp.z - pz;
      const u = Math.max(0, Math.min(1, (cx * sx + cyy * sy + cz * sz) / l2));
      const qx = px + sx * u, qy = py + sy * u, qz = pz + sz * u;
      const cy = Math.max(tp.y + t.radius, Math.min(tp.y + t.height - t.radius, qy));
      const R = t.radius + p.size + 0.2;
      const dx = qx - tp.x, dy = qy - cy, dz = qz - tp.z;
      if (dx * dx + dy * dy + dz * dz > R * R) continue;
      p.lastHit = t;
      if (p.trap) {
        t.trapT = p.trap;
        t.trapDmg = p.trapDmg || 30;
        t.home.y = t.position.y;
        this.popups.word(t.position.x, t.position.y + t.height, t.position.z, 'TRAPPED!', '#c79bff');
        return true;
      }
      const opts = p.hitOpts || NO_OPTS;
      this.damage(t, p.dmg, opts, qx - p.vx * 0.05, qz - p.vz * 0.05);
      if (!p.pierce) {
        p.x = qx; p.y = qy; p.z = qz;
        return true;
      }
    }
    return false;
  }

  /** Splash damage when a projectile bursts (rocks, missiles, orbs). */
  projectileSplash(p) {
    if (p.splash > 0) this.hitSphere(p.x, p.y, p.z, p.splash, p.splashDmg, p.hitOpts || NO_OPTS);
  }

  /** Lingering area that hits everything inside every `every` seconds. */
  zone(x, y, z, r, life, dmg, opts = NO_OPTS, every = 0.25) {
    let zz = null;
    for (const q of this.zones) if (!q.active) { zz = q; break; }
    if (!zz) zz = this.zones[0];
    zz.active = true;
    zz.x = x; zz.y = y; zz.z = z; zz.r = r; zz.life = life; zz.k = 0; zz.dmg = dmg; zz.opts = opts; zz.every = every;
    return zz;
  }

  // ------------------------------------------------------------------ damage
  /**
   * Apply a hit. o: { kb, up, stun, slow, slowT, dot, dotT, pull: Vector3, pullT, pullForce,
   * glam, tick, pop, hex, mul, noStop, army + shade (a hit by one of Eclipse's soldiers), dot (internal), hitDowned, time (Timepuh's time powers) }. (fx, fz) = where it came from.
   */
  /**
   * @param src  multiplayer host only: the other player whose hit this is (their
   *             damage is final already; no combo, ultimate charge or hit-stop here)
   */
  damage(t, dmg, o, fx, fz, src = null) {
    const time = this.time;
    if (o.time && t.timeProof) { // Timepuh's time powers do nothing to Eclipse
      if (time - t.proofAt > 1.5 || time < t.proofAt) {
        t.proofAt = time;
        this.popups.word(t.position.x, t.position.y + t.height + 0.5, t.position.z, 'NO EFFECT!', '#c9a4ff');
      }
      return false;
    }
    // multiplayer: an enemy that lives on the host, or another player
    const net = !src && this.net && (t.ghost || t.netPlayer) ? this.net : null;
    const mine = !src && !o.army; // the hero's own blow: combo, hit-stop, ultimate charge
    if (o.tick) {
      if (time - t.tickAt < TICK) return false;
      t.tickAt = time;
    }
    const p = t.position;
    // ---- status effects (also for zero-damage hits like the slow-mo bubble) ----
    if (o.slow) {
      t.slowMul = Math.min(t.slowT > 0 ? t.slowMul : 1, o.slow);
      t.slowT = Math.max(t.slowT, o.slowT ?? 2);
    }
    if (o.stun) t.stun = Math.max(t.stun, o.stun);
    if (o.dotT) {
      t.dotT = Math.max(t.dotT, o.dotT);
      t.dotDps = Math.max(t.dotT > 0 ? t.dotDps : 0, o.dotDps ?? 6);
    }
    if (o.pull) {
      t.pull.copy(o.pull);
      t.pullT = Math.max(t.pullT, o.pullT ?? 0.3);
      t.pullForce = o.pullForce ?? 40;
    }
    if (o.glam && t.alive) {
      if (t.glamT <= 0) this.popups.word(p.x, p.y + t.height + 0.6, p.z, '10/10!', '#ff5fb0', true);
      t.glamT = Math.max(t.glamT, o.glam);
    }
    if (dmg <= 0 || !t.alive) return true;
    if (net && !net.canHit(t)) return false;
    let mul = 1;
    if (!src) {
      if (t.glamT > 0) mul *= 1.5; // glammed-up enemies take extra damage
      if (o.mul) mul *= o.mul;
      mul *= this.dmgMul; // hero upgrades + power boost pickup
    }
    const sent = dmg * mul;

    // ---- shields (brutes block from the front; heavy hits break the guard) ----
    if (t.guard) {
      const g = t.guard(dmg, o, fx, fz);
      if (g === 0) {
        if (!o.tick || Math.random() < 0.2) {
          this.popups.word(p.x, p.y + t.height + 0.3, p.z, t.guardWord || 'BLOCK!', '#9ad8ff');
          this.fx.burst(p.x, p.y + t.height * 0.55, p.z, 6, 5, 0.2, 0.1, 0x9ad8ff);
          if (!o.tick) this.hitstop = Math.max(this.hitstop, 0.03);
        }
        this.blocks++;
        if (!o.tick) sfx('block', p.x, p.y + 1, p.z);
        return true;
      }
      if (g < 0) this.popups.word(p.x, p.y + t.height + 0.8, p.z, 'GUARD BREAK!', '#ffd23f', true);
      else dmg *= g;
    }

    // ---- damage ----
    dmg *= mul;
    if (o.shade) o.shade.earned(Math.min(dmg, t.hp) / t.maxHp);
    if (net) {
      // the host decides (and blocks again if the shield was up over there)
      net.hit(t, sent, o, fx, fz);
      if (t.ghost) t.hitByMe = time;
    } else {
      t.hp -= dmg;
      t.lastAttacker = src || this.hero;
    }
    // flash white
    if (t.flashT <= 0) for (let i = 0; i < t.meshes.length; i++) t.meshes[i].material = this.flashMat;
    t.flashT = 0.07;
    // knockback away from the source (stronger for big hits, weaker for heavy targets)
    if (!o.dot && !net) {
      let dx = p.x - fx, dz = p.z - fz;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d; dz /= d;
      const kb = (o.kb ?? (o.tick ? 0.6 : 2 + dmg * 0.12)) / t.weight;
      const up = (o.up ?? (dmg >= 25 ? 4 : o.tick ? 0 : 1.2)) / t.weight;
      t.vel.x += dx * kb;
      t.vel.z += dz * kb;
      if (up > 0) {
        t.vel.y = Math.max(t.vel.y, up);
        t.grounded = false;
        if (up > 3) t.spinV = -6 - up;
      }
      if (!o.tick) t.flinch = 0.3;
      // hit-stop: a tiny freeze sells the impact (not for continuous damage)
      if (!o.tick && !o.noStop && mine) this.hitstop = Math.max(this.hitstop, o.quick ? 0.017 : Math.min(0.08, 0.04 + dmg * 0.0012)); // (a pause on every jab would slow the punches down)
    }
    // ---- feedback ----
    const hy = p.y + t.height + 0.2;
    sfx(dmg >= 25 ? 'hitHeavy' : 'hit', p.x, p.y + 1, p.z, o.tick ? 0.3 : o.dot ? 0.2 : 1);
    if (!o.tick || Math.random() < 0.5) this.popups.number(p.x, hy, p.z, dmg, o.dot ? '#9dff6a' : dmg >= 30 ? '#ffd23f' : '#ffffff');
    if (net && !o.tick && mine) this.hitstop = Math.max(this.hitstop, o.quick ? 0.017 : 0.04);
    if (!o.tick && !o.dot && mine) {
      this.combo++;
      this.comboT = 2.5;
      if (this.combo > this.bestCombo) this.bestCombo = this.combo;
      this.onCombo?.(this.combo);
      this.onHit?.(t, dmg);
      if (o.pop || dmg >= 22 || this.combo % 5 === 0) {
        this.popups.word(p.x, hy + 0.4, p.z, o.pop || POW_WORDS[(Math.random() * POW_WORDS.length) | 0], '#ffd23f', true);
      }
    }
    if (mine) this.player?.chargeUlt(dmg * 0.0045);
    if (net) return true; // knocked out when the host says so
    if (t.hp <= 0) {
      t.hp = 0;
      t.knockOut();
      this.kos++;
      this.onKO?.(t);
      this.popups.word(p.x, hy + 0.7, p.z, 'KO!', '#ff5a3c', true);
      sfx('ko', p.x, p.y + 1, p.z);
      if (o.up === undefined) {
        t.vel.y = Math.max(t.vel.y, 5);
        t.grounded = false;
        t.spinV = -8;
      }
    }
    return true;
  }

  // ------------------------------------------------------------------ world hooks
  /** Tell the street (props, cars, people) about an attack landing around (x, y, z). */
  area(x, y, z, r, dmg, o = NO_OPTS) {
    const ls = this.areaListeners;
    for (let i = 0; i < ls.length; i++) ls[i].area(x, y, z, r, dmg, o);
  }

  // ------------------------------------------------------------------ enemy attacks
  takeToken(type) {
    if (this.tokens[type] <= 0) return false;
    this.tokens[type]--;
    return true;
  }

  releaseToken(type) {
    this.tokens[type]++;
  }

  /** Enemy shot vs the hero's capsule (segment from the previous position). */
  enemyProjectileHit(p, px, py, pz) {
    const hs = this.heroes;
    if (!hs) return this._projHero(this.hero, p, px, py, pz);
    for (let i = 0; i < hs.length; i++) if (this._projHero(hs[i], p, px, py, pz)) return true;
    return false;
  }

  _projHero(h, p, px, py, pz) {
    if (!h || h.ko > 0) return false;
    const hp = h.ctrl.pos;
    const sx = p.x - px, sy = p.y - py, sz = p.z - pz;
    const l2 = sx * sx + sy * sy + sz * sz || 1;
    const top = h.eyeHeight + 0.1;
    const cx = hp.x - px, cyy = hp.y + top * 0.5 - py, cz = hp.z - pz;
    const u = Math.max(0, Math.min(1, (cx * sx + cyy * sy + cz * sz) / l2));
    const qx = px + sx * u, qy = py + sy * u, qz = pz + sz * u;
    const r = h.giant || h.big ? 6 : 0.45;
    const cy = Math.max(hp.y + r, Math.min(hp.y + top - r, qy));
    const R = r + p.size;
    const dx = qx - hp.x, dy = qy - cy, dz = qz - hp.z;
    if (dx * dx + dy * dy + dz * dz > R * R) return false;
    p.x = qx; p.y = qy; p.z = qz;
    h.takeDamage(p.edmg, qx - p.vx * 0.1, qz - p.vz * 0.1, 3, null, 'shot' + p.hex);
    p.edmg = 0;
    return true;
  }

  /** Crates and other lobbed things splash the hero when they land nearby. */
  enemySplash(p) {
    const hs = this.heroes;
    if (!hs) return this._splashHero(this.hero, p);
    for (let i = 0; i < hs.length; i++) this._splashHero(hs[i], p);
  }

  _splashHero(h, p) {
    if (!h || h.ko > 0 || p.edmg <= 0) return;
    const hp = h.ctrl.pos;
    const dx = hp.x - p.x, dy = hp.y + 0.8 - p.y, dz = hp.z - p.z;
    if (dx * dx + dy * dy + dz * dz < p.esplash * p.esplash) h.takeDamage(p.edmg, p.x, p.z, 6, null, 'splash' + (p.hex ?? ''));
  }

  // ------------------------------------------------------------------ queries
  /** Living target nearest the aim direction within the cone (soft auto-aim). */
  bestTarget(ox, oy, oz, dx, dy, dz, range, cosHalf) {
    let best = null;
    let bestScore = -1e9;
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.alive || t.unseen) continue;
      const p = t.position;
      const tx = p.x - ox, ty = p.y + t.lockHeight - oy, tz = p.z - oz;
      const d = Math.hypot(tx, ty, tz);
      if (d > range || d < 0.5) continue;
      const dot = (tx * dx + ty * dy + tz * dz) / d;
      if (dot < cosHalf) continue;
      const score = dot * 2 - d / range; // prefer straight ahead, then nearer
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ per frame
  /** Simulation step (fixed 60 Hz). */
  step(dt, ctx) {
    this.time += dt;
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) {
        this.combo = 0;
        this.onCombo?.(0);
      }
    }
    ctx.combat = this;
    ctx.frozen = this.frozen;
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) ts[i].update(dt, ctx);
    // keep standing targets from overlapping each other
    for (let i = 0; i < ts.length; i++) {
      const a = ts[i];
      if (!a.alive || !a.grounded) continue;
      for (let j = i + 1; j < ts.length; j++) {
        const b = ts[j];
        if (!b.alive || !b.grounded) continue;
        const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z;
        const R = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= R * R || d2 < 1e-6 || Math.abs(a.position.y - b.position.y) > 1.5) continue;
        const d = Math.sqrt(d2);
        const push = (R - d) * 0.5;
        a.position.x -= (dx / d) * push; a.position.z -= (dz / d) * push;
        b.position.x += (dx / d) * push; b.position.z += (dz / d) * push;
      }
    }
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (!z.active) continue;
      z.life -= dt;
      if (z.life <= 0) {
        z.active = false;
        continue;
      }
      z.k -= dt;
      if (z.k <= 0) {
        z.k = z.every;
        this.hitSphere(z.x, z.y, z.z, z.r, z.dmg, z.opts);
      }
    }
  }

  /** Render-rate: health bars face the camera, pops follow their world points. */
  render(dt, camera, width, height) {
    const ts = this.targets;
    _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const cp = camera.position;
    let n = 0;
    for (let i = 0; i < ts.length && n < MAX_BARS; i++) {
      const t = ts[i];
      if (!t.alive || t.unseen || t.hp >= t.maxHp) continue;
      const p = t.position;
      const dx = p.x - cp.x, dz = p.z - cp.z;
      if (dx * dx + dz * dz > 45 * 45) continue;
      const frac = t.hp / t.maxHp;
      const w = 1.3;
      const y = p.y + t.height + 0.35;
      _o.quaternion.copy(camera.quaternion);
      _o.position.set(p.x, y, p.z);
      _o.scale.set(w + 0.08, 0.2, 1);
      _o.updateMatrix();
      this.barBg.setMatrixAt(n, _o.matrix);
      const off = -(1 - frac) * w * 0.5;
      _o.position.set(p.x + _right.x * off, y + _right.y * off, p.z + _right.z * off);
      _o.scale.set(Math.max(0.001, w * frac), 0.12, 1);
      _o.updateMatrix();
      // nudge the fill towards the camera so it never z-fights the backing
      _v.set(cp.x - _o.position.x, cp.y - _o.position.y, cp.z - _o.position.z).normalize();
      _o.position.addScaledVector(_v, 0.02);
      _o.updateMatrix();
      this.barFg.setMatrixAt(n, _o.matrix);
      _c.setHex(t.glamT > 0 ? 0xff5fb0 : frac > 0.5 ? 0x5cdc4a : frac > 0.25 ? 0xffc533 : 0xff4a3a);
      this.barFg.setColorAt(n, _c);
      n++;
    }
    this.barBg.count = this.barFg.count = n;
    if (n) {
      this.barBg.instanceMatrix.needsUpdate = true;
      this.barFg.instanceMatrix.needsUpdate = true;
      this.barFg.instanceColor.needsUpdate = true;
    }
    this.popups.update(dt, camera, width, height);
  }

  /** Warm the bar shaders during loading. */
  warm() {
    _o.position.set(0, -50, 0);
    _o.scale.set(1, 1, 1);
    _o.updateMatrix();
    this.barBg.setMatrixAt(0, _o.matrix);
    this.barFg.setMatrixAt(0, _o.matrix);
    this.barBg.count = this.barFg.count = 1;
  }
}
