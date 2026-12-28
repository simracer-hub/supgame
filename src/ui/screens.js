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
  'In a hurry? Turn on SPRINT and run straight at a building: every hero can smash through.',
  'Who is Eclipse? The files are classified\u2026',
];

/**
 * Tap-to-start screen. `onTap` runs synchronously inside the tap's event handler,
 * which iOS requires for unlocking audio. Resolves after the tap.
 */
export function showTapToStart(onTap) {
  return new Promise((resolve) => {
    const el = html(`
      <div id="tap-start" class="screen halftone">
        <h1 class="comic-title">Novaport<br>Heroes</h1>
        <div class="subtitle">A superhero adventure designed by our class</div>
        <div class="tap">TAP TO START</div>
      </div>`);
    uiRoot().appendChild(el);
    // Browsers (iOS Safari included) only treat touch-END / click / keydown as a user
    // activation, which is what audio unlocking needs. So start on pointerup, not down.
    const go = (e) => {
      if (e.type === 'keydown' && (e.key === 'Escape' || e.key === 'Tab')) return;
      e.preventDefault();
      el.removeEventListener('pointerup', go);
      el.removeEventListener('click', go);
      window.removeEventListener('keydown', go);
      el.remove();
      if (onTap) onTap();
      resolve();
    };
    el.addEventListener('pointerup', go);
    el.addEventListener('click', go);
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

/** Title screen: Continue (if there is a save), Single Player, Multiplayer. */
export function showTitle({ onSingle, onMulti, onContinue, saveInfo, onSettings, onHowTo, onJournal }) {
  const el = html(`
    <div id="title" class="screen">
      <h1 class="comic-title">Novaport<br>Heroes</h1>
      <div class="menu">
        ${onContinue ? `<button class="btn big" data-act="continue">Continue<small class="cont-info"></small></button>` : ''}
        <button class="btn ${onContinue ? '' : 'big'}" data-act="single">${onContinue ? 'Choose hero' : 'Single Player'}</button>
        <button class="btn small" data-act="multi">Multiplayer</button>
        <div class="row"><button class="btn small" data-act="journal">Journal</button><button class="btn small" data-act="settings">Settings</button><button class="btn small" data-act="howto">How to play</button></div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  if (onContinue) {
    setText(el.querySelector('.cont-info'), saveInfo || '');
    onPress(el.querySelector('[data-act=continue]'), () => onContinue());
  }
  onPress(el.querySelector('[data-act=single]'), () => (onSingle ? onSingle() : toast('Coming in a later build stage')));
  onPress(el.querySelector('[data-act=settings]'), () => onSettings?.());
  onPress(el.querySelector('[data-act=journal]'), () => onJournal?.());
  onPress(el.querySelector('[data-act=howto]'), () => onHowTo?.());
  onPress(el.querySelector('[data-act=multi]'), () => (onMulti ? onMulti() : toast('Multiplayer arrives in stage 18')));
  return el;
}

let glEl = null;
export function showGlLost(show) {
  if (show && !glEl) {
    glEl = html(`
      <div id="gl-lost" class="screen">
        <h2 class="comic-title">Hold on, hero!</h2>
        <p>Your device reset the graphics. We\u2019ll be back in a moment\u2026</p>
      </div>`);
    uiRoot().appendChild(glEl);
  } else if (!show && glEl) {
    glEl.remove();
    glEl = null;
  }
}
