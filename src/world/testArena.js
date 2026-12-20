// Stage 3 flat test area: platforms, steps, ramps, a tunnel, a tall tower and walls,
// to tune running, jumping and camera collision before the real city exists.
import {
  Scene, Color, Fog, HemisphereLight, DirectionalLight, Mesh, PlaneGeometry, BoxGeometry,
  InstancedMesh, Object3D, CylinderGeometry, TorusGeometry, Group, BufferGeometry, Float32BufferAttribute,
} from 'three';
import { toon, glow, outline } from '../renderer/materials.js';
import { groundTexture, windowTexture } from '../renderer/textures.js';
import { StaticWorld, FLAG_SOLID, FLAG_CLIMBABLE, RAMP_PX, RAMP_NZ, RAMP_PZ } from '../physics/staticCollide.js';

/** Wedge geometry for ramps: rises along +X within a unit box (0..1). */
function wedgeGeometry() {
  // 6 vertices: bottom quad + top edge at x=1
  const p = [
    0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, // bottom (y=0)
    1, 1, 0, 1, 1, 1, // top edge at x=1
  ];
  // (vertices pushed a, c, b so faces wind counter-clockwise when seen from outside)
  const tri = (a, b, c, out) => out.push(...p.slice(a * 3, a * 3 + 3), ...p.slice(c * 3, c * 3 + 3), ...p.slice(b * 3, b * 3 + 3));
  const pos = [];
  tri(0, 2, 1, pos); tri(0, 3, 2, pos); // bottom
  tri(0, 4, 5, pos); tri(0, 5, 3, pos); // slope
  tri(1, 2, 5, pos); tri(1, 5, 4, pos); // back wall x=1
  tri(0, 1, 4, pos); // side z=0
  tri(3, 5, 2, pos); // side z=1
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.translate(-0.5, 0, -0.5);
  return g;
}

