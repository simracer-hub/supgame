// Web Audio: every sound is synthesised (no audio files).
//
//   master ─ compressor ─ speakers
//     ├─ sfx bus      (sfxVolume)   hits, blasts, explosions, powers, UI
//     ├─ ambience bus (sfxVolume)   per-district city / sea / park / factory beds
//     └─ music bus    (musicVolume) explore + combat layers, per-district style
//
// Sounds near the camera are positional: volume falls off with distance and they pan
// left/right from where they happen. A voice limit and a per-sound rate limit keep a
// big fight from flooding the iPad's audio thread.
import { settings } from '../core/settings.js';
import { on } from '../core/events.js';

let ctx = null;
let master = null;
let sfxBus = null;
let ambBus = null;
let musicBus = null;
let noiseBuf = null;
let meter = null;
let meterBuf = null;
let hasPan = false;

export function getAudioContext() {
  return ctx;
}

let resumeHooked = false;

export function unlockAudio() {
  // iOS can suspend/interrupt the context later (calls, Siri, app switch): resume it on the
  // next real user gesture.
  if (!resumeHooked) {
    resumeHooked = true;
    const kick = () => {
      if (ctx && ctx.state !== 'running' && !suspended) ctx.resume();
    };
    document.addEventListener('pointerup', kick, true);
    document.addEventListener('keydown', kick, true);
  }
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: 'interactive' });
      build();
    }
    if (ctx.state !== 'running') ctx.resume();
    // Play one silent buffer: the most reliable way to unlock audio on older iOS.
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(master);
    src.start(0);
  } catch {
    /* audio unavailable: the game still runs silently */
  }
}

function build() {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 10;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp);
  meter = ctx.createAnalyser();
  meter.fftSize = 2048;
  comp.connect(meter); // a tap for the level meter (tests / debug); not connected onwards
  sfxBus = ctx.createGain();
  ambBus = ctx.createGain();
  musicBus = ctx.createGain();
  sfxBus.connect(master);
  ambBus.connect(master);
  musicBus.connect(master);
  applyVolumes();
  // one second of white noise, shared by every noisy sound
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  hasPan = typeof ctx.createStereoPanner === 'function';
  music.init();
  amb.init();
}

function applyVolumes() {
  if (!ctx) return;
  const t = ctx.currentTime;
  sfxBus.gain.setTargetAtTime(settings.sfxVolume * 1.6, t, 0.05);
  ambBus.gain.setTargetAtTime(settings.sfxVolume * 0.6, t, 0.05);
  musicBus.gain.setTargetAtTime(settings.musicVolume * 0.85, t, 0.05);
}
on('settings', (k) => {
  if (k === 'sfxVolume' || k === 'musicVolume') applyVolumes();
});

/** Something is being said: turn the music down a little until it's finished. */
export function duckMusic(on) {
  if (ctx) musicBus.gain.setTargetAtTime(settings.musicVolume * (on ? 0.4 : 0.85), ctx.currentTime, on ? 0.08 : 0.35);
}

let suspended = false;
export function suspendAudio() {
  suspended = true;
  if (ctx && ctx.state === 'running') ctx.suspend();
}

export function resumeAudio() {
  suspended = false;
  if (ctx && ctx.state !== 'running') ctx.resume();
}

// ------------------------------------------------------------------ building blocks
/** A gain envelope: quick attack to `peak`, exponential fall to silence by `end`. */
function env(g, t, peak, attack, end) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + end);
}

function osc(type, f0, f1, t, dur, peak, out, attack = 0.005) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, attack, dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
  return o;
}

function noise(t, dur, peak, out, filter = 'bandpass', f0 = 1000, f1 = 0, q = 1, attack = 0.003) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = dur > 0.9;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(f0, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, peak, attack, dur);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.02);
}

// ------------------------------------------------------------------ listener + voices
const L = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };
/** Where the ears are: camera position and its right-hand direction (from its forward). */
export function setListener(x, y, z, fx, fz) {
  L.x = x; L.y = y; L.z = z;
  const n = Math.hypot(fx, fz) || 1;
  L.rx = -fz / n;
  L.rz = fx / n;
}

const MAX_VOICES = 22;
const voiceEnds = new Float64Array(MAX_VOICES);
const lastAt = Object.create(null);
const MAX_DIST = 75;

/** A voice output for a sound at (x, y, z) (or 2D if x is undefined); null if it shouldn't play. */
function voice(name, vol, dur, x, y, z, gap) {
  if (!ctx || ctx.state !== 'running' || vol <= 0.001) return null;
  const t = ctx.currentTime;
  if (t - (lastAt[name] ?? -1) < gap) return null;
  let gain = vol, pan = 0;
  if (x !== undefined) {
    const dx = x - L.x, dy = y - L.y, dz = z - L.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > MAX_DIST) return null;
    const k = 1 - d / MAX_DIST;
    gain *= Math.min(1, 0.15 + k * k * 1.1);
    if (d > 0.5) pan = Math.max(-0.85, Math.min(0.85, (dx * L.rx + dz * L.rz) / d));
  }
  if (gain < 0.01) return null;
  // voice limit: take a free slot, or drop the sound
  let slot = -1;
  for (let i = 0; i < MAX_VOICES; i++) if (voiceEnds[i] <= t) { slot = i; break; }
  if (slot < 0) return null;
  voiceEnds[slot] = t + dur;
  lastAt[name] = t;
  const g = ctx.createGain();
  g.gain.value = gain;
  if (hasPan && pan !== 0) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(sfxBus);
  } else g.connect(sfxBus);
  return g;
}

