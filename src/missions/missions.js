// Story missions: the next mission waits at a glowing "!" marker in the world. Walk
// into it for a comic briefing; start it, or carry on exploring. A mission is a list
// of steps (go here, fight waves, smash things, storm the Sky Fortress, beat the boss)
// shown in the objective panel with an on-screen waypoint. Bosses get a short
// cinematic intro with speech bubbles; beating one finishes the arc.
//
// While a mission runs, random events pause and the ambient enemy spawner rests, so
// the mission's own enemies are the only ones around.
//
// Allocation: step records are made when a mission starts; per-frame work only touches
// preallocated objects.
import {
  Group, Mesh, CylinderGeometry, SphereGeometry, BoxGeometry, MeshBasicMaterial, AdditiveBlending, DoubleSide,
  Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace, InstancedMesh, Object3D, Vector3, Sphere,
} from 'three';
import { ARCS, storyState } from './story.js';
import { BossKit, BOSS_CLASSES, BOSS_DEFS } from './bosses.js';
import { FORT } from '../world/skyFortress.js';
import { Target } from '../combat/target.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon, outline, glow } from '../renderer/materials.js';
import { PROJ_ORB, END_SPARKS } from '../fx/effects.js';
import { Speech, showBriefing } from '../ui/speech.js';
import { input, releaseAllButtons } from '../input/inputState.js';
import { MODE_AIR } from '../heroes/controller.js';
import { toast } from '../ui/dom.js';
import { feats, track } from '../game/feats.js';
import { emit } from '../core/events.js';
import { dampAngle } from '../core/math.js';

const _p = new Vector3();
const _v = new Vector3();
const _sph = new Sphere();
const _o = new Object3D();
const hexs = (h) => '#' + h.toString(16).padStart(6, '0');

const ABANDON_DIST = 520;
const FIELD_R = 41;

// ------------------------------------------------------------------ fortress turret
class Turret extends Target {
  constructor(i) {
    super();
    this.idx = i;
    this.crowdDrawn = true; // drawn by the turret instanced meshes
    this.prop = true; // GRIP can't lift it
    this.radius = 1.2;
    this.height = 2.4;
    this.lockHeight = 1.8;
    this.weight = 100;
    this.maxHp = this.hp = 140;
    this.koDur = 1e9;
    this.grounded = false;
    this.yaw = 0;
    this.fireT = 1;
    this.active = false;
    this.m = null; // missions (set on add)
  }

  knockOut() {
    super.knockOut();
    this.koT = 1e9;
    const p = this.position;
    this.m.s.fx.burst(p.x, p.y + 1.8, p.z, 30, 10, 0.6, 0.35, 0xff7a1a, true);
    this.m.s.fx.burst(p.x, p.y + 1.8, p.z, 20, 6, 0.9, 0.6, 0x3a3440, false, -2, 3);
    this.m.s.combat.popups.word(p.x, p.y + 3.4, p.z, 'KABOOM!', '#ff7a1a', true);
    this.m._turretsDirty = true;
  }

  update(dt, ctx) {
    if (this.flashT > 0) this.flashT -= dt;
    this.vel.set(0, 0, 0);
    if (ctx.frozen) return;
    const p = this.position;
    if (!this.alive) {
      if (Math.random() < dt * 6) ctx.combat.fx.particle(p.x, p.y + 2, p.z, (Math.random() - 0.5), 3, (Math.random() - 0.5), 1.4, 0.4, 1.3, 0x3a3440, false, 0.4, -1.5);
      return;
    }
    if (!this.active) return;
    const s = this.m.s, hp = s.ctrl.pos;
    const dx = hp.x - p.x, dz = hp.z - p.z, dy = hp.y + 1 - (p.y + 1.9);
    const d = Math.hypot(dx, dz);
    if (d > 60 || s.hero.ko > 0) return;
    const want = Math.atan2(dx, -dz);
    const before = this.yaw;
    this.yaw = dampAngle(this.yaw, want, 3, dt);
    if (Math.abs(this.yaw - before) > 0.002) this.m._turretsDirty = true;
    this.fireT -= dt;
    if (this.fireT > 0) return;
    this.fireT = 2 + Math.random() * 0.8;
    // line of sight (the keep blocks shots)
    const L = Math.hypot(dx, dy, dz) || 1;
    const w = s.arena.world;
    if (w.raycast(p.x, p.y + 1.9, p.z, dx / L, dy / L, dz / L, L, 0, 16) < L - 1) return;
    const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (let i = 0; i < 2; i++) {
      const ox = p.x + fx * 1.3 + Math.cos(this.yaw) * (i ? 0.35 : -0.35), oz = p.z + fz * 1.3 + Math.sin(this.yaw) * (i ? 0.35 : -0.35);
      const tx = hp.x + s.ctrl.vel.x * 0.3, ty = hp.y + 1, tz = hp.z + s.ctrl.vel.z * 0.3;
      _v.set(tx - ox, ty - (p.y + 1.9), tz - oz).normalize().multiplyScalar(24);
      s.fx.projectile(PROJ_ORB, ox, p.y + 1.9, oz, _v.x, _v.y, _v.z, 0.32, 0xff3df0, 3, { edmg: 6, end: END_SPARKS, trail: 1, intensity: 3 });
    }
    s.fx.burst(p.x + fx * 1.3, p.y + 1.9, p.z + fz * 1.3, 6, 3, 0.15, 0.15, 0xff3df0);
  }
}

