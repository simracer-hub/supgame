// Magic Keyboard + trackpad/mouse support.
// WASD move, mouse look (pointer lock when available, otherwise drag), Space jump/fly,
// C descend, J attack, K special, L ultimate, Shift move ability, E context, Q cycle,
// F shield, X dodge, R lock on / next target, B emotes, H trick (second special), N punch, Z sprint, V switch view, T quick chat, Enter chat, Tab scoreboard, M map, P/Esc pause.
// Eclipse: keys 1-7 for the seven powers, hold 8 to rewind time, 9 slow, 0 fast, J punch, U the shadow page (the same keys, his shadow powers), Y titan.
import { input, pressButton, releaseButton, addLook, setSource, releaseAllButtons } from './inputState.js';
import { emit } from '../core/events.js';

const KEYMAP = {
  Space: 'jump', KeyC: 'descend', KeyJ: 'attack', KeyK: 'special', KeyL: 'ultimate',
  ShiftLeft: 'move', ShiftRight: 'move', KeyE: 'context', KeyQ: 'cycle', KeyV: 'view',
  KeyT: 'quick', Enter: 'chat', Tab: 'score', KeyM: 'map', KeyP: 'pause', Escape: 'pause',
  KeyG: 'team', KeyF: 'shield', KeyX: 'dodge', KeyR: 'lock', KeyB: 'emote', KeyH: 'extra', KeyN: 'punch', KeyZ: 'sprint',
  // Eclipse powers
  Digit1: 'fly', Digit2: 'grip', Digit3: 'freeze', Digit4: 'warp', Digit5: 'blast', Digit6: 'slam', Digit7: 'nova', Digit8: 'rewind', Digit9: 'slow', Digit0: 'fast', KeyU: 'umbra', KeyY: 'colossus',
};
const MOUSE_RAD_PER_PX = 0.0034;

export class KeyboardMouse {
  constructor(canvasLayer) {
    this.keys = new Set();
    this.layer = canvasLayer;
    this.wantsPointerLock = false;
    this.typing = false; // true while a text field (chat) has focus

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.updateMove();
      releaseAllButtons();
    });

    // Pointer lock for mouse look (desktop / iPad with trackpad when supported).
    canvasLayer.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || !this.wantsPointerLock) return;
      if (e.target.closest?.('.screen, .panel, button, input')) return; // a menu is open: leave the cursor alone
      setSource('keyboard');
      if (document.pointerLockElement !== canvasLayer && canvasLayer.requestPointerLock) {
        try {
          const p = canvasLayer.requestPointerLock();
          if (p && p.catch) p.catch(() => {});
        } catch { /* not supported: drag-to-look still works via the touch layer */ }
      }
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvasLayer) addLook(e.movementX * MOUSE_RAD_PER_PX, -e.movementY * MOUSE_RAD_PER_PX);
    });
    // Mouse button = attack while pointer is locked.
    document.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement === canvasLayer && e.button === 0) pressButton('attack');
    });
    document.addEventListener('mouseup', (e) => {
      if (document.pointerLockElement === canvasLayer && e.button === 0) releaseButton('attack');
    });
  }

  onKey(e, down) {
    if (this.typing) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
    const code = e.code;
    if (code === 'Backquote') return; // debug toggle handled elsewhere
    if (code === 'Tab' || code === 'Space') e.preventDefault();
    if (down && e.repeat) return;

    if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
        code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      if (down) this.keys.add(code);
      else this.keys.delete(code);
      this.updateMove();
      if (down) setSource('keyboard');
      return;
    }
    const name = KEYMAP[code];
    if (!name) return;
    if (down) {
      setSource('keyboard');
      pressButton(name);
      if (name === 'pause') emit('pause-request');
    } else {
      releaseButton(name);
    }
  }

  updateMove() {
    const k = this.keys;
    let x = 0;
    let y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    const m = Math.hypot(x, y);
    input._keyMoveX = m > 0 ? x / m : 0;
    input._keyMoveY = m > 0 ? y / m : 0;
  }

  exitPointerLock() {
    if (document.pointerLockElement) document.exitPointerLock?.();
  }
}
