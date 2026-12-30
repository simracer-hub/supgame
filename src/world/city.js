// Novaport City: assembles the ground, roads, sea, sky, district blocks and landmarks,
// then builds merged chunk meshes in time slices and streams their visibility / detail
// by distance every frame (allocation-free).
import {
  Scene, Color, Fog, HemisphereLight, DirectionalLight, Mesh, PlaneGeometry, SphereGeometry, ConeGeometry,
  BufferGeometry, BufferAttribute, MeshBasicMaterial, BackSide, TorusGeometry, Group,
} from 'three';
import { toon, glow } from '../renderer/materials.js';
import { StaticWorld, FLAG_SOLID, FLAG_NOCAMERA } from '../physics/staticCollide.js';
import { CityBuilder, cityMaterials } from './cityBuilder.js';
import { LandmarkKit, reserveLandmarks, buildLandmarks } from './landmarks.js';
import { PartBuilder } from '../renderer/geoKit.js';
import {
  CITY_HALF, BLOCK, ROAD_W, SEA_EDGE, SEA_LEVEL, SEA_FLOOR, DISTRICTS, districtAt, PLACES, CHUNK_SIZE,
} from './map.js';
import { makeRng } from '../core/math.js';
import { DayNight, SkyTraffic } from './sky.js';
import { Weather } from './weather.js';
import { Train } from './train.js';
import { Coaster } from './coaster.js';
import * as downtown from './districts/downtown.js';
import * as heights from './districts/heights.js';
import * as oldtown from './districts/oldtown.js';
import * as docks from './districts/docks.js';
import * as industrial from './districts/industrial.js';
import * as outskirts from './districts/outskirts.js';
import * as park from './districts/park.js';

const GENERATORS = { downtown, heights, oldtown, docks, industrial, outskirts, park };
const LINES = Math.round((CITY_HALF * 2) / BLOCK) + 1; // road centre-lines per axis (25)
const HALF_ROAD = ROAD_W / 2;
const SKY_TOP = 0x4f9be8;
const SKY_HORIZON = 0xbfe3ff;
const FOG_COLOR = 0xb4dcff;

const line = (k) => -CITY_HALF + k * BLOCK;

export class City {
  constructor() {
    const scene = (this.scene = new Scene());
    scene.background = new Color(FOG_COLOR);
    scene.fog = new Fog(FOG_COLOR, 180, 520);

    this.world = new StaticWorld(16384, 16);
    this.world.seaX = SEA_EDGE;
    this.world.seaFloor = SEA_FLOOR;

    // Lights: hemisphere fill + one sun whose small shadow map follows the action.
    scene.add((this.hemi = new HemisphereLight(0xdfefff, 0x4a4060, 1.3)));
    const sun = (this.sun = new DirectionalLight(0xfff2d6, 2.2));
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -45;
    sc.right = sc.top = 45;
    sc.near = 1;
    sc.far = 260;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.05;
    scene.add(sun, sun.target);

    this.time = 0;
    this._wilted = [];
    this._wiltKey = new Set();
    this.detailDist = 260;
    this.drawDist = 520;
    this.spawn = { x: PLACES.start.x, y: 0, z: PLACES.start.z, heading: PLACES.start.heading };
    this.dummies = []; // lock-on targets (enemies arrive in stage 10)

    // Lock-on reticle (shared with the session).
    this.reticle = new Mesh(new TorusGeometry(0.9, 0.08, 6, 28), glow(0xff3355, 3));
    this.reticle.visible = false;
    scene.add(this.reticle);

    this._describe();
    this._buildStatic();
    this.chunks = this.builder.chunks.concat([this.builder.outside]);
    this._jobs = null;
    this.skyTraffic = new SkyTraffic(scene);
    this.train = new Train(scene);
    this.coaster = new Coaster(scene);
    const M = cityMaterials();
    this.dimmed = [M.facade, M.plain, M.road, M.props, toon(0x8fb85a), toon(0x2e7fc8, { transparent: true, opacity: 0.88 })].map((m) => ({ m, c: m.userData.full || (m.userData.full = m.color.clone()) })); // what STARWELL swallows
    this.dayNight = new DayNight(this);
    this.lapse = 1; // Eclipse's FAST and REWIND: the sun races across the sky
    this.weather = new Weather(this);
  }

