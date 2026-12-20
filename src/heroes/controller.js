// Kinematic character controller shared by all heroes (and later, enemies).
// Runs inside the fixed 60 Hz step and is deterministic, so multiplayer prediction
// can replay it. Keeps prev/current state for render interpolation.
//
// Stage 3 features: camera-relative running with acceleration, smooth turning,
// jump with coyote time and variable height, multi-jump, step-up, ramps, ceilings,
// ground snapping, and sub-stepping so fast heroes never tunnel through walls.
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
};

export class CharacterController {
  constructor(world, params = {}) {
    this.world = world;
    this.p = { ...DEFAULT_MOVE, ...params };
    this.pos = new Vector3();
    this.prevPos = new Vector3();
    this.vel = new Vector3();
    this.heading = 0; // radians; forward = (sin h, 0, -cos h)
    this.prevHeading = 0;
    this.grounded = false;
    this.groundY = 0;
    this.coyoteT = 0;
    this.jumpsUsed = 0;
    this.jumpHeld = false;
    this.cutDone = true;
    this.speed = 0;
    this.moving = false;
    this.distance = 0; // distance run (drives the run cycle)
    this.landImpact = 0; // set on landing (fall speed), consumed by animation
    this.justJumped = 0; // 1 = ground jump, 2 = extra jump; consumed by animation
    this.wallNormal = new Vector3();
    this.onWall = false;
    this.wallClimbable = false;
    this.speedMul = 1; // buffs, grease slide, etc.
  }

  teleport(x, y, z, heading = this.heading) {
    this.pos.set(x, y, z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.heading = this.prevHeading = heading;
    this.grounded = false;
  }

  /** Save state for interpolation. Call at the start of each fixed step. */
  beginStep() {
    this.prevPos.copy(this.pos);
    this.prevHeading = this.heading;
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
    const p = this.p;
    const w = this.world;

    // ---- horizontal velocity ----
    const mag = Math.min(1, Math.hypot(dirX, dirZ));
    const maxSpeed = p.runSpeed * this.speedMul;
    const tx = dirX * maxSpeed;
    const tz = dirZ * maxSpeed;
    const a = this.grounded ? (mag > 0.01 ? p.accel : p.decel) : p.airAccel;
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

    // Face the direction we're trying to go.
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
        this.vel.y = p.jumpSpeed;
        this.grounded = false;
        this.coyoteT = 0;
        this.jumpsUsed = 1;
        this.cutDone = false;
        this.justJumped = 1;
      } else if (this.jumpsUsed < p.maxJumps) {
        this.vel.y = p.extraJumpSpeed;
        this.jumpsUsed = Math.max(this.jumpsUsed, 1) + 1;
        this.cutDone = false;
        this.justJumped = 2;
      }
    }
    // Variable jump height: releasing early cuts the rise.
    if (!jumpHeld && !this.cutDone && this.vel.y > 0) {
      this.vel.y *= p.jumpCut;
      this.cutDone = true;
    }
    if (this.vel.y <= 0) this.cutDone = true;

    // ---- gravity ----
    if (!this.grounded) {
      const g = this.vel.y < 0 ? p.gravity * p.fallGravityMul : p.gravity;
      this.vel.y = Math.max(-p.maxFall, this.vel.y - g * dt);
    }

    // ---- horizontal move with sub-steps + wall push-out ----
    const hx = this.vel.x * dt;
    const hz = this.vel.z * dt;
    const travel = Math.hypot(hx, hz);
    const sub = Math.min(10, Math.max(1, Math.ceil(travel / (p.radius * 0.6))));
    this.onWall = false;
    this.wallClimbable = false;
    for (let s = 0; s < sub; s++) {
      this.pos.x += hx / sub;
      this.pos.z += hz / sub;
      for (let it = 0; it < 2; it++) {
        if (!w.pushOut(this.pos, p.radius, p.height, this.grounded ? p.stepHeight : 0.2, push)) break;
        this.onWall = true;
        this.wallClimbable = push.climbable;
        this.wallNormal.set(push.nx, 0, push.nz);
        // Remove the velocity component going into the wall (slide along it).
        const vn = this.vel.x * push.nx + this.vel.z * push.nz;
        if (vn < 0) {
          this.vel.x -= vn * push.nx;
          this.vel.z -= vn * push.nz;
        }
      }
    }

    // ---- vertical ----
    const wasGrounded = this.grounded;
    const startY = this.pos.y;
    let newY = startY + this.vel.y * dt;
    const step = wasGrounded ? p.stepHeight : 0.05;
    const ground = w.groundHeight(this.pos.x, this.pos.z, p.radius * 0.75, startY + step);
    this.groundY = ground;

    if (this.vel.y > 0) {
      const ceil = w.ceilingHeight(this.pos.x, this.pos.z, p.radius, startY + p.height - 0.05);
      if (newY + p.height > ceil) {
        newY = ceil - p.height;
        this.vel.y = 0;
      }
    }

    if (this.vel.y <= 0 && newY <= ground) {
      // Landed (or still standing).
      if (!wasGrounded) this.landImpact = -this.vel.y;
      newY = ground;
      this.vel.y = 0;
      this.grounded = true;
    } else if (wasGrounded && this.vel.y <= 0 && ground >= startY - 0.6) {
      // Walking down a step or ramp: stick to the ground instead of hopping off.
      newY = ground;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this.pos.y = newY;

    // ---- bookkeeping ----
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.moving = mag > 0.05 && this.speed > 0.5;
    if (this.grounded) this.distance += this.speed * dt;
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
