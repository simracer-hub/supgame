// Comic pop-ups that follow points in the world: damage numbers and POW!/KO!/10/10!
// words. A fixed pool of DOM elements; only transform/opacity change per frame
// (compositor-only, no layout), and only for live pops.
import { Vector3 } from 'three';

const POOL = 28;
const _p = new Vector3();

export class Popups {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'popups';
    (document.getElementById('fx') || document.body).appendChild(this.el);
    this.items = [];
    for (let i = 0; i < POOL; i++) {
      const e = document.createElement('div');
      e.className = 'pop';
      e.style.opacity = '0';
      this.el.appendChild(e);
      this.items.push({ e, active: false, x: 0, y: 0, z: 0, t: 0, life: 0, word: false, rise: 0, jx: 0, text: '', color: '', big: false });
    }
    this.next = 0;
  }

  _get() {
    // reuse the oldest slot when full
    const it = this.items[this.next];
    this.next = (this.next + 1) % POOL;
    return it;
  }

  _show(it, x, y, z, text, color, word, big, life) {
    it.active = true;
    it.x = x; it.y = y; it.z = z;
    it.t = 0;
    it.life = life;
    it.word = word;
    it.big = big;
    it.jx = (Math.random() - 0.5) * 40;
    if (it.text !== text) {
      it.text = text;
      it.e.textContent = text;
    }
    if (it.color !== color) {
      it.color = color;
      it.e.style.color = color;
    }
    const cls = word ? (big ? 'pop word big' : 'pop word') : 'pop num';
    if (it.e.className !== cls) it.e.className = cls;
  }

  number(x, y, z, dmg, color = '#fff') {
    const v = Math.round(dmg);
    if (v <= 0) return;
    this._show(this._get(), x, y, z, String(v), color, false, false, 0.75);
  }

  word(x, y, z, text, color = '#ffd23f', big = false) {
    // one of each word at a time (area hits on a crowd say it once)
    for (let i = 0; i < POOL; i++) {
      const it = this.items[i];
      if (it.active && it.word && it.text === text && it.t < 0.3) return;
    }
    this._show(this._get(), x, y, z, text, color, true, big, 0.85);
  }

  clear() {
    for (const it of this.items) {
      it.active = false;
      it.e.style.opacity = '0';
    }
  }

  update(dt, camera, w, h) {
    for (let i = 0; i < POOL; i++) {
      const it = this.items[i];
      if (!it.active) continue;
      it.t += dt;
      if (it.t >= it.life) {
        it.active = false;
        it.e.style.opacity = '0';
        continue;
      }
      const u = it.t / it.life;
      _p.set(it.x, it.y + (it.word ? 0.4 * u : 1.1 * u), it.z).project(camera);
      if (_p.z > 1) {
        it.e.style.opacity = '0';
        continue;
      }
      const sx = (_p.x * 0.5 + 0.5) * w + (it.word ? 0 : it.jx);
      const sy = (-_p.y * 0.5 + 0.5) * h;
      // pop in fast, hold, fade out
      const s = it.word ? (u < 0.15 ? 0.4 + (u / 0.15) * 0.9 : 1.3 - Math.min(0.3, (u - 0.15) * 0.6)) : u < 0.1 ? 0.6 + u * 5 : 1.1;
      const a = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
      it.e.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0) translate(-50%,-50%) scale(${s.toFixed(3)})`;
      it.e.style.opacity = a.toFixed(2);
    }
  }
}
