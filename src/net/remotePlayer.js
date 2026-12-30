// Another player's hero on this iPad: their full model (whatever view they use),
// moved smoothly through an ~100 ms interpolation buffer, animated by the same code as
// your own hero, with a name tag (and health bar in co-op) and speech bubbles.
//
// For the host's enemies it also stands in for a hero (ctrl.pos, ko, takeDamage...),
// and in PvP / friendly fire it becomes something you can hit (`target`).
import { Vector3 } from 'three';
import { trailStep } from '../heroes/wardrobe.js';
import { buildRig } from '../heroes/rig.js';
import { sfx, ACTION_SFX } from '../audio/audio.js';
import { HEROES } from '../heroes/registry.js';
import { boltTrail, TRAVERSAL } from '../heroes/traversal.js';
import { DEFAULT_MOVE, MODE_FLY, MODE_GROUND } from '../heroes/controller.js';
import { Target } from '../combat/target.js';
import { html } from '../ui/dom.js';
import { POWER_TYPES, typeOf } from '../game/powerTypes.js';
import { ACTIONS, P_SMASH, P_GROUNDED, P_KO, P_CLOAK, P_TELEPORT, S_SHIELD, S_ROLL, S_SURF, S_REWIND, S_FROZEN, S_INVULN, S_SLOW, S_FAST, S_BACK, S_TYPE, S_MOONS } from './codec.js';
import { GiantBody, TITAN_TYPE, RADIUS } from '../game/titan.js';
import { angleDiff } from '../core/math.js';

const BUF = 12;
export const INTERP_MS = 100;
const _v = new Vector3();

/** Lets your attacks land on another player (PvP, or co-op with friendly fire). */
class RemoteTarget extends Target {
  constructor(rp) {
    super();
    this.rp = rp;
    this.netPlayer = rp;
    this.crowdDrawn = true; // the rig is in the scene already
    this.team = 'player';
    this.radius = 0.55;
    this.height = rp.eyeHeight + 0.2;
    this.lockHeight = rp.eyeHeight * 0.75;
    this.maxHp = this.hp = 100;
    this.weight = 1.2;
    this.proofAt = -9;
  }

  /** Eclipse is the master of time: Timepuh's time powers don't touch them. */
  get timeProof() {
    return this.rp.def.id === 'eclipse';
  }

  /** In SHADE: nobody can aim at them (or see them at all). */
  get unseen() {
    return this.rp.unseen;
  }

  update(dt) {
    const rp = this.rp, eye = rp.eyeHeight;
    if (this.eye !== eye) { // a titan: much more of them to hit
      this.eye = eye;
      this.radius = rp.big ? Math.max(0.55, RADIUS * rp.big.size) : 0.55;
      this.height = eye + 0.2;
      this.lockHeight = eye * 0.75;
    }
    this.position.copy(rp.ctrl.pos);
    this.heading = rp.heading;
    this.alive = rp.ko <= 0;
    this.hp = Math.max(1, rp.hpF * 100);
    if (this.flashT > 0) this.flashT -= dt;
    this.vel.set(0, 0, 0);
  }
}

export class RemotePlayer {
  constructor(session, info) {
    this.s = session;
    this.slot = info.slot;
    this.pid = info.pid;
    this.name = info.name;
    this.team = info.team || 0;
    this.heroId = info.hero;
    this.def = HEROES[info.hero] || HEROES.glizzy;
    this.scheme = info.scheme | 0;
    this.rig = buildRig(this.def, this.scheme);
    this.rig.onPlay = (n) => { const s = ACTION_SFX[n]; if (s) sfx(s, this.ctrl.pos.x, this.ctrl.pos.y + 1, this.ctrl.pos.z, 0.7); };
    session.scene.add(this.rig.root);
    this.eyeHeight = this.rig.eyeHeight;
    // stand-in controller for the shared animation code (and for enemy AI)
    const p = { ...DEFAULT_MOVE, ...TRAVERSAL[this.def.trav], ...(this.def.move || {}) };
    this.ctrl = {
      pos: new Vector3(), vel: new Vector3(), p, mode: MODE_GROUND, grounded: true, groundY: 0,
      speed: 0, distance: 0, justJumped: 0, landImpact: 0, heading: 0, flying: false,
    };
    this.heading = 0;
    this.hpF = 1;
    this.hurtT = 0;
    this.ult = 0;
    this.ko = 0;
    this.big = null; // Eclipse as a titan: their other body (game/titan.js)
    this._small = this.rig;
    this.state = 0;
    this.invuln = 0;
    this.lastHeard = performance.now();
    this.ping = 0;
    this.score = 0;
    this.deaths = 0;
    this.has = false; // received a state yet
    // interpolation buffer
    this.bt = new Float64Array(BUF);
    this.bx = new Float32Array(BUF);
    this.by = new Float32Array(BUF);
    this.bz = new Float32Array(BUF);
    this.bh = new Float32Array(BUF);
    this.bm = new Uint8Array(BUF);
    this.n = 0;
    this.head = 0;
    this.bolt = {}; // the lightning trail's own numbers (not `this`: it has a bx, by, bz too)
    this._act = -1;
    this.target = null;
    this.tag = null;
    this._tagKey = '';
    this._bubbleT = 0;
    this._wasGround = true;
    this._prevY = 0;
    this.time = 0;
  }

