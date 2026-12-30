// A single-player play session: a hero in Novaport City (or the test arena with ?arena).
// Owns the 3D world, the hero, the power effects, the camera and the in-game HUD/controls.
import { sfx, setMusic, setAmbience, setCombat, setListener, audioFrame, ACTION_SFX } from '../audio/audio.js';
import { PerspectiveCamera, Vector3 } from 'three';
import { DISTRICTS, districtAt, SEA_EDGE, SEA_LEVEL } from '../world/map.js';
import { CharacterController } from '../heroes/controller.js';
import { Hero } from '../heroes/heroBase.js';
import { ROSTER, HEROES } from '../heroes/registry.js';
import { Effects } from '../fx/effects.js';
import { Combat } from '../combat/combat.js';
import { spawnBots } from '../combat/trainingBot.js';
import { EnemyDirector } from '../combat/enemies/director.js';
import { KINDS, GROUPS, ELITES } from '../combat/enemies/kinds.js';
import { Crowd } from '../combat/enemies/crowd.js';
import { Physics } from '../physics/physics.js';
import { Dynamics } from '../world/dynamics.js';
import { Traffic } from '../world/traffic.js';
import { Civilians } from '../world/civilians.js';
import { Buildings } from '../world/buildings.js';
import { Grip } from './grip.js';
import { Events } from './events.js';
import { Missions } from '../missions/missions.js';
import { Quarry } from '../world/quarry.js';
import { Rides } from './rides.js';
import { Activities } from './activities.js';
import { Beacons } from '../world/beacons.js';
import { Minimap, showCityMap } from '../ui/cityMap.js';
import { mapState } from '../map/mapState.js';
import { Frustum, Matrix4, Sphere } from 'three';
import { ViewCamera } from '../camera/viewCamera.js';
import { FpArms } from '../heroes/fpArms.js';
import { MODE_GROUND, MODE_AIR, MODE_FLY, MODE_DASH } from '../heroes/controller.js';
import { settings } from '../core/settings.js';
import { CameraShake } from '../camera/shake.js';
import { input, consume, endStep, releaseAllButtons, BUTTON_NAMES } from '../input/inputState.js';
import { TouchSurface } from '../input/touch.js';
import { ButtonPanel } from '../input/buttons.js';
import { Hud, showPauseMenu } from '../ui/hud.js';
import { toast } from '../ui/dom.js';
import { showVictory, showGameOver, hideEndScreens } from '../ui/endScreens.js';
import { showCredits } from '../ui/settings.js';
import { on, emit } from '../core/events.js';
import { progress } from './progress.js';
import { writeSave } from './saveGame.js';
import { Shards, SHARD_COUNT } from '../world/shards.js';
import { Pickups, PICKUP_HEALTH, PICKUP_POWER, PICKUP_SHIELD, PICKUP_INFO } from '../world/pickups.js';
import { showUpgrades } from '../ui/upgrades.js';
import { showScanList } from '../void/scanList.js';
import { VoidAI } from '../void/voidAI.js';
import { Tutorial } from '../ui/tutorial.js';
import { showStatControl } from '../ui/statControl.js';
import { tune } from '../heroes/eclipseTune.js';
import { Shadows } from './shadows.js';
import { Timeline, SLOW, FAST, T_BACK } from './timeline.js';
import { Feel } from './feel.js';
import { feats, track } from './feats.js';
import { trailStep, koBurst } from '../heroes/wardrobe.js';
import { showJournal } from '../ui/journal.js';
import { PhotoMode } from '../ui/photoMode.js';
import { toggleEmotes, closeEmotes } from '../ui/emoteWheel.js';

const _fwd = new Vector3();
const _right = new Vector3();
const _rp = new Vector3();
const _fw = new Vector3();
const _proj = new Vector3();
const _ray = new Vector3();
const _camF = new Vector3();
const _toT = new Vector3();
const _prevRp = new Vector3();
const _tapP = new Vector3();

/** Combat-feel moments -> the stat they count towards. */
const FEEL_STAT = { perfect: 'perfects', counter: 'counters', takedown: 'takedowns', slam: 'slams' };
const ECLIPSE_CD = ['warp', 'slam', 'nova', 'blast', 'freeze'];

export class Session {
  constructor(gr, loop, keyboard, arena) {
    this.gr = gr;
    this.loop = loop;
    this.keyboard = keyboard;
    this.arena = arena;
    this.isCity = !!arena.stream;
    this.scene = this.arena.scene;
    this.camera = new PerspectiveCamera(62, 16 / 9, 0.15, this.isCity ? 2600 : 800);
    this.shake = new CameraShake();
    this.cam = new ViewCamera(this.camera, this.arena.world, this.shake);
    this.arms = new FpArms();
    this._speedFx = 0;
    this._speedQ = -1;
    this._jumpPulse = 0;
    this._hasPrev = false;

    this.fx = new Effects(this.scene, this.arena.world);
    this.fx.sound = true; // the showcase's effects stay silent
    this.combat = new Combat(this.scene, this.fx, this.arena.world);
    this.combat.onCombo = (n) => {
      this.hud?.setCombo(n);
      track('maxCombo', n);
    };
    this._cctx = { world: this.arena.world, hero: null, combat: null, frozen: false };
    this._spawnBots();
    // street life: one instanced crowd draws enemies, people, cars and loose objects
    this.crowd = new Crowd(this.scene);
    this.enemies = new EnemyDirector({ scene: this.scene, combat: this.combat, world: this.arena.world, isCity: this.isCity, tier: gr.tier?.name, crowd: this.crowd });
    this.physics = new Physics();
    this.physics.start(this.arena.world);
    const street = { crowd: this.crowd, physics: this.physics, combat: this.combat, world: this.arena.world, fx: this.fx, isCity: this.isCity };
    this.dynamics = new Dynamics(street);
    this.traffic = new Traffic({ ...street, net: this.arena.roadNet || null, dynamics: this.dynamics, popups: this.combat.popups });
    this.civilians = new Civilians(street);
    this.traffic.peds = this.civilians.list;
    this.buildings = new Buildings({ ...street, builder: this.arena.builder || null, scene: this.scene, dynamics: this.dynamics, shake: this.shake });
    this.combat.areaListeners.push(this.dynamics, this.traffic, this.civilians);
    if (this.buildings.builder) {
      this.combat.areaListeners.push(this.buildings); // hero attacks wear buildings down
      this.buildings.onCollapse = (i, x, z) => {
        track('smashed');
        emit('void', 'collapse');
        this.net?.buildingDown(i, x, z);
      };
    }
    this.combat.onHit = (t, dmg) => {
      this.feel.onHit(t, dmg);
      this.shadows.onHit(t, dmg);
    };
    this.combat.onKO = (t) => {
      this.feel.onKO(t);
      this.voidAI.knockedOut();
      this.civilians.cheer(t.position.x, t.position.z, this.ctrl.pos);
      this.events.onKO(t);
      if (t.kindId && !t.boss && !t.echo) { // (no second reward for one brought back by REWIND)
        // enemies give a little XP and sometimes drop a pickup
        track('kos');
        feats.heroKO(this.hero.def.id);
        koBurst(this.fx, progress.wearing('ko'), t.position.x, t.position.y, t.position.z);
        this.gainXp(Math.round(Math.min(30, 6 + t.maxHp / 12) * this.feel.xpMul * (t.elite ? 2.5 : 1)), true);
        if (t.elite) {
          track('elites');
          feats.addCoins(5);
          const p = t.position;
          this.combat.popups.word(p.x, p.y + t.height + 1.7, p.z, ELITES[t.elite].name + ' ELITE! +5', '#ffd23f', true);
          this.pickups.drop(Math.random() < 0.7 ? 0 : 1, p.x, p.y, p.z);
        } else this.pickups.maybeDrop(t.position.x, t.position.y, t.position.z);
      }
    };
    this.xp = 0; // XP earned this session (the total lives in progress)
    this.buffPower = 0; // seconds of POWER BOOST left
    this.buffShield = 0; // seconds of INVINCIBLE left
    this._saveT = 0;
    this._frustum = new Frustum();
    this._pm = new Matrix4();
    this._sph = new Sphere();
    this._ctxShown = false;
    this._ctxLabel = '';
    const forced = new URLSearchParams(location.search).get('enemies');
    if (forced === 'off') this.enemies.enabled = false;
    else if (GROUPS[forced] || KINDS[forced]) this.enemies.forced = forced;
    this.ctrl = new CharacterController(this.arena.world);
    if (this.arena.train) {
      const train = this.arena.train;
      const ct = this.ctrl;
      ct.extraGround = (x, z, maxY) => {
        if (x < SEA_EDGE && ct.rush > 0.35 && maxY >= SEA_LEVEL) return SEA_LEVEL + 0.1; // super speed: across the water
        return train.groundAt(x, z, maxY);
      };
    }
    this.ctx = {
      scene: this.scene,
      fx: this.fx,
      world: this.arena.world,
      arena: this.arena,
      ctrl: this.ctrl,
      cam: this.cam,
      shake: this.shake,
      input,
      consume,
      say: (text, ms) => this.hud?.say(text, ms),
      toast: (text) => toast(text),
      flash: (a) => this._flash(a),
      tint: (sec, color) => this._tint(sec, color),
      setButtonLabel: (name, label) => this.buttons?.get(name)?.setLabel(label),
      cinematic: (sec) => this.cam.cinematic(sec),
      combat: this.combat,
      hurt: (dmg, fx, fz) => this._hurt(dmg, fx, fz),
      knockedOut: () => this._knockedOut(),
      crosshairPoint: (out, max) => this._screenPoint(0.5, 0.5, out, max),
      tintHold: (on) => this._tintHold(on),
      onScreen: (x, y, z, r) => this._onScreen(x, y, z, r),
      grip: null,
    };
    this.grip = new Grip(this);
    this.ctx.grip = this.grip;
    this.feel = this.ctx.feel = new Feel(this);
    this.timeline = new Timeline(this);
    this.shadows = this.ctx.shadows = new Shadows(this); // Eclipse's army and shadow powers
    this.events = new Events(this);
    this.quarry = this.isCity ? new Quarry(this) : null;
    this.rides = this.isCity ? new Rides(this) : null;
    this.activities = this.isCity ? new Activities(this) : null;
    this.missions = new Missions(this);
    this.voidAI = new VoidAI(this); // Eclipse's suit AI
    this.beacons = new Beacons({ scene: this.scene, fx: this.fx, combat: this.combat, shake: this.shake });
    this.beacons.enabled = this.isCity;
    this.beacons.setVisible(this.isCity);
    this.beacons.onLit = (b, all) => {
      this.hud?.showAlert(b.name, all ? 'The whole city is on your map!' : 'Fast travel + hero swap unlocked', 'beacon');
      emit('void', 'beacon', b.name);
      this._flash(0.5);
    };
    this.shards = this.isCity ? new Shards({ scene: this.scene, world: this.arena.world, fx: this.fx, combat: this.combat }) : null;
    if (this.shards) this.shards.onFound = (sh, n) => this._shardFound(sh, n);
    this.pickups = new Pickups({ scene: this.scene, world: this.arena.world, fx: this.fx });
    this.pickups.onPick = (type) => this._picked(type);
    this.minimap = null;
    this.net = null; // multiplayer game (set by main.js before start)
    this._mapUi = null;
    this._swapAsk = false;
    this.hero = null;
    const want = new URLSearchParams(location.search).get('hero');
    this.setHero(HEROES[want] ? want : ROSTER[0].id, true);
    this.time = 0;
    this.active = false;
    this.paused = false;
    this.lockIndex = -1;
    this.district = '';
    this._districtCand = '';
    this._districtTime = 0;
    this.reset();
  }

