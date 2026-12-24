// Enemy director: keeps a few groups of district-appropriate enemies around the hero,
// on the streets just out of sight (snipers on rooftops, drones in the air), and
// takes away the ones that are knocked out or left far behind. Enemies are pooled per
// type so nothing is allocated once the pools are warm.
import { Vector3, Frustum, Matrix4, Sphere } from 'three';
import { Enemy } from './enemy.js';
import { Crowd } from './crowd.js';
import { KINDS, GROUPS, ELITES } from './kinds.js';
import { progress } from '../../game/progress.js';
import { DISTRICTS, districtAt, BLOCK, CITY_HALF, SEA_EDGE, PLACES } from '../../world/map.js';

const TL = 19; // numbers per enemy in a snapshot
const KIND_IDS = Object.keys(KINDS);
const _frustum = new Frustum();
const _pm = new Matrix4();
const _sphere = new Sphere();
const _probe = new Vector3();
const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };

const CAPS = { low: 8, medium: 12, high: 16 };
const SAFE_R = 60; // no spawns right on top of the start point
const DRAW_DIST = 150;
const SPECIAL = ['medic', 'bomber', 'ninja', 'captain'];
const _noCam = { x: 0, z: 0 };

export class EnemyDirector {
  /**
   * @param {object} o { scene, combat, world, isCity, tier }
   */
  constructor({ scene, combat, world, isCity, tier = 'high', crowd }) {
    this.scene = scene;
    this.combat = combat;
    combat.director = this; // captains and medics look for their friends here
    this.elites = 1; // 0 = no elites (multiplayer duels, tests)
    this.world = world;
    this.isCity = isCity;
    this.crowd = crowd || new Crowd(scene);
    this.active = [];
    this.pools = {};
    this.cap = CAPS[tier] ?? 12;
    this.spawnT = 2;
    this.enabled = isCity; // ambient spawning (the test arena spawns on demand)
    this.groupsLive = 0;
    this.forced = null; // debug: only this kind
    this._mix = [];
    this._groups = []; // reusable group records
    this.night = false; // set by the session from the day/night cycle
    this.threat = 0; // 0..5, set by the session: more chaos = more, tougher enemies
    // co-op host: every player's position (enemies spawn around all of them) and a
    // bigger cap for more players
    this.anchors = null;
    this.capMul = 1;
  }

  setTier(tier) {
    this.cap = CAPS[tier] ?? 12;
  }

  _get(kind) {
    const pool = this.pools[kind] || (this.pools[kind] = []);
    return pool.pop() || new Enemy(kind);
  }

  _group() {
    for (const g of this._groups) if (g.n === 0) return g;
    const g = { aggro: false, n: 0 };
    this._groups.push(g);
    return g;
  }

  /**
   * Spawn a group of `kinds` around (x, z). Returns how many were placed.
   * Events pass `out` (collects the enemies), `force` (ignore the cap) and `maxY`
   * (ground probe height: rooftops).
   */
  spawnGroup(kinds, x, z, heading = 0, out = null, force = false, maxY = 3, group = null) {
    // multiplayer guest: only the host makes enemies. One made here would hurt this player
    // while nobody else could see it.
    if (this.combat.net && !this.combat.net.isHost) return 0;
    const g = group || this._group();
    if (!group) g.aggro = false;
    // one of them may be an elite: more often as the threat and your level rise
    const lvl = progress.level;
    const elite = Math.random() < (lvl < 3 ? 0 : 0.05 + Math.min(0.1, lvl * 0.005) + this.threat * 0.05) * this.elites ? (Math.random() * kinds.length) | 0 : -1;
    let placed = 0;
    const hpMul = 1 + this.threat * 0.12;
    for (let i = 0; i < kinds.length; i++) {
      if (!force && this.active.length >= this.cap + 4) break;
      if (this.active.length >= 40) break;
      const kind = kinds[i];
      const k = KINDS[kind];
      const a = (i / kinds.length) * Math.PI * 2 + Math.random() * 0.6;
      const r = kinds.length > 1 ? 1.8 + Math.random() * 1.2 : 0;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const gy = this.world.groundHeight(px, pz, 0.3, k.ai === 'sniper' ? 400 : maxY);
      if (!k.flying && k.ai !== 'sniper' && this._blocked(px, gy, pz)) continue;
      const e = this._get(kind);
      e.maxHp = Math.round(k.hp * hpMul);
      e.spawn(px, gy, pz, heading + (Math.random() - 0.5) * 2, g);
      e.event = out !== null;
      if (i === elite) e.setElite(1 + ((Math.random() * (ELITES.length - 1)) | 0));
      if (out) out.push(e);
      g.n++;
      this.combat.add(e);
      this.active.push(e);
      placed++;
    }
    return placed;
  }

