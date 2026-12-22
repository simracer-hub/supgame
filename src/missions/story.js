// Story data: three arcs, each a few missions that end in a boss fight. Missions start
// from glowing "!" markers in the world; players can ignore them and just explore.
// Progress (arcs finished, current arc mission) is kept in localStorage.
//
// The villains (all original):
//  - Captain Rustjaw: crane-clawed smuggler boss of the Docks. His leaking barrels of
//    glowing chemicals are what turned a hot dog into Glizzy Gobbler.
//  - SCRAPMAW: a furnace-mouthed scrap giant built in the villain army's robot factory.
//  - King Malgrath, the Usurper: ruler of the villain army. He stole Vexmor's throne
//    through a portal and rules from the Sky Fortress above Skyscraper Heights.
import { PLACES } from '../world/map.js';
import { FORT } from '../world/skyFortress.js';

/**
 * Step kinds:
 *  goto     reach (x, z) within r (y: minimum height)
 *  fight    knock out every wave of enemies spawned at (x, z)
 *  smash    break the props (props: [[dx, dz], ...] around x, z) guarded by `guards`
 *  launch   ride the Heights launch pad up to the Sky Fortress
 *  fortress break the shield generators on the fortress deck, then climb to the throne room
 *  boss     the arc's boss fight
 * radio: villain lines over the radio when the step starts ([speaker, text]).
 */
export const ARCS = [
  {
    id: 'docks', name: 'The Glowing Barrels', district: 'docks', color: 0xffb020, villain: 'Captain Rustjaw',
    start: { x: -590, z: 92 },
    blurb: 'Somebody is smuggling barrels of glowing villain chemicals through the Docks. The same stuff that turned a hot dog into a hero. Find out who is behind it.',
    missions: [
      {
        name: 'Toxic Cargo', xp: 250,
        brief: 'Smugglers are unloading leaking barrels on the quay. Smash the barrels before the chemicals spill into the bay!',
        steps: [
          { kind: 'goto', x: -588, z: -40, r: 22, text: 'Get to the north quay' },
          {
            kind: 'smash', x: -588, z: -40, part: 'barrel', hp: 70, glow: 0.7, colors: [0x5aff2a, 0x2a6a2a],
            props: [[-6, -8], [5, -12], [-4, 10], [7, 6]], guards: [['smuggler', 'smuggler', 'grunt'], ['smuggler', 'gunner']],
            text: 'Barrels left: {n}',
            radio: [['Captain Rustjaw', 'Oi! Hands off my cargo, hero!']],
          },
        ],
      },
      {
        name: 'Crash the Deal', xp: 300,
        brief: "Rustjaw's crew are selling the chemicals to the villain army tonight. Break up the deal!",
        steps: [
          { kind: 'goto', x: -448, z: -80, r: 24, text: 'Find the deal in the Docks' },
          {
            kind: 'fight', x: -448, z: -84,
            waves: [['smuggler', 'smuggler', 'grunt', 'gunner'], ['brute', 'smuggler', 'gunner', 'gunner']],
            text: 'Crew left: {n}',
            radio: [['Captain Rustjaw', "You're costing me a fortune! Lads, sink 'em!"]],
          },
        ],
      },
      {
        name: 'Showdown at the Yard', xp: 600, boss: true,
        brief: 'Rustjaw is hiding in the container yard with his crane claw. Take him down!',
        steps: [
          { kind: 'goto', x: PLACES.containerYard.x, z: PLACES.containerYard.z, r: 40, text: 'Enter the container yard' },
          { kind: 'boss', boss: 'rustjaw', x: PLACES.containerYard.x, z: PLACES.containerYard.z, arenaR: 42 },
        ],
      },
    ],
  },
  {
    id: 'factory', name: 'The Robot Factory', district: 'industrial', color: 0x9cff3b, villain: 'SCRAPMAW',
    start: { x: 240, z: -128 },
    blurb: "Factory bots are pouring out of the Industrial Zone. Rustjaw's chemicals were fuel for something big: the villain army's robot factory.",
    missions: [
      {
        name: 'Bots at the Foodworks', xp: 300,
        brief: 'Robots are wrecking the Novaport Foodworks! Stop them before they reach the sauce vats.',
        steps: [
          { kind: 'goto', x: PLACES.foodFactory.x, z: -128, r: 24, text: 'Get to the Foodworks' },
          {
            kind: 'fight', x: PLACES.foodFactory.x, z: -124,
            waves: [['robot', 'robot', 'robot'], ['robot', 'robot', 'brute', 'robot']],
            text: 'Bots left: {n}',
            radio: [['SCRAPMAW', 'SCRAP. SCRAP. ALL WILL BE SCRAP.']],
          },
        ],
      },
      {
        name: 'Cut the Power', xp: 350,
        brief: 'The factory runs on stolen power. Smash the three power boxes around the factory floor.',
        steps: [
          {
            kind: 'smash', x: 360, z: -30, part: 'panel', hp: 90, glow: 0.5, colors: [0x63e6ff, 0x2b2f3a],
            props: [[-26, -36], [26, -36], [0, 16]], guards: [['robot', 'robot'], ['robot', 'gunner']],
            text: 'Power boxes left: {n}',
            radio: [['SCRAPMAW', 'POWER LEVELS DROPPING. INTRUDER DETECTED.']],
          },
        ],
      },
      {
        name: 'SCRAPMAW', xp: 700, boss: true,
        brief: 'With the power out, the factory has woken its last weapon. Defeat SCRAPMAW on the factory floor!',
        steps: [
          { kind: 'goto', x: PLACES.factoryFloor.x, z: PLACES.factoryFloor.z, r: 30, text: 'Go to the factory floor' },
          { kind: 'boss', boss: 'scrapmaw', x: PLACES.factoryFloor.x, z: PLACES.factoryFloor.z - 6, arenaR: 30 },
        ],
      },
    ],
  },
  {
    id: 'fortress', name: 'Crown in the Clouds', district: 'heights', color: 0xc77dff, villain: 'King Malgrath',
    start: { x: 44, z: -448 },
    blurb: 'The villain army answers to one king. King Malgrath rules from the Sky Fortress above Skyscraper Heights, on a throne he stole from another world.',
    missions: [
      {
        name: 'Drone Storm', xp: 350,
        brief: "Malgrath's drones and fortress guards are guarding the launch pad. Clear them out!",
        steps: [
          {
            kind: 'fight', x: FORT.pad.x + 22, z: FORT.pad.z,
            waves: [['drone', 'drone', 'drone', 'guard'], ['guard', 'guard', 'drone', 'drone']],
            text: 'Fortress troops left: {n}',
            radio: [['King Malgrath', 'Little heroes, looking up at my fortress. How sweet.']],
          },
        ],
      },
      {
        name: 'Storm the Sky Fortress', xp: 450,
        brief: 'Ride the launch pad up to the Sky Fortress. Break the shield generators to bring down the force field.',
        steps: [
          { kind: 'launch', text: 'Ride the launch pad to the Sky Fortress' },
          {
            kind: 'fortress', text: 'Shield generators left: {n}',
            radio: [['King Malgrath', 'Turrets! Lasers! Guards! Throw them off my fortress!']],
          },
          { kind: 'goto', x: FORT.x, z: FORT.z, y: FORT.keepY - 1, r: 22, text: 'Reach the throne room' },
        ],
      },
      {
        name: 'The Usurper King', xp: 1000, boss: true,
        brief: 'King Malgrath waits in his throne room. End his reign!',
        steps: [
          { kind: 'goto', x: FORT.x, z: FORT.z, y: FORT.keepY - 1, r: 22, text: 'Go to the throne room' },
          { kind: 'boss', boss: 'malgrath', x: FORT.x, z: FORT.z - 6, y: FORT.keepY, arenaR: 24 },
        ],
      },
    ],
  },
];

