// The power types Eclipse can switch between, each with its own button. To add another one, write a
// class like Voidcraft or Ruincraft, make it in Shadows (this.sets), give it a line here, and a
// button with the same name (input/buttons.js, inputState.js, icons.js, styles.css).
import { VOID_PAGE } from './voidcraft.js';
import { RUIN_PAGE } from './ruincraft.js';

export const SHADOW_PAGE = {
  // button: [icon, label, method]
  nova: ['totality', 'TOTALITY', 'totality'], blast: ['raise', 'ARISE', 'raise'], slam: ['spikes', 'SPIKES', 'spikeLine'], warp: ['swap', 'SWAP', 'swap'],
  grip: ['grasp', 'GRASP', 'grasp'], freeze: ['army', 'ARMY', 'toggleArmy'], slow: ['order', 'GUARD', 'nextOrder'], fast: ['shade', 'SHADE', 'shade'], rewind: ['titan', 'GLOAM', 'callTitan'],
};

// page: null = the buttons he starts with. bg: [light, dark] of the round buttons, fg their pictures.
// glow: his eyes, his ring and the edges of his coat
export const POWER_TYPES = [
  { id: 'first', name: 'ECLIPSE', about: 'Gravity and time', icon: 'nova', page: null, bg: ['#ffe58a', '#c98a12'], fg: '#15131c', glow: 0xffae1f },
  { id: 'shadow', name: 'SHADOW', about: 'An army of your own', icon: 'umbra', page: SHADOW_PAGE, bg: ['#6b35c9', '#1a0c33'], fg: '#efe2ff', glow: 0x9a4dff },
  { id: 'void', name: 'COSMOS', about: 'Nothing can reach you', icon: 'well', page: VOID_PAGE, bg: ['#3a3354', '#06040d'], fg: '#ffd66b', glow: 0x7fd8ff },
  { id: 'ruin', name: 'RUIN', about: 'Cut it or burn it', icon: 'slice', page: RUIN_PAGE, bg: ['#b3142a', '#23040a'], fg: '#ffe3dc', glow: 0xff2f4a },
];
export const typeOf = (id) => POWER_TYPES.find((t) => t.id === id) || POWER_TYPES[0];
