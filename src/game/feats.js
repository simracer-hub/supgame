// Things worth bragging about, all kept on this device with the rest of your progress:
//  - STATS: knockouts, perfect dodges, metres flown, best combo...
//  - ACHIEVEMENTS: goals on those stats, each paying coins (and some a data shard);
//  - DAILY CHALLENGES: three new ones every day (the same three for everyone), with a
//    streak bonus for doing all three on days in a row;
//  - HERO MASTERY: knockouts with each hero climb five ranks;
//  - COINS: spent in the Wardrobe on hats, trails and knockout effects.
// Everything in the game reports through track(stat, n). It only does number work, so
// it is safe to call from the game loop.
import { emit, on } from '../core/events.js';
import { progress } from './progress.js';
import { ROSTER } from '../heroes/registry.js';

/** Stats that keep the best value instead of adding up. */
const BEST = new Set(['maxCombo', 'maxHeight', 'bestWave', 'bestRank', 'maxThrow']);

// [id, name, what to do, stat, goal, coins, shards]
const A = (id, name, desc, stat, goal, coins = 50, shards = 0) => ({ id, name, desc, stat, goal, coins, shards });
export const ACHIEVEMENTS = [
  // fighting
  A('ko1', 'First of Many', 'Knock out an enemy', 'kos', 1, 20),
  A('ko100', 'Street Sweeper', 'Knock out 100 enemies', 'kos', 100, 60),
  A('ko500', 'City Guardian', 'Knock out 500 enemies', 'kos', 500, 150, 1),
  A('ko2000', 'One-Hero Army', 'Knock out 2,000 enemies', 'kos', 2000, 400, 2),
  A('combo30', 'Combo Starter', 'Reach a 30-hit combo', 'maxCombo', 30, 50),
  A('combo100', 'Hundred-Hit Hero', 'Reach a 100-hit combo', 'maxCombo', 100, 150, 1),
  A('perfect1', 'Too Slow!', 'Do a perfect dodge', 'perfects', 1, 30),
  A('perfect50', 'Untouchable', 'Do 50 perfect dodges', 'perfects', 50, 150, 1),
  A('counter25', 'Right Back at You', 'Land 25 counters', 'counters', 25, 80),
  A('take1', 'Finish Him Politely', 'Do a takedown', 'takedowns', 1, 30),
  A('take50', 'The Closer', 'Do 50 takedowns', 'takedowns', 50, 150),
  A('slam25', 'Meteor', 'Do 25 dive slams', 'slams', 25, 80),
  A('styleS', 'Simply Stylish', 'Reach style rank S', 'bestRank', 5, 80),
  A('styleN', 'Supernova Style', 'Reach style rank NOVA', 'bestRank', 6, 200, 1),
  A('elite10', 'Gold Rush', 'Knock out 10 elite enemies', 'elites', 10, 100),
  A('elite50', 'Elite Retirement Plan', 'Knock out 50 elite enemies', 'elites', 50, 250, 1),
  A('brute1', 'Bounty Hunter', 'Take down a wanted villain', 'bounties', 1, 80),
  A('brute10', 'Most Wanted: You', 'Take down 10 wanted villains', 'bounties', 10, 300, 1),
  A('ult25', 'Go Big', 'Use 25 ultimates', 'ults', 25, 80),
  // helping out
  A('event1', 'Good Neighbour', 'Win a city event', 'events', 1, 30),
  A('event25', 'On Call', 'Win 25 city events', 'events', 25, 150),
  A('event100', 'Never Off Duty', 'Win 100 city events', 'events', 100, 400, 2),
  A('mission1', 'Chapter One', 'Finish a story mission', 'missions', 1, 40),
  A('boss1', 'Giant Slayer', 'Beat a boss', 'bosses', 1, 100, 1),
  A('boss10', 'Boss of Bosses', 'Beat 10 bosses', 'bosses', 10, 300, 1),
  // challenges
  A('race1', 'On Your Marks', 'Finish a race', 'races', 1, 40),
  A('medal10', 'Medal Collector', 'Win 10 activity medals', 'medals', 10, 150),
  A('gold5', 'Going for Gold', 'Win 5 gold medals', 'golds', 5, 200, 1),
  A('goldAll', 'Perfectionist', 'Win a gold medal in every activity', 'golds', 20, 1000, 4),
  A('wave5', 'Hold the Line', 'Clear wave 5 in Survival', 'bestWave', 5, 80),
  A('wave15', 'Last Hero Standing', 'Clear wave 15 in Survival', 'bestWave', 15, 300, 2),
  // exploring
  A('shard10', 'Treasure Hunter', 'Find 10 data shards', 'shards', 10, 80),
  A('shard50', 'Every Last One', 'Find all 50 data shards', 'shards', 50, 500),
  A('photo5', 'Say Cheese', 'Take 5 photos', 'photos', 5, 50),
  A('high', 'Top of the World', 'Get 400 m above the city', 'maxHeight', 400, 80),
  A('run', 'Marathon Hero', 'Travel 42 km', 'dist', 42000, 150),
  A('far', 'World Tour', 'Travel 200 km', 'dist', 200000, 400, 1),
  A('smash10', 'Oops', 'Bring down 10 buildings', 'smashed', 10, 80),
  A('throw25', 'Special Delivery', 'Throw 25 things at enemies', 'throws', 25, 80),
  // with friends, and looking good
  A('mp1', 'Better Together', 'Play a multiplayer game', 'mpGames', 1, 50),
  A('mpwin', 'Champion', 'Win a multiplayer game', 'mpWins', 1, 120, 1),
  A('emote10', 'Dance Break', 'Do 10 emotes', 'emotes', 10, 40),
  A('hat1', 'Hat Person', 'Buy something in the Wardrobe', 'bought', 1, 20),
  A('daily1', 'Daily Hero', 'Finish a daily challenge', 'dailies', 1, 40),
  A('daily30', 'Creature of Habit', 'Finish 30 daily challenges', 'dailies', 30, 300, 1),
];
const BY_STAT = {};
for (const a of ACHIEVEMENTS) (BY_STAT[a.stat] ||= []).push(a);