// ------------------------------------------------------------------ saved progress
const KEY = 'nvp.story';

class StoryState {
  constructor() {
    this.arc = 0; // arcs finished (0..3)
    this.mission = 0; // next mission in the current arc
    this.v = 0; // bumps on every change (map markers)
    const q = new URLSearchParams(location.search);
    if (!q.has('freshstory')) {
      try {
        const d = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (d) {
          this.arc = Math.max(0, Math.min(ARCS.length, d.arc | 0));
          this.mission = Math.max(0, d.mission | 0);
        }
      } catch { /* private mode: progress lasts for this visit */ }
    }
    // debug: ?arc=2 starts at arc 3 (index 2)
    if (q.has('arc')) {
      this.arc = Math.max(0, Math.min(ARCS.length, parseInt(q.get('arc'), 10) || 0));
      this.mission = 0;
    }
    if (this.arc < ARCS.length && this.mission >= ARCS[this.arc].missions.length) this.mission = 0;
  }

  get done() {
    return this.arc >= ARCS.length;
  }

  /** A mission was completed. Returns true when it finished the arc. */
  complete() {
    const a = ARCS[this.arc];
    this.mission++;
    let arcDone = false;
    if (this.mission >= a.missions.length) {
      this.arc++;
      this.mission = 0;
      arcDone = true;
    }
    this.v++;
    this._save();
    return arcDone;
  }

  reset() {
    this.arc = 0;
    this.mission = 0;
    this.v++;
    this._save();
  }

  _save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ arc: this.arc, mission: this.mission }));
    } catch { /* ignore */ }
  }
}

export const storyState = new StoryState();
