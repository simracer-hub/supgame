// In-game HUD shell: top bar (pause, view toggle, minimap placeholder) and the
// controls container (touch layer + joystick + buttons). Controls hide when a
// keyboard or controller is used and reappear on touch.
import { sfx } from '../audio/audio.js';
import { html, uiRoot, onPress, placeToast } from './dom.js';
import { ICONS } from '../input/icons.js';
import { on } from '../core/events.js';
import { input } from '../input/inputState.js';
import { ui } from './uiScale.js';
import { RANKS, RANK_COLORS } from '../game/feel.js';

export class Hud {
  constructor({ onPause, onView, onMap, onEmote, onStats }) {
    this.el = html(`
      <div class="hud">
        <div class="hpbar"><div class="hp-name"></div><div class="hp-track"><div class="hp-fill"></div><b class="hp-inf">∞</b></div><div class="hp-ult"><i></i></div></div>
        <div class="lvbadge"><div class="lv-ring"></div><div class="lv-num"><small>LV</small><b>1</b></div></div>
        <div class="buffs"><div class="buff b-power"><i>⚔</i><span></span></div><div class="buff b-shield"><i>★</i><span></span></div></div>
        <div class="combo"><b>0</b><span>HITS</span></div>
        <div class="style-rank"><b></b><i><u></u></i><span></span></div>
        <div class="hurt-dir"></div>
        <div class="ko-banner">KNOCKED OUT!<small>back in a moment…</small></div>
        <div class="crosshair"><i></i><i></i><i></i><i></i><b></b></div>
        <div class="controls"></div>
        <div class="speech"><span></span></div>
        <div class="meter"><div class="mt-label"></div><div class="mt-bar"><div class="mt-fill"></div></div></div>
        <div class="structure"><span>BUILDING</span><div class="st-bar"><div class="st-fill"></div></div></div>
        <div class="threat"><span>THREAT</span><i></i><i></i><i></i><i></i><i></i></div>
        <div class="ev-marker"><div class="evm-pin">!</div><div class="evm-dist"></div></div>
        <div class="ev-panel"><div class="evp-title"></div><div class="evp-obj"></div><div class="evp-bar"><i></i></div></div>
        <div class="boss-bar"><div class="bb-name"></div><div class="bb-track"><div class="bb-fill"></div><i class="bb-mark m1"></i><i class="bb-mark m2"></i></div><div class="bb-phase"></div></div>
        <div class="ev-alert"><div class="eva-tag">ALERT!</div><div class="eva-title"></div><div class="eva-sub"></div></div>
        <div class="feat-pop"><i></i><div><b></b><small></small></div><span></span></div>
        <div class="district-pop"><div class="dp-sub">NOW ENTERING</div><div class="dp-name"></div></div>
        <div class="topbar">
          <button class="tb-btn tb-pause" aria-label="Pause">${ICONS.pause}</button>
          <div class="tb-right">
            <button class="tb-btn tb-stats" aria-label="Stat control" hidden>${ICONS.sliders}</button>
            <button class="tb-btn tb-emote" aria-label="Emotes">\u{1F603}</button>
            <button class="tb-btn tb-view" aria-label="Switch view">${ICONS.eye}</button>
            <div class="minimap" aria-label="Map"><div class="mm-arrow"></div><div class="mm-label">MAP</div></div>
          </div>
        </div>
      </div>`);
    uiRoot().appendChild(this.el);
    this.controls = this.el.querySelector('.controls');
    onPress(this.el.querySelector('.tb-pause'), () => onPause && onPause());
    onPress(this.el.querySelector('.tb-view'), () => onView && onView());
    this.statsBtn = this.el.querySelector('.tb-stats');
    onPress(this.statsBtn, () => onStats && onStats());
    onPress(this.el.querySelector('.tb-emote'), () => onEmote && onEmote());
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
    this.lvEl = this.el.querySelector('.lvbadge');
    this.lvRing = this.el.querySelector('.lv-ring');
    this.lvNum = this.el.querySelector('.lv-num b');
    this._lvQ = -1;
    this._lv = -1;
    this.buffEls = [this.el.querySelector('.b-power'), this.el.querySelector('.b-shield')];
    this.buffTxt = this.buffEls.map((e) => e.querySelector('span'));
    this._buffQ = [-1, -1];
    this.comboEl = this.el.querySelector('.combo');
    this.comboNum = this.comboEl.querySelector('b');
    this.koEl = this.el.querySelector('.ko-banner');
    this.styleEl = this.el.querySelector('.style-rank');
    this.styleB = this.styleEl.querySelector('b');
    this.styleU = this.styleEl.querySelector('u');
    this._stR = 0;
    this._stQ = -1;
    this.hurtDirEl = this.el.querySelector('.hurt-dir');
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
    const offs = [on('input-source', (src) => this.setSource(src)), on('feat', (f) => this._feat(f))];
    this._off = () => offs.forEach((f) => f());
    this.featEl = this.el.querySelector('.feat-pop');
    this._feats = []; // waiting to be shown, one at a time
  }