  /** Test arena: a few things to knock about and throw. */
  _placeArenaProps() {
    const s = this.arena.spawn;
    const types = ['bin', 'barrel', 'crate', 'cone', 'bin', 'car'];
    for (let i = 0; i < types.length; i++) {
      const T = types[i];
      const x = s.x - 6 + i * 2.4 + (T === 'car' ? 4 : 0), z = s.z + (T === 'car' ? 8 : 4);
      this.dynamics.place(T, x, this.arena.world.groundHeight(x, z, 0.3, 3) + (T === 'car' ? 0.76 : 0.5), z, T === 'car' ? Math.PI / 2 : 0);
    }
  }

  /** Training yard: a ring of practice bots (some spar back) near the start point. */
  _spawnBots() {
    const s = this.arena.spawn;
    const fx = Math.sin(s.heading), fz = -Math.cos(s.heading);
    const d = this.isCity ? 22 : 14;
    spawnBots(this.combat, this.arena.world, s.x + fx * d, s.z + fz * d, 6, 2, 5.5, s.heading + Math.PI);
  }

  /** Step-by-step controls tutorial (first game, or from Settings). */
  startTutorial(onDone) {
    this.tutorial?.finish(true);
    this.tutorial = new Tutorial(this, (skipped) => {
      this.tutorial = null;
      onDone?.(skipped);
    });
  }

  reset() {
    const s = this.arena.spawn;
    this.ctrl.teleport(s.x, s.y, s.z, s.heading);
    this.cam.snapBehind(this.ctrl.pos, s.heading, this.hero.eyeHeight);
    this.cam.setLockTarget(null);
    this.hero.channelEnd();
    this.hero.hp = this.hero.maxHp;
    this.hero.ko = 0;
    this.lockIndex = -1;
    this.grip?.reset(this.hero);
    this._unfreeze();
    this.events.clear();
    this.quarry?.clear();
    this.rides?.clear();
    this.activities?.clear();
    this.missions?.clear();
    this.pickups?.clear();
    this.buffPower = this.buffShield = 0;
    this.feel.reset();
    this.shadows.clear();
    this.enemies.clear();
    this.buildings.clear();
    this.traffic.clear();
    this.civilians.clear();
    this.dynamics.clear();
    this.hero.rig.release();
    if (!this.isCity) this._placeArenaProps();
    for (const t of this.combat.targets) t.spawnAt(t.home.x, t.home.y, t.home.z, t.heading);
  }

  /** Show HUD + controls and start receiving input. */
  start(onQuit, resume = false) {
    this.onQuit = onQuit;
    this.active = true;
    this.hud = new Hud({
      onPause: () => this.pause(),
      onView: () => this.toggleView(),
      onEmote: () => this.openEmotes(),
      onStats: () => this.openStats(),
      onMap: () => this.openMap(),
    });
    this.buildings.hud = this.hud;
    if (this.isCity) this.minimap = new Minimap(this.hud.el.querySelector('.minimap'), this);
    this.touch = new TouchSurface(this.hud.controls);
    this.buttons = new ButtonPanel(this.hud.controls);
    this.hud.setHero(this.hero.def.name, this._noDamage(), this.hero.def.id === 'eclipse');
    this._setupButtons();
    this.hud.say(this.hero.def.catchphrase, 1800);
    this.keyboard.wantsPointerLock = true;
    this.cam.setFirst(settings.defaultView === 'first', true);
    this._offPause = on('pause-request', () => (this.paused ? null : this.pause()));
    this._offFeel = on('feel', (w, v) => {
      if (w === 'rank') {
        track('bestRank', v);
        if (v === 4) track('rankA');
      } else if (FEEL_STAT[w]) track(FEEL_STAT[w]);
    });
    this._offLevel = on('level-up', (L, n) => this._levelUp(L, n));
    this._offUpg = on('upgrades', (id) => { if (id === this.hero.def.id) this.hero.refreshMods(); });
    this.hud.setLevel(progress.level, progress.levelFrac);
    this.voidAI.attach(this.hud);
    if (resume) {
      // back from a hero swap at a beacon: same place, same city
      this.cam.snapBehind(this.ctrl.pos, this.ctrl.heading, this.hero.eyeHeight);
      this.missions.attachHud(this.hud);
      return;
    }
    this.reset();
    this.district = '';
    this._districtCand = '';
    this.missions.attachHud(this.hud);
    this._pendingNet?.attach(this);
    this._pendingNet = null;
  }

