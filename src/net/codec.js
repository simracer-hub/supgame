// Small binary packets for the fast (unreliable, unordered) channel: player states
// and enemy snapshots. Everything else (lobby, hits, chat) is JSON on the reliable one.
// One preallocated buffer per writer, so encoding allocates only the final copy.

export const PKT_SNAPSHOT = 1; // host -> client: players + nearby enemies
export const PKT_STATE = 2; // client -> host: my hero
export const PKT_SHADES = 3; // an Eclipse's shadow soldiers (their player -> host -> everyone)

const TAU = Math.PI * 2;

export class Writer {
  constructor(size = 8192) {
    this.buf = new ArrayBuffer(size);
    this.dv = new DataView(this.buf);
    this.o = 0;
  }
  reset() { this.o = 0; return this; }
  u8(v) { this.dv.setUint8(this.o, v); this.o += 1; }
  i16(v) { this.dv.setInt16(this.o, v, true); this.o += 2; }
  i8(v) { this.dv.setInt8(this.o, v); this.o += 1; }
  u16(v) { this.dv.setUint16(this.o, v); this.o += 2; }
  f32(v) { this.dv.setFloat32(this.o, v); this.o += 4; }
  /** Patch a byte written earlier (counts written before the list). */
  setU8(at, v) { this.dv.setUint8(at, v); }
  /** A copy of what was written (the transport keeps it). */
  bytes() { return this.buf.slice(0, this.o); }
}

export class Reader {
  constructor() {
    this.dv = null;
    this.o = 0;
    this.n = 0;
  }
  wrap(buf) {
    const ab = buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    this.dv = new DataView(ab);
    this.o = 0;
    this.n = ab.byteLength;
    return this;
  }
  get left() { return this.n - this.o; }
  u8() { const v = this.dv.getUint8(this.o); this.o += 1; return v; }
  i16() { const v = this.dv.getInt16(this.o, true); this.o += 2; return v; }
  i8() { const v = this.dv.getInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.dv.getUint16(this.o); this.o += 2; return v; }
  f32() { const v = this.dv.getFloat32(this.o); this.o += 4; return v; }
}

export const encAngle = (a) => Math.round((((a % TAU) + TAU) % TAU) / TAU * 65535) & 0xffff;
export const decAngle = (v) => (v / 65535) * TAU;
export const encAngle8 = (a) => Math.round((((a % TAU) + TAU) % TAU) / TAU * 255) & 0xff;
export const decAngle8 = (v) => (v / 255) * TAU;

/** Newer 16-bit sequence number (wrap-around safe)? */
export const seqNewer = (a, b) => ((a - b) & 0xffff) > 0 && ((a - b) & 0xffff) < 0x8000;

// ------------------------------------------------------------------ player state
// 22 bytes: slot, x, y, z, heading, mode|bits, state bits (2), action, action seq, hp, ult, extra
export const P_SMASH = 8, P_GROUNDED = 16, P_KO = 32, P_CLOAK = 64, P_TELEPORT = 128;
export const S_SURF = 1, S_ROLL = 2, S_SHIELD = 4, S_REWIND = 8, S_FROZEN = 16, S_INVULN = 32, S_DOWN = 64, S_SLOW = 128, S_FAST = 256, S_BACK = 512;
// Eclipse: which power type he has picked (3 bits) and how many moons on his ring are lit (3 bits)
export const S_TYPE = 10, S_MOONS = 13;

export const ACTIONS = ['', 'bump', 'cast', 'hit', 'kick', 'pose', 'punch', 'slam', 'spin', 'swipe', 'throw',
  'e_wave', 'e_dance', 'e_flex', 'e_cheer', 'e_robot', 'e_spin', 'e_bow', 'e_sit', 'pound', 'stomp', 'roar'];
export const ACTION_ID = Object.fromEntries(ACTIONS.map((a, i) => [a, i]));

export function writePlayer(w, p) {
  w.u8(p.slot);
  w.f32(p.x); w.f32(p.y); w.f32(p.z);
  w.u16(encAngle(p.h));
  w.u8((p.mode & 7) | p.bits);
  w.u16(p.st);
  w.u8(p.act);
  w.u8(p.actSeq & 255);
  w.u8(Math.max(0, Math.min(255, Math.round(p.hpF * 255))));
  w.u8(Math.max(0, Math.min(255, Math.round(p.ult * 255))));
}

export function readPlayer(r, p) {
  p.slot = r.u8();
  p.x = r.f32(); p.y = r.f32(); p.z = r.f32();
  p.h = decAngle(r.u16());
  const m = r.u8();
  p.mode = m & 7;
  p.bits = m & 0xf8;
  p.st = r.u16();
  p.act = r.u8();
  p.actSeq = r.u8();
  p.hpF = r.u8() / 255;
  p.ult = r.u8() / 255;
  return p;
}

// ------------------------------------------------------------------ enemy record
// 21 bytes: id, kind, palette seed, x, y, z, heading, flags, act, move, aim, hp
export const E_ALIVE = 1, E_AGGRO = 2, E_FLASH = 4, E_GRIP = 8, E_CARRY = 16, E_CHARGING = 32, E_FROZEN = 64;
