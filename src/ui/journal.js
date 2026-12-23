// The Journal (pause menu, title screen): today's challenges, achievements, hero mastery,
// your records, and the Wardrobe where coins turn into hats, trails and knockout effects.
import { WANTED, caught } from '../game/bounties.js';
import { DISTRICTS } from '../world/map.js';
import { html, uiRoot, onPress, onTap, toast } from './dom.js';
import { sfx } from '../audio/audio.js';
import { feats, ACHIEVEMENTS, MASTERY } from '../game/feats.js';
import { progress } from '../game/progress.js';
import { ROSTER, HEROES } from '../heroes/registry.js';
import { HATS, TRAILS, KO_FX } from '../heroes/wardrobe.js';
import { RANKS } from '../game/feel.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = (n) => Math.round(n).toLocaleString('en-GB');
const COIN = '<i class="coin"></i>';
export const coinHTML = (n) => `${COIN}${num(n)}`;

// ------------------------------------------------------------------ wardrobe (also on hero select)
const SHOPS = [['hat', 'Hats', HATS, 'worn by this hero'], ['trail', 'Trails', TRAILS, 'left behind as you move, for every hero'], ['ko', 'Knockout effects', KO_FX, 'when you knock someone out, for every hero']];

/** Fill `body` with the shop for one hero. onChange() after anything is worn or bought. */
export function wardrobeInto(body, heroId, onChange) {
  const draw = () => {
    const top = body.scrollTop;
    body.innerHTML = SHOPS.map(([slot, title, list, sub]) => {
      const on = progress.wearing(slot, heroId);
      return `<h3>${title} <small>${sub}</small></h3><div class="wd-grid">${list.map((it, i) => {
        const own = !it || progress.owns(slot + ':' + it.id);
        return `<button class="wd-it${i === on ? ' sel' : ''}${own ? '' : ' lock'}" data-s="${slot}" data-i="${i}">
          <span class="wd-ic">${it ? it.icon : '\u2715'}</span><b>${it ? esc(it.name) : 'None'}</b>
          <small>${i === on ? 'Wearing' : own ? 'Tap to wear' : coinHTML(it.cost)}</small></button>`;
      }).join('')}</div>`;
    }).join('');
    body.scrollTop = top;
    for (const b of body.querySelectorAll('.wd-it')) {
      onTap(b, () => {
        const slot = b.dataset.s, i = +b.dataset.i;
        const it = SHOPS.find((s) => s[0] === slot)[2][i];
        const key = it && slot + ':' + it.id;
        if (it && !progress.owns(key)) {
          if (!feats.spend(it.cost)) {
            toast(`You need ${num(it.cost - feats.coins)} more coins. Win events, activities and daily challenges!`);
            return;
          }
          progress.own(key);
          feats.track('bought');
          sfx('coin');
        } else sfx('ui');
        progress.wear(slot, i, heroId);
        draw();
        onChange?.();
      });
    }
  };
  draw();
}

// ------------------------------------------------------------------ the pages
function dailyPage(body) {
  const d = progress.extra.daily;
  const left = 1440 - (new Date().getHours() * 60 + new Date().getMinutes());
  body.innerHTML = `
    <p class="jr-tip">Three new challenges every day. Finish all three for a bonus that grows every day in a row!
      <b>${d.streak ? `\ud83d\udd25 ${d.streak} day streak` : ''}</b> New ones in ${Math.floor(left / 60)}h ${left % 60}m.</p>
    ${feats.daily.map((c, i) => row(d.done[i], c.text, '', d.n[i], c.goal, coinHTML(c.coins))).join('')}
    ${row(d.all, 'Finish all three', 'streak bonus', d.done.reduce((a, b) => a + b, 0), 3, coinHTML(100 + Math.min(7, d.all ? d.streak - 1 : d.streak) * 25))}`;
}

function row(done, title, sub, n, goal, prize) {
  const f = Math.min(1, n / goal);
  return `<div class="jr-row${done ? ' done' : ''}"><i class="jr-tick">${done ? '\u2714' : ''}</i>
    <div class="jr-main"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}<div class="jr-bar"><i style="width:${(f * 100).toFixed(1)}%"></i></div></div>
    <span class="jr-n">${num(Math.min(n, goal))}/${num(goal)}</span><span class="jr-prize">${prize}</span></div>`;
}

function achPage(body) {
  const got = progress.extra.ach;
  // nearly there first, then the rest, finished ones at the end
  const list = [...ACHIEVEMENTS].sort((a, b) => (got[a.id] ? 1 : 0) - (got[b.id] ? 1 : 0) || Math.min(1, feats.stat(b.stat) / b.goal) - Math.min(1, feats.stat(a.stat) / a.goal));
  body.innerHTML = `<p class="jr-tip">${feats.achieved()} of ${ACHIEVEMENTS.length} done.</p>` + list.map((a) =>
    row(got[a.id], a.name, a.desc, a.stat === 'bestRank' && !got[a.id] ? 0 : feats.stat(a.stat), a.stat === 'bestRank' ? 1 : a.goal, coinHTML(a.coins) + (a.shards ? ` <em>+${a.shards}\u25c6</em>` : ''))).join('');
}

