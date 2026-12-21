// Autosave for single player: where the hero is, who they are and which view they
// like. Story progress, the map, XP, upgrades, colours and data shards save themselves
// (story.js, mapState.js, progress.js); this file ties them together for "Continue".
const KEY = 'nvp.save.v1';

export function readSave() {
  try {
    if (new URLSearchParams(location.search).has('freshsave')) return null;
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!o || typeof o.x !== 'number' || !o.hero) return null;
    return o;
  } catch {
    return null;
  }
}

export function writeSave(s) {
  if (!s?.hero || !s.isCity) return false;
  const p = s.ctrl.pos;
  if (!Number.isFinite(p.x) || s.hero.ko > 0 || s.missions?.ride) return false;
  // in the middle of a mission? come back at its respawn point instead of mid-fight
  const r = s.missions?.active ? s.missions.respawnPoint() : null;
  const o = {
    hero: s.hero.def.id,
    x: r ? r.x : p.x,
    y: r ? r.y : p.y,
    z: r ? r.z : p.z,
    heading: r ? r.heading : s.ctrl.heading,
    first: !!s.cam.fpWanted,
    at: Date.now(),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
