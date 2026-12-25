// Eclipse's STAT CONTROL: he can dial his own power, speed and jump height (and switch the
// ORBIT SHIELD off) so he looks like an ordinary hero in front of other players.
// Saved on this device. 1 = his full natural level.
const KEY = 'novaport-eclipse-tune';
export const TUNE_LIMITS = {
  power: [0.1, 1],
  speed: [0.25, 1.5],
  jump: [0.25, 2],
  health: [0.2, 1],
};
/** "No end to them" (saved as -1: JSON has no infinity). */
export const ENDLESS = -1;
// soldiers: how many shadow soldiers ARMY calls (null = the two guards and everyone he has raised;
// there is no limit, see FIELD in game/shadows.js for how many stand on the street at once)
export const TUNE_DEFAULT = { power: 1, speed: 1, jump: 1, health: 1, shield: true, rush: true, soldiers: null };
/** "Blend in": about what the other heroes have. */
export const TUNE_BLEND = { power: 0.3, speed: 0.75, jump: 1, health: 0.3, shield: false, rush: false };

export const tune = { ...TUNE_DEFAULT };
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(TUNE_LIMITS)) {
      const v = +raw[k];
      if (Number.isFinite(v)) tune[k] = Math.min(TUNE_LIMITS[k][1], Math.max(TUNE_LIMITS[k][0], v));
    }
    if (Number.isFinite(raw.soldiers)) tune.soldiers = raw.soldiers < 0 ? ENDLESS : Math.round(raw.soldiers);
    if (typeof raw.shield === 'boolean') tune.shield = raw.shield;
    if (typeof raw.rush === 'boolean') tune.rush = raw.rush;
    else if (tune.speed < 1) tune.rush = false; // saved before super speed: he was keeping a low profile
  }
} catch { /* private mode: defaults */ }

export function saveTune() {
  try { localStorage.setItem(KEY, JSON.stringify(tune)); } catch { /* ignore */ }
}