  /** Eclipse's SHADE: not a trace of them on anyone else's screen. (Vexmor's cloak leaves a shimmer.) */
  get unseen() {
    return this.rig.cloaked && this.heroId === 'eclipse';
  }

  /** Become hittable (PvP or friendly fire). */
  setHittable(on) {
    const c = this.s.combat;
    if (on && !this.target) {
      this.target = new RemoteTarget(this);
      this.target.update(0);
      this.target.setFlashMeshes(this.rig.meshes);
      c.add(this.target);
    } else if (!on && this.target) {
      c.remove(this.target);
      this.target = null;
    }
  }

  /** A state from the network (decoded player record). */
  push(st, now) {
    this.lastHeard = now;
    const first = !this.has;
    if (st.bits & P_TELEPORT || !this.has) this.n = 0; // jumped far: don't slide there
    const i = this.head;
    this.bt[i] = now;
    this.bx[i] = st.x; this.by[i] = st.y; this.bz[i] = st.z;
    this.bh[i] = st.h;
    this.bm[i] = st.mode | st.bits;
    this.head = (i + 1) % BUF;
    if (this.n < BUF) this.n++;
    this.has = true;
    if (st.hpF < this.hpF - 0.004) this.hurtT = 2.5; // the name tag says so
    this.hpF = st.hpF;
    this.ult = st.ult;
    this.state = st.st;
    this._titan(this.heroId === 'eclipse' && ((st.st >> S_TYPE) & 7) === TITAN_TYPE, first, st);
    this.rig.ptype = this.big ? 0 : (st.st >> S_TYPE) & 3; // Eclipse's power type and ring
    this.rig.moons = st.st >> S_MOONS;
    const ko = (st.bits & P_KO) !== 0;
    if (ko && this.ko <= 0) this.rig.play('hit', 0.5);
    this.ko = ko ? 1 : 0;
    this.rig.setCloak((st.bits & P_CLOAK) !== 0);
    this.invuln = st.st & S_INVULN ? 1 : 0;
    // an attack animation started over there: play it here
    if (st.actSeq !== this._act) {
      if (this._act >= 0 && st.act > 0 && ACTIONS[st.act]) this.rig.play(ACTIONS[st.act], 0.3);
      this._act = st.actSeq;
    }
  }

  /** Their TITAN button: grow (or, if I only just arrived, be that big already), or shrink back. */
  _titan(on, at1, st) {
    let b = this.big;
    if (on && !b) {
      b = this.big = new GiantBody(this.s);
      b.start(st.x, st.y, st.z);
      if (at1) b.k = 0.999;
      b.foot = 1e9; // (no footstep for the first look at it)
      this.rig.root.visible = false;
      this.rig = b.rig;
    } else if (b) b.up = on;
  }

  _bigStep(dt) {
    const b = this.big, c = this.ctrl;
    if (b.step(dt, this.ko ? 2 : 1) && !b.up) return this._smallAgain();
    this.eyeHeight = b.eye;
    b.tread(c);
  }

  _smallAgain() {
    this.big.dispose();
    this.big = null;
    this.rig = this._small;
    this.eyeHeight = this.rig.eyeHeight;
  }

