// A single-player play session: a hero in Novaport City (or the test arena with ?arena).
// Owns the 3D world, the hero, the power effects, the camera and the in-game HUD/controls.
import { PerspectiveCamera, Vector3 } from 'three';
import { DISTRICTS, districtAt, SEA_EDGE, SEA_LEVEL } from '../world/map.js';
import { CharacterController } from '../heroes/controller.js';
import { Hero } from '../heroes/heroBase.js';
import { ROSTER, HEROES } from '../heroes/registry.js';
import { Effects } from '../fx/effects.js';
import { ThirdPersonCamera } from '../camera/thirdPerson.js';
import { CameraShake } from '../camera/shake.js';
import { input, consume, endStep, releaseAllButtons } from '../input/inputState.js';
import { TouchSurface } from '../input/touch.js';
import { ButtonPanel } from '../input/buttons.js';
import { Hud, showPauseMenu } from '../ui/hud.js';
import { toast } from '../ui/dom.js';
import { on, emit } from '../core/events.js';

const _fwd = new Vector3();
const _right = new Vector3();
const _rp = new Vector3();
const _proj = new Vector3();
const _ray = new Vector3();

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
    this.cam = new ThirdPersonCamera(this.camera, this.arena.world, this.shake);

    this.fx = new Effects(this.scene, this.arena.world);
    this.ctrl = new CharacterController(this.arena.world);
    this.ctx = {
      scene: this.scene,
      fx: this.fx,
      world: this.arena.world,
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
    };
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

  reset() {
    const s = this.arena.spawn;
    this.ctrl.teleport(s.x, s.y, s.z, s.heading);
    this.cam.snapBehind(this.ctrl.pos, s.heading, this.hero.eyeHeight);
    this.cam.setLockTarget(null);
    this.hero.channelEnd();
    this.lockIndex = -1;
  }

  /** Show HUD + controls and start receiving input. */
  start(onQuit) {
    this.onQuit = onQuit;
    this.active = true;
    this.hud = new Hud({
      onPause: () => this.pause(),
      onView: () => toast('First-person view arrives in stage 8'),
      onMap: () => toast('The city map arrives in stage 14'),
    });
    this.touch = new TouchSurface(this.hud.controls);
    this.buttons = new ButtonPanel(this.hud.controls);
    this._setupButtons();
    this.hud.say(this.hero.def.catchphrase, 1800);
    this.keyboard.wantsPointerLock = true;
    this._offPause = on('pause-request', () => (this.paused ? null : this.pause()));
    this.reset();
    this.district = '';
    this._districtCand = '';
  }

  /** Swap the playable hero (debug button / ?hero= until character select in stage 7). */
  setHero(id, silent = false) {
    const def = HEROES[id];
    let pos = null;
    let heading = 0;
    if (this.hero) {
      pos = this.ctrl.pos.clone();
      heading = this.ctrl.heading;
      this.hero.dispose();
    }
    this.hero = new Hero(def, this.ctx);
    this.hero.applyTraversal();
    if (pos) {
      this.ctrl.teleport(pos.x, pos.y + 0.1, pos.z, heading);
      this.hero.rig.root.position.copy(pos);
    }
    emit('hero-layout', def.layout || 'default');
    clearTimeout(this._tintTimer);
    const tint = document.getElementById('fx-tint');
    if (tint) tint.style.opacity = '0';
    if (this.buttons) this._setupButtons();
    if (!silent) {
      toast(def.name + ' (' + def.player + ')');
      this.hud?.say(def.catchphrase, 1800);
    }
  }

  cycleHero() {
    const i = ROSTER.indexOf(this.hero.def);
    this.setHero(ROSTER[(i + 1) % ROSTER.length].id);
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
    return () => list.forEach((h) => h.dispose());
  }

  _setupButtons() {
    const def = this.hero.def;
    const layout = def.layout || 'default';
    if (this.buttons.layoutName !== layout) this.buttons.setLayout(layout);
    const P = def.powers;
    for (const b of ['context', 'team']) this.buttons.setVisible(b, false);
    if (layout === 'default') {
      this.buttons.setVisible('cycle', !!P.cycle);
      this.buttons.setVisible('shield', !!P.shield);
      const L = def.buttons;
      for (const k of ['attack', 'special', 'ultimate', 'move', 'cycle', 'shield']) {
        const v = this.buttons.get(k);
        if (v) v.setLabel(L[k] || v.def.label);
      }
      this.buttons.get('move').setCooldown(0);
      this.buttons.get('special').setCooldown(0);
    } else {
      this.buttons.get('grip').setDisabled(true);
    }
    this.buttons.setVisible('descend', this.ctrl.canFly);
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

  _tint(sec) {
    const el = document.getElementById('fx-tint');
    if (!el) return;
    el.style.opacity = '1';
    clearTimeout(this._tintTimer);
    this._tintTimer = setTimeout(() => { el.style.opacity = '0'; }, sec * 1000);
  }

  stop() {
    this.active = false;
    this.keyboard.wantsPointerLock = false;
    this.keyboard.exitPointerLock();
    this._offPause?.();
    this.hud?.destroy();
    this.hud = null;
    this.buttons = null;
    this.hero.channelEnd();
    clearTimeout(this._tintTimer);
    const tint = document.getElementById('fx-tint');
    if (tint) tint.style.opacity = '0';
    releaseAllButtons();
  }

  pause() {
    if (this.paused || !this.active) return;
    this.paused = true;
    this.loop.pause();
    this.touch.reset();
    releaseAllButtons();
    this.keyboard.exitPointerLock();
    showPauseMenu({
      onResume: () => {
        this.paused = false;
        this.loop.resume();
      },
      onQuit: () => {
        this.paused = false;
        this.loop.resume();
        this.onQuit?.();
      },
    });
  }

  // ------------------------------------------------------------------ simulation
  update(dt) {
    this.time += dt;
    const c = this.ctrl;
    c.beginStep();

    // Camera-relative movement.
    this.cam.forwardXZ(_fwd);
    this.cam.rightXZ(_right);
    const dx = _right.x * input.moveX + _fwd.x * input.moveY;
    const dz = _right.z * input.moveX + _fwd.z * input.moveY;
    c.descendHeld = input.btn.descend.held;
    c.lookPitch = this.cam.pitch + 0.2; // the camera's resting pitch counts as level
    c.boost = c.flying && input.btn.move.held ? 1.8 : 1;
    // Hero powers first: they can change speed, launch or dash the controller.
    this.hero.step(dt);
    // Only take the JUMP press when it does something, so a press just before
    // landing stays buffered and fires on touchdown. Eclipse's FLY button is his jump.
    const jumpHeld = input.btn.jump.held || input.btn.fly.held;
    const jp = c.canUseJump() ? consume('jump') || consume('fly') : false;
    c.step(dt, dx, dz, jp, jumpHeld);
    if (c.landImpact > 18) this.shake.add(Math.min(0.5, (c.landImpact - 18) / 40));
    consume('move'); // MOVE held is read directly; drop stray presses

    // Fell in the sea? Climb out on the quay. Fell out of the arena? Put the hero back.
    if (this.isCity && c.pos.x < SEA_EDGE && c.pos.y < SEA_LEVEL - 0.6) {
      const z = Math.max(-740, Math.min(740, c.pos.z));
      c.teleport(SEA_EDGE + 4, 0.2, z, Math.PI / 2);
      this.cam.snapBehind(c.pos, Math.PI / 2, this.hero.eyeHeight);
      this.hero.channelEnd();
      toast('SPLASH! Back to the quay');
    }
    if (c.pos.y < -30) this.reset();
    this.arena.update?.(dt);
    if (this.isCity) this._trackDistrict(dt);
    endStep();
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

    if (this.active && !this.paused) this._handleTaps();

    c.renderPos(alpha, _rp);
    const heroState = this._heroState || (this._heroState = { pos: new Vector3(), heading: 0, eye: 1.7, scale: 1, moving: false, speed: 0, altitude: 0, grounded: true, climbing: false });
    heroState.pos.copy(_rp);
    heroState.heading = c.renderHeading(alpha);
    heroState.eye = this.hero.eyeHeight;
    heroState.moving = c.moving;
    heroState.speed = c.speed;
    heroState.altitude = c.pos.y - c.groundY;
    heroState.grounded = c.grounded;
    heroState.climbing = c.climbing;
    this.cam.update(dt, heroState, this.paused ? 0 : input.lookX, this.paused ? 0 : input.lookY);

    const root = this.hero.rig.root;
    root.position.copy(_rp);
    root.rotation.y = -heroState.heading;
    this.hero.animate(dt, this.time);
    if (!this.paused) this.fx.update(dt);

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
    } else {
      const sun = this.arena.sun;
      sun.target.position.copy(_rp);
      sun.position.set(_rp.x + 30, _rp.y + 60, _rp.z + 20);
    }

    if (this.hud) this._updateHud(heroState);

    gr.render(this.scene, cam);
  }

  _updateHud(heroState) {
    const h = this.hero;
    const B = this.buttons;
    if ((h.def.layout || 'default') === 'default') {
      B.get('attack').setCooldown(h.cdFrac('attack') > 0.5 ? h.cdFrac('attack') : 0);
      B.get('special').setCooldown(h.cdFrac('special'));
      B.get('move').setCooldown(h.cdFrac('move'));
      const ult = B.get('ultimate');
      ult.setReady(h.ult >= 1);
      ult.setCooldown(1 - h.ult);
      const ch = h.channel;
      B.get('special').setActive(!!ch && ch.btn === 'special');
      B.get('ultimate').setActive(!!ch && !ch.btn);
    } else {
      for (let i = 0; i < ECLIPSE_CD.length; i++) B.get(ECLIPSE_CD[i]).setCooldown(h.cdFrac(ECLIPSE_CD[i]));
      B.get('warp').setActive(h.state.warpArmed > 0);
      B.get('freeze').setActive(h.state.freezeT > 0);
    }
    this.hud.setMeter(h.meter);
    this.hud.setMinimapHeading(heroState.heading - this.cam.yaw);
  }

  /** Tap on an enemy = lock on; tap it again (or empty space) = release. */
  _handleTaps() {
    if (input.tapCount === 0) return;
    const t = input.taps[input.tapCount - 1];
    const w = this.gr.width;
    const h = this.gr.height;
    if (this.hero.wantsTap) {
      this._tapWorld(t.x / w, t.y / h);
      return;
    }
    let best = -1;
    let bestD = 95 * 95; // forgiving touch radius (px)
    const ds = this.arena.dummies;
    for (let i = 0; i < ds.length; i++) {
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
  }

  /** Screen point (0..1) -> world point, passed to the hero (Eclipse's Warp Step). */
  _tapWorld(u, v) {
    const cam = this.camera;
    _ray.set(u * 2 - 1, -(v * 2 - 1), 0.5).unproject(cam).sub(cam.position).normalize();
    const o = cam.position;
    const w = this.arena.world;
    const max = 220;
    let t = w.raycast(o.x, o.y, o.z, _ray.x, _ray.y, _ray.z, max, 0, 16);
    if (_ray.y < -0.01) t = Math.min(t, o.y / -_ray.y);
    if (t >= max) return;
    t = Math.max(0, t - 1);
    const x = o.x + _ray.x * t, z = o.z + _ray.z * t;
    const y = o.y + _ray.y * t;
    const gy = w.groundHeight(x, z, 0.4, y + 0.5);
    this.hero.def.onTapPoint?.(this.hero, x, Math.max(gy, y - 0.9), z);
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
    }
  }

  entityCount() {
    return 1 + this.arena.dummies.length + this.fx.liveCount;
  }
}
