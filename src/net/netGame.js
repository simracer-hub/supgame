// A multiplayer game: lobby, then play. Host-authoritative:
//  - the host's iPad runs the world (enemies, events, PvP clock and scores) and sends
//    each player ~20 snapshots a second with the other players and the enemies near
//    them (only what changed, plus a full refresh every second);
//  - every player moves their own hero instantly (prediction) and sends its state to
//    the host 20 times a second; the host checks it and corrects anything impossible;
//  - other heroes and enemies are drawn ~100 ms in the past, smoothly interpolated;
//  - your hits show straight away; the host applies them (and decides knockouts).
import { sfx } from '../audio/audio.js';
import { emit } from '../core/events.js';
import {
  Writer, Reader, PKT_SNAPSHOT, PKT_STATE, PKT_SHADES, writePlayer, readPlayer, ACTION_ID,
  P_SMASH, P_GROUNDED, P_KO, P_CLOAK, P_TELEPORT, S_FROZEN, encAngle8, decAngle8, seqNewer,
  E_ALIVE, E_AGGRO, E_FLASH, E_GRIP, E_CARRY, E_CHARGING, E_FROZEN,
} from './codec.js';
import { RemotePlayer, INTERP_MS } from './remotePlayer.js';
import { HostTransport, ClientTransport, makeRoomCode } from './transport.js';
import { cleanName, trimChat, clean } from './filter.js';
import { liveOf, cleanLive, scanWarning } from '../void/playerReport.js';
import { settings as prefs } from '../core/settings.js';
import { KINDS } from '../combat/enemies/kinds.js';
import { eventType } from '../game/events.js';
import { HEROES } from '../heroes/registry.js';
import { PLACES, BEACONS } from '../world/map.js';
import { FORT } from '../world/skyFortress.js';
import { mapState } from '../map/mapState.js';
import { input, consume } from '../input/inputState.js';
import { MODE_FLY, MODE_GROUND, MODE_AIR } from '../heroes/controller.js';
import { makeMode } from './arcade.js';

export const MAX_PLAYERS = 15;
export const ARENAS = {
  docks: { name: 'Docks container yard', x: -500, z: -200, r: 70, maxY: 4 },
  downtown: { name: 'Downtown rooftops', x: -32, z: -32, r: 75, maxY: 300 },
  park: { name: 'Park funfair', x: -80, z: 640, r: 75, maxY: 4 },
  industrial: { name: 'Industrial factory', x: 360, z: -40, r: 70, maxY: 4 },
  fortress: { name: 'Sky Fortress', x: FORT.x, z: FORT.z, r: FORT.deckHalf + 8, maxY: FORT.deckY + 4, floor: FORT.deckY - 40 },
};
export const QUICK = ['Help!', 'Over here!', 'Nice one!', 'Let\u2019s go!', '\ud83d\udc4d', '\ud83d\ude02'];
export const TEAM_COLORS = ['#ff5a3c', '#3c8cff'];
export const DEFAULT_SETTINGS = {
  mode: 'coop', // coop (free roam) | pvp | hns (hide & seek) | sab (saboteur) | race | koth (king of the hill) | crown
  max: 15,
  allowEclipse: true,
  allowScan: true, // Eclipse's VOID may scan other players
  ff: false, // friendly fire (co-op)
  pvpType: 'ffa', // ffa | team
  koTarget: 10,
  timeLimit: 5, // minutes
  arena: 'docks',
  chat: true, // free-text chat (quick chat is always on)
  dayNight: 'cycle', // co-op and party games: cycle | day | night
  zone: 'oldtown', // party games: where in the city (see ZONES in modes.js)
  tasks: 4, // saboteur: tasks per hero
  course: 'r_down', // race: which street course
  laps: 2,
};

/** Settings the host can change mid-game (straight away), and ones that restart the round. */
const LIVE_KEYS = ['allowEclipse', 'allowScan', 'ff', 'chat', 'dayNight', 'koTarget', 'timeLimit'];
const RESTART_KEYS = ['mode', 'arena', 'pvpType', 'zone', 'tasks', 'course', 'laps'];

const SEND_DT = 1 / 20;
const KEYFRAME_EVERY = 20; // snapshots: a full refresh once a second
const NEAR_R = 130; // enemies sent to a player: within this distance of them
const KIND_LIST = Object.keys(KINDS);
const KIND_ID = Object.fromEntries(KIND_LIST.map((k, i) => [k, i]));
const NO = {};

const now = () => performance.now();
const rnd = (a, b) => a + Math.random() * (b - a);

export class NetGame {
  /**
   * @param {'host'|'client'} role
   * @param {object} ui callbacks from the menus: lobby(), started(), ended(msg, info), chat(rec, text, kind), status(text), toast(msg), scores()
   */
  constructor(role, ui) {
    this.role = role;
    this.isHost = role === 'host';
    this.ui = ui;
    this.transport = null;
    this.code = '';
    this.settings = { ...DEFAULT_SETTINGS };
    this.players = []; // by slot: { slot, pid, name, hero, scheme, team, ready, ping, score, deaths, token, rp, connected }
    this.mySlot = this.isHost ? 0 : -1;
    this.token = Math.random().toString(36).slice(2, 10);
    this.phase = 'lobby';
    this.s = null;
    this.history = []; // chat history for the Messages panel: { slot, name, hero, text, kind, to, toName, mine }
    this.unread = 0;
    this.chatListeners = new Set(); // open Messages panels: f(entry) for a new message, f(null, id) when one is deleted
    this._msgN = 0; // host: next message id
    this._msgs = new Map(); // host: id -> { slot, to } so only the sender can delete it, for the same people
    this.w = new Writer();
    this.r = new Reader();
    this.seq = 0;
    this.sendT = 0;
    this.kf = 0;
    this.ghosts = new Map(); // client: netId -> Enemy
    this._seen = 0;
    this._st = { slot: 0, x: 0, y: 0, z: 0, h: 0, mode: 0, bits: 0, st: 0, act: 0, actSeq: 0, hpF: 1, ult: 0 };
    this.ping = 0;
    this.lastSnap = 0;
    this._pingT = 0;
    this.status = '';
    this.lastHitBy = -1;
    this.lastHitAt = -1e9;
    this.remoteFrozen = 0;
    this.pvpLeft = 0;
    this._pvpT = 0;
    this.tuPress = new Map();
    this.tuReady = false;
    this._reviveT = 0;
    this._actSeq = 0;
    this._act = 0;
    this._wrapped = null;
    this._evT = 0;
    this._lastEv = '';
    this.closed = false;
    this.anchors = [];
  }

  // ================================================================== setup
  /** Host: open a room. Returns the code. */
  async host(settings, me) {
    Object.assign(this.settings, settings);
    this.transport = new HostTransport({
      onJoin: (id) => this._hostJoin(id),
      onLeave: (id) => this._hostLeave(id),
      onMsg: (id, m) => this._hostMsg(id, m),
      onBin: (id, b) => this._hostBin(id, b),
      onError: (msg) => this.ui.toast?.(msg),
    });
    let lastErr = null;
    for (let tries = 0; tries < 5; tries++) {
      const code = makeRoomCode();
      try {
        await this.transport.open(code);
        this.code = code;
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        this.transport.close();
        this.transport.closed = false;
        if (e.message !== 'unavailable-id') break;
      }
    }
    if (lastErr) throw lastErr;
    this.players[0] = this._rec(0, 'host', me);
    this.players[0].ready = true;
    return this.code;
  }

  /** Client: join a room by code. Resolves once the host has said hello back. */
  async join(code, me) {
    this.code = code;
    this.me = me;
    this.transport = new ClientTransport({
      onMsg: (m) => this._clientMsg(m),
      onBin: (b) => this._clientBin(b),
      onClose: (why) => this._clientLost(why),
    });
    await this.transport.connect(code);
    return new Promise((resolve, reject) => {
      this._welcome = { resolve, reject };
      this.transport.send({ t: 'hello', v: 1, b: __BUILD__, name: cleanName(me.name), hero: me.hero, scheme: me.scheme | 0, token: this.token });
      setTimeout(() => {
        if (this._welcome) {
          this._welcome = null;
          reject(new Error('The host didn\u2019t answer.'));
        }
      }, 8000);
    });
  }

  _rec(slot, pid, me) {
    return {
      slot, pid, name: cleanName(me.name, 'Player ' + (slot + 1)), hero: HEROES[me.hero] ? me.hero : 'glizzy', scheme: me.scheme | 0,
      team: slot & 1, ready: false, ping: 0, score: 0, deaths: 0, token: me.token || '', rp: null, connected: true, lastHeard: now(),
      last: null, lastPos: null, badT: 0,
    };
  }

  get me() { return this.players[this.mySlot] || this._me; }
  set me(v) { this._me = v; }

  count() {
    let n = 0;
    for (const p of this.players) if (p) n++;
    return n;
  }

  list() {
    return this.players.filter(Boolean);
  }

  lobbyInfo() {
    return this.list().map((p) => ({ slot: p.slot, name: p.name, hero: p.hero, scheme: p.scheme, team: p.team, ready: p.ready, ping: p.ping, score: p.score, deaths: p.deaths }));
  }

  // ================================================================== host: lobby
  _hostJoin(/* id */) {
    // wait for their hello
  }

