// Frame-latched input snapshot shared by touch, keyboard, mouse and gamepad.
//
// Event handlers only write "raw" values. Once per frame `beginFrame()` latches them,
// so gameplay sees one consistent snapshot and inputs apply in the same frame.
// Buttons keep an input buffer (in simulation steps) so taps during animations are
// never "eaten": gameplay calls `consume('attack')` when it is ready to act.
import { settings } from '../core/settings.js';
import { emit } from '../core/events.js';

export const BUFFER_STEPS = 9; // ~150 ms at 60 Hz

export const BUTTON_NAMES = [
  'attack', 'jump', 'descend', 'special', 'ultimate', 'move', 'cycle', 'context', 'team', 'shield', 'dodge', 'lock', 'emote', 'extra', 'punch', 'sprint',
  // Eclipse layout
  'fly', 'grip', 'freeze', 'warp', 'blast', 'slam', 'nova', 'rewind', 'slow', 'fast', 'umbra', 'first', 'shadow', 'void', 'ruin', 'colossus',
  // system
  'view', 'pause', 'map', 'chat', 'quick', 'score',
];

class Btn {
  constructor(name) {
    this.name = name;
    this.rawCount = 0; // fingers/keys currently holding it
    this.rawPressed = false; // went down since last latch
    this.rawReleased = false; // went up since last latch
    this.held = false;
    this.pressed = false; // latched: went down this frame
    this.released = false;
    this.heldTime = 0; // seconds held (frame time)
    this.buffer = 0; // sim steps remaining in which a press can be consumed
    this.lastPress = -1e9; // ms timestamp (double-tap detection)
    this.prevPress = -1e9;
  }
}

const MAX_TAPS = 4;

export const input = {
  moveX: 0, // -1..1 right
  moveY: 0, // -1..1 forward
  moveMag: 0,
  lookX: 0, // radians this frame, + = turn right
  lookY: 0, // radians this frame, + = look up
  btn: Object.create(null),
  taps: Array.from({ length: MAX_TAPS }, () => ({ x: 0, y: 0 })),
  tapCount: 0,
  swipeX: 0, // quick flick on the look side this frame (px), Eclipse's GRIP throw
  swipeY: 0,
  swipeN: 0,
  swipeMode: false, // set by gameplay: quick flicks become swipes instead of camera turns
  source: 'touch', // touch | keyboard | gamepad
  enabled: true,

  // raw accumulators written by devices
  _touchMoveX: 0, _touchMoveY: 0,
  _keyMoveX: 0, _keyMoveY: 0,
  _padMoveX: 0, _padMoveY: 0,
  _lookX: 0, _lookY: 0,
  _taps: Array.from({ length: MAX_TAPS }, () => ({ x: 0, y: 0 })),
  _tapCount: 0,
  _swipeX: 0, _swipeY: 0, _swipeN: 0,
};
for (const n of BUTTON_NAMES) input.btn[n] = new Btn(n);

/** Device API: press/release a logical button. */
export function pressButton(name) {
  const b = input.btn[name];
  if (!b) return;
  b.rawCount++;
  if (b.rawCount === 1) {
    b.rawPressed = true;
    b.prevPress = b.lastPress;
    b.lastPress = performance.now();
    emit('button-down', name);
  }
}
export function releaseButton(name) {
  const b = input.btn[name];
  if (!b || b.rawCount === 0) return;
  b.rawCount--;
  if (b.rawCount === 0) {
    b.rawReleased = true;
    emit('button-up', name);
  }
}
export function releaseAllButtons() {
  for (const n of BUTTON_NAMES) {
    const b = input.btn[n];
    if (b.rawCount > 0) {
      b.rawCount = 0;
      b.rawReleased = true;
    }
  }
  input._touchMoveX = input._touchMoveY = input._keyMoveX = input._keyMoveY = input._padMoveX = input._padMoveY = 0;
}

/** Device API: add a look delta in radians (already scaled by device sensitivity). */
export function addLook(dx, dy) {
  input._lookX += dx * settings.camSensitivity;
  input._lookY += dy * settings.camSensitivity * (settings.invertY ? -1 : 1);
}

/** Device API: a quick tap on the world area (screen px). Used for lock-on and Eclipse targeting. */
export function addTap(x, y) {
  if (input._tapCount >= MAX_TAPS) return;
  const t = input._taps[input._tapCount++];
  t.x = x;
  t.y = y;
}

/** Device API: a quick flick (screen px from start to end). */
export function addSwipe(dx, dy) {
  input._swipeX = dx;
  input._swipeY = dy;
  input._swipeN++;
}

export function setSource(src) {
  if (input.source === src) return;
  input.source = src;
  emit('input-source', src);
}

/** Latch raw device state. Call once at the start of each rendered frame. */
export function beginFrame(frameDt) {
  // Movement: whichever device is pushed furthest wins.
  let mx = input._touchMoveX, my = input._touchMoveY;
  let best = mx * mx + my * my;
  const k = input._keyMoveX * input._keyMoveX + input._keyMoveY * input._keyMoveY;
  if (k > best) { mx = input._keyMoveX; my = input._keyMoveY; best = k; }
  const p = input._padMoveX * input._padMoveX + input._padMoveY * input._padMoveY;
  if (p > best) { mx = input._padMoveX; my = input._padMoveY; best = p; }
  let mag = Math.sqrt(best);
  if (mag > 1) { mx /= mag; my /= mag; mag = 1; }
  input.moveX = input.enabled ? mx : 0;
  input.moveY = input.enabled ? my : 0;
  input.moveMag = input.enabled ? mag : 0;

  input.lookX = input._lookX;
  input.lookY = input._lookY;
  input._lookX = input._lookY = 0;

  input.tapCount = input._tapCount;
  for (let i = 0; i < input._tapCount; i++) {
    input.taps[i].x = input._taps[i].x;
    input.taps[i].y = input._taps[i].y;
  }
  input._tapCount = 0;
  input.swipeX = input._swipeX;
  input.swipeY = input._swipeY;
  input.swipeN = input._swipeN;
  input._swipeN = 0;

  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const b = input.btn[BUTTON_NAMES[i]];
    b.pressed = b.rawPressed && input.enabled;
    b.released = b.rawReleased;
    b.rawPressed = b.rawReleased = false;
    b.held = b.rawCount > 0 && input.enabled;
    if (b.pressed) {
      b.buffer = BUFFER_STEPS;
      b.heldTime = 0;
    } else if (b.held) {
      b.heldTime += frameDt;
    }
  }
}

/** Call after each simulation step: ages the input buffers. */
export function endStep() {
  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const b = input.btn[BUTTON_NAMES[i]];
    if (b.buffer > 0) b.buffer--;
  }
}

/** True once per press, within the buffer window. */
export function consume(name) {
  const b = input.btn[name];
  if (b.buffer > 0) {
    b.buffer = 0;
    return true;
  }
  return false;
}

/** Was this press a double-tap (second press within `ms` of the previous)? */
export function isDoubleTap(name, ms = 320) {
  const b = input.btn[name];
  return b.lastPress - b.prevPress < ms;
}
