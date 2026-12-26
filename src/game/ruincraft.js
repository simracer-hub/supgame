// Eclipse's RUIN powers: everything can be cut. (One of his power types, see powerTypes.js.)
//
//   SLICE      a cut from far off that nobody sees coming: only the wound shows. As fast as you can tap
//   CARVE      up close: the tougher they are, the deeper it goes
//   WEB        both hands on the ground, and the ground comes apart
//   PYRE       an arrow of fire
//   SPLIT      one cut so long that whole buildings are in the way of it
//   SHRINE     a black shrine with no walls round it: everything near it is cut to bits, over and over
//              (and PYRE burns twice as wide while it stands)
//   POUNCE     straight through a crowd
//   REGROW     heals him
//   LEARN      every hit teaches him: his land harder, theirs do less and less
//
// Owned by Shadows (game/shadows.js), like his other sets.
import {
  OctahedronGeometry, CircleGeometry, RingGeometry, InstancedMesh, Mesh, MeshBasicMaterial,
  Matrix4, Vector3, Quaternion, Color, AdditiveBlending, DoubleSide, DynamicDrawUsage,
} from 'three';
import { sfx } from '../audio/audio.js';
import { toast } from '../ui/dom.js';
import { damp } from '../core/math.js';
import { PartBuilder } from '../renderer/geoKit.js';
import { toon } from '../renderer/materials.js';
import { box, cyl, cone, tor } from '../heroes/parts.js';

const RED = 0xff2338, WHITE = 0xfff0ea, FIRE = 0xff7a1e, GOLD = 0xffc533;
export const RUIN_PAGE = {
  // button: [icon, label, method, cooldown]
  nova: ['shrine', 'SHRINE', 'shrine', 1], blast: ['pyre', 'PYRE', 'pyre', 1.2], slam: ['slice', 'SLICE', 'slice', 0.11], warp: ['pounce', 'POUNCE', 'pounce', 0.5],
  grip: ['split', 'SPLIT', 'split', 1.4], freeze: ['carve', 'CARVE', 'carve', 0.35], slow: ['web', 'WEB', 'web', 0.8], fast: ['mend', 'REGROW', 'regrow', 3], rewind: ['learn', 'LEARN', 'learn', 0.3],
};
const KEYS = Object.keys(RUIN_PAGE);

const LAND_R = 38, LAND_LIFE = 11;
const CARVE_R = 9, WEB_R = 15;
const PYRE_SPEED = 95, PYRE_CHARGE = 0.65, PYRE_R = 13;
const CUTS = 260, WAVES = 14;

const SLICE_HIT = Object.freeze({ kb: 3, up: 1.5, noStop: true });
const SLICE_AREA = Object.freeze({ kb: 6, up: 2, noStop: true });
const SPLIT_HIT = Object.freeze({ kb: 5, up: 5, pop: 'IN HALF!', noStop: true });
const SPLIT_AREA = Object.freeze({ kb: 13, up: 4, noStop: true });
const CARVE_HIT = Object.freeze({ kb: 7, up: 4, pop: 'CARVED!' });
const WEB_HIT = Object.freeze({ kb: 6, up: 10, pop: 'CRACK!' });
const PYRE_HIT = Object.freeze({ kb: 18, up: 9, dotT: 3, dotDps: 14, pop: 'PYRE!' });
const POUNCE_HIT = Object.freeze({ kb: 9, up: 5, noStop: true });
const LAND_HIT = Object.freeze({ kb: 0, up: 0, tick: true, noStop: true, army: true, noBld: true });
const LAND_AREA = Object.freeze({ kb: 5, up: 3, noStop: true });
const LEARN_HIT = Object.freeze({ kb: 1, up: 0, noStop: true, army: true, noBld: true });

const _p = new Vector3(), _v = new Vector3(), _u = new Vector3(), _n = new Vector3(), _f = new Vector3(), _s = new Vector3();
const _m = new Matrix4(), _q = new Quaternion(), _c = new Color(), X = new Vector3(1, 0, 0);

