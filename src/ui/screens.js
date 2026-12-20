// Boot screens: tap to start, loading (with hero tips), title, and the GL-lost overlay.
import { html, uiRoot, onPress, setText, toast } from './dom.js';

export const TIPS = [
  'Drag anywhere on the right side of the screen to look around.',
  'Tap the eye icon at the top to switch between third-person and first-person view.',
  'Glizzy Gobbler\u2019s grease slide is the fastest way across Old Town\u2019s market square.',
  'Vexmor\u2019s cloak makes enemies lose track of him. Use it to line up a black hole.',
  'Hold the move button as Ghallungswagiligi to keep rolling up ramps and along streets.',
  'The Kid can hold his move button to boost while flying. Great for crossing Skyscraper Heights.',
  'Helion overheats if he uses his powers too much. Watch the heat meter!',
  'Owais has to get close: his stinky-breath cone only reaches a short way.',
  'Timepuh\u2019s REWIND restores the health he had 3 seconds ago.',
  'Curry Muncher\u2019s numbers come back like boomerangs. Keep your distance and keep throwing.',
  'Light a hero beacon to unlock fast travel and reveal that district on the map.',
  'There are 50 data shards hidden across Novaport City. Some need a particular hero to reach.',
  'Tap an enemy to lock the camera on. Tap again to let go.',
  'Who is Eclipse? The files are classified\u2026',
];

/** Tap-to-start screen. Resolves on the first tap (which also unlocks audio). */
export function showTapToStart() {
  return new Promise((resolve) => {
    const el = html(`
      <div id="tap-start" class="screen halftone">
        <h1 class="comic-title">Novaport<br>Heroes</h1>
        <div class="subtitle">A superhero adventure designed by our class</div>
        <div class="tap">TAP TO START</div>
      </div>`);
    uiRoot().appendChild(el);
    const go = (e) => {
      e.preventDefault();
      el.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
      el.remove();
      resolve();
    };
    el.addEventListener('pointerdown', go);
    window.addEventListener('keydown', go);
  });
}

export class LoadingScreen {
  constructor() {
    this.el = html(`
      <div id="loading" class="screen">
        <h1 class="comic-title">Loading\u2026</h1>
        <div class="load-bar"><div class="load-fill"></div></div>
        <div class="load-step"></div>
        <div class="tip-box panel"></div>
      </div>`);
    uiRoot().appendChild(this.el);
    this.fill = this.el.querySelector('.load-fill');
    this.step = this.el.querySelector('.load-step');
    this.tip = this.el.querySelector('.tip-box');
    this.tipIndex = Math.floor(Math.random() * TIPS.length);
    this._nextTip();
    this.timer = setInterval(() => this._nextTip(), 3200);
  }

  _nextTip() {
    setText(this.tip, TIPS[this.tipIndex % TIPS.length]);
    this.tipIndex++;
  }

  set(progress, label) {
    this.fill.style.width = Math.round(Math.min(1, progress) * 100) + '%';
    if (label) setText(this.step, label);
  }

  close() {
    clearInterval(this.timer);
    this.el.remove();
  }
}

/** Title screen (stage 1: menu buttons are placeholders for later stages). */
export function showTitle({ onSingle, onMulti }) {
  const el = html(`
    <div id="title" class="screen">
      <h1 class="comic-title">Novaport<br>Heroes</h1>
      <div class="menu">
        <button class="btn big" data-act="single">Single Player</button>
        <button class="btn small" data-act="multi">Multiplayer</button>
        <div class="stage-note">Build stage 1 \u2014 engine, loop and loading. Gameplay arrives in the next stages.</div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-act=single]'), () => (onSingle ? onSingle() : toast('Coming in a later build stage')));
  onPress(el.querySelector('[data-act=multi]'), () => (onMulti ? onMulti() : toast('Multiplayer arrives in stage 18')));
  return el;
}

let glEl = null;
export function showGlLost(show) {
  if (show && !glEl) {
    glEl = html(`
      <div id="gl-lost" class="screen">
        <h2 class="comic-title">Hold on, hero!</h2>
        <p>The iPad reset the graphics. We\u2019ll be back in a moment\u2026</p>
      </div>`);
    uiRoot().appendChild(glEl);
  } else if (!show && glEl) {
    glEl.remove();
    glEl = null;
  }
}
