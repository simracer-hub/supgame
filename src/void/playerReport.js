// Scanning other players. The parts everyone can read on the hero cards come from this
// device; the live ones (health, cooldowns, charge) are asked of the scanned player while
// the report is open (netGame.js: 'scan' and 'scanr'). Nobody's real details are involved:
// a report shows the nickname they chose, through the word filter like everything else.
//
// Another Eclipse answers with nothing at all, so nothing about them can leak.
import { CARDS } from '../heroes/cards.js';
import { ICONS } from '../input/icons.js';
import { VEX_SPECIALS } from '../heroes/roster/vexmor.js';
import { HEROES } from '../heroes/registry.js';
import { MODE_FLY } from '../heroes/controller.js';
import { progress } from '../game/progress.js';
import { sfx } from '../audio/audio.js';
import { HERO_NOTES, opinion } from './analysis.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ASK = 0.5; // seconds between questions while the report is open

/** What a scanned player can be in the middle of (sent as a list of these numbers). */
const EFFECTS = ['Invisible', 'Shield up', 'Rolling', 'Surfing', 'Rewinding', 'Flying', 'Overheated', 'Stunned', 'Knocked out', 'Protected'];

/** My own live numbers, for whoever is scanning me. */
export function liveOf(s) {
  const h = s.hero, st = h.state;
  if (h.def.id === 'eclipse') return { r: 1 };
  if (h.rig.cloaked) return { no: 1 };
  const fx = [];
  const add = (on, i) => { if (on) fx.push(i); };
  add(st.shield, 1); add(st.rolling, 2); add(st.surfing, 3); add(st.rewinding, 4); add(s.ctrl.mode === MODE_FLY, 5);
  add(h.stun > 0 && h.def.id === 'helion', 6); add(h.stun > 0 && h.def.id !== 'helion', 7); add(h.ko > 0, 8); add(h.invuln > 0.3, 9);
  return {
    hp: Math.max(0, Math.round(h.hp)), mx: Math.round(h.maxHp), sp: Math.round(Math.max(0, h.cd.special) * 10) / 10,
    u: Math.round(Math.min(1, h.ult || 0) * 100), lv: progress.level, fx,
    ht: h.def.id === 'helion' ? Math.round((h.meter?.value || 0) * 100) : -1, vs: h.def.id === 'vexmor' ? st.special | 0 : -1,
  };
}

const int = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+v) || 0));
/** An answer from another device: keep only what it should hold. */
export function cleanLive(m) {
  if (m.r) return { r: 1 };
  if (m.no) return { no: 1 };
  return {
    hp: int(m.hp, 0, 99999), mx: int(m.mx, 1, 99999), sp: Math.min(99, Math.max(0, +m.sp || 0)), u: int(m.u, 0, 100), lv: int(m.lv, 1, 99),
    fx: (Array.isArray(m.fx) ? m.fx : []).slice(0, EFFECTS.length).map((v) => v | 0).filter((v) => EFFECTS[v]), ht: int(m.ht, -1, 100), vs: int(m.vs, -1, 6),
  };
}

function liveHtml(v) {
  if (!v) return '<p>Reading\u2026</p>';
  const bar = (name, f, text) => `<div class="pr-lv"><span>${name}</span><i><u style="transform:scaleX(${Math.min(1, f).toFixed(2)})"></u></i><b>${text}</b></div>`;
  return bar('Health', v.hp / v.mx, `${v.hp} / ${v.mx}`) +
    bar('Special', v.sp > 0 ? 0.15 : 1, v.sp > 0 ? v.sp.toFixed(1) + ' s' : 'READY') +
    bar('Ultimate', v.u / 100, v.u >= 100 ? 'READY' : v.u + '%') +
    (v.ht >= 0 ? bar('Heat', v.ht / 100, v.ht + '%') : '') +
    `<p>Level ${v.lv}${v.vs >= 0 ? ' \u00b7 loaded: ' + VEX_SPECIALS[v.vs] : ''}</p><p class="pr-fx">${v.fx.length ? v.fx.map((i) => EFFECTS[i]).join(' \u00b7 ') : 'No active effects'}</p>`;
}

