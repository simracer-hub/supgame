// Hero runtime: rig + traversal profile + cooldowns + ultimate charge + power hooks.
// Each hero file supplies a definition (look, stats, powers); this class gives the
// powers a small toolkit (aim, muzzle points, beams, strikes, channels, speech).
//
// Combat (stage 9): strike / cone / laser / melee / zone send hits through ctx.combat;
// projectiles carry damage via fx.projectile opts. takeDamage() is the way in.
import { sfx } from '../audio/audio.js';
import { Vector3 } from 'three';
import { settings } from '../core/settings.js';
import { buildRig } from './rig.js';
import { TRAVERSAL } from './traversal.js';
import { input, consume } from '../input/inputState.js';
import { MODE_GROUND, MODE_FLY, MODE_DASH, DEFAULT_MOVE, GIANT_MOVE } from './controller.js';
import { tune } from './eclipseTune.js';
import { progress } from '../game/progress.js';
import { emit } from '../core/events.js';
import { EXTRAS } from './extras.js';

const _a = new Vector3();
const _t = new Vector3();
const ULT_PASSIVE = 1 / 150; // a trickle; hitting things is what really charges it
const NO_OPTS = Object.freeze({});
const MELEE = { kb: 0, up: 0, pop: null };
const TICK_OPTS = Object.freeze({ tick: true });
const LASER = { kb: 2, up: 0 };
function laserOpts(dmg) {
  LASER.kb = 1.5 + dmg * 0.08;
  LASER.up = dmg >= 20 ? 2.5 : 0;
  return LASER;
}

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
    this.ko = 0; // knocked out: seconds until respawn
    this.giant = null; // Eclipse as a titan (game/titan.js)
    this.invuln = 0;
    this.hurtT = 0;
    this.dodgeT = 0;
    this.calmT = 0;
    this.cd = { attack: 0, special: 0, move: 0, extra: 0 };
    this.extra = EXTRAS[def.id] || null; // second special (heroes with seven powers don't have one)
    this.cdMax = { attack: def.cd.attack, special: def.cd.special, move: def.cd.move || 0, extra: this.extra?.cd || 0 };
    this.cd.punch = 0; // PUNCH button: heroes whose main attack isn't a punch (def.punch)
    this.cdMax.punch = 0.15;
    this.ult = 0;
    this.dmgMul = 1;
    this.ultMul = 1;
    this.areaMul = 1;
    this.spdMul = 1;
    this.refreshMods();
    this.hp = this.maxHp;
    this.combo = 0;
    this.comboT = 0;
    this.channel = null; // held power: { name, t, max, btn, step(h, dt, t), end(h) }
    this.stun = 0;
    this.awe = 0; // multiplayer: seconds left staring at another Eclipse's STARWELL
    this.meter = null; // { label, value 0..1, color } shown as a HUD bar (Helion's heat)
    this.specialIndex = 0;
    this.chargeT = 0; // heavy-attack charge 0..1 (hold ATTACK)
    this._chargeFx = 0;
    this.colorHex = parseInt(String(def.color || '#ffffff').slice(1), 16);
    this.state = {}; // per-hero scratch
    this.time = 0;
    this.aim = new Vector3(0, 0, -1); // facing incl. camera pitch
    this.fwd = new Vector3(0, 0, -1); // flat facing
    this.right = new Vector3(1, 0, 0);
    def.init?.(this);
  }

  /** Upgrade tree -> stats (called on creation and whenever an upgrade is bought). */
  refreshMods() {
    const m = progress.mods(this.def.id);
    const frac = this.maxHp ? this.hp / this.maxHp : 1;
    this.maxHp = Math.round(this.def.stats.health * m.hp * (this.def.id === 'eclipse' ? tune.health : 1));
    this.hp = Math.max(1, Math.round(this.maxHp * frac));
    const cd = this.def.cd;
    this.cdMax.special = cd.special * m.cd;
    this.cdMax.move = (cd.move || 0) * m.cd;
    this.cdMax.extra = (this.extra?.cd || 0) * m.cd;
    const ecl = this.def.id === 'eclipse'; // his STAT CONTROL screen dials these
    this.dmgMul = m.dmg * (ecl ? tune.power : 1);
    this.ultMul = m.ult;
    this.areaMul = m.area;
    this.reflexMul = m.reflex;
    progress.fortune = m.fortune;
    const spd = m.spd * (ecl ? tune.speed : 1);
    const spdChanged = this.spdMul !== spd || (ecl && this._jumpMul !== tune.jump);
    this.spdMul = spd;
    this._jumpMul = ecl ? tune.jump : 1;
    if (spdChanged && this._travApplied) this.applyTraversal();
  }

  applyTraversal() {
    const p = { ...TRAVERSAL[this.def.trav], ...(this.def.move || {}) };
    for (const k of ['runSpeed', 'flySpeed', 'wallRunSpeed']) if (p[k]) p[k] *= this.spdMul;
    if (this.def.id === 'eclipse') {
      // STAT CONTROL: climbing follows his speed; jump height goes with the square of take-off speed
      if (!tune.rush) p.superRun = p.superFly = p.superWall = 0;
      if (p.superWall) p.superWall *= Math.min(1, tune.speed);
      if (p.flyClimb) p.flyClimb *= tune.speed;
      if (p.flyAccel) p.flyAccel *= Math.max(0.5, tune.speed);
      p.jumpSpeed = (p.jumpSpeed ?? DEFAULT_MOVE.jumpSpeed) * Math.sqrt(tune.jump);
    }
    if (this.onFoot) { // party games: everyone runs, at the same speed
      p.flySpeed = p.superRun = p.superFly = p.superWall = 0;
      p.runSpeed = this.onFoot;
    }
    if (this.giant) Object.assign(p, GIANT_MOVE, { radius: this.giant.radius, runSpeed: GIANT_MOVE.runSpeed * Math.max(0.5, Math.min(1.5, this.spdMul)) });
    this.ctrl.setParams(p);
    this.ctrl.speedMul = 1;
    this._travApplied = true;
  }

  /** Changed outfit: a new model, and everything else carries on. */
  redress() {
    const big = this.giant ? this.rig : null; // (as a titan: his usual body is put away)
    const old = big ? this.giant.small : this.rig;
    this.rig = buildRig(this.def);
    this.rig.onPlay = old.onPlay;
    this.rig.root.position.copy(old.root.position);
    this.rig.root.rotation.copy(old.root.rotation);
    old.root.removeFromParent();
    old.root.traverse((o) => o.geometry?.dispose());
    if (big) {
      this.giant.small = this.rig;
      this.rig = big;
      return;
    }
    this.ctx.scene.add(this.rig.root);
    if (old.cloaked) this.rig.setCloak(true);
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

  get combat() {
    return this.ctx.combat;
  }

  /** Area hit: impact flash + damage to everything within radius. o: combat options. */
  strike(x, y, z, radius, dmg, hex = 0xffffff, o = NO_OPTS) {
    this.fx.burst(x, y, z, 6 + Math.min(10, dmg / 4) | 0, 6 + radius * 2, 0.3, 0.1 + radius * 0.04, hex);
    return this.combat ? this.combat.hitSphere(x, y, z, radius, dmg, o) : 0;
  }

  /** Cone hit from o along dir (sprays, breath). halfDeg = half-angle in degrees. */
  cone(o, dir, range, halfDeg, dmg, opts = NO_OPTS) {
    return this.combat ? this.combat.hitCone(o.x, o.y, o.z, dir.x, dir.y, dir.z, range, Math.cos((halfDeg * Math.PI) / 180), dmg, opts) : 0;
  }

  /** Lingering damage/status area (clouds, bubbles). */
  zone(x, y, z, r, life, dmg, opts = NO_OPTS, every = 0.25) {
    return this.combat?.zone(x, y, z, r, life, dmg, opts, every);
  }

  /**
   * Hurt the hero. (fx, fz) = where it came from; attacker = the Target (for reflects).
   * Returns true if it landed.
   */
  takeDamage(dmg, fx, fz, kb = 4, attacker = null, src = null) {
    if (this.ko > 0 || this.invuln > 0 || dmg <= 0 || this.noHurt) return false; // noHurt: multiplayer party games
    if (this.ctrl.mode === MODE_DASH) {
      this.ctx.feel?.dodged();
      // dashing through an attack dodges it
      if (this.dodgeT <= 0) {
        const p = this.ctrl.pos;
        this.combat?.popups.word(p.x, p.y + this.eyeHeight + 0.6, p.z, 'DODGE!', '#7fe6ff');
        this.dodgeT = 0.4;
      }
      return false;
    }
    if (this.def.onDamage && this.def.onDamage(this, dmg, fx, fz, attacker, kb, src) === false) return false;
    dmg *= this.state.tough ?? 1; // Eclipse's ring
    this.hp -= dmg;
    this.hurtT = 0.35;
    this.calmT = 0;
    const c = this.ctrl;
    let dx = c.pos.x - fx, dz = c.pos.z - fz;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    if (c.mode !== MODE_FLY && !this.giant) {
      c.vel.x += dx * kb;
      c.vel.z += dz * kb;
    }
    this.rig.play('hit', 0.3);
    this.shake(0.25);
    this.ctx.hurt?.(dmg, fx, fz);
    if (this.hp <= 0) {
      this.hp = 0;
      this.ko = 3;
      this.channelEnd();
      this.ctx.knockedOut?.();
    }
    return true;
  }

  /**
   * Laser from o along dir (normalised): stops at walls, sparks where it hits.
   * rec: a held beam record (fx.beam(..., -1)) to move instead of spawning a new one.
   */
  laser(o, dir, max, width, hex, life = 0.12, dmg = 8, rec = null) {
    const ox = o.x, oy = o.y, oz = o.z;
    let d = Math.min(max, this.world.raycast(ox, oy, oz, dir.x, dir.y, dir.z, max, 0, 16));
    // the first target in the way stops the beam and takes the hit
    const cb = this.combat;
    if (cb && dmg > 0) {
      const td = cb.rayTest(ox, oy, oz, dir.x, dir.y, dir.z, d, width);
      if (cb.rayTarget) {
        d = td;
        cb.damage(cb.rayTarget, dmg, rec ? TICK_OPTS : laserOpts(dmg), ox, oz);
      }
    }
    const ex = ox + dir.x * d, ey = oy + dir.y * d, ez = oz + dir.z * d;
    if (cb && dmg > 0 && (!rec || Math.random() < 0.3)) cb.area(ex, ey, ez, 0.8 + width, dmg, rec ? TICK_OPTS : LASER);
    if (rec) this.fx.setBeam(rec, ox, oy, oz, ex, ey, ez);
    else this.fx.beam(ox, oy, oz, ex, ey, ez, width, hex, life);
    if (d < max && (!rec || Math.random() < 0.35)) this.fx.burst(ex, ey, ez, rec ? 3 : 6, 6, 0.3, 0.1 + width * 0.1, hex);
    return d;
  }

  /** Melee hit in front: impact at reach (dmg), small lunge so it connects. */
  melee(reach, up, dmg, hex = 0xffffff, lunge = 2) {
    const c = this.ctrl;
    const s = this.rig.scale;
    // close the gap: slide towards a target just out of reach in front
    const cb = this.combat;
    const tgt = cb ? cb.bestTarget(c.pos.x, c.pos.y + 1, c.pos.z, this.fwd.x, 0, this.fwd.z, reach * s + 3.5, 0.6) : null; // small heroes close the gap too
    let extra = 0;
    if (tgt) {
      const d = Math.hypot(tgt.position.x - c.pos.x, tgt.position.z - c.pos.z) - tgt.radius;
      if (d > reach * s) extra = Math.min(14, (d - reach * s) * 9);
    }
    if (c.mode === MODE_GROUND && (lunge || extra)) {
      c.vel.x += this.fwd.x * (lunge + extra);
      c.vel.z += this.fwd.z * (lunge + extra);
    }
    const p = this.at(0, up, reach);
    if (extra > 0) {
      // the lunge carries the blow to the target
      p.x = tgt.position.x - this.fwd.x * tgt.radius * 0.5;
      p.z = tgt.position.z - this.fwd.z * tgt.radius * 0.5;
    }
    // forgiving reach: a 1 m ball in front (scaled with the hero). Light hits keep the
    // target close for the next one; the heavy finisher launches it.
    const heavy = dmg >= 16;
    MELEE.quick = !heavy;
    MELEE.kb = heavy ? 7 + lunge : 1.2 + dmg * 0.05;
    MELEE.up = heavy ? 3.5 : 0.6;
    this.fx.burst(p.x, p.y, p.z, 5, 5, 0.25, 0.1, hex);
    const n = this.combat ? this.combat.hitSphere(p.x, p.y, p.z, 1.0 * this.rig.scale, dmg, MELEE) : 0;
    this.shake(n ? 0.12 + dmg * 0.006 : 0.05);
  }

  /** PUNCH button: jab, cross, then a big uppercut. */
  _punch() {
    if (this.giant) return this.giant.punch(this);
    const d = this.def.punch;
    this.faceAim();
    this.combo = (this.combo + 1) % 63; // a multiple of 3, so the pattern never skips
    this.comboT = 0.9;
    this.lastMove = 'punch';
    const big = this.combo % 3 === 0;
    this.cd.punch = this.cdMax.punch * (big ? 1.4 : 1);
    this.rig.play('punch', big ? 0.22 : 0.14);
    this.melee(1.2, d.up, big ? d.dmg * 1.6 : d.dmg, d.hex, big ? 5 : 2);
    const p = this.at(0, d.up, 1.2);
    if (big) this.fx.ring(p.x, p.y, p.z, 0.2, 1.8, 0.25, d.hex, 1, 2, true, this.ctrl.heading);
  }

  /**
   * Hold ATTACK to charge a heavy attack (every hero on the default layout): the first
   * press still lands a normal hit; keep holding and the hand glows, release when full
   * for a heavy blow that launches the target. A hero can supply its own `heavy(h)`.
   */
  _chargeAttack(dt) {
    const b = input.btn.attack;
    if (b.held && b.heldTime > 0.3 && this.stun <= 0 && !this.channel) {
      const was = this.chargeT;
      this.chargeT = Math.min(1, this.chargeT + dt / 0.7);
      this._chargeFx -= dt;
      if (this._chargeFx <= 0) {
        this._chargeFx = 0.08;
        const p = this.at(0.35, 1.1, 0.5);
        this.fx.burst(p.x, p.y, p.z, this.chargeT >= 1 ? 4 : 2, 2.5, 0.25, 0.08, this.colorHex);
      }
      if (was < 1 && this.chargeT >= 1) {
        const p = this.ctrl.pos;
        this.fx.ring(p.x, p.y + 1, p.z, 0.4, 1.6, 0.25, this.colorHex, 0.6);
        sfx('cast', p.x, p.y, p.z, 0.6);
      }
    } else if (this.chargeT > 0) {
      if (this.chargeT >= 1 && !b.held && this.stun <= 0) {
        this.faceAim();
        this.cd.attack = this.cdMax.attack * 2;
        this.lastMove = 'heavy';
        const P = this.def.powers;
        if (this.ctx.feel?.slam()) { /* in the air: a dive slam */ } else if (P.heavy) P.heavy(this);
        else {
          this.rig.play('punch', 0.34);
          this.melee(1.5, 1.0, 30, this.colorHex, 6);
          const p = this.at(0, 0.2, 1.6);
          this.fx.ring(p.x, p.y, p.z, 0.5, 4.5, 0.35, this.colorHex, 1.2);
          this.shake(0.35);
        }
      }
      this.chargeT = 0;
    }
  }

  chargeUlt(v) {
    if (this.ultGrace > 0 || (this.channel && this.channel.ult)) return; // the ultimate can't refill itself
    this.ult = Math.min(1, this.ult + v * this.ultMul);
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
    let lt = cam.lockTarget;
    if (!lt && !cam.fpWanted && settings.autoAim && this.combat) {
      // melee range auto-face: turn to a nearby target roughly where the camera looks
      const p = this.ctrl.pos;
      const y = cam.yaw;
      lt = this.combat.bestTarget(p.x, p.y + 1, p.z, Math.sin(y), 0, -Math.cos(y), 6 * this.rig.scale + 2, 0.5);
    }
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
    // Soft auto-aim: bend the aim onto a target near it (locked target always wins).
    const cb = this.combat;
    if (cb && (settings.autoAim || cam.lockTarget)) {
      const p = this.ctrl.pos;
      const ey = p.y + this.eyeHeight * 0.8;
      let t = cam.lockTarget && cam.lockTarget.alive !== false ? cam.lockTarget : null;
      if (!t) t = cb.bestTarget(p.x, ey, p.z, this.aim.x, this.aim.y, this.aim.z, 34, fp ? 0.985 : 0.95);
      if (t) {
        _t.set(t.position.x - p.x, t.position.y + t.lockHeight - ey, t.position.z - p.z).normalize();
        this.aim.lerp(_t, fp ? 0.7 : 0.9).normalize();
      }
    }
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
    if (this.invuln > 0) this.invuln -= dt;
    if (this.ultGrace > 0) this.ultGrace -= dt;
    if (this.hurtT > 0) this.hurtT -= dt;
    if (this.dodgeT > 0) this.dodgeT -= dt;
    // out of the fight for a few seconds: health comes back
    this.calmT += dt;
    if (this.calmT > 5 && this.ko <= 0 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.08 * dt);
    if (this.ko > 0) {
      // knocked out: the session counts down and respawns
      for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
      return;
    }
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
      if (def.punch && this.cd.punch === 0 && (consume('punch') || input.btn.punch.held || (layout !== 'default' && consume('attack')))) this._punch();
      if (layout === 'default') {
        if (this.cd.attack === 0 && consume('attack')) {
          this.faceAim();
          this.cd.attack = this.cdMax.attack;
          this.combo = (this.combo + 1) % 64;
          this.comboT = 0.9;
          this.lastMove = 'attack';
          P.attack(this);
        }
        this._chargeAttack(dt);
        if (this.cd.special === 0 && consume('special')) {
          this.faceAim();
          this.cd.special = this.cdMax.special;
          this.lastMove = 'special';
          P.special(this);
          this.chargeUlt(0.04);
        }
        if (this.extra && this.cd.extra === 0 && (consume('extra') || (!P.cycle && consume('cycle')))) {
          this.faceAim();
          this.cd.extra = this.cdMax.extra;
          this.lastMove = 'extra';
          this.extra.fire(this);
          this.chargeUlt(0.03);
        }
        if (this.ult >= 1 && consume('ultimate')) {
          this.faceAim();
          this.ult = 0;
          this.say(def.catchphrase);
          this.ctx.cinematic?.(def.cinematic ?? 2.6); // brief third-person shot in first person
          this.ultGrace = def.ultTime ?? 0.8; // hits from the ultimate itself don't refill the meter
          sfx('ult');
          this.lastMove = 'ultimate';
          emit('ultimate');
          P.ultimate(this);
          if (this.channel) this.channel.ult = true;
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
    this.extra?.step?.(this, dt);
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