// ------------------------------------------------------------------ the sound library
const chord = (t, freqs, type, dur, peak, out, spread = 0) => {
  for (let i = 0; i < freqs.length; i++) osc(type, freqs[i], 0, t + i * spread, dur, peak, out, 0.01);
};

const SOUNDS = {
  // ---- combat
  hit(t, o) { // a punch landing
    noise(t, 0.07, 0.9, o, 'bandpass', 1800, 600, 1.2);
    osc('sine', 170, 55, t, 0.12, 0.9, o);
  },
  // ---- VOID, Eclipse's suit AI
  voidIn(t, o) { // a soft shimmer before it speaks
    osc('sine', 1180, 1570, t, 0.16, 0.2, o, 0.02);
    osc('sine', 1770, 2350, t + 0.05, 0.2, 0.1, o, 0.02);
    osc('triangle', 392, 0, t, 0.3, 0.12, o, 0.04);
  },
  voidOut(t, o) { // and a fading echo after
    osc('sine', 1570, 1180, t, 0.14, 0.16, o, 0.02);
    osc('sine', 1570, 1180, t + 0.13, 0.14, 0.08, o, 0.02);
    osc('sine', 1570, 1180, t + 0.26, 0.14, 0.04, o, 0.02);
  },
  scan(t, o) { // the scanning beam sweeping up and down
    osc('sine', 520, 1560, t, 0.5, 0.2, o, 0.05);
    osc('sine', 1560, 700, t + 0.45, 0.5, 0.16, o, 0.05);
    noise(t, 1.1, 0.12, o, 'bandpass', 2200, 5200, 6, 0.15);
    for (let i = 0; i < 6; i++) osc('square', 2100, 0, t + 0.12 + i * 0.16, 0.03, 0.05, o);
  },
  scanDone(t, o) {
    osc('sine', 1318, 0, t, 0.12, 0.22, o);
    osc('sine', 1976, 0, t + 0.09, 0.26, 0.2, o);
  },
  hitHeavy(t, o) {
    noise(t, 0.2, 1, o, 'lowpass', 2400, 200, 0.8);
    osc('sine', 120, 38, t, 0.28, 1, o);
    osc('square', 90, 45, t, 0.1, 0.25, o);
  },
  block(t, o) {
    osc('square', 880, 620, t, 0.08, 0.25, o);
    noise(t, 0.05, 0.4, o, 'highpass', 3000, 0, 1);
  },
  whoosh(t, o) {
    noise(t, 0.17, 0.5, o, 'bandpass', 500, 2200, 2.5, 0.03);
  },
  swing(t, o) { // heavy swing / slam wind-up
    noise(t, 0.26, 0.6, o, 'bandpass', 300, 1200, 2, 0.05);
  },
  cast(t, o) {
    osc('triangle', 320, 1300, t, 0.2, 0.35, o);
    osc('sine', 1300, 2600, t + 0.05, 0.15, 0.15, o);
  },
  pew(t, o) {
    osc('square', 1500, 320, t, 0.11, 0.22, o);
    osc('sine', 900, 200, t, 0.1, 0.25, o);
  },
  epew(t, o) { // enemy gunfire: lower, harsher
    osc('sawtooth', 700, 140, t, 0.12, 0.28, o);
    noise(t, 0.06, 0.5, o, 'highpass', 1500, 0, 0.7);
  },
  throw(t, o) {
    noise(t, 0.22, 0.55, o, 'bandpass', 250, 900, 1.8, 0.04);
  },
  zap(t, o) {
    osc('sawtooth', 1800, 300, t, 0.14, 0.18, o);
    osc('square', 2400, 1200, t, 0.08, 0.08, o);
  },
  boom(t, o) { // explosion
    noise(t, 0.9, 1, o, 'lowpass', 1600, 90, 0.7, 0.004);
    osc('sine', 95, 28, t, 0.7, 1, o);
    noise(t + 0.02, 0.35, 0.5, o, 'bandpass', 700, 200, 1);
  },
  whump(t, o) { // shockwave
    osc('sine', 140, 36, t, 0.45, 1, o);
    noise(t, 0.4, 0.6, o, 'lowpass', 900, 120, 0.7);
  },
  crash(t, o) { // objects smashing about
    noise(t, 0.25, 0.8, o, 'bandpass', 900, 300, 1.5);
    osc('square', 210, 160, t, 0.12, 0.18, o);
    osc('square', 317, 250, t, 0.09, 0.12, o);
  },
  rubble(t, o) { // a slab of wall hitting the ground
    noise(t, 0.4, 0.9, o, 'lowpass', 1100, 140, 0.9);
    osc('sine', 85, 34, t, 0.25, 0.8, o);
    noise(t + 0.05, 0.3, 0.3, o, 'bandpass', 2600, 900, 1.4);
  },
  collapse(t, o) { // a building coming down: a groan, then a long roar
    osc('sawtooth', 62, 34, t, 1.1, 0.35, o, 0.3);
    noise(t + 0.2, 3.4, 1, o, 'lowpass', 500, 90, 0.8, 0.7);
    noise(t + 0.4, 2.6, 0.45, o, 'bandpass', 1500, 350, 0.8, 0.5);
    osc('sine', 48, 26, t + 0.4, 2.6, 0.9, o, 0.4);
  },
  glass(t, o) { // windows shattering
    noise(t, 0.35, 0.5, o, 'highpass', 4200, 0, 1);
    for (let i = 0; i < 4; i++) osc('triangle', 2400 + Math.random() * 2600, 0, t + i * 0.035, 0.12, 0.14, o);
  },
  ko(t, o) { // an enemy goes down
    osc('triangle', 620, 140, t, 0.32, 0.4, o);
    noise(t + 0.05, 0.25, 0.5, o, 'lowpass', 800, 150, 0.8);
  },
  hurt(t, o) { // the hero is hit
    osc('square', 260, 120, t, 0.14, 0.3, o);
    noise(t, 0.1, 0.7, o, 'bandpass', 900, 300, 1);
  },
  dodge(t, o) {
    noise(t, 0.16, 0.7, o, 'bandpass', 700, 3200, 1.6, 0.02);
  },
  perfect(t, o) { // PERFECT DODGE: a bright ping, then time drags
    osc('sine', 1760, 0, t, 0.5, 0.4, o);
    osc('sine', 2637, 0, t + 0.03, 0.4, 0.25, o);
    osc('sine', 420, 70, t + 0.05, 0.9, 0.5, o, 0.02);
  },
  rank(t, o) { // style rank up
    osc('square', 660, 0, t, 0.08, 0.12, o);
    osc('square', 990, 0, t + 0.06, 0.14, 0.14, o);
  },
  heart(t, o) { // low health heartbeat
    osc('sine', 62, 40, t, 0.14, 1, o, 0.01);
    osc('sine', 55, 36, t + 0.2, 0.16, 0.8, o, 0.01);
  },
  coin(t, o) {
    osc('square', 988, 0, t, 0.07, 0.12, o);
    osc('square', 1319, 0, t + 0.06, 0.22, 0.12, o);
  },
  thunder(t, o) {
    noise(t, 0.12, 1, o, 'highpass', 1200, 300, 0.7, 0.002);
    noise(t + 0.05, 2.4, 1, o, 'lowpass', 420, 60, 0.6, 0.02);
  },
  // ---- movement
  jump(t, o) {
    osc('triangle', 260, 560, t, 0.09, 0.22, o);
  },
  land(t, o) {
    noise(t, 0.12, 0.8, o, 'lowpass', 600, 120, 0.7);
    osc('sine', 90, 45, t, 0.12, 0.6, o);
  },
  // ---- powers
  freeze(t, o) { // TIME FREEZE: the world winds down
    osc('sine', 1800, 90, t, 1.1, 0.5, o, 0.02);
    osc('triangle', 900, 60, t + 0.05, 1.0, 0.3, o, 0.02);
    noise(t, 0.9, 0.35, o, 'highpass', 6000, 1500, 0.5, 0.05);
  },
  unfreeze(t, o) {
    osc('sine', 90, 1600, t, 0.5, 0.45, o, 0.02);
    noise(t, 0.4, 0.3, o, 'highpass', 1500, 6000, 0.5, 0.03);
  },
  // ---- Eclipse's shadow powers
  umbra(t, o) { // a breath in the dark
    noise(t, 0.7, 0.5, o, 'bandpass', 300, 1100, 1.5, 0.2);
    osc('sine', 130, 55, t, 0.7, 0.5, o, 0.08);
  },
  raise(t, o) { // someone new gets up
    chord(t, [98, 117, 147, 196], 'sawtooth', 1.5, 0.11, o, 0.5);
    osc('sine', 40, 110, t, 1.3, 0.8, o, 0.3);
    noise(t + 0.1, 1.1, 0.3, o, 'bandpass', 250, 1800, 1.2, 0.5);
  },
  spike(t, o) {
    noise(t, 0.4, 0.8, o, 'bandpass', 2600, 500, 1.4, 0.01);
    osc('sawtooth', 160, 50, t, 0.35, 0.4, o);
  },
  grasp(t, o) {
    noise(t, 0.5, 0.8, o, 'lowpass', 300, 1400, 0.8, 0.12);
    osc('triangle', 70, 130, t, 0.45, 0.6, o, 0.08);
  },
  titan(t, o) {
    SOUNDS.boom(t, o);
    osc('sawtooth', 48, 36, t, 1.6, 0.6, o, 0.2);
    noise(t + 0.1, 1.4, 0.5, o, 'lowpass', 500, 90, 0.9, 0.2);
  },
  tread(t, o) { // a titan's foot coming down
    osc('sine', 62, 24, t, 0.9, 1, o, 0.01);
    noise(t, 0.6, 0.6, o, 'lowpass', 420, 60, 0.9, 0.01);
  },
  giantRoar(t, o) {
    for (const [f, d] of [[74, 0], [98, 0.03], [57, 0.05]]) osc('sawtooth', f, f * 0.55, t + d, 2.1, 0.5, o, 0.22);
    noise(t, 2.2, 0.8, o, 'bandpass', 520, 170, 1.1, 0.25);
    osc('sine', 40, 26, t, 2.2, 0.9, o, 0.2);
  },
  // ---- ...and his void powers
  far(t, o) { // everything else goes quiet
    osc('sine', 880, 220, t, 0.8, 0.35, o, 0.05);
    osc('sine', 1320, 331, t + 0.04, 0.8, 0.2, o, 0.05);
  },
  sink(t, o) {
    osc('sine', 160, 28, t, 1.3, 0.9, o, 0.15);
    noise(t, 1.2, 0.4, o, 'bandpass', 1400, 120, 1.6, 0.3);
  },
  flare(t, o) {
    noise(t, 0.35, 0.8, o, 'bandpass', 500, 3200, 0.8, 0.005);
    osc('sawtooth', 110, 420, t, 0.25, 0.4, o);
  },
  corona(t, o) { // two notes closing in on each other
    osc('sine', 55, 220, t, 0.9, 0.7, o, 0.2);
    osc('triangle', 880, 233, t, 0.9, 0.4, o, 0.2);
    noise(t + 0.2, 0.7, 0.3, o, 'bandpass', 300, 3000, 2, 0.5);
  },
  well(t, o) {
    chord(t, [65, 98, 147, 220, 330], 'sine', 2.4, 0.22, o, 0.35);
    osc('sine', 48, 30, t, 2, 0.8, o, 0.05);
    noise(t, 1.8, 0.2, o, 'highpass', 5000, 9000, 0.5, 0.6);
  },
  mend(t, o) {
    chord(t, [523, 659, 784, 1047], 'sine', 1, 0.16, o, 0.3);
  },
  // ---- RUIN
  slice(t, o) {
    noise(t, 0.16, 0.7, o, 'bandpass', 7000, 2200, 2.5, 0.002);
    osc('triangle', 2400, 700, t, 0.1, 0.15, o);
  },
  carve(t, o) {
    for (let i = 0; i < 4; i++) noise(t + i * 0.045, 0.12, 0.6, o, 'bandpass', 6000 - i * 900, 1800, 2, 0.002);
    osc('sawtooth', 130, 50, t, 0.25, 0.4, o);
  },
  split(t, o) {
    noise(t, 0.7, 0.9, o, 'bandpass', 9000, 300, 1.4, 0.003);
    osc('sine', 1500, 40, t, 0.6, 0.5, o, 0.003);
  },
  pyre(t, o) {
    noise(t, 0.8, 0.7, o, 'lowpass', 200, 2600, 0.8, 0.5);
    osc('sawtooth', 60, 190, t, 0.7, 0.3, o, 0.4);
  },
  nova(t, o) { // SUPERNOVA
    SOUNDS.boom(t, o);
    chord(t + 0.05, [196, 247, 294, 392, 494], 'sawtooth', 1.6, 0.12, o, 0.04);
    osc('sine', 60, 30, t, 1.4, 0.9, o, 0.01);
  },
  ult(t, o) { // ultimate fired
    chord(t, [262, 330, 392, 523], 'square', 0.6, 0.09, o, 0.03);
    osc('sine', 200, 50, t, 0.5, 0.7, o);
  },
  team(t, o) {
    chord(t, [262, 330, 392, 523, 659], 'sawtooth', 1.3, 0.1, o, 0.05);
    SOUNDS.whump(t, o);
  },
  shield(t, o) {
    osc('sine', 300, 620, t, 0.3, 0.35, o, 0.03);
    osc('triangle', 600, 1240, t, 0.25, 0.12, o, 0.03);
  },
  // ---- rewards + UI
  pickup(t, o) {
    osc('triangle', 660, 0, t, 0.09, 0.35, o);
    osc('triangle', 990, 0, t + 0.07, 0.09, 0.35, o);
    osc('triangle', 1320, 0, t + 0.14, 0.16, 0.35, o);
  },
  shard(t, o) {
    for (let i = 0; i < 5; i++) osc('sine', [1047, 1319, 1568, 2093, 2637][i], 0, t + i * 0.055, 0.22, 0.3, o);
  },
  level(t, o) {
    for (let i = 0; i < 4; i++) osc('square', [523, 659, 784, 1047][i], 0, t + i * 0.09, 0.2, 0.14, o);
    chord(t + 0.36, [523, 659, 784, 1047], 'triangle', 0.9, 0.12, o);
  },
  alert(t, o) {
    for (let i = 0; i < 4; i++) osc('square', i & 1 ? 660 : 880, 0, t + i * 0.16, 0.14, 0.12, o);
  },
  win(t, o) {
    const n = [523, 659, 784, 1047];
    for (let i = 0; i < 3; i++) osc('square', n[i], 0, t + i * 0.1, 0.12, 0.14, o);
    chord(t + 0.3, n, 'triangle', 1, 0.14, o);
  },
  fail(t, o) {
    for (let i = 0; i < 3; i++) osc('triangle', [392, 330, 262][i], 0, t + i * 0.18, 0.3, 0.3, o);
  },
  beacon(t, o) {
    chord(t, [294, 370, 440, 587], 'sine', 1.6, 0.16, o, 0.12);
    noise(t, 1.2, 0.15, o, 'highpass', 3000, 8000, 0.5, 0.4);
  },
  ui(t, o) {
    osc('triangle', 520, 1040, t, 0.12, 0.3, o);
  },
  chat(t, o) {
    osc('sine', 880, 1320, t, 0.08, 0.25, o);
    osc('sine', 1320, 0, t + 0.07, 0.08, 0.2, o);
  },
  ko_me(t, o) { // the hero is knocked out
    for (let i = 0; i < 4; i++) osc('triangle', [392, 349, 311, 262][i], 0, t + i * 0.14, 0.25, 0.25, o);
  },
  roar(t, o) { // Ghallung's lion roar
    osc('sawtooth', 130, 55, t, 0.9, 0.5, o, 0.06);
    osc('square', 92, 44, t + 0.03, 0.85, 0.25, o, 0.08);
    noise(t, 0.95, 0.9, o, 'bandpass', 700, 220, 0.8, 0.05);
  },
  hic(t, o) { // a hiccup
    osc('square', 210, 620, t, 0.07, 0.3, o, 0.004);
    osc('sine', 620, 240, t + 0.07, 0.09, 0.35, o, 0.004);
    noise(t, 0.05, 0.3, o, 'bandpass', 900, 1600, 1.5, 0.003);
  },
  splat(t, o) { // relish everywhere
    noise(t, 0.22, 1, o, 'lowpass', 1500, 180, 1.4, 0.003);
    osc('sine', 240, 60, t, 0.16, 0.6, o);
    noise(t + 0.12, 0.2, 0.35, o, 'bandpass', 900, 400, 3, 0.01);
  },
  sunfall(t, o) { // a pillar of fire
    noise(t, 0.9, 0.9, o, 'lowpass', 3200, 200, 0.6, 0.01);
    chord(t, [131, 196, 262], 'sawtooth', 0.7, 0.14, o, 0.01);
    osc('sine', 110, 32, t, 0.8, 0.9, o, 0.005);
  },
  clunk(t, o) { // a heavy ring turning one notch
    osc('square', 190, 90, t, 0.09, 0.22, o, 0.002);
    osc('sine', 720, 700, t + 0.03, 0.4, 0.16, o, 0.003);
    noise(t, 0.06, 0.5, o, 'bandpass', 1500, 500, 1.5, 0.001);
  },
  adapted(t, o) { // the last notch
    osc('square', 160, 60, t, 0.16, 0.3, o, 0.002);
    chord(t + 0.05, [392, 587, 784, 1175], 'sine', 0.9, 0.12, o, 0.01);
  },
  tick(t, o) { // a bomb counting down
    osc('square', 1400, 0, t, 0.05, 0.16, o, 0.002);
  },
  shutter(t, o) { // camera click
    noise(t, 0.03, 0.9, o, 'highpass', 2500, 1800, 0.8, 0.001);
    noise(t + 0.09, 0.05, 0.7, o, 'bandpass', 1800, 900, 1.2, 0.001);
  },
  horn(t, o) {
    osc('square', 330, 0, t, 0.35, 0.1, o, 0.02);
    osc('square', 415, 0, t, 0.35, 0.08, o, 0.02);
  },
};
// [duration (voice slot), minimum gap between two of them]
const META = {
  shutter: [0.2, 0.1], roar: [1, 0.5], hic: [0.18, 0.1], splat: [0.35, 0.1], sunfall: [0.95, 0.3], tick: [0.06, 0.05],
  hit: [0.13, 0.03], hitHeavy: [0.3, 0.05], block: [0.1, 0.06], whoosh: [0.18, 0.06], swing: [0.27, 0.08], cast: [0.22, 0.07],
  pew: [0.12, 0.05], epew: [0.13, 0.07], throw: [0.23, 0.08], zap: [0.15, 0.09], boom: [0.9, 0.12], whump: [0.45, 0.12],
  rubble: [0.42, 0.07], collapse: [3.7, 0.6], glass: [0.4, 0.12],
  crash: [0.25, 0.1], ko: [0.35, 0.08], dodge: [0.17, 0.1], perfect: [0.95, 0.3], rank: [0.2, 0.12], heart: [0.4, 0.5], coin: [0.3, 0.05], thunder: [2.4, 1.5], hurt: [0.15, 0.15], jump: [0.1, 0.1], land: [0.13, 0.15], freeze: [1.1, 0.5],
  umbra: [0.7, 0.25], raise: [1.6, 0.6], spike: [0.4, 0.15], grasp: [0.5, 0.2], titan: [1.7, 0.6], tread: [0.9, 0.2], giantRoar: [2.3, 0.6],
  far: [0.8, 0.2], sink: [1.3, 0.4], flare: [0.4, 0.1], corona: [0.9, 0.5], well: [2.4, 0.8], mend: [1.2, 0.5],
  voidIn: [0.32, 0.2], voidOut: [0.42, 0.2], scan: [1.3, 0.5], scanDone: [0.36, 0.2],
  clunk: [0.45, 0.08], adapted: [1, 0.3], slice: [0.18, 0.06], carve: [0.35, 0.1], split: [0.8, 0.2], pyre: [0.8, 0.3],
  unfreeze: [0.5, 0.3], nova: [1.6, 1], ult: [0.6, 0.5], team: [1.3, 1], shield: [0.3, 0.3], pickup: [0.3, 0.1],
  shard: [0.5, 0.3], level: [1.3, 0.8], alert: [0.65, 0.5], win: [1.3, 0.8], fail: [0.8, 0.5], beacon: [1.6, 0.8],
  ui: [0.12, 0.04], chat: [0.15, 0.1], ko_me: [0.8, 1], horn: [0.36, 0.6],
};