  // ------------------------------------------------------------------ description
  _describe() {
    const city = (this.builder = new CityBuilder(this.world));
    const lm = (this.landmarks = new LandmarkKit(city));
    reserveLandmarks(city);
    const rng = makeRng(67);

    // District blocks between road centre-lines.
    for (let i = 0; i < LINES - 1; i++) {
      for (let j = 0; j < LINES - 1; j++) {
        const b = {
          x0: line(i) + HALF_ROAD, x1: line(i + 1) - HALF_ROAD,
          z0: line(j) + HALF_ROAD, z1: line(j + 1) - HALF_ROAD,
        };
        b.cx = (b.x0 + b.x1) / 2;
        b.cz = (b.z0 + b.z1) / 2;
        b.w = b.x1 - b.x0;
        b.d = b.z1 - b.z0;
        if (b.x1 <= SEA_EDGE) continue;
        if (b.x0 < SEA_EDGE) {
          // Quay strip between the sea wall and the first street.
          city.box(SEA_EDGE, 0, b.z0 - HALF_ROAD, b.x1, 0.15, b.z1 + HALF_ROAD, 'plain', 0xa3a7ae, { outline: false });
          // mooring bollards along the quay edge, and a painted safety line
          for (let z = b.z0 - HALF_ROAD + 4; z < b.z1 + HALF_ROAD; z += 9) city.prop('bollard', SEA_EDGE + 0.9, 0.15, z);
          city.box(SEA_EDGE + 1.8, 0.15, b.z0 - HALF_ROAD, SEA_EDGE + 2.1, 0.19, b.z1 + HALF_ROAD, 'plain', 0xf2c14e, { outline: false, collide: false, sides: false });
          continue;
        }
        if (city.rectReserved(b.x0, b.z0, b.x1, b.z1)) continue;
        const d = districtAt(b.cx, b.cz);
        const gen = GENERATORS[d];
        if (gen) gen.generate(city, b, rng, DISTRICTS[d].palette, lm);
      }
    }

    // Roads: segments between junctions plus junction squares. Park "roads" are paths.
    // roadNet records drivable segments for traffic: x[i * LINES + j] = road from line i to
    // i + 1 along z = line(j); z[i * LINES + j] = road from line j to j + 1 along x = line(i).
    const net = (this.roadNet = { lines: LINES, x: new Uint8Array(LINES * LINES), z: new Uint8Array(LINES * LINES), line, half: HALF_ROAD });
    for (let i = 0; i < LINES; i++) {
      for (let j = 0; j < LINES; j++) {
        const x = line(i), z = line(j);
        // junction
        if (x - HALF_ROAD >= SEA_EDGE && !city.isReserved(x, z)) {
          if (districtAt(x, z) === 'park') this._path(x - HALF_ROAD, z - HALF_ROAD, x + HALF_ROAD, z + HALF_ROAD);
          else city.road(x - HALF_ROAD, z - HALF_ROAD, x + HALF_ROAD, z + HALF_ROAD, null);
        }
        // segment east along z = line(j)
        if (i < LINES - 1) {
          const x0 = x + HALF_ROAD, x1 = line(i + 1) - HALF_ROAD, mx = (x0 + x1) / 2;
          if (x0 >= SEA_EDGE && !city.isReserved(mx, z)) {
            if (districtAt(mx, z + 1) === 'park' && districtAt(mx, z - 1) === 'park') this._path(x0, z - 3, x1, z + 3);
            else {
              city.road(x0, z - HALF_ROAD, x1, z + HALF_ROAD, 'x');
              net.x[i * LINES + j] = 1;
            }
          }
        }
        // segment south along x = line(i)
        if (j < LINES - 1) {
          const z0 = z + HALF_ROAD, z1 = line(j + 1) - HALF_ROAD, mz = (z0 + z1) / 2;
          if (x - HALF_ROAD >= SEA_EDGE && !city.isReserved(x, mz)) {
            if (districtAt(x + 1, mz) === 'park' && districtAt(x - 1, mz) === 'park') this._path(x - 3, z0, x + 3, z1);
            else {
              city.road(x - HALF_ROAD, z0, x + HALF_ROAD, z1, 'z');
              net.z[i * LINES + j] = 1;
            }
          }
        }
      }
    }

    // Zebra crossings on every road into a town junction (painted, so no collision).
    const TOWN = { downtown: 1, oldtown: 1, heights: 1, docks: 1, industrial: 1 };
    const zebra = (x0, z0, x1, z1, alongX) => {
      // stripes run along the traffic direction, spaced across the road
      for (let t = -HALF_ROAD + 0.9; t < HALF_ROAD - 0.6; t += 1.3) {
        if (alongX) city.box(x0, 0.08, z0 + HALF_ROAD + t, x1, 0.1, z0 + HALF_ROAD + t + 0.65, 'plain', 0xf4f2ea, { outline: false, collide: false, sides: false });
        else city.box(x0 + HALF_ROAD + t, 0.08, z0, x0 + HALF_ROAD + t + 0.65, 0.1, z1, 'plain', 0xf4f2ea, { outline: false, collide: false, sides: false });
      }
    };
    for (let i = 0; i < LINES; i++) {
      for (let j = 0; j < LINES; j++) {
        const x = line(i), z = line(j);
        if (!TOWN[districtAt(x, z)] || city.isReserved(x, z) || x - HALF_ROAD < SEA_EDGE) continue;
        const a = HALF_ROAD + 0.8, c = a + 3.2;
        if (i < LINES - 1 && net.x[i * LINES + j]) zebra(x + a, z - HALF_ROAD, x + c, z + HALF_ROAD, false);
        if (i > 0 && net.x[(i - 1) * LINES + j]) zebra(x - c, z - HALF_ROAD, x - a, z + HALF_ROAD, false);
        if (j < LINES - 1 && net.z[i * LINES + j]) zebra(x - HALF_ROAD, z + a, x + HALF_ROAD, z + c, true);
        if (j > 0 && net.z[i * LINES + j - 1]) zebra(x - HALF_ROAD, z - c, x + HALF_ROAD, z - a, true);
      }
    }

    buildLandmarks(city, lm);
    lm.finish();

    // Invisible boundary walls (the sea side is open water out to a far wall).
    const W = this.world;
    const B = CITY_HALF + 6;
    const f = FLAG_SOLID | FLAG_NOCAMERA;
    W.addBox(-1100, SEA_FLOOR, -B - 4, B + 4, 600, -B, f);
    W.addBox(-1100, SEA_FLOOR, B, B + 4, 600, B + 4, f);
    W.addBox(B, SEA_FLOOR, -B, B + 4, 600, B, f);
    W.addBox(-1104, SEA_FLOOR, -B, -1100, 600, B, f);
  }

