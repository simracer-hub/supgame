// What VOID's scanner says about enemies and bosses. Health and damage are read from the
// same tables the fights use (combat/enemies/kinds.js, missions/bosses.js), so a report
// can't drift away from the truth. (Players: playerReport.js)
//
// A report: { key, cls, name, sub, hp: [now, full] | null, blocks: [[heading, [lines]]], tip, say }
import { KINDS, ELITES } from '../combat/enemies/kinds.js';
import { BOSS_DEFS } from '../missions/bosses.js';

const by = (d) => `${d} damage`;
/** attacks (k = its entry in KINDS), weak point, and VOID's tip. */
const FOES = {
  grunt: { type: 'Street muscle', atk: (k) => [`Bat swing, up close: ${by(k.dmg)}`], weak: 'No defence at all. Any hit will do.', tip: 'He winds up slowly and tells the whole street about it. Hit first.' },
  gunner: { type: 'Ranged', atk: (k) => [`Blaster burst of ${k.shots}: ${by(k.dmg)} each`, `Keeps ${k.range[0]} to ${k.range[1]} metres away`], weak: 'The pause after each burst.', tip: 'Three shots, then a pause to admire them. That pause is yours.' },
  brute: { type: 'Heavy, shielded', atk: (k) => [`Crushing blow: ${by(k.dmg)}`, `Charge: ${by(k.chargeDmg)}`], weak: 'His back and sides. The riot shield only covers the front.', tip: 'Go behind him, or hit hard enough to break his guard. He is open while charging, too.' },
  drone: { type: 'Flying', atk: (k) => [`Burst of ${k.shots} from the air: ${by(k.dmg)} each`], weak: 'Very light armour.', tip: 'One solid hit each. They are mostly noise and propellers.' },
  sniper: { type: 'Long range', atk: (k) => [`Aimed shot from up to ${k.range[1]} metres: ${by(k.dmg)}`], weak: 'Never leaves his perch, and is helpless up close.', tip: 'Step off the aiming line, then pay him a visit. He will not run.' },
  smuggler: { type: 'Thrower', atk: (k) => [`Thrown crate: ${by(k.dmg)}`], weak: 'Slow to pick up the next crate.', tip: 'Close the distance between throws. The crates are heavier than his plan.' },
  mugger: { type: 'Quick, up close', atk: (k) => [`Fast jab: ${by(k.dmg)}`, 'Runs away when he is losing'], weak: 'Low health.', tip: 'Quick, but fragile. Finish it before he remembers another appointment.' },
  biker: { type: 'Street muscle', atk: (k) => [`Wrench swing: ${by(k.dmg)}`], weak: 'The moment after a missed swing.', tip: 'They come in packs. Something wide and dramatic would suit.' },
  robot: { type: 'Machine', atk: (k) => [`Hydraulic punch: ${by(k.dmg)}`], weak: 'Slow on its feet.', tip: 'Sturdy but predictable. Stay moving and it will always be a second behind.' },
  monster: { type: 'Beast', atk: (k) => [`Pounce: ${by(k.dmg)}`], weak: 'The landing. It cannot turn in mid-air.', tip: 'Let it leap, step aside, then have a firm word with it.' },
  guard: { type: 'Elite ranged', atk: (k) => [`Burst of ${k.shots}: ${by(k.dmg)} each`], weak: 'The gap between bursts.', tip: 'Better trained than a gunner, with the same bad habit of stopping to aim.' },
  medic: { type: 'Support', atk: (k) => ['Does not attack', `Heals the others by ${k.heal} at a time`], weak: 'Fragile, and always at the back.', tip: 'Start with this one, boss. Otherwise the fight simply starts again.' },
  bomber: { type: 'Explosive', atk: (k) => [`Carried bomb: ${by(k.dmg)} within ${k.blast} metres`], weak: 'Goes off among his own friends if you drop him early.', tip: 'Best met at a distance. Better still, thrown at someone else.' },
  ninja: { type: 'Evasive', atk: (k) => [`Blade strike: ${by(k.dmg)}`, 'Slips behind you when hit'], weak: 'Heavy hits, and anything that covers an area.', tip: 'Light punches miss about half the time. Use something it cannot step around.' },
  captain: { type: 'Leader', atk: (k) => [`Burst of ${k.shots}: ${by(k.dmg)} each`, 'Rallies everyone near him'], weak: 'The others lose their nerve once he is gone.', tip: 'Take away the shouting and the rest become much more reasonable.' },
};
const TRICKS = {
  tough: 'TOUGH elite: far more health, harder hits', swift: 'SWIFT elite: half as fast again', shock: 'SHOCK elite: a ring of lightning every few seconds. Step back when it hums',
  toxic: 'TOXIC elite: a poison cloud around it. Do not stand close', boom: 'BOOM elite: explodes when it goes down. Leave quickly',
};

