// Connections for multiplayer. Nothing here runs (and PeerJS isn't even loaded) until
// the player has chosen multiplayer and confirmed it.
//
// Peer-to-peer WebRTC via PeerJS: each player opens two data channels to the host,
//   'rel'  reliable + ordered, JSON   (lobby, hits, chat, events)
//   'fast' unordered, raw binary      (positions and snapshots, ~20 per second)
// If WebRTC can't connect (some school networks block it) and a relay server is set up
// (VITE_RELAY_URL at build time, or ?relay=wss://... once), the same messages go
// through the tiny WebSocket relay in /server instead.

const PREFIX = 'novaport-heroes-v1-';
const CONNECT_TIMEOUT = 12000;

function params() {
  return new URLSearchParams(location.search);
}

/** PeerJS options: the free public PeerJS server, or ?peerserver=host:port for local tests. */
function peerOpts() {
  const ps = params().get('peerserver');
  const o = { debug: params().has('peerdebug') ? 3 : 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } };
  if (ps) {
    const [host, port] = ps.split(':');
    Object.assign(o, { host, port: +port || 9000, path: '/', secure: false });
  }
  return o;
}

/** Relay server URL, if one is configured. */
export function relayUrl() {
  const p = params().get('relay');
  if (p) {
    try { localStorage.setItem('nvp.relay', p); } catch { /* ignore */ }
    return wsUrl(p);
  }
  let stored = '';
  try { stored = localStorage.getItem('nvp.relay') || ''; } catch { /* ignore */ }
  return wsUrl(stored || import.meta.env.VITE_RELAY_URL || '');
}

/** Accept the address Render shows (https://...) as well as wss://...; no trailing slash. */
function wsUrl(u) {
  u = String(u).trim().replace(/\/+$/, '');
  if (!u) return '';
  if (/^https:\/\//i.test(u)) return 'wss://' + u.slice(8);
  if (/^http:\/\//i.test(u)) return 'ws://' + u.slice(7);
  if (!/^wss?:\/\//i.test(u)) return 'wss://' + u;
  return u;
}

async function loadPeer() {
  const m = await import('peerjs');
  return m.Peer || m.default;
}

function niceError(e) {
  const t = e?.type || '';
  if (t === 'peer-unavailable') return 'No game with that code. Check the code and try again.';
  if (t === 'unavailable-id') return 'unavailable-id';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Can\u2019t reach the connection server. Check the internet connection.';
  if (t === 'browser-incompatible') return 'This browser can\u2019t play online.';
  return e?.message || 'Connection failed';
}

// ------------------------------------------------------------------ host
export class HostTransport {
  /** h: { onJoin(id), onLeave(id), onMsg(id, obj), onBin(id, ArrayBuffer), onError(msg) } */
  constructor(h) {
    this.h = h;
    this.peer = null;
    this.ws = null;
    this.links = new Map(); // id -> { rel, fast, relay: bool, idx }
    this.closed = false;
  }

  async open(code) {
    const Peer = await loadPeer();
    await new Promise((resolve, reject) => {
      let opened = false;
      const peer = new Peer(PREFIX + code, peerOpts());
      this.peer = peer;
      const timer = setTimeout(() => { if (!opened) reject(new Error('Can\u2019t reach the connection server. Check the internet connection.')); }, CONNECT_TIMEOUT + 3000);
      peer.on('open', () => {
        opened = true;
        clearTimeout(timer);
        resolve();
      });
      peer.on('error', (e) => {
        if (!opened) {
          clearTimeout(timer);
          reject(new Error(niceError(e)));
        } else if (e?.type !== 'peer-unavailable') this.h.onError?.(niceError(e));
      });
      // lost the matchmaking server: existing games keep going, new joins need it back
      peer.on('disconnected', () => { if (!this.closed) setTimeout(() => !this.closed && !peer.destroyed && peer.reconnect(), 1500); });
      peer.on('connection', (conn) => this._incoming(conn));
    });
    const relay = relayUrl();
    if (relay) this._openRelay(relay, code);
  }

  _incoming(conn) {
    const id = conn.peer;
    let link = this.links.get(id);
    if (!link) {
      link = { rel: null, fast: null, relay: false };
      this.links.set(id, link);
    }
    if (conn.label === 'fast') {
      link.fast = conn;
      conn.on('data', (d) => this.h.onBin(id, d));
      return;
    }
    link.rel = conn;
    conn.on('open', () => this.h.onJoin(id));
    conn.on('data', (d) => this.h.onMsg(id, d));
    const gone = () => {
      if (this.links.get(id) !== link) return;
      this.links.delete(id);
      try { link.fast?.close(); } catch { /* ignore */ }
      this.h.onLeave(id);
    };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  _openRelay(url, code) {
    let ws;
    try {
      ws = new WebSocket(`${url}${url.includes('?') ? '&' : '?'}room=${code}&role=host`);
    } catch {
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') {
        const u = new Uint8Array(ev.data);
        const id = 'r' + u[0];
        if (this.links.get(id)?.relay) this.h.onBin(id, ev.data.slice(1));
        return;
      }
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.join) {
        this.links.set(m.join, { relay: true, idx: +m.join.slice(1) });
        this.h.onJoin(m.join);
      } else if (m.leave) {
        if (this.links.get(m.leave)?.relay) {
          this.links.delete(m.leave);
          this.h.onLeave(m.leave);
        }
      } else if (m.f && this.links.get(m.f)?.relay) this.h.onMsg(m.f, m.m);
    };
    ws.onerror = () => { /* relay is optional */ };
  }

  send(id, obj) {
    const l = this.links.get(id);
    if (!l) return;
    if (l.relay) {
      if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ to: id, m: obj }));
    } else if (l.rel?.open) l.rel.send(obj);
  }

  sendBin(id, buf) {
    const l = this.links.get(id);
    if (!l) return;
    if (l.relay) {
      if (this.ws?.readyState !== 1 || this.ws.bufferedAmount > 64000) return;
      const out = new Uint8Array(buf.byteLength + 1);
      out[0] = l.idx;
      out.set(new Uint8Array(buf), 1);
      this.ws.send(out.buffer);
    } else if (l.fast?.open) {
      // skip a frame rather than queue up when the channel is backed up (old news anyway)
      const dc = l.fast.dataChannel;
      if (dc && dc.bufferedAmount > 64000) return;
      l.fast.send(buf);
    }
  }

  /** Drop one player (kick, or they timed out). */
  drop(id) {
    const l = this.links.get(id);
    if (!l) return;
    this.links.delete(id);
    if (l.relay) {
      if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ kick: id }));
    } else {
      try { l.rel?.close(); l.fast?.close(); } catch { /* ignore */ }
    }
  }

  close() {
    this.closed = true;
    for (const id of [...this.links.keys()]) this.drop(id);
    try { this.peer?.destroy(); } catch { /* ignore */ }
    try { this.ws?.close(); } catch { /* ignore */ }
    this.peer = null;
    this.ws = null;
  }
}

