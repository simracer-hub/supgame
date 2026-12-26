// Player progression, kept on this iPad (localStorage):
//  - XP and player level (events, missions, knockouts, data shards all give XP)
//  - upgrade points (2 per level) spent on each hero's own upgrade tree
//  - data shards found (50 across the city); each one also adds a shard to spend on
//    alternate colour schemes (2 per hero)
// Everything else in the game reads modifiers through mods(heroId).
import { emit } from '../core/events.js';
import { SCHEMES } from '../heroes/schemes.js';

const KEY = 'nvp.progress.v1';
export const CLASSIC = 1 << 14; // (in a look number) the hero's original outfit
export const LEVEL_CAP = 60;
export const POINTS_PER_LEVEL = 2;
export const START_POINTS = 2;
export const SCHEME_COST = 2; // shards
export const TIER_COST = [1, 2, 2];

/** XP needed to go from level L to L+1. */
export const xpForLevel = (L) => 200 + 60 * L;

/**
 * Upgrade trees: 6 branches x 3 tiers. Every hero uses the same branch kinds with its
 * own names; Eclipse swaps TOUGHNESS (he takes no damage) for GRAVITY (bigger slams).
 */
export const BRANCHES = {
  tough: { key: 'tough', name: 'Toughness', icon: '\u2764', vals: [1.1, 1.2, 1.35], desc: (v) => `+${Math.round((v - 1) * 100)}% health` },
  power: { key: 'power', name: 'Power', icon: '\u2694', vals: [1.08, 1.16, 1.25], desc: (v) => `+${Math.round((v - 1) * 100)}% damage` },
  speed: { key: 'speed', name: 'Speed', icon: '\u27a4', vals: [1.04, 1.08, 1.12], desc: (v) => `+${Math.round((v - 1) * 100)}% run and fly speed` },
  focus: { key: 'focus', name: 'Focus', icon: '\u2726', vals: [0.9, 0.8, 0.7], desc: (v) => `-${Math.round((1 - v) * 100)}% cooldowns, +${Math.round((1 / v - 1) * 100)}% ultimate charge` },
  reflex: { key: 'reflex', name: 'Reflexes', icon: '\u21af', vals: [1.2, 1.4, 1.7], desc: (v) => `+${Math.round((v - 1) * 100)}% perfect-dodge slow-motion, dodge ${Math.round((1 - 1 / v) * 100)}% sooner` },
  fortune: { key: 'fortune', name: 'Fortune', icon: '\u2605', vals: [1.1, 1.2, 1.35], desc: (v) => `+${Math.round((v - 1) * 100)}% coins and XP` },
  gravity: { key: 'gravity', name: 'Gravity', icon: '\u25c9', vals: [1.15, 1.3, 1.5], desc: (v) => `+${Math.round((v - 1) * 100)}% slam and blast size` },
};
export function branchesFor(heroId) {
  return heroId === 'eclipse' ? ['gravity', 'power', 'speed', 'focus', 'reflex', 'fortune'] : ['tough', 'power', 'speed', 'focus', 'reflex', 'fortune'];
}

const MODS = { hp: 1, dmg: 1, spd: 1, cd: 1, ult: 1, area: 1, reflex: 1, fortune: 1 };

class Progress {
  constructor() {
    this.reset(false);
    this.load();
  }

  reset(save = true) {
    this.xp = 0; // total XP ever
    this.level = 1;
    this.into = 0; // XP into the current level
    this.spent = {}; // heroId -> { branch: tier }
    this.shards = new Set(); // found shard ids
    this.shardBank = 0; // unspent shards (colour schemes)
    this.schemes = {}; // heroId -> [unlocked scheme indexes]
    this.scheme = {}; // heroId -> chosen scheme index (0 = classic)
    this.stats = { kos: 0, events: 0, missions: 0, pickups: 0 };
    this.extra = {}; // coins, achievements, daily challenges, wardrobe, medals (feats.js and friends)
    this.v = (this.v || 0) + 1;
    if (save) {
      emit('progress-reset');
      this.save();
    }
  }