  /** Fixed step: where they are now (100 ms in the past, smoothly). */
  step(dt, now) {
    this.time += dt;
    if (this.hurtT > 0) this.hurtT -= dt;
    if (!this.n) return;
    const rt = now - INTERP_MS;
    const c = this.ctrl;
    // newest sample at or before rt, and the one after it
    let a = -1, b = -1;
    for (let k = 0; k < this.n; k++) {
      const i = (this.head - 1 - k + BUF * 2) % BUF;
      if (this.bt[i] <= rt) {
        a = i;
        b = k > 0 ? (i + 1) % BUF : -1;
        break;
      }
      b = i;
    }
    let x, y, z, h, m;
    if (a < 0) {
      // everything is newer than the render time (just joined): take the oldest
      const i = b;
      x = this.bx[i]; y = this.by[i]; z = this.bz[i]; h = this.bh[i]; m = this.bm[i];
    } else if (b < 0 || this.bt[b] <= this.bt[a]) {
      // nothing newer yet: hold (a little extrapolation hides one late packet)
      x = this.bx[a]; y = this.by[a]; z = this.bz[a]; h = this.bh[a]; m = this.bm[a];
    } else {
      const u = Math.min(1, (rt - this.bt[a]) / (this.bt[b] - this.bt[a]));
      x = this.bx[a] + (this.bx[b] - this.bx[a]) * u;
      y = this.by[a] + (this.by[b] - this.by[a]) * u;
      z = this.bz[a] + (this.bz[b] - this.bz[a]) * u;
      h = this.bh[a] + angleDiff(this.bh[a], this.bh[b]) * u;
      m = u < 0.5 ? this.bm[a] : this.bm[b];
    }
    // velocity / speed for the run cycle
    if (dt > 0) {
      c.vel.set((x - c.pos.x) / dt, (y - c.pos.y) / dt, (z - c.pos.z) / dt);
      if (c.vel.lengthSq() > 320 * 320) c.vel.set(0, 0, 0); // teleported
    }
    c.speed = Math.hypot(c.vel.x, c.vel.z);
    c.distance += Math.min(c.speed, this.big ? 60 : 20) * dt;
    c.pos.set(x, y, z);
    c.heading = this.heading = h;
    c.mode = m & 7;
    c.flying = c.mode === MODE_FLY;
    const grounded = (m & P_GROUNDED) !== 0;
    if (grounded && !this._wasGround && this._prevVy < -6) c.landImpact = -this._prevVy;
    if (!grounded && this._wasGround && c.vel.y > 4) c.justJumped = 1;
    this._prevVy = c.vel.y;
    this._wasGround = grounded;
    c.grounded = grounded;
    if (this.big) this._bigStep(dt);
    if (c.p.superRun && !this.big && !this.hidden && !this.ko) {
      if (this.unseen) this.bolt.bn = 0;
      else boltTrail(this.s.fx, c, this.bolt);
    }
    // they fly and sprint through buildings on this screen too
    const run = (m & P_SMASH) !== 0;
    if ((run || c.mode === MODE_FLY) && !this.big && !this.hidden && !this.ko) {
      const q = this.s.ctrl.pos;
      if ((q.x - c.pos.x) ** 2 + (q.z - c.pos.z) ** 2 < 200 * 200) this.s.buildings.flyThrough(c.pos, c.vel, dt, false, run);
    }
    if (this.target) this.target.update(dt);
    if (this.rig.trail && !this.rig.cloaked && !this.hidden && !this.ko) trailStep(this.s.fx, this.rig.trail, c, dt);
  }

  /** Render rate: pose the model and place the name tag. */
  render(dt, camera, W, H, showHealth) {
    const c = this.ctrl;
    const r = this.rig;
    if (!this.has || this.hidden || this.unseen) {
      r.root.visible = false;
      if (this.tag && this._shown) {
        this._shown = false;
        this.tag.style.display = 'none';
      }
      return;
    }
    r.root.visible = true;
    if (this.big) r.sunDir = this.s.arena.dayNight?.sunDir;
    c.groundY = this.s.arena.world.groundHeight(c.pos.x, c.pos.z, 0.3, c.pos.y + 0.5);
    r.root.position.copy(c.pos);
    r.root.rotation.y = -this.heading;
    // knocked out: lie down
    r.bones.body.rotation.x += ((this.ko ? -1.4 : 0) - r.bones.body.rotation.x) * Math.min(1, dt * 8);
    // Eclipse's TIME FREEZE: everyone but the Eclipse who froze it holds their pose
    r.animate(c, this.s.combat.frozen && !(this.state & S_FROZEN) ? 0 : dt, this.time, null);
    this._tag(camera, W, H, showHealth);
  }