/**
 * Play a sound. With (x, y, z) it is positional (fades with distance, pans left/right);
 * without, it plays straight at the listener (UI, the hero's own stings).
 */
export function sfx(name, x, y, z, vol = 1) {
  const fn = SOUNDS[name];
  if (!fn || !ctx) return;
  const m = META[name];
  const out = voice(name, vol, m[0], x, y, z, m[1]);
  if (!out) return;
  try {
    fn(ctx.currentTime + 0.005, out);
  } catch { /* a closed context: ignore */ }
}

/** Short UI "pop" so taps feel responsive. */
export function playUiPop() {
  sfx('ui', undefined, 0, 0, 0.8);
}

/**
 * Short synthesised stings for hero intros: 'hit' (name slam), 'chord' (catchphrase),
 * 'dark' (Eclipse).
 */
export function playSting(kind = 'hit') {
  if (!ctx) return;
  const t = ctx.currentTime;
  const notes = kind === 'chord' ? [392, 494, 587, 784] : kind === 'dark' ? [98, 147, 185, 233] : [196, 392];
  const len = kind === 'hit' ? 0.35 : 0.9;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(kind === 'hit' ? 0.3 : 0.2, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  g.connect(sfxBus);
  for (let i = 0; i < notes.length; i++) {
    const o = ctx.createOscillator();
    o.type = kind === 'dark' ? 'sawtooth' : i === 0 ? 'square' : 'triangle';
    o.frequency.setValueAtTime(notes[i] * (kind === 'hit' ? 1.5 : 1), t);
    if (kind === 'hit') o.frequency.exponentialRampToValueAtTime(notes[i], t + 0.12);
    if (kind === 'dark') o.detune.setValueAtTime((i - 1.5) * 14, t);
    o.connect(g);
    o.start(t + (kind === 'chord' ? i * 0.03 : 0));
    o.stop(t + len + 0.05);
  }
}

// ------------------------------------------------------------------ ambience
// One looping noise bed, re-filtered per district (sea wash, city hum, factory rumble,
// park breeze) with a slow swell; plus occasional one-shots (gulls, birds, horns, clanks).
const AMB = {
  sea: { type: 'lowpass', f: 520, q: 0.6, vol: 1, swell: 0.55, rate: 0.12, extra: 'gull' },
  docks: { type: 'lowpass', f: 420, q: 0.6, vol: 0.8, swell: 0.45, rate: 0.1, extra: 'gull' },
  oldtown: { type: 'bandpass', f: 380, q: 0.5, vol: 0.55, swell: 0.15, rate: 0.05, extra: 'bird' },
  downtown: { type: 'bandpass', f: 260, q: 0.7, vol: 0.85, swell: 0.12, rate: 0.04, extra: 'horn' },
  heights: { type: 'bandpass', f: 900, q: 0.4, vol: 0.6, swell: 0.3, rate: 0.07, extra: null }, // wind up high
  park: { type: 'highpass', f: 1800, q: 0.3, vol: 0.25, swell: 0.4, rate: 0.09, extra: 'bird' },
  industrial: { type: 'lowpass', f: 160, q: 1.2, vol: 1, swell: 0.2, rate: 0.06, extra: 'clank' },
  outskirts: { type: 'highpass', f: 1500, q: 0.3, vol: 0.3, swell: 0.4, rate: 0.08, extra: 'bird' },
  sky: { type: 'bandpass', f: 700, q: 0.4, vol: 0.9, swell: 0.5, rate: 0.11, extra: null },
  none: { type: 'lowpass', f: 300, q: 0.5, vol: 0, swell: 0, rate: 0.1, extra: null },
};
// The sound of rain: a second noise bed that only exists once it has rained.
const rainAmb = { gain: null, level: 0 };
export function setRain(level) {
  if (!ctx || Math.abs(level - rainAmb.level) < 0.02) return;
  rainAmb.level = level;
  if (!rainAmb.gain) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2600;
    f.Q.value = 0.35;
    rainAmb.gain = ctx.createGain();
    rainAmb.gain.gain.value = 0;
    src.connect(f).connect(rainAmb.gain).connect(ambBus);
    src.start();
  }
  rainAmb.gain.gain.setTargetAtTime(level * 0.75, ctx.currentTime, 0.8);
}

