// On-screen action buttons: layouts (default + Eclipse), DOM, press handling and
// visual state (cooldown rings, ready glow, toggles). Buttons fire on touch-DOWN.
// All DOM updates are change-only so the HUD never costs anything per frame.
import { ICONS } from './icons.js';
import { pressButton, releaseButton, setSource } from './inputState.js';
import { settings } from '../core/settings.js';
import { on, emit } from '../core/events.js';
import { ui } from '../ui/uiScale.js';

// Positions: distance in CSS px from the bottom-right corner (inside safe areas) to the
// button centre, before buttonScale. `size` is the diameter (min 70 per spec, cycle excepted).
export const LAYOUTS = {
  default: {
    attack: { r: 100, b: 100, size: 124, label: 'ATTACK' },
    jump: { r: 238, b: 62, size: 90, label: 'JUMP' },
    special: { r: 80, b: 245, size: 86, label: 'SPECIAL' },
    ultimate: { r: 215, b: 198, size: 90, label: 'ULT' },
    move: { r: 360, b: 58, size: 82, label: 'MOVE' },
    cycle: { r: 160, b: 330, size: 62, label: 'CYCLE' },
    extra: { r: 172, b: 312, size: 78, label: 'TRICK' },
    descend: { r: 350, b: 172, size: 82, label: 'DOWN' },
    context: { r: 337, b: 306, size: 86, label: 'ACTION' },
    sprint: { r: 247, b: 290, size: 72, label: 'SPRINT' },
    team: { r: 455, b: 260, size: 80, label: 'TEAM' },
    shield: { r: 470, b: 150, size: 76, label: 'SHIELD' },
    dodge: { r: 472, b: 54, size: 78, label: 'DODGE' },
    punch: { r: 344, b: 172, size: 82, label: 'PUNCH' }, // only heroes on foot whose attack isn't a punch (DOWN's spot)
  },
  eclipse: {
    nova: { r: 100, b: 100, size: 128, label: 'SUPERNOVA' },
    fly: { r: 245, b: 62, size: 94, label: 'FLY' },
    slam: { r: 82, b: 250, size: 86, label: 'SLAM' },
    blast: { r: 222, b: 205, size: 84, label: 'BLAST' },
    warp: { r: 372, b: 58, size: 84, label: 'WARP' },
    grip: { r: 360, b: 178, size: 84, label: 'GRIP' },
    freeze: { r: 168, b: 345, size: 82, label: 'FREEZE' },
    descend: { r: 495, b: 62, size: 80, label: 'DOWN' },
    punch: { r: 258, b: 298, size: 80, label: 'PUNCH' },
    dodge: { r: 485, b: 168, size: 78, label: 'DODGE' },
    sprint: { r: 262, b: 385, size: 74, label: 'SPRINT' },
    context: { r: 366, b: 302, size: 86, label: 'ACTION' },
    team: { r: 470, b: 285, size: 80, label: 'TEAM' },
    // control of time, in a row along the bottom
    fast: { r: 602, b: 56, size: 76, label: 'FAST' },
    slow: { r: 692, b: 56, size: 76, label: 'SLOW' },
    rewind: { r: 782, b: 56, size: 76, label: 'REWIND' },
    // his power types: each one changes what the others do (named after the ids in game/powerTypes.js)
    ruin: { r: 586, b: 142, size: 74, label: 'RUIN' },
    void: { r: 664, b: 142, size: 74, label: 'COSMOS' },
    shadow: { r: 742, b: 142, size: 74, label: 'SHADOW' },
    first: { r: 820, b: 142, size: 74, label: 'ECLIPSE' },
    colossus: { r: 742, b: 224, size: 78, label: 'TITAN' }, // 60 m tall, until he taps it again (game/titan.js)
  },
};

const LAYOUT_KEY = 'nvp.layout.v1';
export function loadCustom() {
  try {
    return JSON.parse(localStorage.getItem(LAYOUT_KEY)) || {};
  } catch {
    return {};
  }
}
export function saveCustomLayout(custom) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(custom));
  } catch {
    /* ignore */
  }
  emit('layout-custom');
}

const RING_R = 46;
const RING_LEN = 2 * Math.PI * RING_R;