  // ------------------------------------------------------------------ name tag
  _tag(camera, W, H, showHealth) {
    if (!this.tag) {
      this.tag = html(`<div class="ntag"><div class="nt-bub"></div><div class="nt-name"></div><div class="nt-hero"></div><div class="nt-hp"><i></i></div><div class="nt-arrow"></div></div>`);
      this.tag.querySelector('.nt-name').textContent = this.name;
      this.tag.style.setProperty('--tc', this.def.color);
      this.tag.querySelector('.nt-hero').textContent = this.heroId === 'eclipse' ? 'ECLIPSE \u00b7 SEALED' : this.def.name;
      this.hpEl = this.tag.querySelector('.nt-hp i');
      this.bubEl = this.tag.querySelector('.nt-bub');
      document.getElementById('ui').appendChild(this.tag);
      this._hpQ = -1;
      this._shown = true;
      this._x = this._y = -1;
    }
    const c = this.ctrl;
    _v.set(c.pos.x, c.pos.y + this.eyeHeight * (this.big ? 1.12 : 1) + 0.75, c.pos.z).project(camera);
    let sx = (_v.x * 0.5 + 0.5) * W, sy = (-_v.y * 0.5 + 0.5) * H;
    const behind = _v.z > 1;
    const m = 40;
    const off = behind || sx < m || sx > W - m || sy < m + 60 || sy > H - m;
    if (off) {
      // slide out from the centre along their direction until it meets the screen edge
      let dx = sx - W / 2, dy = sy - H / 2;
      if (behind) { dx = -dx; dy = Math.max(0, -dy); }
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dx = 1;
      const kx = (W / 2 - m) / (Math.abs(dx) || 1e-6), ky = (H / 2 - m - 60) / (Math.abs(dy) || 1e-6);
      const k = Math.min(kx, ky);
      sx = W / 2 + dx * k;
      sy = Math.min(H * 0.62, H / 2 + dy * k);
    }
    const dist = camera.position.distanceTo(c.pos);
    // party games can hide a tag (hide & seek) or stop it pointing at people off screen (saboteur)
    const vis = !this.noTag && !(this.noArrow && off) && !(this.rig.cloaked && !off) && (off || dist < (this.big ? 500 : 160));
    const tc = this.tagColor || this.def.color;
    if (tc !== this._tc) {
      this._tc = tc;
      this.tag.style.setProperty('--tc', tc);
    }
    if (vis !== this._shown) {
      this._shown = vis;
      this.tag.style.display = vis ? '' : 'none';
    }
    if (!vis) return;
    const qx = Math.round(sx), qy = Math.round(sy);
    if (qx !== this._x || qy !== this._y) {
      this._x = qx; this._y = qy;
      this.tag.style.transform = `translate(${qx}px,${qy}px)`;
    }
    if (this.scanned && this.heroId !== 'eclipse') showHealth = true; // scanned by VOID (only Eclipse's player sees this)
    const key = (this.scanned ? 's' : '') + (off ? 'o' : '') + (showHealth ? 'h' : '') + (this.ko ? 'k' : this.hurtT > 0 ? 'u' : '');
    if (key !== this._tagKey) {
      this._tagKey = key;
      this.tag.classList.toggle('off', off);
      this.tag.classList.toggle('scan', !!this.scanned);
      this.tag.classList.toggle('hp', showHealth);
      this.tag.classList.toggle('ko', !!this.ko);
      this.tag.classList.toggle('hurt', !this.ko && this.hurtT > 0);
    }
    if (off) {
      // which way to point: from the screen centre to the player (only touch the style when it turns)
      const ang = Math.round(Math.atan2(sy - H / 2, sx - W / 2) * 20) / 20;
      if (ang !== this._ang) {
        this._ang = ang;
        this.tag.style.setProperty('--ang', ang + 'rad');
      }
    }
    const q = Math.round(this.hpF * 40);
    if (showHealth && q !== this._hpQ) {
      this._hpQ = q;
      this.hpEl.style.transform = `scaleX(${q / 40})`;
      this.hpEl.style.background = this.hpF < 0.3 ? '#ff5a3c' : '#5cdc4a';
    }
    if (this._bubbleT > 0) {
      this._bubbleT -= 1 / 60;
      if (this._bubbleT <= 0) this.bubEl.style.display = 'none';
    }
  }

  /** Speech bubble over their head (chat, quick chat, catchphrase). */
  say(text, sec = 3.5) {
    if (!this.tag) return;
    this.bubEl.textContent = text;
    this.bubEl.style.display = 'block';
    this._bubbleT = sec;
  }

  static ringBits(sh) {
    return sh ? ((sh.big.on && sh.big.body.up ? TITAN_TYPE : Math.max(0, POWER_TYPES.indexOf(typeOf(sh.type)))) << S_TYPE) | (sh.adapt.moons << S_MOONS) : 0;
  }

  /** States of the hero's toggled powers, for the bits other players see. */
  static stateBits(hero) {
    const s = hero.state || {};
    return (s.shield ? S_SHIELD : 0) | (s.rolling ? S_ROLL : 0) | (s.surfing ? S_SURF : 0) | (s.rewinding ? S_REWIND : 0) |
      (s.frozen || s.back ? S_FROZEN : 0) | (s.back ? S_BACK : 0) | (hero.def.id === 'eclipse' ? RemotePlayer.ringBits(hero.ctx?.shadows) : 0) | (s.tm === 1 ? S_SLOW : s.tm === 2 ? S_FAST : 0) | (hero.invuln > 0 ? S_INVULN : 0);
  }

  dispose() {
    this.setHittable(false);
    if (this.big) this._smallAgain();
    this.rig.root.removeFromParent();
    this.rig.root.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose?.(); });
    this.tag?.remove();
    this.tag = null;
  }
}
