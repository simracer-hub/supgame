// Enemy types. All original street-level troublemakers of Novaport; knocked out, never killed.
// ai: melee | ranged | brute | sniper | drone | thrower | pounce
// head/torso/weapon pick crowd parts; pal = [primary, secondary, skin] colour choices.
const SKINS = [0xf1c7a0, 0xd9a27a, 0xb57c55, 0x8d5a3b, 0x6b4128, 0xf5d6b8];

export const KINDS = {
  grunt: {
    name: 'Grunt', ai: 'melee', hp: 60, speed: 4.4, scale: 1, weight: 1, head: 'headBeanie', weapon: 'bat',
    dmg: 7, reach: 1.9, windup: 0.55, cool: [1.2, 2.2], sight: 24,
    prim: [0x3a4a6b, 0x6b3a3a, 0x3d5c3a, 0x555555, 0x7a5a2a], sec: [0x2a2a33, 0x3b3b55, 0x2d3d2d, 0x8a2a2a], skin: SKINS,
  },
  gunner: {
    name: 'Gunner', ai: 'ranged', hp: 50, speed: 3.8, scale: 1, weight: 1, head: 'headShades', weapon: 'blaster',
    dmg: 4, range: [9, 19], shots: 3, windup: 0.65, cool: [2.2, 3.4], shotSpeed: 26, sight: 30, shotHex: 0xff6a2a,
    prim: [0x2a2a2a, 0x4a1f5c, 0x1f3f5c, 0x5c1f1f], sec: [0x1a1a22, 0x33334a], skin: SKINS,
  },
  brute: {
    name: 'Brute', ai: 'brute', hp: 220, speed: 2.8, scale: 1.42, weight: 3, head: 'headRiot', weapon: null, left: 'shield',
    dmg: 12, chargeDmg: 16, reach: 2.4, windup: 0.75, cool: [2, 3], sight: 24, guard: true,
    prim: [0xe0a020, 0xc03030, 0x3070c0], sec: [0x2a2a33], skin: SKINS,
  },
  drone: {
    name: 'Drone', ai: 'drone', hp: 35, speed: 7, scale: 1, weight: 0.6, flying: true,
    dmg: 3, range: [7, 13], shots: 2, windup: 0.5, cool: [1.8, 2.8], shotSpeed: 22, sight: 34, shotHex: 0xff3b2a,
    prim: [0xd8dde6, 0x3a3f4a, 0xe8c33a], sec: [0x222222], skin: [0xffffff],
  },
  sniper: {
    name: 'Sniper', ai: 'sniper', hp: 45, speed: 0, scale: 1, weight: 1, head: 'headHood', weapon: 'rifle',
    dmg: 14, range: [0, 95], windup: 1.7, cool: [3.2, 4.4], sight: 95,
    prim: [0x2e3a2e, 0x3a3a44, 0x4a3a2a], sec: [0x22261f], skin: SKINS,
  },
  smuggler: {
    name: 'Dock Smuggler', ai: 'thrower', hp: 65, speed: 4, scale: 1.05, weight: 1.1, head: 'headCap', weapon: null, carry: 'crate',
    dmg: 8, range: [6, 16], windup: 0.7, cool: [2.2, 3.2], sight: 26,
    prim: [0x2f5d7c, 0x6e7f2a, 0x8a5a2a], sec: [0x1f2f3f, 0xb04030], skin: SKINS,
  },
  mugger: {
    name: 'Mugger', ai: 'melee', hp: 40, speed: 5.8, scale: 0.95, weight: 0.9, head: 'headBandana', weapon: null,
    dmg: 5, reach: 1.7, windup: 0.4, cool: [0.9, 1.6], sight: 22, flee: 0.3,
    prim: [0x2a2a2a, 0x4a4a52, 0x5a2a2a], sec: [0xc02a2a, 0x2a5ac0, 0x111111], skin: SKINS,
  },
  biker: {
    name: 'Biker', ai: 'melee', hp: 75, speed: 4.9, scale: 1.08, weight: 1.2, head: 'headBike', weapon: 'wrench',
    dmg: 8, reach: 2, windup: 0.5, cool: [1.1, 2], sight: 26,
    prim: [0x2a2420, 0x3a2a22], sec: [0x2a2a40, 0x1a1a1a], skin: SKINS,
  },
  robot: {
    name: 'Factory Bot', ai: 'melee', hp: 90, speed: 3.4, scale: 1.1, weight: 1.6, head: 'headRobot', torso: 'robotTorso', weapon: null,
    dmg: 10, reach: 2.1, windup: 0.65, cool: [1.4, 2.2], sight: 24,
    prim: [0xe0b020, 0xd06020, 0x9aa0aa], sec: [0x5c6370], skin: [0x8c919c],
  },
  monster: {
    name: 'Park Monster', ai: 'pounce', hp: 110, speed: 4.6, scale: 1.25, weight: 1.6, head: 'headMonster', torso: 'monsterTorso', weapon: null,
    dmg: 12, reach: 2.2, windup: 0.6, cool: [1.6, 2.6], sight: 24,
    prim: [0xf2e6a0, 0xffd0e0], sec: [0x8a3ad8, 0xff7a2a], skin: [0x5cc04a, 0x4aa8c0, 0xb05cd0],
  },
  guard: {
    name: 'Fortress Guard', ai: 'ranged', hp: 80, speed: 3.6, scale: 1.08, weight: 1.3, head: 'headGuard', weapon: 'blaster',
    dmg: 5, range: [8, 18], shots: 3, windup: 0.6, cool: [1.8, 2.8], shotSpeed: 30, sight: 32, shotHex: 0xff3df0,
    prim: [0x3a1f5c], sec: [0x1a1a2a], skin: SKINS,
  },
  // specialists: they turn up as the threat rises and change how a fight plays
  // (new kinds go at the end: multiplayer sends the position in this list)
  medic: {
    name: 'Medic', ai: 'medic', hp: 55, speed: 4.6, scale: 1, weight: 0.9, head: 'headMedic', weapon: 'medkit',
    dmg: 0, range: [10, 18], windup: 0.6, cool: [1.2, 1.8], sight: 26, heal: 16,
    prim: [0xf4f1ea], sec: [0x3bb273, 0x2f9e8f], skin: SKINS,
  },
  bomber: {
    name: 'Bomber', ai: 'bomber', hp: 45, speed: 5.4, scale: 1, weight: 0.9, head: 'headBike', weapon: null, carry: 'bomb',
    dmg: 20, reach: 3.2, windup: 0.85, cool: [1, 1], sight: 26, blast: 4.6,
    prim: [0xe06020, 0xc0392b], sec: [0x2a2a33], skin: SKINS,
  },
  ninja: {
    name: 'Shadow', ai: 'melee', hp: 70, speed: 6.6, scale: 0.98, weight: 0.8, head: 'headHood', weapon: 'blade', evade: 0.45,
    dmg: 9, reach: 1.9, windup: 0.38, cool: [1, 1.7], sight: 28,
    prim: [0x1c1a2a, 0x2a1230], sec: [0x15141a], skin: SKINS,
  },
  captain: {
    name: 'Captain', ai: 'ranged', hp: 130, speed: 3.6, scale: 1.12, weight: 1.6, head: 'headCaptain', weapon: 'blaster', rally: true,
    dmg: 5, range: [8, 17], shots: 4, windup: 0.6, cool: [2, 3], shotSpeed: 27, sight: 30, shotHex: 0xffd23f,
    prim: [0x7a1f2a, 0x1f3f6c], sec: [0x1a1a22], skin: SKINS,
  },
};

