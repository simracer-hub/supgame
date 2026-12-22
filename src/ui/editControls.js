// "Edit controls": drag the on-screen buttons to new places, change their size and
// opacity, or reset to the default layout. Works for both layouts (every hero, and
// Eclipse's own). Positions are stored as distances from the bottom-right corner,
// in unscaled px, like the built-in layouts.
import { html, uiRoot, onPress } from './dom.js';
import { LAYOUTS, loadCustom, saveCustomLayout } from '../input/buttons.js';
import { ICONS } from '../input/icons.js';
import { settings, setSetting } from '../core/settings.js';
import { ui } from './uiScale.js';

export function showEditControls(back, startLayout = 'default') {
  const custom = loadCustom();
  let layout = startLayout;
  const el = html(`
    <div class="screen edit-controls">
      <div class="ec-joy"><span>JOYSTICK</span></div>
      <div class="ec-area"></div>
      <div class="panel ec-bar">
        <div class="set-seg ec-lay"><button data-l="default">Every hero</button><button data-l="eclipse">Eclipse</button></div>
        <label>Size <input type="range" class="ec-size" min="0.7" max="1.4" step="0.05"></label>
        <label>Opacity <input type="range" class="ec-op" min="0.2" max="1" step="0.05"></label>
        <button class="btn small" data-a="reset">Reset</button>
        <button class="btn small" data-a="done">Done</button>
      </div>
      <div class="ec-hint">Drag a button to move it</div>
    </div>`);
  uiRoot().appendChild(el);
  const area = el.querySelector('.ec-area');
  const size = el.querySelector('.ec-size');
  const op = el.querySelector('.ec-op');
  size.value = settings.buttonScale;
  op.value = settings.buttonOpacity;

  const pos = (k) => ({ ...LAYOUTS[layout][k], ...(custom[layout]?.[k] || {}) });

  function draw() {
    area.textContent = '';
    for (const b of el.querySelectorAll('.ec-lay button')) b.classList.toggle('sel', b.dataset.l === layout);
    const sc = settings.buttonScale;
    area.style.opacity = String(Math.max(0.2, Math.min(1, settings.buttonOpacity + 0.3)));
    for (const k of Object.keys(LAYOUTS[layout])) {
      const p = pos(k);
      const d = html(`<div class="cbtn ec-btn" data-b="${k}"><div class="icon">${ICONS[k] || ''}</div><div class="lbl">${p.label}</div></div>`);
      const s = p.size * sc;
      const place = (q) => {
        d.style.width = d.style.height = s + 'px';
        d.style.bottom = q.b * sc - s / 2 + 'px';
        if (settings.leftHanded) { d.style.left = q.r * sc - s / 2 + 'px'; d.style.right = ''; }
        else { d.style.right = q.r * sc - s / 2 + 'px'; d.style.left = ''; }
        d.style.fontSize = Math.max(11, s * 0.13) + 'px';
      };
      place(p);
      d.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        d.setPointerCapture(e.pointerId);
        d.classList.add('down');
        const W = window.innerWidth, H = window.innerHeight;
        const move = (ev) => {
          const u = sc * ui.hud; // screen px -> layout units (the HUD is smaller on phones)
          let r = settings.leftHanded ? ev.clientX / u : (W - ev.clientX) / u;
          let bb = (H - ev.clientY) / u;
          const half = p.size / 2;
          r = Math.max(half, Math.min(W / u - half, r));
          bb = Math.max(half, Math.min(H / u - half - 60, bb));
          const c = (custom[layout] || (custom[layout] = {}));
          c[k] = { r: Math.round(r), b: Math.round(bb) };
          place({ ...p, ...c[k] });
        };
        const up = () => {
          d.classList.remove('down');
          d.removeEventListener('pointermove', move);
          d.removeEventListener('pointerup', up);
          d.removeEventListener('pointercancel', up);
        };
        d.addEventListener('pointermove', move);
        d.addEventListener('pointerup', up);
        d.addEventListener('pointercancel', up);
      });
      area.appendChild(d);
    }
  }

  for (const b of el.querySelectorAll('.ec-lay button')) onPress(b, () => { layout = b.dataset.l; draw(); });
  size.addEventListener('input', () => { setSetting('buttonScale', parseFloat(size.value)); draw(); });
  op.addEventListener('input', () => { setSetting('buttonOpacity', parseFloat(op.value)); draw(); });
  onPress(el.querySelector('[data-a=reset]'), () => {
    delete custom[layout];
    setSetting('buttonScale', 1);
    setSetting('buttonOpacity', 0.55);
    size.value = 1;
    op.value = 0.55;
    draw();
  });
  onPress(el.querySelector('[data-a=done]'), () => {
    saveCustomLayout(custom);
    el.remove();
    back?.();
  });
  draw();
  return el;
}
