# Novaport Heroes

An original 3D open-world superhero game for iPad (Safari, landscape), built with Three.js and Vite. Heroes designed by our class.

> Work in progress. See `PLAN.md` for the full design and build stages.

## Run it

```bash
npm install
npm run dev      # dev server, also reachable from an iPad on the same Wi-Fi (use the Network URL)
npm run build    # static site in dist/
npm run preview  # serve the built site
npx vite build -c vite.artifact.config.js  # preview build (Three.js from the jsDelivr CDN) for the private claude.ai test page
```

## Debug mode

Add `?debug` to the URL, press the backquote key (`` ` ``), or tap with three fingers. The overlay shows FPS, a frame-time graph, CPU time, draw calls, triangles, render scale and quality tier.

## Build progress

- [x] Stage 1: Vite + Three.js setup, fixed-timestep loop, loading screen and shader warm-up
- [x] Stage 2: touch controls (floating joystick, camera drag, button arc, two-finger pause), keyboard/mouse and controller input, third-person camera
- [x] Stage 3: test hero moving around a flat test area (run, jump, double jump, steps, ramps, walls)
- [x] Stage 4: Novaport City: 8 districts, roads, sea, landmarks and hero beacons, chunked meshes with distance LOD (perf check: < 140 draw calls, < 130k triangles on the high tier)
- [x] Stage 5: traversal: wall-running up buildings, auto-climb onto roofs, wall jumps, springy bounce chains, free flight (rise / hover / dive, boost), dashes, buffered jumps
- [x] Stage 6: the heroes: Glizzy Gobbler, Vexmor, Ghallungswagiligi, The Kid, Helion, Owais, Timepuh and Curry Muncher with their full looks, movement styles, move abilities, attacks, specials and ultimates (effects only until combat in stage 9); Eclipse's model, fastest flight, seven-button layout, Warp Step and Slam chain (rest of his powers in stage 12)
- [x] Stage 7: character select (rotating 3D model you can drag to spin, comic info cards with looks, backstory, abilities and stat bars, swipe/arrows/dots to browse, Eclipse's REDACTED card) and 7-second hero intros (sweeping camera, name slam, typed backstory, catchphrase bubble and sting, Eclipse's REDACTED glitch; tap to skip; shown the first time you pick each hero by default)
- [x] Stage 8: first-person view (eye button / V / right-stick click, smooth zoom into the head), each hero's own arms drawn on top (gloves, gauntlets, paws, sleeves, Eclipse's orbit debris, Timepuh's ticking watch, Curry's glowing 6 and 7) animated for every attack and power, hero-coloured crosshair that glows over targets with gentle aim assist, Eclipse's warp-to-crosshair, wider look range, level camera with speed lines for fast moves, brief third-person shots for ultimates
- [x] Stage 9: combat: every attack, special and ultimate now hits (melee combos with a gap-closing lunge, beams, cones, projectiles, splash, lingering zones, pulls, stuns, slows, traps), damage numbers and comic POW words, hit flash and hit-stop, combo counter, health and ultimate bars, soft auto-aim, training bots near the start point that spar back (red visor = punch coming), hero knock-out and respawn; enemies are knocked out, never killed (perf check: ~0.8 ms CPU per frame mid-fight)
- [x] Stage 10: enemies: grunts, gunners, shielded brutes (block from the front, heavy hits break the guard, charge attack), drones, rooftop snipers (red laser sight you can outrun) and district crews (Dock Smugglers throwing crates, Old Town muggers who run when beaten, Outskirts bikers, Industrial factory bots, Park monsters that pounce, Sky Fortress guards); groups spawn on the streets around you by district, spot you, shout and gang up a couple at a time; every attack glows red before it lands; dash through attacks to dodge; health comes back out of combat; knocked-out enemies vanish in a puff of smoke. Drawn with GPU instancing so a whole street fight costs ~15 draw calls
- [x] Stage 11: living city: traffic drives in proper lanes, turns at junctions, stops at crossings for people, beeps at heroes standing in the road and brakes for fights; civilians wander pavements, chat on phones, flee from danger, cheer when you win and cough in stink clouds; real physics (Rapier in a background worker) for bins, barrels, cones, crates and cars: punch them flying, GRAB and THROW props, strong heroes lift whole cars; thrown objects hurt enemies
- [x] Stage 12: Eclipse's full powers. GRAVITY GRIP: press GRIP and everything liftable glows purple, then tap a bin, car, enemy or a whole building to lift it and swipe (or tap a spot) to throw it; thrown buildings smash into dust and rubble and rebuild about 30 s later. TIME FREEZE is a toggle: enemies, traffic, people, physics and shots all stop until you switch it off (hits still land and go off when time restarts). SHIELD BLAST fires every orbiting rock outwards and they grow straight back. SUPERNOVA knocks out every enemy on screen with a white flash from his core. PERF CHECK: stress test with 12+ enemies, traffic, civilians and power spam in both views stays around 1 ms of CPU per frame
- [x] Stage 13: random city events. About every minute something kicks off in your district, with an ALERT banner, an objective panel with a timer, a 3D beacon beam and an on-screen waypoint with the distance: smugglers loading a boat at the Docks, muggings and a runaway market cart in Old Town, a bank robbery and a getaway-car chase Downtown, people trapped on a burning tower roof and rooftop drone attacks in the Heights, escaped monsters and an out-of-control Ferris wheel in the Park, factory-bot rampages and biker gangs further out. Win for XP and cheers; run out of time and they get away. THREAT level (pips under the health bar): knockouts, wrecked cars, thrown buildings and failed events raise it, and higher threat spawns more, tougher enemies. Debug: `?event=fire` (or any event id) starts that event straight away
- [x] Stage 14: the city map and hero beacons. A rotating minimap in the corner (up is where the camera looks) shows the streets, lit beacons and the active event. Tap it (or press M / Select) for the full-screen map: districts stay hidden under fog until you explore them, with landmarks, beacons, the event and your position. Reach the top of a hero beacon (lighthouse, station clock tower, Novaport Tower, water tower) to light it: a column of light in the district colour, the district appears on the map, fast travel unlocks (tap a lit beacon on the map) and the ACTION button becomes SWAP HERO while you stand there (hero select, intro, then back on the same spot). Novaport Tower is the viewpoint: lighting it reveals the whole city. The map is remembered on the device. Debug: `?freshmap` starts with a blank map
- [x] Stage 15: story missions and bosses. The next mission waits at a glowing "!" marker in the world (also a purple star on the minimap and map). Walk into it for a comic briefing: start it, or press Not now and keep exploring. Three arcs, each ending in a multi-phase boss fight with a cinematic intro and comic speech bubbles: The Glowing Barrels (Docks: smash leaking chemical barrels, crash a smugglers' deal, then Captain Rustjaw and his crane claw in the container yard), The Robot Factory (Industrial: factory bots, cut the power, then SCRAPMAW on the factory floor, whose armour falls off in the last phase) and Crown in the Clouds (Heights: clear the launch pad, ride it up to the Sky Fortress, break the shield generators past turrets and sweeping lasers, then King Malgrath, who stole Vexmor's throne, in the throne room). Boss attacks are signposted: red circles on the floor, shockwaves and laser grids to jump over. Random events pause while a mission runs. Story progress is remembered on the device. Debug: `?mission=2-3` starts arc 2 mission 3 (add `&step=2` for a later step), `?freshstory` starts the story again, `?arc=2` unlocks up to arc 3
- [x] Stage 16: progression and saving. XP comes from events, missions, knockouts and data shards; every level (shown by the badge next to the health bar) gives 2 upgrade points. Pause › Upgrades shows each hero's own upgrade tree (Toughness, Power, Speed, Focus; Eclipse has Gravity instead of Toughness), 3 tiers each, plus 2 unlockable colour schemes per hero (2 data shards each). 50 data shards are hidden across the city at every height: streets, rooftops, landmark tops, high in the sky and out over the bay (some need a flyer). Knocked-out enemies sometimes drop pickups: health (green), power boost (orange, more damage for 15 s) and invincible (gold, 10 s). The game autosaves every 20 seconds, on pause and when the iPad leaves the app; Continue on the title screen puts you back with the same hero, view and place. Debug: `?freshsave` ignores the save and progress, `?continue` continues straight away
- [x] Stage 17: menus, settings and the tutorial. Settings (title screen or Pause › Settings): music and sound volume, default view, first-person field of view (70–100), head bob, screen shake, camera sensitivity, invert look, left-handed layout, floating or fixed joystick, auto-aim, button size and opacity, hero intros (always / first time / off), graphics quality (Auto / Low / Medium / High) and 60 or 120 fps. Edit controls: drag every button where you want it (separately for Eclipse's layout), with size, opacity and Reset. A step-by-step tutorial on the Docks quay the first time you play (arrows point at each button; skippable, and replayable from Pause › Settings), a How to play screen with pictures of both button layouts, Credits for every classmate, and Start a new game (with a confirm). Debug overlay (three-finger tap or the ` key): FPS, frame graph, draw calls, triangles, entities, ping and a Stress test button

