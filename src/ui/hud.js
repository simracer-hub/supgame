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
        <div class="threat"><span>THREAT</span><i></i><i></i><i></i><i></i><i></i></div>
        <div class="ev-marker"><div class="evm-pin">!</div><div class="evm-dist"></div></div>
        <div class="ev-panel"><div class="evp-title"></div><div class="evp-obj"></div><div class="evp-bar"><i></i></div></div>
        <div class="boss-bar"><div class="bb-name"></div><div class="bb-track"><div class="bb-fill"></div><i class="bb-mark m1"></i><i class="bb-mark m2"></i></div><div class="bb-phase"></div></div>
        <div class="ev-alert"><div class="eva-tag">ALERT!</div><div class="eva-title"></div><div class="eva-sub"></div></div>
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
    // random events
    this.alertEl = this.el.querySelector('.ev-alert');
    this.alertTag = this.alertEl.querySelector('.eva-tag');
    this.alertTitle = this.alertEl.querySelector('.eva-title');
    this.alertSub = this.alertEl.querySelector('.eva-sub');
    this._alTimer = 0;
    this.evEl = this.el.querySelector('.ev-panel');
    this.evTitle = this.evEl.querySelector('.evp-title');
    this.evObj = this.evEl.querySelector('.evp-obj');
    this.evBar = this.evEl.querySelector('.evp-bar');
    this.evFill = this.evEl.querySelector('.evp-bar i');
    this._evObj = '';
    this._evQ = -2;
    this.mkEl = this.el.querySelector('.ev-marker');
    this.mkPin = this.mkEl.querySelector('.evm-pin');
    this._mkKind = '';
    // boss health bar
    this.bossEl = this.el.querySelector('.boss-bar');
    this.bossName = this.bossEl.querySelector('.bb-name');
    this.bossFill = this.bossEl.querySelector('.bb-fill');
    this.bossPhase = this.bossEl.querySelector('.bb-phase');
    this._bossQ = -1;
    this._bossP = -1;
    this.mkDist = this.mkEl.querySelector('.evm-dist');
    this._mkOn = false;
    this._mkX = -1e9;
    this._mkY = -1e9;
    this._mkD = -1;
    this._mkEdge = false;
    this.threatEl = this.el.querySelector('.threat');
    this.threatPips = this.threatEl.querySelectorAll('i');
    this._threatQ = -1;
    this._threatOn = false;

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

  /** Big comic alert (events, beacons, missions). kind: alert | win | fail | beacon | mission; tag overrides the label. */
  showAlert(title, sub, kind = 'alert', tag = '') {
    this.alertTag.textContent = tag || (kind === 'win' ? 'EVENT COMPLETE!' : kind === 'fail' ? 'TOO LATE!' : kind === 'beacon' ? 'BEACON LIT!' : 'ALERT!');
    this.alertTitle.textContent = title;
    this.alertSub.textContent = sub || '';
    this.alertEl.className = 'ev-alert ' + kind;
    void this.alertEl.offsetWidth;
    this.alertEl.classList.add('show');
    clearTimeout(this._alTimer);
    this._alTimer = setTimeout(() => this.alertEl.classList.remove('show'), 3200);
  }

  hideAlert() {
    clearTimeout(this._alTimer);
    this.alertEl.classList.remove('show');
  }

  /** Boss health bar (null hides it). */
  setBoss(name, color = '#ff5a3c') {
    if (!name) {
      this.bossEl.classList.remove('show');
      return;
    }
    this.bossName.textContent = name;
    this.bossName.style.color = color;
    this.bossFill.style.background = color;
    this._bossQ = -1;
    this._bossP = -1;
    this.bossEl.classList.add('show');
  }

  /** Change-only: boss health 0..1 and phase 1..3. */
  setBossHp(frac, phase) {
    const q = Math.round(frac * 200) / 200;
    if (q !== this._bossQ) {
      this._bossQ = q;
      this.bossFill.style.transform = `scaleX(${q})`;
    }
    if (phase !== this._bossP) {
      this._bossP = phase;
      this.bossPhase.textContent = phase >= 3 ? 'FINAL PHASE' : 'PHASE ' + phase;
      this.bossEl.classList.toggle('final', phase >= 3);
    }
  }

  /** Event panel at the top: title + objective + time bar (null hides it). */
  setEvent(title, kind = 'event') {
    if (!title) {
      this.evEl.classList.remove('show');
      return;
    }
    this.evTitle.textContent = title;
    this.evEl.classList.toggle('mission', kind === 'mission');
    if (kind !== this._mkKind) {
      this._mkKind = kind;
      this.mkPin.textContent = kind === 'mission' ? '\u2605' : '!';
      this.mkEl.classList.toggle('mission', kind === 'mission');
    }
    this._evObj = '';
    this._evQ = -2;
    this.evEl.classList.add('show');
  }

  /** Change-only: objective text and time left (0..1, negative = no timer). */
  setEventState(obj, frac) {
    if (obj !== this._evObj) {
      this._evObj = obj;
      this.evObj.textContent = obj;
    }
    const q = frac < 0 ? -1 : Math.round(frac * 100) / 100;
    if (q === this._evQ) return;
    if ((q < 0) !== (this._evQ < 0) || this._evQ === -2) this.evBar.style.display = q < 0 ? 'none' : 'block';
    this._evQ = q;
    if (q >= 0) {
      this.evFill.style.transform = `scaleX(${q})`;
      this.evBar.classList.toggle('low', q < 0.25);
    }
  }

  /** Screen-space waypoint (pixels) with distance in metres; edge = clamped to the screen border. */
  setMarker(on, x, y, dist, edge) {
    if (on !== this._mkOn) {
      this._mkOn = on;
      this.mkEl.classList.toggle('show', on);
    }
    if (!on) return;
    x = Math.round(x);
    y = Math.round(y);
    if (x !== this._mkX || y !== this._mkY) {
      this._mkX = x;
      this._mkY = y;
      this.mkEl.style.transform = `translate(${x}px, ${y}px)`;
    }
    const d = Math.round(dist);
    if (d !== this._mkD) {
      this._mkD = d;
      this.mkDist.textContent = d + 'm';
    }
    if (edge !== this._mkEdge) {
      this._mkEdge = edge;
      this.mkEl.classList.toggle('edge', edge);
    }
  }

  /** Threat level 0..5 (pips). */
  setThreat(t) {
    const q = Math.min(5, Math.floor(t + 0.001));
    const on = t >= 0.5;
    if (q === this._threatQ && on === this._threatOn) return;
    this._threatQ = q;
    this._threatOn = on;
    this.threatEl.classList.toggle('show', on);
    for (let i = 0; i < 5; i++) this.threatPips[i].classList.toggle('on', i < Math.max(1, q));
    this.threatEl.dataset.lvl = String(q);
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
    clearTimeout(this._alTimer);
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