  _hostLeave(id) {
    const rec = this.list().find((p) => p.pid === id);
    if (!rec) return;
    if (this.phase === 'lobby') {
      this.players[rec.slot] = undefined;
      this._broadcastLobby();
      this.ui.lobby?.();
      return;
    }
    // in a game: keep their place a little while in case they come back
    rec.connected = false;
    rec.leftAt = now();
    rec.rp?.dispose();
    rec.rp = null;
    this.ui.toast?.(`${rec.name} left the game`);
    this._broadcast({ t: 'left', slot: rec.slot });
  }

  _hostMsg(id, m) {
    if (!m || typeof m !== 'object') return;
    let rec = this.list().find((p) => p.pid === id);
    if (m.t === 'hello') return this._hello(id, m);
    if (!rec) return;
    rec.lastHeard = now();
    switch (m.t) {
      case 'me':
        if (this.phase !== 'lobby') return;
        rec.name = cleanName(m.name, rec.name);
        if (HEROES[m.hero] && (m.hero !== 'eclipse' || this.settings.allowEclipse)) rec.hero = m.hero;
        rec.scheme = m.scheme | 0;
        rec.ready = !!m.ready;
        if (this.settings.pvpType === 'team' && (m.team === 0 || m.team === 1)) rec.team = m.team;
        this._broadcastLobby();
        this.ui.lobby?.();
        break;
      case 'ping':
        rec.ping = m.p | 0;
        this.transport.send(id, { t: 'pong', ts: m.ts, day: +(this.s?.arena?.dayNight?.t ?? -1).toFixed(4) });
        break;
      case 'chat': {
        if (!this.settings.chat) return;
        const text = trimChat(m.text);
        if (text) this._chat(rec.slot, text, 'text', this._toSlot(m.to, rec.slot));
        break;
      }
      case 'quick':
        if (QUICK[m.i]) this._chat(rec.slot, QUICK[m.i], 'quick', this._toSlot(m.to, rec.slot));
        break;
      case 'shout':
        this._chat(rec.slot, HEROES[rec.hero].catchphrase, 'shout');
        break;
      case 'del':
        this._delChat(rec.slot, m.id);
        break;
      default:
        if (this.phase === 'game') this._gameMsg(rec, m);
    }
  }

  _hello(id, m) {
    // back after a dropped connection?
    const back = this.list().find((p) => !p.connected && p.token && p.token === m.token);
    if (back && this.phase === 'game') {
      back.pid = id;
      back.connected = true;
      back.lastHeard = now();
      this.transport.send(id, { t: 'welcome', b: __BUILD__, slot: back.slot, settings: this.settings, code: this.code });
      this.transport.send(id, { t: 'start', players: this.lobbyInfo(), settings: this.settings, rejoin: true });
      this._makeRemote(back);
      this._broadcast({ t: 'joined', p: this._info(back) }, back.slot);
      this.ui.toast?.(`${back.name} is back`);
      return;
    }
    if (this.phase !== 'lobby') {
      this.transport.send(id, { t: 'deny', why: 'That game has already started.' });
      setTimeout(() => this.transport.drop(id), 300);
      return;
    }
    let slot = -1;
    for (let i = 1; i < this.settings.max; i++) if (!this.players[i]) { slot = i; break; }
    if (slot < 0) {
      this.transport.send(id, { t: 'deny', why: 'That game is full.' });
      setTimeout(() => this.transport.drop(id), 300);
      return;
    }
    const rec = this._rec(slot, id, m);
    if (rec.hero === 'eclipse' && !this.settings.allowEclipse) rec.hero = 'glizzy';
    // same name as someone? add a number
    if (this.list().some((p) => p.name.toLowerCase() === rec.name.toLowerCase())) rec.name = (rec.name.slice(0, 10) + ' ' + (slot + 1)).trim();
    this.players[slot] = rec;
    this.transport.send(id, { t: 'welcome', b: __BUILD__, slot, settings: this.settings, code: this.code });
    this._broadcastLobby();
    this.ui.lobby?.();
    if (m.b === __BUILD__) this.ui.toast?.(`${rec.name} joined`);
    else this.ui.toast?.(`${rec.name} has a different version of the game. You should both close it and open it again, or you won\u2019t see the same things!`, 12000);
  }

  _broadcast(m, except = -1) {
    for (const p of this.list()) if (p.slot !== 0 && p.slot !== except && p.connected) this.transport.send(p.pid, m);
    if (m.t === 'lobby' || m.t === 'left') emit('mp-players'); // who's here changed (the Messages panel's To: list)
  }

  _broadcastLobby() {
    this._broadcast({ t: 'lobby', players: this.lobbyInfo(), settings: this.settings });
  }

  /** Host: change a setting in the lobby. */
  setSetting(k, v) {
    this.settings[k] = v;
    if (k === 'allowEclipse' && !v) for (const p of this.list()) if (p.hero === 'eclipse') p.hero = 'glizzy';
    this._broadcastLobby();
    this.ui.lobby?.();
  }

  /**
   * Host, during a game: change settings. Ones that can change mid-game apply straight away
   * for everyone; a new mode, arena, zone, battle type or task count restarts the round.
   */
  changeInGame(next) {
    if (!this.isHost || this.phase !== 'game') return;
    const restart = RESTART_KEYS.some((k) => next[k] !== undefined && next[k] !== this.settings[k]);
    const old = { ...this.settings };
    for (const k of LIVE_KEYS.concat(RESTART_KEYS)) if (next[k] !== undefined) this.settings[k] = next[k];
    if (restart) {
      // everyone goes straight into a fresh round with the new settings (no READY needed)
      this.ui.unmount?.();
      this.backToLobby();
      this.ui.backToLobby?.();
      setTimeout(() => { if (this.phase === 'lobby' && !this.closed) this.startGame(); }, 600);
      return;
    }
    this._broadcast({ t: 'settings', settings: this.settings });
    this._settingsChanged(old);
  }

  /** Both: settings changed mid-game. */
  _settingsChanged(old) {
    const s = this.s, st = this.settings;
    if (!s) return;
    const changed = [];
    if (st.dayNight !== old.dayNight) {
      if (s.arena?.dayNight && !this.pvp) s.arena.dayNight.forced = st.dayNight || 'cycle';
      changed.push(st.dayNight === 'day' ? 'always day' : st.dayNight === 'night' ? 'always night' : 'day and night cycle');
    }
    if (st.ff !== old.ff) changed.push(st.ff ? 'friendly fire ON' : 'friendly fire off');
    if (st.chat !== old.chat) changed.push(st.chat ? 'text chat on' : 'text chat off');
    if (st.allowEclipse !== old.allowEclipse) changed.push(st.allowEclipse ? 'Eclipse allowed' : 'no Eclipse');
    if (st.allowScan !== old.allowScan) changed.push(st.allowScan ? 'VOID scanning on' : 'VOID scanning off');
    if (st.koTarget !== old.koTarget) changed.push(`first to ${st.koTarget} KOs`);
    if (st.timeLimit !== old.timeLimit) changed.push(`${st.timeLimit} min time limit`);
    // who can hit whom (friendly fire)
    for (const p of this.list()) p.rp?.setHittable(this._hittable(p));
    // Eclipse switched off: anyone playing him becomes Glizzy Gobbler
    if (!st.allowEclipse && s.hero.def.id === 'eclipse') {
      s.setHero('glizzy', true);
      s.hud?.showAlert('ECLIPSE SWITCHED OFF', 'The host turned Eclipse off, so you\u2019re Glizzy Gobbler now.', 'alert');
    }
    if (this.isHost) {
      const dl = (st.timeLimit - old.timeLimit) * 60;
      if (dl && this.pvp) this.pvpLeft = Math.max(10, this.pvpLeft + dl);
      if (dl && (this.mode?.ph === 'seek' || this.mode?.ph === 'play')) this.mode.left = Math.max(10, this.mode.left + dl);
      if (this.pvp && st.koTarget !== old.koTarget) this._checkKoWin();
    } else if (changed.length) this.ui.toast?.('Host changed: ' + changed.join(', '));
    this.ui.scores?.();
  }

  kick(slot) {
    const rec = this.players[slot];
    if (!this.isHost || !rec || slot === 0) return;
    this.transport.send(rec.pid, { t: 'kicked' });
    setTimeout(() => this.transport.drop(rec.pid), 200);
    rec.rp?.dispose();
    this.players[slot] = undefined;
    this._broadcast({ t: 'left', slot, kicked: true });
    this._broadcastLobby();
    this.ui.lobby?.();
    this.ui.toast?.(`${rec.name} was removed from the game`);
  }

  /** Players a game needs before it can start. */
  get minPlayers() { return this.settings.mode === 'sab' ? 4 : 2; }

  canStart() {
    const l = this.list();
    return l.length >= this.minPlayers && l.every((p) => p.ready || p.slot === 0);
  }

  /** Host: everyone in. */
  startGame() {
    if (!this.isHost) return;
    this.phase = 'game';
    for (const p of this.list()) { p.score = 0; p.deaths = 0; if (p.slot !== 0) p.last = null; }
    this.pvpLeft = this.settings.timeLimit * 60;
    this.mode = makeMode(this);
    this._broadcast({ t: 'start', players: this.lobbyInfo(), settings: this.settings });
    this.ui.started?.();
  }

  /** Both: update my own nickname / hero / ready. */
  setMe(o) {
    if (this.isHost) {
      const me = this.players[0];
      if (o.name !== undefined) me.name = cleanName(o.name, me.name);
      if (o.hero && HEROES[o.hero]) me.hero = o.hero;
      if (o.scheme !== undefined) me.scheme = o.scheme | 0;
      if (o.team === 0 || o.team === 1) me.team = o.team;
      this._broadcastLobby();
      this.ui.lobby?.();
      return;
    }
    const me = this.players[this.mySlot] || {};
    const m = { t: 'me', name: o.name ?? me.name, hero: o.hero ?? me.hero, scheme: o.scheme ?? me.scheme, ready: o.ready ?? me.ready, team: o.team ?? me.team };
    this.transport.send(m);
  }

