// Comic speech bubbles for villains and mission dialogue. A bubble either floats over
// a point in the world (a boss's head) or sits under the health bar as a "radio" call
// with the speaker's name. Lines queue up and play one after another. Also the boss
// title splash and the mission briefing card.
//
// Per frame: one projection + a change-only transform write while a world bubble shows.
import { Vector3 } from 'three';
import { html, uiRoot, onPress } from './dom.js';
import { ui } from './uiScale.js';

const _p = new Vector3();

export class Speech {
  constructor(parent) {
    this.el = html(`<div class="bubble"><b class="bb-who"></b><span class="bb-text"></span></div>`);
    this.radio = html(`<div class="radio-call"><b class="rc-who"></b><span class="rc-text"></span></div>`);
    this.title = html(`<div class="boss-title"><small></small><b></b><em></em></div>`);
    parent.appendChild(this.el);
    parent.appendChild(this.radio);
    parent.appendChild(this.title);
    this.who = this.el.querySelector('.bb-who');
    this.text = this.el.querySelector('.bb-text');
    this.rWho = this.radio.querySelector('.rc-who');
    this.rText = this.radio.querySelector('.rc-text');
    this.queue = [];
    this.cur = null; // { who, text, color, anchor, t }
    this.t = 0;
    this._shown = false;
    this._rShown = false;
    this._x = -1; this._y = -1;
    this._titleT = 0;
  }

  /**
   * Queue a line. anchor: a Vector3-like world point to float over (null = radio call).
   * sec: how long it stays (default from the length of the text).
   */
  say(who, text, color = '#ffd23f', anchor = null, sec = 0) {
    this.queue.push({ who, text, color, anchor, sec: sec || Math.min(4.5, 1.6 + text.length * 0.045) });
    if (!this.cur) this._next();
  }

  /** Drop everything (mission over, skip). */
  clear() {
    this.queue.length = 0;
    this.cur = null;
    this._show(false);
    this._showRadio(false);
  }

  get busy() {
    return this.cur !== null;
  }

  _next() {
    const l = this.queue.shift() || null;
    this.cur = l;
    this.t = 0;
    if (!l) {
      this._show(false);
      this._showRadio(false);
      return;
    }
    if (l.anchor) {
      this.who.textContent = l.who;
      this.who.style.color = l.color;
      this.text.textContent = l.text;
      this._showRadio(false);
      this.el.classList.remove('pop');
      void this.el.offsetWidth;
      this.el.classList.add('pop');
    } else {
      this.rWho.textContent = l.who;
      this.rWho.style.background = l.color;
      this.rText.textContent = l.text;
      this._show(false);
      this._showRadio(true);
    }
  }

  _show(on) {
    if (on !== this._shown) {
      this._shown = on;
      this.el.classList.toggle('show', on);
    }
  }

  _showRadio(on) {
    if (on !== this._rShown) {
      this._rShown = on;
      this.radio.classList.toggle('show', on);
    }
  }

  /** Big comic name splash for a boss intro. */
  showTitle(tag, name, sub, color, sec = 3.4) {
    this.title.querySelector('small').textContent = tag;
    const b = this.title.querySelector('b');
    b.textContent = name;
    b.style.color = color;
    this.title.querySelector('em').textContent = sub;
    this.title.classList.remove('show');
    void this.title.offsetWidth;
    this.title.classList.add('show');
    this._titleT = sec;
  }

  hideTitle() {
    this._titleT = 0;
    this.title.classList.remove('show');
  }

  /** Render rate (dt = 0 while paused). */
  update(dt, camera, W, H) {
    W /= ui.hud; // bubbles live in the HUD, which is drawn smaller on phones
    H /= ui.hud;
    if (this._titleT > 0) {
      this._titleT -= dt;
      if (this._titleT <= 0) this.title.classList.remove('show');
    }
    const l = this.cur;
    if (!l) return;
    this.t += dt;
    if (this.t >= l.sec) {
      this._next();
      return;
    }
    if (!l.anchor) return;
    _p.set(l.anchor.x, l.anchor.y, l.anchor.z).project(camera);
    const on = _p.z < 1 && _p.x > -1.1 && _p.x < 1.1 && _p.y > -1.1 && _p.y < 1.2;
    this._show(on);
    if (!on) return;
    // keep the bubble on screen (top area, clear of the buttons)
    const x = Math.round(Math.min(W - 170, Math.max(170, (_p.x * 0.5 + 0.5) * W)));
    const y = Math.round(Math.min(H * 0.55, Math.max(90, (-_p.y * 0.5 + 0.5) * H)));
    if (x !== this._x || y !== this._y) {
      this._x = x;
      this._y = y;
      this.el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  destroy() {
    this.el.remove();
    this.radio.remove();
    this.title.remove();
  }
}

/**
 * Mission briefing card (comic panel). o: { arc, arcIndex, mission, missionIndex, onStart, onLater }
 */
export function showBriefing({ arc, arcIndex, mission, missionIndex, onStart, onLater }) {
  const hex = '#' + arc.color.toString(16).padStart(6, '0');
  const first = missionIndex === 0;
  const el = html(`
    <div class="screen briefing">
      <div class="panel brief-panel" style="--c:${hex}">
        <div class="bf-tag">STORY · ARC ${arcIndex + 1} · MISSION ${missionIndex + 1}/${arc.missions.length}</div>
        <h2 class="comic-title bf-arc">${arc.name}</h2>
        <div class="bf-mission">${mission.boss ? 'BOSS FIGHT: ' : ''}${mission.name}</div>
        ${first ? `<p class="bf-blurb">${arc.blurb}</p>` : ''}
        <p class="bf-brief">${mission.brief}</p>
        <div class="bf-villain"><span>VILLAIN</span><b>${arc.villain}</b></div>
        <div class="bf-btns">
          <button class="btn big" data-a="start">Start mission</button>
          <button class="btn" data-a="later">Not now</button>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=start]'), () => { el.remove(); onStart(); });
  onPress(el.querySelector('[data-a=later]'), () => { el.remove(); onLater(); });
  return { close: () => el.remove(), el };
}
