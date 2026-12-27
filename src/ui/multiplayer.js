// Multiplayer screens: "are you sure?", host settings, join keypad, lobby, and the
// in-game extras (party list, connection light, chat + quick chat, scoreboard, PvP
// clock, revive banner, winner screen). Nothing connects until HOST or JOIN is pressed.
import { html, uiRoot, onPress, onTap, toast, confirmBox } from './dom.js';
import { NetGame, ARENAS, QUICK, TEAM_COLORS, DEFAULT_SETTINGS, MAX_PLAYERS } from '../net/netGame.js';
import { cleanName } from '../net/filter.js';
import { HEROES } from '../heroes/registry.js';
import { progress } from '../game/progress.js';
import { on } from '../core/events.js';
import { ZONES, MODE_NAMES } from '../net/modes.js';
import { COURSES } from '../net/arcade.js';
import { track, feats } from '../game/feats.js';

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NAME_KEY = 'nvp.nick';
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

/**
 * Entry point (title screen or pause menu).
 * app: { session, openSelect({initial, onBack, onSelect}), startNet(net, heroId), stopNet(), goTitle(), lastHero() }
 */
/**
 * Going online with an old copy of the game (left open since before an update) means not
 * seeing what friends see. If the website has a newer one, load it first (once).
 */
async function freshen() {
  if (!import.meta.env.PROD || new URLSearchParams(location.search).has('nosw')) return;
  try {
    const mine = document.querySelector('script[type=module][src*="index-"]')?.getAttribute('src')?.split('/').pop();
    if (!mine) return;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const page = await (await fetch('./', { cache: 'no-store', signal: ctl.signal })).text();
    clearTimeout(t);
    const live = /index-[\w-]+\.js/.exec(page)?.[0];
    if (!live || live === mine || sessionStorage.getItem('nvp.fresh') === live) return;
    sessionStorage.setItem('nvp.fresh', live);
    toast('New version of the game: updating\u2026', 4000);
    setTimeout(() => location.reload(), 700);
  } catch { /* offline or slow: carry on */ }
}

export function openMultiplayer(app) {
  freshen();
  const el = html(`
    <div class="screen mp-screen">
      <div class="panel mp-panel mp-confirm">
        <h2 class="comic-title">Play online with friends?</h2>
        <p>Multiplayer connects to the internet so up to 15 players (iPads, phones or tablets) can play together with a room code. Your single-player game stays safe on this device.</p>
        <div class="mp-row"><button class="btn" data-a="yes">Yes, play online</button><button class="btn small" data-a="no">No, go back</button></div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=no]'), () => { el.remove(); app.goTitle(); });
  onPress(el.querySelector('[data-a=yes]'), () => { el.remove(); chooseHostJoin(app); });
}

function chooseHostJoin(app) {
  const el = html(`
    <div class="screen mp-screen">
      <div class="panel mp-panel">
        <h2 class="comic-title">Multiplayer</h2>
        <div class="mp-big">
          <button class="btn big" data-a="host">Host game<small>Make a room and share the code</small></button>
          <button class="btn big" data-a="join">Join game<small>Type a friend\u2019s room code</small></button>
        </div>
        <button class="btn small" data-a="back">Back</button>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=back]'), () => { el.remove(); app.goTitle(); });
  onPress(el.querySelector('[data-a=host]'), () => { el.remove(); hostSettings(app); });
  onPress(el.querySelector('[data-a=join]'), () => { el.remove(); joinKeypad(app); });
}

// ------------------------------------------------------------------ host settings
const MODES = [['coop', 'Free roam'], ['pvp', 'PvP arena'], ['hns', 'Hide & seek'], ['sab', 'Saboteur'], ['race', 'City race'], ['koth', 'King of the hill'], ['crown', 'Crown chase']];
const MODE_HELP = {
  race: 'A street race on foot. Everyone has the same top speed, so it\u2019s all about corners, dodges and well-timed shoves!',
  koth: 'Stand in the glowing circle on your own to score. Shove everyone else out! The hill keeps moving. First to 60 points wins.',
  crown: 'Grab the golden crown and keep it as long as you can. Hit whoever is wearing it to steal it. First to 60 points wins.',
  coop: 'Explore the whole city together, fight crime and do events. No rules!',
  pvp: 'Battle each other in an arena. Most knockouts wins.',
  hns: 'One seeker counts to 30 while everyone hides. Hit a hider to find them; found hiders become seekers. Hiders win if anyone is still hidden at the end.',
  sab: 'A secret saboteur hides among the heroes (4+ players). Heroes do tasks; the saboteur takes heroes down. Report what you find, talk in chat and vote them out!',
};
const seg = (key, opts) => `<div class="set-seg" data-k="${key}">${opts.map(([v, t]) => `<button data-val="${v}">${t}</button>`).join('')}</div>`;

