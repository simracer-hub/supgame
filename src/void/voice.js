// VOID's voice: the browser's own speech, on this device only (some browsers offer voices
// that send the words to a server; those are never used). British if there is one, calm and
// a little low. No suitable voice, or sound turned off: the words still appear on the panel
// and everything keeps the same timing.
//
// level (0..1) follows the words: the chest core and the panel's waveform pulse with it.
import { settings } from '../core/settings.js';
import { sfx, duckMusic } from '../audio/audio.js';

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null;
const LIKED = /daniel|arthur|oliver|george|ryan|thomas|james|harry/i;
const PLAIN = /alex|aaron|tom|david|mark|guy|samantha|karen|moira/i;
const WORDS_PER_SEC = 2.7;

let voice = null;
/** The best voice that lives on this device: British first, then any plain English one. */
export function pickVoice(list) {
  let best = null, score = 0;
  for (const v of list) {
    if (!v.localService || !/^en/i.test(v.lang)) continue;
    const gb = /^en[-_]gb/i.test(v.lang);
    let s = gb ? 10 : 1;
    if (LIKED.test(v.name)) s += gb ? 4 : 1;
    else if (PLAIN.test(v.name)) s += 2;
    if (/enhanced|premium|siri/i.test(v.name + v.voiceURI)) s += 1;
    if (/novelty|eloquence|compact/i.test(v.voiceURI || '')) s -= 0.5;
    if (s > score) { score = s; best = v; }
  }
  return best;
}
function refresh() {
  try { voice = pickVoice(synth.getVoices()); } catch { voice = null; }
}
if (synth) {
  refresh();
  synth.addEventListener?.('voiceschanged', refresh);
}

/** iPhones and iPads only let a page speak after it has spoken once inside a tap. */
let unlocked = false;
function unlock() {
  if (unlocked || !synth) return;
  unlocked = true;
  for (const e of ['touchend', 'pointerup', 'click', 'keydown']) window.removeEventListener(e, unlock, true);
  try {
    if (synth.speaking) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
  } catch { /* the words still show on the panel */ }
}
export function armUnlock() {
  if (unlocked || !synth) return;
  for (const e of ['touchend', 'pointerup', 'click', 'keydown']) window.addEventListener(e, unlock, true);
}

export class Voice {
  constructor() {
    this.level = 0;
    this.on = false;
    this.t = 0;
    this.dur = 0;
    this.gap = 1 / WORDS_PER_SEC;
    this.nextWord = 0;
    this.live = false; // the browser is telling us where each word starts
    this.aloud = false;
    this.u = null; // kept so the browser can't throw it away mid-sentence
  }

  speak(text) {
    this.stop(true);
    const n = text.split(/\s+/).length;
    this.on = true;
    this.t = 0;
    this.live = false;
    this.nextWord = 0.15;
    this.dur = Math.max(1.8, 0.5 + n / WORDS_PER_SEC);
    this.aloud = false;
    sfx('voidIn', undefined, undefined, undefined, 0.5);
    if (synth && !voice) refresh();
    if (!synth || !voice || !settings.voidVoice || settings.sfxVolume <= 0.01) return;
    const u = new SpeechSynthesisUtterance(text);
    this.u = u;
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.97;
    u.pitch = 0.82;
    u.volume = Math.min(1, settings.sfxVolume);
    this.aloud = true;
    this.began = false;
    this.dur += 6; // the end event decides; this is only for browsers that forget to send one
    u.onstart = () => { if (this.u === u) { this.began = true; this.t = 0; this.nextWord = 0.05; } };
    u.onboundary = () => { if (this.u === u) { this.live = true; this.level = 1; } };
    u.onend = () => { if (this.u === u) this._done(); };
    u.onerror = () => {
      // not allowed or interrupted: carry on as words on the panel
      if (this.u !== u) return;
      this.u = null;
      this.aloud = false;
      duckMusic(false);
      this.dur = Math.max(this.t + 1.2, 0.5 + n / WORDS_PER_SEC);
    };
    try {
      if (synth.speaking || synth.pending) synth.cancel();
      synth.speak(u);
      duckMusic(true);
    } catch {
      u.onerror();
    }
  }

  /** Every frame. */
  update(dt) {
    this.level *= Math.exp(-dt * 7);
    if (this.level < 0.004) this.level = 0;
    if (!this.on) return;
    this.t += dt;
    if (!this.live && this.t >= this.nextWord) { // no word timing from the browser: a steady speaking rhythm
      this.level = 0.65 + Math.random() * 0.35;
      this.nextWord = this.t + this.gap * (0.7 + Math.random() * 0.7);
    }
    if (this.t >= this.dur) {
      if (this.aloud && synth?.speaking && this.t < this.dur + 6) return;
      this._done();
    }
  }

  _done() {
    this.u = null;
    if (!this.on) return;
    this.on = false;
    this.aloud = false;
    duckMusic(false);
    sfx('voidOut', undefined, undefined, undefined, 0.35);
  }

  stop(quiet = false) {
    const was = this.on;
    const aloud = this.aloud;
    this.u = null;
    this.on = false;
    this.aloud = false;
    if (was) duckMusic(false);
    if (aloud) try { synth.cancel(); } catch { /* fine */ }
    if (!quiet) this.level = 0;
  }
}
