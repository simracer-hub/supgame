// A city enemy: Target physics/statuses + a rigid-part body drawn by the Crowd renderer
// + a small state machine per AI style. Every attack is telegraphed (red glow and a
// wind-up pose) so it can be dodged; enemies are knocked out, never killed, and vanish
// in a puff of smoke ("taken in") a few seconds after going down.
import { Group, Color, Vector3 } from 'three';
import { Target } from '../target.js';
import { KINDS, ELITES } from './kinds.js';
import { sfx } from '../../audio/audio.js';
import { gripGlow } from './crowd.js';
import { PROJ_ORB, PROJ_ROCK, END_SPARKS, END_PUFF } from '../../fx/effects.js';
import { angleDiff, dampAngle, damp } from '../../core/math.js';

const _c = new Color();
const _bk = new Vector3();
const _push = { x: 0, z: 0, nx: 0, nz: 0, hit: false, climbable: false };

const BACKUP = ['grunt', 'grunt', 'gunner'];
const STEER = [0.7, -0.7, 1.4, -1.4, 2.1, -2.1];
const ACT_NONE = 0, ACT_WINDUP = 1, ACT_RECOVER = 2, ACT_CHARGE = 3, ACT_LEAP = 4, ACT_BURST = 5;
const BOOM = { x: 0, y: 0, z: 0, r: 0, dmg: 0 };
const BLAST = { kb: 11, up: 8, noStop: true };


function rnd(r) {
  return r[0] + Math.random() * (r[1] - r[0]);
}

let UID = 1;
export class Enemy extends Target {
  constructor(kindId) {
    super();
    const k = (this.kind = KINDS[kindId]);
    this.kindId = kindId;
    this.maxHp = this.hp = k.hp;
    this.weight = k.weight;
    this.radius = 0.42 * k.scale;
    this.height = (k.flying ? 0.7 : 1.85) * k.scale;
    this.lockHeight = k.flying ? 0.2 : 1.2 * k.scale;
    this.koDur = 2.6;
    this.object.scale.setScalar(k.scale);
    this.pal = new Float32Array(9);
    this.fxFlash = 0;
    this.fxGlow = 0;
    this.parts = []; // [node, batchName]
    this._build();
    this.group = null; // shared { aggro } with the enemies it spawned with
    this.aggro = false;
    this.gone = false;
    this.event = false; // part of a random event: the director doesn't tidy it away when far
    this.token = null; // attack token held ('melee' | 'ranged')
    this.clock = Math.random() * 10;
    this.crowdDrawn = true;
    this.palSeed = 0;
    this.ghost = false; // multiplayer guest copy of a host enemy
    this.netId = 0;
    this.nb = null; // its interpolation buffer (net code)
    this.elite = 0; // index into ELITES
    this.mini = null; // a wanted villain (see bounties.js)
    this.sizeMul = 1; this.spd = 1; this.pow = 1;
    this.rallyT = 0; this.boomT = 0; this.trickT = 0; this.auraT = 0; this.evadeT = 0; this.called = false; this.fuse = false;
    this.crown = null;
    this.hitByMe = -1e9; // when this player last hit it (KO credit)
  }

  _node(parent, x, y, z) {
    const n = new Group();
    n.position.set(x, y, z);
    parent.add(n);
    return n;
  }