  /** Multiplayer guest: a copy of one of the host's enemies (no AI; the net code moves it). */
  spawnGhost(kindId, x, y, z, heading, seed, elite = 0) {
    if (!KINDS[kindId]) return null;
    const e = this._get(kindId);
    e.spawn(x, y, z, heading, null);
    e.position.y = y;
    e.home.y = y;
    e.setPalette(seed);
    if (elite && ELITES[elite]) e.setElite(elite);
    e.ghost = true;
    e.event = false;
    this.active.push(e);
    this.combat.add(e);
    return e;
  }

  _blocked(x, y, z) {
    _probe.set(x, y, z);
    return this.world.pushOut(_probe, 0.5, 1.8, 0.6, _push);
  }

  /** Remove everything (session reset / leaving the city). */
  clear() {
    for (let i = this.active.length - 1; i >= 0; i--) this._release(i);
    this.spawnT = 2;
  }

  _release(i) {
    const e = this.active[i];
    if (e.token) {
      this.combat.releaseToken(e.token);
      e.token = null;
    }
    if (e.beam) {
      this.combat.fx.endBeam(e.beam);
      e.beam = null;
    }
    if (e.group) e.group.n--;
    this.combat.remove(e);
    this.active[i] = this.active[this.active.length - 1];
    this.active.pop();
    e.ghost = false;
    e.netId = 0;
    this.pools[e.kindId].push(e);
  }

