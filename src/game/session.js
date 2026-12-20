// A single-player play session: the test hero in Novaport City (or the test arena with ?arena).
// Owns the 3D world, the hero, the camera and the in-game HUD/controls.
import { PerspectiveCamera, Vector3 } from 'three';
import { DISTRICTS, districtAt, SEA_EDGE, SEA_LEVEL } from '../world/map.js';
import { buildTestHero } from '../heroes/testHero.js';
import { CharacterController } from '../heroes/controller.js';
import { TRAVERSAL, TRAVERSAL_ORDER } from '../heroes/traversal.js';
import { ThirdPersonCamera } from '../camera/thirdPerson.js';
import { CameraShake } from '../camera/shake.js';
import { input, consume, endStep, releaseAllButtons } from '../input/inputState.js';
import { TouchSurface } from '../input/touch.js';
import { ButtonPanel } from '../input/buttons.js';
import { Hud, showPauseMenu } from '../ui/hud.js';
import { toast } from '../ui/dom.js';
import { on } from '../core/events.js';

const _fwd = new Vector3();
const _right = new Vector3();
const _rp = new Vector3();
const _proj = new Vector3();

const SPECIAL_COOLDOWN = 3;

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

    this.hero = buildTestHero();
    this.scene.add(this.hero.root);
    const want = new URLSearchParams(location.search).get('trav');
    this.travName = TRAVERSAL[want] ? want : 'agile';
    this.ctrl = new CharacterController(this.arena.world, TRAVERSAL[this.travName]);
    this.specialCd = 0;
    this.ultCharge = 0;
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
    // Test hero: no cycle/context/team buttons yet; DOWN only for flyers.
    for (const b of ['cycle', 'context', 'team']) this.buttons.setVisible(b, false);
    this.buttons.setVisible('descend', this.ctrl.canFly);
    this.keyboard.wantsPointerLock = true;
    this._offPause = on('pause-request', () => (this.paused ? null : this.pause()));
    this.reset();
    this.district = '';
    this._districtCand = '';
  }

  /** Switch the test hero's traversal style (debug overlay button). */
  cycleTraversal() {
    const i = (TRAVERSAL_ORDER.indexOf(this.travName) + 1) % TRAVERSAL_ORDER.length;
    this.setTraversal(TRAVERSAL_ORDER[i]);
  }

  setTraversal(name) {
    this.travName = name;
    this.ctrl.setParams(TRAVERSAL[name]);
    this.buttons?.setVisible('descend', this.ctrl.canFly);
    toast('Traversal: ' + TRAVERSAL[name].label);
  }

  stop() {
    this.active = false;
    this.keyboard.wantsPointerLock = false;
    this.keyboard.exitPointerLock();
    this._offPause?.();
    this.hud?.destroy();
    this.hud = null;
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
    // Only take the JUMP press when it does something, so a press just before
    // landing stays buffered and fires on touchdown.
    const jp = c.canUseJump() ? consume('jump') : false;
    c.step(dt, dx, dz, jp, input.btn.jump.held);
    if (c.landImpact > 18) this.shake.add(Math.min(0.5, (c.landImpact - 18) / 40));

    // Placeholder actions so every button gives feedback until combat lands (stage 9).
    if (consume('attack')) {
      this.hero.punch();
      this.shake.add(0.12);
      this.ultCharge = Math.min(1, this.ultCharge + 0.08);
    }
    if (this.specialCd > 0) this.specialCd = Math.max(0, this.specialCd - dt);
    if (consume('special') && this.specialCd === 0) {
      this.specialCd = SPECIAL_COOLDOWN;
      this.shake.add(0.3);
    }
    if (consume('ultimate') && this.ultCharge >= 1) {
      this.ultCharge = 0;
      this.shake.add(0.8);
      toast('ULTIMATE! (effects arrive with the real heroes)');
    }
    // MOVE: hold to boost while flying (handled above), otherwise a quick dash
    // (placeholder until each hero's own move ability in stage 6).
    if (!c.flying && consume('move')) {
      const mx = Math.hypot(dx, dz) > 0.2 ? dx : Math.sin(c.heading);
      const mz = Math.hypot(dx, dz) > 0.2 ? dz : -Math.cos(c.heading);
      c.dash(mx, mz, 28, 0.2);
      this.shake.add(0.15);
    }

    // Fell in the sea? Climb out on the quay. Fell out of the arena? Put the hero back.
    if (this.isCity && c.pos.x < SEA_EDGE && c.pos.y < SEA_LEVEL - 0.6) {
      const z = Math.max(-740, Math.min(740, c.pos.z));
      c.teleport(SEA_EDGE + 4, 0.2, z, Math.PI / 2);
      this.cam.snapBehind(c.pos, Math.PI / 2, this.hero.eyeHeight);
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

    const root = this.hero.root;
    root.position.copy(_rp);
    root.rotation.y = -heroState.heading;
    this.hero.animate(c, dt, this.time);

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

    if (this.hud) {
      this.buttons.get('special').setCooldown(this.specialCd / SPECIAL_COOLDOWN);
      const ult = this.buttons.get('ultimate');
      ult.setReady(this.ultCharge >= 1);
      ult.setCooldown(1 - this.ultCharge);
      this.hud.setMinimapHeading(heroState.heading - this.cam.yaw);
    }

    gr.render(this.scene, cam);
  }

  /** Tap on an enemy = lock on; tap it again (or empty space) = release. */
  _handleTaps() {
    if (input.tapCount === 0) return;
    const t = input.taps[input.tapCount - 1];
    const w = this.gr.width;
    const h = this.gr.height;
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
    return 1 + this.arena.dummies.length;
  }
}
