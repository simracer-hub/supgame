// Upgrades screen: player level + XP, upgrade points, each hero's upgrade tree
// (4 branches x 3 tiers) and their colour schemes (unlocked with data shards).
import { html, uiRoot, onPress, toast } from './dom.js';
import { ROSTER, HEROES } from '../heroes/registry.js';
import { progress, BRANCHES, branchesFor, SCHEME_COST, xpForLevel, LEVEL_CAP } from '../game/progress.js';
import { schemeList } from '../heroes/schemes.js';
import { SHARD_COUNT } from '../world/shards.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * @param {object} o { heroId, onClose(changedSchemeFor: Set) }
 */
export function showUpgrades({ heroId, onClose }) {
  let cur = HEROES[heroId] ? heroId : ROSTER[0].id;
  const schemeChanged = new Set();
  const el = html(`
    <div class="screen upgrades">
      <div class="panel up-panel">
        <div class="up-head">
          <h2 class="comic-title">Upgrades</h2>
          <div class="up-stat lv">LEVEL <b></b></div>
          <div class="up-xp"><i></i></div>
          <div class="up-stat pts">POINTS <b></b></div>
          <div class="up-stat shards">SHARDS <b></b></div>
          <button class="btn up-close" data-a="close">Done</button>
        </div>
        <div class="up-heroes"></div>
        <div class="up-body scroll"></div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const heroesEl = el.querySelector('.up-heroes');
  const body = el.querySelector('.up-body');

  for (const def of ROSTER) {
    const b = html(`<button class="up-hero" data-id="${def.id}" style="--hc:${def.color}">${esc(def.name)}</button>`);
    onPress(b, () => {
      cur = def.id;
      render();
    });
    heroesEl.appendChild(b);
  }

  function head() {
    el.querySelector('.lv b').textContent = String(progress.level);
    el.querySelector('.pts b').textContent = String(progress.points);
    el.querySelector('.shards b').textContent = `${progress.shardBank} \u00b7 ${progress.shards.size}/${SHARD_COUNT} found`;
    el.querySelector('.up-xp i').style.width = Math.round(progress.levelFrac * 100) + '%';
    el.querySelector('.up-xp').title = progress.level >= LEVEL_CAP ? 'Max level' : `${progress.into} / ${xpForLevel(progress.level)} XP`;
  }

  function render() {
    head();
    for (const b of heroesEl.children) b.classList.toggle('sel', b.dataset.id === cur);
    const def = HEROES[cur];
    const tree = branchesFor(cur).map((k) => {
      const B = BRANCHES[k];
      const t = progress.tier(cur, k);
      const cost = progress.nextCost(cur, k);
      const next = t < 3 ? B.desc(B.vals[t]) : 'Maxed out!';
      const now = t > 0 ? B.desc(B.vals[t - 1]) : 'Not upgraded yet';
      return `<div class="up-branch" data-b="${k}">
        <h3><span>${B.icon}</span>${esc(B.name)}</h3>
        <div class="up-tiers">${[0, 1, 2].map((i) => `<i class="${i < t ? 'on' : ''}"></i>`).join('')}</div>
        <div class="up-desc">Now: ${esc(now)}<br>${t < 3 ? 'Next: ' + esc(next) : ''}</div>
        <button class="btn up-buy" data-b="${k}" ${!cost || cost > progress.points ? 'disabled' : ''}>${cost ? `UPGRADE (${cost} pt${cost > 1 ? 's' : ''})` : 'MAX'}</button>
      </div>`;
    }).join('');
    const cur3 = progress.schemeOf(cur);
    const sw = schemeList(def).map((s, i) => {
      const un = progress.schemeUnlocked(cur, i);
      return `<button class="up-sw ${i === cur3 ? 'sel' : ''} ${un ? '' : 'locked'}" data-i="${i}">
        <span class="dot" style="background:${s.swatch}"></span>
        <span>${esc(s.name)}<small>${i === cur3 ? 'Wearing' : un ? 'Tap to wear' : `\ud83d\udd12 ${SCHEME_COST} data shards`}</small></span>
      </button>`;
    }).join('');
    body.innerHTML = `
      <div class="up-tree">${tree}</div>
      <div class="up-colours"><h3>${esc(def.name)}'s colours</h3>${sw}</div>
      <div class="up-note">Earn XP from events, missions, knockouts and data shards. Every level gives 2 upgrade points. Find data shards around the city to unlock colours.</div>`;
    for (const b of body.querySelectorAll('.up-buy')) {
      onPress(b, () => {
        if (progress.buy(cur, b.dataset.b)) {
          toast(`${def.name}: ${BRANCHES[b.dataset.b].name} upgraded!`);
          render();
        } else if (!progress.nextCost(cur, b.dataset.b)) toast('Already maxed out');
        else toast('Not enough points. Level up to earn more!');
      });
    }
    for (const b of body.querySelectorAll('.up-sw')) {
      onPress(b, () => {
        const i = +b.dataset.i;
        if (!progress.schemeUnlocked(cur, i)) {
          if (progress.unlockScheme(cur, i)) toast('New colours unlocked!');
          else {
            toast(`You need ${SCHEME_COST} data shards. Find them around the city!`);
            return;
          }
        }
        if (progress.setScheme(cur, i)) schemeChanged.add(cur);
        render();
      });
    }
  }

  onPress(el.querySelector('[data-a=close]'), () => {
    el.remove();
    onClose?.(schemeChanged);
  });
  render();
  return el;
}
