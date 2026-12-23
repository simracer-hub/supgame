// Novaport Heroes relay: a tiny WebSocket server that passes messages between the
// host and the other players of a room when a direct WebRTC connection can't be made.
// It keeps nothing and understands nothing about the game: it only forwards.
//
//   host:   wss://your-relay/?room=12345&role=host
//   player: wss://your-relay/?room=12345&role=client
//
// Text frames are JSON. Players' frames go to the host wrapped as {f:'r3', m:...};
// the host addresses players with {to:'r3', m:...}. Binary frames carry the player's
// number in their first byte when they come from (or go to) the host.
//
// Run: npm install && npm start   (PORT env var, default 8787)
import { WebSocketServer } from 'ws';
import http from 'node:http';

const PORT = +process.env.PORT || 8787;
const MAX_PLAYERS = 15;
const MAX_FRAME = 16 * 1024;
const rooms = new Map(); // code -> { host, clients: Map<number, ws>, next }

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('Novaport Heroes relay is running. Rooms: ' + rooms.size + '\n');
});
const wss = new WebSocketServer({ server, maxPayload: MAX_FRAME });

wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const code = (q.get('room') || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 8);
  const role = q.get('role');
  if (!code) return ws.close();
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  if (role === 'host') {
    const old = rooms.get(code);
    if (old) for (const c of old.clients.values()) c.close();
    const room = { host: ws, clients: new Map(), next: 1 };
    rooms.set(code, room);
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const b = Buffer.from(data);
        const c = room.clients.get(b[0]);
        if (c && c.readyState === 1) c.send(b.subarray(1), { binary: true });
        return;
      }
      let m;
      try { m = JSON.parse(data.toString()); } catch { return; }
      const n = +String(m.to || m.kick || '').slice(1);
      const c = room.clients.get(n);
      if (!c) return;
      if (m.kick) return c.close();
      if (c.readyState === 1) c.send(JSON.stringify(m.m));
    });
    ws.on('close', () => {
      if (rooms.get(code) !== room) return;
      rooms.delete(code);
      for (const c of room.clients.values()) c.close();
    });
    return;
  }

  const room = rooms.get(code);
  if (!room) {
    ws.send(JSON.stringify({ err: 'no-room' }));
    return ws.close();
  }
  if (room.clients.size >= MAX_PLAYERS - 1) {
    ws.send(JSON.stringify({ err: 'That game is full.' }));
    return ws.close();
  }
  const n = room.next++ & 255 || room.next++;
  const id = 'r' + n;
  room.clients.set(n, ws);
  ws.send(JSON.stringify({ ok: true, id }));
  if (room.host.readyState === 1) room.host.send(JSON.stringify({ join: id }));
  ws.on('message', (data, isBinary) => {
    if (room.host.readyState !== 1) return;
    if (isBinary) {
      const b = Buffer.from(data);
      const out = Buffer.allocUnsafe(b.length + 1);
      out[0] = n;
      b.copy(out, 1);
      room.host.send(out, { binary: true });
      return;
    }
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    room.host.send(JSON.stringify({ f: id, m }));
  });
  ws.on('close', () => {
    room.clients.delete(n);
    if (room.host.readyState === 1) room.host.send(JSON.stringify({ leave: id }));
  });
});

// drop dead connections every 30 s
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, () => console.log(`Novaport Heroes relay listening on :${PORT}`));
