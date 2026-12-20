// Hero runtime: rig + traversal profile + cooldowns + ultimate charge + power hooks.
// Each hero file supplies a definition (look, stats, powers); this class gives the
// powers a small toolkit (aim, muzzle points, beams, strikes, channels, speech).
//
// Combat/enemies arrive in stages 9-10: `strike()` is the single place damage will
// be applied; for now it shows impacts and charges the ultimate.
import { Vector3 } from 'three';
import { buildRig } from './rig.js';
import { TRAVERSAL } from './traversal.js';
import { input, consume } from '../input/inputState.js';
import { MODE_GROUND, MODE_FLY } from './controller.js';

const _a = new Vector3();
const ULT_PASSIVE = 1 / 40; // until enemies exist, the ultimate also charges over time

export class Hero {
  /**
   * @param {object} def hero definition
   * @param {object} ctx { scene, fx, world, ctrl, cam, shake, say(text, ms), toast(text), tint(color, s), session }
   */
  constructor(def, ctx) {
    this.def = def;
    this.ctx = ctx;
    this.fx = ctx.fx;
    this.world = ctx.world;
    this.ctrl = ctx.ctrl;
    this.rig = buildRig(def);
    ctx.scene.add(this.rig.root);
    this.eyeHeight = this.rig.eyeHeight;
    this.maxHp = def.stats.health;
    this.hp = this.maxHp;
    this.cd = { attack: 0, special: 0, move: 0, extra: 0 };
    this.cdMax = { attack: def.cd.attack, special: def.cd.special, move: def.cd.move || 0, extra: def.cd.extra || 0 };
    this.ult = 0;
    this.combo = 0;
    this.comboT = 0;
    this.channel = null; // held power: { name, t, max, btn, step(h, dt, t), end(h) }
    this.stun = 0;
    this.meter = null; // { label, value 0..1, color } shown as a HUD bar (Helion's heat)
    this.specialIndex = 0;
    this.state = {}; // per-hero scratch
    this.time = 0;
    this.aim = new Vector3(0, 0, -1); // facing incl. camera pitch
    this.fwd = new Vector3(0, 0, -1); // flat facing
    this.right = new Vector3(1, 0, 0);
    def.init?.(this);
  }

  applyTraversal() {
    this.ctrl.setParams({ ...TRAVERSAL[this.def.trav], ...(this.def.move || {}) });
    this.ctrl.speedMul = 1;
  }

  dispose() {
    this.channelEnd();
    this.def.dispose?.(this);
    this.rig.root.removeFromParent();
  }

  get scale() {
    return this.rig.scale;
  }

  // ------------------------------------------------------------------ helpers for powers
  /** World point relative to the hero: side (+right), up (metres, pre-scale), forward. */
  at(side, up, fwd, out = _a) {
    const p = this.ctrl.pos;
    const s = this.rig.scale;
    return out.set(
      p.x + this.right.x * side * s + this.fwd.x * fwd * s,
      p.y + up * s,
      p.z + this.right.z * side * s + this.fwd.z * fwd * s,
    );
  }

