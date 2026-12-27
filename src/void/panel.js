// The small gold-and-purple panel that shows what VOID is saying, with a waveform that
// moves with the words. It sits under the health bar (below the party list in multiplayer),
// never takes touches, and is only written to when a line starts or ends (plus one
// transform a frame while VOID is talking).
import { html } from '../ui/dom.js';

export class SpeechPanel {
  constructor(parent) {
    this.el = html(`<div class="void-say" aria-live="polite"><div class="vs-head"><i class="vs-core"></i><b>VOID</b><span class="vs-wave">${'<u></u>'.repeat(9)}</span></div><p></p></div>`);
    this.text = this.el.querySelector('p');
    this.wave = this.el.querySelector('.vs-wave');
    this.party = parent.querySelector('.mp-party');
    this.parent = parent;
    this.shown = false;
    this._k = -1;
    parent.appendChild(this.el);
  }

  show(text) {
    this.text.textContent = text;
    // multiplayer: under the names of everyone in the game
    const party = this.party?.isConnected ? this.party : (this.party = document.querySelector('.mp-party'));
    const h = party ? party.offsetHeight : 0;
    this.el.style.setProperty('--vy', (h ? h + 12 : 0) + 'px');
    this.shown = true;
    this.el.classList.add('show');
  }

  hide() {
    if (!this.shown) return;
    this.shown = false;
    this.el.classList.remove('show');
  }

  /** Every frame while talking. */
  level(k) {
    const q = Math.round((0.12 + k * 0.88) * 25) / 25;
    if (q === this._k) return;
    this._k = q;
    this.wave.style.transform = `scaleY(${q})`;
  }

  destroy() { this.el.remove(); }
}