  // ================================================================== client: lobby
  _clientMsg(m) {
    if (!m || typeof m !== 'object') return;
    this.lastHeard = now();
    switch (m.t) {
      case 'welcome':
        this.mySlot = m.slot;
        this.settings = { ...DEFAULT_SETTINGS, ...m.settings };
        this.otherBuild = m.b !== __BUILD__; // the lobby warns about it
        if (this._welcome) {
          this._welcome.resolve();
          this._welcome = null;
        }
        break;
      case 'deny':
        if (this._welcome) {
          this._welcome.reject(new Error(m.why || 'Couldn\u2019t join'));
          this._welcome = null;
        }
        this.close();
        break;
      case 'lobby':
        this.settings = { ...DEFAULT_SETTINGS, ...m.settings };
        this._setPlayers(m.players);
        this.ui.lobby?.();
        break;
      case 'start':
        this.settings = { ...DEFAULT_SETTINGS, ...m.settings };
        this._setPlayers(m.players);
        if (m.rejoin && this.phase === 'game') {
          this._reconnected();
          return;
        }
        this.phase = 'game';
        this.mode = makeMode(this);
        this.ui.started?.();
        break;
      case 'kicked':
        this.closed = true;
        this.transport.close();
        this.ui.ended?.('The host removed you from the game.', null);
        break;
      case 'end':
        this._ended(m);
        break;
      case 'lobbyAgain':
        this.phase = 'lobby';
        this._setPlayers(m.players);
        this.ui.backToLobby?.();
        break;
      case 'pong':
        this.ping = Math.round(now() - m.ts);
        // everyone sees the host's time of day
        if (m.day >= 0 && this.s?.arena?.dayNight) this.s.arena.dayNight.t = m.day;
        break;
      case 'chat':
        this._showChat(m.slot, m.text, m.kind, m.to, m.id);
        break;
      case 'del':
        this._removeChat(m.id);
        break;
      default:
        if (this.phase === 'game') this._gameMsg(this.players[0], m);
    }
  }

  _setPlayers(list) {
    const keep = this.players;
    this.players = [];
    for (const p of list) {
      const old = keep[p.slot];
      const rec = old && old.hero === p.hero && old.scheme === p.scheme ? old : { rp: null, ...p };
      if (old && rec !== old) old.rp?.dispose();
      Object.assign(rec, p);
      this.players[p.slot] = rec;
    }
    for (const old of keep) if (old && !this.players[old.slot]) old.rp?.dispose();
    if (this.s) for (const p of this.list()) if (p.slot !== this.mySlot && !p.rp) this._makeRemote(p);
    emit('mp-players');
  }

  _clientLost(why) {
    if (this.closed) return;
    if (this.phase !== 'game') {
      this.closed = true;
      this.ui.ended?.(why === 'The host left the game' ? 'The host closed the game.' : 'Lost the connection to the game.', null);
      return;
    }
    // try to get back in for a few seconds before giving up
    this._setStatus('Reconnecting\u2026');
    const t0 = now();
    const retry = async () => {
      if (this.closed) return;
      try {
        this.transport.close();
        this.transport.closed = false;
        await this.transport.connect(this.code);
        this.transport.send({ t: 'hello', v: 1, b: __BUILD__, name: this.me?.name, hero: this.me?.hero, scheme: this.me?.scheme, token: this.token });
      } catch {
        if (now() - t0 < 15000) setTimeout(retry, 2000);
        else {
          this.closed = true;
          this.ui.ended?.('Lost the connection to the host. Your XP and unlocks are saved.', null);
        }
      }
    };
    setTimeout(retry, 800);
  }

  _reconnected() {
    this._setStatus('');
    if (this.mode && this.s) this.transport.send({ t: 'mhello' }); // party game: my role and the state again
    this.ui.toast?.('Reconnected!');
  }

  _setStatus(text) {
    if (text === this.status) return;
    this.status = text;
    this.ui.status?.(text);
  }

  // ================================================================== chat
  /** Send a typed message: to everyone, or privately to one player's slot. */
  sendChat(text, to) {
    text = trimChat(text);
    if (!text || !this.settings.chat) return;
    to = this._toSlot(to, this.mySlot);
    if (this.isHost) this._chat(0, text, 'text', to);
    else this.transport.send({ t: 'chat', text, to });
  }

  quick(i, to) {
    to = this._toSlot(to, this.mySlot);
    if (this.isHost) this._chat(0, QUICK[i], 'quick', to);
    else this.transport.send({ t: 'quick', i, to });
  }

  /** A private message's recipient: a slot that has someone else in it, or undefined (everyone). */
  _toSlot(to, from) {
    if (!Number.isInteger(to) || to === from) return undefined;
    const p = this.players[to];
    return p && p.connected !== false ? to : undefined;
  }

  shout() {
    if (this.isHost) this._chat(0, HEROES[this.players[0].hero].catchphrase, 'shout');
    else this.transport.send({ t: 'shout' });
  }

  // host only: public messages go to everyone; private ones only to the sender and the
  // recipient (the host passes them on but only shows the ones meant for the host)
  _chat(slot, text, kind, to) {
    const id = ++this._msgN;
    this._msgs.set(id, { slot, to });
    if (this._msgs.size > 300) this._msgs.delete(this._msgs.keys().next().value);
    this._deliver({ t: 'chat', id, slot, text, kind, to }, slot, to, () => this._showChat(slot, text, kind, to, id));
  }

  // host: a public message goes to everyone, a private one only to its sender and recipient
  _deliver(m, slot, to, here) {
    if (to === undefined) {
      this._broadcast(m);
      here();
      return;
    }
    for (const s of [slot, to]) {
      if (s === 0) here();
      else if (this.players[s]?.connected) this.transport.send(this.players[s].pid, m);
    }
  }

  /** Delete one of my own messages (for everyone who got it). */
  deleteChat(id) {
    if (this.isHost) this._delChat(0, id);
    else this.transport.send({ t: 'del', id });
  }

  _delChat(from, id) {
    const meta = this._msgs.get(id);
    if (!meta || meta.slot !== from) return; // only your own messages
    this._msgs.delete(id);
    this._deliver({ t: 'del', id }, meta.slot, meta.to, () => this._removeChat(id));
  }

  _removeChat(id) {
    const i = this.history.findIndex((e) => e.id === id);
    if (i < 0) return;
    this.history.splice(i, 1);
    this.ui.chatDel?.(id);
    for (const f of this.chatListeners) f(null, id);
  }

  /** What a message says on this screen (rude words starred unless switched off in Settings). */
  shown(text) {
    return prefs.filterWords === false ? text : clean(text);
  }

  _showChat(slot, text, kind, to, id) {
    const rec = this.players[slot];
    if (!rec) return;
    const priv = Number.isInteger(to);
    const mine = slot === this.mySlot;
    const entry = { id, slot, name: rec.name, hero: rec.hero, text, kind, to: priv ? to : null, toName: priv ? (this.players[to]?.name || '') : '', mine };
    this.history.push(entry);
    if (this.history.length > 60) this.history.shift();
    if (!mine) this.unread++;
    sfx('chat');
    // speech bubbles are for messages everyone can see
    if (!priv) {
      if (mine) this.s?.hud?.say(this.shown(text), 2500);
      else rec.rp?.say(this.shown(text), kind === 'text' ? 5 : 3);
    }
    this.ui.chat?.(rec, text, kind, entry);
    for (const f of this.chatListeners) f(entry);
  }

  // ================================================================== in the game
  /** Called by the session when play starts. */
  attach(s) {
    this.s = s;
    // the host's day/night choice (co-op); PvP arenas are always in daylight
    if (s.arena?.dayNight) s.arena.dayNight.forced = this.pvp ? 'day' : (this.settings.dayNight || 'cycle');
    if (!this.mode && this.party) this.mode = makeMode(this);
    s.net = this;
    s.combat.net = this;
    const coop = this.settings.mode === 'coop';
    // the story waits for single player; events are shared from the host in co-op
    s.missions.clear?.();
    s.missions.enabled = false;
    s.events.clear();
    s.events.enabled = this.isHost && coop;
    s.enemies.clear();
    s.enemies.enabled = this.isHost && coop && s.isCity;
    if (this.isHost && coop) {
      s.enemies.anchors = this.anchors;
      s.combat.heroes = [s.hero];
      s._cctx.pickHero = (e) => this._pickHero(e);
    }
    this.mode?.attach(s);
    for (const p of this.list()) if (p.slot !== this.mySlot) this._makeRemote(p);
    this.sendT = 0;
    this._snapAt = now();
    this.lastSnap = now();
    this._spawnMe(true);
    this.ui.attached?.(s);
  }

  detach() {
    if (this.s?.arena?.dayNight) this.s.arena.dayNight.forced = null;
    const s = this.s;
    if (!s) return;
    this.mode?.detach();
    this.mode = null;
    for (const p of this.list()) {
      p.rp?.dispose();
      p.rp = null;
    }
    for (const e of this.ghosts.values()) e.gone = true;
    this.ghosts.clear();
    s.shadows.clear();
    s.shadows.clearOthers();
    s.enemies.clear();
    s.enemies.anchors = null;
    s.enemies.capMul = 1;
    s.enemies.enabled = s.isCity && new URLSearchParams(location.search).get('enemies') !== 'off';
    s.events.enabled = s.isCity;
    s.missions.enabled = s.isCity;
    s.combat.net = null;
    s.combat.heroes = null;
    s.combat.frozen = false;
    this.timeHeld = false;
    s._cctx.pickHero = null;
    if (this._wrapped) {
      this._wrapped.play = this._wrapped._play;
      this._wrapped = null;
    }
    s.net = null;
    this.s = null;
  }

