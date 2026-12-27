// The holographic scan report. It slides open beside whatever was scanned, stays clear of
// the buttons, lets every touch through to the game underneath (tapping it closes it), and
// closes by itself. The page is only laid out once, when it opens.
import { html } from '../ui/dom.js';
import { ui } from '../ui/uiScale.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The inside of a report (the panel in the game and the Scanned list both use it). */
export function reportHtml(r) {
  if (r.player) return r.player.html(r);
  return `
    <div class="sr-head"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></div>
    ${r.hp ? `<div class="sr-hp"><i style="transform:scaleX(${(r.hp[0] / (r.hp[1] || 1)).toFixed(3)})"></i><span>${r.hp[0]} / ${r.hp[1]}</span></div>` : ''}
    <div class="sr-cols">${r.blocks.map(([h, li], i) => `<div class="sr-b${r.now && h.startsWith('PHASE') ? (h === 'PHASE ' + r.now ? ' now' : ' later') : ''}"><h4>${esc(h)}</h4>${li.map((t) => `<p>${esc(t)}</p>`).join('')}</div>`).join('')}</div>
    <div class="sr-tip"><i class="vs-core"></i><p>${esc(r.tip)}</p></div>`;
}

export class ScanPanel {
  constructor(parent) {
    this.el = html('<div class="scan-rep"><div class="sr-in"></div><i class="sr-bar"></i></div>');
    this.inner = this.el.querySelector('.sr-in');
    this.bar = this.el.querySelector('.sr-bar');
    parent.appendChild(this.el);
    this.open = false;
    this.t = 0;
    this.rect = { l: 0, t: 0, r: 0, b: 0 }; // screen px
    this.report = null;
  }

  /** sx: where the target is on the screen, 0..1. */
  show(r, sx = 0.5, sec = 7) {
    this.report = r;
    this.inner.innerHTML = reportHtml(r);
    const W = window.innerWidth / ui.hud, H = window.innerHeight / ui.hud;
    const flat = H < 720; // phones: wider and shorter
    const el = this.el;
    el.classList.toggle('flat', flat);
    el.classList.toggle('pl', !!r.player);
    // clear of the health bar and mission panel above, and of the buttons at the right and below
    const top = 152, bottom = flat ? 196 : 226, right = flat ? 520 : 516;
    const w = flat ? Math.min(r.player ? 880 : 620, W - right - 14) : Math.min(r.player ? 500 : 340, W - right - 14);
    el.classList.toggle('wide', w > 740);
    const min = 14, max = Math.max(min, W - right - w);
    const x = Math.round(Math.min(max, Math.max(min, sx < 0.5 ? sx * W + 70 : sx * W - w - 70)));
    el.style.width = w + 'px';
    el.style.left = x + 'px';
    el.style.top = top + 'px';
    el.style.setProperty('--k', '1');
    this.bar.style.animation = 'none';
    // too tall for the space: shrink it to fit
    const room = H - top - bottom;
    el.classList.remove('tight');
    if (room / el.offsetHeight < (r.player ? 0.66 : 0.85)) el.classList.add('tight'); // small phones: only what matters now (the Scanned list has it all)
    const h = el.offsetHeight;
    const k = Math.max(0.62, Math.min(1, room / h));
    el.style.setProperty('--k', k.toFixed(3));
    this.bar.style.animation = `sr-time ${sec}s linear forwards`;
    el.classList.add('show');
    document.documentElement.classList.add('void-report');
    const u = ui.hud;
    this.rect.l = x * u; this.rect.t = top * u; this.rect.r = (x + w * k) * u; this.rect.b = (top + h * k) * u;
    this.open = true;
    this.t = sec;
  }

  hit(x, y) {
    const r = this.rect;
    return this.open && x > r.l && x < r.r && y > r.t && y < r.b;
  }

  update(dt) {
    if (!this.open) return;
    this.t -= dt;
    if (this.t <= 0) this.close();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.report = null;
    this.el.classList.remove('show');
    document.documentElement.classList.remove('void-report');
  }

  destroy() {
    this.close();
    this.el.remove();
  }
}
