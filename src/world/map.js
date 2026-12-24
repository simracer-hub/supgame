// Novaport City layout data. Pure data + small lookups, so districts are easy to
// extend. Coordinates: metres, X = east, Z = south (north is -Z, which is "up" on
// the map), Y = up. The city spans x,z in [-768, 768].
//
//            (north, -Z)
//      sea | Docks | Old Town |  Skyscraper Heights  | Industrial | Outskirts
//      sea | Docks | Old Town |      Downtown        | Industrial | Outskirts
//      sea | Docks | Old Town |   Novaport Park      | Industrial | Outskirts
//            (south, +Z)          Sky Fortress floats above the Heights

export const CITY_HALF = 768;
export const CHUNK_SIZE = 256;
export const CHUNKS = 6; // 6 x 6 chunks
export const BLOCK = 64; // road grid spacing
export const ROAD_W = 12;
export const SIDEWALK = 3;
export const SEA_EDGE = -608; // quay line: west of this is the sea
export const SEA_LEVEL = -1.6;
export const SEA_FLOOR = -7;

/**
 * District definitions. `palette.ground` colours the ground, `buildings` are tints
 * for facades, `style` picks the building generator, `music` is the music variation.
 */
export const DISTRICTS = {
  sea: {
    id: 'sea', name: 'Novaport Bay', palette: { ground: 0x2e6fb0, buildings: [], accent: 0x7fd3ff },
    music: 'docks', enemies: [],
  },
  docks: {
    id: 'docks', name: 'The Docks', palette: { ground: 0x8a8f99, buildings: [0x5d6d7e, 0x7b8a99, 0xa04030, 0x3f6e8c, 0xc98a3c], accent: 0xffb020 },
    music: 'docks', enemies: ['grunt', 'gunner', 'smuggler'], nightEnemies: ['smuggler', 'monster'],
  },
  oldtown: {
    id: 'oldtown', name: 'Old Town', palette: { ground: 0x9c8f86, buildings: [0xa0522d, 0xb5653a, 0x8b4c39, 0xc27a4f, 0x9e6b52, 0xd4a373], accent: 0x3bb273 },
    music: 'oldtown', enemies: ['grunt', 'mugger', 'gunner'], nightEnemies: ['mugger', 'monster'],
  },
  downtown: {
    id: 'downtown', name: 'Downtown', palette: { ground: 0x8d939c, buildings: [0xe8e8e8, 0xf2c14e, 0x4d9de0, 0xe15554, 0x7bc950, 0xb084cc, 0xf78154], accent: 0xffd23f },
    music: 'downtown', enemies: ['grunt', 'gunner', 'brute', 'drone'], nightEnemies: ['drone', 'gunner', 'monster'],
  },
  heights: {
    id: 'heights', name: 'Skyscraper Heights', palette: { ground: 0x7f8794, buildings: [0x5fa8d3, 0x3d7ab8, 0x88c5e8, 0x2b5a8c, 0xa9d6f5, 0x6b7fd6], accent: 0x63e6ff },
    music: 'heights', enemies: ['drone', 'sniper', 'gunner'], nightEnemies: ['drone', 'sniper'],
  },
  park: {
    id: 'park', name: 'Novaport Park', palette: { ground: 0x6dbf4b, buildings: [0xfff1c4, 0xe8323c, 0x2f6bff], accent: 0xff7ac8 },
    music: 'park', enemies: ['monster', 'grunt'], nightEnemies: ['monster'],
  },
  industrial: {
    id: 'industrial', name: 'Industrial Zone', palette: { ground: 0x6f6a62, buildings: [0x6b6259, 0x8a7f72, 0x5c6b5c, 0x7d5a4a, 0x4f5a66], accent: 0x9cff3b },
    music: 'industrial', enemies: ['grunt', 'brute', 'robot', 'gunner'], nightEnemies: ['robot', 'drone'],
  },
  outskirts: {
    id: 'outskirts', name: 'The Outskirts', palette: { ground: 0x9cbf5f, buildings: [0xd9c7a3, 0xb08968, 0xe9e2d0, 0x8b5e3c], accent: 0xffe66d },
    music: 'outskirts', enemies: ['grunt', 'biker', 'brute'], nightEnemies: ['biker', 'monster'],
  },
};

/** Which district is at (x, z)? Cheap enough to call every frame. */
export function districtAt(x, z) {
  if (x < SEA_EDGE) return 'sea';
  if (z < -224 && x > -320 && x < 320) return 'heights';
  if (z > 224 && x > -320 && x < 320) return 'park';
  if (x < -400) return 'docks';
  if (x < -144) return 'oldtown';
  if (x < 176) return 'downtown';
  if (x < 464) return 'industrial';
  return 'outskirts';
}

/** Hero beacons: fast travel + hero swap. Lighting one reveals its district on the map. */
export const BEACONS = [
  { id: 'lighthouse', district: 'docks', name: 'Lighthouse', x: -700, z: 40 },
  { id: 'clocktower', district: 'downtown', name: 'Station Clock Tower', x: 32, z: 96 },
  { id: 'novaporttower', district: 'heights', name: 'Novaport Tower', x: 0, z: -480 },
  { id: 'watertower', district: 'industrial', name: 'Water Tower', x: 320, z: 160 },
];

/** Named places (landmarks, easter eggs) used by generators, events and missions. */
export const PLACES = {
  start: { x: -596, z: 120, heading: Math.PI / 2 }, // on the quay, facing east into the city
  foodTruck: { x: -560, z: 150 }, // Docks: where Glizzy Gobbler was born
  containerYard: { x: -500, z: -200 }, // Arc 1 boss arena
  marketSquare: { x: -256, z: 64 }, // Old Town
  stopwatchStall: { x: -282, z: 52 }, // Timepuh's stall
  bank: { x: 96, z: -96 }, // Novaport Bank
  station: { x: 32, z: 128 },
  bigScreen: { x: -32, z: -32 }, // "Created by" credits screen
  code67: { x: 128, z: 32 }, // Curry Muncher's takeaway
  cinema: { x: -96, z: 160 },
  mall: { x: 96, z: 160 },
  pettingZoo: { x: -200, z: 560 },
  lake: { x: 120, z: 520 },
  ferrisWheel: { x: -80, z: 640 },
  pitch: { x: 200, z: 380 },
  skatepark: { x: -220, z: 340 },
  bunker: { x: 260, z: 680 },
  foodFactory: { x: 260, z: -160 },
  factoryFloor: { x: 360, z: -40 }, // Arc 2 boss arena
  scrapyard: { x: 400, z: 360 },
  quarry: { x: 620, z: 320 },
  turbines: { x: 640, z: -400 },
  skyFortress: { x: 0, y: 420, z: -480 },
};

/** Chunk index helpers. Chunk (0,0) is the north-west corner. */
export function chunkIndexAt(x, z) {
  const cx = Math.floor((x + CITY_HALF) / CHUNK_SIZE);
  const cz = Math.floor((z + CITY_HALF) / CHUNK_SIZE);
  if (cx < 0 || cz < 0 || cx >= CHUNKS || cz >= CHUNKS) return -1;
  return cz * CHUNKS + cx;
}
export function chunkCenter(i, out) {
  const cx = i % CHUNKS;
  const cz = Math.floor(i / CHUNKS);
  out.x = -CITY_HALF + (cx + 0.5) * CHUNK_SIZE;
  out.z = -CITY_HALF + (cz + 0.5) * CHUNK_SIZE;
  return out;
}
