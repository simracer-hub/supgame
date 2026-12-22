// Multi-touch surface: floating (or fixed) joystick on the left half, camera drag on
// the right half, quick taps (lock-on / Eclipse targeting) and a two-finger tap to pause.
// Every pointer is tracked by its id, so moving, looking and pressing buttons all work
// at the same time. Buttons are separate elements above this layer.
import { input, addLook, addTap, addSwipe, setSource } from './inputState.js';
import { settings } from '../core/settings.js';
import { emit, on } from '../core/events.js';
import { ui } from '../ui/uiScale.js';

const JOY_BASE_RADIUS = 64; // px from base centre to full deflection (iPad; scaled with the HUD)
const DEADZONE = 0.12;
const LOOK_RAD_PER_PX = 0.0088;
const TAP_MAX_MS = 260;
const TAP_MAX_MOVE = 14;
const SWIPE_MS = 260; // a flick faster than this (GRIP mode) throws instead of turning the camera
const SWIPE_MIN = 40;

export class TouchSurface {
  constructor(parent) {
    const el = document.createElement('div');
    el.className = 'touch-layer';
    parent.appendChild(el);
    this.el = el;

    this.joy = document.createElement('div');
    this.joy.className = 'joy';
    this.joy.innerHTML = '<div class="joy-base"></div><div class="joy-knob"></div>';
    parent.appendChild(this.joy);
    this.joyBase = this.joy.querySelector('.joy-base');
    this.joyKnob = this.joy.querySelector('.joy-knob');

    this.joyId = -1;
    this.joyCx = 0;
    this.joyCy = 0;
    this.cams = new Map(); // pointerId -> { x, y, sx, sy, t, moved }
    this.recentDowns = []; // for two-finger tap detection: { id, t, x, y, moved }
    this.enabled = true;
    this.placeFixedJoystick();

    el.addEventListener('pointerdown', (e) => this.down(e), { passive: false });
    el.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    el.addEventListener('pointerup', (e) => this.up(e), { passive: false });
    el.addEventListener('pointercancel', (e) => this.up(e, true), { passive: false });
    el.addEventListener('lostpointercapture', (e) => this.up(e, true), { passive: false });
    window.addEventListener('resize', () => this.placeFixedJoystick());
    on('uiscale', () => this.placeFixedJoystick());
  }

  get leftHanded() {
    return settings.leftHanded;
  }

  isJoystickSide(x) {
    const half = window.innerWidth * 0.5;
    return this.leftHanded ? x > half : x < half;
  }

  placeFixedJoystick() {
    // Resting position (fixed mode, and where the faded floating stick sits).
    const w = window.innerWidth;
    const h = window.innerHeight;
    const m = 170 * ui.hud; // the HUD is drawn smaller on phones
    const x = this.leftHanded ? w - m : m;
    const y = h - m;
    this.restX = x;
    this.restY = y;
    if (this.joyId < 0) this._showJoy(x, y, 0, 0, false);
  }

  _showJoy(cx, cy, kx, ky, active) {
    const k = 1 / ui.hud; // screen px -> HUD px
    this.joyBase.style.transform = `translate(${cx * k}px, ${cy * k}px)`;
    this.joyKnob.style.transform = `translate(${(cx + kx) * k}px, ${(cy + ky) * k}px)`;
    this.joy.classList.toggle('active', active);
  }