// ------------------------------------------------------------------ the manager
export class Missions {
  constructor(s) {
    this.s = s;
    this.enabled = s.isCity;
    this.kit = new BossKit(s.scene);
    this.bosses = {};
    this.boss = null;
    this.active = null; // running mission record
    this.cine = null; // { t, dur, kind: 0 intro / 1 defeat, boss }
    this.ride = null; // launch-pad flight
    this._rideRec = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, t: 0, dur: 1, h: 0, heading: 0 };
    this._cineRec = { t: 0, dur: 1, kind: 0, boss: null };
    this.speech = null;
    this.hud = null;
    this.later = false; // "Not now" pressed: wait until the hero walks away from the marker
    this._padMsg = false;
    this._fieldT = 0;
    this._laserHitT = 0;
    this._leashT = 0;
    this._abandonT = 0;
    this._dirWas = true;
    this._hintsShown = 0;
    this.markerPos = new Vector3();
    this.markerOn = false;
    this._markerV = -1;
    this.mx = 0; this.my = 0; this.mz = 0; // objective point (waypoint)
    this.fieldOn = true;
    this._turretsDirty = true;
    this._respawn = { x: 0, y: 0, z: 0, heading: 0 };
    this._mapPt = { x: 0, z: 0 };
    this._briefing = null;
    this._buildMarker();
    this._buildFortressParts();
    this._parseDebug();
  }

  // ------------------------------------------------------------------ scene parts
  _buildMarker() {
    const g = (this.marker = new Group());
    const beamGeo = new CylinderGeometry(1.4, 1.4, 160, 12, 1, true);
    beamGeo.translate(0, 80, 0);
    this.markerMat = new MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.3, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
    this.markerBeam = new Mesh(beamGeo, this.markerMat);
    const ringGeo = new CylinderGeometry(4.2, 4.2, 0.12, 28, 1, true);
    this.markerRing = new Mesh(ringGeo, this.markerMat);
    this.markerRing.position.y = 0.2;
    // comic "!" badge
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#ffd23f';
    x.strokeStyle = '#111018';
    x.lineWidth = 8;
    x.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, r = i % 2 ? 44 : 60;
      x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    x.closePath();
    x.fill();
    x.stroke();
    x.fillStyle = '#111018';
    x.font = 'bold italic 80px "Arial Black", Impact, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('!', 64, 70);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    this.badge = new Sprite(new SpriteMaterial({ map: tex, depthTest: true, fog: false }));
    this.badge.scale.set(3.2, 3.2, 1);
    this.badge.position.y = 5;
    g.add(this.markerBeam, this.markerRing, this.badge);
    g.visible = false;
    this.markerBeam.frustumCulled = false;
    this.s.scene.add(g);
  }

  _buildFortressParts() {
    const s = this.s;
    // force field over the throne room
    this.field = new Mesh(
      new SphereGeometry(FIELD_R, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      new MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
    );
    this.field.position.set(FORT.x, FORT.keepY - 1, FORT.z);
    this.field.visible = this.enabled;
    s.scene.add(this.field);
    // turrets (instanced: base + rotating head)
    const n = FORT.turrets.length;
    const base = new PartBuilder();
    base.add(new CylinderGeometry(1.1, 1.4, 1.2, 10), 0x2a2238, { y: 0.6 });
    base.add(new CylinderGeometry(0.5, 0.6, 0.8, 8), 0x3d2f5c, { y: 1.5 });
    const head = new PartBuilder();
    head.add(new BoxGeometry(1.6, 0.9, 1.6), 0x3d2f5c, {});
    head.add(new BoxGeometry(1.7, 0.18, 1.7), 0xe8b830, { y: 0.5 });
    head.add(new CylinderGeometry(0.16, 0.16, 1.4, 6), 0x14101e, { x: -0.35, z: -1.1, rx: Math.PI / 2 });
    head.add(new CylinderGeometry(0.16, 0.16, 1.4, 6), 0x14101e, { x: 0.35, z: -1.1, rx: Math.PI / 2 });
    head.add(new BoxGeometry(0.5, 0.25, 0.1), 0xff3df0, { y: 0.1, z: -0.82 });
    const mat = toon(0xffffff, { vertexColors: true, instanced: true });
    const bg = base.build(), hg = head.build();
    this.turretBase = new InstancedMesh(bg, mat, n);
    this.turretHead = new InstancedMesh(hg, mat, n);
    this.turretBaseO = new InstancedMesh(bg, outline(0.06, 0x111018, null, true), n);
    this.turretHeadO = new InstancedMesh(hg, outline(0.06, 0x111018, null, true), n);
    this.turretMeshes = [this.turretBase, this.turretHead, this.turretBaseO, this.turretHeadO];
    for (const m of this.turretMeshes) {
      m.visible = false;
      m.frustumCulled = false;
      s.scene.add(m);
    }
    this.turrets = [];
    for (let i = 0; i < n; i++) {
      const t = new Turret(i);
      t.m = this;
      const [x, z] = FORT.turrets[i];
      t.spawnAt(x, FORT.deckY, z, 0);
      t.yaw = Math.atan2(FORT.x - x, -(FORT.z - z));
      this.turrets.push(t);
    }
    this.turretsOn = false;
    // laser sweepers on the east and west deck strips
    this.sweepers = [];
    for (const cx of [-36.5, 36.5]) {
      const m = new Mesh(new BoxGeometry(17, 0.2, 0.2), glow(0xff3df0, 3));
      m.visible = false;
      s.scene.add(m);
      this.sweepers.push({ cx, z: FORT.z, m, ph: cx < 0 ? 0 : Math.PI });
    }
    this.sweepOn = false;
  }

  _parseDebug() {
    const q = new URLSearchParams(location.search);
    const m = q.get('mission');
    if (!m) return;
    const [a, b] = m.split('-').map((v) => parseInt(v, 10) - 1);
    if (!(a >= 0 && a < ARCS.length && b >= 0 && b < ARCS[a].missions.length)) return;
    this._debug = { a, b, step: Math.max(0, (parseInt(q.get('step'), 10) || 1) - 1) };
  }

  // ------------------------------------------------------------------ session hooks
  attachHud(hud) {
    this.hud = hud;
    this.speech = new Speech(hud.el);
    if (this.active) {
      hud.setEvent(this.active.mission.name, 'mission');
      if (this.boss && !this.cine) hud.setBoss(this.boss.def.name, this.boss.def.color);
    }
    if (this._debug && this.enabled) {
      const d = this._debug;
      this._debug = null;
      this.debugStart(d.a, d.b, d.step, true);
    }
  }

  detachHud() {
    this.speech?.destroy();
    this.speech = null;
    this.hud = null;
    this._briefing?.close();
    this._briefing = null;
  }

  /** Session reset: drop the running mission (progress is kept). */
  clear() {
    if (this.active) this._end(0);
    this.cine = null;
    this.ride = null;
    this.later = false;
    this.kit.clear();
    this._setFortressCombat(false);
  }

  get locked() {
    return this.cine !== null || this.ride !== null;
  }

  /** Where a knocked-out hero comes back during a mission (null = normal spawn). */
  respawnPoint() {
    const a = this.active;
    if (!a) return null;
    const r = this._respawn;
    const st = a.step;
    if (st.kind === 'boss' && this.boss) {
      const b = this.boss;
      const hp = this.s.ctrl.pos;
      let ox = hp.x - b.ax, oz = hp.z - b.az;
      const d = Math.hypot(ox, oz) || 1;
      ox /= d; oz /= d;
      r.x = b.ax + ox * b.ar * 0.7;
      r.z = b.az + oz * b.ar * 0.7;
      r.y = b.floorY + 0.5;
      r.heading = Math.atan2(-ox, oz);
      return r;
    }
    if (st.kind === 'fortress' || (a.arcI === 2 && this._onFortress())) {
      r.x = FORT.arrive.x; r.y = FORT.deckY + 0.5; r.z = FORT.arrive.z; r.heading = Math.PI;
      return r;
    }
    if (st.x !== undefined) {
      r.x = st.x + 12; r.z = st.z + 12; r.y = (st.y || 0) + 0.5; r.heading = 0;
      if (r.y < 2) r.y = this.s.arena.world.groundHeight(r.x, r.z, 0.4, 3) + 0.2;
      return r;
    }
    return null;
  }

  /** Point for the map / minimap: the objective, or the next mission's marker. */
  mapPoint() {
    if (this.active) {
      this._mapPt.x = this.mx;
      this._mapPt.z = this.mz;
      return this._mapPt;
    }
    if (!this.markerOn) return null;
    this._mapPt.x = this.markerPos.x;
    this._mapPt.z = this.markerPos.z;
    return this._mapPt;
  }

  /** Text for the map panel. */
  storyLine() {
    if (storyState.done) return 'Story complete: Novaport is saved!';
    const arc = ARCS[storyState.arc];
    const m = arc.missions[storyState.mission];
    if (this.active) return `Now: ${this.active.mission.name}`;
    return `Arc ${storyState.arc + 1}: ${arc.name} · next: ${m.name}`;
  }

  hint(text) {
    if (this._hintsShown > 6) return;
    this._hintsShown++;
    this.speech?.say('TIP', text, '#7fe6ff', null, 3.2);
  }

  bossLine(boss, text) {
    if (!text) return;
    this.speech?.say(boss.def.name, text, boss.def.color, boss.head);
  }

  // ------------------------------------------------------------------ marker
  _updateMarkerPos() {
    if (this._markerV === storyState.v) return;
    this._markerV = storyState.v;
    this.markerOn = this.enabled && !storyState.done;
    if (!this.markerOn) return;
    const arc = ARCS[storyState.arc];
    const m = arc.missions[storyState.mission];
    let x = arc.start.x, z = arc.start.z, y = 0;
    if (storyState.mission > 0) {
      const st = m.steps[0];
      if (st.kind === 'launch') { x = FORT.pad.x + 6; z = FORT.pad.z + 6; }
      else if (st.x !== undefined) { x = st.x; z = st.z; y = st.y || 0; }
    }
    this._clearSpot(x, y, z, _p);
    this.markerPos.copy(_p);
    this.marker.position.copy(this.markerPos);
    this.markerMat.color.setHex(arc.color);
  }

  /** Nearest standable spot to (x, z) that isn't inside a wall (spiral search). */
  _clearSpot(x, y, z, out) {
    const w = this.s.arena.world;
    const push = this._push || (this._push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false });
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4, r = i === 0 ? 0 : 2 + i * 0.6;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const gy = w.groundHeight(px, pz, 0.4, y + 2.5);
      if (gy > y + 2) continue;
      out.set(px, gy, pz);
      if (!w.pushOut(out, 1.2, 1.8, 0.4, push)) {
        out.set(px, gy, pz);
        return out;
      }
    }
    return out.set(x, w.groundHeight(x, z, 0.4, y + 2.5), z);
  }

  _checkMarker() {
    const s = this.s;
    const hp = s.ctrl.pos, mp = this.markerPos;
    const dx = hp.x - mp.x, dz = hp.z - mp.z;
    const d2 = dx * dx + dz * dz;
    if (this.later) {
      if (d2 > 12 * 12) this.later = false;
      return;
    }
    if (d2 < 4.5 * 4.5 && Math.abs(hp.y - mp.y) < 5 && s.hero.ko <= 0 && !this._briefing) this._openBriefing();
  }

  _openBriefing() {
    const s = this.s;
    if (s.paused || !s.active || storyState.done) return;
    s.paused = true;
    s.loop.pause();
    s.touch?.reset();
    releaseAllButtons();
    s.keyboard.exitPointerLock();
    const arcI = storyState.arc, mI = storyState.mission;
    const arc = ARCS[arcI];
    const resume = () => {
      this._briefing = null;
      s.paused = false;
      s.loop.resume();
    };
    this._briefing = showBriefing({
      arc, arcIndex: arcI, mission: arc.missions[mI], missionIndex: mI,
      onStart: () => {
        resume();
        this._start(arcI, mI, 0);
      },
      onLater: () => {
        resume();
        this.later = true;
      },
    });
  }

  /** Tests / ?mission=A-M: start a mission right away (optionally at a later step). */
  debugStart(arcI, mI, stepI = 0, teleport = false) {
    if (this.active) this._end(0);
    storyState.arc = arcI;
    storyState.mission = mI;
    storyState.v++;
    this._updateMarkerPos();
    if (teleport) {
      const m = ARCS[arcI].missions[mI];
      const st = m.steps[Math.min(stepI, m.steps.length - 1)];
      let x = this.markerPos.x, y = this.markerPos.y, z = this.markerPos.z;
      if (st.kind === 'boss' || st.kind === 'goto') {
        x = st.x; z = st.z + (st.kind === 'boss' ? (st.arenaR || 20) * 0.6 : 0); y = st.y || 0;
      } else if (st.kind === 'fortress') {
        x = FORT.arrive.x; z = FORT.arrive.z; y = FORT.deckY;
      }
      const gy = this.s.arena.world.groundHeight(x, z, 0.4, y + 2);
      this.s.ctrl.teleport(x, gy + 0.2, z, Math.PI);
      this.s.cam.snapBehind(this.s.ctrl.pos, Math.PI, this.s.hero.eyeHeight);
    }
    this._start(arcI, mI, stepI);
  }

  // ------------------------------------------------------------------ running a mission
  _start(arcI, mI, stepI) {
    const s = this.s;
    const arc = ARCS[arcI], mission = arc.missions[mI];
    if (s.events.ev) s.events._end(0, true);
    this._dirWas = s.enemies.enabled;
    s.enemies.enabled = false;
    this.active = {
      arcI, mI, arc, mission, stepI: -1, step: null, t: 0,
      enemies: [], props: [], waveI: 0, spawned: false, n: 0, objKey: -1, obj: '', done: false,
    };
    this.later = false;
    this._abandonT = 0;
    this.marker.visible = false;
    this.hud?.setEvent(mission.name, 'mission');
    this.hud?.showAlert(mission.name, arc.name, 'mission', mI === 0 ? 'NEW STORY ARC!' : 'MISSION START');
    this._step(stepI);
  }

  _step(i) {
    const a = this.active;
    this._cleanupStep();
    a.stepI = i;
    if (i >= a.mission.steps.length) {
      this._complete();
      return;
    }
    const st = (a.step = a.mission.steps[i]);
    a.t = 0;
    a.waveI = 0;
    a.spawned = false;
    a.objKey = -1;
    a.n = 0;
    this._leashT = 0;
    if (st.x !== undefined) {
      this.mx = st.x; this.mz = st.z;
      this.my = st.y !== undefined ? st.y : this.s.arena.world.groundHeight(st.x, st.z, 0.4, 3);
    }
    if (st.kind === 'smash') this._setupSmash(st);
    else if (st.kind === 'launch') {
      this.mx = FORT.pad.x; this.mz = FORT.pad.z; this.my = 0;
    } else if (st.kind === 'fortress') this._setupFortress();
    else if (st.kind === 'boss') this._setupBoss(st);
    if (st.radio) for (const [who, text] of st.radio) this.speech?.say(who, text, hexs(a.arc.color));
  }

  _cleanupStep() {
    const a = this.active;
    const ev = this.s.events;
    for (const e of a.enemies) e.event = false;
    a.enemies.length = 0;
    for (const p of a.props) {
      p.fxGlow = 0;
      ev._dropProp(p);
    }
    a.props.length = 0;
    this._setFortressCombat(false);
  }

  /** result: 1 done, 0 cancelled, -1 failed (abandoned). */
  _end(result) {
    const a = this.active;
    if (!a) return;
    const s = this.s;
    this._cleanupStep();
    if (this.boss) {
      this.boss.finish();
      s.combat.remove(this.boss);
      if (s.cam.lockTarget === this.boss) s.cam.setLockTarget(null);
      this.boss = null;
      this._parapet(false);
    }
    this.kit.clear();
    this.cine = null;
    this.active = null;
    s.enemies.enabled = this._dirWas;
    this.hud?.setEvent(null);
    this.hud?.setMarker(false);
    this.hud?.setBoss(null);
    this.speech?.hideTitle();
    if (result < 0) emit('void', 'missionFail');
    if (result < 0) this.hud?.showAlert(a.mission.name, 'Head back to the marker to try again', 'fail', 'MISSION ABANDONED');
    this._markerV = -1;
  }

  /** GAME OVER > Try again: restart the current step (a boss starts again at full health). */
  retryStep() {
    const a = this.active;
    if (!a) return;
    const { arcI, mI, stepI } = a;
    this.debugStart(arcI, mI, stepI, false);
  }

  /** GAME OVER > Back to the city. */
  abandon() {
    if (this.active) this._end(-1);
  }

  _complete() {
    const a = this.active;
    const s = this.s;
    const xp = a.mission.xp;
    s.gainXp(xp, true);
    const arcDone = storyState.complete();
    this._end(1);
    emit('void', a.mission.steps.some((st) => st.kind === 'boss') ? 'bossDown' : 'missionWin');
    const hp = s.ctrl.pos;
    s.combat.popups.word(hp.x, hp.y + 2.6, hp.z, `+${xp} XP`, '#7cff6a', true);
    s.civilians.cheer(hp.x, hp.z, hp);
    // victory pose; beating a boss (or finishing the story) also gets the VICTORY screen
    const beatBoss = a.mission.steps.some((st) => st.kind === 'boss');
    const final = arcDone && storyState.done;
    track('missions');
    if (beatBoss) track('bosses');
    feats.addCoins(beatBoss ? 100 : 40);
    s.victory?.(beatBoss || final ? {
      title: final ? 'NOVAPORT IS SAVED!' : 'VICTORY!',
      sub: final ? 'The story is complete. Keep exploring the city!' : a.mission.name,
      xp, final,
    } : null);
    if (arcDone && storyState.done) {
      this.hud?.showAlert('NOVAPORT IS SAVED!', `+${xp} XP · The story is complete. Keep exploring!`, 'win', 'FINAL ARC COMPLETE!');
    } else if (arcDone) {
      this.hud?.showAlert(a.arc.name, `+${xp} XP · A new story arc has begun!`, 'win', 'ARC COMPLETE!');
    } else this.hud?.showAlert(a.mission.name, `+${xp} XP`, 'win', 'MISSION COMPLETE!');
  }

  // ------------------------------------------------------------------ step setups
  _setupSmash(st) {
    const s = this.s, a = this.active;
    const w = s.arena.world;
    for (const [dx, dz] of st.props) {
      const x = st.x + dx, z = st.z + dz;
      const p = s.events._prop(st.part, { hp: st.hp, r: st.part === 'barrel' ? 0.6 : 0.7, h: st.part === 'barrel' ? 1.1 : 1.6 });
      p.position.set(x, w.groundHeight(x, z, 0.3, 3), z);
      p.heading = Math.random() * Math.PI * 2;
      p.setColors(st.colors[0], st.colors[1]);
      p.fxGlow = st.glow || 0;
      a.props.push(p);
    }
    a.n = a.props.length;
  }

  _setupFortress() {
    const s = this.s, a = this.active;
    for (const [x, z] of FORT.generators) {
      const p = s.events._prop('panel', { hp: 120, r: 0.8, h: 1.6 });
      p.position.set(x, FORT.deckY, z);
      p.heading = Math.atan2(FORT.x - x, -(FORT.z - z)) + Math.PI;
      p.setColors(0xc77dff, 0x2a2238);
      p.fxGlow = 0.6;
      a.props.push(p);
    }
    a.n = a.props.length;
    this._setFortressCombat(true);
  }

  _setupBoss(st) {
    const s = this.s;
    const id = st.boss;
    let b = this.bosses[id];
    if (!b) b = this.bosses[id] = new BOSS_CLASSES[id](s, this.kit);
    b.onPhase = this._onBossPhase;
    const hp = s.ctrl.pos;
    const y = st.y !== undefined ? st.y : s.arena.world.groundHeight(st.x, st.z, 0.5, 3);
    const heading = Math.atan2(hp.x - st.x, -(hp.z - st.z));
    b.begin(st.x, y, st.z, heading, st.x, y, st.z + (id === 'malgrath' ? 6 : 0), st.arenaR);
    s.combat.add(b);
    this.boss = b;
    if (id === 'malgrath') this._parapet(true);
    // cinematic intro: third-person camera circles the boss while it talks
    const c = this._cineRec;
    c.t = 0; c.dur = 4.6; c.kind = 0; c.boss = b;
    this.cine = c;
    s.cam.cinematic(c.dur + 0.2);
    s.hero.channelEnd();
    s.hero.invuln = Math.max(s.hero.invuln, c.dur + 1);
    this.mx = st.x; this.mz = st.z; this.my = y;
    const L = b.def.lines;
    this.speech?.clear();
    this.hud?.hideAlert();
    this.speech?.showTitle('BOSS FIGHT', b.def.name, b.def.tag, b.def.color, 3.6);
    if (s.hero.def.id === 'vexmor' && L.vexmor) {
      this.speech?.say(b.def.name, L.vexmor, b.def.color, b.head, 2.6);
      this.speech?.say(s.hero.def.name, L.vexmorReply, hexs(s.hero.def.color || 0xffd23f), s.ctrl.pos, 2);
    } else {
      this.speech?.say(b.def.name, L.intro[0], b.def.color, b.head, 2.3);
      this.speech?.say(b.def.name, L.intro[1], b.def.color, b.head, 2.3);
    }
  }

  _onBossPhase = (b, n) => {
    const L = b.def.lines;
    this.bossLine(b, n === 2 ? L.phase2 : L.phase3);
    this.hud?.showAlert(b.def.name, n === 2 ? 'Phase 2' : 'Final phase!', 'alert', 'PHASE ' + n + '!');
    this.s.shake.add(0.5);
  };

  _parapet(on) {
    const w = this.s.arena.world;
    for (const i of FORT.parapet) w.setEnabled(i, on);
  }

  _setFortressCombat(on) {
    if (on === this.turretsOn) return;
    this.turretsOn = on;
    const c = this.s.combat;
    for (const t of this.turrets) {
      if (on) {
        t.reset();
        t.koT = 0;
        t.active = false;
        c.add(t);
      } else {
        c.remove(t);
        if (this.s.cam.lockTarget === t) this.s.cam.setLockTarget(null);
      }
    }
    for (const m of this.turretMeshes) m.visible = on;
    this._turretsDirty = true;
    this.sweepOn = on;
    for (const sw of this.sweepers) sw.m.visible = false;
  }

  // ------------------------------------------------------------------ per step
  update(dt, frozen) {
    if (!this.enabled) return;
    const s = this.s;
    this._updateMarkerPos();
    if (this.ride) this._stepRide(dt);
    this._pads();
    this._field(dt);
    if (frozen) return;
    this.kit.update(dt, s);
    if (this.cine) {
      this.cine.t += dt;
      if (this.cine.t >= this.cine.dur) this._cineDone();
    }
    const a = this.active;
    if (!a) {
      this._updateMarkerPos(); // a mission may have just completed this frame
      this.marker.visible = this.markerOn;
      if (this.markerOn && !this.ride) this._checkMarker();
      return;
    }
    a.t += dt;
    if (this.sweepOn) this._sweepers(dt);
    const st = a.step;
    let done = false;
    switch (st.kind) {
      case 'goto': done = this._stepGoto(st); break;
      case 'fight': done = this._stepFight(st); break;
      case 'smash': done = this._stepSmash(st); break;
      case 'launch': done = this._stepLaunch(); break;
      case 'fortress': done = this._stepFortress(st); break;
      case 'boss': done = this._stepBoss(st, dt); break;
    }
    if (!this.active) return; // abandoned inside a step
    if (done) {
      this._step(a.stepI + 1);
      return;
    }
    // walked off and left it?
    const hp = s.ctrl.pos;
    const far = Math.hypot(hp.x - this.mx, hp.z - this.mz) > ABANDON_DIST && !this.ride;
    this._abandonT = far ? this._abandonT + dt : 0;
    if (this._abandonT > 8) this._end(-1);
  }

  _objective(text, n) {
    const a = this.active;
    if (n === a.objKey) return;
    a.objKey = n;
    a.obj = text.replace('{n}', String(n));
  }

  _near(r) {
    const hp = this.s.ctrl.pos;
    return Math.hypot(hp.x - this.mx, hp.z - this.mz) < r;
  }

  _stepGoto(st) {
    this._objective(st.text, -2);
    const hp = this.s.ctrl.pos;
    const ok = Math.hypot(hp.x - st.x, hp.z - st.z) < st.r;
    if (st.y !== undefined) return ok && hp.y > st.y && hp.y < st.y + 12;
    return ok;
  }

  /** Count living mission enemies (and forget knocked-out ones). */
  _alive() {
    const list = this.active.enemies;
    let n = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (e.alive) n++;
      else {
        e.event = false;
        list[i] = list[list.length - 1];
        list.pop();
      }
    }
    return n;
  }

  _spawnWave(kinds, x, z, y = 0) {
    const a = this.active, s = this.s;
    const hp = s.ctrl.pos;
    const n0 = a.enemies.length;
    this._clearSpot(x, y, z, _v);
    x = _v.x; z = _v.z;
    s.enemies.spawnGroup(kinds, x, z, Math.atan2(hp.x - x, -(hp.z - z)), a.enemies, true, y + 3);
    for (let i = n0; i < a.enemies.length; i++) a.enemies[i].group.aggro = true;
  }

  _stepFight(st) {
    const a = this.active;
    if (!a.spawned) {
      this._objective('Go to the fight', -3);
      if (!this._near(70)) return false;
      a.spawned = true;
      a.waveI = 0;
      this._spawnWave(st.waves[0], st.x, st.z);
      this.hud?.showAlert('Wave 1', `${st.waves.length} waves`, 'alert', 'FIGHT!');
    }
    const n = this._alive();
    let left = n;
    for (let w = a.waveI + 1; w < st.waves.length; w++) left += st.waves[w].length;
    this._objective(st.text, left);
    this._pointAtEnemies();
    if (n > 0) return false;
    a.waveI++;
    if (a.waveI >= st.waves.length) return true;
    const hp = this.s.ctrl.pos;
    // next wave comes in from a little way off
    const ang = Math.random() * Math.PI * 2;
    this._spawnWave(st.waves[a.waveI], hp.x + Math.cos(ang) * 16, hp.z + Math.sin(ang) * 16);
    this.hud?.showAlert('Wave ' + (a.waveI + 1), 'Here comes more!', 'alert', 'INCOMING!');
    return false;
  }

  _pointAtEnemies() {
    const list = this.active.enemies, hp = this.s.ctrl.pos;
    let bd = 1e12;
    for (const e of list) {
      if (!e.alive) continue;
      const dx = e.position.x - hp.x, dz = e.position.z - hp.z, d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        this.mx = e.position.x; this.my = e.position.y; this.mz = e.position.z;
      }
    }
  }

  _stepSmash(st) {
    const a = this.active, s = this.s;
    let n = 0;
    const hp = s.ctrl.pos;
    let bd = 1e12;
    for (const p of a.props) {
      if (p.alive) {
        n++;
        const dx = p.position.x - hp.x, dz = p.position.z - hp.z, d = dx * dx + dz * dz;
        if (d < bd) {
          bd = d;
          this.mx = p.position.x; this.my = p.position.y; this.mz = p.position.z;
        }
      } else if (p.shake === 0) {
        p.shake = 1;
        p.fxGlow = 0;
        s.fx.burst(p.position.x, p.position.y + 1, p.position.z, 22, 7, 0.6, 0.3, st.colors[0], true, 4);
        s.combat.popups.word(p.position.x, p.position.y + 2.4, p.position.z, 'SMASHED!', '#ffd23f', true);
      }
    }
    if (!a.spawned && Math.sqrt(bd) < 60) {
      a.spawned = true;
      const g = st.guards || [];
      for (let i = 0; i < g.length; i++) {
        const p = a.props[i % a.props.length];
        this._spawnWave(g[i], p.position.x + 5, p.position.z + 4);
      }
    }
    this._alive();
    this._objective(st.text, n);
    return n === 0;
  }

  _stepLaunch() {
    this._objective(this.active.step.text, -4);
    if (this.ride) return false;
    this.mx = FORT.pad.x; this.mz = FORT.pad.z; this.my = 0;
    return this._onFortress();
  }

  _onFortress() {
    const hp = this.s.ctrl.pos;
    return hp.y > FORT.deckY - 3 && Math.abs(hp.x - FORT.x) < FORT.deckHalf + 2 && Math.abs(hp.z - FORT.z) < FORT.deckHalf + 2;
  }

  _stepFortress(st) {
    const a = this.active, s = this.s;
    const on = this._onFortress();
    let n = 0;
    const hp = s.ctrl.pos;
    let bd = 1e12;
    for (const p of a.props) {
      if (p.alive) {
        n++;
        const dx = p.position.x - hp.x, dz = p.position.z - hp.z, d = dx * dx + dz * dz;
        if (d < bd) {
          bd = d;
          this.mx = p.position.x; this.my = p.position.y; this.mz = p.position.z;
        }
      } else if (p.shake === 0) {
        p.shake = 1;
        p.fxGlow = 0;
        s.fx.burst(p.position.x, p.position.y + 1.2, p.position.z, 30, 9, 0.6, 0.35, 0xc77dff, true, 3);
        s.combat.popups.word(p.position.x, p.position.y + 2.6, p.position.z, 'SHIELD DOWN!', '#c77dff', true);
        s.shake.add(0.3);
      }
    }
    for (const t of this.turrets) t.active = on;
    this.sweepOn = on;
    if (!on && !this.ride) {
      // fell off: back to the launch pad
      this._objective('Fell off! Ride the launch pad back up', -5);
      this.mx = FORT.pad.x; this.mz = FORT.pad.z; this.my = 0;
      for (const sw of this.sweepers) sw.m.visible = false;
      return false;
    }
    if (on && !a.spawned) {
      a.spawned = true;
      for (let i = 0; i < FORT.generators.length; i++) {
        const [x, z] = FORT.generators[i];
        this._spawnWave(i === 2 ? ['guard', 'guard', 'guard'] : ['guard', 'guard'], x + (x > 0 ? -4 : 4), z + 3, FORT.deckY);
      }
    }
    this._alive();
    this._objective(st.text, n);
    if (n > 0) return false;
    // all generators down: the force field drops
    s.fx.burst(FORT.x, FORT.keepY + 10, FORT.z, 60, 18, 1, 0.5, 0xc77dff, true);
    this.hud?.showAlert('Force field down!', 'Use a jump pad to reach the throne room', 'win', 'SHIELDS OFFLINE!');
    s.shake.add(0.6);
    return true;
  }

  _stepBoss(st, dt) {
    const b = this.boss;
    if (!b) return true;
    const s = this.s;
    this._objective('Defeat ' + b.def.name + '!', -6);
    this.mx = b.position.x; this.my = b.position.y; this.mz = b.position.z;
    if (this.cine) return false;
    if (!b.alive) {
      // defeat shot
      const L = b.def.lines;
      const c = this._cineRec;
      c.t = 0; c.dur = 3.4; c.kind = 1; c.boss = b;
      this.cine = c;
      s.cam.cinematic(c.dur + 0.2);
      s.hero.invuln = Math.max(s.hero.invuln, c.dur + 1);
      this.kit.clear();
      b.releaseMinions();
      this.speech?.clear();
      this.bossLine(b, L.defeat);
      if (s.hero.def.id === 'vexmor' && L.vexmorWin) this.speech?.say(s.hero.def.name, L.vexmorWin, hexs(s.hero.def.color || 0xffd23f), s.ctrl.pos, 2.2);
      this.hud?.setBoss(null);
      s.combat.hitstop = 0.25;
      s.shake.add(0.8);
      return false;
    }
    this.hud?.setBossHp(b.hp / b.maxHp, b.phase);
    // keep the hero in the fight: the boss recovers while they're away
    const hp = s.ctrl.pos;
    const away = Math.hypot(hp.x - b.ax, hp.z - b.az) > b.ar * 1.7 || hp.y < b.floorY - 8;
    if (away) {
      this._leashT += dt;
      if (this._leashT > 1 && this._leashT - dt <= 1) this.hint('Get back to the fight! ' + b.def.name + ' is recovering.');
      if (this._leashT > 3) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.04 * dt);
    } else this._leashT = 0;
    return false;
  }

  _cineDone() {
    const c = this.cine;
    this.cine = null;
    const b = c.boss;
    if (c.kind === 0) {
      b.intro = false;
      // face the boss with the camera behind the hero, locked on
      const s = this.s, hp = s.ctrl.pos;
      const h = Math.atan2(b.position.x - hp.x, -(b.position.z - hp.z));
      s.ctrl.heading = h;
      s.cam.snapBehind(hp, h, s.hero.eyeHeight);
      s.cam.setLockTarget(b);
      this.speech?.hideTitle();
      this.hud?.setBoss(b.def.name, b.def.color);
      this.hud?.setBossHp(1, 1);
    } else {
      const p = b.position;
      this.s.fx.burst(p.x, p.y + 2, p.z, 50, 10, 0.9, 0.7, 0xd8d8e0, false, -1, 4);
      this.s.combat.popups.word(p.x, p.y + b.height, p.z, 'TAKEN IN!', '#7fe6ff', true);
      this._step(this.active.stepI + 1);
    }
  }

  /** Third-person camera shot during boss intros and defeats (after the normal camera update). */
  applyCine(camera) {
    const c = this.cine;
    if (!c) return false;
    const b = c.boss;
    const u = Math.min(1, c.t / c.dur);
    const e = u * u * (3 - 2 * u);
    const h = b.height;
    let ang, dist, y;
    if (c.kind === 0) {
      ang = b.heading + 0.75 - e * 1.3;
      dist = h * (0.95 + e * 1.1) + 3;
      y = b.position.y + h * (0.3 + e * 0.45);
    } else {
      ang = b.heading + 0.4 + e * 0.9;
      dist = h * 1.5 + 4;
      y = b.position.y + h * 0.7;
    }
    const p = b.position;
    camera.position.set(p.x + Math.sin(ang) * dist, y, p.z - Math.cos(ang) * dist);
    camera.lookAt(p.x, p.y + h * 0.62, p.z);
    return true;
  }

  // ------------------------------------------------------------------ fortress gadgets
  _pads() {
    const s = this.s, c = s.ctrl, hp = c.pos;
    if (this.ride || s.hero.ko > 0) return;
    const pd = FORT.pad;
    const dx = hp.x - pd.x, dz = hp.z - pd.z;
    if (dx * dx + dz * dz < 3.6 * 3.6 && hp.y < 3) {
      if (storyState.arc >= 2) {
        this._startRide(hp.x, hp.y, hp.z, FORT.arrive.x, FORT.deckY + 0.3, FORT.arrive.z, 3.6, 40, Math.PI);
        s.combat.popups.word(hp.x, hp.y + 2.5, hp.z, 'WHOOOSH!', '#c77dff', true);
      } else if (!this._padMsg) {
        this._padMsg = true;
        toast('Launch pad locked: finish "The Robot Factory" story arc first');
      }
      return;
    }
    this._padMsg = false;
    if (this.fieldOn) return;
    for (const p of FORT.jumpPads) {
      const jx = hp.x - p.x, jz = hp.z - p.z;
      if (jx * jx + jz * jz < 2.6 * 2.6 && Math.abs(hp.y - FORT.deckY) < 1.6) {
        this._startRide(hp.x, hp.y, hp.z, p.tx, FORT.keepY + 0.3, p.tz, 1.5, 12, p.x < 0 ? Math.PI / 2 : -Math.PI / 2);
        s.combat.popups.word(hp.x, hp.y + 2.5, hp.z, 'BOING!', '#c77dff', true);
        return;
      }
    }
  }

  _startRide(ax, ay, az, bx, by, bz, dur, h, heading) {
    const r = this._rideRec;
    r.ax = ax; r.ay = ay; r.az = az; r.bx = bx; r.by = by; r.bz = bz;
    r.t = 0; r.dur = dur; r.h = h; r.heading = heading;
    this.ride = r;
    const s = this.s;
    s.hero.channelEnd();
    s.grip.reset(s.hero);
    s.cam.cinematic(dur + 0.3);
    s.fx.ring(ax, ay + 0.3, az, 0.5, 6, 0.5, 0xc77dff, 2, 3);
    s.fx.burst(ax, ay + 0.5, az, 30, 9, 0.6, 0.3, 0xc77dff, true, 0, 8);
  }

  _stepRide(dt) {
    const r = this.ride, s = this.s, c = s.ctrl;
    r.t += dt;
    const u = Math.min(1, r.t / r.dur);
    const e = u * u * (3 - 2 * u);
    const x = r.ax + (r.bx - r.ax) * e, z = r.az + (r.bz - r.az) * e;
    const y = r.ay + (r.by - r.ay) * (1 - (1 - u) * (1 - u)) + r.h * 4 * u * (1 - u);
    c.pos.set(x, y, z);
    c.vel.set(0, 0, 0);
    c.mode = MODE_AIR;
    c.grounded = false;
    c.heading = r.heading;
    s.hero.invuln = Math.max(s.hero.invuln, 0.3);
    if (Math.random() < dt * 40) s.fx.particle(x, y, z, (Math.random() - 0.5) * 2, -6, (Math.random() - 0.5) * 2, 0.5, 0.5, 0.1, 0xc77dff, true);
    if (u >= 1) {
      this.ride = null;
      c.teleport(r.bx, r.by, r.bz, r.heading);
      s.cam.snapBehind(c.pos, r.heading, s.hero.eyeHeight);
      s.fx.ring(r.bx, r.by, r.bz, 0.5, 5, 0.4, 0xc77dff, 2);
      s.shake.add(0.2);
    }
  }

  _fieldShouldBeOn() {
    if (storyState.done) return false;
    if (storyState.arc === 2 && storyState.mission >= 2) return false;
    const a = this.active;
    if (a && a.arcI === 2 && a.mI === 1 && a.stepI >= 2) return false;
    return true;
  }

  _field(dt) {
    const on = this._fieldShouldBeOn();
    if (on !== this.fieldOn) {
      this.fieldOn = on;
      this.field.visible = on;
    }
    if (!on || this.ride) return;
    const s = this.s, c = s.ctrl, hp = c.pos;
    if (hp.y < FORT.keepY - 1.5) return;
    const dx = hp.x - FORT.x, dz = hp.z - FORT.z, dy = hp.y - (FORT.keepY - 1);
    const d = Math.hypot(dx, dy, dz);
    if (d > FIELD_R + 0.5) return;
    // bounce off the force field
    const hd = Math.hypot(dx, dz) || 1;
    c.pos.x = FORT.x + (dx / hd) * (FIELD_R + 1.5);
    c.pos.z = FORT.z + (dz / hd) * (FIELD_R + 1.5);
    c.vel.x = (dx / hd) * 12;
    c.vel.z = (dz / hd) * 12;
    c.vel.y = 4;
    this._fieldT -= dt;
    if (this._fieldT <= 0) {
      this._fieldT = 0.8;
      s.hero.takeDamage(5, FORT.x, FORT.z, 6, null);
      s.combat.popups.word(hp.x, hp.y + 2.4, hp.z, 'ZAP!', '#c77dff', true);
      s.fx.burst(hp.x, hp.y + 1, hp.z, 14, 6, 0.3, 0.2, 0xc77dff, true);
      if (!this.active) this.hint('A force field guards the throne room. Its generators are on the deck.');
    }
  }

  _sweepers(dt) {
    const s = this.s, hp = s.ctrl.pos;
    if (this._laserHitT > 0) this._laserHitT -= dt;
    const t = this.active.t;
    for (const sw of this.sweepers) {
      sw.z = FORT.z + Math.sin(t * 0.55 + sw.ph) * (FORT.deckHalf - 4);
      sw.m.position.set(sw.cx, FORT.deckY + 0.9, sw.z);
      sw.m.visible = true;
      if (this._laserHitT <= 0 && Math.abs(hp.z - sw.z) < 0.6 && Math.abs(hp.x - sw.cx) < 8.5) {
        const dy = hp.y - FORT.deckY;
        if (dy > -0.5 && dy < 1.3 && s.hero.takeDamage(9, hp.x, sw.z - Math.sign(hp.z - sw.z || 1), 8, null)) {
          this._laserHitT = 1;
          s.fx.burst(hp.x, hp.y + 0.9, hp.z, 10, 5, 0.25, 0.15, 0xff3df0, true);
        }
      }
    }
  }

  // ------------------------------------------------------------------ drawing
  render(dt, camera, frustum) {
    if (!this.enabled) return;
    const s = this.s;
    this.kit.render();
    if (this.cine && input.tapCount > 0 && this.cine.t > 0.6 && this.cine.kind === 0) this.cine.t = this.cine.dur; // tap skips the intro
    // marker
    if (this.marker.visible) {
      const t = s.time;
      this.badge.position.y = 5 + Math.sin(t * 2.5) * 0.35;
      const hp = s.ctrl.pos;
      const d = Math.hypot(hp.x - this.markerPos.x, hp.z - this.markerPos.z);
      this.markerMat.opacity = 0.12 + 0.22 * Math.min(1, d / 60);
      const sc = 1 + d / 70;
      this.badge.scale.set(3.2 * sc, 3.2 * sc, 1);
      this.markerBeam.scale.set(sc, 1, sc);
    }
    // field shimmer
    if (this.field.visible) this.field.material.opacity = 0.13 + Math.sin(s.time * 2) * 0.03;
    // turrets
    if (this.turretsOn && this._turretsDirty) {
      this._turretsDirty = false;
      for (let i = 0; i < this.turrets.length; i++) {
        const tr = this.turrets[i], p = tr.position;
        _o.position.set(p.x, p.y, p.z);
        _o.rotation.set(0, 0, 0);
        _o.scale.set(1, 1, 1);
        _o.updateMatrix();
        this.turretBase.setMatrixAt(i, _o.matrix);
        this.turretBaseO.setMatrixAt(i, _o.matrix);
        _o.position.y = p.y + 2.3 - (tr.alive ? 0 : 0.5);
        _o.rotation.set(tr.alive ? 0 : 0.5, -tr.yaw, 0);
        _o.updateMatrix();
        this.turretHead.setMatrixAt(i, _o.matrix);
        this.turretHeadO.setMatrixAt(i, _o.matrix);
      }
      for (const m of this.turretMeshes) m.instanceMatrix.needsUpdate = true;
    }
    if (this.speech) this.speech.update(s.paused ? 0 : dt, camera, s.gr.width, s.gr.height);
    const hud = this.hud;
    if (!hud) return;
    const a = this.active;
    if (!a) return;
    hud.setEventState(a.obj, -1);
    // waypoint (hidden during cinematics)
    const W = s.gr.width, H = s.gr.height;
    const hp = s.ctrl.pos;
    const dist = Math.hypot(this.mx - hp.x, this.my - hp.y, this.mz - hp.z);
    if (this.cine || this.ride) {
      hud.setMarker(false);
      return;
    }
    _p.set(this.mx, this.my + 3.5, this.mz).project(camera);
    let sx = (_p.x * 0.5 + 0.5) * W, sy = (-_p.y * 0.5 + 0.5) * H;
    const behind = _p.z > 1;
    const m = 60;
    const edge = behind || sx < m || sx > W - m || sy < m + 30 || sy > H - m;
    const bottom = H * 0.62;
    if (behind) {
      sx = W - sx;
      sy = bottom;
    }
    if (edge) {
      sx = Math.min(W - m, Math.max(m, sx));
      sy = Math.min(bottom, Math.max(m + 30, sy));
    }
    hud.setMarker(dist > 6, sx, sy, dist, edge);
    void frustum;
    void _sph;
  }
}

export { BOSS_DEFS };