class ButtonView {
  constructor(name, def) {
    this.name = name;
    this.def = def;
    const el = document.createElement('div');
    el.className = 'cbtn';
    el.dataset.b = name;
    el.innerHTML =
      `<svg class="ring" viewBox="0 0 100 100"><circle cx="50" cy="50" r="${RING_R}" /></svg>` +
      `<div class="icon">${ICONS[name] || ''}</div><div class="lbl">${def.label}</div>`;
    this.el = el;
    this.ring = el.querySelector('.ring circle');
    this.ring.style.strokeDasharray = String(RING_LEN);
    this.ring.style.strokeDashoffset = String(RING_LEN);
    this.iconEl = el.querySelector('.icon');
    this.visible = true;
    this.cool = -1;
    this.ready = false;
    this.active = false;
    this.disabled = false;
    this.pointers = 0;

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.pointers++;
      el.classList.add('down');
      setSource('touch');
      pressButton(name);
    });
    const up = (e) => {
      if (this.pointers === 0) return;
      e.preventDefault();
      this.pointers--;
      if (this.pointers === 0) el.classList.remove('down');
      releaseButton(name);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', (e) => { if (this.pointers > 0) up(e); });
  }

  place(def, scale, leftHanded) {
    const s = def.size * scale;
    const st = this.el.style;
    st.width = st.height = s + 'px';
    st.bottom = def.b * scale - s / 2 + 'px';
    if (leftHanded) {
      st.left = def.r * scale - s / 2 + 'px';
      st.right = '';
    } else {
      st.right = def.r * scale - s / 2 + 'px';
      st.left = '';
    }
    st.fontSize = Math.max(11, 9 / ui.hud, s * 0.13) + 'px'; // labels stay readable on phones
  }

  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    this.el.style.display = v ? '' : 'none';
    if (!v && this.pointers > 0) {
      while (this.pointers > 0) { this.pointers--; releaseButton(this.name); }
      this.el.classList.remove('down');
    }
  }

  /** frac: 0 = ready, 1 = just used. Quantised to avoid needless style writes. */
  setCooldown(frac) {
    const q = Math.round(Math.max(0, Math.min(1, frac)) * 60) / 60;
    if (q === this.cool) return;
    this.cool = q;
    this.ring.style.strokeDashoffset = String(RING_LEN * (1 - q));
    this.el.classList.toggle('cooling', q > 0);
  }

  setLabel(text) {
    if (text === this._label) return;
    this._label = text;
    this.el.querySelector('.lbl').textContent = text;
  }

  setReady(v) {
    if (v === this.ready) return;
    this.ready = v;
    this.el.classList.toggle('ready', v);
  }

  setActive(v) {
    if (v === this.active) return;
    this.active = v;
    this.el.classList.toggle('active', v);
  }

  setDisabled(v) {
    if (v === this.disabled) return;
    this.disabled = v;
    this.el.classList.toggle('disabled', v);
  }

  setIcon(svgString, label) {
    if (this._icon === svgString) return;
    this._icon = svgString;
    this.iconEl.innerHTML = svgString;
    if (label) this.el.querySelector('.lbl').textContent = label;
  }
}

export class ButtonPanel {
  constructor(parent) {
    this.root = document.createElement('div');
    this.root.className = 'cbtns';
    parent.appendChild(this.root);
    this.layoutName = 'default';
    this.views = Object.create(null);
    this.custom = loadCustom();
    this.setLayout('default');
    this._offs = [
      on('settings', (key) => {
        if (key === 'buttonScale' || key === 'leftHanded' || key === 'buttonOpacity') this.applyPlacement();
      }),
      on('uiscale', () => {
        if (this.layoutName) this.applyPlacement();
      }),
      on('layout-custom', () => {
        this.custom = loadCustom();
        this.applyPlacement();
      }),
    ];
  }

  setLayout(name) {
    this.layoutName = name;
    this.root.textContent = '';
    this.views = Object.create(null);
    const layout = LAYOUTS[name];
    for (const key of Object.keys(layout)) {
      const v = new ButtonView(key, layout[key]);
      this.views[key] = v;
      this.root.appendChild(v.el);
    }
    this.applyPlacement();
  }

  applyPlacement() {
    const layout = LAYOUTS[this.layoutName];
    const custom = this.custom[this.layoutName] || {};
    for (const key of Object.keys(this.views)) {
      const def = { ...layout[key], ...(custom[key] || {}) };
      this.views[key].place(def, settings.buttonScale, settings.leftHanded);
    }
    this.root.style.opacity = String(Math.max(0.2, Math.min(1, settings.buttonOpacity + 0.3)));
  }

  get(name) {
    return this.views[name];
  }

  destroy() {
    for (const f of this._offs) f();
    this._offs.length = 0;
  }
  setVisible(name, v) {
    const b = this.views[name];
    if (b) b.setVisible(v);
  }
}
