// Single-player VICTORY (boss beaten / story finished) and GAME OVER (knocked out by a
// boss) screens. Both sit low on the screen so the hero's victory pose (or the boss)
// stays in view behind them, comic-book style.

import { html, onPress, uiRoot } from './dom.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function clear() {
  for (const e of document.querySelectorAll('.end-screen')) e.remove();
}

/**
 * info: { title, sub, hero: def, xp, final } ; onContinue(), onCredits() optional.
 */
export function showVictory(info, onContinue, onCredits) {
  clear();
  const d = info.hero;
  const el = html(`
    <div class="screen mp-winner end-screen sp-victory">
      <div class="panel mp-win-panel" style="--hc:${d.color}">
        <div class="win-burst">${esc(info.title || 'VICTORY!')}</div>
        <div class="win-hero">${esc(info.sub || '')}</div>
        <div class="win-quote">${esc(d.name)}: \u201c${esc(d.catchphrase)}\u201d</div>
        <div class="end-xp">+${info.xp | 0} XP</div>
        <div class="mp-row">
          <button class="btn" data-a="go">Continue</button>
          ${info.final && onCredits ? '<button class="btn small" data-a="credits">Credits</button>' : ''}
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=go]'), () => { el.remove(); onContinue?.(); });
  const c = el.querySelector('[data-a=credits]');
  if (c) onPress(c, () => { el.remove(); onCredits(); });
  return el;
}

/** info: { boss, color, hero: def } ; onRetry(), onQuit(). */
export function showGameOver(info, onRetry, onQuit) {
  clear();
  const el = html(`
    <div class="screen mp-winner end-screen sp-gameover">
      <div class="panel mp-win-panel" style="--hc:${info.color || '#ff4a3a'}">
        <div class="win-burst go-burst">GAME OVER</div>
        <div class="win-hero">${esc(info.boss)} knocked out ${esc(info.hero.name)}!</div>
        <div class="win-quote">Every hero falls sometimes. Get back up and try again.</div>
        <div class="mp-row">
          <button class="btn" data-a="retry">Try again</button>
          <button class="btn small" data-a="quit">Back to the city</button>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=retry]'), () => { el.remove(); onRetry(); });
  onPress(el.querySelector('[data-a=quit]'), () => { el.remove(); onQuit(); });
  return el;
}

export function hideEndScreens() {
  clear();
}