## Controls so far

| Action | iPad | Keyboard | Controller |
|---|---|---|---|
| Move | Left thumb anywhere on the left half | WASD / arrows | Left stick |
| Look | Drag on the right half | Mouse (click to capture) | Right stick |
| Switch view (third / first person) | Eye button (top right) | V | Click right stick |
| Jump / double jump | JUMP | Space | A |
| Run up a wall | Push the stick into a building (from a jump, or keep pushing for a moment) | | |
| Wall jump | JUMP while on a wall | Space | A |
| Fly (flyers) | Hold JUMP to take off and rise, DOWN to sink, release to hover; look up/down while moving to climb/dive | Space / C | A / LT |
| Flight boost | Hold MOVE while flying | Shift | B |
| Attack | ATTACK | J / left click | X |
| Special / Ultimate / Move ability | buttons (hold SPECIAL for beams and sprays) | K / L / Shift | Y / RB / B |
| Vexmor: switch special / shield | CYCLE / hold SHIELD | Q / F | LB / D-pad right |
| Eclipse: fly, nova, slam, blast, warp, grip, freeze | his own buttons; WARP then tap where to go (tap WARP again to warp straight ahead) | 1-7 | own mapping |
| Lock on | Tap an enemy (tap again to release) | | |
| Pause | Pause button or two-finger tap | P / Esc | Start |

Add `?play` to the URL to skip straight into the city (with `?hero=`), `?select` to open character select, and `?arena` to use the stage 3 test arena instead.
With `?debug` (or the backquote key / a three-finger tap), the **Next hero** button cycles through all nine heroes; `?hero=helion` etc. picks one at start (ids: glizzy, vexmor, ghallung, kid, helion, owais, eclipse, timepuh, curry). Ultimates charge slowly over time until enemies arrive.
