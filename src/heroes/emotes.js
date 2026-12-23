// Emotes: little looping performances any hero can do (the smiley button, or B).
// Each one fills in a pose for time t; the rig blends towards it like any other action,
// and multiplayer sends them like punches, so everyone sees your dance.
export const EMOTES = [
  { id: 'e_wave', name: 'Wave', icon: '\ud83d\udc4b', dur: 2.2 },
  { id: 'e_dance', name: 'Dance', icon: '\ud83d\udd7a', dur: 5 },
  { id: 'e_flex', name: 'Flex', icon: '\ud83d\udcaa', dur: 2.8 },
  { id: 'e_cheer', name: 'Cheer', icon: '\ud83c\udf89', dur: 2.6 },
  { id: 'e_robot', name: 'Robot', icon: '\ud83e\udd16', dur: 4.5 },
  { id: 'e_spin', name: 'Whirl', icon: '\ud83c\udf00', dur: 2.6 },
  { id: 'e_bow', name: 'Bow', icon: '\ud83d\ude47', dur: 2.2 },
  { id: 'e_sit', name: 'Sit', icon: '\ud83e\uddd8', dur: 8 },
];
export const EMOTE_DUR = Object.fromEntries(EMOTES.map((e) => [e.id, e.dur]));

/** Reused pose: arm / leg swings (rad), lean, bob (m), twist (rad), head nod. */
export const pose = { armLx: 0, armRx: 0, armLz: 0, armRz: 0, legLx: 0, legRx: 0, lean: 0, bob: 0, twist: 0, headX: 0 };

/** Fill `pose` for emote `id` at time t; u = 0..1 through it. Returns pose or null. */
export function emotePose(id, t, u) {
  const p = pose;
  p.armLx = p.armRx = p.legLx = p.legRx = p.lean = p.bob = p.twist = p.headX = 0;
  p.armLz = 0.12;
  p.armRz = -0.12;
  const beat = t * 7.5; // ~72 bounces a minute, twice per beat
  switch (id) {
    case 'e_wave':
      p.armRx = 0.2;
      p.armRz = -2.6 + Math.sin(t * 11) * 0.4;
      p.twist = Math.sin(t * 5.5) * 0.08;
      break;
    case 'e_dance': {
      const side = Math.sin(beat * 0.5) > 0 ? 1 : -1;
      p.bob = Math.abs(Math.sin(beat)) * 0.09 - 0.05;
      p.armRx = side > 0 ? 2.7 : 0.6;
      p.armLx = side > 0 ? 0.6 : 2.7;
      p.armRz = -0.5 - Math.sin(beat) * 0.3;
      p.armLz = 0.5 + Math.sin(beat) * 0.3;
      p.legLx = Math.max(0, Math.sin(beat)) * 0.5;
      p.legRx = Math.max(0, -Math.sin(beat)) * 0.5;
      p.twist = Math.sin(beat * 0.5) * 0.5;
      break;
    }
    case 'e_flex': {
      const k = Math.min(1, u * 6) * Math.min(1, (1 - u) * 6);
      p.armRz = -1.9 * k + Math.sin(t * 16) * 0.05;
      p.armLz = 1.9 * k - Math.sin(t * 16) * 0.05;
      p.armLx = p.armRx = 0.5 * k;
      p.lean = -0.12 * k;
      p.twist = Math.sin(t * 2.3) * 0.35;
      break;
    }
    case 'e_cheer':
      p.bob = Math.abs(Math.sin(t * 6)) * 0.35;
      p.armLx = p.armRx = 2.9;
      p.armRz = -0.4 + Math.sin(t * 12) * 0.2;
      p.armLz = 0.4 - Math.sin(t * 12) * 0.2;
      p.legLx = p.bob;
      p.legRx = -p.bob;
      break;
    case 'e_robot': {
      const s = Math.floor(t * 2.6) & 3; // snaps from pose to pose
      p.armRx = [1.5, 1.5, 0, 3][s];
      p.armLx = [0, 1.5, 1.5, 0][s];
      p.armRz = [-0.1, -0.1, -1.5, -0.1][s];
      p.armLz = [1.5, 0.1, 0.1, 0.1][s];
      p.twist = [0.5, 0, -0.5, 0][s];
      p.headX = [0.2, 0, -0.2, 0][s];
      break;
    }
    case 'e_spin':
      p.twist = u * Math.PI * 8;
      p.armLz = 1.4;
      p.armRz = -1.4;
      p.legRx = 0.7;
      p.bob = Math.sin(u * Math.PI) * 0.15;
      break;
    case 'e_bow': {
      const k = Math.sin(Math.min(1, u * 1.1) * Math.PI);
      p.lean = 1.1 * k;
      p.armRx = 1.2 * k;
      p.armRz = 0.4 * k;
      p.armLx = -0.8 * k;
      break;
    }
    case 'e_sit':
      p.bob = -0.55 + Math.sin(t * 1.6) * 0.03;
      p.legLx = p.legRx = 1.5;
      p.armLx = p.armRx = 0.9;
      p.armRz = -0.45;
      p.armLz = 0.45;
      break;
    default:
      return null;
  }
  return p;
}