const amb = {
  src: null, filt: null, gain: null, lfo: null, lfoGain: null, cur: 'none', extraT: 3,
  init() {
    this.src = ctx.createBufferSource();
    this.src.buffer = noiseBuf;
    this.src.loop = true;
    this.filt = ctx.createBiquadFilter();
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 0.1;
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 0;
    this.lfo.connect(this.lfoGain).connect(this.gain.gain);
    this.src.connect(this.filt).connect(this.gain).connect(ambBus);
    this.src.start();
    this.lfo.start();
  },
  set(id) {
    if (!ctx || id === this.cur) return;
    this.cur = id;
    const a = AMB[id] || AMB.none;
    const t = ctx.currentTime;
    this.filt.type = a.type;
    this.filt.frequency.setTargetAtTime(a.f, t, 0.8);
    this.filt.Q.setTargetAtTime(a.q, t, 0.8);
    this.gain.gain.setTargetAtTime(a.vol * (1 - a.swell * 0.5), t, 1.2);
    this.lfoGain.gain.setTargetAtTime(a.vol * a.swell * 0.5, t, 1.2);
    this.lfo.frequency.setTargetAtTime(a.rate, t, 0.5);
  },
  update(dt) {
    const a = AMB[this.cur];
    if (!a || !a.extra) return;
    this.extraT -= dt;
    if (this.extraT > 0) return;
    this.extraT = 2 + Math.random() * 6;
    const t = ctx.currentTime;
    const pan = (Math.random() - 0.5) * 1.4;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    if (hasPan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(ambBus);
    } else g.connect(ambBus);
    if (a.extra === 'bird') {
      const n = 2 + ((Math.random() * 3) | 0);
      const f = 2400 + Math.random() * 1600;
      for (let i = 0; i < n; i++) osc('sine', f, f * 1.35, t + i * 0.11, 0.07, 0.25, g);
    } else if (a.extra === 'gull') {
      osc('triangle', 1500, 900, t, 0.35, 0.18, g, 0.05);
      osc('triangle', 1400, 850, t + 0.4, 0.3, 0.14, g, 0.05);
    } else if (a.extra === 'horn') {
      if (Math.random() < 0.5) SOUNDS.horn(t, g);
    } else if (a.extra === 'clank') {
      osc('square', 180 + Math.random() * 80, 120, t, 0.12, 0.15, g);
      noise(t, 0.15, 0.4, g, 'bandpass', 1200, 500, 3);
    }
  },
};