  /** Multiplayer: play this net game (called before start). */
  setNet(net) {
    this._pendingNet = net;
  }

  /** Swap the playable hero (debug button / ?hero= until character select in stage 7). */
  setHero(id, silent = false) {
    const def = HEROES[id];
    let pos = null;
    let heading = 0;
    if (this.hero) {
      this.shadows.clear();
      this.grip.reset(this.hero);
      pos = this.ctrl.pos.clone();
      heading = this.ctrl.heading;
      this.hero.dispose();
    }
    const hpFrac = this.hero ? this.hero.hp / this.hero.maxHp : 1;
    this.hero = new Hero(def, this.ctx);
    this.hero.hp = Math.max(1, Math.round(this.hero.maxHp * hpFrac));
    this.hero.applyTraversal();
    this.combat.player = this.combat.hero = this.hero;
    this._cctx.hero = this.hero;
    this._unfreeze();
    if (pos) {
      this.ctrl.teleport(pos.x, pos.y + 0.1, pos.z, heading);
      this.hero.rig.root.position.copy(pos);
    }
    this.arms.setHero(def);
    this.hero.rig.onPlay = (n) => {
      const snd = ACTION_SFX[n];
      if (snd) sfx(snd, this.ctrl.pos.x, this.ctrl.pos.y + 1, this.ctrl.pos.z, 0.8);
    };
    emit('hero-layout', def.layout || 'default');
    this.net?.heroSwapped(def.id, this.hero.rig.look | 0);
    if (this.buttons) this._setupButtons();
    this.hud?.setHero(def.name, this._noDamage(), this.hero.def.id === 'eclipse');
    this.voidAI?.heroChanged();
    if (!silent) {
      toast(def.name + ' (' + def.player + ')');
      this.hud?.say(def.catchphrase, 1800);
    }
  }

  cycleHero() {
    let i = ROSTER.indexOf(this.hero.def);
    i = (i + 1) % ROSTER.length;
    if (ROSTER[i].id === 'eclipse') i = (i + 1) % ROSTER.length; // Eclipse needs the password
    this.setHero(ROSTER[i].id);
  }

  /** Build all heroes once so every shader and buffer is ready before play. */
  prewarmHeroes() {
    const list = [];
    for (const def of ROSTER) {
      if (def === this.hero.def) continue;
      const h = new Hero(def, this.ctx);
      h.rig.root.position.copy(this.ctrl.pos);
      list.push(h);
    }
    this.arms.prewarm(ROSTER, this.gr);
    this.combat.warm();
    this.crowd.warm();
    const done = this.shadows.warm();
    return () => { list.forEach((h) => h.dispose()); done(); };
  }

  _setupButtons() {
    const def = this.hero.def;
    const layout = def.layout || 'default';
    if (this.buttons.layoutName !== layout) this.buttons.setLayout(layout);
    const P = def.powers;
    for (const b of ['context', 'team']) this.buttons.setVisible(b, false);
    this._ctxShown = false;
    this._ctxLabel = '';
    if (layout === 'default') {
      this.buttons.setVisible('cycle', !!P.cycle);
      this.buttons.setVisible('shield', !!P.shield);
      this.buttons.setVisible('extra', !!this.hero.extra);
      this.buttons.setVisible('punch', !!def.punch);
      if (this.hero.extra) {
        this.buttons.get('extra').setLabel(this.hero.extra.label);
        this.buttons.get('extra').setCooldown(0);
      }
      const L = def.buttons;
      for (const k of ['attack', 'special', 'ultimate', 'move', 'cycle', 'shield']) {
        const v = this.buttons.get(k);
        if (v) v.setLabel(L[k] || v.def.label);
      }
      this.buttons.get('move').setCooldown(0);
      this.buttons.get('special').setCooldown(0);
    } else {
      this.buttons.get('grip').setDisabled(false);
      this.shadows.dress();
    }
    this.buttons.setVisible('descend', this.ctrl.canFly);
  }

  /** Third person <-> first person (eye button, V, right-stick click). */
  toggleView() {
    if (!this.active || this.paused) return;
    this.cam.toggle();
    this.hud?.setViewIcon(this.cam.first);
  }

  /** Red screen edge + HUD when the hero is hurt. */
  _hurt(dmg, fx, fz) {
    this.feel.onHurt(dmg);
    if (fx !== undefined) this.hud?.hurtFrom(Math.atan2(fx - this.ctrl.pos.x, -(fz - this.ctrl.pos.z)) - this.cam.yaw);
    if (settings.haptics && navigator.vibrate) navigator.vibrate(Math.min(60, 12 + dmg * 2));
    sfx('hurt', undefined, 0, 0, Math.min(1, 0.4 + dmg / 30));
    const el = document.getElementById('fx-hurt');
    if (el) {
      el.style.transition = 'none';
      el.style.opacity = String(Math.min(1, 0.45 + dmg / 30));
      void el.offsetWidth;
      el.style.transition = '';
      el.style.opacity = '0';
    }
  }

  /** Health hit zero: fall over, brief third-person shot, respawn in 3 s. */
  _knockedOut() {
    sfx('ko_me');
    if (this.net) return this.net.onLocalKO();
    this.cam.cinematic(3.2);
    this.cam.setLockTarget(null);
    this.lockIndex = -1;
    this.hud?.showKO(true);
    // single player: losing to a boss is GAME OVER (try again / back to the city)
    const boss = this.missions.boss;
    this._gameOver = boss && !this.missions.cine ? { boss: boss.def.name, color: boss.def.color } : null;
    if (!this._gameOver) toast('Knocked out! Back in 3...');
  }

  _showGameOver() {
    const info = this._gameOver;
    this._gameOver = null;
    this.hero.ko = 0;
    if (!this.missions.boss) return this._respawn(); // the fight ended while we were down
    this.paused = true;
    this.loop.pause();
    this.touch.reset();
    releaseAllButtons();
    this.keyboard.exitPointerLock();
    sfx('fail');
    const back = () => { this.paused = false; this.loop.resume(); };
    showGameOver({ boss: info.boss, color: info.color, hero: this.hero.def }, () => {
      back();
      this._respawn();
      this.missions.retryStep();
    }, () => {
      back();
      this.missions.abandon();
      this._respawn();
    });
  }

  /**
   * Victory pose (camera swings round in first person so you can see it), then for a
   * boss or the end of the story, the VICTORY screen. info: null or { title, sub, xp, final }.
   */
  victory(info = null) {
    const h = this.hero;
    if (h.ko > 0) return;
    h.rig.play('pose', 2.2);
    if (this.cam.first) this.cam.cinematic(2.2);
    this.hud?.say(h.def.catchphrase, 1800);
    if (!info || this.net) return;
    clearTimeout(this._vicT);
    this._vicT = setTimeout(() => {
      if (!this.active || this.paused || this.hero.ko > 0) return;
      this.paused = true;
      this.loop.pause();
      this.touch.reset();
      releaseAllButtons();
      this.keyboard.exitPointerLock();
      showVictory({ ...info, hero: h.def }, () => { this.paused = false; this.loop.resume(); },
        () => showCredits(() => { this.paused = false; this.loop.resume(); }));
    }, 2300);
  }

  _respawn() {
    const h = this.hero;
    const s = this.net?.respawnPoint() || this.missions.respawnPoint() || this.arena.spawn;
    this.net?.respawned();
    h.ko = 0;
    h.hp = h.maxHp;
    h.invuln = this.net?.coop ? 5 : 2; // friends' games: time to get clear of whoever is still there
    this.ctrl.teleport(s.x, s.y, s.z, s.heading);
    this.cam.snapBehind(this.ctrl.pos, s.heading, h.eyeHeight);
    this.hud?.showKO(false);
    this.fx.ring(s.x, s.y + 0.2, s.z, 0.3, 3, 0.5, 0xffd23f, 1.5);
  }

  _flash(a) {
    const el = document.getElementById('fx-flash');
    if (!el) return;
    el.style.transition = 'none';
    el.style.opacity = String(a);
    void el.offsetWidth;
    el.style.transition = '';
    el.style.opacity = '0';
  }