  down(e) {
    if (!this.enabled) return;
    e.preventDefault();
    if (e.pointerType === 'touch' || e.pointerType === 'pen') setSource('touch');
    try { this.el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const x = e.clientX;
    const y = e.clientY;
    const now = performance.now();
    this._trackForPause(e.pointerId, now, x, y);

    if (this.joyId < 0 && this.isJoystickSide(x) && e.pointerType !== 'mouse') {
      this.joyId = e.pointerId;
      this.joyStartX = x;
      this.joyStartY = y;
      this.joyStartT = now;
      this.joyMoved = false;
      if (settings.floatingJoystick) {
        this.joyCx = x;
        this.joyCy = y;
      } else {
        this.joyCx = this.restX;
        this.joyCy = this.restY;
      }
      this._updateJoy(x, y);
      return;
    }
    this.cams.set(e.pointerId, { x, y, sx: x, sy: y, t: now, moved: false, plx: 0, ply: 0, held: false });
  }

  move(e) {
    if (e.pointerId === this.joyId) {
      e.preventDefault();
      if (!this.joyMoved && Math.hypot(e.clientX - this.joyStartX, e.clientY - this.joyStartY) > TAP_MAX_MOVE) {
        this.joyMoved = true;
        this._markMoved(e.pointerId, true);
      }
      this._updateJoy(e.clientX, e.clientY);
      return;
    }
    const c = this.cams.get(e.pointerId);
    if (!c) return;
    e.preventDefault();
    const dx = e.clientX - c.x;
    const dy = e.clientY - c.y;
    c.x = e.clientX;
    c.y = e.clientY;
    if (!c.moved && Math.hypot(c.x - c.sx, c.y - c.sy) > TAP_MAX_MOVE) c.moved = true;
    this._markMoved(e.pointerId, c.moved);
    if (input.swipeMode && !c.held) {
      // could be a flick: hold the camera turn back until it's clearly a slow drag
      if (performance.now() - c.t < SWIPE_MS) {
        c.plx += dx;
        c.ply += dy;
        return;
      }
      c.held = true;
      addLook(c.plx * LOOK_RAD_PER_PX, -c.ply * LOOK_RAD_PER_PX);
    }
    addLook(dx * LOOK_RAD_PER_PX, -dy * LOOK_RAD_PER_PX);
  }

  up(e, cancelled = false) {
    if (e.pointerId === this.joyId) {
      this.joyId = -1;
      input._touchMoveX = 0;
      input._touchMoveY = 0;
      this._showJoy(this.restX, this.restY, 0, 0, false);
      const isPauseTap = this._checkPause(e.pointerId, cancelled);
      // A quick, still tap on the joystick side is a world tap too (lock-on / targeting).
      if (!cancelled && !isPauseTap && !this.joyMoved && performance.now() - this.joyStartT < TAP_MAX_MS) addTap(this.joyStartX, this.joyStartY);
      return;
    }
    const c = this.cams.get(e.pointerId);
    if (!c) return;
    this.cams.delete(e.pointerId);
    const now = performance.now();
    const isPauseTap = this._checkPause(e.pointerId, cancelled);
    if (!cancelled && !isPauseTap && !c.moved && now - c.t < TAP_MAX_MS) addTap(c.sx, c.sy);
    else if (input.swipeMode && !c.held) {
      const fx = c.x - c.sx, fy = c.y - c.sy;
      if (!cancelled && now - c.t < SWIPE_MS && fx * fx + fy * fy > SWIPE_MIN * SWIPE_MIN) addSwipe(fx, fy);
      else addLook(c.plx * LOOK_RAD_PER_PX, -c.ply * LOOK_RAD_PER_PX);
    }
  }

  _updateJoy(x, y) {
    const JOY_RADIUS = Math.max(40, JOY_BASE_RADIUS * ui.hud);
    let dx = x - this.joyCx;
    let dy = y - this.joyCy;
    let d = Math.hypot(dx, dy);
    // Floating stick: drag the base along when the thumb goes past the edge.
    if (d > JOY_RADIUS && settings.floatingJoystick) {
      const over = d - JOY_RADIUS;
      this.joyCx += (dx / d) * over;
      this.joyCy += (dy / d) * over;
      dx = x - this.joyCx;
      dy = y - this.joyCy;
      d = JOY_RADIUS;
    }
    const cl = Math.min(d, JOY_RADIUS);
    const nx = d > 0 ? (dx / d) * cl : 0;
    const ny = d > 0 ? (dy / d) * cl : 0;
    let mag = cl / JOY_RADIUS;
    // Rescale past the deadzone so small movements still give fine control.
    mag = mag < DEADZONE ? 0 : (mag - DEADZONE) / (1 - DEADZONE);
    input._touchMoveX = d > 0 ? (dx / d) * mag : 0;
    input._touchMoveY = d > 0 ? (-dy / d) * mag : 0;
    this._showJoy(this.joyCx, this.joyCy, nx, ny, true);
  }

  // --- two-finger tap = pause -------------------------------------------------
  _trackForPause(id, t, x, y) {
    const list = this.recentDowns;
    // drop stale entries
    for (let i = list.length - 1; i >= 0; i--) if (t - list[i].t > 400) list.splice(i, 1);
    list.push({ id, t, x, y, moved: false, up: false });
  }

  _markMoved(id, moved) {
    if (!moved) return;
    for (const d of this.recentDowns) if (d.id === id) d.moved = true;
  }

  _checkPause(id, cancelled) {
    const list = this.recentDowns;
    const me = list.find((d) => d.id === id);
    if (!me) return false;
    me.up = true;
    if (cancelled) me.moved = true;
    const now = performance.now();
    const partner = list.find((d) => d !== me && Math.abs(d.t - me.t) < 160);
    if (partner && partner.up && !partner.moved && !me.moved && now - Math.min(me.t, partner.t) < 380) {
      this.recentDowns.length = 0;
      emit('pause-request');
      return true;
    }
    return !!partner && !partner.up; // first finger of a possible pause tap: don't treat as a world tap
  }

  /** Release everything (e.g. when a menu opens). */
  reset() {
    this.joyId = -1;
    this.cams.clear();
    input._touchMoveX = input._touchMoveY = 0;
    this._showJoy(this.restX, this.restY, 0, 0, false);
  }

  setEnabled(v) {
    this.enabled = v;
    if (!v) this.reset();
  }
}