/** The shrine: two crooked roofs on black pillars, with a red glow inside and an eclipse on top. */
function shrineGeo() {
  const p = new PartBuilder(), g = new PartBuilder();
  const INK = 0x120c12, WOOD = 0x3a1016, TILE = 0x1d1620, BONE = 0xb9a98c;
  for (let i = 0; i < 4; i++) p.add(box(13 - i * 1.3, 0.5, 11 - i * 1.3), i & 1 ? INK : 0x241a22, { y: 0.25 + i * 0.5 });
  for (const x of [-3.8, -1.7, 1.7, 3.8]) for (const z of [-2.9, 2.9]) p.add(cyl(0.3, 0.38, 5, 8), WOOD, { x, y: 4.4, z });
  p.add(box(6.6, 4.6, 4.6), INK, { y: 4.3, z: 0.5 });
  // lower roof, upper room, upper roof (four-sided, corners swept up)
  p.add(cone(8.2, 2.6, 4), TILE, { y: 8, ry: Math.PI / 4, sz: 0.85 });
  p.add(box(4.6, 2.4, 3.6), WOOD, { y: 9.4 });
  p.add(cone(6, 3.2, 4), TILE, { y: 12, ry: Math.PI / 4, sz: 0.85 });
  for (const [w, y] of [[5.6, 7], [4.1, 10.7]]) for (const x of [-1, 1]) for (const z of [-1, 1]) {
    p.add(cone(0.34, 2.4, 5), BONE, { x: x * w, y: y + 0.9, z: z * w * 0.85, rz: -x * 0.75, rx: z * 0.75 });
  }
  // the gate in front
  for (const x of [-1, 1]) p.add(cyl(0.34, 0.42, 6.4, 8), WOOD, { x: x * 3, y: 3.2, z: -8, rz: x * 0.05 });
  p.add(box(9, 0.6, 0.8), INK, { y: 6.6, z: -8 });
  p.add(box(6.8, 0.4, 0.5), WOOD, { y: 5.4, z: -8 });
  // the glow
  g.add(box(2.6, 3.6, 0.2), RED, { y: 3.9, z: -1.9 });
  for (const x of [-2.4, 2.4]) g.add(box(0.9, 1.8, 0.2), RED, { x, y: 4.3, z: -1.9 });
  g.add(box(3, 0.9, 0.2), RED, { y: 9.5, z: -1.85 });
  g.add(tor(1.25, 0.16, 6, 32), GOLD, { y: 15.2 });
  for (const x of [-4.6, 4.6]) g.add(box(0.5, 0.8, 0.5), FIRE, { x, y: 2.9, z: -4.2 });
  return [p.build(), g.build()];
}

/** The ground it stands on (mine, or another Eclipse's). */
class Shrine {
  constructor(scene, geo) {
    const flat = { transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    this.hall = new Mesh(geo[0], toon(0xffffff, { vertexColors: true }));
    this.glow = new Mesh(geo[1], new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }));
    this.floor = new Mesh(new CircleGeometry(1, 48), new MeshBasicMaterial({ color: 0x2a0008, opacity: 0.6, ...flat }));
    this.rim = new Mesh(new RingGeometry(0.985, 1, 64), new MeshBasicMaterial({ color: RED, opacity: 0.9, blending: AdditiveBlending, side: DoubleSide, ...flat }));
    this.floor.rotation.x = this.rim.rotation.x = -Math.PI / 2;
    this.all = [this.hall, this.glow, this.floor, this.rim];
    for (const m of this.all) { m.visible = false; m.frustumCulled = false; scene.add(m); }
    this.x = this.y = this.z = this.h = 0;
    this.k = this.left = this.hitK = this.areaK = 0;
  }

  open(x, y, z, h) {
    this.x = x; this.y = y; this.z = z; this.h = h;
    this.left = LAND_LIFE;
    this.hitK = this.areaK = 0.45;
  }

  has(p) { return (p.x - this.x) ** 2 + (p.z - this.z) ** 2 < LAND_R * LAND_R && Math.abs(p.y - this.y) < 32; }

  render(dt) {
    this.k = damp(this.k, this.left > 0 ? 1 : 0, this.left > 0 ? 4 : 6, dt);
    const v = this.k > 0.01;
    for (const m of this.all) m.visible = v;
    if (!v) return;
    // it comes up out of the ground ahead of him, doors towards him
    for (const m of [this.hall, this.glow]) {
      m.position.set(this.x + Math.sin(this.h) * 25, this.y - (1 - this.k) * 17, this.z - Math.cos(this.h) * 25);
      m.rotation.y = Math.PI - this.h;
    }
    this.floor.position.set(this.x, this.y + 0.07, this.z);
    this.rim.position.set(this.x, this.y + 0.1, this.z);
    this.floor.scale.setScalar(LAND_R * this.k);
    this.rim.scale.setScalar(LAND_R * this.k);
  }
}