// ------------------------------------------------------------------ music
// A small step sequencer (16th notes, scheduled ~0.2 s ahead on a timer, never in the
// game loop). Each district has its own key, scale, tempo, chords and instruments;
// a combat layer (drums, driving bass, faster arpeggio) fades in during fights.
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixo: [0, 2, 4, 5, 7, 9, 10],
  phryg: [0, 1, 3, 5, 7, 8, 10],
  harm: [0, 2, 3, 5, 7, 8, 11],
};
// root: MIDI note of the key; prog: chord roots as scale degrees, one per bar
const STYLES = {
  title: { root: 48, scale: 'major', bpm: 100, prog: [0, 4, 5, 3], lead: 'triangle', pad: 'sine', bass: 'triangle', motif: [0, 2, 4, 7, 4, 2, 4, 5] },
  docks: { root: 50, scale: 'minor', bpm: 98, prog: [0, 5, 3, 4], lead: 'triangle', pad: 'sine', bass: 'triangle', motif: [0, 2, 3, 4, 3, 2, 0, -1] },
  oldtown: { root: 55, scale: 'dorian', bpm: 92, prog: [0, 3, 0, 4], lead: 'square', pad: 'triangle', bass: 'sine', motif: [4, 3, 2, 0, 2, 3, 4, 6] },
  downtown: { root: 48, scale: 'major', bpm: 118, prog: [0, 5, 3, 4], lead: 'square', pad: 'sawtooth', bass: 'square', motif: [0, 4, 7, 4, 5, 4, 2, 4] },
  heights: { root: 52, scale: 'lydian', bpm: 108, prog: [0, 1, 4, 0], lead: 'sine', pad: 'triangle', bass: 'triangle', motif: [7, 4, 3, 4, 7, 8, 7, 4] },
  park: { root: 53, scale: 'major', bpm: 96, prog: [0, 3, 4, 0], lead: 'triangle', pad: 'sine', bass: 'sine', motif: [2, 4, 5, 4, 2, 0, 1, 2] },
  industrial: { root: 45, scale: 'phryg', bpm: 124, prog: [0, 1, 0, 6], lead: 'sawtooth', pad: 'sawtooth', bass: 'sawtooth', motif: [0, 0, 1, 0, 3, 0, 1, -1] },
  outskirts: { root: 57, scale: 'mixo', bpm: 104, prog: [0, 6, 3, 0], lead: 'triangle', pad: 'triangle', bass: 'triangle', motif: [0, 2, 4, 2, 6, 4, 2, 0] },
  fortress: { root: 50, scale: 'harm', bpm: 132, prog: [0, 5, 3, 4], lead: 'sawtooth', pad: 'sawtooth', bass: 'sawtooth', motif: [0, 2, 3, 4, 6, 4, 3, 2] },
  boss: { root: 47, scale: 'harm', bpm: 144, prog: [0, 5, 1, 4], lead: 'sawtooth', pad: 'sawtooth', bass: 'square', motif: [0, 3, 6, 3, 7, 6, 3, 1] },
};
const LOOKAHEAD = 0.6; // seconds of music scheduled ahead (rides out long frames)
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const music = {
  style: STYLES.title, want: 'title', step: 0, bar: 0, nextT: 0, timer: 0,
  combat: 0, combatWant: 0, explore: null, fight: null, lp: null, on: true,
  init() {
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 3800;
    this.lp.connect(musicBus);
    this.explore = ctx.createGain();
    this.fight = ctx.createGain();
    this.explore.gain.value = 1;
    this.fight.gain.value = 0;
    this.explore.connect(this.lp);
    this.fight.connect(this.lp);
    this.nextT = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.tick(), 50);
  },
  deg(d, oct = 0) {
    const sc = SCALES[this.style.scale];
    const n = sc.length;
    const o = Math.floor(d / n);
    const i = ((d % n) + n) % n;
    return this.style.root + sc[i] + 12 * (o + oct);
  },
  tick() {
    if (!ctx || ctx.state !== 'running' || suspended) {
      if (ctx) this.nextT = ctx.currentTime + 0.1;
      return;
    }
    const now = ctx.currentTime;
    // fell behind (a long frame, the tab asleep): skip the steps whose time has passed
    const step = 60 / this.style.bpm / 4;
    while (this.nextT < now + 0.02) {
      this.step = (this.step + 1) & 15;
      if (this.step === 0) this.bar++;
      this.nextT += step;
    }
    // smooth the combat layer in and out
    const c = this.combatWant;
    if (Math.abs(c - this.combat) > 0.01) {
      this.combat += (c - this.combat) * 0.08;
      this.explore.gain.setTargetAtTime(1 - this.combat * 0.55, now, 0.3);
      this.fight.gain.setTargetAtTime(this.combat, now, 0.3);
    }
    while (this.nextT < now + LOOKAHEAD) {
      this.play16(this.nextT);
      this.nextT += 60 / this.style.bpm / 4;
    }
  },
  play16(t) {
    const st = this.style;
    const s = this.step;
    const spb = 60 / st.bpm; // seconds per beat
    const s16 = spb / 4;
    if (s === 0) {
      // change district / boss at a bar line
      if (STYLES[this.want] && STYLES[this.want] !== this.style) {
        this.style = STYLES[this.want];
        this.bar = 0;
        return this.play16(t);
      }
    }
    const chordDeg = st.prog[this.bar % st.prog.length];
    const ex = this.explore, fi = this.fight;
    const fighting = this.combat > 0.04;
    const exploring = this.combat < 0.96;
    // pad: a soft chord each bar
    if (s === 0 && exploring) {
      for (const k of [0, 2, 4]) osc(st.pad, mtof(this.deg(chordDeg + k)), 0, t, spb * 3.8, st.pad === 'sawtooth' ? 0.045 : 0.1, ex, 0.4);
    }
    // bass
    if (exploring && (s === 0 || s === 8 || (s === 14 && this.bar & 1))) osc(st.bass, mtof(this.deg(chordDeg, -1)), 0, t, s16 * 3.5, 0.2, ex, 0.01);
    if (fighting && (s & 1) === 0) osc(st.bass === 'sine' ? 'triangle' : st.bass, mtof(this.deg(chordDeg + (s === 12 ? 4 : 0), -1)), 0, t, s16 * 1.6, 0.2, fi, 0.005);
    // melody: the district's motif on 8th notes for two bars, then arpeggios
    if (exploring && (s & 1) === 0) {
      if ((this.bar & 3) < 2) {
        const m = st.motif[(s >> 1) & 7];
        if (m >= 0 && !(s === 14 && this.bar & 1)) osc(st.lead, mtof(this.deg(chordDeg + m, 1)), 0, t, s16 * 1.8, st.lead === 'sine' || st.lead === 'triangle' ? 0.1 : 0.045, ex, 0.01);
      } else if ((s & 3) === 0) osc('sine', mtof(this.deg(chordDeg + [0, 2, 4, 7][(s >> 2) & 3], 1)), 0, t, s16 * 3, 0.08, ex, 0.01);
    }
    if (fighting) {
      // driving 16th arpeggio
      const arp = [0, 2, 4, 7, 4, 2, 4, 7][s & 7];
      osc(st.lead === 'sine' ? 'triangle' : st.lead, mtof(this.deg(chordDeg + arp, 1)), 0, t, s16 * 0.9, st.lead === 'sawtooth' || st.lead === 'square' ? 0.03 : 0.06, fi, 0.004);
      // drums
      if (s === 0 || s === 8 || s === 10) {
        osc('sine', 150, 42, t, 0.18, 0.75, fi, 0.002);
      }
      if (s === 4 || s === 12) noise(t, 0.14, 0.45, fi, 'bandpass', 1800, 900, 0.8);
      if ((s & 1) === 0) noise(t, 0.04, s & 2 ? 0.12 : 0.2, fi, 'highpass', 7000, 0, 0.7);
      if (s === 15 && (this.bar & 3) === 3) noise(t, 0.12, 0.3, fi, 'bandpass', 2500, 1200, 1); // fill
    } else if (exploring && (s & 3) === 2 && st.bpm > 100) {
      noise(t, 0.03, 0.06, ex, 'highpass', 8000, 0, 0.7); // light shaker
    }
    this.step = (s + 1) & 15;
    if (this.step === 0) this.bar++;
  },
};