// ---------------------------------------------------------------- daily challenges
// [text with # for the number, stat, small / medium goals, coins]
const DAILY_POOL = [
  ['Knock out # enemies', 'kos', [30, 50], 50],
  ['Do # perfect dodges', 'perfects', [4, 8], 60],
  ['Do # takedowns', 'takedowns', [6, 12], 50],
  ['Land # counters', 'counters', [5, 9], 60],
  ['Do # dive slams', 'slams', [5, 10], 50],
  ['Win # city events', 'events', [2, 4], 70],
  ['Travel # metres', 'dist', [4000, 8000], 40],
  ['Finish # activities', 'activities', [2, 3], 70],
  ['Collect # pickups', 'pickups', [6, 12], 40],
  ['Use # ultimates', 'ults', [4, 8], 50],
  ['Knock out # elite enemies', 'elites', [2, 4], 70],
  ['Throw # things', 'throws', [6, 12], 40],
  ['Reach style rank A # times', 'rankA', [3, 6], 60],
  ['Do # emotes for the crowd', 'emotes', [2, 4], 30],
];
const DAILY_BONUS = 100;

export function dayNumber(d = new Date()) {
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
}
function dailyFor(day) {
  // small seeded shuffle, so everyone gets the same three
  let s = (day * 2654435761) >>> 0;
  const rnd = () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return s / 4294967296;
  };
  const idx = DAILY_POOL.map((_, i) => i);
  const out = [];
  for (let k = 0; k < 3; k++) {
    const i = idx.splice(Math.floor(rnd() * idx.length), 1)[0];
    const [text, stat, goals, coins] = DAILY_POOL[i];
    const goal = goals[Math.floor(rnd() * goals.length)];
    out.push({ text: text.replace('#', goal.toLocaleString('en-GB')), stat, goal, coins });
  }
  return out;
}

// ---------------------------------------------------------------- hero mastery
export const MASTERY = [
  { kos: 20, name: 'Rookie', coins: 30 },
  { kos: 75, name: 'Sidekick', coins: 60 },
  { kos: 200, name: 'Hero', coins: 120 },
  { kos: 500, name: 'Superhero', coins: 250 },
  { kos: 1000, name: 'Legend', coins: 500 },
];

class Feats {
  constructor() {
    this.dirty = false;
    this.daily = [];
    this.sync();
    on('progress-reset', () => this.sync());
    on('ultimate', () => this.track('ults'));
  }

