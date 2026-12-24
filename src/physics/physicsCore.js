// Rapier world for dynamic bodies only (thrown objects, launched cars, debris).
// Runs inside the physics Web Worker, or on the main thread if workers fail.
// The city's static boxes are mirrored once as fixed colliders; the hero is a
// kinematic capsule so walking into a bin knocks it over.
//
// State per body slot (STRIDE floats): px py pz qx qy qz qw vx vy vz awake
export const STREET_BODIES = 64; // bins, cars...
export const MAX_BODIES = STREET_BODIES + 320; // ...and pieces of broken buildings
export const STRIDE = 11;

// shape kinds: 0 box(hx,hy,hz)  1 cylinder(halfH, r)  2 ball(r)
export class PhysicsCore {
  constructor(R) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -24, z: 0 });
    this.world.timestep = 1 / 60;
    this.bodies = new Array(MAX_BODIES).fill(null);
    this.hero = null;
    this.fresh = new Uint8Array(MAX_BODIES); // just spawned: always report where it is
    this.state = new Float32Array(MAX_BODIES * STRIDE);
    this.age = new Float32Array(MAX_BODIES); // seconds since a slab broke off or was last hit
    this.settleK = 0;
  }

  /** boxes: Float32Array [minX,minY,minZ,maxX,maxY,maxZ,ramp,index]*n ; ground: {groundY, seaX, seaFloor} */
  setStatic(boxes, ground) {
    const R = this.R, w = this.world;
    const n = boxes.length / 8;
    this.statics = new Map(); // StaticWorld box index -> collider (lifted buildings switch off)
    for (let i = 0; i < n; i++) {
      const o = i * 8;
      const x0 = boxes[o], y0 = boxes[o + 1], z0 = boxes[o + 2], x1 = boxes[o + 3], y1 = boxes[o + 4], z1 = boxes[o + 5], ramp = boxes[o + 6];
      if (x1 - x0 > 900 || y1 - y0 > 300) continue; // invisible boundary walls
      let d;
      if (ramp) {
        // wedge: low side at the start of the rise direction
        const p = [];
        const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
        for (const [cx, cz] of corners) {
          let top;
          if (ramp === 1) top = cx === x1 ? y1 : y0;
          else if (ramp === 2) top = cx === x0 ? y1 : y0;
          else if (ramp === 3) top = cz === z1 ? y1 : y0;
          else top = cz === z0 ? y1 : y0;
          p.push(cx, y0, cz, cx, Math.max(top, y0 + 0.01), cz);
        }
        d = R.ColliderDesc.convexHull(new Float32Array(p));
        if (!d) continue;
      } else {
        d = R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      }
      d.setFriction(0.8);
      this.statics.set(boxes[o + 7], w.createCollider(d));
    }
    // ground and sea floor
    const gx = ground.seaX;
    w.createCollider(R.ColliderDesc.cuboid((900 - gx) / 2, 1, 900).setTranslation((gx + 900) / 2, ground.groundY - 1, 0).setFriction(0.9));
    w.createCollider(R.ColliderDesc.cuboid(300, 1, 900).setTranslation(gx - 300, ground.seaFloor - 1, 0).setFriction(0.9));
    // hero: kinematic capsule
    const hb = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -100, 0));
    w.createCollider(R.ColliderDesc.capsule(0.5, 0.45).setTranslation(0, 0.95, 0), hb);
    this.hero = hb;
  }

  /**
   * c: { i, shape, a, b, c, density, friction, restitution, p:[x,y,z], q:[x,y,z,w], v:[x,y,z], w:[x,y,z], cy (collider y offset), sleep }
   */
  spawn(c) {
    const R = this.R;
    this.remove(c.i);
    const bd = R.RigidBodyDesc.dynamic()
      .setTranslation(c.p[0], c.p[1], c.p[2])
      .setRotation({ x: c.q[0], y: c.q[1], z: c.q[2], w: c.q[3] })
      .setLinvel(c.v[0], c.v[1], c.v[2])
      .setAngvel({ x: c.w[0], y: c.w[1], z: c.w[2] })
      .setLinearDamping(0.05)
      .setAngularDamping(c.damp ?? 0.3)
      .setCcdEnabled(!!c.ccd);
    if (c.sleep) bd.setSleeping(true);
    const b = this.world.createRigidBody(bd);
    let cd;
    if (c.shape === 1) cd = R.ColliderDesc.cylinder(c.a, c.b);
    else if (c.shape === 2) cd = R.ColliderDesc.ball(c.a);
    else cd = R.ColliderDesc.cuboid(c.a, c.b, c.c);
    cd.setTranslation(0, c.cy || 0, 0).setDensity(c.density ?? 1).setFriction(c.friction ?? 0.7).setRestitution(c.restitution ?? 0.15);
    this.world.createCollider(cd, b);
    this.bodies[c.i] = b;
    this.fresh[c.i] = 1;
    this.age[c.i] = 0;
  }

  remove(i) {
    const b = this.bodies[i];
    if (!b) return;
    this.world.removeRigidBody(b);
    this.bodies[i] = null;
    this.state[i * STRIDE + 10] = -1;
  }

  impulse(i, x, y, z, ax, ay, az) {
    this._loosen(i);
    const b = this.bodies[i];
    if (!b) return;
    b.wakeUp();
    b.applyImpulse({ x, y, z }, true);
    if (ax || ay || az) b.applyTorqueImpulse({ x: ax, y: ay, z: az }, true);
  }

  setVel(i, x, y, z) {
    const b = this.bodies[i];
    if (!b) return;
    b.wakeUp();
    b.setLinvel({ x, y, z }, true);
  }

  /** Apply one batch of commands (array of plain objects). */
  apply(cmds) {
    let wake = false;
    for (let k = 0; k < cmds.length; k++) {
      const c = cmds[k];
      switch (c.t) {
        case 's': this.spawn(c); break;
        case 'r': this.remove(c.i); break;
        case 'i': this.impulse(c.i, c.x, c.y, c.z, c.ax, c.ay, c.az); break;
        case 'v': this.setVel(c.i, c.x, c.y, c.z); break;
        case 'so': {
          const col = this.statics?.get(c.i);
          if (col) {
            col.setEnabled(c.on);
            // wake anything resting on it so it falls
            if (!c.on) wake = true;
          }
          break;
        }
        default:
      }
    }
    if (wake) {
      for (let i = 0; i < MAX_BODIES; i++) this._loosen(i);
      this.world.bodies.forEach((b) => b.wakeUp());
    }
  }

  /** A settled slab is moved again: it tumbles freely like a new one. */
  _loosen(i) {
    const b = this.bodies[i];
    if (!b || i < STREET_BODIES || this.age[i] < 4) return;
    this.age[i] = 0;
    b.setLinearDamping(0.05);
    b.setAngularDamping(0.5);
  }

  /** Rubble that is only shivering in the heap goes stiff, so it soon falls asleep (saves battery). */
  _settle(dt) {
    for (let i = STREET_BODIES; i < MAX_BODIES; i++) {
      const b = this.bodies[i];
      if (!b || b.isSleeping()) continue;
      this.age[i] += dt;
      if (this.age[i] < 4) continue;
      const v = b.linvel(), w = b.angvel();
      const m = v.x * v.x + v.y * v.y + v.z * v.z + (w.x * w.x + w.y * w.y + w.z * w.z) * 0.5;
      if (m > 1.2) continue;
      // (never b.sleep(): forcing it drops the contacts and slabs sink through the ground)
      b.setLinearDamping(5);
      b.setAngularDamping(8);
    }
  }

  step(hx, hy, hz, out = this.state, n = 1) {
    if (this.hero) this.hero.setNextKinematicTranslation({ x: hx, y: hy, z: hz });
    for (let k = 0; k < n; k++) this.world.step();
    if ((this.settleK += n) >= 30) {
      this._settle(this.settleK / 60);
      this.settleK = 0;
    }
    for (let i = 0; i < MAX_BODIES; i++) {
      const b = this.bodies[i];
      const o = i * STRIDE;
      if (!b) {
        out[o + 10] = -1;
        continue;
      }
      const asleep = b.isSleeping();
      if (asleep && out[o + 10] === 0 && !this.fresh[i]) continue; // hasn't moved since last time
      this.fresh[i] = 0;
      const t = b.translation(), r = b.rotation(), v = b.linvel();
      out[o] = t.x; out[o + 1] = t.y; out[o + 2] = t.z;
      out[o + 3] = r.x; out[o + 4] = r.y; out[o + 5] = r.z; out[o + 6] = r.w;
      out[o + 7] = v.x; out[o + 8] = v.y; out[o + 9] = v.z;
      out[o + 10] = asleep ? 0 : 1;
    }
    return out;
  }
}
