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
/**
 * While the pause menu is showing, a pop-up would cover its buttons (Resume, on a phone),
 * so the message takes the place of the tip at the bottom of the menu instead.
 */
export function placeToast() {
  if (!toastEl || toastEl.style.display === 'none') return;
  const tip = document.querySelector('.pause-menu .pause-tip');
  if (!tip || !tip.offsetWidth) return; // no menu, or it is hidden behind another screen
  toastEl.style.display = 'none';
  tip.style.minWidth = tip.offsetWidth + 'px'; // the menu keeps its size, so no button moves under a finger
  tip.textContent = toastEl.textContent;
  tip.classList.add('news');
}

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
  placeToast();
}

/**
 * Tap inside a scrolling list: fires on release if the finger barely moved, so
 * scrolling the list never presses what is under the finger.
 */
export function onTap(el, fn) {
  let sx = 0, sy = 0, down = false;
  el.addEventListener('pointerdown', (e) => {
    down = true;
    sx = e.clientX;
    sy = e.clientY;
    el.classList.add('pressed');
  });
  el.addEventListener('pointerup', (e) => {
    el.classList.remove('pressed');
    if (!down) return;
    down = false;
    if (Math.abs(e.clientX - sx) < 12 && Math.abs(e.clientY - sy) < 12) {
      e.preventDefault();
      fn(e);
    }
  });
  const cancel = () => {
    down = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
}

/** Simple yes/no comic dialog. */
export function confirmBox(title, text, yes, no, onYes, onNo) {
  const el = html(`
    <div class="screen confirm-box">
      <div class="panel confirm-panel">
        <h2 class="comic-title"></h2>
        <p></p>
        <div class="confirm-btns"><button class="btn" data-a="yes"></button><button class="btn small" data-a="no"></button></div>
      </div>
    </div>`);
  el.querySelector('h2').textContent = title;
  el.querySelector('p').textContent = text;
  el.querySelector('[data-a=yes]').textContent = yes;
  el.querySelector('[data-a=no]').textContent = no;
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=yes]'), () => { el.remove(); onYes?.(); });
  onPress(el.querySelector('[data-a=no]'), () => { el.remove(); onNo?.(); });
  return el;
}