const BAR = '<s></s>';
function playerHtml(r) {
  const head = `<div class="sr-head"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></div>`;
  const tip = `<div class="sr-tip"><i class="vs-core"></i><p>${esc(r.tip)}</p></div>`;
  if (r.player.redacted) {
    return `${head}<div class="sr-cols pr-red">${['HERO PROFILE', 'CAPABILITIES', 'STATS', 'LIVE STATUS'].map((h) => `<div class="sr-b"><h4>${h}</h4><p>${BAR.repeat(3)}</p></div>`).join('')}</div>${tip}`;
  }
  const C = CARDS[r.hero], N = HERO_NOTES[r.hero];
  const abs = C.abilities.map(([icon, name]) => `<span class="pr-ab">${ICONS[icon] || ICONS.special}<em>${esc(name)}</em></span>`).join('');
  const more = r.hero === 'vexmor' ? `<p class="pr-more">${VEX_SPECIALS.map((n) => n[0] + n.slice(1).toLowerCase()).join(', ')}</p>` : '';
  return `${head}<div class="sr-cols pr-cols">
    <div class="sr-b pr-live"><h4>LIVE STATUS</h4><div data-live>${liveHtml(r.live)}</div></div>
    <div class="sr-b pr-cap"><h4>CAPABILITIES</h4><div class="pr-abs">${abs}</div>${more}</div>
    <div class="sr-b pr-about"><h4>HERO PROFILE</h4><p>Created by ${esc(HEROES[r.hero].player)}</p><p>${esc(N.look)}</p><p>${esc(N.story)}</p></div>
    <div class="sr-b pr-stats"><h4>STATS</h4>${['Health', 'Speed', 'Power', 'Traversal'].map((n) => `<div class="pr-st"><span>${n}</span><i><u style="transform:scaleX(${C.stats[n.toLowerCase()] / 10})"></u></i><b>${C.stats[n.toLowerCase()]}</b></div>`).join('')}</div>
    </div>${tip}`;
}

export class PlayerScans {
  constructor(ai) {
    this.ai = ai;
    this.s = ai.s;
    this.known = new Map(); // slot -> true: scanned this match (their tag stays up)
    this.live = new Map(); // slot -> last answer
    this.met = new Set(); // slots of teammates VOID has greeted
    this.askT = 0;
    this.open = null; // the report on screen
    this.net = null;
    this.warned = null;
  }

  /** Is this a mode where players can be scanned at all? (Not where hiding is the game.) */
  get active() {
    const n = this.s.net;
    return !!n && n.settings.mode !== 'hns' && n.settings.mode !== 'sab';
  }

  get allowed() {
    return this.active && this.s.net.settings.allowScan !== false;
  }

  /** A stand-in to aim at: the same shape as an enemy, whoever can or can't be hit. */
  _body(rp) {
    return rp.scanBody || (rp.scanBody = {
      rp, uid: 'p' + rp.slot + rp.heroId, position: rp.ctrl.pos, height: rp.eyeHeight + 0.2, lockHeight: rp.eyeHeight * 0.75, radius: 0.55,
      get alive() { return rp.has && !rp.hidden; }, get unseen() { return !!rp.rig.cloaked; },
    });
  }

  each(f) {
    if (!this.active) return;
    for (const p of this.s.net.players) if (p?.rp?.has && !p.rp.hidden && !p.rp.rig.cloaked) f(this._body(p.rp));
  }

  isPlayer(t) { return !!t.rp; }
  keyOf(t) { return t.rp ? `p:${t.rp.slot}:${t.rp.heroId}` : ''; }

