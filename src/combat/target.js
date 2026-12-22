// Something heroes can hit: training bots now, every enemy from stage 10 on.
// Holds health, knockback physics (simple ballistic + ground), status effects
// (stun, slow, poison, trap, glam, pull, frozen) and the knocked-out state.
// Subclasses supply the model (this.object / this.body) and override think().
//
// Enemies are knocked out, never killed: they fall over, then get up (training bots)
// or fade away (enemies, stage 10).
import { Vector3, Group } from 'three';
import { damp } from '../core/math.js';

let NEXT_ID = 1;

export class Target {
  constructor() {
    this.id = NEXT_ID++;
    this.object = new Group(); // world transform (position + heading)
    this.body = new Group(); // tilts for flinches, tumbles and knockouts
    this.object.add(this.body);
    this.position = this.object.position;
    this.vel = new Vector3();
    this.home = new Vector3();
    this.heading = 0;
    this.radius = 0.6;
    this.height = 2;
    this.lockHeight = 1.3;
    this.weight = 1; // heavier = less knockback
    this.maxHp = 100;
    this.hp = 100;
    this.alive = true;
    this.koT = 0; // time left lying down
    this.koDur = 4;
    this.grounded = true;
    this.team = 'enemy';
    this.meshes = []; // meshes to flash white on hit
    this._mats = [];
    this.flashT = 0;
    // status effects (seconds left)
    this.stun = 0;
    this.slowT = 0;
    this.slowMul = 1;
    this.dotT = 0;
    this.dotDps = 0;
    this.dotK = 0;
    this.trapT = 0;
    this.trapDmg = 0;
    this.glamT = 0;
    this.pullT = 0;
    this.pull = new Vector3();
    this.pullForce = 0;
    this.tickAt = -1; // last continuous-damage tick
    this.flinch = 0;
    this.tilt = 0; // knockout fall (0 standing .. 1 flat)
    this.spinV = 0; // tumble spin
    this.lastAttacker = null;
    this.lean = 0; // AI pose lean (wind-ups)
    this.gripped = false; // held up by Eclipse's GRIP (moved by the grip, no AI)
    // declared up front so every target keeps one object shape (no number boxing)
    this._bonk = 0; // last thrown object that hit it
    this._flingT = 0; // thrown by GRIP: seconds of flight left
    this._flingSeq = 0;
    this._flingSp = 0.5;
  }

  /** Register meshes for the white hit flash (call after building the model). */
  setFlashMeshes(list) {
    this.meshes = list;
    this._mats = list.map((m) => m.material);
  }

  /** Time multiplier for this target's own actions (slow, frozen, stunned...). */
  get timeMul() {
    return this.slowT > 0 ? this.slowMul : 1;
  }

  /** Free to move and attack? */
  get canAct() {
    return this.alive && this.stun <= 0 && this.trapT <= 0 && this.glamT <= 0 && this.flinch <= 0.15;
  }

  spawnAt(x, y, z, heading = 0) {
    this.position.set(x, y, z);
    this.home.set(x, y, z);
    this.heading = heading;
    this.vel.set(0, 0, 0);
    this.reset();
  }

  reset() {
    this.hp = this.maxHp;
    this.alive = true;
    this.koT = 0;
    this.stun = this.slowT = this.dotT = this.trapT = this.glamT = this.pullT = 0;
    this.tilt = 0;
    this.spinV = 0;
    this.gripped = false;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
  }

  /** Called by Combat when health reaches zero. */
  knockOut() {
    this.alive = false;
    this.koT = this.koDur;
    this.stun = this.trapT = this.glamT = this.pullT = this.dotT = 0;
  }

  /** Training bots get back up; enemies (stage 10) override to leave. */
  recover() {
    this.reset();
  }

  /** AI hook (subclasses). dt is already scaled by slow-motion. */
  think(/* dt, ctx */) {}

