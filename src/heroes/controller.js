// Kinematic character controller shared by all heroes (and later, enemies).
// Runs inside the fixed 60 Hz step and is deterministic, so multiplayer prediction
// can replay it. Keeps prev/current state for render interpolation.
//
// Movement modes (one at a time):
//   ground / air  run, jump (coyote time, variable height), multi-jump, springy bounces
//   wall          wall-run straight up climbable buildings while pushing into them,
//                 sideways drift along the wall, wall-jump off, auto-mantle at the top
//   fly           free flight: JUMP held = rise, DOWN held = sink, neither = hover,
//                 look up/down while pushing forward to climb/dive; boost multiplier
//   mantle        short scripted pull-up onto a ledge / roof edge
//   dash          fixed-velocity burst (move abilities), gravity off
// Sub-stepping keeps fast heroes (flight, dashes) from tunnelling through walls.
import { Vector3 } from 'three';
import { dampAngle } from '../core/math.js';

const push = { hit: false, climbable: false, nx: 0, nz: 0 };

export const DEFAULT_MOVE = {
  radius: 0.5,
  height: 1.9,
  stepHeight: 0.55,
  runSpeed: 9,
  accel: 70,
  decel: 55,
  airAccel: 28,
  turnLambda: 16,
  jumpSpeed: 11.5,
  gravity: 32,
  fallGravityMul: 1.35, // snappier falls feel better on touch
  maxFall: 55,
  maxJumps: 1,
  extraJumpSpeed: 10.5,
  coyote: 0.11,
  jumpCut: 0.5, // velocity kept when JUMP is released early
  // springy bounces (hold JUMP when landing to bounce again, each one higher)
  springy: false,
  bounceGain: 0.22,
  maxBounces: 3,
  // wall-running (0 = can't)
  wallRunSpeed: 0,
  wallRunMax: 0, // top speed after accelerating up the wall (0 = 1.5x wallRunSpeed)
  wallStick: 0.25, // seconds of pushing into a wall from the ground before running up it
  wallJumpOut: 9,
  wallJumpUp: 11,
  // flight (0 = can't)
  flySpeed: 0,
  flyAccel: 45,
  flyClimb: 14,
  flyDrag: 2.2, // how quickly flight speed bleeds off with no input
  // super speed (0 = can't): top speeds as multiples of run / flight speed, and the wall-run speed
  superRun: 0,
  superFly: 0,
  superWall: 0,
};

/** Eclipse as a titan (game/titan.js): what is different about how he moves. */
export const GIANT_MOVE = {
  radius: 8, height: 55, runSpeed: 30, accel: 24, decel: 36, airAccel: 10, turnLambda: 2.6, gravity: 46, maxFall: 160,
  flySpeed: 0, superRun: 0, superFly: 0, superWall: 0, wallRunSpeed: 0,
};

export const SPRINT = 1.6; // SPRINT button: times normal running / flying speed

export const MODE_GROUND = 0;
export const MODE_AIR = 1;
export const MODE_WALL = 2;
export const MODE_FLY = 3;
export const MODE_MANTLE = 4;
export const MODE_DASH = 5;