/** Elite versions of any enemy: tougher, worth more, and each with a trick. (index 0 = none, 7 at most) */
export const ELITES = [
  null,
  { id: 'tough', name: 'TOUGH', hex: 0xff9a2a, hp: 2.6, dmg: 1.35, speed: 0.95 },
  { id: 'swift', name: 'SWIFT', hex: 0x4dfcff, hp: 1.6, dmg: 1.1, speed: 1.5 },
  { id: 'shock', name: 'SHOCK', hex: 0xfff04a, hp: 1.9, dmg: 1.1, speed: 1 },
  { id: 'toxic', name: 'TOXIC', hex: 0x8cff3a, hp: 1.9, dmg: 1.1, speed: 1.05 },
  { id: 'boom', name: 'BOOM', hex: 0xff4a3a, hp: 1.7, dmg: 1.15, speed: 1.1 },
];

/** Group recipes per district enemy table entry: who usually turns up together. */
export const GROUPS = {
  grunt: ['grunt', 'grunt', 'grunt', 'gunner'],
  gunner: ['gunner', 'gunner', 'grunt'],
  brute: ['brute', 'grunt', 'grunt'],
  drone: ['drone', 'drone', 'drone'],
  sniper: ['sniper'],
  smuggler: ['smuggler', 'smuggler', 'grunt'],
  mugger: ['mugger', 'mugger'],
  biker: ['biker', 'biker', 'biker'],
  robot: ['robot', 'robot', 'robot'],
  monster: ['monster', 'monster'],
  guard: ['guard', 'guard', 'guard'],
  medic: ['medic', 'grunt', 'grunt', 'gunner'],
  bomber: ['bomber', 'bomber', 'grunt'],
  ninja: ['ninja', 'ninja'],
  captain: ['captain', 'grunt', 'grunt', 'gunner'],
};