  _path(x0, z0, x1, z1) {
    this.builder.box(x0, 0, z0, x1, 0.04, z1, 'plain', 0xd9c9a0, { outline: false, collide: false, sides: false });
  }

  // ------------------------------------------------------------------ static scenery
  _buildStatic() {
    const scene = this.scene;
    const M = cityMaterials();

    // Ground: 16 m cells tinted by district (crisp borders), one mesh.
    const CELL = 16;
    const nx = Math.round((CITY_HALF - SEA_EDGE) / CELL);
    const nz = Math.round((CITY_HALF * 2) / CELL);
    const quads = nx * nz;
    const pos = new Float32Array(quads * 12);
    const nor = new Float32Array(quads * 12);
    const uv = new Float32Array(quads * 8);
    const col = new Float32Array(quads * 12);
    const idx = new Uint32Array(quads * 6);
    const c = new Color();
    let q = 0;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const x0 = SEA_EDGE + i * CELL, x1 = x0 + CELL;
        const z0 = -CITY_HALF + j * CELL, z1 = z0 + CELL;
        c.setHex(DISTRICTS[districtAt(x0 + CELL / 2, z0 + CELL / 2)].palette.ground);
        pos.set([x0, 0, z1, x1, 0, z1, x1, 0, z0, x0, 0, z0], q * 12);
        uv.set([x0 / 8, z1 / 8, x1 / 8, z1 / 8, x1 / 8, z0 / 8, x0 / 8, z0 / 8], q * 8);
        for (let k = 0; k < 4; k++) {
          nor[q * 12 + k * 3 + 1] = 1;
          col[q * 12 + k * 3] = c.r;
          col[q * 12 + k * 3 + 1] = c.g;
          col[q * 12 + k * 3 + 2] = c.b;
        }
        const v = q * 4;
        idx.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6);
        q++;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setIndex(new BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const ground = new Mesh(g, M.plain);
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false;
    scene.add(ground);

    // Countryside beyond the city edge (below the city ground so it never z-fights).
    const land = new Mesh(new PlaneGeometry(6000, 6000), toon(0x8fb85a));
    land.rotation.x = -Math.PI / 2;
    land.position.set(SEA_EDGE + 3000, -0.6, 0);
    land.updateMatrix();
    land.matrixAutoUpdate = false;
    scene.add(land);

    // Sea + sea floor.
    const sea = new Mesh(new PlaneGeometry(6000, 6000), toon(0x2e7fc8, { transparent: true, opacity: 0.88 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(SEA_EDGE - 3000, SEA_LEVEL, 0);
    sea.renderOrder = 2;
    sea.updateMatrix();
    sea.matrixAutoUpdate = false;
    scene.add(sea);
    const floor = new Mesh(new PlaneGeometry(1200, 6000), toon(0x2a5a7a));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(SEA_EDGE - 600, SEA_FLOOR, 0);
    floor.updateMatrix();
    floor.matrixAutoUpdate = false;
    scene.add(floor);

    // Horizon hills (baked haze colour, no fog so they stay as a silhouette).
    const hills = new PartBuilder();
    const rng = makeRng(9);
    for (let k = 0; k < 46; k++) {
      const a = -Math.PI * 0.42 + (k / 45) * Math.PI * 0.84; // north -> east -> south arc
      const r = rng.range(1500, 1900);
      const h = rng.range(90, 260);
      const shade = rng.range(0, 1);
      c.setHex(0x86a9c6).lerp(new Color(0x9fbcd2), shade);
      hills.add(new ConeGeometry(rng.range(220, 420), h, 7), c.getHex(), { x: Math.cos(a) * r, y: h / 2 - 2, z: Math.sin(a) * r, ry: rng.range(0, 6) });
    }
    const hillMat = new MeshBasicMaterial({ vertexColors: true, fog: false });
    const hillMesh = new Mesh(hills.build(), hillMat);
    hillMesh.matrixAutoUpdate = false;
    scene.add(hillMesh);

    // Sky dome with a vertical gradient (vertex colours).
    const sky = new SphereGeometry(2400, 24, 12);
    const sp = sky.attributes.position;
    const sc = new Float32Array(sp.count * 3);
    const top = new Color(SKY_TOP), hor = new Color(SKY_HORIZON);
    for (let i = 0; i < sp.count; i++) {
      const t = Math.max(0, Math.min(1, sp.getY(i) / 1200));
      c.copy(hor).lerp(top, Math.pow(t, 0.7));
      sc[i * 3] = c.r;
      sc[i * 3 + 1] = c.g;
      sc[i * 3 + 2] = c.b;
    }
    sky.setAttribute('color', new BufferAttribute(sc, 3));
    const skyMesh = (this.sky = new Mesh(sky, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false })));
    skyMesh.renderOrder = -1;
    skyMesh.frustumCulled = false;
    scene.add(skyMesh);
  }

  // ------------------------------------------------------------------ building
  /** Build chunk meshes for up to `budgetMs`. Returns true when everything is built. */
  buildStep(budgetMs = 4, nearX = this.spawn.x, nearZ = this.spawn.z) {
    if (!this._jobs) this._jobs = this.builder.jobs(nearX, nearZ);
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs) {
      const r = this._jobs.next();
      if (r.done) {
        this.built = true;
        return true;
      }
      this.scene.add(r.value.group);
    }
    return false;
  }

