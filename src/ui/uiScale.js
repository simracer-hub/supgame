// Phones (and small tablets): the HUD and the menus are laid out at an iPad-like size and
// shrunk to fit, so every screen keeps the same layout on any device. On an iPad both
// scales are 1 and nothing changes.
//   hud  - in-game HUD, touch buttons and joystick (kept compact so the city stays visible)
//   menu - full-screen menus (a little larger, so text stays readable)
// CSS reads --hu / --mu; code that turns screen pixels into HUD pixels divides by ui.hud.
import { emit } from '../core/events.js';

export const ui = { hud: 1, menu: 1, phone: false };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function updateUiScale() {
  const w = window.innerWidth, h = window.innerHeight;
  const hud = +clamp(Math.min(w / 1180, h / 800), 0.56, 1).toFixed(3); // >= 0.56 keeps buttons thumb-sized
  const menu = +clamp(Math.min(w / 1100, h / 700), 0.5, 1).toFixed(3);
  const phone = Math.min(w, h) < 500;
  if (hud === ui.hud && menu === ui.menu && phone === ui.phone) return;
  ui.hud = hud;
  ui.menu = menu;
  ui.phone = phone;
  const r = document.documentElement;
  r.style.setProperty('--hu', String(hud));
  r.style.setProperty('--mu', String(menu));
  r.classList.toggle('phone', phone);
  emit('uiscale', ui);
}
