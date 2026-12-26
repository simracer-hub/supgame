// The little menu the POWERS button opens: one card for each power type (game/powerTypes.js).
import { html, onPress } from './dom.js';
import { ICONS } from '../input/icons.js';
import { POWER_TYPES } from '../game/powerTypes.js';

let open = null, timer = 0;

export function closePowers() {
  clearTimeout(timer);
  open?.remove();
  open = null;
}

export function togglePowers(parent, now, pick) {
  if (open?.isConnected) return closePowers();
  closePowers();
  open = html(`<div class="powers"><b>POWER TYPE</b><div>${POWER_TYPES.map((t) => `<button data-t="${t.id}" class="${t.id === now ? 'on' : ''}" style="--a:${t.bg[0]};--b:${t.bg[1]};--c:${t.fg}"><i>${ICONS[t.icon]}</i><span>${t.name}</span><small>${t.about}</small></button>`).join('')}</div></div>`);
  parent.appendChild(open);
  for (const b of open.querySelectorAll('button')) onPress(b, () => { closePowers(); pick(b.dataset.t); });
  timer = setTimeout(closePowers, 8000);
}
