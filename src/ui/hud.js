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
        <div class="hpbar"><div class="hp-name"></div><div class="hp-track"><div class="hp-fill"></div></div><div class="hp-ult"><i></i></div></div>
        <div class="combo"><b>0</b><span>HITS</span></div>
        <div class="ko-banner">KNOCKED OUT!<small>back in a moment…</small></div>
        <div class="crosshair"><i></i><i></i><i></i><i></i><b></b></div>
        <div class="controls"></div>
        <div class="speech"><span></span></div>
        <div class="meter"><div class="mt-label"></div><div class="mt-bar"><div class="mt-fill"></div></div></div>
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
    this.speechEl = this.el.querySelector('.speech');
    this.speechText = this.speechEl.querySelector('span');
    this._spTimer = 0;
    this.meterEl = this.el.querySelector('.meter');
    this.meterFill = this.el.querySelector('.mt-fill');
    this.meterLabel = this.el.querySelector('.mt-label');
    this._meterQ = -1;
    this._meterOn = false;
    this._mmAngle = 1e9;
    this.chEl = this.el.querySelector('.crosshair');
    this._chOn = false;
    this._chHot = false;
    this._chColor = '';
    this.viewBtn = this.el.querySelector('.tb-view');
    this.hpEl = this.el.querySelector('.hpbar');
    this.hpFill = this.el.querySelector('.hp-fill');
    this.hpName = this.el.querySelector('.hp-name');
    this.ultFill = this.el.querySelector('.hp-ult i');
    this._hpQ = -1;
    this._ultQ = -1;
    this._ultReady = false;
    this._hpCol = '';
    this.comboEl = this.el.querySelector('.combo');
    this.comboNum = this.comboEl.querySelector('b');
    this.koEl = this.el.querySelector('.ko-banner');

    this.setSource(input.source);
    this._off = on('input-source', (src) => this.setSource(src));
  }

  setSource(src) {
    this.el.classList.toggle('no-touch-controls', src !== 'touch');
  }

  /** First-person crosshair (hero-coloured, glows over a target). Only touches the DOM on change. */
  setCrosshair(on, color, hot) {
    if (on !== this._chOn) {
      this._chOn = on;
      this.chEl.classList.toggle('show', on);
    }
    if (!on) return;
    if (color !== this._chColor) {
      this._chColor = color;
      this.chEl.style.setProperty('--ch', color);
    }
    if (hot !== this._chHot) {
      this._chHot = hot;
      this.chEl.classList.toggle('hot', hot);
    }
  }

  setHero(name) {
    this.hpName.textContent = name;
  }

  /** Health (0..1) and ultimate charge (0..1). Touches the DOM only when values change. */
  setHealth(frac, ult, hurt) {
    const q = Math.round(frac * 200) / 200;
    if (q !== this._hpQ) {
      this._hpQ = q;
      this.hpFill.style.transform = `scaleX(${q})`;
      const col = q > 0.5 ? '#5cdc4a' : q > 0.25 ? '#ffc533' : '#ff4a3a';
      if (col !== this._hpCol) {
        this._hpCol = col;
        this.hpFill.style.background = col;
      }
    }
    const u = Math.round(Math.min(1, ult) * 100) / 100;
    if (u !== this._ultQ) {
      this._ultQ = u;
      this.ultFill.style.transform = `scaleX(${u})`;
    }
    const ready = ult >= 1;
    if (ready !== this._ultReady) {
      this._ultReady = ready;
      this.hpEl.classList.toggle('ult-ready', ready);
    }
  }

  /** Combo counter (0 hides it). */
  setCombo(n) {
    if (n < 2) {
      this.comboEl.classList.remove('show');
      return;
    }
    this.comboNum.textContent = String(n);
    this.comboEl.classList.add('show');
    this.comboEl.classList.remove('bump');
    void this.comboEl.offsetWidth;
    this.comboEl.classList.add('bump');
  }

  showKO(on) {
    this.koEl.classList.toggle('show', on);
  }

  /** Eye button shows which view is active. */
  setViewIcon(first) {
    this.viewBtn.classList.toggle('on', first);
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

  /** Comic speech bubble above the hero (catchphrases). */
  say(text, ms = 2200) {
    this.speechText.textContent = text;
    this.speechEl.classList.remove('show');
    void this.speechEl.offsetWidth;
    this.speechEl.classList.add('show');
    clearTimeout(this._spTimer);
    this._spTimer = setTimeout(() => this.speechEl.classList.remove('show'), ms);
  }

  /** Hero meter (Helion's heat). m = { label, value, color } or null. Change-only. */
  setMeter(m) {
    const on = !!m;
    if (on !== this._meterOn) {
      this._meterOn = on;
      this.meterEl.style.display = on ? 'flex' : 'none';
      if (on) {
        this.meterLabel.textContent = m.label;
        this.meterFill.style.background = m.color;
      }
      this._meterQ = -1;
    }
    if (!on) return;
    const q = Math.round(m.value * 50) / 50;
    if (q === this._meterQ) return;
    this._meterQ = q;
    this.meterFill.style.transform = `scaleX(${q})`;
    this.meterEl.classList.toggle('hot', q > 0.8);
  }

  destroy() {
    clearTimeout(this._dpTimer);
    clearTimeout(this._spTimer);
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
