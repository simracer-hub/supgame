// Small DOM helpers for the HTML/CSS UI layer. UI is only touched when values change.

export const uiRoot = () => document.getElementById('ui');

/** Create an element from an HTML string. */
export function html(str) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return t.content.firstElementChild;
}

/** Fire on touch-down (not touch-up) for instant response, with press feedback. */
export function onPress(el, fn) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('pressed');
    fn(e);
  });
  const up = () => el.classList.remove('pressed');
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
}

/** Set textContent only when it actually changes (avoids needless layout/paint). */
export function setText(el, text) {
  if (el._text !== text) {
    el._text = text;
    el.textContent = text;
  }
}

let toastEl = null;
let toastTimer = 0;
export function toast(msg, ms = 2200) {
  if (!toastEl) {
    toastEl = html('<div class="toast panel"></div>');
    uiRoot().appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  // restart the pop-in animation
  toastEl.style.animation = 'none';
  void toastEl.offsetWidth;
  toastEl.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.style.display = 'none'), ms);
}