  /** Tint that stays until switched off (Eclipse's control of time): '' purple, slow, fast, back. */
  _tintHold(on, kind = '') {
    const el = document.getElementById('fx-tint');
    this._tintKind = kind;
    this._tintOn = on ? kind : null;
    for (const k of ['slow', 'fast', 'back']) el?.classList.toggle(k, kind === k);
    clearTimeout(this._tintTimer);
    if (el) el.style.opacity = on ? '1' : '0';
  }

  /** Time runs again (hero swap, reset). */
  _unfreeze() {
    this.combat.frozen = false;
    this.fx.frozen = false;
    if (this.hero) this.hero.state.frozen = false;
    this.timeline.clear();
    this._tintHold(false);
  }

  /** Inside the last rendered view? */
  _onScreen(x, y, z, r) {
    this._sph.center.set(x, y, z);
    this._sph.radius = r;
    return this._frustum.intersectsSphere(this._sph);
  }

  _tint(sec, kind = '') {
    const el = document.getElementById('fx-tint');
    if (!el || this._tintOn != null) return; // Eclipse's own tint stays put
    if (this._tintKind !== kind) {
      this._tintKind = kind;
      el.classList.toggle('slow', kind === 'slow');
    }
    el.style.opacity = '1';
    clearTimeout(this._tintTimer);
    this._tintTimer = setTimeout(() => { el.style.opacity = '0'; }, sec * 1000);
  }

  stop() {
    this.resume(); // a pause menu left open (multiplayer: the host restarted the round) goes too
    this.active = false;
    clearTimeout(this._vicT);
    hideEndScreens();
    this.keyboard.wantsPointerLock = false;
    this.keyboard.exitPointerLock();
    this._offPause?.();
    this._offLevel?.();
    this._offFeel?.();
    closeEmotes();
    feats.flush(true);
    this._offUpg?.();
    this.save();
    this.missions.detachHud();
    this._mapUi?.close();
    this._mapUi = null;
    this.tutorial?.finish(true);
    this.tutorial = null;
    this.voidAI.detach();
    this.minimap?.destroy();
    this.minimap = null;
    this.hud?.destroy();
    this.hud = null;
    if (this.buildings) this.buildings.hud = null;
    this.buttons?.destroy();
    this.buttons = null;
    this.hero.channelEnd();
    this.grip.reset(this.hero);
    this.shadows.save();
    this.shadows.clear();
    const dn = this.arena.dayNight;
    if (dn?.well) { dn.well = 0; dn.apply(); } // left from inside STARWELL: give the city its light back
    this._unfreeze();
    const sp = document.getElementById('fx-speed');
    if (sp) sp.style.opacity = '0';
    this._speedFx = 0;
    this._speedQ = -1;
    this._hasPrev = false;
    releaseAllButtons();
  }

  /** Eclipse's ORBIT SHIELD (the HUD shows ∞) unless he switched it off on STAT CONTROL. */
  _noDamage() {
    return !!this.hero.def.noDamage && (this.hero.def.id !== 'eclipse' || tune.shield);
  }

  /** Eclipse's STAT CONTROL changed: new power, speed, jump and shield straight away. */
  retune() {
    const h = this.hero;
    if (h.def.id !== 'eclipse') return;
    h.refreshMods();
    h.applyTraversal();
    this.hud?.setHero(h.def.name, this._noDamage(), this.hero.def.id === 'eclipse');
  }

  /** Eclipse's STAT CONTROL, from the button next to the emotes. Stops the game like the pause menu does. */
  openStats() {
    if (this.paused || !this.active || this.hero.def.id !== 'eclipse') return;
    this.paused = true;
    closeEmotes();
    if (!this.net) this.loop.pause();
    this.touch.reset();
    releaseAllButtons();
    this.keyboard.exitPointerLock();
    showStatControl(this, () => {
      this.paused = false;
      this.loop.resume();
    });
  }

  /** Eclipse: his original outfit or the new one. Friends see it too. */
  setOutfit(old) {
    const id = this.hero.def.id;
    if (!!progress.wearing('classic', id) === old) return;
    progress.wear('classic', old ? 1 : 0, id);
    this.hero.redress();
    this.arms.setHero(this.hero.def);
    emit('void', 'outfit');
    this.net?.heroSwapped(id, this.hero.rig.look | 0);
  }

  /** Leave the pause menu from elsewhere (e.g. Settings > Play the tutorial). */
  resume() {
    for (const m of document.querySelectorAll('.pause-menu, .stat-ctl')) m.remove();
    if (!this.paused) return;
    this.paused = false;
    this.loop.resume();
  }

  pause() {
    if (this.paused || !this.active) return;
    this.paused = true;
    closeEmotes();
    // multiplayer: the menu opens but the game (and everyone else) keeps going
    if (!this.net) this.loop.pause();
    this.touch.reset();
    releaseAllButtons();
    this.keyboard.exitPointerLock();
    this.save();
    showPauseMenu({
      level: progress.level,
      points: progress.points,
      levelNow: () => progress.level,
      pointsNow: () => progress.points,
      onUpgrades: (back) => this.openUpgrades(back),
      onSettings: (back) => emit('open-settings', back, true),
      onGameSettings: this.net?.isHost ? (back) => emit('mp-game-settings', back) : null,
      onJournal: (back) => showJournal({
        heroId: this.hero.def.id,
        onClose: (changed) => {
          if (changed) this.setHero(this.hero.def.id, true); // new hat or trail
          back();
        },
      }),
      onScans: this.voidAI.on ? (back) => showScanList(this.voidAI.scanned, back) : null,
      onPhoto: this.net ? null : (back) => { this.photo = new PhotoMode(this, back); },
      onResume: () => {
        this.paused = false;
        this.loop.resume();
      },
      onQuit: () => {
        this.paused = false;
        this.loop.resume();
        this.onQuit?.();
      },
      net: this.net,
      onScore: () => emit('mp-scoreboard'),
      onMulti: this.isCity ? () => {
        this.paused = false;
        this.loop.resume();
        emit('open-multiplayer');
      } : null,
    });
  }

