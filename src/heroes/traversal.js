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
  // straight up buildings)
  eclipse: { label: 'Fastest flyer', runSpeed: 10, flySpeed: 58, flyAccel: 85, flyClimb: 24, superRun: 4.6, superFly: 1.7, superWall: 30 },
};
export const TRAVERSAL_ORDER = Object.keys(TRAVERSAL);