export class CharacterController {
  constructor(world, params = {}) {
    this.world = world;
    this.p = { ...DEFAULT_MOVE, ...params };
    this.pos = new Vector3();
    this.prevPos = new Vector3();
    this.vel = new Vector3();
    this.heading = 0; // radians; forward = (sin h, 0, -cos h)
    this.prevHeading = 0;
    this.mode = MODE_AIR;
    this.grounded = false;
    this.groundY = 0;
    this.coyoteT = 0;
    this.jumpsUsed = 0;
    this.cutDone = true;
    this.speed = 0;
    this.moving = false;
    this.distance = 0; // distance run (drives the run cycle)
    this.landImpact = 0; // set on landing (fall speed), consumed by animation
    this.justJumped = 0; // 1 = ground jump, 2 = extra jump, 3 = wall jump, 4 = bounce; consumed by animation
    this.wallNormal = new Vector3();
    this.onWall = false;
    this.wallClimbable = false;
    this.speedMul = 1; // buffs, grease slide, etc.
    this.extraGround = null; // (x, z, maxY) => height of moving ground (train roof) or -Infinity
    // per-step extra inputs (set by the session before step())
    this.descendHeld = false;
    this.lookPitch = 0; // camera pitch (radians, + = looking up) for flight steering
    this.rush = 0; // super speed: 0 = normal, 1 = flat out (builds while the stick is held right over)
    this.rushT = 0;
    this.flySteer = false; // flying where the stick says / up or down on a button: letting go stops dead
    this.flyLift = false;
    this.rushMax = 1; // the session lowers this at the edge of the map
    this.sprint = false; // SPRINT is on (set by the session)
    this.sprintK = 0; // eases in and out
    this.boost = 1; // flight / ground speed boost multiplier while a move ability is held
    // internal state
    this.wallPushT = 0;
    this.wallT = 0;
    this.wallCooldown = 0;
    this.bounces = 0;
    this.groundT = 0;
    this.mantleT = 0;
    this.mantleFrom = new Vector3();
    this.mantleTo = new Vector3();
    this.dashT = 0;
    this.flyHoldT = 0;
    this.dashVel = new Vector3();
    this.climbing = false; // true while wall-running (for animation/camera)
    this.giant = null; // a titan: { blocks(box) } says what is too big to walk through
    this.giantHold = false; // rooted to the spot (growing, shrinking, stamping)
  }

  get flying() {
    return this.mode === MODE_FLY;
  }

  get canFly() {
    return this.p.flySpeed > 0;
  }

  /** Change movement profile (hero swap, test switching). */
  setParams(params) {
    this.p = { ...DEFAULT_MOVE, ...params };
    if (!this.canFly && this.mode === MODE_FLY) this.mode = MODE_AIR;
  }

