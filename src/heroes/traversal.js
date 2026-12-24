// Traversal profiles: movement parameters for CharacterController. Each hero (stage 6)
// picks one and may tweak it; the test hero can switch between them (debug overlay
// button, or ?trav=<name>) so every traversal style can be tried in the city.
export const TRAVERSAL = {
  // Owais, Timepuh: quick and agile with a double jump, run up walls
  agile: { label: 'Agile runner', runSpeed: 10, maxJumps: 2, wallRunSpeed: 11 },
  // Glizzy Gobbler: bouncy springy jumps (hold JUMP to keep bouncing higher)
  springy: { label: 'Springy jumper', runSpeed: 9, jumpSpeed: 13.5, springy: true, bounceGain: 0.25, maxBounces: 3, wallRunSpeed: 9 },
  // Ghallungswagiligi, Curry Muncher: fast runners
  sprinter: { label: 'Fast runner', runSpeed: 13, accel: 85, decel: 60, maxJumps: 1, jumpSpeed: 12, wallRunSpeed: 13 },
  // The Kid, Vexmor: free flight
  flyer: { label: 'Flyer', runSpeed: 8.5, flySpeed: 30, flyAccel: 45, flyClimb: 14 },
  // Helion: fast flight with a light trail
  fastFlyer: { label: 'Fast flyer', runSpeed: 9, flySpeed: 42, flyAccel: 60, flyClimb: 17 },
  // Eclipse: unlimited flight, faster than everyone, and SUPER SPEED (keep the stick pushed
  // all the way: running builds up to superRun times, flying to superFly times, and he runs
  // straight up buildings and across the sea)
  eclipse: { label: 'Fastest flyer', runSpeed: 10, flySpeed: 58, flyAccel: 85, flyClimb: 24, superRun: 12, superFly: 3, superWall: 50 },
};
export const TRAVERSAL_ORDER = Object.keys(TRAVERSAL);

/**
 * Super speed's lightning: jagged gold and purple bolts left along the path behind him.
 * st keeps the last point ({ bx, by, bz, bn }); called every step, on every player's screen.
 */
export function boltTrail(fx, c, st) {
  const p = c.pos;
  if (c.speed < 30) {
    st.bn = 0;
    return;
  }
  if (!st.bn) {
    st.bn = 1;
    st.bx = p.x; st.by = p.y + 1; st.bz = p.z;
    return;
  }
  const dx = p.x - st.bx, dz = p.z - st.bz, d2 = dx * dx + dz * dz;
  const gap = Math.max(2.5, c.speed * 0.045);
  if (d2 < gap * gap) return;
  if (d2 > 900) { // warped
    st.bn = 0;
    return;
  }
  const j = 2.4, y = p.y + 0.4 + Math.random() * 1.3;
  const x = p.x + (Math.random() - 0.5) * j, z = p.z + (Math.random() - 0.5) * j;
  const snd = fx.sound;
  fx.sound = false;
  fx.beam(st.bx, st.by, st.bz, x, y, z, 0.07, st.bn & 1 ? 0xffc533 : 0x8a3cff, 0.32, 3);
  // and a spark crackling off his body
  const a = Math.random() * 6.283, h = p.y + 0.3 + Math.random() * 1.5;
  fx.beam(p.x + Math.cos(a) * 0.35, h, p.z + Math.sin(a) * 0.35, p.x + Math.cos(a + 0.5) * 1.3 + dx * 0.2, h + (Math.random() - 0.4) * 1.1, p.z + Math.sin(a + 0.5) * 1.3 + dz * 0.2, 0.045, st.bn & 1 ? 0xffffff : 0xffc533, 0.12, 3);
  fx.sound = snd;
  st.bn++;
  st.bx = x; st.by = y; st.bz = z;
}