// ------------------------------------------------------------------ client
export class ClientTransport {
  /** h: { onMsg(obj), onBin(ArrayBuffer), onClose(reason) } */
  constructor(h) {
    this.h = h;
    this.peer = null;
    this.rel = null;
    this.fast = null;
    this.ws = null;
    this.mode = '';
    this.closed = false;
  }

  async connect(code) {
    this.closed = false;
    try {
      if (params().has('forcerelay')) throw new Error('forced relay (debug)');
      await this._connectPeer(code);
      this.mode = 'p2p';
    } catch (e) {
      this._closePeer();
      if (/No game with that code/.test(e.message)) throw e;
      const relay = relayUrl();
      if (relay) {
        await this._connectRelay(relay, code);
        this.mode = 'relay';
        return;
      }
      // no relay: one more direct try (a busy host can be slow to answer)
      await this._connectPeer(code);
      this.mode = 'p2p';
    }
  }

  async _connectPeer(code) {
    const Peer = await loadPeer();
    await new Promise((resolve, reject) => {
      let done = false;
      const fail = (msg) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error(msg));
      };
      const timer = setTimeout(() => fail('Couldn\u2019t connect to that game (the network may be blocking it).'), CONNECT_TIMEOUT);
      const peer = new Peer(peerOpts());
      this.peer = peer;
      peer.on('error', (e) => {
        if (!done) fail(niceError(e));
        else if (e?.type !== 'peer-unavailable') this._lost('Connection lost');
      });
      peer.on('open', () => {
        const rel = peer.connect(PREFIX + code, { label: 'rel', reliable: true, serialization: 'json' });
        const fast = peer.connect(PREFIX + code, { label: 'fast', reliable: false, serialization: 'raw' });
        this.rel = rel;
        this.fast = fast;
        rel.on('open', () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        });
        rel.on('data', (d) => this.h.onMsg(d));
        fast.on('data', (d) => this.h.onBin(d));
        rel.on('close', () => this._lost('The host left the game'));
        rel.on('error', () => this._lost('Connection lost'));
      });
    });
  }

  _connectRelay(url, code) {
    return new Promise((resolve, reject) => {
      let ok = false;
      const ws = new WebSocket(`${url}${url.includes('?') ? '&' : '?'}room=${code}&role=client`);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      const timer = setTimeout(() => { if (!ok) { ws.close(); reject(new Error('Couldn\u2019t connect to that game.')); } }, CONNECT_TIMEOUT);
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return this.h.onBin(ev.data);
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (!ok) {
          clearTimeout(timer);
          if (m.err) {
            reject(new Error(m.err === 'no-room' ? 'No game with that code. Check the code and try again.' : m.err));
            ws.close();
            return;
          }
          ok = true;
          resolve();
          return;
        }
        this.h.onMsg(m);
      };
      ws.onclose = () => {
        if (!ok) {
          clearTimeout(timer);
          reject(new Error('Couldn\u2019t connect to that game.'));
        } else this._lost('The host left the game');
      };
      ws.onerror = () => { /* onclose follows */ };
    });
  }

  _lost(reason) {
    if (this.closed) return;
    this.closed = true;
    this.h.onClose(reason);
  }

  send(obj) {
    if (this.ws) {
      if (this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
    } else if (this.rel?.open) this.rel.send(obj);
  }

  sendBin(buf) {
    if (this.ws) {
      if (this.ws.readyState === 1 && this.ws.bufferedAmount < 64000) this.ws.send(buf);
    } else if (this.fast?.open) {
      const dc = this.fast.dataChannel;
      if (dc && dc.bufferedAmount > 64000) return;
      this.fast.send(buf);
    }
  }

  _closePeer() {
    try { this.rel?.close(); this.fast?.close(); } catch { /* ignore */ }
    try { this.peer?.destroy(); } catch { /* ignore */ }
    this.peer = this.rel = this.fast = null;
  }

  close() {
    this.closed = true;
    this._closePeer();
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
  }
}

/** A fresh 5-digit room code. */
export function makeRoomCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += String((Math.random() * 10) | 0);
  return s[0] === '0' ? '1' + s.slice(1) : s;
}