  _build() {
    const k = this.kind, b = this.body;
    if (k.flying) {
      this.core = this._node(b, 0, 0, 0);
      this.parts.push([this.core, 'droneBody']);
      this.rotors = [];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const r = this._node(this.core, Math.cos(a) * 0.6, 0.09, Math.sin(a) * 0.6);
        this.rotors.push(r);
        this.parts.push([r, 'rotor']);
      }
      return;
    }
    this.torso = this._node(b, 0, 0, 0);
    this.parts.push([this.torso, k.torso || 'torso']);
    this.head = this._node(b, 0, 1.56, 0);
    this.parts.push([this.head, k.head || 'headBeanie']);
    this.legL = this._node(b, -0.12, 0.95, 0);
    this.legR = this._node(b, 0.12, 0.95, 0);
    this.armL = this._node(b, -0.31, 1.44, 0);
    this.armR = this._node(b, 0.31, 1.44, 0);
    this.parts.push([this.legL, 'leg'], [this.legR, 'leg'], [this.armL, 'arm'], [this.armR, 'arm']);
    if (k.weapon) {
      this.propR = this._node(this.armR, 0, -0.6, 0);
      this.parts.push([this.propR, k.weapon]);
    }
    if (k.left) {
      this.propL = this._node(this.armL, 0, -0.3, 0);
      this.parts.push([this.propL, k.left]);
    }
    if (k.carry) {
      this.carry = this._node(b, 0, 2.05, -0.05);
      this.carryPart = [this.carry, k.carry];
      this.parts.push(this.carryPart);
    }
  }

  /** Fresh enemy at (x, y, z) with a random palette. */
  spawn(x, y, z, heading, group) {
    const k = this.kind;
    this.spawnAt(x, y, z, heading);
    this.group = group;
    this.aggro = false;
    this.gone = false;
    this.uid = UID++;
    this.echo = false; // knocked out once already, then brought back by Eclipse's REWIND
    this.token = null;
    this.act = ACT_NONE;
    this.actT = 0;
    this.cool = rnd(k.cool) * 0.6;
    this.walk = Math.random() * 6;
    this.moveAmt = 0;
    this.steerT = Math.random() * 0.3;
    this.steer = 0;
    this.losT = 0;
    this.los = true;
    this.strafe = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = 1 + Math.random() * 2;
    this.idleT = Math.random() * 3;
    this.idleH = heading;
    this.shotsLeft = 0;
    this.beam = null;
    this.hoverY = 5 + Math.random() * 2;
    this.fled = false;
    this.rallyT = 0; this.boomT = 0; this.trickT = 2 + Math.random() * 2; this.auraT = 0; this.evadeT = 0; this.called = false; this.fuse = false;
    this.weight = k.weight;
    this.mini = null;
    this.setElite(0);
    this.resize(1);
    this.aimPitch = 0;
    // enemies are reused: never start with a pose left broken by the last one (it wouldn't be drawn)
    if (!Number.isFinite(this.clock)) this.clock = 0;
    this.lean = 0;
    this.armR?.rotation.set(0, 0, 0);
    this.armL?.rotation.set(0, 0, 0);
    this.exitT = 0;
    if (this.carryPart) this.hasCarry = true;
    this.setPalette((Math.random() * 256) | 0);
    if (k.flying) {
      this.position.y += this.hoverY;
      this.home.y = this.position.y;
    }
  }

  /** Eclipse's REWIND undid the knockout: back on its feet, in the middle of nothing. */
  unKO() {
    this.alive = true;
    this.koT = 0;
    this.boomT = 0;
    this.gone = false;
    this.echo = true;
    this.spinV = 0;
    if (this.kind.flying) this.body.rotation.set(0, 0, 0);
  }

  resize(m) {
    const k = this.kind, s = k.scale * m;
    this.sizeMul = m;
    this.object.scale.setScalar(s);
    this.radius = 0.42 * s;
    this.height = (k.flying ? 0.7 : 1.85) * s;
    this.lockHeight = k.flying ? 0.2 : 1.2 * s;
  }

  /** Make this one an elite (0 = ordinary). Call before setting any special health. */
  setElite(i) {
    this.elite = i;
    const E = ELITES[i];
    this.spd = E ? E.speed : 1;
    this.pow = E ? E.dmg : 1;
    if (!E) {
      if (this.crown) this.crown.visible = false;
      return;
    }
    if (!this.crown) {
      this.crown = this._node(this.kind.flying ? this.object : this.head, 0, this.kind.flying ? 0.55 : 0.68, 0);
      this.crownSelf = { pal: new Float32Array(9), fxFlash: 0, fxGlow: 0 };
      this.parts.push([this.crown, 'crown', this.crownSelf]);
    }
    this.crown.visible = true;
    _c.setHex(E.hex);
    this.crownSelf.pal[0] = _c.r; this.crownSelf.pal[1] = _c.g; this.crownSelf.pal[2] = _c.b;
    this.maxHp = this.hp = Math.round(this.maxHp * E.hp);
    this.weight = this.kind.weight * 1.4;
    this.resize(1.14);
  }

  /** Colours from a 0-255 seed (sent to other players with the enemy). */
  setPalette(seed) {
    const k = this.kind;
    this.palSeed = seed;
    _c.setHex(k.prim[seed % k.prim.length]); this.pal[0] = _c.r; this.pal[1] = _c.g; this.pal[2] = _c.b;
    _c.setHex(k.sec[(seed >> 2) % k.sec.length]); this.pal[3] = _c.r; this.pal[4] = _c.g; this.pal[5] = _c.b;
    _c.setHex(k.skin[(seed >> 4) % k.skin.length]); this.pal[6] = _c.r; this.pal[7] = _c.g; this.pal[8] = _c.b;
  }

  /**
   * Multiplayer guests: this enemy lives on the host's iPad. Here it only shows
   * what the host sends (moved by the net code); no AI, no physics.
   */
  update(dt, ctx) {
    if (!this.ghost) {
      if (this.boomT > 0 && !ctx.frozen && !this.alive) this._ticking(dt, ctx);
      return super.update(dt, ctx);
    }
    if (this.flashT > 0) this.flashT -= dt;
    if (ctx.frozen) return;
    this.clock += dt;
    this.walk += this.moveAmt * dt * 9;
    this._pose(dt);
  }

  // ------------------------------------------------------------------ combat hooks
  /** Brutes block hits from the front with their riot shield (heavy hits break the guard). */
  guard(dmg, o, fx, fz) {
    if (this.kind.evade && this.canAct && !o.tick && !o.dot && dmg < 25 && this.evadeT <= 0 && this.act !== ACT_WINDUP && Math.random() < this.kind.evade) {
      this.evadeT = 1.6;
      this.vanish(fx, fz);
      return 0;
    }
    if (!this.kind.guard || this.stun > 0 || !this.alive || this.act === ACT_CHARGE) return 1;
    const dx = fx - this.position.x, dz = fz - this.position.z;
    const d = Math.hypot(dx, dz) || 1;
    const facing = (Math.sin(this.heading) * dx - Math.cos(this.heading) * dz) / d;
    if (facing < 0.35) return 1; // from the side or behind: full damage
    if (dmg >= 25 || (o.kb ?? 0) >= 9) {
      this.stun = 1.3;
      return -1; // guard break
    }
    return o.tick ? 0.15 : 0;
  }

  /** Shadows: gone in a puff of smoke, back behind whoever attacked. */
  vanish(fx, fz) {
    const p = this.position, w = this.ctxWorld, fx3 = this.ctxFx;
    if (!w || !fx3) return;
    fx3.burst(p.x, p.y + 1, p.z, 16, 4, 0.7, 0.6, 0x4a3a6a, false, 0, 1);
    const dx = fx - p.x, dz = fz - p.z, d = Math.hypot(dx, dz) || 1;
    const go = Math.min(d + 2.6, 9);
    _bk.copy(p);
    p.x += (dx / d) * go;
    p.z += (dz / d) * go;
    w.pushOut(p, this.radius, this.height, 0.6, _push);
    if (Math.abs(w.groundHeight(p.x, p.z, 0.3, p.y + 1) - p.y) > 1.5) p.copy(_bk);
    fx3.burst(p.x, p.y + 1, p.z, 12, 3, 0.6, 0.5, 0x4a3a6a, false, 0, 1);
    this.heading = Math.atan2(fx - p.x, -(fz - p.z));
    this.cool = Math.min(this.cool, 0.35);
    sfx('dodge', p.x, p.y + 1, p.z);
  }

  get guardWord() {
    return this.kind.evade ? 'MISSED!' : 'BLOCK!';
  }

  /** Bombs (carried, or a BOOM elite going down): hurts everyone close, friends too. */
  explode(ctx, r, dmg) {
    const p = this.position, fxs = ctx.combat.fx;
    BOOM.x = p.x; BOOM.y = p.y + 0.8; BOOM.z = p.z; BOOM.esplash = r; BOOM.edmg = dmg; BOOM.slot = undefined;
    fxs.burst(p.x, p.y + 1, p.z, 34, 11, 0.6, 0.4, 0xffa030, true, 8, 3);
    fxs.burst(p.x, p.y + 1, p.z, 16, 5, 1, 0.9, 0x55505a, false, 0, 1.5);
    fxs.ring(p.x, p.y + 0.2, p.z, 0.6, r, 0.4, 0xff8a2a, 1.6, 3);
    sfx('boom', p.x, p.y + 1, p.z);
    ctx.combat.popups.word(p.x, p.y + 2.6, p.z, 'KABOOM!', '#ff8a3a', true);
    ctx.combat.enemySplash(BOOM);
    ctx.combat.hitSphere(p.x, p.y + 0.8, p.z, r, 55, BLAST);
    ctx.combat.area(p.x, p.y + 0.8, p.z, r, 40);
  }

  knockOut() {
    super.knockOut();
    this._endAction();
    if (this.elite && ELITES[this.elite].id === 'boom') {
      this.boomT = 1.1;
      this.ctxCombat?.popups.word(this.position.x, this.position.y + this.height + 1.4, this.position.z, 'TICK TICK...', '#ff4a3a', true);
    } else if (this.kind.blast && this.hasCarry && !this.ghost) this.boomT = 0.9;
    this.aggro = false;
    if (this.beam) {
      this.ctxFx?.endBeam(this.beam);
      this.beam = null;
    }
    if (this.kind.flying) this.spinV = 9;
  }

  /** About to hit someone standing at p? (a dodge right now is a perfect one) */
  threatens(p) {
    const q = this.position, k = this.kind;
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (Math.abs(p.y - q.y) > 4 && k.ai !== 'sniper') return false;
    if (this.act === ACT_WINDUP) {
      if (k.ai === 'sniper') return this.actT < 0.45;
      if (k.ai === 'melee') return this.actT < 0.42 && d < k.reach * k.scale + 2.4;
      if (k.ai === 'bomber') return this.actT < 0.4 && d < k.blast + 1;
      if (k.ai === 'brute') return this.actT < 0.4 && d < (this.charging ? 9 : k.reach + 3);
      return false;
    }
    return (this.act === ACT_CHARGE || this.act === ACT_LEAP) && d < 6;
  }

  /** Down for good: puff of smoke, then the director takes it away. */
  recover() {
    this.gone = true;
    const p = this.position;
    this.ctxFx?.burst(p.x, p.y + 0.6, p.z, 14, 3, 0.9, 0.7, 0xdddddd, false, 0, 1.5);
  }

  _endAction() {
    this.act = ACT_NONE;
    this.actT = 0;
    if (this.token) {
      this.ctxCombat?.releaseToken(this.token);
      this.token = null;
    }
  }

  _alert(ctx) {
    if (this.group && !this.group.aggro) {
      this.group.aggro = true;
      ctx.combat.popups.word(this.position.x, this.position.y + this.height + 0.5, this.position.z, '!', '#ff5a3c', true);
    }
    this.aggro = true;
  }

  _ticking(dt, ctx) {
    const was = this.boomT;
    this.boomT -= dt;
    const p = this.position, r = this.kind.blast || 4;
    if (Math.floor(was * 6) !== Math.floor(this.boomT * 6)) ctx.combat.fx.ring(p.x, p.y + 0.15, p.z, r * 0.9, r, 0.16, 0xff3355, 1, 2.5);
    if (this.boomT <= 0) {
      this.hasCarry = false;
      this.explode(ctx, r, this.kind.blast ? this.kind.dmg : 16);
    }
  }

  /** What each elite does on top of its normal fighting. */
  _eliteStep(dt, ctx, hero, d, dy) {
    const E = ELITES[this.elite], p = this.position, fxs = ctx.combat.fx;
    this.auraT -= dt;
    if (this.auraT <= 0) {
      this.auraT = 0.14;
      const a = Math.random() * 6.283;
      fxs.particle(p.x + Math.cos(a) * 0.6, p.y + 0.2, p.z + Math.sin(a) * 0.6, 0, 1.6, 0, 0.7, 0.16, 0.02, E.hex, true, 0, 0, 2);
    }
    if (E.id === 'shock') {
      const was = this.trickT;
      this.trickT -= dt;
      if (was > 0.8 && this.trickT <= 0.8) {
        if (d < 9 && this.aggro) {
          fxs.ring(p.x, p.y + 0.15, p.z, 5, 5.2, 0.8, E.hex, 1, 2);
          ctx.combat.popups.word(p.x, p.y + this.height + 0.5, p.z, 'BZZZT!', '#fff04a');
        } else this.trickT = 1.6;
      }
      if (this.trickT <= 0) {
        this.trickT = 4 + Math.random() * 2;
        fxs.ring(p.x, p.y + 0.5, p.z, 0.5, 5.2, 0.3, E.hex, 1.6, 4);
        fxs.burst(p.x, p.y + 1, p.z, 18, 12, 0.3, 0.12, E.hex, true);
        sfx('zap', p.x, p.y + 1, p.z);
        if (d < 5.2 && Math.abs(dy) < 2.6) hero.takeDamage(10, p.x, p.z, 7, this);
      }
    } else if (E.id === 'toxic') {
      this.trickT -= dt;
      if (this.trickT <= 0) {
        this.trickT = 0.6;
        fxs.burst(p.x, p.y + 0.8, p.z, 5, 1.6, 1.1, 0.5, E.hex, false, -0.3, 0.6);
        if (d < 3 && Math.abs(dy) < 2.5) hero.takeDamage(3, p.x, p.z, 0, this);
      }
    }
  }

  // ------------------------------------------------------------------ AI
  think(dt, ctx) {
    this.ctxFx = ctx.combat.fx;
    this.ctxCombat = ctx.combat;
    this.ctxWorld = ctx.world;
    if (this.rallyT > 0) this.rallyT -= dt;
    if (this.evadeT > 0) this.evadeT -= dt;
    this.clock += dt;
    const k = this.kind;
    if (this.mini) this.trapT = Math.min(this.trapT, 0.8), this.glamT = Math.min(this.glamT, 1.5), this.stun = Math.min(this.stun, 1);
    let hero = ctx.pickHero ? ctx.pickHero(this) : ctx.hero;
    if (ctx.shades) hero = ctx.shades.lure(this, hero); // Eclipse's shadow soldiers get in the way
    const p = this.position;
    this.moveAmt = damp(this.moveAmt, 0, 6, dt);
    if (!this.canAct) {
      if (this.act !== ACT_NONE) this._endAction();
      if (this.beam) {
        ctx.combat.fx.endBeam(this.beam);
        this.beam = null;
      }
      if (k.flying) this._hover(dt, ctx, p.x, p.z, 0);
      return;
    }
    // ---- awareness
    const hp = hero.ctrl.pos;
    const dx = hp.x - p.x, dz = hp.z - p.z, dy = hp.y - p.y;
    const d = Math.hypot(dx, dz);
    const visible = hero.ko <= 0 && !hero.rig.cloaked;
    if (this.hp < this.maxHp && visible) this._alert(ctx);
    if (this.group?.aggro && visible && d < 70) this.aggro = true;
    if (!this.aggro && visible && d < k.sight && Math.abs(dy) < (k.ai === 'sniper' ? 80 : 16)) this._alert(ctx);
    if (this.aggro && (!visible || d > 75)) {
      this.aggro = false;
      if (this.group) this.group.aggro = false;
      this._endAction();
    }
    if (!this.aggro) return this._idle(dt, ctx);

    // line of sight (cheap: a few times a second)
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.35 + Math.random() * 0.1;
      const ey = p.y + this.height * 0.8, ty = hp.y + 1.1;
      const L = Math.hypot(dx, ty - ey, dz) || 1;
      this.los = ctx.world.raycast(p.x, ey, p.z, dx / L, (ty - ey) / L, dz / L, L - 0.6, 0, 16) >= L - 0.6;
    }
    if (this.cool > 0) this.cool -= dt * (this.rallyT > 0 ? 1.6 : this.spd > 1.2 ? 1.4 : 1);
    if (this.elite) this._eliteStep(dt, ctx, hero, d, dy);
    if (k.rally) this._rally(dt, ctx);
    const toHero = Math.atan2(dx, -dz);
    // fleeing muggers: run away when nearly beaten
    if (k.flee && this.hp < this.maxHp * k.flee) {
      if (!this.fled) {
        this.fled = true;
        ctx.combat.popups.word(p.x, p.y + this.height + 0.4, p.z, 'RUN!', '#ffd23f');
      }
      this._endAction();
      return this._move(dt, ctx, -dx / (d || 1), -dz / (d || 1), k.speed * 1.1);
    }
    switch (k.ai) {
      case 'melee': return this._melee(dt, ctx, hero, d, dx, dz, dy, toHero);
      case 'brute': return this._brute(dt, ctx, hero, d, dx, dz, dy, toHero);
      case 'pounce': return this._pounce(dt, ctx, hero, d, dx, dz, dy, toHero);
      case 'ranged': return this._ranged(dt, ctx, hero, d, dx, dz, dy, toHero);
      case 'thrower': return this._thrower(dt, ctx, hero, d, dx, dz, dy, toHero);
      case 'sniper': return this._sniper(dt, ctx, hero, d, dx, dz, dy, toHero);
      case 'medic': return this._medic(dt, ctx, d, dx, dz, toHero);
      case 'bomber': return this._bomber(dt, ctx, d, dx, dz, dy, toHero);
      case 'drone': return this._drone(dt, ctx, hero, d, dx, dz, dy, toHero);
      default:
    }
  }

  _idle(dt, ctx) {
    const k = this.kind, p = this.position;
    if (k.flying) {
      this.idleH += dt * 0.4;
      return this._hover(dt, ctx, this.home.x + Math.cos(this.idleH) * 4, this.home.z + Math.sin(this.idleH) * 4, 0);
    }
    // hang about: drift home, glance around now and then
    const hx = this.home.x - p.x, hz = this.home.z - p.z;
    const hd = Math.hypot(hx, hz);
    if (hd > 1.5 && k.speed > 0) this._move(dt, ctx, hx / hd, hz / hd, k.speed * 0.4);
    else {
      this.idleT -= dt;
      if (this.idleT <= 0) {
        this.idleT = 2 + Math.random() * 3;
        this.idleH = this.heading + (Math.random() - 0.5) * 2;
      }
      this.heading = dampAngle(this.heading, this.idleH, 2, dt);
    }
  }

  _face(target, rate, dt) {
    this.heading = dampAngle(this.heading, target, rate, dt);
  }

  /** Walk along (dirX, dirZ) with simple obstacle steering and wall push-out. */
  _move(dt, ctx, dirX, dirZ, speed, face = true) {
    if (speed <= 0 || !this.grounded) return;
    const p = this.position, w = ctx.world;
    this.steerT -= dt;
    if (this.steerT <= 0) {
      this.steerT = 0.3;
      this.steer = 0;
      const y = p.y + 0.9;
      const look = 2.6;
      if (w.raycast(p.x, y, p.z, dirX, 0, dirZ, look, 0, 16) < look) {
        const base = Math.atan2(dirX, -dirZ);
        for (let si = 0; si < STEER.length; si++) {
          const off = STEER[si];
          const a = base + off * this.strafe;
          if (w.raycast(p.x, y, p.z, Math.sin(a), 0, -Math.cos(a), look, 0, 16) >= look) {
            this.steer = off * this.strafe;
            break;
          }
        }
      }
    }
    let mx = dirX, mz = dirZ;
    if (this.steer !== 0) {
      const a = Math.atan2(dirX, -dirZ) + this.steer;
      mx = Math.sin(a);
      mz = -Math.cos(a);
    }
    speed *= this.spd * (this.rallyT > 0 ? 1.3 : 1);
    const s = speed * dt;
    p.x += mx * s;
    p.z += mz * s;
    w.pushOut(p, this.radius, this.height, 0.6, _push);
    this.moveAmt = Math.min(1, this.moveAmt + dt * 8) * Math.min(1, speed / 3);
    this.walk += speed * dt * 2.2;
    if (face) this._face(Math.atan2(mx, -mz), 8, dt);
  }

  _tokenOk(ctx, type) {
    if (this.token) return true;
    if (!ctx.combat.takeToken(type)) return false;
    this.token = type;
    return true;
  }

  _strikeHero(ctx, hero, dmg, reach, kb) {
    dmg *= this.pow * (this.rallyT > 0 ? 1.2 : 1);
    reach *= this.sizeMul;
    const p = this.position, hp = hero.ctrl.pos;
    const dx = hp.x - p.x, dz = hp.z - p.z;
    const d = Math.hypot(dx, dz);
    const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
    ctx.combat.fx.burst(p.x + fx * reach * 0.7, p.y + 1.2 * this.kind.scale, p.z + fz * reach * 0.7, 6, 4, 0.25, 0.12, 0xffffff);
    if (d < reach + 0.7 && Math.abs(hp.y - p.y) < 2.2 && (dx * fx + dz * fz) / (d || 1) > 0.3) hero.takeDamage(dmg, p.x, p.z, kb, this);
  }

  // ---- melee brawler: close in, take turns (2 attackers at a time), telegraphed swing
  _melee(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind;
    if (this.act === ACT_WINDUP) {
      this._face(toHero, 5, dt);
      this.actT -= dt;
      if (this.actT <= 0) {
        this._strikeHero(ctx, hero, k.dmg, k.reach, 6);
        this.act = ACT_RECOVER;
        this.actT = 0.35;
      }
      return;
    }
    if (this.act === ACT_RECOVER) {
      this.actT -= dt;
      if (this.actT <= 0) {
        this._endAction();
        this.cool = rnd(k.cool);
      }
      return;
    }
    const reach = k.reach * k.scale * this.sizeMul;
    if (d > reach + 0.2 || Math.abs(dy) > 2.5) {
      // wait your turn a few metres out, circling
      if (d < 5 && !this.token && ctx.combat.tokens.melee <= 0) return this._circle(dt, ctx, dx, dz, d, toHero);
      return this._move(dt, ctx, dx / d, dz / d, k.speed);
    }
    this._face(toHero, 8, dt);
    if (this.cool <= 0 && Math.abs(angleDiff(this.heading, toHero)) < 0.7 && this._tokenOk(ctx, 'melee')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
    }
  }

  _circle(dt, ctx, dx, dz, d, toHero) {
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = 1.5 + Math.random() * 2;
      // work round to the hero's back while someone else keeps them busy
      const back = ctx.hero.ctrl.heading;
      const side = Math.sin(back) * dz - -Math.cos(back) * dx;
      this.strafe = Math.random() < 0.75 ? (side > 0 ? 1 : -1) : -this.strafe;
    }
    const tx = -dz / d * this.strafe, tz = dx / d * this.strafe;
    const keep = (d - 4.2) * 0.5; // hold ~4 m
    const mx = tx + (dx / d) * keep, mz = tz + (dz / d) * keep;
    const l = Math.hypot(mx, mz) || 1;
    this._move(dt, ctx, mx / l, mz / l, this.kind.speed * 0.45, false);
    this._face(toHero, 8, dt);
  }

  // ---- captain: rallies the others, and calls for backup when it's going badly
  _rally(dt, ctx) {
    this.trickT -= dt;
    const p = this.position;
    const D = ctx.combat.director;
    if (!D) return;
    if (!this.called && this.hp < this.maxHp * 0.5) {
      this.called = true;
      ctx.combat.popups.word(p.x, p.y + this.height + 0.6, p.z, 'BACKUP! NOW!', '#ffd23f', true);
      sfx('alert', p.x, p.y, p.z);
      D.spawnGroup(BACKUP, p.x - Math.sin(this.heading) * 7, p.z + Math.cos(this.heading) * 7, this.heading, null, false, p.y + 3, this.group);
    }
    if (this.trickT > 0) return;
    this.trickT = 9;
    let n = 0;
    for (let i = 0; i < D.active.length; i++) {
      const e = D.active[i];
      if (e === this || !e.alive || e.ghost || e.position.distanceToSquared(p) > 20 * 20) continue;
      e.rallyT = 5;
      e.aggro = true;
      n++;
      ctx.combat.fx.burst(e.position.x, e.position.y + 1.8, e.position.z, 5, 2, 0.5, 0.14, 0xffd23f, true, 0, 2);
    }
    if (n) {
      ctx.combat.popups.word(p.x, p.y + this.height + 0.5, p.z, "GET 'EM!", '#ffd23f', true);
      ctx.combat.fx.ring(p.x, p.y + 0.3, p.z, 1, 14, 0.6, 0xffd23f, 1.4, 2);
    }
  }

  // ---- medic: keeps well back and patches up whoever is hurt most (go for them first!)
  _medic(dt, ctx, d, dx, dz, toHero) {
    const k = this.kind, p = this.position, D = ctx.combat.director;
    if (this.act === ACT_WINDUP) {
      const m = this.mate;
      this.actT -= dt;
      if (!m || !m.alive || m.gone) return this._endAction();
      const q = m.position;
      this._face(Math.atan2(q.x - p.x, -(q.z - p.z)), 8, dt);
      if ((this.clock * 12) % 1 < 0.5) ctx.combat.fx.particle(q.x + (Math.random() - 0.5), q.y + 0.4, q.z + (Math.random() - 0.5), 0, 2.2, 0, 0.6, 0.2, 0.05, 0x5cff8a, true, 0, 0, 2);
      if (this.actT <= 0) {
        m.hp = Math.min(m.maxHp, m.hp + k.heal * this.pow * (m.mini ? 2 : 1));
        ctx.combat.fx.beam(p.x, p.y + 1.2, p.z, q.x, q.y + 1.2, q.z, 0.1, 0x5cff8a, 0.3, 3);
        ctx.combat.popups.word(q.x, q.y + m.height + 0.5, q.z, '+' + Math.round(k.heal * this.pow), '#5cff8a');
        sfx('pickup', p.x, p.y, p.z, 0.5);
        this._endAction();
        this.cool = rnd(k.cool);
      }
      return;
    }
    let best = null, low = 0.98;
    if (D) for (let i = 0; i < D.active.length; i++) {
      const e = D.active[i];
      if (e === this || !e.alive || e.ghost || e.position.distanceToSquared(p) > 16 * 16) continue;
      const f = e.hp / e.maxHp;
      if (f < low) { low = f; best = e; }
    }
    if (best && this.cool <= 0) {
      this.mate = best;
      this.act = ACT_WINDUP;
      this.actT = k.windup;
      return;
    }
    if (d < k.range[0]) return this._move(dt, ctx, -dx / (d || 1), -dz / (d || 1), k.speed);
    if (d > k.range[1]) return this._move(dt, ctx, dx / d, dz / d, k.speed * 0.8);
    this._circle(dt, ctx, dx, dz, d, toHero);
  }

  // ---- bomber: runs straight at you with a lit bomb. Knock them over near their friends.
  _bomber(dt, ctx, d, dx, dz, dy, toHero) {
    const k = this.kind, p = this.position;
    this.hasCarry = true;
    if (this.act === ACT_WINDUP) {
      this.actT -= dt;
      this._face(toHero, 6, dt);
      if (Math.floor(this.actT * 8) !== this._tk) {
        this._tk = Math.floor(this.actT * 8);
        ctx.combat.fx.ring(p.x, p.y + 0.15, p.z, k.blast * 0.92, k.blast, 0.14, 0xff3355, 1, 2.5);
      }
      if (this.actT <= 0) {
        this.hasCarry = false;
        this.explode(ctx, k.blast, k.dmg * this.pow);
        if (this.alive) {
          this.hp = 0;
          this.knockOut();
          this.vel.y = 7;
          this.grounded = false;
          this.spinV = -8;
        }
      }
      return;
    }
    if ((this.clock * 10) % 1 < 0.4) ctx.combat.fx.particle(p.x, p.y + 2.7 * k.scale, p.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 0.3, 0.12, 0.02, 0xffb020, true, 0, 6, 3);
    if (d < k.reach && Math.abs(dy) < 3) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
      ctx.combat.popups.word(p.x, p.y + this.height + 1, p.z, 'HA HA HA!', '#ff8a3a');
      return;
    }
    this._move(dt, ctx, dx / (d || 1), dz / (d || 1), k.speed);
  }

  // ---- brute: shield up front, slow; charges from mid range, shield-bash up close
  _brute(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind, p = this.position;
    if (this.act === ACT_WINDUP) {
      this._face(toHero, 3, dt);
      this.actT -= dt;
      if (this.actT <= 0) {
        if (this.charging) {
          this.act = ACT_CHARGE;
          this.actT = 0.75;
          this.hitDone = false;
        } else {
          this._strikeHero(ctx, hero, k.dmg, k.reach, 9);
          ctx.combat.fx.ring(p.x, p.y + 0.1, p.z, 0.4, 3.2, 0.3, 0xffffff);
          this.act = ACT_RECOVER;
          this.actT = 0.6;
        }
      }
      return;
    }
    if (this.act === ACT_CHARGE) {
      this.actT -= dt;
      const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
      this._move(dt, ctx, fx, fz, 13, false);
      if ((this.clock * 20) % 1 < 0.4) ctx.combat.fx.particle(p.x - fx, p.y + 0.2, p.z - fz, 0, 1, 0, 0.5, 0.5, 0.1, 0xbbbbbb, false);
      const hp = hero.ctrl.pos;
      if (!this.hitDone && Math.hypot(hp.x - p.x, hp.z - p.z) < 1.9 && Math.abs(hp.y - p.y) < 2) {
        this.hitDone = true;
        hero.takeDamage(k.chargeDmg * this.pow, p.x, p.z, 13, this);
        ctx.combat.shake?.(0.3);
      }
      if (this.actT <= 0 || _push.hit) {
        this.act = ACT_RECOVER;
        this.actT = _push.hit ? 1.2 : 0.7; // dazed if it ran into a wall
        if (_push.hit) this.stun = 1;
      }
      return;
    }
    if (this.act === ACT_RECOVER) {
      this.actT -= dt;
      if (this.actT <= 0) {
        this._endAction();
        this.cool = rnd(k.cool);
      }
      return;
    }
    const reach = k.reach * k.scale * this.sizeMul * 0.8;
    if (this.cool <= 0 && d > 6 && d < 15 && this.los && Math.abs(dy) < 2 && this._tokenOk(ctx, 'melee')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
      this.charging = true;
      ctx.combat.popups.word(p.x, p.y + this.height + 0.3, p.z, 'HRRAAH!', '#ff8a3a');
      return;
    }
    if (d > reach) return this._move(dt, ctx, dx / d, dz / d, k.speed);
    this._face(toHero, 4, dt);
    if (this.cool <= 0 && this._tokenOk(ctx, 'melee')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
      this.charging = false;
    }
  }

  // ---- park monster: prowls, crouches, then pounces through the air
  _pounce(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind, p = this.position;
    if (this.act === ACT_WINDUP) {
      this._face(toHero, 6, dt);
      this.actT -= dt;
      if (this.actT <= 0) {
        const hp = hero.ctrl.pos;
        const fd = Math.max(1, Math.hypot(hp.x - p.x, hp.z - p.z) - 1);
        const t = 0.55;
        this.vel.set(((hp.x - p.x) / fd) * (fd / t), 7.5, ((hp.z - p.z) / fd) * (fd / t));
        this.grounded = false;
        this.act = ACT_LEAP;
        this.actT = 1.2;
        this.hitDone = false;
      }
      return;
    }
    if (this.act === ACT_LEAP) {
      this.actT -= dt;
      const hp = hero.ctrl.pos;
      if (!this.hitDone && Math.hypot(hp.x - p.x, hp.z - p.z) < 1.8 && Math.abs(hp.y + 0.8 - p.y) < 2) {
        this.hitDone = true;
        hero.takeDamage(k.dmg * this.pow, p.x, p.z, 8, this);
      }
      if ((this.grounded && this.actT < 1.0) || this.actT <= 0) {
        ctx.combat.fx.ring(p.x, p.y + 0.1, p.z, 0.3, 2.6, 0.3, 0x9cff3b);
        this.act = ACT_RECOVER;
        this.actT = 0.6;
      }
      return;
    }
    if (this.act === ACT_RECOVER) {
      this.actT -= dt;
      if (this.actT <= 0) {
        this._endAction();
        this.cool = rnd(k.cool);
      }
      return;
    }
    if (this.cool <= 0 && d > 3 && d < 9 && this.los && Math.abs(dy) < 3 && this._tokenOk(ctx, 'melee')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
      ctx.combat.popups.word(p.x, p.y + this.height + 0.3, p.z, 'GRRR!', '#9cff3b');
      return;
    }
    if (d > 5 || this.cool <= 0) return this._move(dt, ctx, dx / d, dz / d, k.speed);
    this._circle(dt, ctx, dx, dz, d, toHero);
  }

  // ---- gunner / guard: keep a distance, strafe, short telegraphed bursts of slow bolts
  _ranged(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind;
    const near = k.range[0], far = k.range[1];
    this.aimPitch = Math.atan2(dy + 0.6, d);
    if (this.act === ACT_WINDUP || this.act === ACT_BURST) {
      this._face(toHero, 7, dt);
      this.actT -= dt;
      if (this.actT <= 0) {
        if (this.act === ACT_WINDUP) {
          this.act = ACT_BURST;
          this.shotsLeft = k.shots;
        }
        this._shoot(ctx, hero, k.shotSpeed, k.dmg, k.shotHex, 0.16);
        this.shotsLeft--;
        this.actT = 0.2;
        if (this.shotsLeft <= 0) {
          this._endAction();
          this.cool = rnd(k.cool);
        }
      }
      return;
    }
    if (d > far || !this.los) this._move(dt, ctx, dx / d, dz / d, k.speed);
    else if (d < near) this._move(dt, ctx, -dx / d, -dz / d, k.speed * 0.8, false);
    else this._circle(dt, ctx, dx, dz, d, toHero);
    this._face(toHero, 6, dt);
    if (this.cool <= 0 && this.los && d < far + 4 && this._tokenOk(ctx, 'ranged')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
    }
  }

  /** A slow glowing bolt aimed with a little lead and spread: dodgeable by moving. */
  _shoot(ctx, hero, speed, dmg, hex, size) {
    const p = this.position, s = this.kind.scale;
    const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
    const ox = p.x + fx * 0.7 * s + Math.cos(this.heading) * 0.3 * s;
    const oy = p.y + (this.kind.flying ? -0.15 : 1.35 * s);
    const oz = p.z + fz * 0.7 * s + Math.sin(this.heading) * 0.3 * s;
    const hp = hero.ctrl.pos, hv = hero.ctrl.vel;
    const tx = hp.x + hv.x * 0.25 + (Math.random() - 0.5) * 1.2;
    const ty = hp.y + 1.0 + (Math.random() - 0.5) * 0.6;
    const tz = hp.z + hv.z * 0.25 + (Math.random() - 0.5) * 1.2;
    const L = Math.hypot(tx - ox, ty - oy, tz - oz) || 1;
    ctx.combat.fx.projectile(PROJ_ORB, ox, oy, oz, ((tx - ox) / L) * speed, ((ty - oy) / L) * speed, ((tz - oz) / L) * speed, size, hex, 2.2, { edmg: dmg * this.pow, end: END_SPARKS, trail: 1, intensity: 3 });
    ctx.combat.fx.burst(ox, oy, oz, 4, 3, 0.15, 0.12, hex);
  }

  // ---- dock smuggler: lobs crates in an arc
  _thrower(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind, p = this.position;
    if (this.act === ACT_WINDUP) {
      this._face(toHero, 6, dt);
      this.actT -= dt;
      if (this.actT <= 0) {
        const hp = hero.ctrl.pos, hv = hero.ctrl.vel;
        const T = 0.9 + d * 0.025;
        const tx = hp.x + hv.x * T * 0.5, tz = hp.z + hv.z * T * 0.5, ty = hp.y + 0.5;
        const oy = p.y + 2.1 * k.scale;
        const g = 18;
        ctx.combat.fx.projectile(PROJ_ROCK, p.x, oy, p.z, (tx - p.x) / T, (ty - oy + 0.5 * g * T * T) / T, (tz - p.z) / T, 0.3, 0x9a6a3a, 3, {
          grav: g, edmg: k.dmg * this.pow, esplash: 2.2, end: END_PUFF, spin: 4,
        });
        this.hasCarry = false;
        this.act = ACT_RECOVER;
        this.actT = 0.5;
      }
      return;
    }
    if (this.act === ACT_RECOVER) {
      this.actT -= dt;
      if (this.actT <= 0) {
        this._endAction();
        this.cool = rnd(k.cool);
      }
      return;
    }
    if (!this.hasCarry && this.cool < 0.8) this.hasCarry = true; // grabbed another crate
    const near = k.range[0], far = k.range[1];
    if (d > far || !this.los) this._move(dt, ctx, dx / d, dz / d, k.speed);
    else if (d < near) this._move(dt, ctx, -dx / d, -dz / d, k.speed * 0.8, false);
    else this._circle(dt, ctx, dx, dz, d, toHero);
    this._face(toHero, 6, dt);
    if (this.cool <= 0 && this.los && d < far + 2 && this.hasCarry && this._tokenOk(ctx, 'ranged')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
    }
  }

  // ---- sniper: stays on a roof; a red laser sight tracks you, then a single hard shot
  _sniper(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind, p = this.position, fxs = ctx.combat.fx;
    this.aimPitch = Math.atan2(dy + 0.6, d);
    this._face(toHero, this.act === ACT_WINDUP ? 2.5 : 4, dt);
    const ox = p.x + Math.sin(this.heading) * 0.9, oy = p.y + 1.4, oz = p.z - Math.cos(this.heading) * 0.9;
    if (this.act === ACT_WINDUP) {
      // the sight lags behind the hero: keep moving and it misses
      const hp = hero.ctrl.pos;
      const lag = Math.min(1, dt * 2.2);
      this.aimX += (hp.x - this.aimX) * lag;
      this.aimY += (hp.y + 1 - this.aimY) * lag;
      this.aimZ += (hp.z - this.aimZ) * lag;
      if (!this.beam) this.beam = fxs.beam(ox, oy, oz, this.aimX, this.aimY, this.aimZ, 0.035, 0xff2a1a, -0.1, 3);
      else fxs.setBeam(this.beam, ox, oy, oz, this.aimX, this.aimY, this.aimZ);
      this.actT -= dt;
      if (this.actT <= 0 || !this.los) {
        fxs.endBeam(this.beam);
        this.beam = null;
        if (this.los) {
          fxs.beam(ox, oy, oz, this.aimX, this.aimY, this.aimZ, 0.12, 0xffe0a0, 0.12, 4);
          const miss = Math.hypot(hp.x - this.aimX, hp.y + 1 - this.aimY, hp.z - this.aimZ);
          if (miss < 1.1) hero.takeDamage(k.dmg * this.pow, p.x, p.z, 6, this);
          else ctx.combat.fx.burst(this.aimX, this.aimY, this.aimZ, 8, 5, 0.3, 0.12, 0xffe0a0);
        }
        this._endAction();
        this.cool = rnd(k.cool);
      }
      return;
    }
    if (this.cool <= 0 && this.los && d < k.range[1] && this._tokenOk(ctx, 'ranged')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
      const hp = hero.ctrl.pos;
      this.aimX = hp.x + (Math.random() - 0.5) * 4;
      this.aimY = hp.y + 3;
      this.aimZ = hp.z + (Math.random() - 0.5) * 4;
    }
  }

  // ---- drone: circles above the hero, zaps
  _hover(dt, ctx, tx, tz, ty) {
    const p = this.position;
    const gy = ctx.world.groundHeight(p.x, p.z, 0.5, p.y + 0.5);
    const want = Math.max(gy + 2.5, ty || gy + this.hoverY);
    this.vel.y += (want - p.y) * 6 * dt - this.vel.y * 3 * dt + 26 * dt; // cancel gravity
    const dx = tx - p.x, dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.5) {
      const sp = Math.min(this.kind.speed, d * 2);
      this.vel.x += ((dx / d) * sp - this.vel.x) * Math.min(1, dt * 3);
      this.vel.z += ((dz / d) * sp - this.vel.z) * Math.min(1, dt * 3);
    }
    this.grounded = false;
  }

  _drone(dt, ctx, hero, d, dx, dz, dy, toHero) {
    const k = this.kind, hp = hero.ctrl.pos;
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = 2 + Math.random() * 2;
      this.strafe = -this.strafe;
    }
    const orbit = (k.range[0] + k.range[1]) * 0.5;
    const a = Math.atan2(-dz, -dx) + this.strafe * 0.6;
    this._hover(dt, ctx, hp.x + Math.cos(a) * orbit, hp.z + Math.sin(a) * orbit, hp.y + this.hoverY * 0.7);
    this._face(toHero, 5, dt);
    if (this.act === ACT_WINDUP || this.act === ACT_BURST) {
      this.actT -= dt;
      if (this.actT <= 0) {
        if (this.act === ACT_WINDUP) {
          this.act = ACT_BURST;
          this.shotsLeft = k.shots;
        }
        this._shoot(ctx, hero, k.shotSpeed, k.dmg, k.shotHex, 0.13);
        this.shotsLeft--;
        this.actT = 0.25;
        if (this.shotsLeft <= 0) {
          this._endAction();
          this.cool = rnd(k.cool);
        }
      }
      return;
    }
    if (this.cool <= 0 && this.los && d < k.range[1] + 6 && this._tokenOk(ctx, 'ranged')) {
      this.act = ACT_WINDUP;
      this.actT = k.windup;
    }
  }

  // ------------------------------------------------------------------ drawing
  /** Pose the rigid parts (render rate). */
  pose(dt) {
    this.fxFlash = this.flashT > 0 ? 1 : 0;
    const winding = this.alive && this.act === ACT_WINDUP;
    this.fxGlow = this.gripped ? -0.7 : winding ? 0.28 + 0.22 * Math.sin(this.clock * 30) : gripGlow.on && this.alive ? gripGlow.v : 0;
    const k = this.kind;
    if (k.flying) {
      for (let i = 0; i < 4; i++) this.rotors[i].rotation.y = this.clock * 40 + i;
      if (this.elite) this.crown.rotation.y = this.clock * 2;
      this.body.rotation.z = this.alive ? Math.sin(this.clock * 2) * 0.08 : this.body.rotation.z;
      if (this.alive) this.body.rotation.x = -0.2 * Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 6);
      return;
    }
    const m = this.alive ? this.moveAmt : 0;
    const sw = Math.sin(this.walk) * m;
    this.legL.rotation.x = sw * 0.75;
    this.legR.rotation.x = -sw * 0.75;
    let ar = sw * 0.5, al = -sw * 0.5, arz = 0.08, alz = -0.08;
    const act = this.act;
    const ai = k.ai;
    if (!this.alive) {
      ar = al = 0.2;
      arz = 0.5;
      alz = -0.5;
    } else if (ai === 'ranged' || ai === 'sniper') {
      if (this.aggro) {
        ar = Math.PI / 2 + this.aimPitch;
        if (ai === 'sniper') al = Math.PI / 2 + this.aimPitch - 0.15;
        alz = ai === 'sniper' ? 0.45 : alz;
      }
    } else if (ai === 'thrower' || ai === 'bomber') {
      if (this.hasCarry) {
        ar = al = Math.PI * 0.95;
        arz = -0.15;
        alz = 0.15;
      }
      if (act === ACT_WINDUP && ai === 'thrower') ar = al = Math.PI * 1.15;
      if (act === ACT_RECOVER) ar = al = 1.3;
    } else if (ai === 'brute') {
      al = 1.25; // shield up
      alz = 0.55;
      if (act === ACT_WINDUP) al = this.charging ? 1.4 : 0.6;
      if (act === ACT_CHARGE) al = 1.5;
      if (act === ACT_RECOVER && !this.charging) al = 1.6;
    } else {
      if (act === ACT_WINDUP) {
        ar = Math.PI * 0.85;
        if (ai === 'pounce') ar = al = 0.9;
      } else if (act === ACT_RECOVER) ar = 1.0;
      else if (act === ACT_LEAP) ar = al = Math.PI * 0.9;
      else if (this.aggro && m < 0.3) ar = 0.6 + Math.sin(this.clock * 5) * 0.1; // guard up
    }
    this.armR.rotation.x = damp(this.armR.rotation.x, ar, act === ACT_RECOVER ? 30 : 14, dt);
    this.armL.rotation.x = damp(this.armL.rotation.x, al, 14, dt);
    this.armR.rotation.z = arz;
    this.armL.rotation.z = alz;
    if (ai === 'pounce') this.lean = act === ACT_WINDUP ? 0.5 : 0.3;
    else this.lean = act === ACT_WINDUP ? -0.15 : act === ACT_CHARGE ? 0.35 : 0;
    this.head.rotation.x = this.aggro ? -this.aimPitch * 0.4 : 0;
    if (this.carry) this.carry.visible = !!this.hasCarry;
    if (this.elite) this.crown.rotation.y = this.clock * 2;
  }
}