  may(t) {
    if (!this.allowed) { this.ai.hear('scanOff'); return false; }
    if (t.unseen) { this.ai.hear('scanHidden'); return false; }
    return true;
  }

  /** The beam starts: tell them, and ask for their numbers. */
  begin(t) {
    this.live.delete(t.rp.slot);
    this.s.net.scanAsk(t.rp.slot, true);
  }

  friend(rp) {
    const n = this.s.net;
    return n.coop || (n.pvp && n.settings.pvpType === 'team' && rp.team === n.players[n.mySlot]?.team);
  }

  report(t) {
    const rp = t.rp, v = this.live.get(rp.slot);
    if (v?.no || t.unseen) { this.ai.hear('scanHidden'); return null; }
    const red = rp.heroId === 'eclipse' || !!v?.r;
    const name = this.s.net.shown(rp.name), hero = rp.def.name, tip = opinion(red ? 'eclipse' : rp.heroId, this.friend(rp));
    this.known.set(rp.slot, true);
    const r = {
      key: this.keyOf(t), cls: 'player', name, hero: rp.heroId, slot: rp.slot, sub: red ? 'Eclipse \u00b7 file sealed' : hero, tip,
      say: red ? tip : `${name}, as ${hero}. ${tip}`, live: v || null, player: { html: playerHtml, redacted: red },
    };
    this.open = r;
    this.askT = ASK;
    return r;
  }

  /** An answer came in. */
  answer(slot, m) {
    const v = cleanLive(m);
    this.live.set(slot, v);
    const P = this.ai.scanner?.panel, r = P?.report;
    if (!P?.open || !r?.player || r.slot !== slot) return;
    if (v.no) { P.close(); return; } // they've just vanished
    if (v.r || r.player.redacted) return;
    r.live = v;
    const el = P.inner.querySelector('[data-live]');
    if (el) el.innerHTML = liveHtml(v);
  }

  /** Every frame (as Eclipse). */
  update(dt) {
    const n = this.s.net;
    if (n !== this.net) { // a new match (or back on his own): nobody is known yet
      this.net = n;
      this.known.clear();
      this.met.clear();
      this.live.clear();
      for (const k of this.ai.scanned.keys()) if (k.startsWith('p:')) this.ai.scanned.delete(k);
    }
    if (!n) return;
    const on = this.allowed;
    for (const p of n.players) {
      const rp = p?.rp;
      if (!rp) continue;
      rp.scanned = on && this.known.has(p.slot);
      // teammates: say hello when they appear, and speak up when one is knocked out
      if (!n.coop || !rp.has) continue;
      if (!this.met.has(p.slot)) { this.met.add(p.slot); this.ai.hear('friend', n.shown(p.name)); }
      if (!!rp.ko !== !!rp.wasDown) {
        rp.wasDown = !!rp.ko;
        if (rp.ko) this.ai.hear('friendDown', n.shown(p.name));
      }
    }
    const P = this.ai.scanner.panel, r = P.report;
    if (!P.open || !r?.player) return;
    const rp = n.players[r.slot]?.rp;
    if (!on || !rp || rp.heroId !== r.hero) { P.close(); return; }
    if (r.player.redacted) return;
    this.askT -= dt;
    if (this.askT <= 0) {
      this.askT = ASK;
      n.scanAsk(r.slot, false);
    }
  }

  /** Not Eclipse any more: the tags go back to normal. */
  stop() {
    if (this.s.net) for (const p of this.s.net.players) if (p?.rp) p.rp.scanned = false;
    this.net = null;
  }
}

/** Someone is scanning me: a small warning (against opponents only). */
export function scanWarning(hudEl) {
  let el = hudEl.querySelector('.scan-warn');
  if (!el) {
    el = document.createElement('div');
    el.className = 'scan-warn';
    el.textContent = 'BEING SCANNED';
    hudEl.appendChild(el);
  }
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
  sfx('scan', undefined, undefined, undefined, 0.3);
}