  /** Achievement / daily challenge / mastery card (queued, so none gets lost). */
  _feat(f) {
    if (f) this._feats.push(f);
    if (this._featT || !this._feats.length) return;
    const q = this._feats.shift(), e = this.featEl;
    e.querySelector('i').textContent = q.kind === 'achievement' ? '\u{1F3C6}' : q.kind === 'daily' ? '\u{1F4C5}' : '\u2B50';
    e.querySelector('b').textContent = q.title;
    e.querySelector('small').textContent = q.sub || '';
    e.querySelector('span').innerHTML = `<i class="coin"></i>+${q.coins}${q.shards ? ` +${q.shards}\u25c6` : ''}`;
    e.classList.add('show');
    sfx('coin', undefined, 0, 0, 0.8);
    this._featT = setTimeout(() => {
      e.classList.remove('show');
      this._featT = setTimeout(() => { this._featT = 0; this._feat(); }, 350);
    }, 3000);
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

  /** infinite: Eclipse takes no damage, so his bar shows ∞ instead of a health value. */
  setHero(name, infinite = false, stats = false) {
    this.statsBtn.hidden = !stats; // Eclipse's Stat control
    this.hpName.textContent = name;
    this.hpEl.classList.toggle('inf', !!infinite);
    this.el.classList.toggle('hero-inf', !!infinite);
  }

  /** Player level badge with a ring that fills towards the next level. */
  setLevel(level, frac) {
    if (level !== this._lv) {
      this._lv = level;
      this.lvNum.textContent = String(level);
      this.lvEl.classList.remove('up');
      void this.lvEl.offsetWidth;
      if (this._lvQ >= 0) this.lvEl.classList.add('up');
    }
    const q = Math.round(frac * 60) / 60;
    if (q !== this._lvQ) {
      this._lvQ = q;
      this.lvRing.style.setProperty('--p', (q * 360).toFixed(1) + 'deg');
    }
  }

  /** Pickup buffs: seconds left (0 = hidden). i: 0 power boost, 1 invincible. */
  setBuff(i, sec) {
    const q = sec > 0 ? Math.ceil(sec) : 0;
    if (q === this._buffQ[i]) return;
    this._buffQ[i] = q;
    this.buffEls[i].classList.toggle('on', q > 0);
    if (q > 0) this.buffTxt[i].textContent = q + 's';
  }

  /** Health (0..1) and ultimate charge (0..1). Touches the DOM only when values change. */
  setHealth(frac, ult, hurt) {
    const q = Math.round(frac * 200) / 200;
    const low = frac > 0 && frac < 0.25;
    if (low !== this._low) {
      this._low = low;
      this.hpEl.classList.toggle('low', low);
      document.getElementById('fx-low')?.classList.toggle('on', low);
    }
    if (low && performance.now() - (this._beat || 0) > 1000) {
      this._beat = performance.now();
      sfx('heart', undefined, 0, 0, 0.7);
    }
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

  /** Style rank 0..6 with progress to the next one (0..1). Change-only. */
  setStyle(rank, frac) {
    if (rank !== this._stR) {
      const up = rank > (this._stR || 0);
      this._stR = rank;
      this.styleEl.classList.toggle('show', rank > 0);
      if (rank > 0) {
        this.styleB.textContent = RANKS[rank];
        this.styleEl.style.setProperty('--sr', RANK_COLORS[rank]);
        if (up) {
          this.styleEl.classList.remove('up');
          void this.styleEl.offsetWidth;
          this.styleEl.classList.add('up');
        }
      }
    }
    const q = Math.round(frac * 40) / 40;
    if (q !== this._stQ) {
      this._stQ = q;
      this.styleU.style.transform = `scaleX(${q})`;
    }
  }

  /** The fight is over: what the best style rank earned. */
  styleDone(name, color, xp) {
    const e = this.styleEl.querySelector('span');
    e.textContent = `STYLE ${name} +${xp} XP`;
    e.style.color = color;
    e.classList.remove('go');
    void e.offsetWidth;
    e.classList.add('go');
  }

  /** Red arrow round the middle pointing at whatever just hit the hero (rad, 0 = ahead). */
  hurtFrom(rad) {
    const e = this.hurtDirEl;
    e.style.setProperty('--a', rad.toFixed(2) + 'rad');
    e.classList.remove('go');
    void e.offsetWidth;
    e.classList.add('go');
  }

  /** Big comic alert (events, beacons, missions). kind: alert | win | fail | beacon | mission; tag overrides the label. */
  showAlert(title, sub, kind = 'alert', tag = '') {
    sfx(tag === 'LEVEL UP!' ? 'level' : kind === 'win' || kind === 'fail' || kind === 'beacon' ? kind : 'alert');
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
    x = Math.round(x / ui.hud); // screen px -> HUD px
    y = Math.round(y / ui.hud);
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

  /** What Eclipse is doing to time ('' = nothing). */
  setTime(text) {
    if (!this.timeEl) {
      if (!text) return;
      this.timeEl = document.createElement('div');
      this.timeEl.className = 'time-tag';
      this.el.appendChild(this.timeEl);
    }
    this.timeEl.textContent = text;
    this.timeEl.style.display = text ? '' : 'none';
  }

  /** Health bar of the building being smashed (0..1); fades out shortly after the last hit. */
  structure(f) {
    if (!this.stEl) {
      this.stEl = this.el.querySelector('.structure');
      this.stFill = this.el.querySelector('.st-fill');
    }
    this.stFill.style.transform = `scaleX(${Math.max(0, Math.min(1, f)).toFixed(3)})`;
    this.stEl.classList.toggle('low', f < 0.34);
    if (!this.stEl.classList.contains('show')) this.stEl.classList.add('show');
    clearTimeout(this._stTimer);
    this._stTimer = setTimeout(() => this.stEl.classList.remove('show'), f <= 0 ? 900 : 1800);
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
    clearTimeout(this._featT);
    clearTimeout(this._dpTimer);
    clearTimeout(this._spTimer);
    clearTimeout(this._alTimer);
    this._off();
    document.getElementById('fx-low')?.classList.remove('on');
    this.el.remove();
  }
}

export function showPauseMenu(opts) {
  const { onResume, onQuit, onUpgrades, level, points } = opts;
  const el = html(`
    <div class="screen pause-menu">
      <div class="panel pause-panel">
        <h2 class="comic-title">${opts.net ? 'Menu' : 'Paused'}</h2>
        ${level ? `<div class="pause-lv">Level ${level}${points ? ` \u00b7 ${points} upgrade point${points > 1 ? 's' : ''} to spend!` : ''}</div>` : ''}
        <button class="btn big" data-a="resume">Resume</button>
        <div class="pause-grid">
        ${onUpgrades ? '<button class="btn" data-a="upgrades">Upgrades</button>' : ''}
        ${opts.onJournal ? '<button class="btn" data-a="journal">Journal</button>' : ''}
        ${opts.onSettings ? '<button class="btn" data-a="settings">Settings</button>' : ''}
        ${opts.onScans ? '<button class="btn" data-a="scans">Scanned</button>' : ''}
        ${opts.onPhoto ? '<button class="btn" data-a="photo">Photo mode</button>' : ''}
        ${opts.onGameSettings ? '<button class="btn" data-a="gset">Game settings</button>' : ''}
        ${opts.net ? '<button class="btn" data-a="score">Scoreboard</button>' : opts.onMulti ? '<button class="btn" data-a="multi">Multiplayer</button>' : ''}
        <button class="btn" data-a="quit">${opts.net ? (opts.net.isHost ? 'End game for everyone' : 'Leave game') : 'Quit to title'}</button>
        </div>
        <p class="pause-tip">${opts.net ? 'The game keeps going for everyone while this menu is open.' : 'Tip: tap with two fingers anywhere to pause. Your game saves automatically.'}</p>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  placeToast(); // one may be up already
  onPress(el.querySelector('[data-a=resume]'), () => { el.remove(); onResume(); });
  onPress(el.querySelector('[data-a=quit]'), () => { el.remove(); onQuit(); });
  const sc = el.querySelector('[data-a=score]');
  if (sc) onPress(sc, () => opts.onScore?.());
  const mu = el.querySelector('[data-a=multi]');
  if (mu) onPress(mu, () => { el.remove(); opts.onMulti(); });
  const reopen = () => {
    el.remove();
    showPauseMenu({ ...opts, level: opts.levelNow?.() ?? level, points: opts.pointsNow?.() ?? points });
  };
  const jr = el.querySelector('[data-a=journal]');
  if (jr) onPress(jr, () => {
    el.style.display = 'none';
    opts.onJournal(reopen);
  });
  const sn = el.querySelector('[data-a=scans]');
  if (sn) onPress(sn, () => {
    el.style.display = 'none';
    opts.onScans(() => { el.style.display = ''; });
  });
  const ph = el.querySelector('[data-a=photo]');
  if (ph) onPress(ph, () => {
    el.style.display = 'none';
    opts.onPhoto(() => { el.style.display = ''; });
  });
  const st = el.querySelector('[data-a=settings]');
  if (st) onPress(st, () => {
    el.style.display = 'none';
    opts.onSettings(reopen);
  });
  const gs = el.querySelector('[data-a=gset]');
  if (gs) onPress(gs, () => {
    el.style.display = 'none';
    opts.onGameSettings(reopen);
  });
  const up = el.querySelector('[data-a=upgrades]');
  if (up) onPress(up, () => {
    el.style.display = 'none';
    onUpgrades(() => {
      // back from the upgrades screen: refresh the level line
      el.remove();
      showPauseMenu({ ...opts, level: opts.levelNow?.() ?? level, points: opts.pointsNow?.() ?? points });
    });
  });
  return el;
}