  _makeRemote(p) {
    if (!this.s || p.rp || p.slot === this.mySlot) return;
    p.rp = new RemotePlayer(this.s, { slot: p.slot, pid: p.pid, name: p.name, hero: p.hero, scheme: p.scheme, team: p.team });
    p.rp.setHittable(this._hittable(p));
  }

  _hittable(p) {
    if (this.mode) return this.mode.hittable(p);
    const st = this.settings;
    if (st.mode === 'pvp') return st.pvpType !== 'team' || p.team !== this.players[this.mySlot]?.team;
    return !!st.ff;
  }

  /** Can my attack hit this (net) target? */
  canHit(t) {
    if (t.ghost) return true;
    const rp = t.netPlayer;
    if (!rp || rp.ko > 0 || rp.invuln) return false;
    if (this.mode) return this.mode.canHit(t);
    return true;
  }

  get coop() { return this.settings.mode === 'coop'; }
  get pvp() { return this.settings.mode === 'pvp'; }
  /** Any of the party games (modes.js, arcade.js). */
  get party() { return !this.coop && !this.pvp; }

  /** Where I (re)appear: start quay in co-op, the arena in PvP. */
  spawnPoint(out = {}) {
    const s = this.s;
    const slot = Math.max(0, this.mySlot);
    if (this.mode) return this.mode.spawnPoint(out);
    if (this.pvp) {
      const a = ARENAS[this.settings.arena] || ARENAS.docks;
      const n = Math.max(2, this.list().length);
      const ang = (slot / n) * Math.PI * 2 + rnd(-0.3, 0.3);
      const d = a.r * rnd(0.35, 0.6);
      out.x = a.x + Math.cos(ang) * d;
      out.z = a.z + Math.sin(ang) * d;
      out.y = s.arena.world.groundHeight(out.x, out.z, 0.4, a.maxY) + 0.2;
      out.heading = Math.atan2(a.x - out.x, -(a.z - out.z));
      return out;
    }
    const st = PLACES.start;
    out.x = st.x + (slot % 4) * 2.6;
    out.z = st.z + Math.floor(slot / 4) * 2.6 - 4;
    out.y = 0.2;
    out.heading = st.heading;
    return out;
  }