  load() {
    try {
      if (new URLSearchParams(location.search).has('freshsave')) return;
      const o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!o) return;
      this.spent = o.spent || {};
      this.shards = new Set(o.shards || []);
      this.shardBank = o.shardBank ?? this.shards.size;
      this.schemes = o.schemes || {};
      this.scheme = o.scheme || {};
      this.stats = { ...this.stats, ...(o.stats || {}) };
      this.extra = o.extra || {};
      this._setXp(o.xp || 0);
    } catch {
      /* private mode / bad data: start fresh */
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        xp: this.xp, spent: this.spent, shards: [...this.shards], shardBank: this.shardBank,
        schemes: this.schemes, scheme: this.scheme, stats: this.stats, extra: this.extra,
      }));
    } catch {
      /* storage full: progress still works this session */
    }
  }

  _setXp(xp) {
    this.xp = xp;
    let L = 1, left = xp;
    while (L < LEVEL_CAP && left >= xpForLevel(L)) {
      left -= xpForLevel(L);
      L++;
    }
    this.level = L;
    this.into = L >= LEVEL_CAP ? 0 : left;
  }

  /** 0..1 progress to the next level. */
  get levelFrac() {
    return this.level >= LEVEL_CAP ? 1 : this.into / xpForLevel(this.level);
  }

  /** Add XP. Returns the number of levels gained (and emits 'level-up'). */
  addXp(n) {
    if (!(n > 0)) return 0;
    const before = this.level;
    this._setXp(this.xp + Math.round(n));
    this.v++;
    this.save();
    emit('xp', n);
    const gained = this.level - before;
    if (gained > 0) emit('level-up', this.level, gained);
    return gained;
  }

  get pointsTotal() {
    return START_POINTS + (this.level - 1) * POINTS_PER_LEVEL;
  }

  get pointsSpent() {
    let n = 0;
    for (const h in this.spent) for (const b in this.spent[h]) for (let t = 0; t < this.spent[h][b]; t++) n += TIER_COST[t];
    return n;
  }

  get points() {
    return this.pointsTotal - this.pointsSpent;
  }

  tier(heroId, branch) {
    return this.spent[heroId]?.[branch] || 0;
  }

  /** Cost of the next tier in a branch (0 = maxed). */
  nextCost(heroId, branch) {
    const t = this.tier(heroId, branch);
    return t >= 3 ? 0 : TIER_COST[t];
  }

  buy(heroId, branch) {
    const c = this.nextCost(heroId, branch);
    if (!c || c > this.points) return false;
    (this.spent[heroId] || (this.spent[heroId] = {}))[branch] = this.tier(heroId, branch) + 1;
    this.v++;
    this.save();
    emit('upgrades', heroId);
    return true;
  }

  /** Stat multipliers for a hero (shared object: read it straight away). */
  mods(heroId) {
    const m = MODS;
    const t = (b) => this.tier(heroId, b);
    const v = (b) => (t(b) ? BRANCHES[b].vals[t(b) - 1] : 1);
    m.hp = v('tough');
    m.dmg = v('power');
    m.spd = v('speed');
    m.cd = v('focus');
    m.ult = 1 / m.cd;
    m.area = v('gravity');
    m.reflex = v('reflex');
    m.fortune = v('fortune');
    return m;
  }

  // ------------------------------------------------------------ shards + colours
  hasShard(id) {
    return this.shards.has(id);
  }

  findShard(id) {
    if (this.shards.has(id)) return false;
    this.shards.add(id);
    this.shardBank++;
    this.v++;
    this.save();
    return true;
  }

  schemeUnlocked(heroId, i) {
    return i === 0 || (this.schemes[heroId] || []).includes(i);
  }

  unlockScheme(heroId, i) {
    if (this.schemeUnlocked(heroId, i) || this.shardBank < SCHEME_COST || !SCHEMES[heroId]?.[i - 1]) return false;
    this.shardBank -= SCHEME_COST;
    (this.schemes[heroId] || (this.schemes[heroId] = [])).push(i);
    this.v++;
    this.save();
    return true;
  }

  schemeOf(heroId) {
    const i = this.scheme[heroId] || 0;
    return this.schemeUnlocked(heroId, i) ? i : 0;
  }

  // ------------------------------------------------------------ wardrobe (heroes/wardrobe.js)
  /** Everything about how a hero looks in one number: colours, hat (<<3), trail (<<9) and original outfit (CLASSIC). */
  lookOf(heroId) {
    const w = this.extra.wear || {};
    return this.schemeOf(heroId) | ((w.hat?.[heroId] || 0) << 3) | ((w.trail || 0) << 9) | (w.classic?.[heroId] ? CLASSIC : 0);
  }

  owns(key) {
    return !!this.extra.own?.[key];
  }

  own(key) {
    (this.extra.own ||= {})[key] = 1;
    this.v++;
    this.save();
  }

  /** slot: 'hat' or 'classic' (for one hero), 'trail' or 'ko'. i = 0 takes it off. */
  wear(slot, i, heroId) {
    const w = (this.extra.wear ||= {});
    if (slot === 'hat' || slot === 'classic') (w[slot] ||= {})[heroId] = i;
    else w[slot] = i;
    this.v++;
    this.save();
  }

  wearing(slot, heroId) {
    const w = this.extra.wear || {};
    return (slot === 'hat' || slot === 'classic' ? w[slot]?.[heroId] : w[slot]) || 0;
  }

  setScheme(heroId, i) {
    if (!this.schemeUnlocked(heroId, i) || this.schemeOf(heroId) === i) return false;
    this.scheme[heroId] = i;
    this.v++;
    this.save();
    emit('scheme', heroId, i);
    return true;
  }

  count(stat, n = 1) {
    this.stats[stat] = (this.stats[stat] || 0) + n;
  }
}

export const progress = new Progress();
