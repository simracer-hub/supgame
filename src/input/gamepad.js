// Bluetooth controller support (standard Gamepad API mapping).
// Left stick move, right stick camera (click = switch view), A jump, X attack, Y special,
// B move ability, RB dodge, R2 ultimate, L3 lock on / next target (while running or flying: sprint), LT descend, LB cycle, D-pad up context, D-pad down
// quick chat (Eclipse: dodge), D-pad right punch, Start pause, Select map. Eclipse powers use the spare buttons.
import { input, pressButton, releaseButton, addLook, setSource } from './inputState.js';
import { emit } from '../core/events.js';

const DEAD = 0.16;
const LOOK_SPEED = 4.5; // rad/s at full deflection

// standard mapping index -> logical button (default layout)
const MAP_DEFAULT = { 0: 'jump', 1: 'move', 2: 'attack', 3: 'special', 4: 'cycle', 5: 'dodge', 6: 'descend', 7: 'ultimate', 8: 'map', 9: 'pause', 10: 'lock', 11: 'view', 12: 'context', 13: 'quick', 14: 'shield', 15: 'punch' };
// Eclipse: A fly, X nova... spare buttons for all seven powers
const MAP_ECLIPSE = { 0: 'fly', 1: 'warp', 2: 'slam', 3: 'grip', 4: 'freeze', 5: 'blast', 6: 'descend', 7: 'nova', 8: 'map', 9: 'pause', 10: 'lock', 11: 'view', 12: 'context', 13: 'dodge', 14: 'team', 15: 'punch' };
const TIME_PAD = { 11: 'colossus', 12: 'umbra', 13: 'slow', 14: 'rewind', 15: 'fast' };

function shape(v) {
  const a = Math.abs(v);
  if (a < DEAD) return 0;
  const n = (a - DEAD) / (1 - DEAD);
  return Math.sign(v) * n * n * (3 - 2 * n) * 0.4 + Math.sign(v) * n * 0.6;
}

export class GamepadInput {
  constructor() {
    this.connected = false;
    this.layout = 'default';
    this.prev = new Uint8Array(20);
    this.pad = {}; // what each D-pad button meant when it went down
    this.active = []; // logical names currently held by the pad
    window.addEventListener('gamepadconnected', () => {
      this.connected = true;
      emit('toast', 'Controller connected');
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.connected = !!this._first();
      this.releaseAll();
    });
  }

  _first() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) if (pads[i] && pads[i].connected) return pads[i];
    return null;
  }

  setLayout(name) {
    if (this.layout === name) return;
    this.releaseAll();
    this.layout = name;
  }

  releaseAll() {
    const map = this.layout === 'eclipse' ? MAP_ECLIPSE : MAP_DEFAULT;
    for (let i = 0; i < this.prev.length; i++) {
      if (this.prev[i] && map[i]) releaseButton(map[i] === 'lock' ? this.l3 || 'lock' : map[i]);
      this.prev[i] = 0;
    }
    input._padMoveX = input._padMoveY = 0;
  }

  /** Poll once per frame (only when a pad has connected). */
  poll(frameDt) {
    if (!this.connected) return;
    const pad = this._first();
    if (!pad) return;
    const ax = pad.axes;
    const mx = shape(ax[0] || 0);
    const my = -shape(ax[1] || 0);
    input._padMoveX = mx;
    input._padMoveY = my;
    const lx = shape(ax[2] || 0);
    const ly = shape(ax[3] || 0);
    if (lx || ly) addLook(lx * LOOK_SPEED * frameDt, -ly * LOOK_SPEED * frameDt);

    const map = this.layout === 'eclipse' ? MAP_ECLIPSE : MAP_DEFAULT;
    const btns = pad.buttons;
    let any = mx !== 0 || my !== 0 || lx !== 0 || ly !== 0;
    const n = Math.min(btns.length, this.prev.length);
    for (let i = 0; i < n; i++) {
      const down = btns[i].pressed || btns[i].value > 0.5 ? 1 : 0;
      if (down !== this.prev[i]) {
        this.prev[i] = down;
        let name = map[i];
        if (name === 'lock') { // the stick pushed over: sprint; let go of whichever it was
          if (down) this.l3 = Math.hypot(mx, my) > 0.6 ? 'sprint' : 'lock';
          name = this.l3 || name;
        }
        if (this.layout === 'eclipse' && TIME_PAD[i]) { // left trigger held: the D-pad controls time (up: the shadow page; right stick click: titan)
          if (down) this.pad[i] = this.prev[6] ? TIME_PAD[i] : name;
          name = this.pad[i] || name;
        }
        if (name) {
          if (down) {
            pressButton(name);
            if (name === 'pause') emit('pause-request');
          } else releaseButton(name);
        }
        if (down) any = true;
      }
    }
    if (any) setSource('gamepad');
  }
}