function hostSettings(app) {
  const st = { ...DEFAULT_SETTINGS };
  const el = html(`
    <div class="screen mp-screen">
      <div class="panel set-panel mp-host">
        <div class="set-head"><h2 class="comic-title">Host a game</h2><button class="btn set-done" data-a="create">Create room</button></div>
        <div class="set-body scroll">
          <div class="set-row"><label>Game mode</label>${seg('mode', MODES)}</div>
          <div class="set-row mode-help"></div>
          <div class="set-row"><label>Max players</label>${seg('max', [2, 3, 4, 6, 8, 10, 12, 15].map((n) => [n, n]))}</div>
          <div class="set-row"><label>Allow Eclipse</label><button class="set-tog" data-k="allowEclipse"><i></i></button></div>
          <div class="set-row"><label>Allow VOID scanning (Eclipse can scan players)</label><button class="set-tog" data-k="allowScan"><i></i></button></div>
          <div class="set-row" data-m="hns sab koth crown"><label>Play zone</label>${seg('zone', Object.entries(ZONES).map(([k, z]) => [k, z.name]))}</div>
          <div class="set-row" data-m="sab"><label>Tasks per hero</label>${seg('tasks', [[3, 3], [4, 4], [6, 6]])}</div>
          <div class="set-row" data-m="race"><label>Course</label>${seg('course', Object.entries(COURSES))}</div>
          <div class="set-row" data-m="race"><label>Laps</label>${seg('laps', [[1, 1], [2, 2], [3, 3]])}</div>
          <div class="set-row" data-m="coop"><label>Friendly fire (teammates can hit each other)</label><button class="set-tog" data-k="ff"><i></i></button></div>
          <div class="set-row" data-m="pvp"><label>Arena</label>${seg('arena', Object.entries(ARENAS).map(([k, a]) => [k, a.name.replace(/ (container yard|rooftops|funfair|factory)$/, '')]))}</div>
          <div class="set-row" data-m="pvp"><label>Battle</label>${seg('pvpType', [['ffa', 'Free-for-all'], ['team', 'Two teams']])}</div>
          <div class="set-row" data-m="pvp"><label>Knockouts to win</label>${seg('koTarget', [[5, 5], [10, 10], [15, 15], [20, 20]])}</div>
          <div class="set-row" data-m="pvp hns race koth crown"><label>Time limit</label>${seg('timeLimit', [[3, '3 min'], [5, '5 min'], [8, '8 min']])}</div>
          <div class="set-row" data-m="coop hns sab race koth crown"><label>Day and night</label>${seg('dayNight', [['cycle', 'Cycle'], ['day', 'Always day'], ['night', 'Always night']])}</div>
          <div class="set-row"><label>Text chat (quick chat is always on)</label><button class="set-tog" data-k="chat"><i></i></button></div>
          <div class="set-row"><label></label><button class="btn small" data-a="back">Back</button></div>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const refresh = () => {
    for (const s of el.querySelectorAll('.set-seg')) for (const b of s.children) b.classList.toggle('sel', String(st[s.dataset.k]) === b.dataset.val);
    for (const t of el.querySelectorAll('.set-tog')) t.classList.toggle('on', !!st[t.dataset.k]);
    for (const r of el.querySelectorAll('[data-m]')) r.style.display = r.dataset.m.split(' ').includes(st.mode) ? '' : 'none';
    el.querySelector('.mode-help').textContent = MODE_HELP[st.mode];
  };
  for (const s of el.querySelectorAll('.set-seg')) {
    for (const b of s.children) {
      onTap(b, () => {
        const k = s.dataset.k;
        const v = b.dataset.val;
        st[k] = ['max', 'koTarget', 'timeLimit', 'tasks', 'laps'].includes(k) ? +v : v;
        if (k === 'mode') st.allowEclipse = v === 'coop'; // default: on in free roam, off in the competitive games
        refresh();
      });
    }
  }
  for (const t of el.querySelectorAll('.set-tog')) onTap(t, () => { st[t.dataset.k] = !st[t.dataset.k]; refresh(); });
  onPress(el.querySelector('[data-a=back]'), () => { el.remove(); chooseHostJoin(app); });
  onPress(el.querySelector('[data-a=create]'), async () => {
    el.remove();
    const wait = connecting('Making your room\u2026');
    const me = myInfo(app);
    const net = new NetGame('host', {});
    try {
      await net.host(st, me);
    } catch (e) {
      wait.remove();
      net.close();
      return failed(app, e.message, () => hostSettings(app));
    }
    wait.remove();
    lobby(app, net);
  });
  refresh();
}

// ------------------------------------------------------------------ host: settings during a game
function gameSettings(net, back) {
  const st = { ...net.settings };
  const el = html(`
    <div class="screen mp-screen mp-gset">
      <div class="panel set-panel mp-host">
        <div class="set-head"><h2 class="comic-title">Game settings</h2><button class="btn set-done" data-a="done">Done</button></div>
        <div class="set-body scroll">
          <div class="set-row gs-head"><label>Changes straight away</label></div>
          <div class="set-row"><label>Allow Eclipse (off turns anyone playing him into Glizzy Gobbler)</label><button class="set-tog" data-k="allowEclipse"><i></i></button></div>
          <div class="set-row"><label>Allow VOID scanning (Eclipse can scan players)</label><button class="set-tog" data-k="allowScan"><i></i></button></div>
          <div class="set-row" data-m="coop" data-now="1"><label>Friendly fire</label><button class="set-tog" data-k="ff"><i></i></button></div>
          <div class="set-row" data-m="pvp" data-now="1"><label>Knockouts to win</label>${seg('koTarget', [[5, 5], [10, 10], [15, 15], [20, 20]])}</div>
          <div class="set-row" data-m="pvp hns race koth crown" data-now="1"><label>Time limit (changes the clock now)</label>${seg('timeLimit', [[3, '3 min'], [5, '5 min'], [8, '8 min']])}</div>
          <div class="set-row" data-m="coop hns sab race koth crown" data-now="1"><label>Day and night</label>${seg('dayNight', [['cycle', 'Cycle'], ['day', 'Always day'], ['night', 'Always night']])}</div>
          <div class="set-row"><label>Text chat</label><button class="set-tog" data-k="chat"><i></i></button></div>
          <div class="set-row gs-head"><label>Restarts the game for everyone</label></div>
          <div class="set-row"><label>Game mode</label>${seg('mode', MODES)}</div>
          <div class="set-row mode-help"></div>
          <div class="set-row" data-m="pvp"><label>Arena</label>${seg('arena', Object.entries(ARENAS).map(([k, a]) => [k, a.name.replace(/ (container yard|rooftops|funfair|factory)$/, '')]))}</div>
          <div class="set-row" data-m="pvp"><label>Battle</label>${seg('pvpType', [['ffa', 'Free-for-all'], ['team', 'Two teams']])}</div>
          <div class="set-row" data-m="hns sab koth crown"><label>Play zone</label>${seg('zone', Object.entries(ZONES).map(([k, z]) => [k, z.name]))}</div>
          <div class="set-row" data-m="sab"><label>Tasks per hero</label>${seg('tasks', [[3, 3], [4, 4], [6, 6]])}</div>
          <div class="set-row" data-m="race"><label>Course</label>${seg('course', Object.entries(COURSES))}</div>
          <div class="set-row" data-m="race"><label>Laps</label>${seg('laps', [[1, 1], [2, 2], [3, 3]])}</div>
          <div class="set-row gs-note"></div>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const restart = () => ['mode', 'arena', 'pvpType', 'zone', 'tasks', 'course', 'laps'].some((k) => st[k] !== net.settings[k]);
  const refresh = () => {
    for (const sg of el.querySelectorAll('.set-seg')) for (const b of sg.children) b.classList.toggle('sel', String(st[sg.dataset.k]) === b.dataset.val);
    for (const t of el.querySelectorAll('.set-tog')) t.classList.toggle('on', !!st[t.dataset.k]);
    // instant settings follow the mode being played; the restart ones follow the mode picked
    for (const r of el.querySelectorAll('[data-m]')) r.style.display = r.dataset.m.split(' ').includes(r.dataset.now ? net.settings.mode : st.mode) ? '' : 'none';
    el.querySelector('.mode-help').textContent = MODE_HELP[st.mode];
    el.querySelector('.set-done').textContent = restart() ? 'Restart game' : 'Done';
    el.querySelector('.gs-note').textContent = restart() ? `Tapping RESTART GAME ends this round and starts ${MODE_NAMES[st.mode]} straight away, with everyone.` : '';
  };
  for (const sg of el.querySelectorAll('.set-seg')) {
    for (const b of sg.children) {
      onTap(b, () => {
        const k = sg.dataset.k;
        st[k] = ['koTarget', 'timeLimit', 'tasks', 'laps'].includes(k) ? +b.dataset.val : b.dataset.val;
        refresh();
      });
    }
  }
  for (const t of el.querySelectorAll('.set-tog')) onTap(t, () => { st[t.dataset.k] = !st[t.dataset.k]; refresh(); });
  onPress(el.querySelector('[data-a=done]'), () => {
    if (!restart()) {
      el.remove();
      net.changeInGame(st);
      back?.();
      return;
    }
    const need = st.mode === 'sab' ? 4 : 2;
    if (net.list().length < need) return toast(`${MODE_NAMES[st.mode]} needs at least ${need} players.`);
    confirmBox('Restart the game?', `Everyone starts a new round of ${MODE_NAMES[st.mode]} now.`, 'Restart', 'Not yet', () => {
      el.remove();
      net.changeInGame(st);
    }, () => {});
  });
  refresh();
}

function myInfo(app) {
  const hero = app.lastHero();
  return { name: store.get(NAME_KEY, '') || 'Hero', hero, scheme: progress.lookOf(hero) };
}

function connecting(text) {
  const el = html(`<div class="screen mp-screen"><div class="panel mp-panel mp-wait"><div class="mp-spin"></div><h3></h3></div></div>`);
  el.querySelector('h3').textContent = text;
  uiRoot().appendChild(el);
  return el;
}

function failed(app, msg, retry) {
  confirmBox('Couldn\u2019t connect', msg, 'Try again', 'Back to title', () => retry(), () => app.goTitle());
}

// ------------------------------------------------------------------ join keypad
function joinKeypad(app) {
  let code = '';
  const el = html(`
    <div class="screen mp-screen">
      <div class="panel mp-panel mp-join">
        <h2 class="comic-title">Join a game</h2>
        <p>Type the 5-number room code from the host\u2019s screen.</p>
        <div class="mp-code">${'<b></b>'.repeat(5)}</div>
        <div class="mp-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}<button data-k="del">\u232b</button><button data-k="0">0</button><button data-k="go" class="go">JOIN</button></div>
        <button class="btn small" data-a="back">Back</button>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const boxes = el.querySelectorAll('.mp-code b');
  const draw = () => {
    boxes.forEach((b, i) => { b.textContent = code[i] || ''; b.classList.toggle('cur', i === code.length); });
    el.querySelector('[data-k=go]').classList.toggle('ready', code.length === 5);
  };
  const go = async () => {
    if (code.length !== 5) return;
    el.remove();
    const wait = connecting(`Joining room ${code}\u2026`);
    const net = new NetGame('client', {});
    try {
      await net.join(code, myInfo(app));
    } catch (e) {
      wait.remove();
      net.close();
      return failed(app, e.message, () => joinKeypad(app));
    }
    wait.remove();
    lobby(app, net);
  };
  for (const b of el.querySelectorAll('.mp-keys button')) {
    onPress(b, () => {
      const k = b.dataset.k;
      if (k === 'del') code = code.slice(0, -1);
      else if (k === 'go') return go();
      else if (code.length < 5) code += k;
      draw();
      if (code.length === 5) el.querySelector('[data-k=go]').classList.add('pulse');
    });
  }
  const onKey = (e) => {
    if (!el.isConnected) return window.removeEventListener('keydown', onKey);
    if (/^[0-9]$/.test(e.key) && code.length < 5) code += e.key;
    else if (e.key === 'Backspace') code = code.slice(0, -1);
    else if (e.key === 'Enter') return go();
    else return;
    e.stopPropagation();
    draw();
  };
  window.addEventListener('keydown', onKey);
  onPress(el.querySelector('[data-a=back]'), () => { el.remove(); chooseHostJoin(app); });
  draw();
}

// ------------------------------------------------------------------ lobby
function lobby(app, net) {
  if (window.__nvp) window.__nvp.mpNet = net; // debug / tests
  let el = null;
  let gone = false;
  const leave = (msg) => {
    if (gone) return;
    gone = true;
    closeMsgs?.();
    el?.remove();
    net.leave();
    app.goTitle();
    if (msg) toast(msg, 4000);
  };
  const st = () => net.settings;
  const summary = () => {
    const s = st();
    if (s.mode === 'hns') return `Hide & seek \u00b7 ${ZONES[s.zone]?.name} \u00b7 ${s.timeLimit} min${s.allowEclipse ? '' : ' \u00b7 no Eclipse'}`;
    if (s.mode === 'sab') return `Saboteur \u00b7 ${ZONES[s.zone]?.name} \u00b7 ${s.tasks} tasks each \u00b7 needs 4+ players${s.allowEclipse ? '' : ' \u00b7 no Eclipse'}`;
    if (s.mode === 'race') return `City race \u00b7 ${COURSES[s.course]} \u00b7 ${s.laps} lap${s.laps > 1 ? 's' : ''}${s.allowEclipse ? '' : ' \u00b7 no Eclipse'}`;
    if (s.mode === 'koth' || s.mode === 'crown') return `${MODE_NAMES[s.mode]} \u00b7 ${ZONES[s.zone]?.name} \u00b7 ${s.timeLimit} min${s.allowEclipse ? '' : ' \u00b7 no Eclipse'}`;
    if (s.mode === 'coop') return `Free roam (co-op) \u00b7 up to ${s.max} players${s.allowEclipse ? '' : ' \u00b7 no Eclipse'}${s.ff ? ' \u00b7 friendly fire' : ''}`;
    return `PvP \u00b7 ${ARENAS[s.arena]?.name} \u00b7 ${s.pvpType === 'team' ? 'two teams' : 'free-for-all'} \u00b7 first to ${s.koTarget} KOs or ${s.timeLimit} min${s.allowEclipse ? '' : ' \u00b7 no Eclipse'}`;
  };
  const build = () => {
    el?.remove();
    const me = net.players[net.mySlot];
    el = html(`
      <div class="screen mp-screen mp-lobby-screen">
        <div class="panel mp-lobby">
          <div class="lb-head">
            <div><div class="lb-room">ROOM <b>${esc(net.code)}</b></div><div class="lb-sum"></div></div>
            <button class="btn small" data-a="leave">${net.isHost ? 'Close room' : 'Leave'}</button>
          </div>
          <p class="lb-tell">${net.isHost ? 'Tell your friends this code. They tap MULTIPLAYER \u203a JOIN GAME and type it in.' : 'Waiting for the host to start\u2026'}</p>
          <div class="lb-cards"></div>
          <div class="lb-chat"></div>
          <div class="lb-me">
            <label>Your name <input class="lb-name" maxlength="12" autocomplete="off" autocapitalize="words" spellcheck="false"></label>
            <button class="btn small" data-a="hero">Choose hero</button>
            <button class="btn small" data-a="team" style="display:none">Switch team</button>
            <button class="btn small lb-msgs" data-a="msgs">\ud83d\udcac Messages</button>
            ${net.isHost ? '<button class="btn" data-a="start">START</button>' : '<button class="btn" data-a="ready">I\u2019m ready</button>'}
          </div>
        </div>
      </div>`);
    uiRoot().appendChild(el);
    const name = el.querySelector('.lb-name');
    name.value = me?.name || '';
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.addEventListener('change', () => {
      const n = cleanName(name.value, me?.name || 'Hero');
      name.value = n;
      store.set(NAME_KEY, n);
      net.setMe({ name: n });
    });
    onPress(el.querySelector('[data-a=leave]'), () => {
      if (net.isHost) confirmBox('Close the room?', 'Everyone in the lobby will be sent back.', 'Close room', 'Stay', () => leave());
      else leave();
    });
    onPress(el.querySelector('[data-a=hero]'), () => {
      el.style.display = 'none';
      app.openSelect({
        initial: me?.hero,
        canPick: (id) => {
          if (id === 'eclipse' && !st().allowEclipse) {
            toast('The host has switched Eclipse off for this game.');
            return false;
          }
          return true;
        },
        onBack: () => { el.style.display = ''; },
        onSelect: (id) => {
          el.style.display = '';
          net.setMe({ hero: id, scheme: progress.lookOf(id) });
        },
      });
    });
    onPress(el.querySelector('[data-a=team]'), () => net.setMe({ team: me?.team ? 0 : 1 }));
    onPress(el.querySelector('[data-a=msgs]'), () => { closeMsgs = messagesPanel(net, false); });
    onTap(el.querySelector('.lb-chat'), () => { closeMsgs = messagesPanel(net, false); });
    net.ui.chat = drawChat;
    net.ui.unread = drawChat;
    net.ui.chatDel = drawChat;
    const rb = el.querySelector('[data-a=ready]');
    if (rb) onPress(rb, () => net.setMe({ ready: !net.players[net.mySlot]?.ready }));
    const sb = el.querySelector('[data-a=start]');
    if (sb) {
      onPress(sb, () => {
        if (!net.canStart()) {
          const n = net.list().length, need = net.minPlayers;
          toast(n < need ? (need > 2 ? `${MODE_NAMES[st().mode]} needs at least ${need} players.` : 'Waiting for at least one friend to join.') : 'Waiting for everyone to tap I\u2019M READY.');
          return;
        }
        net.startGame();
      });
    }
    refresh();
    drawChat();
  };
  let closeMsgs = null;
  // the last few messages under the player cards (tap to open Messages)
  const drawChat = () => {
    if (!el) return;
    const box = el.querySelector('.lb-chat');
    const last = net.history.slice(-3);
    box.textContent = '';
    box.style.display = last.length ? '' : 'none';
    for (const e of last) {
      const d = HEROES[e.hero] || HEROES.glizzy;
      const row = html(`<div class="lbc${e.to !== null ? ' priv' : ''}"><b style="color:${d.color}"></b> <span></span></div>`);
      row.querySelector('b').textContent = e.to === null ? `${e.mine ? 'You' : e.name}:` : e.mine ? `\ud83d\udd12 You \u2192 ${e.toName}:` : `\ud83d\udd12 ${e.name} (private):`;
      row.querySelector('span').textContent = net.shown(e.text);
      box.appendChild(row);
    }
    const b = el.querySelector('.lb-msgs');
    b.dataset.n = net.unread > 9 ? '9+' : net.unread || '';
  };
  const refresh = () => {
    if (!el) return;
    el.querySelector('.lb-sum').textContent = summary();
    const team = st().mode === 'pvp' && st().pvpType === 'team';
    el.querySelector('[data-a=team]').style.display = team ? '' : 'none';
    const cards = el.querySelector('.lb-cards');
    cards.textContent = '';
    cards.classList.toggle('many', st().max > 8); // up to 15 cards: smaller ones, 5 across
    for (let i = 0; i < st().max; i++) {
      const p = net.players[i];
      if (!p) {
        cards.appendChild(html('<div class="lb-card empty"><span>Waiting for a player\u2026</span></div>'));
        continue;
      }
      const d = HEROES[p.hero] || HEROES.glizzy;
      const c = html(`
        <div class="lb-card${p.slot === net.mySlot ? ' me' : ''}" style="--hc:${d.color}">
          <div class="lb-hero">${esc(d.name)}</div>
          <div class="lb-nick">${p.slot === 0 ? '\ud83d\udc51 ' : ''}${esc(p.name)}${p.slot === net.mySlot ? ' (you)' : ''}</div>
          <div class="lb-state">${p.slot === 0 ? 'Host' : p.ready ? '\u2714 Ready' : 'Choosing\u2026'}</div>
          ${team ? `<div class="lb-team" style="background:${TEAM_COLORS[p.team]}">${p.team ? 'BLUE' : 'RED'}</div>` : ''}
          ${net.isHost && p.slot !== 0 ? `<button class="lb-kick" data-s="${p.slot}">\u2715</button>` : ''}
        </div>`);
      c.classList.toggle('ready', !!p.ready || p.slot === 0);
      cards.appendChild(c);
    }
    for (const k of cards.querySelectorAll('.lb-kick')) {
      onPress(k, () => {
        const p = net.players[+k.dataset.s];
        if (p) confirmBox(`Remove ${p.name}?`, 'They will be sent back to the title screen.', 'Remove', 'Cancel', () => net.kick(p.slot));
      });
    }
    const me = net.players[net.mySlot];
    const rb = el.querySelector('[data-a=ready]');
    if (rb) {
      rb.textContent = me?.ready ? 'Not ready' : 'I\u2019m ready';
      rb.classList.toggle('on', !!me?.ready);
    }
    const sb = el.querySelector('[data-a=start]');
    if (sb) sb.classList.toggle('dim', !net.canStart());
  };

  if (net.otherBuild) toast('You and the host have different versions of the game. You should both close it and open it again, or you won\u2019t see the same things!', 12000);
  // ---- callbacks from the net game
  net.ui = {
    lobby: refresh,
    toast: (m, ms) => toast(m, ms),
    started: () => {
      closeMsgs?.();
      el?.remove();
      el = null;
      const me = net.players[net.mySlot];
      app.startNet(net, me?.hero || 'glizzy');
    },
    ended: (msg) => {
      if (gone) return;
      gone = true;
      closeMsgs?.();
      el?.remove();
      net.close();
      app.goTitle();
      confirmBox('Game over', msg, 'OK', 'Play again', () => {}, () => openMultiplayer(app));
    },
    backToLobby: () => {
      net.ui.unmount?.();
      net.ui.unmount = null;
      net.detach();
      app.stopNet();
      build();
    },
    // in game
    attached: (s) => mountGameUi(app, net, s, { backToLobby: () => { net.backToLobby(); net.ui.backToLobby(); }, leave }),
  };
  build();
}

// ------------------------------------------------------------------ in the game
function mountGameUi(app, net, s, actions) {
  const root = s.hud.el;
  const coop = net.coop;
  const ui = html(`
    <div class="mp-ui">
      <div class="mp-top">
        <button class="tb-btn mp-chatbtn" aria-label="Chat">\ud83d\udcac</button>
        <button class="tb-btn mp-scorebtn" aria-label="Scoreboard">\ud83c\udfc6</button>
        <div class="mp-conn"><i></i><span></span></div>
      </div>
      <div class="mp-party"></div>
      <div class="mp-log"></div>
      <div class="mp-pvp" style="display:none"></div>
      <div class="mp-recon" style="display:none">Reconnecting\u2026</div>
      <div class="mp-down" style="display:none"></div>
    </div>`);
  root.appendChild(ui);
  // chat + scoreboard buttons sit in the top bar, left of the view button
  const right = root.querySelector('.tb-right');
  const chatBtn = ui.querySelector('.mp-chatbtn'), scoreBtn = ui.querySelector('.mp-scorebtn');
  if (right) {
    right.prepend(scoreBtn);
    right.prepend(chatBtn);
  }
  const conn = ui.querySelector('.mp-conn');
  const party = ui.querySelector('.mp-party');
  const log = ui.querySelector('.mp-log');
  const pvpEl = ui.querySelector('.mp-pvp');
  const recon = ui.querySelector('.mp-recon');
  const down = ui.querySelector('.mp-down');
  onPress(chatBtn, () => messagesPanel(net, true));
  onPress(scoreBtn, () => scoreboard(net));
  const offScore = on('mp-scoreboard', () => scoreboard(net));
  const offGset = on('mp-game-settings', (back) => gameSettings(net, back));

  // ---- party list (rebuilt only when something it shows changes)
  let partyKey = '';
  const drawParty = () => {
    const l = net.list();
    let key = '';
    for (const p of l) {
      const hp = p.slot === net.mySlot ? s.hero.hp / s.hero.maxHp : p.rp ? p.rp.hpF : 1;
      const ko = p.slot === net.mySlot ? s.hero.ko > 0 : p.rp?.ko > 0;
      key += `${p.slot}${p.name}${p.hero}${Math.round(hp * 10)}${ko ? 1 : 0}${net.mode?.scoreOf?.(p.slot) ?? p.score}${p.team}${p.connected === false ? 0 : 1}|`;
    }
    if (key === partyKey) return;
    partyKey = key;
    party.classList.toggle('many', l.length > 8); // a big party: two narrow columns
    party.innerHTML = l.map((p) => {
      const d = HEROES[p.hero] || HEROES.glizzy;
      const mine = p.slot === net.mySlot;
      const hp = mine ? s.hero.hp / s.hero.maxHp : p.rp ? p.rp.hpF : 1;
      const ko = mine ? s.hero.ko > 0 : p.rp?.ko > 0;
      const right = coop ? `<b class="pt-hp"><i style="transform:scaleX(${hp.toFixed(2)})"></i></b>` : net.mode ? (net.mode.scoreOf ? `<b class="pt-sc">${net.mode.scoreOf(p.slot)}</b>` : '') : `<b class="pt-sc">${p.score}</b>`;
      const tm = net.pvp && net.settings.pvpType === 'team' ? `style="border-left-color:${TEAM_COLORS[p.team]}"` : `style="border-left-color:${d.color}"`;
      return `<div class="pt${mine ? ' me' : ''}${ko ? ' ko' : ''}${p.connected === false ? ' away' : ''}" ${tm}><span>${esc(p.name)}</span>${right}</div>`;
    }).join('');
  };

  // ---- chat log
  const lines = [];
  const addLine = (rec, text, kind, e) => {
    const d = HEROES[rec.hero] || HEROES.glizzy;
    const priv = e && e.to !== null;
    const line = html(`<div class="ml ${kind}${priv ? ' priv' : ''}"><b style="color:${d.color}"></b> <span></span></div>`);
    line.querySelector('b').textContent = !priv ? rec.name + ':' : e.mine ? `\ud83d\udd12 You \u2192 ${e.toName}:` : `\ud83d\udd12 ${rec.name} (private):`;
    line.querySelector('span').textContent = net.shown(text);
    if (e?.id) line.dataset.id = e.id;
    log.appendChild(line);
    lines.push(line);
    while (lines.length > 6) lines.shift().remove();
    setTimeout(() => line.classList.add('fade'), 9000);
    setTimeout(() => { line.remove(); const i = lines.indexOf(line); if (i >= 0) lines.splice(i, 1); }, 10500);
  };

  // ---- PvP clock / scores
  let pvpKey = '';
  const drawPvp = () => {
    if (!net.pvp) return;
    const t = Math.max(0, Math.round(net.pvpLeft));
    const clock = `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`;
    let text;
    if (net.settings.pvpType === 'team') {
      const sc = [0, 0];
      for (const p of net.list()) sc[p.team] += p.score;
      text = `<span style="color:${TEAM_COLORS[0]}">RED ${sc[0]}</span> \u2014 <span style="color:${TEAM_COLORS[1]}">${sc[1]} BLUE</span>`;
    } else {
      const me = net.players[net.mySlot];
      const best = [...net.list()].sort((a, b) => b.score - a.score)[0];
      text = `You ${me?.score ?? 0} \u00b7 Top: ${esc(best?.name)} ${best?.score ?? 0}`;
    }
    const key = clock + text;
    if (key === pvpKey) return;
    pvpKey = key;
    pvpEl.style.display = '';
    pvpEl.innerHTML = `\u23f1 ${clock} \u00b7 ${text} \u00b7 first to ${net.settings.koTarget}`;
  };

  // ---- connection light
  let connKey = '';
  const drawConn = () => {
    const q = net.connectionQuality();
    const key = q + (net.isHost ? 'host' : net.ping);
    if (key === connKey) return;
    connKey = key;
    conn.className = 'mp-conn ' + q;
    conn.querySelector('span').textContent = net.isHost ? `Host \u00b7 room ${net.code}` : q === 'lost' ? 'no signal' : `${net.ping} ms`;
  };

  // ---- knocked out (co-op)
  let downT = 0;
  let downOn = false;

  let t = 0;
  net.ui.frame = (dt) => {
    t += dt;
    if (t < 0.2) return;
    t = 0;
    drawParty();
    drawConn();
    drawPvp();
    // teammates on the minimap
    if (s.minimap) {
      const list = [];
      for (const p of net.list()) {
        if (p.slot === net.mySlot || !p.rp?.has || p.rp.unseen) continue;
        const col = net.pvp && net.settings.pvpType === 'team' ? TEAM_COLORS[p.team] : (HEROES[p.hero]?.color || '#fff');
        list.push({ x: p.rp.ctrl.pos.x, z: p.rp.ctrl.pos.z, color: col, slot: p.slot });
      }
      net.mode?.mapDots(list);
      s.minimap.setPlayers(list);
    }
    if (downOn) {
      downT = Math.max(0, s.hero.ko);
      down.innerHTML = `<b>KNOCKED OUT!</b> A teammate can revive you (they hold ACTION next to you) \u00b7 back in ${Math.ceil(downT)}`;
    }
  };
  net.ui.chat = (rec, text, kind, e) => { addLine(rec, text, kind, e); drawUnread(); };
  // unread count on the chat button
  const drawUnread = () => {
    chatBtn.dataset.n = net.unread > 9 ? '9+' : net.unread || '';
  };
  net.ui.unread = drawUnread;
  net.ui.chatDel = (id) => log.querySelector(`.ml[data-id="${id}"]`)?.remove();
  drawUnread();
  net.ui.status = (text) => {
    recon.style.display = text ? '' : 'none';
    recon.textContent = text;
  };
  net.ui.scores = () => { partyKey = ''; pvpKey = ''; };
  net.ui.downed = (v) => {
    downOn = v && net.coop;
    down.style.display = downOn ? '' : 'none';
  };
  net.ui.winner = (info) => winnerScreen(app, net, s, info, actions);
  const prevEnded = net.ui.ended;
  net.ui.ended = (msg, info) => {
    cleanup();
    prevEnded(msg, info);
  };
  const cleanup = () => {
    offScore();
    offGset();
    for (const g of document.querySelectorAll('.mp-gset')) g.remove();
    ui.remove();
    chatBtn.remove();
    scoreBtn.remove();
    s.minimap?.setPlayers([]);
  };
  net.ui.unmount = cleanup;
}

/**
 * Messages: talk to the whole lobby or privately to one player. Used in the lobby and in
 * the game. Shows the conversation so far; private messages are marked with a lock.
 */
function messagesPanel(net, inGame) {
  if (document.querySelector('.mp-chat')) return;
  let to = null; // null = everyone, else a slot
  const el = html(`
    <div class="screen mp-chat">
      <div class="panel mp-chat-panel">
        <div class="set-head"><h3 class="comic-title">Messages</h3><button class="btn set-done" data-a="close">Close</button></div>
        <div class="msg-to"><span>To:</span><div class="msg-chips"></div></div>
        <div class="msg-log scroll"></div>
        ${net.settings.chat ? '<div class="qc-text"><input maxlength="80" placeholder="Message everyone\u2026" autocomplete="off"><button class="btn small" data-a="send">Send</button></div>' : '<p class="qc-off">The host has switched off typed messages. Quick chat still works!</p>'}
        <div class="qc">${QUICK.map((q, i) => `<button data-q="${i}">${q}</button>`).join('')}</div>
        ${inGame ? '<button class="btn small qc-shout" data-a="shout">\ud83d\udce3 Shout my catchphrase</button>' : ''}
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const chips = el.querySelector('.msg-chips');
  const logEl = el.querySelector('.msg-log');
  const input = el.querySelector('input');

  let chipKey = null;
  const drawChips = () => {
    if (to !== null && net._toSlot(to, net.mySlot) === undefined) to = null; // they left
    const others = net.list().filter((p) => p.slot !== net.mySlot && p.connected !== false);
    // the player list is refreshed often in a game: only rebuild when it really changed
    // (rebuilding mid-tap would swallow the tap)
    const key = to + '|' + others.map((p) => `${p.slot}:${p.name}:${p.hero}`).join(',');
    if (key === chipKey) return;
    chipKey = key;
    chips.innerHTML = `<button class="msg-chip${to === null ? ' on' : ''}" data-s="">\ud83d\udce2 Everyone</button>` +
      others.map((p) => `<button class="msg-chip${to === p.slot ? ' on' : ''}" data-s="${p.slot}" style="--hc:${(HEROES[p.hero] || HEROES.glizzy).color}">\ud83d\udd12 ${esc(p.name)}</button>`).join('');
    if (!others.length) chips.insertAdjacentHTML('beforeend', '<i class="msg-none">Nobody else here yet</i>');
    for (const b of chips.querySelectorAll('.msg-chip')) onPress(b, () => pick(b.dataset.s === '' ? null : +b.dataset.s));
    if (input) input.placeholder = to === null ? 'Message everyone\u2026' : `Private message to ${net.players[to]?.name}\u2026`;
    el.querySelector('.mp-chat-panel').classList.toggle('private', to !== null);
  };
  const pick = (slot) => { to = slot; drawChips(); input?.focus(); };

  const line = (e) => {
    const d = HEROES[e.hero] || HEROES.glizzy;
    const row = html(`<div class="msg ${e.kind}${e.to !== null ? ' priv' : ''}${e.mine ? ' mine' : ''}"><div class="msg-who"></div><div class="msg-text"></div></div>`);
    const who = row.querySelector('.msg-who');
    who.style.color = d.color;
    if (e.to === null) who.textContent = e.mine ? 'You' : e.name;
    else who.textContent = e.mine ? `\ud83d\udd12 You \u2192 ${e.toName}` : `\ud83d\udd12 ${e.name} \u2192 you`;
    row.querySelector('.msg-text').textContent = net.shown(e.text);
    row.dataset.id = e.id;
    // tap someone's private message to answer them privately
    if (!e.mine && net.players[e.slot]) onTap(row, () => pick(e.slot));
    // your own messages can be deleted (tap the bin, then tap again to be sure)
    if (e.mine && e.id) {
      const bin = html('<button class="msg-del" aria-label="Delete message">\ud83d\uddd1</button>');
      let armed = 0;
      onPress(bin, () => {
        if (!armed) {
          bin.classList.add('armed');
          bin.textContent = 'Delete?';
          armed = setTimeout(() => { armed = 0; bin.classList.remove('armed'); bin.textContent = '\ud83d\uddd1'; }, 4000);
          return;
        }
        clearTimeout(armed);
        net.deleteChat(e.id);
      });
      row.appendChild(bin);
    }
    return row;
  };
  const drawLog = () => {
    logEl.textContent = '';
    if (!net.history.length) logEl.innerHTML = '<p class="msg-empty">No messages yet. Say hi!</p>';
    for (const e of net.history) logEl.appendChild(line(e));
    logEl.scrollTop = logEl.scrollHeight;
  };
  const onMsg = (e, delId) => {
    if (!e) { // a message was deleted
      logEl.querySelector(`.msg[data-id="${delId}"]`)?.remove();
      if (!net.history.length) drawLog();
      return;
    }
    logEl.querySelector('.msg-empty')?.remove();
    logEl.appendChild(line(e));
    logEl.scrollTop = logEl.scrollHeight;
    net.unread = 0;
    net.ui.unread?.();
  };
  net.chatListeners.add(onMsg);
  const offList = on('mp-players', drawChips);
  const offSet = on('settings', (k) => { if (k === 'filterWords') drawLog(); });
  net.unread = 0;
  net.ui.unread?.();
  drawChips();
  drawLog();

  const close = () => {
    net.chatListeners.delete(onMsg);
    offList();
    offSet();
    el.remove();
  };
  onPress(el.querySelector('[data-a=close]'), close);
  for (const b of el.querySelectorAll('[data-q]')) {
    onPress(b, () => {
      net.quick(+b.dataset.q, to ?? undefined);
      if (inGame) close(); // quick chat in a fight: back to the action
    });
  }
  const sh = el.querySelector('[data-a=shout]');
  if (sh) onPress(sh, () => { net.shout(); close(); });
  if (input) {
    const send = () => {
      if (input.value.trim()) net.sendChat(input.value, to ?? undefined);
      input.value = '';
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') send();
      if (e.key === 'Escape') close();
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    onPress(el.querySelector('[data-a=send]'), send);
  }
  return close;
}

function scoreboard(net) {
  if (document.querySelector('.mp-score')) return;
  const el = html(`
    <div class="screen mp-score">
      <div class="panel mp-score-panel">
        <div class="set-head"><h3 class="comic-title">${net.pvp ? 'Scoreboard' : 'Players'}</h3><button class="btn set-done" data-a="close">Close</button></div>
        <table class="sb"><thead><tr><th>Player</th><th>Hero</th>${net.pvp ? '<th>KOs</th><th>Downs</th>' : ''}<th>Ping</th><th></th></tr></thead><tbody></tbody></table>
        <p class="sb-room">Room ${esc(net.code)}</p>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const body = el.querySelector('tbody');
  const draw = () => {
    const l = [...net.list()].sort((a, b) => (net.pvp ? b.score - a.score : a.slot - b.slot));
    body.innerHTML = l.map((p) => {
      const d = HEROES[p.hero] || HEROES.glizzy;
      const team = net.pvp && net.settings.pvpType === 'team' ? `<i class="sb-team" style="background:${TEAM_COLORS[p.team]}"></i>` : '';
      const ping = p.slot === 0 ? 'host' : p.slot === net.mySlot ? net.ping + ' ms' : (p.ping || 0) + ' ms';
      const kick = net.isHost && p.slot !== 0 ? `<button class="lb-kick" data-s="${p.slot}">Remove</button>` : '';
      return `<tr class="${p.slot === net.mySlot ? 'me' : ''}"><td>${team}${esc(p.name)}</td><td style="color:${d.color}">${esc(d.name)}</td>${net.pvp ? `<td>${p.score}</td><td>${p.deaths}</td>` : ''}<td>${ping}</td><td>${kick}</td></tr>`;
    }).join('');
    for (const k of body.querySelectorAll('.lb-kick')) {
      onPress(k, () => {
        const p = net.players[+k.dataset.s];
        if (p) confirmBox(`Remove ${p.name}?`, 'They will leave the game.', 'Remove', 'Cancel', () => { net.kick(p.slot); draw(); });
      });
    }
  };
  draw();
  const iv = setInterval(() => (el.isConnected ? draw() : clearInterval(iv)), 1000);
  onPress(el.querySelector('[data-a=close]'), () => el.remove());
}

/** Rewards for a finished match. */
function matchOver(won) {
  progress.addXp(won ? 150 : 60);
  track('mpGames');
  if (won) track('mpWins');
  feats.addCoins(won ? 40 : 15);
  feats.flush();
}

function winnerScreen(app, net, s, info, actions) {
  if (info.custom) return partyWinner(app, net, s, info, actions);
  const d = HEROES[info.hero] || HEROES.glizzy;
  const teamWin = info.team !== undefined;
  const title = teamWin ? (info.team < 0 ? 'IT\u2019S A DRAW!' : `${info.team ? 'BLUE' : 'RED'} TEAM WINS!`) : `${esc(info.name)} WINS!`;
  // the winner strikes a pose where everyone can see
  const me = info.slot === net.mySlot;
  if (me) s.hero.rig.play('pose', 2.5);
  else net.players[info.slot]?.rp?.rig.play('pose', 2.5);
  const rows = [...net.list()].sort((a, b) => b.score - a.score).map((p) => `<tr class="${p.slot === info.slot ? 'win' : ''}"><td>${esc(p.name)}</td><td>${esc(HEROES[p.hero]?.name)}</td><td>${p.score}</td><td>${p.deaths}</td></tr>`).join('');
  const el = html(`
    <div class="screen mp-winner">
      <div class="panel mp-win-panel" style="--hc:${d.color}">
        <div class="win-burst">${title}</div>
        <div class="win-hero">${esc(d.name)}${teamWin ? ` \u00b7 MVP ${esc(info.name)}` : ''}</div>
        <div class="win-quote">\u201c${esc(d.catchphrase)}\u201d</div>
        <table class="sb"><thead><tr><th>Player</th><th>Hero</th><th>KOs</th><th>Downs</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="mp-row">${net.isHost ? '<button class="btn" data-a="again">Play again</button>' : '<p class="win-wait">Waiting for the host\u2026</p>'}<button class="btn small" data-a="leave">Leave</button></div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  matchOver(me || (info.team >= 0 && net.players[net.mySlot]?.team === info.team));
  const again = el.querySelector('[data-a=again]');
  if (again) onPress(again, () => { el.remove(); net.ui.unmount?.(); actions.backToLobby(); });
  onPress(el.querySelector('[data-a=leave]'), () => { el.remove(); net.ui.unmount?.(); actions.leave(); });
  const prev = net.ui.backToLobby;
  net.ui.backToLobby = () => {
    el.remove();
    net.ui.unmount?.();
    prev();
  };
}

/** Hide & seek / saboteur: who won, and everyone's role. */
function partyWinner(app, net, s, info, actions) {
  const won = (info.winners || []).includes(net.mySlot);
  for (const slot of info.winners || []) {
    if (slot === net.mySlot) s.hero.rig.play('pose', 2.5);
    else net.players[slot]?.rp?.rig.play('pose', 2.5);
  }
  const rows = (info.rows || []).map((r) => `<tr class="${(info.winners || []).includes(r.slot) ? 'win' : ''}"><td>${esc(r.name)}</td><td>${esc(HEROES[r.hero]?.name)}</td><td>${esc(r.role)}</td><td>${esc(r.note)}</td></tr>`).join('');
  const el = html(`
    <div class="screen mp-winner">
      <div class="panel mp-win-panel" style="--hc:${esc(info.color || '#ffd23f')}">
        <div class="win-burst">${esc(info.title)}</div>
        <div class="win-hero">${esc(info.sub)}</div>
        <div class="win-quote">${won ? 'You won!' : 'Better luck next round!'}</div>
        <table class="sb"><thead><tr><th>Player</th><th>Hero</th><th>Role</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        <div class="mp-row">${net.isHost ? '<button class="btn" data-a="again">Play again</button>' : '<p class="win-wait">Waiting for the host\u2026</p>'}<button class="btn small" data-a="leave">Leave</button></div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  matchOver(won);
  const again = el.querySelector('[data-a=again]');
  if (again) onPress(again, () => { el.remove(); net.ui.unmount?.(); actions.backToLobby(); });
  onPress(el.querySelector('[data-a=leave]'), () => { el.remove(); net.ui.unmount?.(); actions.leave(); });
  const prev = net.ui.backToLobby;
  net.ui.backToLobby = () => {
    el.remove();
    net.ui.unmount?.();
    prev();
  };
}

export { MAX_PLAYERS };