  // ------------------------------------------------------------------ simulation
  update(dt) {
    // Hit-stop: a few frames' pause on impact (presses stay buffered).
    if (this.combat.hitstop > 0) {
      this.combat.hitstop -= dt;
      return;
    }
    this.time += dt;
    const c = this.ctrl;
    c.beginStep();
    // boss intros and launch-pad flights hold the controls for a moment
    const locked = this.missions.locked;
    // multiplayer: another player's Eclipse froze time, so I'm frozen too (looking around still works)
    const held = !!this.net?.timeHeld;
    this._held = held;
    const hdt = dt * this.timeline.me; // ...or slowed it down
    if (locked || held) for (let i = 0; i < BUTTON_NAMES.length; i++) if (BUTTON_NAMES[i] !== 'pause') consume(BUTTON_NAMES[i]);
    // ...or his STARWELL has me staring at the stars
    const lost = this.hero.awe > 0;
    if (lost) {
      this.hero.awe -= dt;
      this.hero.channelEnd();
      for (let i = 0; i < BUTTON_NAMES.length; i++) if (BUTTON_NAMES[i] !== 'pause' && BUTTON_NAMES[i] !== 'view') consume(BUTTON_NAMES[i]);
    }
    const down = this.hero.ko > 0 || locked || held || lost;

    // Camera-relative movement.
    this.cam.forwardXZ(_fwd);
    this.cam.rightXZ(_right);
    const dx = down ? 0 : _right.x * input.moveX + _fwd.x * input.moveY;
    const dz = down ? 0 : _right.z * input.moveX + _fwd.z * input.moveY;
    c.descendHeld = input.btn.descend.held;
    c.lookPitch = this.cam.aimPitch; // flight follows where you look
    c.rushMax = this.isCity && Math.max(Math.abs(c.pos.x), Math.abs(c.pos.z)) > 830 ? 0.25 : 1; // ease off at the edge of the map
    // SPRINT: tap it on; it goes off when you stop (or tap again)
    if (consume('sprint') && !down) c.sprint = !c.sprint;
    this._sprintIdle = input.moveMag > 0.15 ? 0 : (this._sprintIdle || 0) + dt;
    if (down || (this._sprintIdle > 0.35 && !input.btn.sprint.held)) c.sprint = false;
    c.boost = c.flying && input.btn.move.held ? 1.8 : 1;
    // Dodges, slow motion, takedowns, style. wdt: how much time passes for the rest of the city.
    const wdt = dt * (held ? 1 : this.feel.step(dt, dx, dz, down, consume));
    // On a ride (Ferris wheel, rollercoaster) the seat holds the hero instead of the controller.
    const seated = this.rides?.seated && this.rides.holdSeat(c, consume);
    if (!seated && !held) {
      // Hero powers first: they can change speed, launch or dash the controller.
      if (!locked) this.hero.step(hdt);
      // Only take the JUMP press when it does something, so a press just before
      // landing stays buffered and fires on touchdown. Eclipse's FLY button is his jump.
      const jumpHeld = !down && (input.btn.jump.held || input.btn.fly.held);
      const jp = !down && c.canUseJump() ? consume('jump') || consume('fly') : false;
      // flying into a building: straight through it
      if (c.mode === MODE_FLY || (c.mode === MODE_DASH && c.canFly && this.feel.dodgeT <= 0)) this.buildings.flyThrough(c.pos, c.vel, hdt, true);
      else if (c.smashing && this.feel.dodgeT <= 0) this.buildings.flyThrough(c.pos, c.vel, hdt, true, true); // and so does sprinting into one
      c.step(hdt, dx, dz, jp, jumpHeld);
    }
    // First person: the body always faces the crosshair (other players see you aim).
    if (this.cam.fpWanted && (c.mode === MODE_GROUND || c.mode === MODE_AIR || c.mode === MODE_FLY)) c.heading = this.cam.yaw;
    if (consume('view')) this.toggleView();
    if (consume('emote')) this.openEmotes();
    this._travel(dt);
    if (c.landImpact > 18) this.shake.add(Math.min(0.5, (c.landImpact - 18) / 40));
    if (c.justJumped) sfx('jump', c.pos.x, c.pos.y, c.pos.z, 0.6);
    if (c.landImpact > 10) sfx('land', c.pos.x, c.pos.y, c.pos.z, Math.min(1, c.landImpact / 30));
    consume('move'); // MOVE held is read directly; drop stray presses

    // Fell in the sea? Climb out on the quay. Fell out of the arena? Put the hero back.
    if (this.isCity && !this.hero.giant && c.pos.x < SEA_EDGE && c.pos.y < SEA_LEVEL - 0.6) {
      const z = Math.max(-740, Math.min(740, c.pos.z));
      c.teleport(SEA_EDGE + 4, 0.2, z, Math.PI / 2);
      this.cam.snapBehind(c.pos, Math.PI / 2, this.hero.eyeHeight);
      this.hero.channelEnd();
      toast('SPLASH! Back to the quay');
    }
    if (c.pos.y < -30) this.reset();
    this.net?.preStep(dt);
    this.timeline.step(dt, wdt);
    this.combat.step(wdt, this._cctx);
    const frozen = this.combat.frozen; // Eclipse's TIME FREEZE: only he keeps moving
    this.fx.frozen = frozen;
    const tier = this.gr.tier.name;
    this.enemies.setTier(tier);
    this.dynamics.setTier(tier);
    this.traffic.setTier(tier);
    this.civilians.setTier(tier);
    this.buildings.setTier(tier);
    if (!frozen) this.enemies.update(wdt, this.hero, _fwd);
    this.shadows.step(hdt);
    if (!this.hero.giant) this.traffic.collideHero(c, c.mode === MODE_FLY || c.mode === MODE_DASH || c.rush > 0.4);
    this.dynamics.update(wdt, this.hero, frozen);
    this.buildings.update(wdt, this.hero, frozen);
    if (!frozen) {
      this.traffic.update(wdt, this.hero, _fwd, this.enemies.active);
      this.civilians.update(wdt, this.hero, _fwd, this.enemies.active);
    }
    this.events.update(wdt, frozen);
    if (this.quarry && !frozen) this.quarry.update(dt * this.timeline.scale);
    if (this.rides && !frozen) this.rides.update(dt * this.timeline.scale);
    if (this.activities) this.activities.update(dt);
    this.missions.update(wdt, frozen);
    this.beacons.update(dt, c.pos);
    this.shards?.update(dt, c.pos);
    this.pickups.update(wdt, c.pos, frozen);
    this._buffs(dt);
    this._saveT += dt;
    if (this._saveT > 20) {
      this._saveT = 0;
      this.shadows.save();
      feats.flush();
      this.save();
    }
    if (consume('map') && this.hud) this._mapAsk = true;
    this.grip.step(dt, this.hero, frozen);
    this.tutorial?.update(dt);
    if (this.hero.def.layout === 'eclipse') {
      if (down && this.grip.mode) this.grip.reset(this.hero);
      this._beaconCtx(down);
    } else this._grabThrow(down);
    if (!frozen) {
      // slow motion: loose objects only move on some of the steps
      this._physT = (this._physT || 0) + this.feel.scale;
      while (this._physT >= 0.999) { // (and FAST takes several)
        this._physT = Math.max(0, this._physT - 1);
        this.physics.step(c.pos.x, c.pos.y + this.buildings.lift0, c.pos.z);
      }
    }
    if (this.hero.ko > 0) {
      this.hero.ko -= dt;
      if (this.hero.ko <= 0) {
        if (this._gameOver) this._showGameOver();
        else this._respawn();
      }
    }
    this.arena.update?.(this.timeline.mode === T_BACK ? -dt : frozen ? 0 : dt * this.timeline.scale);
    // riding the train's roof: the carriage carries the hero along
    const train = this.arena.train;
    if (train && !c.giant && c.grounded && c.mode === MODE_GROUND && train.carry(c.pos)) this._onTrain = true;
    else this._onTrain = false;
    if (this.arena.dayNight) this.enemies.night = this.arena.dayNight.isNight;
    if (this.isCity) this._trackDistrict(dt);
    this._audio(dt);
    this.net?.postStep(dt);
    endStep();
    if (this._mapAsk) {
      this._mapAsk = false;
      this.openMap();
    }
    if (this._swapAsk) {
      this._swapAsk = false;
      if (this.active && !this.paused) emit('hero-swap'); // main.js opens hero select in swap mode
    }
  }

  // ------------------------------------------------------------------ rendering
  render(alpha, dt) {
    const c = this.ctrl;
    const gr = this.gr;
    const cam = this.camera;
    const aspect = gr.width / gr.height;
    if (cam.aspect !== aspect) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }

    if (this.active && !this.paused && !this.missions.locked) this._handleTaps();

    c.renderPos(alpha, _rp);
    const heroState = this._heroState || (this._heroState = { pos: new Vector3(), heading: 0, eye: 1.7, scale: 1, moving: false, speed: 0, altitude: 0, grounded: true, climbing: false, distance: 0, stride: 1.25, landImpact: 0 });
    heroState.pos.copy(_rp);
    heroState.heading = c.renderHeading(alpha);
    heroState.eye = this.hero.eyeHeight;
    heroState.giant = this.hero.giant ? this.shadows.big.k : 0;
    heroState.beaming = !!this.shadows.big.beams;
    heroState.moving = c.moving;
    heroState.speed = c.speed;
    heroState.altitude = c.pos.y - c.groundY;
    heroState.grounded = c.grounded;
    heroState.climbing = c.climbing;
    heroState.distance = c.distance;
    heroState.stride = this.hero.def.rig.stride || 1.25;
    heroState.landImpact = c.landImpact;
    const lx = this.paused ? 0 : input.lookX;
    const ly = this.paused ? 0 : input.lookY;
    this._aimAssist(_rp, lx !== 0 || ly !== 0 || c.moving);
    this.cam.update(dt, heroState, lx, ly);
    const cine = this.missions.applyCine(cam) || !!this.photo; // boss intro / defeat shot
    if (this.photo) this.photo.apply(cam, _rp);