  /**
   * @param {number} dt
   * @param {object} ctx { world, combat, hero, frozen }
   */
  update(dt, ctx) {
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) for (let i = 0; i < this.meshes.length; i++) this.meshes[i].material = this._mats[i];
    }
    if (this.gripped) {
      this.vel.set(0, 0, 0);
      this.grounded = false;
      this.spinV = 0;
      this._pose(dt);
      return;
    }
    if (ctx.frozen) return; // Eclipse's TIME FREEZE: hold still mid-air, mid-tumble
    const td = dt * this.timeMul;
    if (this.stun > 0) this.stun -= dt;
    if (this.slowT > 0) this.slowT -= dt;
    if (this.glamT > 0) this.glamT -= dt;
    if (this.flinch > 0) this.flinch -= dt;
    if (this.dotT > 0) {
      this.dotT -= dt;
      this.dotK -= dt;
      if (this.dotK <= 0 && this.alive) {
        this.dotK = 0.5;
        ctx.combat.damage(this, this.dotDps * 0.5, { dot: true, hex: 0x7cff4a }, this.position.x, this.position.z);
      }
    }
    if (this.trapT > 0) {
      // held in a floating orb, then it bursts
      this.trapT -= dt;
      this.vel.set(0, 0, 0);
      this.position.y = damp(this.position.y, this.home.y + 1.6, 4, dt);
      if (this.trapT <= 0) {
        ctx.combat.fx.burst(this.position.x, this.position.y + 1, this.position.z, 24, 10, 0.5, 0.2, 0xa155ff);
        ctx.combat.damage(this, this.trapDmg, { kb: 8, up: 6, pop: 'POP!', hex: 0xa155ff }, this.position.x, this.position.z + 0.01);
      }
    } else {
      if (this.pullT > 0) {
        this.pullT -= dt;
        const dx = this.pull.x - this.position.x, dy = this.pull.y - this.position.y, dz = this.pull.z - this.position.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        const f = this.pullForce / this.weight;
        this.vel.x += (dx / d) * f * dt;
        this.vel.y += (dy / d) * f * 0.5 * dt;
        this.vel.z += (dz / d) * f * dt;
      }
      this._physics(td, ctx.world);
    }
    if (this.alive) this.think(td, ctx);
    else if (this.koT > 0) {
      this.koT -= dt;
      if (this.koT <= 0) this.recover();
    }
    this._pose(dt);
  }

  _physics(dt, world) {
    const p = this.position, v = this.vel;
    const gy = world.groundHeight(p.x, p.z, this.radius * 0.5, p.y + 1.2);
    // walls: stop knockback at buildings
    const hs = Math.hypot(v.x, v.z);
    if (hs > 0.1) {
      const step = hs * dt + this.radius;
      const hit = world.raycast(p.x, p.y + 0.8, p.z, v.x / hs, 0, v.z / hs, step, 0, 16);
      if (hit < step) {
        v.x *= -0.25;
        v.z *= -0.25;
      }
    }
    v.y -= 26 * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    if (p.y <= gy) {
      if (v.y < -8 && !this.grounded) this.spinV *= 0.4; // thud
      p.y = gy;
      if (v.y < 0) v.y = 0;
      this.grounded = true;
      const fr = Math.exp(-(this.alive ? 9 : 4) * dt);
      v.x *= fr;
      v.z *= fr;
    } else this.grounded = false;
  }

  _pose(dt) {
    // knocked out: fall over backwards; tumbling in the air: spin
    const wantTilt = this.alive ? 0 : 1;
    this.tilt = damp(this.tilt, wantTilt, this.alive ? 5 : 9, dt);
    if (!this.grounded && Math.abs(this.spinV) > 0.1) this.body.rotation.x += this.spinV * dt;
    else this.body.rotation.x = damp(this.body.rotation.x, -this.tilt * 1.45 - (this.flinch > 0 ? 0.35 : 0) + (this.alive ? this.lean : 0), 14, dt);
    if (this.grounded) this.spinV = damp(this.spinV, 0, 6, dt);
    this.object.rotation.y = -this.heading;
  }
}