  get buildProgress() {
    let n = 0;
    for (const c of this.chunks) if (c.built) n++;
    return n / this.chunks.length;
  }

  /** Make everything visible (used before shader compilation / warm-up). */
  showAll() {
    for (const c of this.chunks) {
      if (!c.group) continue;
      c.group.visible = true;
      c.detail.visible = true;
    }
  }

  // ------------------------------------------------------------------ per frame
  setTier(tier) {
    this.drawDist = tier.drawDistance;
    this.detailDist = tier.name === 'low' ? 170 : tier.name === 'medium' ? 220 : 280;
    this.scene.fog.near = tier.drawDistance * 0.5;
    this.scene.fog.far = tier.drawDistance;
    this.fogFar = tier.drawDistance;
    this.tier = tier;
    this.giantK = -1;
    this.setGiant(0);
    this.weather.setTier(tier.name);
  }

  /** A titan (0 .. 1 of full size) sees further, and his shadow needs a bigger map. */
  setGiant(k) {
    if (k === this.giantK || (Math.abs(k - this.giantK) < 0.02 && k > 0 && k < 1)) return;
    this.giantK = k;
    this.fogFar = this.drawDist = this.tier.drawDistance * (1 + k * 0.6);
    this.scene.fog.near = this.fogFar * 0.5;
    this.scene.fog.far = this.fogFar;
    const c = this.sun.shadow.camera, r = 45 + 60 * k;
    c.left = c.bottom = -r;
    c.right = c.top = r;
    c.far = 260 + 160 * k;
    c.updateProjectionMatrix();
    this.sunOff = 110 + 90 * k;
  }

