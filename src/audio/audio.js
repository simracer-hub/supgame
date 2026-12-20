// Web Audio core. Stage 1 only creates and unlocks the context on the first tap
// (iOS requires a user gesture). Synthesised SFX and music arrive in the audio stage.

let ctx = null;
let master = null;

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
      if (ctx && ctx.state !== 'running') ctx.resume();
    };
    document.addEventListener('pointerup', kick, true);
    document.addEventListener('keydown', kick, true);
  }
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.connect(ctx.destination);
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

export function suspendAudio() {
  if (ctx && ctx.state === 'running') ctx.suspend();
}

export function resumeAudio() {
  if (ctx && ctx.state !== 'running') ctx.resume();
}

/** Short UI "pop" so the tap-to-start feels responsive. */
export function playUiPop() {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(520, t);
  o.frequency.exponentialRampToValueAtTime(1040, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.18);
}

/**
 * Short synthesised stings for hero intros: 'hit' (name slam), 'chord' (catchphrase),
 * 'dark' (Eclipse). The full sound design arrives in the audio stage.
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
  g.connect(master);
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
