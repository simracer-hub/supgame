// Eclipse is password-locked. Every time someone picks him (hero select, hero swap at a
// beacon, the multiplayer lobby, Continue or a ?hero=eclipse link) the password is asked
// for: nothing is remembered on the device. Only a hash of the password is in the code.
import { html, uiRoot, onPress } from './dom.js';

const HASH = '29ef2b1a'; // FNV-1a of the password
// an unlock saved by an older version is cleared, so it no longer skips the password
try { localStorage.removeItem('nvp.eclipseOk'); } catch { /* ignore */ }

function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

/** Eclipse is never left unlocked: the password is asked for each time. */
export function eclipseUnlocked() {
  return false;
}

/** Asks for the password, then runs onOk (or onCancel). */
export function requireEclipse(onOk, onCancel) {
  if (document.querySelector('.eclipse-lock')) return null; // already asking
  const el = html(`
    <div class="screen confirm-box eclipse-lock">
      <div class="panel confirm-panel">
        <h2 class="comic-title">\u{1F512} ECLIPSE IS LOCKED</h2>
        <p>Enter the password to play as Eclipse.</p>
        <form class="el-form" autocomplete="off">
          <input class="el-input" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40" placeholder="Password" aria-label="Eclipse password" />
          <div class="el-msg" aria-live="polite"></div>
          <div class="confirm-btns"><button class="btn" type="button" data-a="ok">Unlock</button><button class="btn small" type="button" data-a="no">Cancel</button></div>
        </form>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const input = el.querySelector('.el-input');
  const msg = el.querySelector('.el-msg');
  const panel = el.querySelector('.confirm-panel');
  // keys typed here must not reach the hero select screen or the game
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter') { e.preventDefault(); tryIt(); }
  });
  el.addEventListener('keyup', (e) => e.stopPropagation());
  let done = false;
  const close = () => { done = true; el.remove(); };
  const cancel = () => { if (done) return; close(); onCancel?.(); };
  const tryIt = () => {
    if (done) return;
    if (fnv(input.value.trim().toLowerCase()) === HASH) {
      close();
      onOk();
      return;
    }
    msg.textContent = input.value ? 'Wrong password. Try again!' : 'Type the password first.';
    panel.classList.remove('shake');
    void panel.offsetWidth;
    panel.classList.add('shake');
    input.select();
  };
  el.querySelector('.el-form').addEventListener('submit', (e) => e.preventDefault());
  onPress(el.querySelector('[data-a=ok]'), tryIt);
  onPress(el.querySelector('[data-a=no]'), cancel);
  setTimeout(() => input.focus(), 50);
  return el;
}