  /** Visibility + LOD by distance from the camera (XZ distance to each chunk square). */
  stream(camPos) {
    if (!this.built) this.buildStep(3, camPos.x, camPos.z);
    const h = CHUNK_SIZE / 2;
    const dd = this.dayNight?.well > 0.98 ? 40 : this.drawDist + 40; // in STARWELL nothing past its edge can be seen
    const ld = this.detailDist;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (!c.group) continue;
      if (c.index < 0) {
        c.group.visible = true;
        continue;
      }
      let dx = Math.abs(camPos.x - c.center.x) - h;
      let dz = Math.abs(camPos.z - c.center.z) - h;
      if (dx < 0) dx = 0;
      if (dz < 0) dz = 0;
      const d = Math.sqrt(dx * dx + dz * dz);
      c.group.visible = d < dd;
      c.detail.visible = d < ld;
      // Only chunks touching the sun's small shadow area need to cast shadows.
      let sx = Math.abs(this.sun.target.position.x - c.center.x) - h;
      let sz = Math.abs(this.sun.target.position.z - c.center.z) - h;
      const near = (sx < 0 ? 0 : sx) < 70 && (sz < 0 ? 0 : sz) < 70;
      if (near !== c.castersOn) {
        c.castersOn = near;
        for (let k = 0; k < c.casters.length; k++) c.casters[k].castShadow = near;
      }
    }
    this.sky.position.set(camPos.x, 0, camPos.z);
  }

  /** dt: how much time passes for the city (0 while Eclipse has frozen it, negative while he rewinds). */
  update(dt) {
    this.time += dt;
    const a = this.landmarks.animated;
    for (let i = 0; i < a.length; i++) a[i].update(a[i].obj, this.time);
    const b = this.builder.animated;
    if (b) for (let i = 0; i < b.length; i++) if (b[i].obj.parent?.visible) b[i].update(b[i].obj, this.time);
    const on = Math.max(0, dt);
    if (this._wilted.length) this._updateWilt(on);
    this.dayNight.update(dt * this.lapse);
    this.weather.update(on);
    this.skyTraffic.update(dt);
    this.train.update(on);
  }

  /**
   * Owais' MEGA BREATH: trees and bushes in the cone (x, z, along dx, dz) droop and turn
   * brown, then grow back after a while. Edits the chunk's baked prop mesh in place.
   */
  wilt(x, z, dx, dz, range, cosHalf = 0.5) {
    const chunks = this.chunks;
    const r2 = range * range;
    for (let ci = 0; ci < chunks.length; ci++) {
      const c = chunks[ci];
      if (!c.built || !c.plantMeshes) continue;
      for (let mi = 0; mi < c.plantMeshes.length; mi++) {
        const m = c.plantMeshes[mi];
        const P = m.geometry.userData.plants;
        let changed = false;
        for (let i = 0; i < P.length; i += 5) {
          const ox = P[i] - x, oz = P[i + 1] - z;
          const d2 = ox * ox + oz * oz;
          if (d2 > r2 || d2 < 0.01) continue;
          const d = Math.sqrt(d2);
          if ((ox * dx + oz * dz) / d < cosHalf) continue;
          if (this._wiltKey.has(m.id * 65536 + i)) continue;
          this._wiltOne(m, P, i, ox / d, oz / d);
          changed = true;
        }
        if (changed) {
          m.geometry.attributes.position.needsUpdate = true;
          m.geometry.attributes.color.needsUpdate = true;
        }
      }
    }
  }

  _wiltOne(m, P, i, nx, nz) {
    const g = m.geometry;
    const pos = g.attributes.position.array, col = g.attributes.color.array;
    const by = P[i + 2], v0 = P[i + 3], n = P[i + 4];
    const o0 = v0 * 3, o1 = (v0 + n) * 3;
    // remember the healthy plant so it can grow back (allocates only when something wilts)
    const rec = { m, key: m.id * 65536 + i, o0, pos: pos.slice(o0, o1), col: col.slice(o0, o1), t: 14 + Math.random() * 4 };
    for (let o = o0; o < o1; o += 3) {
      const h = pos[o + 1] - by;
      pos[o + 1] = by + h * 0.72; // droop
      pos[o] += h * 0.12 * nx; // lean away from the breath
      pos[o + 2] += h * 0.12 * nz;
      const r = col[o], gg = col[o + 1], b = col[o + 2];
      const lum = (r + gg + b) / 3;
      col[o] = r * 0.35 + lum * 0.55 + 0.12; // sickly brown
      col[o + 1] = gg * 0.3 + lum * 0.42 + 0.05;
      col[o + 2] = b * 0.25 + lum * 0.2;
    }
    this._wilted.push(rec);
    this._wiltKey.add(rec.key);
  }

  _updateWilt(dt) {
    const W = this._wilted;
    for (let i = W.length - 1; i >= 0; i--) {
      const w = W[i];
      w.t -= dt;
      if (w.t > 2) continue;
      // grow back over the last 2 seconds
      const g = w.m.geometry;
      const pos = g.attributes.position.array, col = g.attributes.color.array;
      const k = w.t <= 0 ? 1 : Math.min(1, dt * 3);
      for (let j = 0; j < w.pos.length; j++) {
        pos[w.o0 + j] += (w.pos[j] - pos[w.o0 + j]) * k;
        col[w.o0 + j] += (w.col[j] - col[w.o0 + j]) * k;
      }
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
      if (w.t <= 0) {
        this._wiltKey.delete(w.key);
        W[i] = W[W.length - 1];
        W.pop();
      }
    }
  }

  /** Point the sun's small shadow map at the area around (x, y, z). */
  aimSun(x, y, z) {
    this.sun.target.position.set(x, y, z);
    const d = this.dayNight?.sunDir;
    if (d) { const o = this.sunOff || 110; this.sun.position.set(x + d.x * o, y + d.y * o, z + d.z * o); }
    else this.sun.position.set(x + 45, y + 90, z + 30);
  }

  entityCount() {
    return 1;
  }
}
