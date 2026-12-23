// Emote picker: eight little performances round the smiley button (or press B).
import { html, onPress } from './dom.js';
import { EMOTES } from '../heroes/emotes.js';

let open = null;
export function closeEmotes() {
  open?.remove();
  open = null;
}

export function toggleEmotes(parent, pick) {
  if (open) return closeEmotes();
  open = html(`<div class="emotes">${EMOTES.map((e, i) => `<button data-i="${i}"><span>${e.icon}</span><small>${e.name}</small></button>`).join('')}</div>`);
  parent.appendChild(open);
  const el = open;
  for (const b of el.querySelectorAll('button')) onPress(b, () => { closeEmotes(); pick(EMOTES[+b.dataset.i]); });
  setTimeout(() => { if (open === el) closeEmotes(); }, 6000);
}