export function buildTestArena() {
  const scene = new Scene();
  scene.background = new Color(0x8fc7ff);
  scene.fog = new Fog(0x9fd0ff, 90, 420);
  const world = new StaticWorld(2048, 16);

  scene.add(new HemisphereLight(0xdfefff, 0x4a4060, 1.3));
  const sun = new DirectionalLight(0xfff2d6, 2.2);
  sun.position.set(30, 60, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -30;
  sc.right = sc.top = 30;
  sc.near = 1;
  sc.far = 200;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  const gtex = groundTexture().clone();
  gtex.needsUpdate = true;
  gtex.repeat.set(100, 100);
  const ground = new Mesh(new PlaneGeometry(400, 400), toon(0xbfe3a0, { map: gtex }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- boxes: one instanced mesh + shared outline ----
  const boxes = [];
  const B = (x, y, z, w, h, d, color, flags = FLAG_SOLID | FLAG_CLIMBABLE) => {
    boxes.push({ x, y, z, w, h, d, color });
    world.addBox(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, flags);
  };
  // steps
  for (let i = 0; i < 6; i++) B(-10, 0, -10 - i * 1.6, 6, 0.4 * (i + 1), 1.6, 0xf2c14e);
  // platform staircase
  B(8, 0, -12, 4, 1.5, 4, 0xf78154);
  B(13, 0, -16, 4, 3, 4, 0xf78154);
  B(18, 0, -20, 4, 4.5, 4, 0xf78154);
  B(23, 0, -24, 4, 6, 4, 0xf78154);
  B(28, 0, -28, 6, 7.5, 6, 0xe15554);
  // tunnel: two walls + roof with a low ceiling
  B(-24, 0, 6, 1.2, 3.2, 16, 0x4d9de0);
  B(-18, 0, 6, 1.2, 3.2, 16, 0x4d9de0);
  B(-21, 3.2, 6, 7.2, 1.2, 16, 0x3a7cc0);
  // tall tower (camera collision test) with a window texture
  B(0, 0, 30, 12, 45, 12, 0xe8e8e8);
  // pillars
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) B(20 + i * 4, 0, 12 + j * 5, 1.4, 5, 1.4, 0xb084cc);
  // walls / maze
  B(-30, 0, -30, 20, 4, 1.2, 0x7bc950);
  B(-40, 0, -22, 1.2, 4, 16, 0x7bc950);
  B(-26, 0, -18, 1.2, 4, 10, 0x7bc950);
  // high ledge reached via ramp
  B(40, 0, -2, 10, 5, 10, 0x3bb273);
  // boundary walls (low)
  B(0, 0, -100, 200, 2, 2, 0x666677);
  B(0, 0, 100, 200, 2, 2, 0x666677);
  B(-100, 0, 0, 2, 2, 200, 0x666677);
  B(100, 0, 0, 2, 2, 200, 0x666677);

  const boxGeo = new BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const boxMat = toon(0xffffff, { instanced: true });
  const inst = new InstancedMesh(boxGeo, boxMat, boxes.length);
  const instO = new InstancedMesh(boxGeo, outline(0.06, 0x111018, 0.5, true), boxes.length);
  instO.instanceMatrix = inst.instanceMatrix;
  const d = new Object3D();
  const c = new Color();
  boxes.forEach((b, i) => {
    d.position.set(b.x, b.y, b.z);
    d.scale.set(b.w, b.h, b.d);
    d.updateMatrix();
    inst.setMatrixAt(i, d.matrix);
    inst.setColorAt(i, c.setHex(b.color));
  });
  inst.castShadow = inst.receiveShadow = true;
  inst.computeBoundingSphere();
  instO.computeBoundingSphere();
  scene.add(inst, instO);

  // Tower facade with windows (one extra mesh, purely visual).
  const facade = new Mesh(new BoxGeometry(12.05, 45, 12.05), toon(0xdde6f0, { map: windowTexture() }));
  facade.material.map.repeat.set(3, 11);
  facade.position.set(0, 22.5, 30);
  scene.add(facade);

  // ---- ramps ----
  const wedge = wedgeGeometry();
  const rampMat = toon(0xf4a259);
  const R = (cx, cz, w, h, d, dir, rotY) => {
    const m = new Mesh(wedge, rampMat);
    m.scale.set(w, h, d);
    m.rotation.y = rotY;
    m.position.set(cx, 0, cz);
    m.castShadow = m.receiveShadow = true;
    const o = new Mesh(wedge, outline(0.06, 0x111018, 0.5));
    m.add(o);
    scene.add(m);
    // collision bounds use the rotated footprint
    const sx = rotY === 0 || Math.abs(rotY) === Math.PI ? w : d;
    const sz = rotY === 0 || Math.abs(rotY) === Math.PI ? d : w;
    world.addRamp(cx - sx / 2, 0, cz - sz / 2, cx + sx / 2, h, cz + sz / 2, dir);
  };
  R(30, -2, 10, 5, 6, RAMP_PX, 0); // up to the high ledge (rises towards +x)
  R(-2, 8, 12, 2.5, 5, RAMP_NZ, Math.PI / 2); // skate-style ramp rising towards -z
  R(-2, -4, 12, 2.5, 5, RAMP_PZ, -Math.PI / 2); // facing ramp rising towards +z

  // ---- training dummies (lock-on targets) ----
  const dummies = [];
  const dGeo = new CylinderGeometry(0.55, 0.65, 2.0, 14);
  const dHead = new CylinderGeometry(0.45, 0.45, 0.5, 14);
  for (let i = 0; i < 4; i++) {
    const g = new Group();
    const body = new Mesh(dGeo, toon(i % 2 ? 0xe8323c : 0xfff8e6));
    body.position.y = 1;
    body.add(new Mesh(dGeo, outline(0.04)));
    const h = new Mesh(dHead, toon(0xe8323c));
    h.position.y = 2.3;
    h.add(new Mesh(dHead, outline(0.04)));
    g.add(body, h);
    body.castShadow = true;
    g.position.set(-8 + i * 5, 0, 16);
    scene.add(g);
    world.addBox(g.position.x - 0.6, 0, g.position.z - 0.6, g.position.x + 0.6, 2.6, g.position.z + 0.6, FLAG_SOLID);
    dummies.push({ position: g.position, lockHeight: 1.4, object: g });
  }

  // Lock-on reticle (glowing ring that faces the camera).
  const reticle = new Mesh(new TorusGeometry(0.9, 0.08, 6, 28), glow(0xff3355, 3));
  reticle.visible = false;
  scene.add(reticle);

  return { scene, world, sun, dummies, reticle, spawn: { x: 8, y: 0, z: 4, heading: 0 } };
}
