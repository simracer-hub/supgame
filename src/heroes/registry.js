// The roster, in character-select order. Eclipse (#7) is the creator's hero.
import glizzy from './roster/glizzy.js';
import vexmor from './roster/vexmor.js';
import ghallung from './roster/ghallung.js';
import kid from './roster/kid.js';
import helion from './roster/helion.js';
import owais from './roster/owais.js';
import eclipse from './roster/eclipse.js';
import timepuh from './roster/timepuh.js';
import curry from './roster/curry.js';

export const ROSTER = [glizzy, vexmor, ghallung, kid, helion, owais, eclipse, timepuh, curry];
export const HEROES = Object.fromEntries(ROSTER.map((h) => [h.id, h]));
