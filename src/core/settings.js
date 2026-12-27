// Player settings, persisted to localStorage. Other modules read `settings.x` directly
// and subscribe to 'settings' events to react to changes.
import { emit } from './events.js';

const KEY = 'nvp.settings.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  musicVolume: 0.7,
  sfxVolume: 0.9,
  quality: 'auto', // auto | low | medium | high
  fps: 60, // 60 | 120
  defaultView: 'third', // third | first
  fov: 80, // first-person FOV 70-100
  headBob: false,
  screenShake: 1, // 0..1
  camSensitivity: 1, // 0.3..2
  invertY: false,
  leftHanded: false,
  floatingJoystick: true,
  autoAim: true,
  lockSwitch: true, // lock-on hops to the next enemy after a knockout
  haptics: true, // little buzzes on hits (phones that support it)
  heroIntros: 'first', // always | first | off
  buttonScale: 1,
  buttonOpacity: 0.55,
  dayNight: 'cycle', // cycle | day | night
  weather: 'auto', // auto | clear | cloudy | fog | rain | storm
  filterWords: true, // star out rude words in multiplayer chat (on this device)
  voidVoice: true, // VOID (Eclipse's suit AI) speaks out loud
  voidChat: 'normal', // quiet | normal | chatty
  voidHud: true, // the holographic overlay while playing Eclipse
  debug: false,
});

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    /* private mode or corrupted: fall back to defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

export const settings = load();

export function setSetting(key, value) {
  if (settings[key] === value) return;
  settings[key] = value;
  save();
  emit('settings', key, value);
}

/** Everything back to how the game came. */
export function resetSettings() {
  for (const k of Object.keys(DEFAULT_SETTINGS)) setSetting(k, DEFAULT_SETTINGS[k]);
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage full / unavailable: settings still work for this session */
  }
}
