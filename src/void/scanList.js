// The "Scanned" list, from Eclipse's pause menu and map: everyone and everything VOID has
// scanned this match (or since the game was opened, in single player). Tap one to read it again.
import { html, uiRoot, onPress, onTap } from '../ui/dom.js';
import { reportHtml } from './scanPanel.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const GROUPS = [['Players', (r) => r.player], ['Bosses', (r) => r.cls === 'boss'], ['Enemies', (r) => r.cls === 'foe']];

/** list: Map of reports. onClose() when it's shut. Returns { close }. */
export function showScanList(list, onClose) {
  const all = [...list.values()].reverse();
  const el = html(`
    <div class="screen scan-list">
      <div class="panel sl-panel">
        <div class="set-head"><h2 class="comic-title">Scanned</h2><button class="btn set-done" data-a="done">Done</button></div>
        <div class="sl-cols">
          <div class="sl-names scroll">${all.length ? GROUPS.map(([g, is]) => {
    const rs = all.filter(is);
    return rs.length ? `<h4>${g}</h4>${rs.map((r) => `<button data-i="${all.indexOf(r)}"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></button>`).join('')}` : '';
  }).join('') : '<p>Nothing scanned yet. Tap an enemy to scan it.</p>'}</div>
          <div class="sl-rep scroll"></div>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const box = el.querySelector('.sl-rep');
  const buttons = [...el.querySelectorAll('.sl-names button')];
  const pick = (b) => {
    for (const q of buttons) q.classList.toggle('sel', q === b);
    box.innerHTML = reportHtml(all[+b.dataset.i]);
    box.scrollTop = 0;
  };
  for (const b of buttons) onTap(b, () => pick(b));
  if (buttons[0]) pick(buttons[0]);
  const close = () => { el.remove(); };
  onPress(el.querySelector('[data-a=done]'), () => { close(); onClose?.(); });
  return { close };
}
