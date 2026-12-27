// VOID's sense of timing: what gets said, when, and what is better left unsaid.
// The words come from a "source" with one method, line(topic, data) -> text (or a promise
// of one, or null for nothing to say). The offline source below picks from lines.js; a live
// chat could be plugged in later with setSource() and nothing else would have to change.
import { LINES } from './lines.js';
import { settings } from '../core/settings.js';

const KEY = 'nvp.void.v1';
const TIP_MAX = 3;
/** Seconds between remarks for each chattiness; chat: whether idle chatter is on at all. */
const PACE = {
  quiet: { gap: 45, news: 12, chat: false },
  normal: { gap: 18, news: 5, chat: true },
  chatty: { gap: 8, news: 2.5, chat: true },
};

let tips = {};
try { tips = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* no storage: tips just start over */ }

const fill = (text, d) => (d === undefined || d === null ? text : text.replace(/\{x\}/g, () => String(d)));

/** The pre-written lines: first-time ones once, then a shuffled bag per topic. */
export class OfflineSource {
  constructor() {
    this.bags = new Map();
    this.seen = new Set();
    this.last = new Map();
  }

  line(topic, data) {
    const T = LINES[topic];
    if (!T) return null;
    if (T.first && !this.seen.has(topic)) {
      this.seen.add(topic);
      return fill(T.first[(Math.random() * T.first.length) | 0], data);
    }
    let bag = this.bags.get(topic);
    if (!bag || !bag.length) {
      bag = T.any.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        const t = bag[i]; bag[i] = bag[j]; bag[j] = t;
      }
      // the last one of the old bag is never the first of the new one
      if (bag.length > 1 && bag[bag.length - 1] === this.last.get(topic)) bag.unshift(bag.pop());
      this.bags.set(topic, bag);
    }
    const text = bag.pop();
    this.last.set(topic, text);
    return fill(text, data);
  }
}

export class Brain {
  /** speak(text): starts saying it. */
  constructor(speak) {
    this.speak = speak;
    this.source = new OfflineSource();
    this.t = 0;
    this.quietT = 99; // seconds since the last line ended
    this.said = new Map(); // topic -> when
    this.wait = null; // one line held back until there's room: { topic, data, p, until }
    this.asked = 0; // (a live source answers later: only the newest answer counts)
  }

  setSource(source) { this.source = source; }

  /** Something happened. Returns true if VOID will (or may soon) say something about it. */
  say(topic, data) {
    const T = LINES[topic];
    if (!T) return false;
    const pace = PACE[settings.voidChat] || PACE.normal;
    if (T.p === 0 && !pace.chat) return false;
    if (T.tip && (tips[topic] || 0) >= TIP_MAX) return false;
    const last = this.said.get(topic);
    if (last !== undefined && this.t - last < T.cd) return false;
    if (this.wait && this.wait.p > T.p) return false;
    const w = this.wait || (this.wait = { topic: '', data: null, p: 0, until: 0 });
    w.topic = topic; w.data = data; w.p = T.p;
    w.until = this.t + (T.life ? T.life : T.p === 3 ? 20 : T.p === 2 ? 14 : T.p === 1 ? 5 : 2);
    return true;
  }

  /** busy: talking now. held: someone else is talking, or the game is showing something. */
  update(dt, busy, held) {
    this.t += dt;
    this.quietT = busy ? 0 : this.quietT + dt;
    const w = this.wait;
    if (!w) return;
    if (this.t > w.until) { this.wait = null; return; }
    if (busy || held) return;
    const pace = PACE[settings.voidChat] || PACE.normal;
    const gap = w.p === 3 ? 0.25 : w.p === 2 ? pace.news : w.p === 1 ? pace.gap : pace.gap * 1.6;
    if (this.quietT < gap) return;
    this.wait = null;
    this.said.set(w.topic, this.t);
    if (LINES[w.topic].tip) {
      tips[w.topic] = (tips[w.topic] || 0) + 1;
      try { localStorage.setItem(KEY, JSON.stringify(tips)); } catch { /* fine */ }
    }
    const n = ++this.asked;
    const r = this.source.line(w.topic, w.data);
    if (r && typeof r.then === 'function') r.then((text) => { if (n === this.asked && text) this.speak(text); }, () => {});
    else if (r) this.speak(r);
  }

  /** Forget whatever was about to be said (paused, swapped hero, left the game). */
  hush() {
    this.wait = null;
    this.asked++;
  }
}