  teleport(x, y, z, heading = this.heading) {
    this.pos.set(x, y, z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.heading = this.prevHeading = heading;
    this.grounded = false;
    this.mode = MODE_AIR;
    this.dashT = 0;
    this.mantleT = 0;
  }

  /** Would a JUMP press do anything right now? (Otherwise leave it buffered.) */
  canUseJump() {
    if (this.giant) return false;
    switch (this.mode) {
      case MODE_GROUND: case MODE_WALL: case MODE_FLY: return true;
      case MODE_AIR: return this.coyoteT > 0 || Math.max(1, this.jumpsUsed) < this.p.maxJumps || this.canFly;
      default: return false;
    }
  }

  /** Fixed-velocity burst along (dx, dz) (normalised here) for `time` seconds. */
  dash(dx, dz, speed, time, dy = 0) {
    const l = Math.hypot(dx, dz) || 1;
    this.dashVel.set((dx / l) * speed, dy, (dz / l) * speed);
    this.dashT = time;
    this.mode = MODE_DASH;
    this.heading = Math.atan2(dx, -dz);
  }

  /** Save state for interpolation. Call at the start of each fixed step. */
  beginStep() {
    this.prevPos.copy(this.pos);
    this.prevHeading = this.heading;
  }

  /** On foot and fast enough to go through walls: sprinting, or rolling, sliding or surfing. */
  get smashing() {
    if (this.giant) return false; // (what a titan walks into comes down altogether)
    return (this.mode === MODE_GROUND || this.mode === MODE_AIR) && (this.sprintK > 0.5 || this.speedMul >= 1.6);
  }

  /**
   * One fixed step.
   * @param {number} dt
   * @param {number} dirX world-space desired move direction * magnitude (0..1)
   * @param {number} dirZ
   * @param {boolean} jumpPressed consumed press this step
   * @param {boolean} jumpHeld
   */
  step(dt, dirX, dirZ, jumpPressed, jumpHeld) {
    if (this.giant) return this._giantStep(dt, dirX, dirZ);
    const p = this.p;
    const mag = Math.min(1, Math.hypot(dirX, dirZ));
    if (this.wallCooldown > 0) this.wallCooldown -= dt;
    this.sprintK += Math.max(-dt * 5, Math.min(dt * 5, (this.sprint && mag > 0.1 ? 1 : 0) - this.sprintK));
    if (p.superRun) {
      // (SPRINT: straight into super speed)
      const now = this.sprint && mag > 0.3;
      this.rushT = mag > 0.9 || now ? this.rushT + dt : 0;
      const want = now || this.rushT > 0.25 ? this.rushMax : 0;
      this.rush += Math.max(-dt * 6, Math.min(dt * (now ? 2.2 : 0.9), want - this.rush));
    } else this.rush = 0;

    if (this.mode === MODE_MANTLE) {
      this._mantle(dt);
      this._bookkeeping(dt, mag);
      return;
    }

    switch (this.mode) {
      case MODE_DASH:
        this.vel.copy(this.dashVel);
        this.dashT -= dt;
        if (this.dashT <= 0) {
          this.mode = MODE_AIR;
          // keep a little momentum, not the full burst
          const s = Math.min(1, (p.runSpeed * 1.4) / Math.max(1, Math.hypot(this.vel.x, this.vel.z)));
          this.vel.x *= s;
          this.vel.z *= s;
          if (this.vel.y > 4) this.vel.y = 4;
        }
        break;
      case MODE_FLY:
        this._flyVelocity(dt, dirX, dirZ, mag, jumpHeld);
        break;
      case MODE_WALL:
        this.flySteer = this.flyLift = false;
        this._wallVelocity(dt, dirX, dirZ, jumpPressed);
        break;
      default:
        this.flySteer = this.flyLift = false;
        this._groundAirVelocity(dt, dirX, dirZ, mag, jumpPressed, jumpHeld);
    }
    if (this.mode === MODE_MANTLE) {
      this._bookkeeping(dt, mag);
      return;
    }

    this._moveHorizontal(dt);
    this._moveVertical(dt, jumpHeld);
    this._wallChecks(dt, dirX, dirZ, mag);
    this._bookkeeping(dt, mag);
  }

  /**
   * A titan's step: slow to start, slow to turn, always on the ground itself and never on a
   * roof. Only what he can't destroy (landmarks, the edge of the map) stops him.
   */
  _giantStep(dt, dirX, dirZ) {
    const p = this.p, w = this.world, v = this.vel;
    if (this.giantHold) dirX = dirZ = 0;
    const mag = Math.min(1, Math.hypot(dirX, dirZ));
    this.climbing = this.flySteer = this.flyLift = false;
    this.rush = this.rushT = 0;
    this.dashT = 0;
    this.sprintK += Math.max(-dt * 2, Math.min(dt * 2, (this.sprint && mag > 0.1 ? 1 : 0) - this.sprintK));
    const top = p.runSpeed * (1 + this.sprintK * (SPRINT - 1));
    if (this.grounded || mag > 0.05) {
      let dx = dirX * top - v.x, dz = dirZ * top - v.z;
      const d = Math.hypot(dx, dz), m = (this.grounded ? (mag > 0.01 ? p.accel : p.decel) : p.airAccel) * dt;
      if (d > m) { dx *= m / d; dz *= m / d; }
      v.x += dx;
      v.z += dz;
    }
    if (mag > 0.05) this.heading = dampAngle(this.heading, Math.atan2(dirX, -dirZ), p.turnLambda, dt);
    this.pos.x += v.x * dt;
    this.pos.z += v.z * dt;
    if (w.seaX !== undefined) this.pos.x = Math.max(this.pos.x, w.seaX - 90); // (no wading off over the horizon)
    this.onWall = false;
    for (let it = 0; it < 2; it++) {
      if (!w.pushOut(this.pos, p.radius, p.height, 2, push, this.giant.blocks)) break;
      this.onWall = true;
      this.wallNormal.set(push.nx, 0, push.nz);
      const vn = v.x * push.nx + v.z * push.nz;
      if (vn < 0) { v.x -= vn * push.nx; v.z -= vn * push.nz; }
    }
    const ground = this.groundY = w.groundHeight(this.pos.x, this.pos.z, 1, 3.5);
    if (this.grounded && this.pos.y > ground + 5) this.grounded = false;
    if (this.grounded) {
      this.pos.y += (ground - this.pos.y) * Math.min(1, dt * 6);
      v.y = 0;
    } else {
      v.y = Math.max(-p.maxFall, v.y - p.gravity * dt);
      this.pos.y += v.y * dt;
      if (v.y <= 0 && this.pos.y <= ground) {
        this.pos.y = ground;
        this.landImpact = 7; // (bends at the knees)
        v.y = 0;
        this.grounded = true;
      }
    }
    this.mode = this.grounded ? MODE_GROUND : MODE_AIR;
    this.speed = Math.hypot(v.x, v.z);
    this.moving = mag > 0.05 && this.speed > 0.5;
    if (this.grounded) this.distance += this.speed * dt;
  }

  // ------------------------------------------------------------------ velocity per mode
  _groundAirVelocity(dt, dirX, dirZ, mag, jumpPressed, jumpHeld) {
    const p = this.p;
    const maxSpeed = p.runSpeed * this.speedMul * Math.max(1 + this.sprintK * (SPRINT - 1), 1 + this.rush * this.rush * Math.max(0, p.superRun - 1));
    const tx = dirX * maxSpeed;
    const tz = dirZ * maxSpeed;
    let a = this.grounded ? (mag > 0.01 ? p.accel : p.decel) : p.airAccel;
    if (p.superRun || this.sprintK > 0) a *= Math.max(1, this.speed / p.runSpeed); // turns and stops as sharply at super speed
    let dvx = tx - this.vel.x;
    let dvz = tz - this.vel.z;
    // In the air, never brake below the speed we jumped with (long rooftop jumps).
    if (!this.grounded && mag > 0.1) {
      const cur = Math.hypot(this.vel.x, this.vel.z);
      if (cur > maxSpeed) {
        dvx = dirX * cur - this.vel.x;
        dvz = dirZ * cur - this.vel.z;
      }
    }
    const dl = Math.hypot(dvx, dvz);
    const maxDv = a * dt;
    if (dl > maxDv) {
      dvx *= maxDv / dl;
      dvz *= maxDv / dl;
    }
    this.vel.x += dvx;
    this.vel.z += dvz;

    if (mag > 0.05) this.heading = dampAngle(this.heading, Math.atan2(dirX, -dirZ), p.turnLambda, dt);

    // ---- jumping ----
    if (this.grounded) {
      this.coyoteT = p.coyote;
      this.jumpsUsed = 0;
    } else {
      this.coyoteT -= dt;
    }
    if (jumpPressed) {
      if (this.grounded || this.coyoteT > 0) {
        const chain = p.springy && this.groundT < 0.12 ? this.bounces : 0;
        this.vel.y = p.jumpSpeed * (1 + p.bounceGain * chain);
        this.grounded = false;
        this.mode = MODE_AIR;
        this.coyoteT = 0;
        this.jumpsUsed = 1;
        this.cutDone = false;
        this.justJumped = chain ? 4 : 1;
        this.flyHoldT = 0; // flyers: keep holding JUMP to take off into flight
      } else if (this.canFly) {
        this.mode = MODE_FLY; // falling off a roof: press JUMP to fly
        if (this.vel.y < 0) this.vel.y *= 0.3;
      } else if (Math.max(1, this.jumpsUsed) < p.maxJumps) {
        this.vel.y = p.extraJumpSpeed;
        this.jumpsUsed = Math.max(this.jumpsUsed, 1) + 1;
        this.cutDone = false;
        this.justJumped = 2;
      }
    }
    // Variable jump height: releasing early cuts the rise (not for bounces).
    if (!jumpHeld && !this.cutDone && this.vel.y > 0 && this.justJumped !== 4) {
      this.vel.y *= p.jumpCut;
      this.cutDone = true;
    }
    if (this.vel.y <= 0) this.cutDone = true;

    // Flyers: a quick tap is a normal jump; holding JUMP takes off.
    if (this.canFly && !this.grounded && jumpHeld) {
      this.flyHoldT += dt;
      if (this.flyHoldT > 0.18) {
        this.mode = MODE_FLY;
        return;
      }
    } else {
      this.flyHoldT = 0;
    }

    if (!this.grounded && this.mode !== MODE_FLY) {
      const g = this.vel.y < 0 ? p.gravity * p.fallGravityMul : p.gravity;
      this.vel.y = Math.max(-p.maxFall, this.vel.y - g * dt);
    }
  }

  _flyVelocity(dt, dirX, dirZ, mag, jumpHeld) {
    const p = this.p;
    const boost = Math.max(this.boost * (1 + this.sprintK * (SPRINT - 1)), 1 + this.rush * this.rush * Math.max(0, p.superFly - 1));
    const speed = p.flySpeed * boost * this.speedMul;
    // Look up/down while pushing forward to climb or dive ("flight-sim" steering).
    const fwd = mag; // camera-relative forward is folded into dir already; use magnitude
    let vyT = 0;
    if (jumpHeld) vyT = p.flyClimb * Math.max(1, this.boost * 0.8);
    else if (this.descendHeld) vyT = -p.flyClimb * 1.4 * Math.max(1, this.boost * 0.8);
    else if (fwd > 0.2) {
      // dead zone around the camera's resting angle so normal flight stays level
      const lp = this.lookPitch;
      const eff = lp > 0.15 ? lp - 0.15 : lp < -0.15 ? lp + 0.15 : 0;
      vyT = Math.sin(eff) * speed * fwd * 1.1;
    }
    // Let go and you stop there and then. (Being knocked about while hovering isn't steering,
    // so that still carries you and dies away below.)
    if (mag > 0.05) this.flySteer = true;
    else if (this.flySteer) {
      this.flySteer = false;
      this.vel.x = this.vel.z = 0;
      this.rush = this.rushT = 0;
    }
    if (vyT !== 0) this.flyLift = true;
    else if (this.flyLift) {
      this.flyLift = false;
      this.vel.y = 0;
    }
    // horizontal: accelerate to target, gentle drag when idle (hover)
    const tx = dirX * speed;
    const tz = dirZ * speed;
    const a = mag > 0.05 ? p.flyAccel * Math.max(1, boost) : p.flyAccel * 0.6;
    let dvx = tx - this.vel.x;
    let dvz = tz - this.vel.z;
    const dl = Math.hypot(dvx, dvz);
    const maxDv = a * dt;
    if (dl > maxDv) {
      dvx *= maxDv / dl;
      dvz *= maxDv / dl;
    }
    this.vel.x += dvx;
    this.vel.z += dvz;
    this.vel.y += (vyT - this.vel.y) * Math.min(1, dt * 5);
    if (mag > 0.05) this.heading = dampAngle(this.heading, Math.atan2(dirX, -dirZ), p.turnLambda * 0.6, dt);
    this.grounded = false;
  }

  _wallVelocity(dt, dirX, dirZ, jumpPressed) {
    const p = this.p;
    const nx = this.wallNormal.x;
    const nz = this.wallNormal.z;
    this.wallT += dt;
    if (jumpPressed) {
      // Wall jump: kick away from the wall and up; facing turns away.
      this.vel.set(nx * p.wallJumpOut, p.wallJumpUp, nz * p.wallJumpOut);
      this.heading = Math.atan2(nx, -nz);
      this.mode = MODE_AIR;
      this.climbing = false;
      this.wallCooldown = 0.35;
      this.jumpsUsed = 1; // a double jump is still available after a wall jump
      this.cutDone = true;
      this.justJumped = 3;
      return;
    }
    const run = (p.wallRunSpeed || p.superWall) * (1 + this.sprintK * 0.4);
    const top = Math.max(p.wallRunMax, run * 1.5);
    const vy = Math.min(top, run + this.wallT * 3);
    this.vel.y += (vy - this.vel.y) * Math.min(1, dt * 12);
    // drift sideways along the wall with the stick
    const tx = -nz, tz = nx;
    const along = dirX * tx + dirZ * tz;
    const side = along * run * 0.55;
    // keep pressing into the wall so the collision keeps reporting contact
    this.vel.x = tx * side - nx * 3;
    this.vel.z = tz * side - nz * 3;
    this.heading = Math.atan2(-nx, nz);
  }

  _mantle(dt) {
    this.mantleT += dt / 0.24;
    const t = Math.min(1, this.mantleT);
    // rise first, then move forward over the edge
    const ty = Math.min(1, t * 1.6);
    const txz = t < 0.45 ? 0 : (t - 0.45) / 0.55;
    this.pos.set(
      this.mantleFrom.x + (this.mantleTo.x - this.mantleFrom.x) * txz,
      this.mantleFrom.y + (this.mantleTo.y - this.mantleFrom.y) * (1 - (1 - ty) * (1 - ty)),
      this.mantleFrom.z + (this.mantleTo.z - this.mantleFrom.z) * txz,
    );
    if (t >= 1) {
      this.mode = MODE_GROUND;
      this.grounded = true;
      this.groundY = this.mantleTo.y;
      // carry on running in the direction we were climbing
      const f = 4;
      this.vel.set(Math.sin(this.heading) * f, 0, -Math.cos(this.heading) * f);
    }
  }

  // ------------------------------------------------------------------ movement
  _moveHorizontal(dt) {
    const p = this.p;
    const w = this.world;
    const hx = this.vel.x * dt;
    const hz = this.vel.z * dt;
    const travel = Math.hypot(hx, hz);
    const sub = Math.min(16, Math.max(1, Math.ceil(travel / (p.radius * 0.6))));
    this.onWall = false;
    this.wallClimbable = false;
    const stepUp = this.grounded ? p.stepHeight : 0.2;
    for (let s = 0; s < sub; s++) {
      this.pos.x += hx / sub;
      this.pos.z += hz / sub;
      for (let it = 0; it < 2; it++) {
        if (!w.pushOut(this.pos, p.radius, p.height, stepUp, push)) break;
        this.onWall = true;
        this.wallClimbable = push.climbable;
        this.wallNormal.set(push.nx, 0, push.nz);
        if (this.mode === MODE_WALL) continue; // wall-run handles its own velocity
        // Remove the velocity component going into the wall (slide along it).
        const vn = this.vel.x * push.nx + this.vel.z * push.nz;
        if (vn < 0) {
          this.vel.x -= vn * push.nx;
          this.vel.z -= vn * push.nz;
          if (this.mode === MODE_DASH) {
            this.dashVel.x -= vn * push.nx;
            this.dashVel.z -= vn * push.nz;
          }
        }
      }
    }
  }

  _moveVertical(dt, jumpHeld) {
    const p = this.p;
    const w = this.world;
    const wasGrounded = this.grounded;
    const startY = this.pos.y;
    let newY = startY + this.vel.y * dt;
    const step = wasGrounded ? p.stepHeight : 0.05;
    let ground = w.groundHeight(this.pos.x, this.pos.z, p.radius * 0.75, startY + step);
    if (this.extraGround) {
      // moving things you can stand on (the train's roof)
      const g2 = this.extraGround(this.pos.x, this.pos.z, startY + step);
      if (g2 > ground) ground = g2;
    }
    if (w.heaps.length) {
      // rubble: climb it, or burst up out of it when buried
      const h = w.heapAt(this.pos.x, this.pos.z);
      if (h > ground) ground = Math.min(h, startY + 9 * dt);
    }
    this.groundY = ground;

    if (this.vel.y > 0) {
      const ceil = w.ceilingHeight(this.pos.x, this.pos.z, p.radius, startY + p.height - 0.05);
      if (newY + p.height > ceil) {
        newY = ceil - p.height;
        this.vel.y = 0;
        if (this.mode === MODE_WALL) this._leaveWall(0);
      }
    }

    if (this.vel.y <= 0 && newY <= ground) {
      // Landed (or still standing).
      if (!wasGrounded) {
        this.landImpact = -this.vel.y;
        // Springy heroes: holding JUMP on landing bounces again, higher each time.
        if (p.springy && jumpHeld && this.mode !== MODE_FLY) {
          this.bounces = Math.min(p.maxBounces, this.bounces + 1);
          this.vel.y = p.jumpSpeed * (1 + p.bounceGain * this.bounces);
          this.pos.y = ground;
          this.grounded = false;
          this.mode = MODE_AIR;
          this.justJumped = 4;
          this.jumpsUsed = 1;
          this.groundT = 0;
          return;
        }
      }
      newY = ground;
      this.vel.y = 0;
      this.grounded = true;
      if (this.mode !== MODE_DASH) this.mode = MODE_GROUND;
    } else if (wasGrounded && this.vel.y <= 0 && ground >= startY - 0.6 && this.mode !== MODE_FLY) {
      // Walking down a step or ramp: stick to the ground instead of hopping off.
      newY = ground;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
      if (this.mode === MODE_GROUND) this.mode = MODE_AIR;
    }
    this.pos.y = newY;
    if (this.grounded) {
      this.groundT += dt;
      if (this.groundT > 0.15) this.bounces = 0;
    } else {
      this.groundT = 0;
    }
  }

  /** Start / keep / end wall-runs, and pull up onto ledges. */
  _wallChecks(dt, dirX, dirZ, mag) {
    const p = this.p;
    const nx = this.wallNormal.x;
    const nz = this.wallNormal.z;
    const into = this.onWall && mag > 0.4 ? -(dirX * nx + dirZ * nz) / mag : 0; // 1 = pushing straight in

    if (this.mode === MODE_WALL) {
      if (!this.onWall) {
        // Ran out of wall: either the top (mantle) or a corner/gap.
        if (!this._tryMantle()) this._leaveWall(2);
        return;
      }
      if (this._tryMantle()) return;
      if (into < 0.25) this._leaveWall(3); // let go of the stick: drop off
      return;
    }

    if ((p.wallRunSpeed > 0 || (p.superWall && this.rush > 0.35)) && this.onWall && this.wallClimbable && into > 0.55 && this.wallCooldown <= 0 && this.mode !== MODE_DASH && this.mode !== MODE_FLY) {
      // Ledges low enough to just pull up onto (short walls, container tops).
      if (this._tryMantle()) return;
      if (this.grounded) this.wallPushT += dt;
      if (!this.grounded || this.wallPushT >= p.wallStick || this.rush > 0.35) {
        this.mode = MODE_WALL;
        this.climbing = true;
        this.grounded = false;
        this.wallT = 0;
        this.wallPushT = 0;
        if (this.vel.y < 0) this.vel.y *= 0.3;
        return;
      }
    } else {
      this.wallPushT = 0;
    }

    // Airborne non-climbers (and flyers) still grab ledges they reach.
    if (!this.grounded && this.onWall && into > 0.55 && this.mode !== MODE_DASH && this.vel.y > -12) this._tryMantle();
  }

  _leaveWall(push) {
    this.mode = MODE_AIR;
    this.climbing = false;
    this.wallCooldown = 0.25;
    this.vel.x = this.wallNormal.x * push;
    this.vel.z = this.wallNormal.z * push;
    if (this.vel.y > 6) this.vel.y = 6;
  }

  /** If there's a walkable top within reach just past the wall, pull up onto it. */
  _tryMantle() {
    const p = this.p;
    const w = this.world;
    const nx = this.wallNormal.x;
    const nz = this.wallNormal.z;
    const reach = p.radius + 0.55;
    const ix = this.pos.x - nx * reach;
    const iz = this.pos.z - nz * reach;
    const maxUp = this.mode === MODE_WALL ? 1.4 : 1.1;
    const top = w.groundHeight(ix, iz, 0.25, this.pos.y + maxUp);
    if (top <= this.pos.y + p.stepHeight || top > this.pos.y + maxUp) return false;
    // room to stand?
    if (w.ceilingHeight(ix, iz, p.radius * 0.9, top + 0.05) < top + p.height) return false;
    this.mantleFrom.copy(this.pos);
    this.mantleTo.set(ix, top, iz);
    this.mantleT = 0;
    this.mode = MODE_MANTLE;
    this.climbing = false;
    this.vel.set(0, 0, 0);
    this.heading = Math.atan2(-nx, nz);
    this.justJumped = 5;
    return true;
  }

  _bookkeeping(dt, mag) {
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.moving = mag > 0.05 && (this.speed > 0.5 || this.mode === MODE_WALL);
    if (this.grounded) this.distance += Math.min(this.speed, 20) * dt; // (faster and the legs would only flicker)
    else if (this.mode === MODE_WALL) this.distance += Math.abs(this.vel.y) * dt;
  }

  /** Interpolated render position. */
  renderPos(alpha, out) {
    return out.lerpVectors(this.prevPos, this.pos, alpha);
  }

  renderHeading(alpha) {
    let d = this.heading - this.prevHeading;
    if (d > Math.PI) d -= Math.PI * 2;
    else if (d < -Math.PI) d += Math.PI * 2;
    return this.prevHeading + d * alpha;
  }
}