const STAT_ROWS = [
  ['Knockouts', 'kos'], ['Best combo', 'maxCombo'], ['Best style', (g) => RANKS[g('bestRank')] || '\u2013'], ['Perfect dodges', 'perfects'], ['Counters', 'counters'],
  ['Takedowns', 'takedowns'], ['Dive slams', 'slams'], ['Ultimates', 'ults'], ['Elites beaten', 'elites'], ['Wanted villains caught', 'bounties'],
  ['City events won', 'events'], ['Missions finished', 'missions'], ['Bosses beaten', 'bosses'], ['Medals', 'medals'], ['Gold medals', 'golds'], ['Best Survival wave', 'bestWave'],
  ['Distance', (g) => (g('dist') / 1000).toFixed(1) + ' km'], ['Highest point', (g) => num(g('maxHeight')) + ' m'], ['Data shards', 'shards'], ['Pickups', 'pickups'],
  ['Things thrown', 'throws'], ['Buildings brought down', 'smashed'], ['Photos', 'photos'], ['Emotes', 'emotes'], ['Multiplayer games', 'mpGames'], ['Multiplayer wins', 'mpWins'],
];
function statsPage(body) {
  const g = (k) => feats.stat(k);
  body.innerHTML = `<h3>Records</h3><div class="jr-stats">${STAT_ROWS.map(([n, k]) => `<div><small>${n}</small><b>${typeof k === 'string' ? num(g(k)) : k(g)}</b></div>`).join('')}</div>
    <h3>Most wanted <small>they turn up when the city is in trouble</small></h3>
    <div class="jr-wanted">${WANTED.map((w) => {
      const n = caught(w.id);
      return `<div class="${n ? 'got' : ''}" style="--c:${w.color}"><small>${n ? 'CAUGHT' + (n > 1 ? ' \u00d7' + n : '') : 'WANTED'}</small><b>${n ? esc(w.name) : '???'}</b><p>${n ? esc(w.crime) : 'Last seen: ' + w.districts.map((d) => DISTRICTS[d].name.replace(/^The /, '')).join(', ')}</p></div>`;
    }).join('')}</div>
    <h3>Hero mastery <small>knock out enemies with each hero</small></h3>
    ${ROSTER.map((d) => {
      const r = feats.masteryOf(d.id), n = g('ko_' + d.id), m = MASTERY[r];
      return `<div class="jr-row"><i class="jr-dot" style="background:${d.color}"></i><div class="jr-main"><b>${esc(d.name)}</b><small>${r ? MASTERY[r - 1].name : 'New'} ${'\u2605'.repeat(r)}${'\u2606'.repeat(5 - r)}</small>
        <div class="jr-bar"><i style="width:${m ? ((n / m.kos) * 100).toFixed(1) : 100}%;background:${d.color}"></i></div></div>
        <span class="jr-n">${m ? `${num(n)}/${num(m.kos)}` : num(n)}</span><span class="jr-prize">${m ? coinHTML(m.coins) : '\u2714'}</span></div>`;
    }).join('')}`;
}

/** o: { heroId, tab, onClose(lookChanged) } */
export function showJournal({ heroId, tab = 'daily', onClose }) {
  feats.flush();
  let hero = HEROES[heroId] ? heroId : ROSTER[0].id;
  const before = progress.lookOf(hero);
  const el = html(`
    <div class="screen journal">
      <div class="panel set-panel jr-panel">
        <div class="set-head"><h2 class="comic-title">Journal</h2><span class="jr-coins"></span><button class="btn set-done" data-a="done">Done</button></div>
        <div class="set-seg jr-tabs"><button data-t="daily">Today</button><button data-t="ach">Achievements</button><button data-t="stats">Records</button><button data-t="wear">Wardrobe</button></div>
        <div class="up-heroes jr-heroes"></div>
        <div class="set-body scroll"></div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const body = el.querySelector('.set-body');
  const heroes = el.querySelector('.jr-heroes');
  const coins = () => { el.querySelector('.jr-coins').innerHTML = coinHTML(feats.coins); };
  for (const def of ROSTER) {
    const b = html(`<button class="up-hero" data-id="${def.id}" style="--hc:${def.color}">${esc(def.name)}</button>`);
    onPress(b, () => { hero = def.id; draw(); });
    heroes.appendChild(b);
  }
  const draw = () => {
    coins();
    for (const b of el.querySelectorAll('.jr-tabs button')) b.classList.toggle('sel', b.dataset.t === tab);
    heroes.style.display = tab === 'wear' ? '' : 'none';
    for (const b of heroes.children) b.classList.toggle('sel', b.dataset.id === hero);
    if (tab === 'daily') dailyPage(body);
    else if (tab === 'ach') achPage(body);
    else if (tab === 'stats') statsPage(body);
    else wardrobeInto(body, hero, coins);
  };
  for (const b of el.querySelectorAll('.jr-tabs button')) onPress(b, () => { tab = b.dataset.t; body.scrollTop = 0; draw(); });
  onPress(el.querySelector('[data-a=done]'), () => {
    el.remove();
    onClose?.(HEROES[heroId] ? progress.lookOf(heroId) !== before : false);
  });
  draw();
  return el;
}

/** Hero select: the Wardrobe on the right while the model on the left tries things on. */
export function showWardrobe({ heroId, onChange, onClose }) {
  const el = html(`
    <div class="screen wd-side"><div class="panel set-panel">
      <div class="set-head"><h2 class="comic-title">Wardrobe</h2><span class="jr-coins"></span><button class="btn set-done">Done</button></div>
      <div class="set-body scroll"></div></div></div>`);
  uiRoot().appendChild(el);
  const coins = () => { el.querySelector('.jr-coins').innerHTML = coinHTML(feats.coins); };
  coins();
  wardrobeInto(el.querySelector('.set-body'), heroId, () => { coins(); onChange?.(); });
  onPress(el.querySelector('.set-done'), () => { el.remove(); onClose?.(); });
  return el;
}