  /** Load (or start) today's challenges. */
  sync() {
    const day = dayNumber();
    const x = progress.extra;
    x.coins ??= 0;
    x.ach ??= {}; // id -> 1
    if (!x.daily || x.daily.day !== day) {
      const last = x.daily;
      const kept = last && last.all && last.day === day - 1;
      x.daily = { day, n: [0, 0, 0], done: [0, 0, 0], all: 0, streak: kept ? last.streak || 0 : 0 };
    }
    this.day = day;
    this.daily = dailyFor(day);
    this.hero = '';
  }

  get coins() { return progress.extra.coins; }
  get streak() { return progress.extra.daily.streak || 0; }

  addCoins(n) {
    n = Math.round(n * (progress.fortune || 1));
    progress.extra.coins += n;
    this.dirty = true;
    emit('coins', n);
  }

  spend(n) {
    if (progress.extra.coins < n) return false;
    progress.extra.coins -= n;
    this.flush(true);
    return true;
  }

  stat(k) {
    return progress.stats[k] || 0;
  }

  /** Something happened: n more of it (or a new best value). */
  track(stat, n = 1) {
    const st = progress.stats;
    if (BEST.has(stat)) {
      if (!(n > (st[stat] || 0))) return;
      st[stat] = n;
    } else st[stat] = (st[stat] || 0) + n;
    this.dirty = true;
    const list = BY_STAT[stat];
    if (list) {
      const got = progress.extra.ach;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (!got[a.id] && st[stat] >= a.goal) this._unlock(a);
      }
    }
    const d = progress.extra.daily;
    for (let i = 0; i < this.daily.length; i++) {
      const c = this.daily[i];
      if (c.stat !== stat || d.done[i]) continue;
      d.n[i] += n;
      if (d.n[i] >= c.goal) this._dailyDone(i);
    }
  }

  _unlock(a) {
    progress.extra.ach[a.id] = 1;
    this.addCoins(a.coins);
    if (a.shards) progress.shardBank += a.shards;
    progress.save();
    emit('feat', { kind: 'achievement', title: a.name, sub: a.desc, coins: a.coins, shards: a.shards });
  }

  _dailyDone(i) {
    const d = progress.extra.daily, c = this.daily[i];
    d.done[i] = 1;
    d.n[i] = c.goal;
    this.addCoins(c.coins);
    emit('feat', { kind: 'daily', title: 'Daily challenge done!', sub: c.text, coins: c.coins });
    if (!d.all && d.done.every(Boolean)) {
      d.all = 1;
      d.streak++;
      const bonus = DAILY_BONUS + Math.min(7, d.streak - 1) * 25;
      this.addCoins(bonus);
      emit('feat', { kind: 'daily', title: 'All three done!', sub: d.streak > 1 ? `${d.streak} days in a row!` : 'Come back tomorrow for more', coins: bonus });
    }
    progress.save();
    this.track('dailies');
  }

  /** A knockout with this hero (mastery). */
  heroKO(id) {
    const k = 'ko_' + id;
    const before = this.masteryOf(id);
    this.track(k);
    const m = MASTERY[before];
    if (m && this.stat(k) >= m.kos) {
      this.addCoins(m.coins);
      const def = ROSTER.find((d) => d.id === id);
      emit('feat', { kind: 'mastery', title: `${def?.name}: ${m.name}`, sub: `Mastery rank ${before + 1} of ${MASTERY.length}`, coins: m.coins });
    }
  }

  /** Mastery rank 0..5 for a hero. */
  masteryOf(id) {
    const n = this.stat('ko_' + id);
    let r = 0;
    while (r < MASTERY.length && n >= MASTERY[r].kos) r++;
    return r;
  }

  achieved() {
    let n = 0;
    for (const a of ACHIEVEMENTS) if (progress.extra.ach[a.id]) n++;
    return n;
  }

  /** Save if anything changed (called every few seconds and when a menu opens). */
  flush(force = false) {
    if (dayNumber() !== this.day) this.sync(); // past midnight: new challenges
    if (!this.dirty && !force) return;
    this.dirty = false;
    progress.save();
  }
}

export const feats = new Feats();
export const track = (stat, n) => feats.track(stat, n);