/** LOW / MEDIUM / HIGH, from how hard it is and how hard it hits. */
export function threatOf(t) {
  const k = KINDS[t.kindId];
  if (!k) return 'LOW';
  const E = t.elite ? ELITES[t.elite] : null;
  const v = (k.hp * (E ? E.hp : 1)) / 60 + ((k.shots || 1) * (k.chargeDmg || k.dmg) * (E ? E.dmg : 1)) / 9 + (k.heal ? 1.2 : 0);
  return v < 2.6 ? 'LOW' : v < 4.6 ? 'MEDIUM' : 'HIGH';
}

/** Enemies of the same kind share a report (an elite has its own). */
export const foeKey = (t) => 'e:' + (t.kindId || 'bot') + (t.elite ? ':' + ELITES[t.elite].id : '');

export function foeReport(t) {
  const k = KINDS[t.kindId], F = FOES[t.kindId];
  if (!k || !F) {
    return { key: 'e:bot', cls: 'foe', name: 'Practice bot', sub: 'TRAINING TARGET', hp: [Math.max(0, Math.round(t.hp)), Math.round(t.maxHp)], blocks: [['ATTACKS', ['A gentle tap, if anything']], ['WEAK POINT', ['All of it']]], tip: 'It is a practice bot, boss. I believe you will manage.', say: 'A practice bot. I believe you will manage, boss.' };
  }
  const E = t.elite ? ELITES[t.elite] : null;
  const atk = F.atk(k);
  if (E) atk.push(TRICKS[E.id]);
  return {
    key: foeKey(t), cls: 'foe', name: (E ? E.name + ' ' : '') + k.name, sub: `${F.type} \u00b7 threat ${threatOf(t).toLowerCase()}`,
    hp: [Math.max(0, Math.round(t.hp)), Math.round(t.maxHp)],
    blocks: [['ATTACKS', atk], ['WEAK POINT', [F.weak]]], tip: F.tip, say: `${k.name}. ${F.tip}`,
  };
}

export const FOE_KINDS = Object.keys(FOES);

// ------------------------------------------------------------------ bosses
const BOSSES = {
  rustjaw: {
    weak: 'He leaves himself open after every missed swing, and is dizzy after a charge.',
    tag: ['OPEN AFTER A MISSED CLAW', 'JUMP THE SHOCKWAVE', 'DIZZY AFTER A CHARGE'],
    phases: [
      ['Claw swipe, thrown crates', 'Back out of the red circle, then hit him while the claw resets.'],
      ['Ground slam, calls his crew', 'Jump the shockwave. Clear the crew before they add up.'],
      ['Three crates at once, double shockwave, charge', 'Dodge the charge near a container. He hits it and sees stars.'],
    ],
    tip: 'All that metal, and no brakes. Let him charge into something solid.',
  },
  scrapmaw: {
    weak: 'The core. Once the armour falls off in the final phase, every hit counts for far more.',
    tag: ['ARMOURED \u00b7 BAIT THE FISTS', 'LASER IS LOW \u00b7 JUMP IT', 'CORE EXPOSED'],
    phases: [
      ['Stomp shockwave, fist smash', 'Jump the ring, and never stand still in a red circle.'],
      ['Sweeping eye laser, factory bots', 'The laser runs at knee height. Jump it, or be in the air already.'],
      ['Missile rain, faster smashes', 'The armour is gone. Keep moving and put everything into the core.'],
    ],
    tip: 'Patience for two phases, boss. Then the core is wide open.',
  },
  malgrath: {
    weak: 'None while his guards stand: the crown shields him completely.',
    tag: ['OPEN BETWEEN SPELLS', 'SHIELDED BY HIS GUARDS', 'JUMP THE LASER GRID'],
    phases: [
      ['Three shadow bolts, teleports', 'Sidestep the bolts and be waiting where he reappears.'],
      ['Guards hold up his shield, shadow spikes', 'Nothing hurts him until every guard is down. Start with them.'],
      ['Five bolts, more guards, a sweeping laser grid', 'Clear the guards, jump the bright line, then finish it.'],
    ],
    tip: 'A king is only as sturdy as his staff. Dismiss the guards first.',
  },
};

export const bossIdOf = (b) => Object.keys(BOSS_DEFS).find((k) => BOSS_DEFS[k] === b.def) || 'rustjaw';

/** What the floating tag says about a boss right now. */
export function bossTag(b) {
  if (b.shielded) return 'SHIELDED \u00b7 KNOCK OUT HIS GUARDS';
  return BOSSES[bossIdOf(b)].tag[Math.min(3, b.phase || 1) - 1];
}

export function bossReport(b) {
  const id = bossIdOf(b), B = BOSSES[id];
  return {
    key: 'b:' + id, cls: 'boss', name: b.def.name, sub: `Boss \u00b7 phase ${b.phase || 1} of 3`, hp: [Math.max(0, Math.round(b.hp)), Math.round(b.maxHp)],
    blocks: [['WEAK POINT', [B.weak]], ...B.phases.map(([a, c], i) => [`PHASE ${i + 1}`, [a, '\u2192 ' + c]])],
    now: Math.min(3, b.phase || 1), tip: B.tip, say: `${b.def.name}. ${B.tip}`,
  };
}