  /** Co-op: back at the nearest lit beacon (or the quay). */
  respawnPoint() {
    if (this.pvp || this.mode) return this.spawnPoint();
    const p = this.s.ctrl.pos;
    let best = null, bd = Infinity;
    for (const b of BEACONS) {
      if (!mapState.isLit(b.id)) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) { bd = d; best = b; }
    }
    if (!best) return this.spawnPoint();
    const y = this.s.arena.world.groundHeight(best.x + 6, best.z + 6, 0.4, 3);
    return { x: best.x + 6, y: y + 0.2, z: best.z + 6, heading: 0 };
  }

  _spawnMe(first) {
    const s = this.s;
    const sp = this.spawnPoint();
    s.ctrl.teleport(sp.x, sp.y, sp.z, sp.heading);
    s.cam.snapBehind(s.ctrl.pos, sp.heading, s.hero.eyeHeight);
    this._teleported = true;
    if (this.mode) return; // party games announce your role themselves
    if (first && this.pvp) {
      const a = ARENAS[this.settings.arena];
      s.hud?.showAlert('PvP: ' + a.name, this.settings.pvpType === 'team' ? `Team battle \u00b7 first team to ${this.settings.koTarget} KOs` : `Free-for-all \u00b7 first to ${this.settings.koTarget} KOs`, 'alert');
    } else if (first) s.hud?.showAlert('Co-op', 'Explore Novaport together!', 'beacon');
  }

  /** Host: enemies go for the nearest player they can see. */
  _pickHero(e) {
    const s = this.s;
    let best = s.hero, bd = Infinity;
    const p = e.position;
    if (s.hero.ko <= 0) bd = (s.hero.ctrl.pos.x - p.x) ** 2 + (s.hero.ctrl.pos.z - p.z) ** 2;
    for (const pl of this.players) {
      const rp = pl?.rp;
      if (!rp || !rp.has || rp.ko > 0) continue;
      const d = (rp.ctrl.pos.x - p.x) ** 2 + (rp.ctrl.pos.z - p.z) ** 2;
      if (d < bd) { bd = d; best = rp; }
    }
    return best;
  }

  // ------------------------------------------------------------------ fixed step
  preStep(dt) {
    const s = this.s;
    if (!s) return;
    const t = now();
    // keep the local hero's animation actions flowing to the others
    const rig = s.hero.rig;
    if (this._wrapped !== rig) {
      if (this._wrapped) this._wrapped.play = this._wrapped._play;
      rig._play = rig.play;
      rig.play = (name, dur) => {
        this._act = ACTION_ID[name] || 0;
        this._actSeq = (this._actSeq + 1) & 255;
        rig._play(name, dur);
      };
      this._wrapped = rig;
    }
    const heroes = s.combat.heroes;
    if (heroes) heroes.length = 1;
    if (heroes) heroes[0] = s.hero;
    this.anchors.length = 0;
    let remoteFrozen = false;
    for (const p of this.players) {
      const rp = p?.rp;
      if (!rp) continue;
      rp.step(dt, t);
      if (rp.has) {
        if (heroes) heroes.push(rp);
        this.anchors.push(rp.ctrl.pos);
        rp.takeDamage ??= (d, x, z, kb, by) => {
          // show the host who is hitting their friend
          if (by?.alive && by.position) this.s.fx.ring(by.position.x, by.position.y + 0.15, by.position.z, 0.5, 2.2, 0.5, 0xff3030, 1.2, 3);
          return this._damagePlayer(p.slot, d, x, z, kb, -1);
        };
        if (rp.state & S_FROZEN) remoteFrozen = true;
      }
    }
    // Eclipse's TIME FREEZE from any player stops the world and every other player
    // (on every device: the guests' own cars and people stop too). The Eclipse who froze it moves on.
    const mine = !!(s.hero.state?.frozen || s.hero.state?.back);
    s.combat.frozen = mine || remoteFrozen;
    this.timeHeld = remoteFrozen && !mine;
    if (this.isHost) {
      // more players, more enemies (but no more than for 8 players, so the host's device keeps up)
      s.enemies.capMul = this.coop ? 1 + 0.35 * (Math.min(8, this.count()) - 1) : 1;
    } else this._ghostStep(t);
  }

  postStep(dt) {
    const s = this.s;
    if (!s) return;
    this.sendT += dt;
    if (this.sendT >= SEND_DT) {
      this.sendT %= SEND_DT;
      if (this.isHost) this._sendSnapshots();
      else this._sendState();
    }
    // ping (client) and connection health
    if (!this.isHost) {
      this._pingT -= dt;
      if (this._pingT <= 0) {
        this._pingT = 2;
        this.transport.send({ t: 'ping', ts: now(), p: this.ping });
      }
      const quiet = now() - this.lastSnap;
      if (!this.closed && quiet > 2500) this._setStatus('Reconnecting\u2026');
      else if (this.status && quiet < 1000) this._setStatus('');
    } else {
      const t = now();
      for (const p of this.players) {
        if (!p) continue;
        if (p.slot === 0) continue;
        // quiet for 12 s: gone (a minute while they are still loading the city and haven't sent a state yet)
        if (p.connected && t - p.lastHeard > (p.last ? 12000 : 60000)) {
          this.transport.drop(p.pid);
          this._hostLeave(p.pid);
        }
        if (!p.connected && t - p.leftAt > 20000 && this.phase === 'game') this.players[p.slot] = undefined;
      }
      if (this.pvp && this.phase === 'game') this._pvpClock(dt);
      if (this.coop) this._eventSync(dt);
    }
    this.mode?.step(dt);
    this._arenaBounds();
    this._coopButtons(dt);
  }

  render(dt) {
    const s = this.s;
    if (!s) return;
    const W = s.gr.width, H = s.gr.height;
    const showHp = this.coop;
    this.mode?.visibility();
    for (const p of this.players) p?.rp?.render(dt, s.camera, W, H, showHp);
    this.mode?.render?.(dt, s.camera);
    this.ui.frame?.(dt);
  }

  // ------------------------------------------------------------------ sending
  _myState(st) {
    const s = this.s, c = s.ctrl, h = s.hero;
    st.slot = Math.max(0, this.mySlot);
    st.x = c.pos.x; st.y = c.pos.y; st.z = c.pos.z;
    st.h = c.heading;
    st.mode = c.mode;
    st.bits = (c.smashing ? P_SMASH : 0) | (c.grounded ? P_GROUNDED : 0) | (h.ko > 0 ? P_KO : 0) | (h.rig.cloaked ? P_CLOAK : 0) | (this._teleported ? P_TELEPORT : 0);
    this._teleported = false;
    st.st = RemotePlayer.stateBits(h);
    st.act = this._act;
    st.actSeq = this._actSeq;
    st.hpF = h.maxHp > 0 ? h.hp / h.maxHp : 1;
    st.ult = Math.min(1, h.ult || 0);
    return st;
  }

  _sendState() {
    const w = this.w.reset();
    w.u8(PKT_STATE);
    w.u16((this.seq = (this.seq + 1) & 0xffff));
    writePlayer(w, this._myState(this._st));
    this.transport.sendBin(w.bytes());
  }

  _sendSnapshots() {
    const s = this.s;
    this.seq = (this.seq + 1) & 0xffff;
    this.kf = (this.kf + 1) % KEYFRAME_EVERY;
    const key = this.kf === 0;
    const mine = this._myState(this._st);
    const enemies = s.enemies.active;
    for (const p of this.players) {
      if (!p || p.slot === 0 || !p.connected || !p.last) continue;
      const w = this.w.reset();
      w.u8(PKT_SNAPSHOT);
      w.u16(this.seq);
      w.u8((key ? 1 : 0) | (s.combat.frozen ? 2 : 0));
      const np = w.o;
      w.u8(0);
      let n = 0;
      writePlayer(w, mine);
      n++;
      for (const q of this.players) {
        if (!q || q.slot === 0 || q.slot === p.slot || !q.last || !q.connected) continue;
        writePlayer(w, q.last);
        n++;
      }
      w.setU8(np, n);
      // enemies near this player: only the ones that changed (all of them once a second)
      const ne = w.o;
      w.u8(0);
      let m = 0;
      const px = p.last.x, pz = p.last.z;
      const cache = p.ecache || (p.ecache = new Map());
      for (let i = 0; i < enemies.length && m < 60; i++) {
        const e = enemies[i];
        const ex = e.position.x, ez = e.position.z;
        if ((ex - px) ** 2 + (ez - pz) ** 2 > NEAR_R * NEAR_R) continue;
        // a fresh number for every appearance: enemies are pooled, so their own ids come round again
        if (!e.netId) e.netId = this._nid = ((this._nid || 0) % 65535) + 1;
        const hash = this._ehash(e);
        if (!key && cache.get(e.netId) === hash) continue;
        cache.set(e.netId, hash);
        this._writeEnemy(w, e);
        m++;
      }
      w.setU8(ne, m);
      if (key && cache.size > 80) cache.clear();
      this.transport.sendBin(p.pid, w.bytes());
    }
  }

  _eflags(e) {
    return (e.alive ? E_ALIVE : 0) | (e.aggro ? E_AGGRO : 0) | (e.flashT > 0 ? E_FLASH : 0) | (e.gripped ? E_GRIP : 0) |
      (e.hasCarry ? E_CARRY : 0) | (e.charging ? E_CHARGING : 0) | (this.s.combat.frozen ? E_FROZEN : 0);
  }

  _ehash(e) {
    const p = e.position;
    const qx = Math.round(p.x * 20), qy = Math.round(p.y * 20), qz = Math.round(p.z * 20);
    const misc = (encAngle8(e.heading) << 0) ^ (this._eflags(e) << 8) ^ ((e.act | 0) << 16) ^ (Math.round((e.moveAmt || 0) * 15) << 20) ^ (Math.round((e.hp / e.maxHp) * 31) << 24);
    return (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791) ^ misc) >>> 0;
  }

  _writeEnemy(w, e) {
    w.u16(e.netId);
    w.u8((KIND_ID[e.kindId] ?? 0) | (e.elite << 5));
    w.u8(e.palSeed & 255);
    w.f32(e.position.x); w.f32(e.position.y); w.f32(e.position.z);
    w.u8(encAngle8(e.heading));
    w.u8(this._eflags(e));
    w.u8(e.act | 0);
    w.u8(Math.round(Math.min(1, e.moveAmt || 0) * 255));
    w.i8(Math.max(-127, Math.min(127, Math.round((e.aimPitch || 0) * 60))));
    w.u8(Math.round(Math.max(0, Math.min(1, e.hp / e.maxHp)) * 255));
  }

  // ------------------------------------------------------------------ receiving
  _hostBin(id, buf) {
    let rec = null;
    for (const p of this.players) if (p && p.pid === id) { rec = p; break; }
    if (!rec) return;
    rec.lastHeard = now();
    if (buf.byteLength < 900 && new Uint8Array(buf)[0] === PKT_SHADES) return this._shades(buf, rec);
    const r = this.r.wrap(buf);
    if (r.left < 3 || r.u8() !== PKT_STATE) return;
    const seq = r.u16();
    if (rec.seq !== undefined && !seqNewer(seq, rec.seq)) return; // late, out-of-order packet
    rec.seq = seq;
    const st = rec.last || (rec.last = { slot: 0, x: 0, y: 0, z: 0, h: 0, mode: 0, bits: 0, st: 0, act: 0, actSeq: 0, hpF: 1, ult: 0 });
    const px = st.x, pz = st.z, had = rec.lastPos !== null;
    readPlayer(r, st);
    st.slot = rec.slot;
    // sanity check (reconciliation): nobody moves faster than the fastest flyer
    const t = now();
    if (had && !(st.bits & P_TELEPORT)) {
      const dtS = Math.max(0.03, (t - rec.lastPos) / 1000);
      const v = Math.hypot(st.x - px, st.z - pz) / dtS;
      if (v > 330) { // Eclipse flying at super speed (150% on STAT CONTROL) tops out near 280
        rec.badT = (rec.badT || 0) + 1;
        if (rec.badT > 6) {
          this.transport.send(rec.pid, { t: 'fix', x: px, y: st.y, z: pz });
          st.x = px; st.z = pz;
          rec.badT = 0;
        }
      } else rec.badT = 0;
    }
    rec.lastPos = t;
    rec.rp?.push(st, t);
  }

  /** Someone's shadow soldiers. rec: who sent it (host only: it passes them on). */
  _shades(buf, rec) {
    const r = this.r.wrap(buf);
    if (r.left < 4) return;
    r.u8();
    const slot = r.u8();
    if (rec && rec.slot !== slot) return;
    if (slot === this.mySlot || this.players[slot]?.hero !== 'eclipse') return;
    if (rec) for (const p of this.players) if (p && p.slot !== 0 && p !== rec && p.connected && p.last) this.transport.sendBin(p.pid, buf);
    try { this.s?.shadows.remote(slot, r); } catch { /* a packet cut short: the next one is on its way */ }
  }

  /** My own soldiers (game/shadows.js, ten times a second while there are any). */
  sendShades(army) {
    const w = this.w.reset();
    army.write(w, Math.max(0, this.mySlot));
    const b = w.bytes();
    if (!this.isHost) return this.transport.sendBin(b);
    for (const p of this.players) if (p && p.slot !== 0 && p.connected && p.last) this.transport.sendBin(p.pid, b);
  }

  /** One of my shadow powers went off: show it to everyone. */
  shadeFx(k, x, y, z, h, n) {
    const q = (v) => Math.round(v * 10) / 10;
    const m = { t: 'shfx', k, x: q(x), y: q(y), z: q(z), h: Math.round(h * 100) / 100, n };
    if (this.isHost) this._broadcast(m);
    else this.transport.send(m);
  }

  _clientBin(buf) {
    if (new Uint8Array(buf, 0, 1)[0] === PKT_SHADES) return this._shades(buf, null);
    const r = this.r.wrap(buf);
    if (r.left < 5 || r.u8() !== PKT_SNAPSHOT) return;
    const seq = r.u16();
    if (this._snapSeq !== undefined && !seqNewer(seq, this._snapSeq)) return;
    this._snapSeq = seq;
    const flags = r.u8();
    const t = now();
    this.lastSnap = t;
    const st = this._st;
    const np = r.u8();
    for (let i = 0; i < np; i++) {
      readPlayer(r, st);
      const p = this.players[st.slot];
      if (p && st.slot !== this.mySlot) {
        if (!p.rp && this.s) this._makeRemote(p);
        p.rp?.push(st, t);
      }
    }
    if (!this.s) return;
    const ne = r.u8();
    const key = (flags & 1) !== 0;
    this._seen = (this._seen + 1) & 0x3fffffff;
    for (let i = 0; i < ne; i++) this._readEnemy(r, t, key);
    if (key) {
      // anything not in a full refresh is gone
      for (const [id, e] of this.ghosts) {
        if (e._seen === this._seen) continue;
        this.ghosts.delete(id);
        if (e.ghost && !e.gone) e.recover();
      }
    }
  }

  _readEnemy(r, t, key) {
    const id = r.u16();
    const kb = r.u8(), kind = KIND_LIST[kb & 31] || 'grunt'; // (never leave out one this version doesn't know: it still hits people)
    const pal = r.u8();
    const x = r.f32(), y = r.f32(), z = r.f32();
    const h = decAngle8(r.u8());
    const f = r.u8();
    const act = r.u8();
    const move = r.u8() / 255;
    const aim = r.i8() / 60;
    const hpF = r.u8() / 255;
    let e = this.ghosts.get(id);
    // knocked out here but up and fighting on the host: never leave it as a body on the floor
    const risen = e && !e.alive && (f & E_ALIVE) !== 0;
    if (e && (e.gone || !e.ghost || e.kindId !== kind || risen)) {
      if (risen && e.ghost) e.gone = true;
      this.ghosts.delete(id);
      e = null;
    }
    if (!e) {
      if (!(f & E_ALIVE)) return; // don't create one just to show it lying down
      e = this.s.enemies.spawnGhost(kind, x, y, z, h, pal, kb >> 5);
      if (!e) return;
      e.netId = id;
      e.nb = e.nb || { t: new Float64Array(6), x: new Float32Array(6), y: new Float32Array(6), z: new Float32Array(6), h: new Float32Array(6), head: 0, n: 0 };
      e.nb.n = 0;
      this.ghosts.set(id, e);
    }
    e._seen = this._seen;
    const b = e.nb;
    // unchanged in a full refresh: don't add a sample (keeps the timing honest)
    const last = (b.head + 5) % 6;
    if (!(key && b.n && b.x[last] === x && b.y[last] === y && b.z[last] === z)) {
      b.t[b.head] = t; b.x[b.head] = x; b.y[b.head] = y; b.z[b.head] = z; b.h[b.head] = h;
      b.head = (b.head + 1) % 6;
      if (b.n < 6) b.n++;
    }
    e.aggro = (f & E_AGGRO) !== 0;
    if (f & E_FLASH) e.flashT = 0.07;
    e.gripped = (f & E_GRIP) !== 0;
    e.hasCarry = (f & E_CARRY) !== 0;
    e.charging = (f & E_CHARGING) !== 0;
    e.act = act;
    e.moveAmt = move;
    e.aimPitch = aim;
    e.hp = Math.max(1, hpF * e.maxHp);
    const alive = (f & E_ALIVE) !== 0;
    if (!alive && e.alive) {
      e.hp = 0;
      e.knockOut();
      const cb = this.s.combat;
      const p = e.position;
      cb.popups.word(p.x, p.y + e.height + 0.9, p.z, 'KO!', '#ff5a3c', true);
      // my hit recently? the knockout counts for me (XP, pickups)
      if (cb.time - e.hitByMe < 3) {
        cb.kos++;
        cb.onKO?.(e);
      }
    }
  }

  /** Client: move the host's enemies along their buffers (100 ms behind). */
  _ghostStep(t) {
    const rt = t - INTERP_MS;
    for (const e of this.ghosts.values()) {
      const b = e.nb;
      if (!b || !b.n) continue;
      let a = -1, c = -1;
      for (let k = 0; k < b.n; k++) {
        const i = (b.head - 1 - k + 12) % 6;
        if (b.t[i] <= rt) { a = i; break; }
        c = i;
      }
      const p = e.position;
      if (a < 0) a = c;
      if (c < 0 || a === c || b.t[c] <= b.t[a]) {
        p.set(b.x[a], b.y[a], b.z[a]);
        e.heading = b.h[a];
      } else {
        const u = Math.min(1, (rt - b.t[a]) / (b.t[c] - b.t[a]));
        p.set(b.x[a] + (b.x[c] - b.x[a]) * u, b.y[a] + (b.y[c] - b.y[a]) * u, b.z[a] + (b.z[c] - b.z[a]) * u);
        let dh = b.h[c] - b.h[a];
        if (dh > Math.PI) dh -= Math.PI * 2;
        if (dh < -Math.PI) dh += Math.PI * 2;
        e.heading = b.h[a] + dh * u;
      }
      e.grounded = true;
    }
  }

  // ------------------------------------------------------------------ hits and damage
  /** My attack landed on a net target (an enemy on the host, or another player). */
  hit(t, dmg, o, fx, fz) {
    const msg = { t: 'hit', d: Math.round(dmg * 10) / 10, x: Math.round(fx * 10) / 10, z: Math.round(fz * 10) / 10, o: this._opts(o) };
    if (t.ghost) msg.e = t.netId;
    else if (t.netPlayer) msg.p = t.netPlayer.slot;
    else return;
    if (this.isHost) this._applyHit(this.players[0], msg);
    else this.transport.send(msg);
  }

  _opts(o) {
    const r = {};
    for (const k of ['kb', 'up', 'stun', 'slow', 'slowT', 'glam', 'dotT', 'dotDps', 'tick', 'dot', 'noStop']) if (o[k] !== undefined) r[k] = o[k];
    if (o.pop) r.pop = String(o.pop).slice(0, 12);
    return r;
  }

  /** Host: a player's hit. */
  _applyHit(rec, m) {
    const s = this.s;
    if (!s || !rec) return;
    const d = Math.max(0, Math.min(10000, +m.d || 0));
    const o = m.o && typeof m.o === 'object' ? m.o : NO;
    const from = rec.slot === 0 ? s.ctrl.pos : rec.last;
    if (m.e !== undefined) {
      const e = s.enemies.active.find((q) => q.netId === m.e && !q.ghost);
      if (!e || !e.alive) return;
      if (from && Math.hypot(e.position.x - from.x, e.position.z - from.z) > 90) return; // can't reach that
      s.combat.damage(e, d, o, +m.x || e.position.x, +m.z || e.position.z + 0.01, rec.rp || s.hero);
      return;
    }
    if (m.p !== undefined) {
      const victim = this.players[m.p];
      if (!victim) return;
      if (this.mode) return this.mode.hostHit(rec, m.p | 0);
      if (!this.pvp && !this.settings.ff) return;
      if (this.pvp && this.settings.pvpType === 'team' && victim.team === rec.team) return;
      this._damagePlayer(m.p, d, +m.x, +m.z, o.kb ?? 6, rec.slot, rec.hero === 'eclipse' ? Math.min(2, +o.stun || 0) : 0);
    }
  }

  /** Host: hurt a player (enemy hit or another player's attack). */
  _damagePlayer(slot, d, x, z, kb, by, awe = 0) {
    if (slot === 0) return this._hurtMe(d, x, z, kb, by, awe);
    const p = this.players[slot];
    if (!p?.connected) return false;
    this.transport.send(p.pid, { t: 'dmg', d: Math.round(d * 10) / 10, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, kb, by, awe: awe || undefined });
    return true;
  }

  _hurtMe(d, x, z, kb, by, awe = 0) {
    const h = this.s?.hero;
    if (!h) return false;
    if (by >= 0) {
      this.lastHitBy = by;
      this.lastHitAt = now();
    }
    const hp = h.hp;
    const hit = h.takeDamage(d, x, z, kb, null, 'p' + by + ':' + Math.round(kb));
    if (hit && kb < 0 && h.ko <= 0) { // Eclipse's SINK: dragged off my feet towards it
      const c = h.ctrl, dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz) || 1, sp = Math.min(14, 4 + d * 1.3) + kb;
      if (sp > 0) { c.vel.x += (dx / d) * sp; c.vel.z += (dz / d) * sp; }
      if (d > 2) { c.vel.y = Math.max(c.vel.y, 5); c.pos.y += 0.06; c.grounded = false; c.mode = c.mode === MODE_GROUND ? MODE_AIR : c.mode; }
    }
    if (hit && awe > 0 && h.def.id !== 'eclipse') {
      if (h.awe <= 0) this.s.hud?.say('So\u2026 many\u2026 stars\u2026', 1600);
      h.awe = Math.max(h.awe, awe);
    }
    // what Eclipse does can't be undone by Timepuh's REWIND
    if (h.hp < hp && by >= 0 && this.players[by]?.hero === 'eclipse') h.def.powers.scar?.(h, hp - h.hp);
    return hit;
  }

  /** My hero was knocked out (session calls this). */
  onLocalKO() {
    const s = this.s;
    s.cam.setLockTarget(null);
    s.lockIndex = -1;
    if (this.pvp) {
      s.hero.ko = 3;
      s.cam.cinematic(2.6);
      s.hud?.showKO(true);
      const by = now() - this.lastHitAt < 6000 ? this.lastHitBy : -1;
      if (this.isHost) this._scoreKO(0, by);
      else this.transport.send({ t: 'ko', by });
      return;
    }
    // co-op: down for 10 s; a teammate can revive you
    s.hero.ko = 10;
    s.hud?.showKO(true);
    this.ui.downed?.(true);
  }

  /** My hero is back after a knockout (session respawn). */
  respawned() {
    this._teleported = true;
    this.ui.downed?.(false);
  }

  // ------------------------------------------------------------------ game messages
  _gameMsg(rec, m) {
    const s = this.s;
    if (this.mode && typeof m.t === 'string' && m.t.length > 2 && m.t[0] === 'm') {
      this.mode.msg(rec, m);
      return;
    }
    switch (m.t) {
      // ---- host receives
      case 'hit':
        if (this.isHost) this._applyHit(rec, m);
        break;
      case 'ko':
        if (this.isHost) this._scoreKO(rec.slot, m.by | 0);
        break;
      case 'frz':
        break; // carried in the state bits
      case 'revive':
        if (!this.isHost) break;
        if (m.slot === 0) this._revived(rec.slot);
        else if (this.players[m.slot]) this.transport.send(this.players[m.slot].pid, { t: 'revived', by: rec.slot });
        break;
      case 'tu':
        if (this.isHost) this._teamUltPress(rec.slot);
        break;
      case 'hero':
        if (!this.isHost) { // the host says who swapped
          const p = this.players[m.slot];
          if (p && HEROES[m.hero]) {
            p.hero = m.hero;
            p.scheme = m.scheme | 0;
            this._heroChanged(p);
          }
          break;
        }
        if (!HEROES[m.hero] || (m.hero === 'eclipse' && !this.settings.allowEclipse)) break;
        rec.hero = m.hero;
        rec.scheme = m.scheme | 0;
        this._broadcast({ t: 'hero', slot: rec.slot, hero: rec.hero, scheme: rec.scheme });
        this._heroChanged(rec);
        break;
      // ---- clients receive
      case 'dmg':
        this._hurtMe(+m.d || 0, +m.x, +m.z, Number.isFinite(m.kb) ? m.kb : 4, m.by ?? -1, Math.min(2, +m.awe || 0));
        break;
      case 'fix':
        if (s) {
          s.ctrl.teleport(+m.x, +m.y, +m.z, s.ctrl.heading);
          this._teleported = true;
        }
        break;
      case 'revived':
        this._revived(m.by);
        break;
      case 'score':
        this._applyScores(m.sc);
        if (m.v !== undefined) this._killfeed(m.v, m.by);
        break;
      case 'pvp':
        this.pvpLeft = m.left;
        this._applyScores(m.sc);
        break;
      case 'tufire':
        this._teamUltFire();
        break;
      case 'tuwait':
        s?.hud?.say(`TEAM ULTIMATE: ${m.n}/${m.of} ready\u2026`, 1500);
        break;
      case 'joined':
        if (m.p) {
          const p = this.players[m.p.slot] || (this.players[m.p.slot] = { rp: null });
          Object.assign(p, m.p);
          this._makeRemote(p);
        }
        break;
      case 'left': {
        const p = this.players[m.slot];
        if (p) {
          p.rp?.dispose();
          p.rp = null;
          this.ui.toast?.(m.kicked ? `${p.name} was removed from the game` : `${p.name} left the game`);
          this.players[m.slot] = undefined;
          emit('mp-players');
        }
        break;
      }
      case 'settings':
        if (!this.isHost && m.settings && typeof m.settings === 'object') {
          const old = { ...this.settings };
          this.settings = { ...this.settings, ...m.settings };
          this._settingsChanged(old);
        }
        break;
      case 'bld':
        // a building came down on another player's screen: the host passes it on
        if (this.isHost) this._broadcast(m, rec.slot);
        s?.buildings.collapseRemote(m.i | 0, +m.x, +m.z);
        break;
      case 'shfx':
        // an Eclipse's shadow power, to look at (the hits come separately)
        if (this.isHost) {
          if (rec.hero !== 'eclipse') break;
          this._broadcast(m, rec.slot);
        }
        if (typeof m.k === 'string' && [m.x, m.y, m.z, m.h].every(Number.isFinite)) s?.shadows.showFx(m.k, m.x, m.y, m.z, m.h, Math.min(5, +m.n || 0));
        break;
      case 'scan': {
        // Eclipse's VOID is scanning someone. The host checks it's allowed and passes it on;
        // whoever is being scanned answers with their live numbers.
        if (this.isHost) this._scanPass(rec, m.to | 0, !!m.w);
        else this._scanned(m.by | 0, !!m.w);
        break;
      }
      case 'scanr':
        if (this.isHost) this._scanBack(rec, m.to | 0, m);
        else s?.voidAI?.players.answer(m.of | 0, m);
        break;
      case 'unbld':
        // Eclipse rewound time: these stand again (in case this device couldn't go back as far)
        if (!Array.isArray(m.l)) break;
        if (this.isHost) this._broadcast(m, rec.slot);
        for (const i of m.l.slice(0, 20)) s?.buildings.standAgain(i | 0);
        break;
      case 'alert':
        s?.hud?.showAlert(m.title, m.sub, m.kind || 'alert');
        // guests: the host runs the events, so VOID hears about them here
        if (m.kind === 'win') emit('void', 'eventWin');
        else if (m.kind === 'fail') emit('void', 'eventFail');
        else {
          const type = eventType(m.title);
          if (type) emit('void', 'ev_' + type);
        }
        break;
      case 'ev':
        this._evMirror(m);
        break;
      case 'xp':
        s?.gainXp(m.n | 0, true);
        if (m.why) s?.combat.popups.word(s.ctrl.pos.x, s.ctrl.pos.y + 2.6, s.ctrl.pos.z, `+${m.n} XP`, '#7cff6a', true);
        break;
    }
  }

  // ------------------------------------------------------------------ VOID scans
  /** I'm Eclipse and I'm scanning this player. warn: the scan is just starting. */
  scanAsk(slot, warn) {
    if (this.isHost) this._scanPass(this.players[0], slot, warn);
    else this.transport.send({ t: 'scan', to: slot, w: warn ? 1 : 0 });
  }

  /** Host: may this player scan that one? Then ask them. */
  _scanPass(rec, to, warn) {
    const st = this.settings, p = this.players[to];
    if (rec.hero !== 'eclipse' || !st.allowScan || st.mode === 'hns' || st.mode === 'sab') return;
    if (!p || !p.connected && to !== 0 || to === rec.slot) return;
    const t = now();
    if (t - (rec.scanAt || -1e9) < 250) return;
    rec.scanAt = t;
    (p.scanBy || (p.scanBy = {}))[rec.slot] = t;
    if (to === 0) this._scanned(rec.slot, warn);
    else this.transport.send(p.pid, { t: 'scan', by: rec.slot, w: warn ? 1 : 0 });
  }

  /** I'm being scanned: warn me (by an opponent), and answer. */
  _scanned(by, warn) {
    const s = this.s;
    if (!s?.hero) return;
    if (warn && !this.coop && s.hud) {
      const a = this.players[by], me = this.players[this.mySlot];
      if (!(this.pvp && this.settings.pvpType === 'team' && a?.team === me?.team)) scanWarning(s.hud.el);
    }
    const v = liveOf(s);
    if (this.isHost) this._scanBack(this.players[0], by, v);
    else this.transport.send({ t: 'scanr', to: by, ...v });
  }

  /** Host: an answer, for whoever asked in the last few seconds. An Eclipse's never holds anything. */
  _scanBack(rec, to, m) {
    if (now() - (rec.scanBy?.[to] ?? -1e9) > 3000) return;
    const v = rec.hero === 'eclipse' ? { r: 1 } : cleanLive(m);
    if (to === 0) this.s?.voidAI?.players.answer(rec.slot, v);
    else if (this.players[to]) this.transport.send(this.players[to].pid, { t: 'scanr', of: rec.slot, ...v });
  }

  _heroChanged(p) {
    if (p.slot === this.mySlot) return;
    p.rp?.dispose();
    p.rp = null;
    this._makeRemote(p);
  }

  /** I brought building i down: everyone else's city loses it too. */
  buildingDown(i, x, z) {
    const m = { t: 'bld', i, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
    if (this.isHost) this._broadcast(m);
    else this.transport.send(m);
  }

  /** My REWIND put these buildings back up. */
  buildingsBack(l) {
    const m = { t: 'unbld', l };
    if (this.isHost) this._broadcast(m);
    else this.transport.send(m);
  }

  /** My hero changed (hero swap at a beacon). */
  heroSwapped(id, scheme) {
    const me = this.players[this.mySlot];
    if (me) { me.hero = id; me.scheme = scheme; }
    if (this.isHost) this._broadcast({ t: 'hero', slot: 0, hero: id, scheme });
    else this.transport.send({ t: 'hero', hero: id, scheme });
  }

  _revived(by) {
    const s = this.s;
    if (!s || s.hero.ko <= 0) return;
    const h = s.hero;
    h.ko = 0;
    h.hp = Math.round(h.maxHp * 0.5);
    h.invuln = 2;
    s.hud?.showKO(false);
    this.ui.downed?.(false);
    s.fx.ring(s.ctrl.pos.x, s.ctrl.pos.y + 0.2, s.ctrl.pos.z, 0.3, 3, 0.5, 0x7cff6a, 1.5);
    const who = this.players[by]?.name || 'A teammate';
    s.hud?.showAlert('REVIVED!', `${who} got you back up`, 'win');
  }

  // ------------------------------------------------------------------ co-op: revive + team ultimate
  /**
   * Called by the session's ACTION button logic. Next to a knocked-out teammate the
   * button becomes REVIVE: hold it for a second and a half. Returns true when it took the button.
   */
  reviveCtx(down) {
    const s = this.s;
    if (this.mode) return this.mode.ctx(down);
    if (!this.coop || down) {
      this._reviveT = 0;
      return false;
    }
    let near = null;
    const p = s.ctrl.pos;
    for (const pl of this.players) {
      const rp = pl?.rp;
      if (!rp || rp.ko <= 0) continue;
      if (Math.hypot(rp.ctrl.pos.x - p.x, rp.ctrl.pos.z - p.z) < 3.2 && Math.abs(rp.ctrl.pos.y - p.y) < 2.5) { near = pl; break; }
    }
    if (!near) {
      this._reviveT = 0;
      return false;
    }
    consume('context');
    if (input.btn.context.held) {
      this._reviveT += 1 / 60;
      if (this._reviveT >= 1.5) {
        this._reviveT = 0;
        if (this.isHost) this.transport.send(near.pid, { t: 'revived', by: 0 });
        else this.transport.send({ t: 'revive', slot: near.slot });
        near.rp.ko = 0;
        s.hud?.say(`Up you get, ${near.name}!`, 1500);
      }
    } else this._reviveT = 0;
    const pct = Math.round((this._reviveT / 1.5) * 100);
    s._setCtx(pct > 0 ? `REVIVE ${pct}%` : 'REVIVE');
    return true;
  }

  _coopButtons() {
    const s = this.s;
    const b = s.buttons;
    if (!b) return;
    // TEAM appears when every player's ultimate is charged (co-op, 2+ players)
    let all = this.coop && this.count() > 1 && (s.hero.ult || 0) >= 0.999;
    if (all) for (const p of this.players) if (p?.rp && (!p.rp.has || p.rp.ult < 0.99)) all = false;
    if (all !== this.tuReady) {
      this.tuReady = all;
      b.setVisible('team', all);
      if (all) s.hud?.say('Everyone\u2019s ultimate is charged: press TEAM together!', 2200);
    }
    if (consume('team') && all) {
      if (this.isHost) this._teamUltPress(0);
      else this.transport.send({ t: 'tu' });
      b.get('team')?.setActive(true);
    }
  }

  _teamUltPress(slot) {
    const t = now();
    this.tuPress.set(slot, t);
    for (const [k, v] of this.tuPress) if (t - v > 5000 || !this.players[k]) this.tuPress.delete(k);
    const of = this.list().length;
    if (this.tuPress.size >= of) {
      this.tuPress.clear();
      this._broadcast({ t: 'tufire' });
      this._teamUltFire();
    } else this._broadcast({ t: 'tuwait', n: this.tuPress.size, of });
  }

  /** Everyone pressed TEAM: a huge combined blast around every player. */
  _teamUltFire() {
    const s = this.s;
    if (!s) return;
    const h = s.hero, p = s.ctrl.pos;
    h.ult = 0;
    sfx('team');
    s.buttons?.get('team')?.setActive(false);
    s._flash(1);
    s.shake.add(1.2);
    s.cam.cinematic(1.6);
    s.hud?.showAlert('TEAM ULTIMATE!', 'Novaport\u2019s heroes strike together', 'win');
    s.fx.ring(p.x, p.y + 1, p.z, 0.5, 40, 0.8, 0xffd23f, 3, 3, true, 0);
    s.fx.burst(p.x, p.y + 1, p.z, 100, 30, 1, 0.25, 0xffd23f);
    s.fx.burst(p.x, p.y + 1, p.z, 60, 24, 1, 0.2, 0x7cd4ff);
    // my blast: everything near me (the host applies it to its enemies)
    const ts = s.combat.targets;
    for (let i = ts.length - 1; i >= 0; i--) {
      const t = ts[i];
      if (!t.alive || t.netPlayer) continue;
      const dx = t.position.x - p.x, dz = t.position.z - p.z;
      if (dx * dx + dz * dz > 55 * 55) continue;
      s.combat.damage(t, 400, TEAM_HIT, p.x, p.z + 0.01);
    }
    s.combat.area(p.x, p.y + 1, p.z, 40, 80, TEAM_HIT);
  }

  // ------------------------------------------------------------------ PvP
  _scoreKO(victim, by) {
    const v = this.players[victim];
    if (!v) return;
    v.deaths++;
    const k = this.players[by];
    if (k && by !== victim) k.score++;
    const sc = this._scoreList();
    this._broadcast({ t: 'score', v: victim, by, sc });
    this._killfeed(victim, by);
    this.ui.scores?.();
    this._checkKoWin();
  }

  /** Host: has someone (or a team) reached the knockout target? */
  _checkKoWin() {
    const st = this.settings;
    if (st.pvpType === 'team') {
      const t = [0, 0];
      for (const p of this.list()) t[p.team] += p.score;
      if (t[0] >= st.koTarget || t[1] >= st.koTarget) this._endPvp();
    } else if (this.list().some((p) => p.score >= st.koTarget)) this._endPvp();
  }

  _scoreList() {
    return this.list().map((p) => [p.slot, p.score, p.deaths, p.ping]);
  }

  _applyScores(sc) {
    if (!Array.isArray(sc)) return;
    for (const [slot, score, deaths, ping] of sc) {
      const p = this.players[slot];
      if (p) { p.score = score; p.deaths = deaths; p.ping = ping; }
    }
    this.ui.scores?.();
  }

  _killfeed(victim, by) {
    const v = this.players[victim], k = this.players[by];
    if (!v) return;
    const text = k && by !== victim ? `${k.name} knocked out ${v.name}!` : `${v.name} was knocked out`;
    this.ui.toast?.(text);
  }

  _pvpClock(dt) {
    this.pvpLeft -= dt;
    this._pvpT -= dt;
    if (this._pvpT <= 0) {
      this._pvpT = 1;
      for (const p of this.list()) if (p.slot === 0) p.ping = 0;
      this._broadcast({ t: 'pvp', left: Math.max(0, Math.round(this.pvpLeft)), sc: this._scoreList() });
      this.ui.scores?.();
    }
    if (this.pvpLeft <= 0 && this.phase === 'game') this._endPvp();
  }

  _endPvp() {
    if (this.phase !== 'game') return;
    this.phase = 'ended';
    const l = this.list();
    let info;
    if (this.settings.pvpType === 'team') {
      const t = [0, 0];
      for (const p of l) t[p.team] += p.score;
      const team = t[0] === t[1] ? -1 : t[0] > t[1] ? 0 : 1;
      const best = l.filter((p) => team < 0 || p.team === team).sort((a, b) => b.score - a.score)[0];
      info = { team, teamScores: t, slot: best?.slot ?? 0 };
    } else {
      const best = [...l].sort((a, b) => b.score - a.score || a.deaths - b.deaths)[0];
      info = { slot: best.slot };
    }
    const w = this.players[info.slot];
    info.name = w?.name;
    info.hero = w?.hero;
    info.scores = this._scoreList();
    this._broadcast({ t: 'end', why: 'win', info });
    this._ended({ why: 'win', info });
  }

  _ended(m) {
    this.phase = 'ended';
    if (m.why === 'win') {
      this._applyScores(m.info.scores);
      this.ui.winner?.(m.info);
      return;
    }
    this.closed = true;
    this.ui.ended?.(m.why === 'host' ? 'The host ended the game. Your XP and unlocks are saved.' : m.msg || 'The game is over.', null);
  }

  /** Host: everyone back to the lobby for another round. */
  backToLobby() {
    if (!this.isHost) return;
    this.phase = 'lobby';
    for (const p of this.list()) if (p.slot !== 0) p.ready = false;
    this._broadcast({ t: 'lobbyAgain', players: this.lobbyInfo() });
  }

  _arenaBounds() {
    if (!this.pvp) return;
    const s = this.s, c = s.ctrl;
    const a = ARENAS[this.settings.arena];
    if (!a || s.hero.ko > 0) return;
    const dx = c.pos.x - a.x, dz = c.pos.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d > a.r) {
      c.pos.x = a.x + (dx / d) * a.r;
      c.pos.z = a.z + (dz / d) * a.r;
      c.vel.x *= -0.3;
      c.vel.z *= -0.3;
      if (!this._warnT || now() - this._warnT > 2500) {
        this._warnT = now();
        s.hud?.say('Stay in the arena!', 1200);
      }
    }
    if (a.floor !== undefined && c.pos.y < a.floor) {
      // fell off the Sky Fortress: that's a knockout
      s.hero.invuln = 0;
      s.hero.takeDamage(9999, c.pos.x, c.pos.z, 0, null);
      this._spawnMe(false);
    }
    if (a.maxY < 10 && c.mode === MODE_FLY && c.pos.y - c.groundY > 60) c.vel.y = Math.min(c.vel.y, -4);
  }

  // ------------------------------------------------------------------ co-op events
  /** Host: tell everyone about the current random event. */
  _eventSync(dt) {
    const ev = this.s.events.ev;
    const key = ev ? `${ev.def.title}|${ev.obj}|${Math.round((ev.limit > 0 ? ev.left / ev.limit : -1) * 20)}` : '';
    this._evT -= dt;
    if (key === this._lastEv && this._evT > 0) return;
    this._lastEv = key;
    this._evT = 2;
    const e = this.s.events;
    this._broadcast(ev ? { t: 'ev', on: 1, title: ev.def.title, obj: ev.obj, f: ev.limit > 0 ? +(ev.left / ev.limit).toFixed(2) : -1, x: +e.mx.toFixed(1), y: +e.my.toFixed(1), z: +e.mz.toFixed(1) } : { t: 'ev', on: 0 });
  }

  /** Host: an event started or ended (events.js calls these). */
  eventAlert(title, sub, kind) {
    if (this.isHost && this.coop) this._broadcast({ t: 'alert', title, sub, kind });
  }

  eventXp(n) {
    if (this.isHost && this.coop) this._broadcast({ t: 'xp', n, why: 'event' });
  }

  /** Client: show the host's event (marker, waypoint, objective, timer). */
  _evMirror(m) {
    const ev = this.s?.events;
    if (!ev) return;
    if (!m.on) {
      if (ev.ev) {
        ev.ev = null;
        ev.marker.visible = false;
        this.s.hud?.setEvent(null);
        this.s.hud?.setMarker(false);
      }
      return;
    }
    if (!ev.ev || ev.ev.def.title !== m.title) {
      ev.ev = { def: { title: m.title, xp: 0 }, obj: '', limit: 0, left: 0, mirror: true, enemies: [], props: [], civs: [] };
      ev.marker.visible = true;
      this.s.hud?.setEvent(m.title);
    }
    ev.ev.obj = m.obj || '';
    ev.ev.limit = m.f >= 0 ? 1 : 0;
    ev.ev.left = Math.max(0, m.f);
    ev.mx = m.x; ev.my = m.y; ev.mz = m.z;
  }

  // ------------------------------------------------------------------ leaving
  /** Leave (or, as host, end) the game. */
  leave() {
    if (this.closed) return;
    if (this.isHost) this._broadcast({ t: 'end', why: 'host' });
    this.closed = true;
    setTimeout(() => this.close(), 150);
  }

  close() {
    this.closed = true;
    this.detach();
    this.transport?.close();
    this.transport = null;
  }

  // ------------------------------------------------------------------ info for the UI
  _info(p) {
    return { slot: p.slot, name: p.name, hero: p.hero, scheme: p.scheme, team: p.team, ready: p.ready };
  }

  connectionQuality() {
    if (this.isHost) return 'good';
    if (this.status) return 'lost';
    return this.ping > 180 ? 'weak' : 'good';
  }
}

const TEAM_HIT = { kb: 14, up: 8, pop: 'TEAM!', noStop: true };
