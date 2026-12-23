// Character select: the hero's 3D model on the left (drag to spin, rendered by the
// Showcase), a comic info card on the right. Swipe the card or tap the arrows to
// browse; SELECT to choose. Eclipse's abilities and stats are classified.
import { requireEclipse, eclipseUnlocked } from './eclipseLock.js';
import { html, uiRoot, onPress } from './dom.js';
import { ICONS } from '../input/icons.js';
import { ROSTER } from '../heroes/registry.js';
import { EXTRAS } from '../heroes/extras.js';
import { CARDS } from '../heroes/cards.js';
import { showWardrobe } from './journal.js';
import { playUiPop } from '../audio/audio.js';

const STAT_NAMES = [['health', 'Health'], ['speed', 'Speed'], ['power', 'Power'], ['traversal', 'Traversal']];

function esc(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/** Card HTML (shared with the multiplayer lobby later). */
export function cardHTML(def) {
  const card = CARDS[def.id];
  const red = !!card.redacted;
  const x = EXTRAS[def.id];
  const list = x ? [...card.abilities.filter((a) => a[0] !== 'ultimate'), ['extra', x.name, x.text], ...card.abilities.filter((a) => a[0] === 'ultimate')] : card.abilities;
  const abil = list.map(([icon, name, text]) => `
      <li><span class="ab-icon">${ICONS[icon] || ICONS.special}</span>
        <span class="ab-text"><b>${esc(name)}</b> ${esc(text)}</span>${red ? '<span class="redact"><i>REDACTED</i></span>' : ''}</li>`).join('');
  const stats = STAT_NAMES.map(([k, label]) => `
      <div class="stat"><span class="st-name">${label}</span>
        <span class="st-bar"><span class="st-fill" style="width:${card.stats[k] * 10}%"></span></span>
        <span class="st-num">${red ? '??' : card.stats[k]}</span>${red ? '<span class="redact"><i>REDACTED</i></span>' : ''}</div>`).join('');
  return `
    <div class="hc-head">
      <h2 class="hc-name" style="color:${def.color}">${esc(def.name)}</h2>
      <div class="hc-by">Created by ${esc(def.player)}</div>
      <div class="hc-role">${esc(def.role)}</div>
    </div>
    <div class="hc-sec"><h3>Looks</h3><p>${esc(card.looks)}</p></div>
    <div class="hc-sec"><h3>Backstory</h3><p>${esc(card.backstory)}</p></div>
    <div class="hc-sec${red ? ' classified' : ''}"><h3>Abilities</h3><ul class="hc-abil">${abil}</ul></div>
    <div class="hc-sec${red ? ' classified' : ''}"><h3>Stats</h3><div class="hc-stats">${stats}</div></div>`;
}

/**
 * @param {object} o { showcase, initial (hero id), onSelect(id), onBack() }
 * @returns {{ el, close() }}
 */
export function showHeroSelect({ showcase, initial, onSelect: pick, onBack, canPick = null, title = 'Choose your hero', backLabel = 'Back' }) {
  // Eclipse needs the password (once per launch)
  const onSelect = (id) => {
    if (canPick && !canPick(id)) return;
    if (id === 'eclipse') requireEclipse(() => { selBtn.classList.remove('locked'); pick(id); });
    else pick(id);
  };
  let index = Math.max(0, ROSTER.findIndex((d) => d.id === initial));
  const el = html(`
    <div id="hero-select" class="screen">
      <div class="hs-model" aria-label="Drag to spin the hero"><div class="hs-hint">Drag to spin</div></div>
      <div class="hs-card panel scroll"></div>
      <div class="hs-top">
        <button class="btn small hs-back">${backLabel}</button>
        <h1 class="comic-title hs-title">${title}</h1>
      </div>
      <div class="hs-bottom">
        <button class="btn hs-arrow hs-prev" aria-label="Previous hero">\u25C0</button>
        <div class="hs-dots">${ROSTER.map((d, i) => `<span class="hs-dot" data-i="${i}" style="background:${d.color}"></span>`).join('')}</div>
        <button class="btn hs-arrow hs-next" aria-label="Next hero">\u25B6</button>
        <button class="btn hs-wear">Wardrobe</button>
        <button class="btn big hs-select">Select</button>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const cardEl = el.querySelector('.hs-card');
  const selBtn = el.querySelector('.hs-select');
  const dots = [...el.querySelectorAll('.hs-dot')];

  const show = (i, dir = 0) => {
    index = (i + ROSTER.length) % ROSTER.length;
    const def = ROSTER[index];
    cardEl.innerHTML = cardHTML(def);
    cardEl.scrollTop = 0;
    cardEl.classList.remove('slide-l', 'slide-r');
    void cardEl.offsetWidth;
    if (dir) cardEl.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
    cardEl.classList.toggle('eclipse', !!CARDS[def.id].redacted);
    dots.forEach((d, k) => d.classList.toggle('on', k === index));
    selBtn.classList.toggle('locked', def.id === 'eclipse' && !eclipseUnlocked());
    showcase.show(def.id);
  };
  let ward = null; // the Wardrobe, open next to the model
  const next = (d) => { playUiPop(); show(index + d, d); };

  onPress(el.querySelector('.hs-prev'), () => next(-1));
  onPress(el.querySelector('.hs-next'), () => next(1));
  onPress(el.querySelector('.hs-wear'), () => {
    const id = ROSTER[index].id;
    el.classList.add('trying');
    ward = showWardrobe({ heroId: id, onChange: () => showcase.show(id), onClose: () => { ward = null; el.classList.remove('trying'); } });
  });
  onPress(el.querySelector('.hs-back'), () => onBack());
  onPress(el.querySelector('.hs-select'), () => onSelect(ROSTER[index].id));
  dots.forEach((d) => onPress(d, () => { const k = +d.dataset.i; if (k !== index) show(k, k > index ? 1 : -1); }));

  // drag to spin the model
  const model = el.querySelector('.hs-model');
  let mx = null;
  let mid = -1;
  model.addEventListener('pointerdown', (e) => {
    mx = e.clientX; mid = e.pointerId;
    try { model.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  model.addEventListener('pointermove', (e) => {
    if (e.pointerId !== mid || mx === null) return;
    showcase.spinBy(e.clientX - mx);
    mx = e.clientX;
  });
  const endSpin = (e) => { if (e.pointerId === mid) { mx = null; mid = -1; } };
  model.addEventListener('pointerup', endSpin);
  model.addEventListener('pointercancel', endSpin);

  // swipe the card left/right to browse (vertical drags scroll the text)
  let sx = 0, sy = 0, st = 0, sid = -1;
  cardEl.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; st = performance.now(); sid = e.pointerId; });
  cardEl.addEventListener('pointerup', (e) => {
    if (e.pointerId !== sid) return;
    sid = -1;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6 && performance.now() - st < 700) next(dx < 0 ? 1 : -1);
  });

  const onKey = (e) => {
    if (ward) return;
    if (e.key === 'ArrowLeft') next(-1);
    else if (e.key === 'ArrowRight') next(1);
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(ROSTER[index].id); }
    else if (e.key === 'Escape') onBack();
  };
  window.addEventListener('keydown', onKey);

  showcase.layout = 'select';
  show(index);
  return {
    el,
    get id() { return ROSTER[index].id; },
    close() {
      window.removeEventListener('keydown', onKey);
      ward?.remove();
      el.remove();
    },
  };
}