    // First person: hide the body, draw the arms on top, crosshair + speed lines.
    const fp = this.cam.inFirst && !cine;
    this.hero.rig.setVisible(!fp || !!this.hero.giant); // (a titan sees his own body: only the head is hidden)
    this.fx.nearEye = fp ? cam.position : null;
    const armsOn = this.arms.update(dt, this.time, this.hero, cine || this.hero.giant ? 0 : this.cam.blend, lx, ly, aspect);
    this._speedLines(dt, _rp, fp);

    const root = this.hero.rig.root;
    root.position.copy(_rp);
    root.rotation.y = -heroState.heading;
    // knocked out: lie on the floor
    this._koTilt = (this._koTilt || 0) + ((this.hero.ko > 0 ? 1.45 : 0) - (this._koTilt || 0)) * Math.min(1, dt * 8);
    root.rotation.z = this._koTilt;
    this.hero.animate(this.photo ? this.photo.dt : this._held ? 0 : dt * this.timeline.me, this.photo ? this.photo.clock : this.time);
    if (!this.paused) this.fx.update(dt * this.feel.scale);
    const still = this.paused || this.combat.frozen ? 0 : dt * this.feel.scale;
    this.combat.render(this.paused ? 0 : dt, cam, gr.width, gr.height);
    this.enemies.render(still, cam);
    this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._pm);
    this.dynamics.render(cam, this._frustum);
    this.traffic.render(cam, this._frustum);
    this.civilians.render(still, cam, this._frustum, this._sph);
    this.events.render(still, cam, this._frustum);
    this.shadows.render(this.paused ? 0 : dt, cam, this._frustum);
    this.activities?.render(still, cam);
    this.net?.render(dt);
    this.missions.render(this.paused ? 0 : dt, cam, this._frustum);
    this.beacons.render(this.paused ? 0 : dt);
    this.shards?.render(this.paused ? 0 : dt);
    this.pickups.render(this.paused ? 0 : dt);
    this.crowd.end();
    if (this.cam.lockTarget && this.cam.lockTarget.alive === false) {
      const lp = this.cam.lockTarget.position;
      this.cam.setLockTarget(null);
      this.lockIndex = -1;
      this.feel.afterLockKO(lp.x, lp.z);
    }

    if (this.cam.lockTarget?.unseen) { // vanished into the shade: nothing left to look at
      this.cam.setLockTarget(null);
      this.lockIndex = -1;
    }

    // Lock-on reticle
    const ret = this.arena.reticle;
    const lt = this.cam.lockTarget;
    ret.visible = !!lt;
    if (lt) {
      ret.position.set(lt.position.x, lt.position.y + (lt.lockHeight ?? 1.2), lt.position.z);
      ret.quaternion.copy(cam.quaternion);
      const s = 1 + Math.sin(this.time * 6) * 0.06;
      ret.scale.set(s, s, s);
    }

    // Shadow map follows the hero; city chunks stream around the camera.
    if (this.isCity) {
      this.arena.aimSun(_rp.x, _rp.y, _rp.z);
      this.arena.stream(cam.position);
      this.arena.weather.render(this.paused ? 0 : dt, cam, this.arena.world, this.fx, _rp);
    } else {
      const sun = this.arena.sun;
      sun.target.position.copy(_rp);
      sun.position.set(_rp.x + 30, _rp.y + 60, _rp.z + 20);
    }

    // ears at the camera
    cam.getWorldDirection(_fw);
    setListener(cam.position.x, cam.position.y, cam.position.z, _fw.x, _fw.z);
    audioFrame(dt);

    if (this.hud) this._updateHud(heroState);
    this.voidAI.render(dt);

    if (armsOn) gr.render(this.scene, cam, this.arms.scene, this.arms.camera);
    else gr.render(this.scene, cam);
  }

  /** First person: gentle pull towards a target near the crosshair; crosshair glows over it. */
  _aimAssist(pos, active) {
    const cam = this.cam;
    let best = null;
    if (cam.fpWanted) {
      const fp = cam.fp;
      const cp = Math.cos(fp.pitch);
      _camF.set(Math.sin(fp.yaw) * cp, Math.sin(fp.pitch), -Math.cos(fp.yaw) * cp);
      let bestDot = Math.cos(7 * Math.PI / 180);
      const ds = this.combat.targets;
      for (let i = 0; i < ds.length; i++) {
        const t = ds[i];
        if (!t.alive || t.unseen) continue;
        _toT.set(t.position.x - fp.x, t.position.y + (t.lockHeight ?? 1.2) - fp.y, t.position.z - fp.z);
        const d = _toT.length();
        if (d < 1 || d > 80) continue;
        const dot = _toT.dot(_camF) / d;
        if (dot > bestDot) {
          bestDot = dot;
          best = t;
        }
      }
    }
    cam.assistTarget = settings.autoAim && active ? best : null;
    cam.assistStrength = 1.6;
    this.hud?.setCrosshair(cam.inFirst, this.hero.def.color, !!best || !!cam.lockTarget);
  }

  /** Speed lines instead of camera jerks for fast moves in first person. */
  _speedLines(dt, pos, fp) {
    const c = this.ctrl;
    let v = 0;
    if (c.giant) fp = false;
    if (!fp && c.sprintK > 0.5) v = 0.22;
    if (!fp && c.speed > 45 && !c.giant) v = Math.min(0.6, (c.speed - 45) / 90); // super speed
    if (fp && dt > 0) {
      if (this._hasPrev && c.rush < 0.2) {
        const jump = pos.distanceTo(_prevRp);
        if (jump / dt > 60 || jump > 3) this._jumpPulse = 0.4; // warps, rewinds, launches
      }
      v = Math.max(0, Math.min(0.7, (c.speed - 26) / 30));
      if (c.mode === MODE_DASH) v = Math.max(v, 0.6);
      if (this._jumpPulse > 0) {
        v = Math.max(v, this._jumpPulse * 2);
        this._jumpPulse -= dt;
      }
    }
    _prevRp.copy(pos);
    this._hasPrev = true;
    this._speedFx += (Math.min(0.8, v) - this._speedFx) * Math.min(1, dt * 12);
    const q = Math.round(this._speedFx * 20) / 20;
    if (q !== this._speedQ) {
      this._speedQ = q;
      const el = document.getElementById('fx-speed');
      if (el) el.style.opacity = String(q);
    }
  }

  _updateHud(heroState) {
    const h = this.hero;
    const B = this.buttons;
    if ((h.def.layout || 'default') === 'default') {
      B.get('attack').setCooldown(h.cdFrac('attack') > 0.5 ? h.cdFrac('attack') : 0);
      B.get('special').setCooldown(h.cdFrac('special'));
      B.get('move').setCooldown(h.cdFrac('move'));
      if (h.extra) B.get('extra').setCooldown(h.cdFrac('extra'));
      B.get('attack').setReady(this.feel.counterT > 0);
      const ult = B.get('ultimate');
      ult.setReady(h.ult >= 1);
      ult.setCooldown(1 - h.ult);
      const ch = h.channel;
      B.get('special').setActive(!!ch && ch.btn === 'special');
      B.get('ultimate').setActive(!!ch && !ch.btn);
    } else {
      if (!this.shadows.page) for (let i = 0; i < ECLIPSE_CD.length; i++) B.get(ECLIPSE_CD[i]).setCooldown(h.cdFrac(ECLIPSE_CD[i]));
      B.get('nova').setActive(false);
      B.get('blast').setActive(false);
      B.get('warp').setActive(h.state.warpArmed > 0);
      B.get('freeze').setActive(!!h.state.frozen);
      B.get('rewind').setActive(!!h.state.back);
      B.get('slow').setActive(h.state.tm === SLOW);
      B.get('fast').setActive(h.state.tm === FAST);
      B.get('grip').setActive(this.grip.mode);
      this.shadows.updateHud(B);
    }
    B.get('sprint').setActive(this.ctrl.sprint);
    B.get('dodge').setCooldown(Math.max(0, this.feel.dodgeCd) / 0.75);
    if (h.def.punch) B.get('punch').setReady(this.feel.counterT > 0);
    this.hud.setMeter(h.meter);
    this.hud.setLevel(progress.level, progress.levelFrac);
    this.hud.setBuff(0, this.buffPower);
    this.hud.setBuff(1, this.buffShield);
    this.hud.setHealth(h.hp / h.maxHp, h.ult, h.hurtT > 0);
    this.hud.setMinimapHeading(heroState.heading - this.cam.yaw);
    if (this.minimap) {
      const E = this.events;
      this._mmEv = E.ev || this.activities.run ? (this._mmEvP || (this._mmEvP = { x: 0, z: 0 })) : null;
      if (this._mmEv) {
        this._mmEv.x = E.mx;
        this._mmEv.z = E.mz;
      }
      this.minimap.update(heroState.pos.x, heroState.pos.z, this.cam.yaw, this._mmEv, this.missions.mapPoint());
    }
  }

  /** Full-screen city map (pauses the game). */
  openMap() {
    if (!this.isCity || this.paused || !this.active || this._mapUi) return;
    this.mapOpens = (this.mapOpens || 0) + 1; // the tutorial's map step counts these
    this.paused = true;
    this.loop.pause();
    this.touch.reset();
    releaseAllButtons();
    this.keyboard.exitPointerLock();
    const resume = () => {
      this._mapUi = null;
      this.paused = false;
      this.loop.resume();
    };
    this._mapUi = showCityMap({
      session: this,
      onClose: resume,
      onTravel: (b) => {
        resume();
        this.fastTravel(b);
      },
    });
  }

  /** Jump to a lit beacon. */
  fastTravel(b) {
    if (this.hero.ko > 0) return;
    const w = this.arena.world;
    const [x, y, z] = b.land;
    if (this.shadows.walled(this.ctrl.pos, x, y, z)) return;
    this.shadows.big.end(false);
    const gy = w.groundHeight(x, z, 0.4, y + 2);
    const heading = Math.atan2(b.x - x, -(b.z - z)) + (b.view ? Math.PI : 0);
    this.hero.channelEnd();
    this.grip.reset(this.hero);
    this.ctrl.teleport(x, gy + 0.1, z, heading);
    this.cam.snapBehind(this.ctrl.pos, heading, this.hero.eyeHeight);
    this.cam.setLockTarget(null);
    this.lockIndex = -1;
    this.traffic.clear();
    this.civilians.clear();
    this._hasPrev = false;
    this._flash(0.9);
    this.fx.burst(x, gy + 1, z, 40, 9, 0.8, 0.35, b.color, true, 0, 6);
    this.fx.ring(x, gy + 0.2, z, 1, 10, 0.6, b.color, 2, 3);
    this.hud?.showDistrict(b.name, '#' + b.color.toString(16).padStart(6, '0'));
  }

  /** Tap on an enemy = lock on; tap it again (or empty space) = release. */
  _handleTaps() {
    if (this.grip.mode && input.swipeN > 0) this.grip.onSwipe(this.hero, input.swipeX, input.swipeY);
    if (input.tapCount === 0) return;
    const t = input.taps[input.tapCount - 1];
    const w = this.gr.width;
    const h = this.gr.height;
    if (this.voidAI.tapped(t.x, t.y)) return;
    if (this.grip.mode) {
      this.grip.onTap(this.hero, t.x / w, t.y / h);
      return;
    }
    if (this.hero.wantsTap) {
      this._tapWorld(t.x / w, t.y / h);
      return;
    }
    let best = -1;
    let bestD = 95 * 95; // forgiving touch radius (px)
    const ds = this.combat.targets;
    for (let i = 0; i < ds.length; i++) {
      if (!ds[i].alive || ds[i].unseen) continue;
      _proj.copy(ds[i].position);
      _proj.y += ds[i].lockHeight;
      _proj.project(this.camera);
      if (_proj.z > 1) continue; // behind camera
      const sx = (_proj.x * 0.5 + 0.5) * w;
      const sy = (-_proj.y * 0.5 + 0.5) * h;
      const d = (sx - t.x) ** 2 + (sy - t.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0 && best !== this.lockIndex) {
      this.lockIndex = best;
      this.cam.setLockTarget(ds[best]);
    } else {
      this.lockIndex = -1;
      this.cam.setLockTarget(null);
    }
    if (this.voidAI.on) this.voidAI.scanner.tap(t.x, t.y, this.cam.lockTarget);
  }

  /** Screen point (0..1) -> standable world point (false if nothing within max). */
  _screenPoint(u, v, out, max = 220) {
    const cam = this.camera;
    _ray.set(u * 2 - 1, -(v * 2 - 1), 0.5).unproject(cam).sub(cam.position).normalize();
    const o = cam.position;
    const w = this.arena.world;
    let t = w.raycast(o.x, o.y, o.z, _ray.x, _ray.y, _ray.z, max, 0, 16);
    if (_ray.y < -0.01) t = Math.min(t, o.y / -_ray.y);
    if (t >= max) return false;
    t = Math.max(0, t - 1);
    const x = o.x + _ray.x * t, z = o.z + _ray.z * t;
    const y = o.y + _ray.y * t;
    const gy = w.groundHeight(x, z, 0.4, y + 0.5);
    out.set(x, Math.max(gy, y - 0.9), z);
    return true;
  }

  /** Tap on the screen -> world point for the hero (Eclipse's Warp Step). */
  _tapWorld(u, v) {
    if (this._screenPoint(u, v, _tapP)) this.hero.def.onTapPoint?.(this.hero, _tapP.x, _tapP.y, _tapP.z);
  }

  /** CONTEXT button: GRAB a bin, crate or (strong heroes) a car; press again to THROW. */
  /** Rides, subway and race take the context button when you're at one. */
  _ridesCtx(down) {
    if (!this.rides || this.dynamics.held || this.grip?.mode) return false;
    const l = this.rides.ctx(down, consume);
    if (l === null || (l === '' && !this.rides.seated)) {
      const al = this.activities.ctx(down, consume);
      if (!al) return false;
      this._setCtx(al);
      return true;
    }
    this._setCtx(l);
    return true;
  }

  /** A worn-out enemy right here: the button becomes TAKEDOWN. */
  _takedownCtx(down) {
    if (this.dynamics.held || this.grip?.mode || this.rides?.seated) return false;
    const l = this.feel.ctx(down, consume);
    if (!l) return false;
    this._setCtx(l);
    return true;
  }

  _grabThrow(down) {
    if (this.net?.reviveCtx(down)) return;
    if (this._takedownCtx(down)) return;
    if (this._ridesCtx(down)) return;
    const dyn = this.dynamics, h = this.hero, p = this.ctrl.pos;
    const strong = (h.def.stats.power ?? 3) >= 4;
    let label = '';
    let near = null, car = null;
    if (down) {
      if (dyn.held) {
        dyn.dropHeld();
        h.rig.release();
      }
    } else if (dyn.held) label = 'THROW';
    else {
      near = dyn.nearest(p.x, p.y, p.z, 1.6, strong);
      if (!near && strong) car = this.traffic.nearestStopped(p.x, p.y, p.z, 1.4);
      if (near || car) label = 'GRAB';
    }
    const swap = label === '' && !down && this.beacons.near !== null;
    if (swap) label = 'SWAP HERO';
    const pressed = consume('context');
    if (pressed && swap) {
      this._swapAsk = true;
    } else if (pressed && !down) {
      if (dyn.held) {
        const a = h.aim;
        track('throws');
        dyn.throwHeld(a.x, Math.max(a.y, -0.2) + 0.12, a.z, 28);
        h.rig.release();
        h.rig.play('throw', 0.35);
        this.shake.add(0.15);
        label = '';
      } else if (near || car) {
        const r = near || this.traffic.launchCar(car, 0, 0, 0);
        dyn.grab(r);
        h.rig.hold('lift');
        if (r.T.car) this.hud?.say('HNNNGH!', 900);
        label = 'THROW';
      }
    }
    this._setCtx(label);
  }

  /** Eclipse has no grab button: the CONTEXT button only swaps heroes at a lit beacon. */
  _beaconCtx(down) {
    if (this.net?.reviveCtx(down)) return;
    if (this._takedownCtx(down)) return;
    if (this._ridesCtx(down)) return;
    const swap = !down && this.beacons.near !== null && !this.grip.mode;
    if (consume('context') && swap) this._swapAsk = true;
    this._setCtx(swap ? 'SWAP HERO' : '');
  }

  _setCtx(label) {
    const show = label !== '';
    if (this.buttons && (show !== this._ctxShown || label !== this._ctxLabel)) {
      this._ctxShown = show;
      this._ctxLabel = label;
      this.buttons.setVisible('context', show);
      if (show) this.buttons.get('context')?.setLabel(label);
      this.buttons.get('context')?.setReady(label === 'TAKEDOWN');
    }
  }

  /** Music, ambience and the TIME FREEZE sweep follow what's going on. */
  _audio(dt) {
    const fr = this.combat.frozen;
    if (fr !== this._sndFrozen) {
      if (this._sndFrozen !== undefined) sfx(fr ? 'freeze' : 'unfreeze');
      this._sndFrozen = fr;
    }
    this._audioT = (this._audioT || 0) - dt;
    if (this._audioT > 0) return;
    this._audioT = 0.5;
    const c = this.ctrl;
    const d = DISTRICTS[this.district];
    const high = c.pos.y > 250;
    const boss = !!this.missions.boss;
    setMusic(boss ? 'boss' : high ? 'fortress' : d ? d.music : 'downtown');
    setAmbience(high || c.pos.y - c.groundY > 70 ? 'sky' : d ? d.id : 'downtown');
    // the combat layer: angry enemies close by (or a boss)
    let n = 0;
    const es = this.enemies.active;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.alive || !e.aggro) continue;
      if ((e.position.x - c.pos.x) ** 2 + (e.position.z - c.pos.z) ** 2 < 75 * 75) n++;
    }
    setCombat(boss ? 1 : n >= 3 ? 1 : n / 3);
  }

  /** District banner when the hero settles in a new district for a moment. */
  _trackDistrict(dt) {
    const d = districtAt(this.ctrl.pos.x, this.ctrl.pos.z);
    if (d !== this._districtCand) {
      this._districtCand = d;
      this._districtTime = 0;
    }
    this._districtTime += dt;
    if (d !== this.district && (this._districtTime > 0.6 || !this.district)) {
      this.district = d;
      const def = DISTRICTS[d];
      if (this.hud) this.hud.showDistrict(def.name, '#' + def.palette.accent.toString(16).padStart(6, '0'));
      if (mapState.reveal(d)) toast(def.name + ' added to your map');
    }
  }

  // ------------------------------------------------------------------ progression
  /** XP for anything the hero does. quiet: no popup (small amounts, e.g. knockouts). */
  gainXp(n, quiet = false) {
    if (!(n > 0)) return;
    n = Math.round(n * (progress.fortune || 1)); // Fortune upgrade
    this.xp += n;
    progress.addXp(n);
    if (!quiet) {
      const p = this.ctrl.pos;
      this.combat.popups.word(p.x, p.y + 2.9, p.z, `+${n} XP`, '#7cff6a');
    }
  }

  _levelUp(L, n) {
    const h = this.hero;
    h.hp = h.maxHp;
    this._flash(0.4);
    const p = this.ctrl.pos;
    this.fx.burst(p.x, p.y + 1, p.z, 40, 9, 0.8, 0.3, 0xffd23f, true, 0, 6);
    this.fx.ring(p.x, p.y + 0.2, p.z, 0.5, 8, 0.6, 0x7cff6a, 2, 3);
    this.combat.popups.word(p.x, p.y + 3.4, p.z, 'LEVEL UP!', '#ffd23f', true);
    if (!this.missions.active || !this.missions.boss) this.hud?.showAlert(`LEVEL ${L}`, `+${n * 2} upgrade points · spend them in Pause › Upgrades`, 'win', 'LEVEL UP!');
    else toast(`LEVEL ${L}! +${n * 2} upgrade points`);
  }

  _shardFound(sh, n) {
    sfx('shard');
    emit('void', 'shard', n);
    track('shards');
    this.gainXp(50, true);
    toast(`Data shard ${n}/${SHARD_COUNT} · +50 XP`);
    if (n === SHARD_COUNT) {
      this.gainXp(1000);
      this.hud?.showAlert('ALL 50 DATA SHARDS!', '+1000 XP · You found every shard in Novaport!', 'win', 'COLLECTOR!');
    } else if (progress.shardBank >= 2 && progress.shardBank < 4) {
      this.hud?.say('New colours can be unlocked in Upgrades!', 2200);
    }
  }

  _picked(type) {
    sfx('pickup');
    const h = this.hero, p = this.ctrl.pos;
    track('pickups');
    if (type === PICKUP_HEALTH) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.4);
    else if (type === PICKUP_POWER) this.buffPower = 15;
    else if (type === PICKUP_SHIELD) this.buffShield = 10;
    const info = PICKUP_INFO[type];
    this.combat.popups.word(p.x, p.y + 2.8, p.z, info.name + '!', info.css, true);
  }

  /** Pickup timers -> damage multiplier and invulnerability. */
  _buffs(dt) {
    const h = this.hero;
    if (this.buffPower > 0) this.buffPower = Math.max(0, this.buffPower - dt);
    if (this.buffShield > 0) {
      this.buffShield = Math.max(0, this.buffShield - dt);
      h.invuln = Math.max(h.invuln, Math.min(0.2, this.buffShield));
      if (Math.random() < dt * 14) {
        const p = this.ctrl.pos, a = Math.random() * 6.283;
        this.fx.particle(p.x + Math.cos(a) * 0.7, p.y + 0.3 + Math.random() * 1.6, p.z + Math.sin(a) * 0.7, 0, 1.6, 0, 0.5, 0.14, 0.04, 0xffd23f, true);
      }
    }
    this.combat.dmgMul = h.dmgMul * (this.buffPower > 0 ? 1.5 : 1) * this.feel.mul;
  }

  /** Distance and height records, and the trail from the Wardrobe. */
  _travel(dt) {
    const c = this.ctrl;
    if (c.speed > 2 && c.speed < 200) this._dist = (this._dist || 0) + c.speed * dt;
    if (this.hero.rig.trail && !this.hero.rig.cloaked) trailStep(this.fx, this.hero.rig.trail, c, dt);
    this._statT = (this._statT || 0) + dt;
    if (this._statT < 1) return;
    this._statT = 0;
    if (this._dist > 1) {
      track('dist', Math.round(this._dist));
      this._dist = 0;
    }
    if (this.isCity) track('maxHeight', Math.round(c.pos.y));
  }

  openEmotes() {
    if (!this.active || this.paused) return;
    toggleEmotes(this.hud.el, (e) => this.emote(e.id));
  }

  emote(id) {
    const h = this.hero;
    if (!this.active || this.paused || h.ko > 0 || h.channel || !this.ctrl.grounded) return;
    h.rig.play(id);
    if (this.cam.first) this.cam.cinematic(h.rig.a.actionDur);
    track('emotes');
  }

  /** Autosave (single player city only). */
  save() {
    if (this.net) return; // Continue always loads single player (XP and unlocks save anyway)
    if (this.active) writeSave(this);
  }

  /** Continue from a save: put the hero back where they were. */
  restore(sv) {
    const w = this.arena.world;
    const gy = w.groundHeight(sv.x, sv.z, 0.4, sv.y + 1.5);
    this.ctrl.teleport(sv.x, Math.max(gy, sv.y) + 0.15, sv.z, sv.heading || 0);
    this.cam.setFirst(!!sv.first, true);
    this.cam.snapBehind(this.ctrl.pos, sv.heading || 0, this.hero.eyeHeight);
    this.hud?.setViewIcon(this.cam.first);
    this._hasPrev = false;
  }

  /** Upgrades screen (from the pause menu). back() returns to the pause menu. */
  openUpgrades(back) {
    showUpgrades({
      heroId: this.hero.def.id,
      onClose: (changed) => {
        if (changed.has(this.hero.def.id)) this.setHero(this.hero.def.id, true); // rebuild in the new colours
        else this.hero.refreshMods();
        back?.();
      },
    });
  }

  entityCount() {
    return 1 + this.combat.targets.length + this.fx.liveCount;
  }
}