/** Which music to play: a district id, 'title', 'fortress' or 'boss'. */
export function setMusic(id) {
  music.want = STYLES[id] ? id : 'docks';
}

/** 0 = exploring, 1 = full fight. */
export function setCombat(level) {
  music.combatWant = Math.max(0, Math.min(1, level));
}

/** Background bed for a district ('none' for silence, e.g. menus). */
export function setAmbience(id) {
  if (ctx) amb.set(AMB[id] ? id : 'none');
}

/** Called once per frame by the game (cheap: only the ambience one-shots). */
export function audioFrame(dt) {
  if (!ctx || ctx.state !== 'running') return;
  amb.update(dt);
}

/** Sound for a hero animation action (punch, slam, throw, ...), or '' for none. */
export const ACTION_SFX = { punch: 'whoosh', kick: 'whoosh', swipe: 'whoosh', spin: 'whoosh', slam: 'swing', throw: 'throw', cast: 'cast', pound: 'swing', stomp: 'swing' };

/** Debug / tests: what the audio engine is doing. */
export function audioStats() {
  if (!ctx) return { state: 'none' };
  const t = ctx.currentTime;
  let v = 0;
  for (let i = 0; i < MAX_VOICES; i++) if (voiceEnds[i] > t) v++;
  meterBuf = meterBuf || new Float32Array(meter.fftSize);
  meter.getFloatTimeDomainData(meterBuf);
  let peak = 0, sq = 0;
  for (let i = 0; i < meterBuf.length; i++) { const x = meterBuf[i]; sq += x * x; if (Math.abs(x) > peak) peak = Math.abs(x); }
  return { state: ctx.state, voices: v, peak: +peak.toFixed(3), rms: +Math.sqrt(sq / meterBuf.length).toFixed(3), music: Object.keys(STYLES).find((k) => STYLES[k] === music.style), bar: music.bar, combat: +music.combat.toFixed(2), amb: amb.cur };
}
