// In-game HUD shell: top bar (pause, view toggle, minimap placeholder) and the
// controls container (touch layer + joystick + buttons). Controls hide when a
// keyboard or controller is used and reappear on touch.
import { html, uiRoot, onPress } from './dom.js';
import { ICONS } from '../input/icons.js';
import { on } from '../core/events.js';
import { input } from '../input/inputState.js';

export class Hud {
  constructor({ onPause, onView, onMap }) {
    this.el = html(`
      <div class="hud">
        <div class="controls"></div>
        <div class="district-pop"><div class="dp-sub">NOW ENTERING</div><div class="dp-name"></div></div>
        <div class="topbar">
          <button class="tb-btn tb-pause" aria-label="Pause">${ICONS.pause}</button>
          <div class="tb-right">
            <button class="tb-btn tb-view" aria-label="Switch view">${ICONS.eye}</button>
            <div class="minimap" aria-label="Map"><div class="mm-arrow"></div><div class="mm-label">MAP</div></div>
          </div>
        </div>
      </div>`);
    uiRoot().appendChild(this.el);
    this.controls = this.el.querySelector('.controls');
    onPress(this.el.querySelector('.tb-pause'), () => onPause && onPause());
    onPress(this.el.querySelector('.tb-view'), () => onView && onView());
    onPress(this.el.querySelector('.minimap'), () => onMap && onMap());
    this.mmArrow = this.el.querySelector('.mm-arrow');
    this.dpEl = this.el.querySelector('.district-pop');
    this.dpName = this.el.querySelector('.dp-name');
    this._dpTimer = 0;
    this._mmAngle = 1e9;

    this.setSource(input.source);
    this._off = on('input-source', (src) => this.setSource(src));
  }

  setSource(src) {
    this.el.classList.toggle('no-touch-controls', src !== 'touch');
  }

  /** Rotating minimap placeholder: arrow shows facing relative to the camera. */
  setMinimapHeading(rad) {
    const q = Math.round(rad * 60) / 60;
    if (q === this._mmAngle) return;
    this._mmAngle = q;
    this.mmArrow.style.transform = `rotate(${q}rad)`;
  }

  /** Comic banner with the district name (fades by itself). */
  showDistrict(name, color = '#ffd23f') {
    this.dpName.textContent = name;
    this.dpName.style.color = color;
    this.dpEl.classList.remove('show');
    void this.dpEl.offsetWidth; // restart the animation
    this.dpEl.classList.add('show');
    clearTimeout(this._dpTimer);
    this._dpTimer = setTimeout(() => this.dpEl.classList.remove('show'), 2600);
  }

  destroy() {
    clearTimeout(this._dpTimer);
    this._off();
    this.el.remove();
  }
}

export function showPauseMenu({ onResume, onQuit }) {
  const el = html(`
    <div class="screen pause-menu">
      <div class="panel pause-panel">
        <h2 class="comic-title">Paused</h2>
        <button class="btn big" data-a="resume">Resume</button>
        <button class="btn" data-a="quit">Quit to title</button>
        <p class="pause-tip">Tip: tap with two fingers anywhere to pause.</p>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=resume]'), () => { el.remove(); onResume(); });
  onPress(el.querySelector('[data-a=quit]'), () => { el.remove(); onQuit(); });
  return el;
}