export class Ruincraft {
  constructor(session, army) {
    const s = (this.s = session);
    this.army = army;
    this.time = 0;
    this.cd = {};
    for (const k of KEYS) this.cd[k] = 0;
    // ---- thin cuts in the air: they flash and close up
    this.cuts = [];
    for (let i = 0; i < CUTS; i++) this.cuts.push({ t: 0, life: 1, x: 0, y: 0, z: 0, q: new Quaternion(), len: 1, w: 0.05, r: 1, g: 1, b: 1 });
    this.cutI = 0;
    const glow = (o) => new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false, side: DoubleSide, ...o });
    const inst = (g, m, n) => {
      const q = new InstancedMesh(g, m, n);
      q.instanceMatrix.setUsage(DynamicDrawUsage);
      q.frustumCulled = false;
      q.count = 0;
      s.scene.add(q);
      return q;
    };
    this.cutMesh = inst(new OctahedronGeometry(0.5, 0), glow(), CUTS);
    this.cutMesh.setColorAt(0, _c.setHex(WHITE)); // (makes the colour buffer before the shaders are built)
    // ---- cuts on their way (nobody sees these: only what they do)
    this.fans = [];
    for (let i = 0; i < WAVES; i++) this.fans.push({ on: false, mine: false, big: false, d: 0, max: 0, half: 1, speed: 0, k: 0, o: new Vector3(), f: new Vector3(), u: new Vector3(), n: new Vector3(), hit: [] });
    // ---- PYRE: [mine, someone else's]
    this.chargeT = 0;
    this.bolts = [0, 1].map(() => ({ on: false, o: new Vector3(), f: new Vector3(), d: 0 }));
    const geo = shrineGeo();
    this.land = new Shrine(s.scene, geo);
    this.landO = new Shrine(s.scene, geo);
    this.pounceT = 0;
    this.pounceHit = [];
    this.on = false; // LEARN
    this.known = new WeakMap(); // who he has hit: { uid, n }
    this.took = 0;
    this.tookT = 0;
  }

  get busy() { return this.on || this.chargeT > 0 || this.land.left > 0 || this.bolts[0].on; }

  clear() {
    this.closeSky();
    this.chargeT = this.pounceT = 0;
    this.bolts[0].on = false;
    this.on = false;
    this._forget();
    for (const q of this.fans) if (q.mine) q.on = false;
  }

  clearOthers() {
    this.landO.left = 0;
    this.bolts[1].on = false;
    for (const q of this.fans) q.on = false;
  }

  _forget() {
    this.took = this.tookT = 0;
    if (this.s.hero) this.s.hero.state.tough = 1;
  }

  // ------------------------------------------------------------------ buttons
  press(k, h) {
    if (this.cd[k] > 0) return;
    this.cd[k] = RUIN_PAGE[k][3];
    this[RUIN_PAGE[k][2]](h);
  }

  updateHud(B) {
    for (const k of KEYS) {
      B.get(k).setCooldown(RUIN_PAGE[k][3] > 0.3 ? this.cd[k] / RUIN_PAGE[k][3] : 0);
      B.get(k).setActive(k === 'nova' ? this.land.left > 0 : k === 'rewind' ? this.on : k === 'blast' ? this.chargeT > 0 : k === 'fast' && this.army.void.mendT > 0);
    }
  }

  _hurts(t) { return this.army._hostile(t, true); }

  _send(k, x, y, z, h, n) { this.s.net?.shadeFx?.(k, x, y, z, h, n); }

  // ------------------------------------------------------------------ looks
  /** A thin cut centred on (x, y, z) along the unit vector (ux, uy, uz). */
  cut(x, y, z, ux, uy, uz, len, w, life, hex = RED) {
    const c = this.cuts[this.cutI = (this.cutI + 1) % CUTS];
    c.x = x; c.y = y; c.z = z; c.len = len; c.w = w; c.t = c.life = life;
    c.q.setFromUnitVectors(X, _s.set(ux, uy, uz));
    _c.setHex(hex);
    const k = hex === WHITE ? 1.6 : 2;
    c.r = _c.r * k; c.g = _c.g * k; c.b = _c.b * k;
  }

  /** A few cuts across somebody. */
  slash(x, y, z, n, len) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, e = (Math.random() - 0.5) * 2, c = Math.sqrt(1 - e * e);
      this.cut(x + (Math.random() - 0.5) * 0.7, y + (Math.random() - 0.5) * 1.1, z + (Math.random() - 0.5) * 0.7, Math.cos(a) * c, e, Math.sin(a) * c, len * (0.7 + Math.random() * 0.6), 0.2, 0.28 + Math.random() * 0.2, i & 1 ? WHITE : RED);
    }
  }

  // ------------------------------------------------------------------ the powers
  /** Where from and which way: his hand, towards the crosshair (or whoever is near it). */
  _aimFrom(h, range) {
    h.faceAim();
    const p = h.ctrl.pos;
    _p.set(p.x + h.aim.x * 0.9, p.y + 1.35 * h.scale, p.z + h.aim.z * 0.9);
    _f.copy(h.aim);
    const t = this.army.void._aimed(h, range);
    if (t) _f.set(t.position.x - _p.x, t.position.y + t.height * 0.55 - _p.y, t.position.z - _p.z).normalize();
    return t;
  }

  slice(h) {
    this._aimFrom(h, 65);
    h.rig.play('punch', 0.14);
    const a = Math.atan2(_f.x, -_f.z), e = Math.asin(Math.max(-1, Math.min(1, _f.y)));
    this._fan(_p.x, _p.y, _p.z, a, e, false, true);
    this._send('slice', _p.x, _p.y, _p.z, a, e);
  }

  split(h) {
    this._aimFrom(h, 120);
    h.rig.play('slam', 0.5);
    const a = Math.atan2(_f.x, -_f.z), e = Math.asin(Math.max(-1, Math.min(1, _f.y)));
    this._fan(_p.x, _p.y, _p.z, a, e, true, true);
    this._send('split', _p.x, _p.y, _p.z, a, e);
    h.shake(0.8);
    h.ctx.flash(0.25);
    h.say('Everything has a seam.', 1400);
  }

  _fan(x, y, z, a, e, big, mine) {
    let q = null;
    for (const o of this.fans) if (!o.on) { q = o; break; }
    if (!q) return;
    const c = Math.cos(e);
    q.on = true; q.mine = mine; q.big = big;
    q.o.set(x, y, z);
    q.f.set(Math.sin(a) * c, Math.sin(e), -Math.cos(a) * c);
    q.d = q.k = 0;
    q.max = big ? 170 : 60;
    q.half = big ? 11 : 1.7;
    q.speed = big ? 150 : 260;
    q.hit.length = 0;
    // the tilt comes from where it started, so every screen shows the same one
    const w = Math.abs(x * 7.31 + z * 3.17) % 1, tilt = big ? 0.35 * (w > 0.5 ? 1 : -1) : (w - 0.5) * 2.4;
    _u.set(Math.cos(a), 0, Math.sin(a));
    _n.crossVectors(_u, q.f);
    q.u.copy(_u).multiplyScalar(Math.cos(tilt)).addScaledVector(_n, Math.sin(tilt));
    q.n.crossVectors(q.u, q.f).negate();
    sfx(big ? 'split' : 'slice', x, y, z, big ? 1 : 0.7);
  }

  carve(h) {
    h.faceAim();
    h.rig.play('punch', 0.2);
    const cb = this.s.combat, p = h.ctrl.pos;
    let n = 0;
    for (const t of cb.targets) {
      if (!this._hurts(t)) continue;
      const q = t.position, dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.hypot(dx, dy, dz);
      if (d > CARVE_R + t.radius || (d > 2.5 && (dx * h.fwd.x + dz * h.fwd.z) / d < 0.3)) continue;
      cb.damage(t, 35 + (t.maxHp || 100) * (t.boss ? 0.12 : 0.6), CARVE_HIT, p.x, p.z);
      const y = q.y + t.height * 0.55;
      this.slash(q.x, y, q.z, 7, t.height * 1.7);
      this._send('carve', q.x, y, q.z, 0, 0);
      n++;
    }
    cb.area(p.x + h.fwd.x * 3, p.y + 1, p.z + h.fwd.z * 3, 3, 60, SLICE_AREA);
    if (!n) { const o = h.at(0, 1.2, 2.2, _p); this.slash(o.x, o.y, o.z, 4, 3); toast('CARVE works up close'); }
    sfx('carve', p.x, p.y, p.z);
    h.shake(n ? 0.35 : 0.1);
  }

  web(h) {
    const p = h.ctrl.pos, y = h.ctrl.groundY;
    h.rig.play('slam', 0.45);
    this._webFx(p.x, y, p.z, h.ctrl.heading);
    this._send('web', p.x, y, p.z, h.ctrl.heading, 0);
    this.s.combat.hitSphere(p.x, y + 1, p.z, WEB_R, 110, WEB_HIT);
    h.shake(0.7);
  }

  _webFx(x, y, z, a0) {
    const w = this.army.ctx.world;
    for (let i = 0; i < 11; i++) {
      let a = a0 + (i / 11) * 6.283, px = x, pz = z;
      for (let j = 0; j < 4; j++) {
        const L = WEB_R / 4, sx = Math.sin(a), sz = -Math.cos(a), cx = px + sx * L * 0.5, cz = pz + sz * L * 0.5;
        this.cut(cx, w.groundHeight(cx, cz, 0.2, y + 2) + 0.12, cz, sx, 0, sz, L * 1.25, 0.6 - j * 0.1, 0.7 + j * 0.12, RED);
        px += sx * L; pz += sz * L;
        a += (Math.random() - 0.5) * 0.9;
      }
    }
    this.s.fx.ring(x, y + 0.2, z, 0.5, WEB_R, 0.45, RED, 2, 3);
    this.s.fx.burst(x, y + 0.3, z, 16, 9, 0.9, 0.5, 0x4a3a3c, false, 10, 5);
    sfx('split', x, y, z, 0.8);
  }

  pounce(h) {
    this._aimFrom(h, 60);
    const c = h.ctrl, l = Math.hypot(_f.x, _f.z) || 1;
    const t = this.army.void._aimed(h, 60), d = t ? Math.min(45, Math.hypot(t.position.x - c.pos.x, t.position.z - c.pos.z) + 4) : 26;
    c.dash(_f.x / l, _f.z / l, 90, d / 90, _f.y * 90);
    this.pounceT = d / 90 + 0.05;
    this.pounceHit.length = 0;
    sfx('whoosh', c.pos.x, c.pos.y, c.pos.z, 1);
    sfx('slice', c.pos.x, c.pos.y, c.pos.z, 0.8);
  }

  regrow(h) { this.army.void.mend(h); }

  learn() {
    this.on = !this.on;
    this._forget();
    toast(this.on ? 'Every hit teaches you something' : 'LEARN off');
  }

  pyre(h) {
    h.faceAim();
    h.rig.play('cast', PYRE_CHARGE + 0.2);
    this.chargeT = PYRE_CHARGE;
    const p = h.ctrl.pos;
    sfx('pyre', p.x, p.y, p.z);
    h.say('Burn.', 1000);
  }

  _shoot(b, x, y, z, a, e) {
    const c = Math.cos(e);
    b.on = true;
    b.o.set(x, y, z);
    b.f.set(Math.sin(a) * c, Math.sin(e), -Math.cos(a) * c);
    b.d = 0;
    this.s.fx.ring(x, y, z, 0.3, 4, 0.3, GOLD, 2, 3, true, a);
    sfx('flare', x, y, z);
  }

  _boom(x, y, z, wide = 0) {
    const fx = this.s.fx, W = 1 + wide;
    fx.ring(x, y + 0.3, z, 1, PYRE_R * W, 0.6, FIRE, 3, 3);
    fx.ring(x, y + 0.3, z, 1, PYRE_R * 0.7 * W, 0.8, GOLD, 2, 3);
    for (let i = 0; i < 46 * W; i++) { // a column of fire
      const a = Math.random() * 6.283, r = Math.random() * 4.5 * (1 + wide * 1.6);
      fx.particle(x + Math.sin(a) * r, y + Math.random() * 2, z - Math.cos(a) * r, Math.sin(a) * 3, 9 + Math.random() * 22, -Math.cos(a) * 3, 0.7 + Math.random() * 0.8, Math.max(0.35, 0.9 - r * 0.1), 0.05, i % 3 ? FIRE : GOLD, true, 1.2, 0, 1.8);
    }
    fx.burst(x, y + 3, z, 18, 9, 1.6, 1.3, 0x3a3236, false, 0, 9);
    sfx('boom', x, y, z, 1);
    sfx('nova', x, y, z, 0.6);
  }

  shrine(h) {
    if (this.land.left > 0) return this.closeSky();
    this.army.closeSkies(); // one at a time
    const c = h.ctrl, a = Math.atan2(h.aim.x, -h.aim.z), y = c.groundY > c.pos.y - 20 ? c.groundY : c.pos.y - 2;
    this.land.open(c.pos.x, y, c.pos.z, a);
    this._landFx(c.pos.x, y, c.pos.z);
    this._send('land', c.pos.x, y, c.pos.z, a, 1);
    h.rig.play('pose', 1.1);
    h.shake(0.8);
    h.say('Kneel.', 1800);
    h.ctx.cinematic?.(1.3);
  }

  _landFx(x, y, z) {
    this.s.fx.ring(x, y + 0.4, z, 1, LAND_R, 0.7, RED, 3, 3);
    this.s.fx.burst(x, y + 0.5, z, 24, 14, 1, 0.6, 0x2a1418, false, 10, 6);
    sfx('titan', x, y, z, 0.8);
    sfx('split', x, y, z, 0.8);
  }

  closeSky() {
    if (this.land.left <= 0) return;
    this.land.left = 0;
    this._send('land', this.land.x, this.land.y, this.land.z, 0, 0);
  }

  /** Another Eclipse did this. False = not one of mine. */
  showFx(k, x, y, z, h, n) {
    if (k === 'slice' || k === 'split') this._fan(x, y, z, h, n, k === 'split', false);
    else if (k === 'carve') { this.slash(x, y, z, 7, 3.2); sfx('carve', x, y, z); }
    else if (k === 'web') this._webFx(x, y, z, h);
    else if (k === 'pyre') this._shoot(this.bolts[1], x, y, z, h, n);
    else if (k === 'burn') { this.bolts[1].on = false; this._boom(x, y, z, n > 0 ? 1 : 0); }
    else if (k === 'land') {
      if (n > 0) { this.landO.open(x, y, z, h); this._landFx(x, y, z); } else this.landO.left = 0;
    } else return false;
    return true;
  }

  /** LEARN: one of his blows landed (Combat.onHit). */
  onHit(t, dmg) {
    if (!this.on) return;
    let r = this.known.get(t);
    if (!r) this.known.set(t, (r = { uid: t.uid, n: 0 }));
    if (r.uid !== t.uid) { r.uid = t.uid; r.n = 0; }
    if (r.n > 0 && t.alive) this.s.combat.damage(t, dmg * Math.min(4, r.n * 0.25), LEARN_HIT, this.s.ctrl.pos.x, this.s.ctrl.pos.z);
    if (++r.n === 5) this.s.combat.popups.word(t.position.x, t.position.y + t.height + 1, t.position.z, 'FIGURED OUT!', '#ff5a6a', true);
  }

  /** LEARN: something hit him. True = he is used to it by now. */
  hurt(h) {
    if (!this.on) return false;
    this.tookT = 12;
    this.took++;
    h.state.tough = 1 / (1 + this.took * 0.5);
    if (this.took === 7) this.s.combat.popups.word(h.ctrl.pos.x, h.ctrl.pos.y + 2.6, h.ctrl.pos.z, 'USED TO IT!', '#ff5a6a', true);
    return this.took >= 7;
  }

  // ------------------------------------------------------------------ per step
  stepOthers(dt) {
    this.time += dt;
    for (const q of this.fans) if (q.on) this._stepFan(q, dt);
    if (this.bolts[1].on) this._stepBolt(this.bolts[1], dt, false);
    if (this.landO.left > 0) { this.landO.left -= dt; this._sparkle(this.landO); }
  }

  step(dt) {
    const h = this.s.hero;
    for (const k of KEYS) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
    if (h.ko > 0) this.chargeT = this.pounceT = 0;
    if (dt <= 0) return;
    if (this.tookT > 0 && (this.tookT -= dt) <= 0) this._forget();
    if (this.chargeT > 0) this._stepCharge(h, dt);
    if (this.bolts[0].on) this._stepBolt(this.bolts[0], dt, true);
    if (this.pounceT > 0) this._stepPounce(h, dt);
    if (this.land.left > 0) this._stepLand(dt);
  }

  _stepFan(q, dt) {
    if (dt <= 0) return;
    const s = this.s, cb = s.combat, L = q.speed * dt;
    let end = false, go = L;
    if (!q.big) { // stops at the first wall
      const d = this.army.ctx.world.raycast(q.o.x, q.o.y, q.o.z, q.f.x, q.f.y, q.f.z, L, 0, 16);
      if (d < L) { go = d; end = true; }
    }
    if (q.mine) for (const t of cb.targets) {
      if (q.hit.includes(t) || !this._hurts(t)) continue;
      const p = t.position;
      _v.set(p.x - q.o.x, p.y + t.height * 0.5 - q.o.y, p.z - q.o.z);
      const f = _v.dot(q.f), r = t.radius + 0.5, tall = t.height * 0.5;
      if (f < -r - 1 || f > go + r) continue;
      if (Math.abs(_v.dot(q.u)) > q.half + r + tall * Math.abs(q.u.y) || Math.abs(_v.dot(q.n)) > r + 0.4 + tall * Math.abs(q.n.y)) continue;
      q.hit.push(t);
      cb.damage(t, q.big ? 950 : 34, q.big ? SPLIT_HIT : SLICE_HIT, q.o.x - q.f.x * 2, q.o.z - q.f.z * 2);
      this.slash(p.x, p.y + t.height * 0.55, p.z, q.big ? 5 : 2, t.height * 1.5);
    }
    if (q.big) {
      // through whatever stands there: the hole is bored just ahead of the cut, along its whole length
      _v.copy(q.f).multiplyScalar(q.speed);
      for (let i = -1; i <= 1; i++) {
        _p.copy(q.o).addScaledVector(q.u, i * q.half * 0.55);
        _p.y -= 1;
        s.buildings.flyThrough(_p, _v, dt, q.mine);
      }
      q.k -= dt;
      if (q.k <= 0) {
        q.k = 0.05;
        if (q.mine) for (let i = -1; i <= 1; i++) cb.area(q.o.x + q.u.x * i * 7, q.o.y + q.u.y * i * 7, q.o.z + q.u.z * i * 7, 3, 70, SPLIT_AREA);
      }
    }
    q.o.addScaledVector(q.f, go);
    q.d += L;
    this._gouge(q);
    if (end) {
      if (q.mine) cb.area(q.o.x, q.o.y, q.o.z, 1.6, 40, SLICE_AREA);
      this.cut(q.o.x - q.f.x * 0.1, q.o.y - q.f.y * 0.1, q.o.z - q.f.z * 0.1, q.u.x, q.u.y, q.u.z, q.half * 2.4, 0.3, 0.6, RED);
      s.fx.burst(q.o.x, q.o.y, q.o.z, 5, 6, 0.4, 0.12, 0xbfa8a0, false, 10);
    }
    if (end || q.d > q.max) q.on = false;
  }

  /** The only sign of a cut going by: the ground opening up under it. */
  _gouge(q) {
    const w = this.army.ctx.world, len = q.speed / 60 * 1.3;
    for (let i = q.big ? -1 : 0; i <= (q.big ? 1 : 0); i++) {
      const x = q.o.x + q.u.x * i * 6, z = q.o.z + q.u.z * i * 6, y = q.o.y + q.u.y * i * 6, gy = w.groundHeight(x, z, 0.2, y + 1);
      if (y - gy > (q.big ? 14 : 3.2)) continue;
      const l = Math.hypot(q.f.x, q.f.z);
      if (l < 0.2) continue;
      const a = Math.atan2(q.f.z, q.f.x) + (q.big ? 0 : (Math.random() - 0.5) * 0.5);
      this.cut(x, gy + 0.1, z, Math.cos(a), 0, Math.sin(a), q.big ? len : len * 0.6, q.big ? (i ? 0.22 : 0.7) : 0.14, q.big ? 1.1 : 0.45, RED);
      if (i === 0 && Math.random() < 0.5) this.s.fx.burst(x, gy + 0.2, z, 2, 4, 0.5, q.big ? 0.4 : 0.14, 0x5a5054, false, 10, 3);
    }
  }

  _stepCharge(h, dt) {
    this.chargeT -= dt;
    this._aimFrom(h, 110);
    const fx = this.s.fx, k = this.chargeT / PYRE_CHARGE;
    // a bow of fire, drawn back
    const c = Math.cos(h.ctrl.heading), s = Math.sin(h.ctrl.heading);
    for (let i = 0; i < 4; i++) {
      const a = (Math.random() - 0.5) * 2.4, b = Math.cos(a) * 0.7 - 0.5;
      fx.particle(_p.x + s * b, _p.y + Math.sin(a) * 1.5, _p.z - c * b, 0, 1.5, 0, 0.25, 0.13, 0.02, i & 1 ? GOLD : FIRE);
    }
    fx.particle(_p.x - _f.x * (1 - k) * 0.8, _p.y, _p.z - _f.z * (1 - k) * 0.8, _f.x * 8, _f.y * 8, _f.z * 8, 0.2, 0.2, 0.05, WHITE);
    if (this.chargeT > 0) return;
    const a = Math.atan2(_f.x, -_f.z), e = Math.asin(Math.max(-1, Math.min(1, _f.y)));
    this._shoot(this.bolts[0], _p.x, _p.y, _p.z, a, e);
    this._send('pyre', _p.x, _p.y, _p.z, a, e);
    h.shake(0.4);
  }

  _stepBolt(b, dt, mine) {
    if (dt <= 0) return;
    const cb = this.s.combat, fx = this.s.fx, L = PYRE_SPEED * dt, w = this.army.ctx.world;
    let d = w.raycast(b.o.x, b.o.y, b.o.z, b.f.x, b.f.y, b.f.z, L, 0, 16), hit = d < L;
    if (mine) {
      const q = cb.rayTest(b.o.x, b.o.y, b.o.z, b.f.x, b.f.y, b.f.z, d, 0.6);
      if (cb.rayTarget && this._hurts(cb.rayTarget)) { d = q; hit = true; }
    }
    b.o.addScaledVector(b.f, Math.min(d, L));
    b.d += L;
    for (let i = 0; i < 5; i++) {
      const u = Math.random() * L;
      fx.particle(b.o.x - b.f.x * u, b.o.y - b.f.y * u, b.o.z - b.f.z * u, (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.45, 0.34, 0.02, i & 1 ? FIRE : GOLD);
    }
    const gy = w.groundHeight(b.o.x, b.o.z, 0.2, b.o.y + 1);
    if (b.o.y <= gy + 0.2) hit = true;
    if (!hit && b.d < 190) return;
    b.on = false;
    if (!mine) return; // (where it bursts comes from whoever shot it)
    const { x, y, z } = b.o;
    const wide = this.land.left > 0 && this.land.has(b.o) ? 1 : 0; // inside his SHRINE the air itself burns
    this._boom(x, y, z, wide);
    this._send('burn', x, y, z, 0, wide);
    cb.hitSphere(x, y, z, PYRE_R * (1 + wide), 420 * (1 + wide), PYRE_HIT);
    this.s.hero.shake(0.8);
  }

  _stepPounce(h, dt) {
    this.pounceT -= dt;
    const p = h.ctrl.pos, cb = this.s.combat;
    for (const t of cb.targets) {
      if (this.pounceHit.includes(t) || !this._hurts(t)) continue;
      const q = t.position, dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, R = 3 + t.radius;
      if (dx * dx + dz * dz > R * R || Math.abs(dy) > 3) continue;
      this.pounceHit.push(t);
      cb.damage(t, 85, POUNCE_HIT, p.x - h.fwd.x * 2, p.z - h.fwd.z * 2);
      this.slash(q.x, q.y + t.height * 0.55, q.z, 4, t.height * 1.6);
      this._send('carve', q.x, q.y + t.height * 0.55, q.z, 0, 0);
    }
    this.cut(p.x, p.y + 0.6 + Math.random(), p.z, h.fwd.x, 0, h.fwd.z, 4, 0.16, 0.3, Math.random() < 0.5 ? WHITE : RED);
  }

  /** Cuts flickering all over the field (looks only). */
  _sparkle(o) {
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * LAND_R, e = (Math.random() - 0.5) * 1.4, b = Math.random() * 6.283, c = Math.cos(e);
      this.cut(o.x + Math.sin(a) * r, o.y + 0.5 + Math.random() * 9, o.z - Math.cos(a) * r, Math.cos(b) * c, Math.sin(e), Math.sin(b) * c, 3 + Math.random() * 6, 0.2, 0.14 + Math.random() * 0.12, i ? WHITE : RED);
    }
  }

  _stepLand(dt) {
    const o = this.land, cb = this.s.combat;
    o.left -= dt;
    this._sparkle(o);
    if ((o.hitK -= dt) <= 0) {
      o.hitK = 0.28;
      for (const t of cb.targets) {
        if (!this._hurts(t) || !o.has(t.position)) continue;
        const p = t.position;
        cb.damage(t, t.netPlayer ? 9 : 14 + (t.maxHp || 100) * (t.boss ? 0.015 : 0.07), LAND_HIT, p.x, p.z + 0.01);
        this.slash(p.x, p.y + t.height * 0.55, p.z, 2, t.height * 1.5);
      }
    }
    if ((o.areaK -= dt) <= 0) { // cars, bins and, bit by bit, the buildings
      o.areaK = 0.32;
      const a = Math.random() * 6.283, r = 8 + Math.random() * (LAND_R - 8), x = o.x + Math.sin(a) * r, z = o.z - Math.cos(a) * r, y = o.y + 1 + Math.random() * 5;
      cb.area(x, y, z, 4, 55, LAND_AREA);
      this.slash(x, y, z, 3, 7);
      sfx('slice', x, y, z, 0.6);
    }
  }

  // ------------------------------------------------------------------ drawing
  render(dt, cam) {
    let n = 0;
    for (const c of this.cuts) {
      if (c.t <= 0) continue;
      c.t -= dt;
      if (c.t <= 0) continue;
      const k = c.t / c.life, w = c.w * k;
      _p.set(c.x, c.y, c.z);
      this.cutMesh.setMatrixAt(n, _m.compose(_p, c.q, _s.set(c.len * (1.15 - k * 0.15), w, w)));
      this.cutMesh.setColorAt(n++, _c.setRGB(c.r, c.g, c.b));
    }
    this._flush(this.cutMesh, n);
    if (n) this.cutMesh.instanceColor.needsUpdate = true;
    this.land.render(dt);
    this.landO.render(dt);
    let dark = 0;
    for (const w of [this.land, this.landO]) if (w.k > 0.01) dark = Math.max(dark, 0.7 * w.k * Math.max(0, Math.min(1, (LAND_R + 30 - Math.hypot(cam.position.x - w.x, cam.position.z - w.z)) / 30)));
    return dark;
  }

  _flush(m, n) {
    m.visible = n > 0;
    m.count = n;
    if (n) m.instanceMatrix.needsUpdate = true;
  }

  warm() {
    _m.makeTranslation(0, -60, 0);
    for (const m of [this.cutMesh]) { m.setMatrixAt(0, _m); m.count = 1; m.visible = true; }
    for (const m of this.land.all) { m.visible = true; m.position.set(0, -60, 0); }
  }
}
