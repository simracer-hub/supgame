// Short names for the primitives heroes are built from (all consumed by PartBuilder).
import {
  BoxGeometry, SphereGeometry, CylinderGeometry, CapsuleGeometry, TorusGeometry, ConeGeometry,
  IcosahedronGeometry, OctahedronGeometry, TetrahedronGeometry,
} from 'three';

export const box = (w, h, d) => new BoxGeometry(w, h, d);
export const sph = (r, w = 14, h = 10) => new SphereGeometry(r, w, h);
/** Half sphere (dome up). */
export const dome = (r, w = 14, h = 6) => new SphereGeometry(r, w, h, 0, Math.PI * 2, 0, Math.PI / 2);
export const cyl = (rt, rb, h, seg = 12) => new CylinderGeometry(rt, rb, h, seg);
export const cap = (r, len, seg = 10) => new CapsuleGeometry(r, len, 4, seg);
export const tor = (r, t, rs = 8, ts = 24) => new TorusGeometry(r, t, rs, ts);
export const cone = (r, h, seg = 10) => new ConeGeometry(r, h, seg);
export const ico = (r, d = 0) => new IcosahedronGeometry(r, d);
export const oct = (r) => new OctahedronGeometry(r, 0);
export const tet = (r) => new TetrahedronGeometry(r, 0);

/**
 * Standard humanoid limbs. Bone-local, hanging down from the pivot.
 * arm(rb, len, r, color, handColor, handR) / leg(rb, len, r, color, shoeColor, shoe)
 */
export function arms(rb, len, r, color, hand, handR = r * 1.35, upper = null) {
  rb.pair('armR', 'armL', cap(r, len - r * 2), color, { y: -len / 2 });
  if (upper !== null) rb.pair('armR', 'armL', cap(r * 1.12, len * 0.38), upper, { y: -len * 0.27 });
  rb.pair('armR', 'armL', sph(handR, 10, 8), hand, { y: -len + 0.02 });
}

export function legs(rb, len, r, color, shoe, shoeW = 0.2, shoeL = 0.34, shoeH = 0.15) {
  rb.pair('legR', 'legL', cap(r, len - r * 2 - shoeH * 0.5), color, { y: -len / 2 + shoeH * 0.3 });
  rb.pair('legR', 'legL', box(shoeW, shoeH, shoeL), shoe, { y: -len + shoeH / 2, z: -0.05 });
}