  /** Cast along `dir` from o; returns the hit distance (or max). */
  cast(o, dir, max) {
    return Math.min(max, this.world.raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, max, 0, 16));
  }

  /** Damage placeholder: impact flash at a point (enemies hook in here at stage 9). */
  strike(x, y, z, radius, dmg, hex = 0xffffff) {
    this.fx.burst(x, y, z, 6 + Math.min(10, dmg / 4) | 0, 6 + radius * 2, 0.3, 0.1 + radius * 0.04, hex);
    this.chargeUlt(dmg * 0.0025);
  }

  /**
   * Laser from o along dir (normalised): stops at walls, sparks where it hits.
   * rec: a held beam record (fx.beam(..., -1)) to move instead of spawning a new one.
   */
  laser(o, dir, max, width, hex, life = 0.12, dmg = 8, rec = null) {
    const ox = o.x, oy = o.y, oz = o.z;
    const d = Math.min(max, this.world.raycast(ox, oy, oz, dir.x, dir.y, dir.z, max, 0, 16));
    const ex = ox + dir.x * d, ey = oy + dir.y * d, ez = oz + dir.z * d;
    if (rec) this.fx.setBeam(rec, ox, oy, oz, ex, ey, ez);
    else this.fx.beam(ox, oy, oz, ex, ey, ez, width, hex, life);
    if (d < max && (!rec || Math.random() < 0.5)) this.strike(ex, ey, ez, width * 2, dmg, hex);
    return d;
  }

  /** Melee hit in front: impact at reach (dmg), small lunge so it connects. */
  melee(reach, up, dmg, hex = 0xffffff, lunge = 2) {
    const c = this.ctrl;
    if (c.mode === MODE_GROUND && lunge) {
      c.vel.x += this.fwd.x * lunge;
      c.vel.z += this.fwd.z * lunge;
    }
    const p = this.at(0, up, reach);
    this.strike(p.x, p.y, p.z, 0.6, dmg, hex);
    this.shake(0.08 + dmg * 0.004);
  }

  chargeUlt(v) {
    this.ult = Math.min(1, this.ult + v);
  }

  shake(a) {
    this.ctx.shake.add(a);
  }

  say(text, ms = 2200) {
    this.ctx.say(text, ms);
  }

  /** Start a held power; it runs until its button is released or `max` seconds pass. */
  channelStart(name, btn, max, step, end) {
    this.channelEnd();
    this.channel = { name, btn, t: 0, max, step, end };
  }

  channelEnd() {
    const ch = this.channel;
    if (!ch) return;
    this.channel = null;
    ch.end?.(this, ch);
  }

  /** Face the camera's direction (so attacks go where the player is looking). */
  faceAim() {
    const cam = this.ctx.cam;
    const lt = cam.lockTarget;
    if (cam.fpWanted) {
      // first person: always face the crosshair
      this.ctrl.heading = cam.yaw;
    } else if (lt) {
      const c = this.ctrl;
      c.heading = Math.atan2(lt.position.x - c.pos.x, -(lt.position.z - c.pos.z));
    } else if (!this.ctrl.moving) {
      this.ctrl.heading = cam.yaw;
    }
    this._updateBasis();
  }

  _updateBasis() {
    const cam = this.ctx.cam;
    const fp = cam.fpWanted;
    // In first person, powers go where the crosshair points (yaw + full pitch range).
    const h = fp ? cam.yaw : this.ctrl.heading;
    this.fwd.set(Math.sin(h), 0, -Math.cos(h));
    this.right.set(Math.cos(h), 0, Math.sin(h));
    const pitch = fp ? Math.max(-1.45, Math.min(1.45, cam.aimPitch)) : Math.max(-0.7, Math.min(0.9, cam.aimPitch));
    const cp = Math.cos(pitch);
    this.aim.set(this.fwd.x * cp, Math.sin(pitch), this.fwd.z * cp);
  }

  get onGround() {
    return this.ctrl.mode === MODE_GROUND;
  }

  get flying() {
    return this.ctrl.mode === MODE_FLY;
  }

  // ------------------------------------------------------------------ per step
  /** Read buttons (consume() keeps presses buffered until the power is ready). */
  step(dt) {
    const def = this.def;
    const P = def.powers;
    this.time += dt;
    this._updateBasis();
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    this.chargeUlt(ULT_PASSIVE * dt);

    if (this.stun > 0) {
      this.stun -= dt;
      this.channelEnd();
    } else if (this.channel) {
      const ch = this.channel;
      ch.t += dt;
      const held = ch.btn ? input.btn[ch.btn].held : true;
      ch.step?.(this, dt, ch.t, ch);
      if (this.channel === ch && ((!held && ch.t > 0.12) || ch.t >= ch.max)) this.channelEnd();
    } else {
      const layout = def.layout || 'default';
      if (layout === 'default') {
        if (this.cd.attack === 0 && consume('attack')) {
          this.faceAim();
          this.cd.attack = this.cdMax.attack;
          this.combo = (this.combo + 1) % 64;
          this.comboT = 0.9;
          P.attack(this);
        }
        if (this.cd.special === 0 && consume('special')) {
          this.faceAim();
          this.cd.special = this.cdMax.special;
          P.special(this);
          this.chargeUlt(0.04);
        }
        if (this.ult >= 1 && consume('ultimate')) {
          this.faceAim();
          this.ult = 0;
          this.say(def.catchphrase);
          this.ctx.cinematic?.(def.cinematic ?? 2.6); // brief third-person shot in first person
          P.ultimate(this);
        }
        if (P.cycle && consume('cycle')) P.cycle(this);
        if (P.shield) P.shield(this, input.btn.shield.held, dt);
      } else {
        P.buttons(this, dt);
      }
    }
    // MOVE ability: press and/or hold (flyers' boost is handled by the session)
    if (P.move && this.stun <= 0) P.move(this, dt);
    P.step?.(this, dt);
    // un-stick consumed presses of buttons this hero doesn't use
    if (!P.cycle) consume('cycle');
  }

  /** Render-time animation (interpolated pose). */
  animate(dt, t) {
    this.rig.animate(this.ctrl, dt, t, this);
  }

  /** Status for the HUD buttons: 0..1 cooldown fractions. */
  cdFrac(name) {
    const m = this.cdMax[name];
    return m ? this.cd[name] / m : 0;
  }
}
