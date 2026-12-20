// Stage 1 test scene: proves the loop, interpolation, toon look, outlines, instancing,
// bloom and shadows all work together. Replaced by the real city in stage 4.
import {
  Scene, Color, Fog, PerspectiveCamera, HemisphereLight, DirectionalLight, Mesh, PlaneGeometry,
  BoxGeometry, CapsuleGeometry, SphereGeometry, InstancedMesh, Object3D, Group, Vector3, IcosahedronGeometry,
} from 'three';
import { toon, glow, outline } from '../renderer/materials.js';
import { windowTexture, windowLitTexture, groundTexture } from '../renderer/textures.js';
import { makeRng, TAU } from '../core/math.js';

export function buildTestScene() {
  const scene = new Scene();
  scene.background = new Color(0x8fc7ff);
  scene.fog = new Fog(0x9fd0ff, 120, 520);

  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 900);
  camera.position.set(0, 60, 140);

  // Lights: hemisphere for soft fill + one sun that casts the (single, small) shadow map.
  scene.add(new HemisphereLight(0xdfefff, 0x4a4060, 1.3));
  const sun = new DirectionalLight(0xfff2d6, 2.2);
  sun.position.set(60, 120, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -40;
  sc.right = sc.top = 40;
  sc.near = 1;
  sc.far = 300;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Ground
  const gtex = groundTexture();
  gtex.repeat.set(160, 160);
  const ground = new Mesh(new PlaneGeometry(1600, 1600), toon(0xffffff, { map: gtex }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Instanced "city" blocks: one draw call for buildings + one for their outlines.
  const rng = makeRng(1234);
  const COUNT = 520;
  const boxGeo = new BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const bmat = toon(0xffffff, { map: windowTexture(), emissiveMap: windowLitTexture(), emissive: 0x000000, instanced: true });
  const blocks = new InstancedMesh(boxGeo, bmat, COUNT);
  const outlines = new InstancedMesh(boxGeo, outline(0.12, 0x111018, 0.5, true), COUNT);
  outlines.instanceMatrix = blocks.instanceMatrix; // share transforms
  const dummy = new Object3D();
  const palette = [0xf2c14e, 0xf78154, 0x4d9de0, 0xe15554, 0x7bc950, 0xb084cc, 0xe8e8e8, 0x3bb273];
  const col = new Color();
  let n = 0;
  for (let gx = -12; gx <= 12 && n < COUNT; gx++) {
    for (let gz = -12; gz <= 12 && n < COUNT; gz++) {
      if (Math.abs(gx) < 2 && Math.abs(gz) < 2) continue; // open plaza in the middle
      if (rng.chance(0.18)) continue;
      const w = rng.range(8, 16);
      const d = rng.range(8, 16);
      const dist = Math.hypot(gx, gz);
      const h = rng.range(10, 30) + Math.max(0, 9 - dist) * rng.range(3, 9);
      dummy.position.set(gx * 26 + rng.range(-3, 3), 0, gz * 26 + rng.range(-3, 3));
      dummy.scale.set(w, h, d);
      dummy.rotation.y = 0;
      dummy.updateMatrix();
      blocks.setMatrixAt(n, dummy.matrix);
      blocks.setColorAt(n, col.setHex(rng.pick(palette)));
      n++;
    }
  }
  blocks.count = outlines.count = n;
  blocks.castShadow = true;
  blocks.receiveShadow = true;
  blocks.computeBoundingSphere();
  outlines.computeBoundingSphere();
  scene.add(blocks, outlines);

  // Placeholder hero: capsule + head with outlines, and a glowing orb for bloom.
  const hero = new Group();
  const bodyGeo = new CapsuleGeometry(0.55, 1.0, 4, 12);
  const headGeo = new SphereGeometry(0.42, 16, 12);
  const body = new Mesh(bodyGeo, toon(0xe8323c));
  body.position.y = 1.05;
  const head = new Mesh(headGeo, toon(0xffd23f));
  head.position.y = 2.1;
  const bodyO = new Mesh(bodyGeo, outline(0.05));
  bodyO.position.copy(body.position);
  const headO = new Mesh(headGeo, outline(0.05));
  headO.position.copy(head.position);
  body.castShadow = head.castShadow = true;
  hero.add(body, head, bodyO, headO);
  const orb = new Mesh(new IcosahedronGeometry(0.22, 1), glow(0xffb020, 4));
  hero.add(orb);
  hero.scale.setScalar(2.2);
  scene.add(hero);

  // Floating glowing gems around the plaza (instanced, bloom test).
  const GEMS = 24;
  const gems = new InstancedMesh(new IcosahedronGeometry(0.9, 0), glow(0x9a6bff, 3, { instanced: true }), GEMS);
  scene.add(gems);

  // Simulation state (fixed-step) with previous values for interpolation.
  const state = { t: 0, angle: 0, prevAngle: 0, gemT: 0, prevGemT: 0 };
  const heroPos = new Vector3();
  const heroPrev = new Vector3();
  const tmp = new Vector3();
  const RADIUS = 22;

  function heroAt(angle, out) {
    return out.set(Math.cos(angle) * RADIUS, 0, Math.sin(angle) * RADIUS);
  }

  function update(dt) {
    state.prevAngle = state.angle;
    state.prevGemT = state.gemT;
    state.t += dt;
    state.angle += dt * 0.45;
    state.gemT += dt;
  }

  function render(alpha, frameDt, camTime) {
    // Interpolate between the last two simulation states for silky motion at any frame rate.
    const a = state.prevAngle + (state.angle - state.prevAngle) * alpha;
    const gt = state.prevGemT + (state.gemT - state.prevGemT) * alpha;
    heroAt(a, heroPos);
    heroAt(a - 0.01, heroPrev);
    hero.position.copy(heroPos);
    hero.position.y = Math.abs(Math.sin(gt * 7)) * 0.35; // little running bounce
    tmp.subVectors(heroPos, heroPrev);
    hero.rotation.y = Math.atan2(tmp.x, tmp.z);
    orb.position.set(Math.cos(gt * 3) * 0.9, 1.4, Math.sin(gt * 3) * 0.9);

    for (let i = 0; i < GEMS; i++) {
      const ga = (i / GEMS) * TAU + gt * 0.2;
      dummy.position.set(Math.cos(ga) * 34, 6 + Math.sin(gt * 1.5 + i) * 1.5, Math.sin(ga) * 34);
      dummy.rotation.set(gt + i, gt * 0.7, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      gems.setMatrixAt(i, dummy.matrix);
    }
    gems.instanceMatrix.needsUpdate = true;

    // Slow cinematic orbit (the title screen fly-over prototype).
    const ct = camTime * 0.05;
    camera.position.set(Math.cos(ct) * 150, 70 + Math.sin(ct * 2) * 15, Math.sin(ct) * 150);
    camera.lookAt(0, 12, 0);

    // The shadow map follows the action so one small map is enough.
    sun.target.position.copy(hero.position);
    sun.position.set(hero.position.x + 60, 120, hero.position.z + 40);
  }

  return { scene, camera, sun, update, render, hero, entityCount: () => 1 + GEMS };
}
