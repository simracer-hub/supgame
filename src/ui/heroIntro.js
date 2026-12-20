// Hero intro (~7 s, tap to skip): the hero strikes a pose on the showcase stage with a
// sweeping camera and bursts of their colours, their NAME slams in, the backstory is
// typed into a narration box, then the catchphrase pops in a speech bubble.
// Eclipse's intro flashes a glitchy REDACTED stamp before his catchphrase.
import { Color } from 'three';
import { html, uiRoot } from './dom.js';
import { CARDS } from '../heroes/cards.js';
import { playSting } from '../audio/audio.js';

const DURATION = 7.2;
const T_NAME = 0.45;
const T_TYPE0 = 1.1;
const T_TYPE1 = 4.9;
const T_PHRASE = 5.3;
const ease = (t) => 1 - (1 - t) ** 3;

export class HeroIntro {
  constructor(showcase, def, onDone) {
    this.sc = showcase;
    this.def = def;
    this.onDone = onDone;
    this.t = 0;
    this.done = false;
    this.redacted = !!CARDS[def.id].redacted;
    this.hex = new Color(def.color).getHex();
    this.text = CARDS[def.id].backstory.replace(/([.!?\u2014]) (?=[A-Z\u201c])/g, '$1\n');
    this.shown = -1;
    this.flags = 0;
    this.el = html(`
      <div id="hero-intro" class="screen${this.redacted ? ' eclipse' : ''}">
        <div class="hi-flash" style="background:${def.color}"></div>
        <div class="hi-title">
          <div class="hi-name comic-title" style="color:${def.color}"></div>
          <div class="hi-by"></div>
        </div>
        <div class="hi-narr panel"><p></p></div>
        <div class="hi-bubble"></div>
        ${this.redacted ? '<div class="hi-redacted"><span>REDACTED</span></div>' : ''}
        <div class="hi-skip">Tap to skip</div>
      </div>`);
    this.el.querySelector('.hi-name').textContent = def.name;
    this.el.querySelector('.hi-by').textContent = 'Created by ' + def.player;
    this.el.querySelector('.hi-bubble').textContent = def.catchphrase;
    this.narr = this.el.querySelector('.hi-narr p');
    uiRoot().appendChild(this.el);
    this.el.addEventListener('pointerdown', () => this.finish());
    this._onKey = (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') this.finish(); };
    window.addEventListener('keydown', this._onKey);

    showcase.show(def.id);
    showcase.layout = 'intro';
    showcase.autoSpin = false;
    showcase.yaw = Math.PI;
    this._cam(0);
  }

  _cam(t) {
    // sweep in from a low wide angle, drift, then punch in for the catchphrase
    const sc = this.sc;
    const k = ease(Math.min(1, t / 1.6));
    let ang = 1.2 + (0.28 - 1.2) * k - Math.max(0, t - 1.6) * 0.09;
    let dist = 10 + (6.6 - 10) * k - Math.max(0, t - 1.6) * 0.12;
    let h = 0.45 + (1.35 - 0.45) * k;
    if (t > T_PHRASE) {
      const p = ease(Math.min(1, (t - T_PHRASE) / 0.35));
      dist -= 0.8 * p;
      h += 0.15 * p;
      ang *= 1 - 0.6 * p;
    }
    sc.camPos.set(Math.sin(ang) * dist, h, Math.cos(ang) * dist);
    sc.camLook.set(0, 1.55, 0); // look above the hero so the model sits below the title
  }

  update(dt) {
    if (this.done) return;
    this.t += dt;
    const t = this.t;
    const sc = this.sc;
    const fx = sc.fx;
    this._cam(t);
    const once = (bit, at) => {
      if (t < at || this.flags & bit) return false;
      this.flags |= bit;
      return true;
    };
    if (once(1, 0.12)) {
      fx.ring(0, 0.05, 0, 0.5, 6, 0.6, this.hex, 2, 2.5);
      fx.burst(0, 1, 0, 40, 9, 0.9, 0.12, this.hex, true, 0, 2);
      this.el.classList.add('flash');
    }
    if (once(2, T_NAME)) {
      sc.rig.play('pose', 1.5);
      this.el.classList.add('name-in');
      fx.burst(0, 1.4, 0, 30, 12, 0.7, 0.1, 0xffd23f, true);
      fx.ring(0, 1.2, 0, 0.3, 4, 0.5, this.hex, 1.5, 2.5, true, 0);
      playSting(this.redacted ? 'dark' : 'hit');
    }
    if (once(4, T_TYPE0 - 0.15)) this.el.classList.add('narr-in');
    if (t >= T_TYPE0) {
      const n = Math.min(this.text.length, Math.floor(((t - T_TYPE0) / (T_TYPE1 - T_TYPE0)) * this.text.length));
      if (n !== this.shown) {
        this.shown = n;
        this.narr.textContent = this.text.slice(0, n);
      }
    }
    if (this.redacted && once(8, 4.55)) this.el.classList.add('glitch');
    if (this.redacted && once(16, 5.25)) this.el.classList.remove('glitch');
    if (once(32, T_PHRASE)) {
      sc.rig.play(this.redacted ? 'cast' : 'pose', 1.0);
      this.el.classList.add('phrase-in');
      fx.burst(0, 1.6, 0, 50, 14, 0.9, 0.12, this.hex, true, 0, 3);
      fx.ring(0, 0.1, 0, 0.5, 9, 0.7, this.hex, 2.5, 3);
      playSting(this.redacted ? 'dark' : 'chord');
    }
    if (Math.random() < 0.3) {
      const a = Math.random() * 6.28;
      fx.particle(Math.cos(a) * 1.4, 0.1, Math.sin(a) * 1.4, 0, 1.5 + Math.random(), 0, 1.2, 0.07, 0, this.hex);
    }
    if (t >= DURATION) this.finish();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    window.removeEventListener('keydown', this._onKey);
    this.el.remove();
    this.sc.autoSpin = true;
    this.onDone();
  }
}