  /** Simulation step (after combat.step moved everyone). */
  update(dt, hero, camForward) {
    const hp = hero.ctrl.pos;
    const an = this.anchors;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      if (e.ghost) {
        if (e.gone) this._release(i); // the net code says when guests' copies go
        continue;
      }
      let d2 = (e.position.x - hp.x) ** 2 + (e.position.z - hp.z) ** 2;
      if (an) for (let k = 0; k < an.length; k++) d2 = Math.min(d2, (e.position.x - an[k].x) ** 2 + (e.position.z - an[k].z) ** 2);
      const far = d2 > 170 * 170;
      if (e.gone || (far && !e.aggro && !e.event) || e.position.y < -40) this._release(i);
    }
    if (!this.enabled) return;
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = (2.5 + Math.random() * 2) / (1 + this.threat * 0.2);
    if (this.active.length >= Math.round(this.cap * this.capMul) + Math.round(this.threat)) return;
    // co-op: take turns spawning around each player (other players' cameras unknown)
    if (an && an.length) {
      // whoever has the fewest around them is next, and nobody gets more than their share
      let to = hero.ko > 0 ? null : hp, least = to ? this._crowding(hp, hp, an) : 1;
      for (let k = 0; k < an.length; k++) {
        const c = this._crowding(an[k], hp, an);
        if (c < least) { least = c; to = an[k]; }
      }
      if (to && least < 1) this._spawnAround(to, to === hp ? camForward : _noCam);
      return;
    }
    if (hero.ko > 0) return;
    this._spawnAround(hp, camForward);
  }

  /** Co-op: how full it is around a player (1 = a full share; players together share a bigger one). */
  _crowding(p, host, others) {
    const R2 = 110 * 110;
    let n = 0, mates = -1;
    for (let i = 0; i < this.active.length; i++) {
      const q = this.active[i].position;
      if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < R2) n++;
    }
    if ((host.x - p.x) ** 2 + (host.z - p.z) ** 2 < R2) mates++;
    for (let i = 0; i < others.length; i++) if ((others[i].x - p.x) ** 2 + (others[i].z - p.z) ** 2 < R2) mates++;
    // on their own: about two thirds of what a single player faces
    return n / (this.cap * (0.65 + 0.35 * mates) + this.threat);
  }

  _spawnAround(hp, camForward) {
    const did = districtAt(hp.x, hp.z);
    const D = DISTRICTS[did];
    // after dark, different enemies come out (monsters, drones, gangs)
    const table = this.night && D?.nightEnemies && Math.random() < 0.6 ? D.nightEnemies : D?.enemies;
    if (!table || !table.length) return;
    let entry = this.forced || table[(Math.random() * table.length) | 0];
    // high threat: the heavies come out
    if (!this.forced && Math.random() < this.threat * 0.09) entry = Math.random() < 0.6 ? 'brute' : 'gunner';
    let recipe = GROUPS[entry] || [entry];
    // specialists join in as things heat up
    if (!this.forced && entry !== 'sniper' && entry !== 'drone' && progress.level >= 2 && Math.random() < 0.12 + this.threat * 0.11) {
      this._mix.length = 0;
      for (const q of recipe) this._mix.push(q);
      this._mix.push(SPECIAL[(Math.random() * SPECIAL.length) | 0]);
      recipe = this._mix;
    }
    const k = KINDS[recipe[0]];
    // try a few spots: on a road line 45-85 m away, preferably behind or beside the camera
    for (let tries = 0; tries < 8; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 45 + Math.random() * 40;
      let x = hp.x + Math.cos(ang) * dist, z = hp.z + Math.sin(ang) * dist;
      const cdot = (Math.cos(ang) * camForward.x + Math.sin(ang) * camForward.z);
      if (cdot > 0.5 && tries < 5) continue; // straight ahead: you'd see them pop in
      if (k.ai === 'sniper') {
        // a rooftop near that point
        const gy = this.world.groundHeight(x, z, 0.4, 300);
        if (gy < 8 || gy > 70) continue;
        if (Math.abs(this.world.groundHeight(x + 1.2, z, 0.2, 300) - gy) > 0.3) continue;
        if (Math.abs(this.world.groundHeight(x, z + 1.2, 0.2, 300) - gy) > 0.3) continue;
      } else {
        // snap onto the nearest road centre-line
        if (Math.random() < 0.5) x = Math.round((x + CITY_HALF) / BLOCK) * BLOCK - CITY_HALF + (Math.random() - 0.5) * 6;
        else z = Math.round((z + CITY_HALF) / BLOCK) * BLOCK - CITY_HALF + (Math.random() - 0.5) * 6;
      }
      if (x < SEA_EDGE + 6 || Math.abs(x) > CITY_HALF - 10 || Math.abs(z) > CITY_HALF - 10) continue;
      if (Math.hypot(x - PLACES.start.x, z - PLACES.start.z) < SAFE_R) continue;
      if (districtAt(x, z) === 'sea') continue;
      if (this.spawnGroup(recipe, x, z, Math.atan2(hp.x - x, -(hp.z - z))) > 0) return;
    }
  }

  // ------------------------------------------------------------------ REWIND (see game/timeline.js)
  get tlSize() { return TL; }
  get tlMax() { return 40; }

  tlSave(a, o) {
    let n = 0;
    for (let i = 0; i < this.active.length && n < 40; i++) {
      const e = this.active[i], p = e.position;
      if (e.ghost || e.gone) continue; // guests' copies follow the host's
      a[o] = e.uid; a[o + 1] = p.x; a[o + 2] = p.y; a[o + 3] = p.z; a[o + 4] = e.heading;
      a[o + 5] = e.hp; a[o + 6] = e.alive ? 1 : 0; a[o + 7] = e.koT; a[o + 8] = e.tilt; a[o + 9] = e.body.rotation.x;
      a[o + 10] = e.walk; a[o + 11] = e.moveAmt; a[o + 12] = KIND_IDS.indexOf(e.kindId); a[o + 13] = e.elite; a[o + 14] = e.maxHp;
      a[o + 15] = e.palSeed; a[o + 16] = e.event ? 1 : 0; a[o + 17] = e.grounded ? 1 : 0; a[o + 18] = e.aggro ? 1 : 0;
      o += TL;
      n++;
    }
    return n;
  }

  /** Move everyone the fraction k of the way back to this snapshot (fin: all the way). */
  tlLoad(a, o0, n, k, fin, inv) {
    if (this.combat.net && !this.combat.net.isHost) return;
    if (fin) {
      // not here yet at that time: gone again (but never the ones an event or mission is counting)
      for (let i = this.active.length - 1; i >= 0; i--) {
        const e = this.active[i];
        if (e.ghost || e.event || e.gripped) continue;
        let had = false;
        for (let j = 0, o = o0; j < n && !had; j++, o += TL) had = a[o] === e.uid;
        if (!had) this._release(i);
      }
    }
    for (let j = 0, o = o0; j < n; j++, o += TL) {
      let e = null;
      for (let i = 0; i < this.active.length && !e; i++) if (this.active[i].uid === a[o]) e = this.active[i];
      if (!e) {
        // it had already been cleared away: bring it back
        if (!fin || a[o + 16] || this.active.length >= 40) continue;
        e = this._get(KIND_IDS[a[o + 12]]);
        const g = this._group();
        g.aggro = false;
        g.n++;
        e.maxHp = a[o + 14];
        e.spawn(a[o + 1], a[o + 2], a[o + 3], a[o + 4], g);
        e.setPalette(a[o + 15]);
        if (a[o + 13]) e.setElite(a[o + 13]);
        e.maxHp = a[o + 14];
        e.uid = a[o];
        e.event = false;
        e.echo = true;
        e.position.set(a[o + 1], a[o + 2], a[o + 3]);
        e.alive = a[o + 6] === 1;
        this.combat.add(e);
        this.active.push(e);
        k = 1;
      } else if (e.gripped || (!e.alive && e.event)) continue;
      const p = e.position;
      const dx = a[o + 1] - p.x, dy = a[o + 2] - p.y, dz = a[o + 3] - p.z;
      p.x += dx * k; p.y += dy * k; p.z += dz * k;
      let dh = (a[o + 4] - e.heading) % (Math.PI * 2);
      if (dh > Math.PI) dh -= Math.PI * 2;
      else if (dh < -Math.PI) dh += Math.PI * 2;
      e.heading += dh * k;
      e.tilt += (a[o + 8] - e.tilt) * k;
      e.body.rotation.x += (a[o + 9] - e.body.rotation.x) * k;
      e.walk += (a[o + 10] - e.walk) * k;
      e.moveAmt += (a[o + 11] - e.moveAmt) * k;
      e.object.rotation.y = -e.heading;
      if (!fin) continue;
      e.hp = a[o + 5];
      e.grounded = a[o + 17] === 1;
      if (a[o + 6] && !e.alive) e.unKO();
      else if (!a[o + 6]) { e.alive = false; e.koT = a[o + 7]; }
      if (e.alive) e._endAction();
      e.stun = e.trapT = e.pullT = e.flinch = 0;
      // carry on moving the way it was going, if it was in the air
      if (e.grounded) e.vel.set(0, 0, 0);
      else e.vel.set(-dx * k * inv, -dy * k * inv, -dz * k * inv).clampLength(0, 25);
    }
  }

  /** Render: pose every visible enemy and fill the instanced batches. */
  render(dt, camera) {
    camera.updateMatrixWorld();
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    const cp = camera.position;
    const crowd = this.crowd;
    for (let i = 0; i < this.active.length; i++) {
      const e = this.active[i];
      const p = e.position;
      const dx = p.x - cp.x, dz = p.z - cp.z;
      if (dx * dx + dz * dz > DRAW_DIST * DRAW_DIST) continue;
      _sphere.center.set(p.x, p.y + e.height * 0.5, p.z);
      _sphere.radius = 1.6 * e.kind.scale * e.sizeMul;
      if (!_frustum.intersectsSphere(_sphere)) continue;
      e.pose(dt);
      e.object.updateMatrixWorld(true);
      const parts = e.parts;
      for (let j = 0; j < parts.length; j++) {
        const pr = parts[j];
        if (!pr[0].visible) continue;
        crowd.batches[pr[1]].push(pr[0].matrixWorld, pr[2] || e);
      }
    }
  }
}
