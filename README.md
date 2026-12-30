# Novaport Heroes

An original 3D open-world superhero game for iPad and phones (iPhone and Android, played sideways), built with Three.js and Vite. Nine heroes designed by our class, a cartoon city with eight districts, story missions and bosses, random events, upgrades, multiplayer for up to 15 players, synthesised music and sound, and offline play from the Home Screen. Everything (models, textures, sound, icons) is made in code: there are no image or sound files.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm run dev      # dev server; prints a Local URL and a Network URL
npm run build    # the finished static site, in dist/
npm run preview  # serve dist/ to try the built version
```

### Play on an iPad or phone over Wi-Fi

1. Connect the computer and the iPad to the same Wi-Fi.
2. Run `npm run dev` (or `npm run build` then `npm run preview -- --host`).
3. On the iPad or phone, open Safari (or Chrome on Android) and type the **Network** URL it printed (for example `http://192.168.1.20:5173`).
4. Turn it sideways and tap to start. Sound starts on that first tap.

Offline play and Add to Home Screen need HTTPS, so for those use one of the deploys below.

## Put it online

**Live now:** the game is at https://supgame.vercel.app (Vercel, deploys every push to `main`). The multiplayer relay runs on Render in Frankfurt, the closest region to the UK, at `wss://novaport-relay-eu.onrender.com` (from `render.yaml`), and Vercel builds the game with it through the `VITE_RELAY_URL` environment variable.

The build is a plain folder of files (`dist/`) with relative paths, so any static host works.

- **Vercel (set up, no badge on the free plan):** `vercel.json` holds the install and build commands (`npm ci`, `npm run build`), the output folder (`dist`) and the same headers as for Netlify; `package.json` asks for Node 22. In Vercel: Add New › Project › import this GitHub repo › Deploy. Every push to `main` goes live. For the multiplayer relay, add `VITE_RELAY_URL` under Settings › Environment Variables and redeploy.
- **Netlify (set up):** `netlify.toml` holds the build command (`npm run build`), the publish folder (`dist`), Node 22, and the headers: no caching for `sw.js`, the page and the manifest (so new versions arrive straight away), the right type for the manifest and for WebAssembly, and year-long caching for the hashed files in `assets/`. Connect the GitHub repo in Netlify (Add new site › Import an existing project) and it builds by itself on every push.
- **GitHub Pages:** run `npm run build`, then push the contents of `dist/` to a `gh-pages` branch (for example `npx gh-pages -d dist`) and turn on Pages for that branch in the repo settings. The game works from a sub-folder like `https://you.github.io/novaport-heroes/`.
- **The multiplayer relay on Render** (optional: only needed if a network blocks normal multiplayer). `render.yaml` is a Render Blueprint for `server/`: in Render choose New › Blueprint and pick this repo (or create a Web Service with root directory `server`, build command `npm install`, start command `npm start`). Render gives an address like `https://novaport-relay-eu.onrender.com`. Put it in Vercel or Netlify as the environment variable `VITE_RELAY_URL` (`https://` or `wss://` both work) and redeploy. For a one-off test, open the game once with `?relay=https://novaport-relay-eu.onrender.com` (the device remembers it). Players still connect directly when they can; the relay is only used when that fails. The free Render plan sleeps after about 15 minutes unused, so the first game after a quiet spell can take up to a minute to connect through it.

## Phones

The game is designed on an iPad and shrinks to fit smaller screens. On a phone the HUD, buttons, menus and tutorial are drawn at an iPad-like size and scaled down (src/ui/uiScale.js), so every screen keeps the same layout. The touch buttons stay at least about 44 px (thumb-sized), and tall menus scroll. The notch and home-bar safe areas are respected. On Auto graphics, phones start on Medium quality, and the quality governor lowers the resolution if the frame rate drops. Button size, opacity and positions can still be changed in Settings › Edit controls.

## Add it to the Home Screen

On an iPad or iPhone, open the game in Safari, tap **Share** then **Add to Home Screen** (on Android, Chrome's menu › **Add to Home screen** or **Install app**). It opens full screen like an app, keeps your save, and the whole game is stored on the iPad after the first visit, so single player works with no internet. When you put a new version online, the iPad picks it up the next time the game opens with a connection.

## Eclipse's password

Eclipse is locked. Picking him (hero select, hero swap, the multiplayer lobby, Continue on an Eclipse save, or a `?hero=eclipse` link) asks for a password. It is asked for every time someone picks him, on every device and in multiplayer too: nothing is remembered. Capitals don't matter. While playing Eclipse, the menu (pause button) has **Stat control**, a screen only he sees: sliders for Power (10 to 100%), Speed (25 to 150%, running and flying) and Jump height (25 to 200%), Health (20 to 100%, 80 to 400 HP), and a switch for his Orbit shield (off: he takes damage and shows a normal health bar). **Blend in** sets ordinary-looking stats in one tap and **Full power** puts everything back. Changes apply straight away, also in multiplayer, and are remembered on that device. Only a hash of the password is in the code (`src/ui/eclipseLock.js`); to change it, put the new password's FNV-1a hash in `HASH` there.

## VOID, Eclipse's suit AI

Whoever plays Eclipse has VOID with them: a calm voice from his core that remarks on what's happening, a gold and purple overlay (core output, active powers, district, nearest event, tags on enemies that come close, brackets on whatever GRIP or WARP is about to use) and a scanner. Nobody else sees or hears it.

- **Scan:** tap an enemy, a boss or another player (it still locks on too), or rest the crosshair on them for a second in first person. Hold a finger on them for half a second to scan again. Range 60 m. The report closes by itself or with a tap, and everything scanned is kept under pause › **Scanned** (also on the city map).
- **Players:** a report shows their nickname, hero, abilities, stats and live health, cooldowns and charge. An opponent sees BEING SCANNED. Another Eclipse is always sealed: their device sends nothing about them. Nobody can scan someone invisible, and scanning players is off in Hide & Seek and Saboteur. The host can switch it off (**Allow VOID scanning**), also during a game.
- **Settings › VOID:** voice, how much he says, overlay. He only uses voices built into the device, so nothing he says is sent anywhere; without one he is text only.
- **Code:** `src/void/`. His lines are in `lines.js` and `analysis.js`; `brain.js` decides what is worth saying and gets its words from one place (`OfflineSource`), so another source can be plugged in with `setSource`.

## Multiplayer: host and join

1. Every iPad needs an internet connection (they do not have to be on the same Wi-Fi).
2. One player taps **MULTIPLAYER**, agrees to go online and taps **HOST**. They choose a game mode (Free roam, PvP arena, Hide & seek or Saboteur) and the other settings, and get a 5-number room code.
3. Everyone else (iPads and phones can play together) taps **MULTIPLAYER**, then **JOIN**, and types the code on the keypad.
4. In the lobby, everyone picks a nickname and a hero. The host taps **START**.

### Game modes

- **Free roam:** the whole city together (co-op), with enemies and events. No rules.
- **PvP arena:** battle each other in an arena; most knockouts wins.
- **Hide & seek:** one seeker (two with 7 or more players) counts to 30 with a blacked-out screen while everyone else hides in the play zone (Old Town, Downtown, Docks or Park, chosen by the host). Then the seeker hunts: hitting a hider from close by (30 m) finds them, and found hiders join the seekers. Hiders' name tags and map dots are hidden from seekers, and every minute the hiders glow for a few seconds. Hiders win if anyone is still hidden when the time limit runs out.
- **Saboteur** (4 or more players): one secret saboteur (two with 8 or more) is among the heroes, and only they know it. Heroes do tasks: walk to your glowing pillars (yellow dots on the map) and hold ACTION for 3 seconds. The task bar at the top is shared. The saboteur pretends to do tasks and can take a hero down with any hit from close by, then has to wait 25 seconds. A hero who is taken down becomes a ghost: nobody alive can see them, but they can still finish their tasks. Find someone knocked down and press REPORT, or press CALL COUNCIL at the table in the middle of the zone (once a game). Everyone meets at the table, talks in chat and votes someone out (or skips). Heroes win when every task is done or every saboteur is voted out; the saboteur wins when there are as many saboteurs as heroes left standing.
- **City race:** a street race on foot, one to three laps of a course the host picks. Everyone has the same top speed and nobody can fly, so it is about corners, dodges, move powers and shoving. When the first player finishes, the rest have 30 seconds.
- **King of the hill:** stand in the glowing circle on your own to score a point a second. With two heroes in it nobody scores. The hill moves every 40 seconds. First to 60, or most points when time runs out.
- **Crown chase:** grab the golden crown and keep it for a point a second. The wearer can't fly, and any hit steals it. First to 60, or most points when time runs out.

**Changing settings during a game (host):** open the menu (pause button) › **Game settings**. Allow Eclipse, friendly fire, day and night, text chat, and in PvP the knockouts to win and time limit change straight away for everyone (everyone else gets a message saying what changed; switching Eclipse off turns anyone playing him into Glizzy Gobbler). A new game mode, arena, battle type, play zone, race course, lap count or task count restarts the game: the button becomes RESTART GAME, and after you confirm everyone goes straight into a new round with the new settings.

Nobody takes damage in the party games (everything except Free roam and PvP), and traffic is switched off there. In City race, King of the hill and Crown chase a hit shoves you instead; a dodge avoids it. The host runs the game and decides roles, finds, takedowns and votes; other players' devices are only told who the saboteur is if they are one.

If joining keeps failing on a school network, set up the relay (see above): the game then switches to it automatically when the direct connection is blocked.

## Debug mode

Add `?debug` to the URL, press the backquote key (`` ` ``), or tap with three fingers. The overlay shows FPS, a frame-time graph, CPU time, draw calls, triangles, render scale, quality tier, entity counts, ping and audio state, with a **Stress test** button and a **Next hero** button.

Useful URL options (combine them with `&`):

| Option | What it does |
|---|---|
| `?play` | Skip the menus and go straight into the city |
| `?hero=kid` | Start as that hero (glizzy, vexmor, ghallung, kid, helion, owais, eclipse, timepuh, curry) |
| `?select` | Open character select |
| `?continue` | Continue the saved game straight away |
| `?freshsave` | Ignore the save and progress (nothing is deleted) |
| `?freshmap` / `?freshstory` | Start with a blank map / the story from the beginning |
| `?mission=2-3` | Start arc 2 mission 3 (add `&step=2` for a later step) |
| `?event=fire` | Start that random event now |
| `?event=bounty&wanted=barb` | Start a wanted villain (barb, vera, sid, clank, howl, dot, kate, buzz) |
| `?weather=storm` | Fix the weather (clear, cloudy, fog, rain, storm) |
| `?arena` | The small test arena instead of the city |
| `?relay=wss://...` | Use a multiplayer relay (remembered) |
| `?peerserver=host:port`, `?peerdebug` | Your own PeerJS server; log connection details |
| `?nosw` | Don't install the offline service worker |

## Add a new hero

1. Copy a hero file in `src/heroes/roster/` (for example `kid.js`) to `yourhero.js`. Change `id`, `name`, `player` (who designed it), `color`, `catchphrase`, `stats`, `buttons` and the `trav` movement style (`agile`, `sprinter`, `springy`, `flyer`, `fastFlyer`).
2. Draw the model in `build(rb)` from boxes, spheres, cylinders and capsules (`rb.part` and `rb.pair` attach parts to bones), and the first-person arms in `fpArms`.
3. Write the moves: `attack`, `special`, `ultimate` and the move ability; look at a hero with similar powers to copy from.
4. Import it in `src/heroes/registry.js` and add it to `ROSTER` (the order is the character-select order).
5. Add its select card (looks, backstory, abilities) in `src/heroes/cards.js` and its two colour schemes in `src/heroes/schemes.js`.
6. Run with `?hero=yourhero&debug` to try it.

## Add a new district

1. Give it an entry in `DISTRICTS` in `src/world/map.js` (name, colours, music, which enemies spawn) and a slice of the map in `districtAt()`.
2. Write `src/world/districts/yourdistrict.js` with a `generate(city, b, rng, palette)` function that places its buildings and props (copy one of the others; `common.js` has pavements, lamps and rooftop helpers).
3. Add it to `GENERATORS` in `src/world/city.js`.
4. Optional: a hero beacon in `BEACONS` (`src/world/map.js`), random events in `src/game/events.js`, and a music style (`STYLES`) and background sound (`AMB`) in `src/audio/audio.js`.

## How it stays fast on an iPad

- A fixed 60 Hz game loop; the renderer draws at 60 or 120 fps and lowers its resolution if frames get slow (Auto quality).
- Buildings are merged into a few meshes per chunk with distance detail levels; enemies, civilians, cars, props and effects are instanced or pooled, so a full street fight costs about 15 draw calls.
- Nothing is created in the game loop: vectors and objects are reused, so there are no garbage-collection pauses.
- Physics (Rapier) runs in a background worker.
- Music and sound are scheduled ahead on the audio thread, with a limit on how many sounds play at once.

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
- [x] Stage 12: Eclipse's full powers. GRAVITY GRIP: press GRIP and everything liftable glows purple, then tap a bin, car, enemy or a whole building to lift it and swipe (or tap a spot) to throw it; thrown buildings smash into dust and rubble and rebuild about 30 s later. TIME FREEZE is a toggle: enemies, traffic, people, physics and shots all stop until you switch it off (hits still land and go off when time restarts). In multiplayer it freezes every other player too (they can look around but not move or attack, on every device) until he switches it off. SHIELD BLAST fires every orbiting rock outwards and they grow straight back. SUPERNOVA knocks out every enemy on screen with a white flash from his core. PERF CHECK: stress test with 12+ enemies, traffic, civilians and power spam in both views stays around 1 ms of CPU per frame
- [x] Stage 13: random city events. About every minute something kicks off in your district, with an ALERT banner, an objective panel with a timer, a 3D beacon beam and an on-screen waypoint with the distance: smugglers loading a boat at the Docks, muggings and a runaway market cart in Old Town, a bank robbery and a getaway-car chase Downtown, people trapped on a burning tower roof and rooftop drone attacks in the Heights, escaped monsters and an out-of-control Ferris wheel in the Park, factory-bot rampages and biker gangs further out. Win for XP and cheers; run out of time and they get away. THREAT level (pips under the health bar): knockouts, wrecked cars, thrown buildings and failed events raise it, and higher threat spawns more, tougher enemies. Debug: `?event=fire` (or any event id) starts that event straight away
- [x] Stage 14: the city map and hero beacons. A rotating minimap in the corner (up is where the camera looks) shows the streets, lit beacons and the active event. Tap it (or press M / Select) for the full-screen map: districts stay hidden under fog until you explore them, with landmarks, beacons, the event and your position. Reach the top of a hero beacon (lighthouse, station clock tower, Novaport Tower, water tower) to light it: a column of light in the district colour, the district appears on the map, fast travel unlocks (tap a lit beacon on the map) and the ACTION button becomes SWAP HERO while you stand there (hero select, intro, then back on the same spot). Novaport Tower is the viewpoint: lighting it reveals the whole city. The map is remembered on the device. Debug: `?freshmap` starts with a blank map
- [x] Stage 15: story missions and bosses. The next mission waits at a glowing "!" marker in the world (also a purple star on the minimap and map). Walk into it for a comic briefing: start it, or press Not now and keep exploring. Three arcs, each ending in a multi-phase boss fight with a cinematic intro and comic speech bubbles: The Glowing Barrels (Docks: smash leaking chemical barrels, crash a smugglers' deal, then Captain Rustjaw and his crane claw in the container yard), The Robot Factory (Industrial: factory bots, cut the power, then SCRAPMAW on the factory floor, whose armour falls off in the last phase) and Crown in the Clouds (Heights: clear the launch pad, ride it up to the Sky Fortress, break the shield generators past turrets and sweeping lasers, then King Malgrath, who stole Vexmor's throne, in the throne room). Boss attacks are signposted: red circles on the floor, shockwaves and laser grids to jump over. Random events pause while a mission runs. Story progress is remembered on the device. Debug: `?mission=2-3` starts arc 2 mission 3 (add `&step=2` for a later step), `?freshstory` starts the story again, `?arc=2` unlocks up to arc 3
- [x] Stage 16: progression and saving. XP comes from events, missions, knockouts and data shards; every level (shown by the badge next to the health bar) gives 2 upgrade points. Pause › Upgrades shows each hero's own upgrade tree (Toughness, Power, Speed, Focus, Reflexes, Fortune; Eclipse has Gravity instead of Toughness), 3 tiers each, plus 2 unlockable colour schemes per hero (2 data shards each). 50 data shards are hidden across the city at every height: streets, rooftops, landmark tops, high in the sky and out over the bay (some need a flyer). Knocked-out enemies sometimes drop pickups: health (green), power boost (orange, more damage for 15 s) and invincible (gold, 10 s). The game autosaves every 20 seconds, on pause and when the iPad leaves the app; Continue on the title screen puts you back with the same hero, view and place. Debug: `?freshsave` ignores the save and progress, `?continue` continues straight away
- [x] Stage 17: menus, settings and the tutorial. Settings (title screen or Pause › Settings): music and sound volume, default view, first-person field of view (70–100), head bob, screen shake, camera sensitivity, invert look, left-handed layout, floating or fixed joystick, auto-aim, button size and opacity, hero intros (always / first time / off), graphics quality (Auto / Low / Medium / High) and 60 or 120 fps. Edit controls: drag every button where you want it (separately for Eclipse's layout), with size, opacity and Reset. A step-by-step tutorial on the Docks quay the first time you play (arrows point at each button; skippable, and replayable from Pause › Settings), a How to play screen with pictures of both button layouts, Credits for every classmate, and Start a new game (with a confirm). Debug overlay (three-finger tap or the ` key): FPS, frame graph, draw calls, triangles, entities, ping and a Stress test button
- [x] Stage 18: multiplayer (opt-in; nothing goes online until you tap MULTIPLAYER and say yes). Host a game for up to 15 players and share the 5-number room code; friends join with the big keypad. In the lobby everyone picks a nickname (bad words filtered) and a hero; the host can remove players and taps START. Host settings: co-op free roam or PvP arena (Docks container yard, Downtown rooftops, Park funfair, Industrial factory, Sky Fortress; free-for-all or two teams; knockouts to win and time limit), allow Eclipse (on in co-op, off in PvP by default), friendly fire and typed chat. Co-op: enemies scale with players, name tags, health bars, minimap dots and edge arrows, revive a knocked-out teammate by holding ACTION next to them (or they get up at the nearest lit beacon after 10 s), and a TEAM ultimate when everyone's ultimate is charged. PvP: 3 s respawn, scoreboard, winner screen with the winner's catchphrase. Messages (💬 in the lobby and the game): send to the whole lobby or tap a player's name for a private message only they see (🔒, passed on by the host but only shown to the two of you); the conversation stays from the lobby into the game, tap someone's message to answer them privately, and the button shows how many messages are unread. Tap the 🗑 on your own message and then "Delete?" to remove it for everyone who got it (only the sender can). Rude words are starred out on your own screen while Settings › Multiplayer chat › Filter rude words is on (it is by default); nicknames are always filtered. Also quick chat (Help!, Over here!, Nice one!, Let's go!, 👍, 😂, to everyone or one player) and, in a game, shout your catchphrase. The host's iPad runs the world and sends small binary snapshots 20 times a second (only what's near each player); other heroes and enemies are drawn 100 ms behind so they move smoothly. Uses PeerJS (WebRTC); if a school network blocks that, run the relay in `server/` (`cd server && npm install && npm start`) and open the game once with `?relay=wss://your-relay` (or build with `VITE_RELAY_URL`). Debug: `?peerserver=host:port` uses your own PeerJS server, `?peerdebug` logs connection details
- [x] Stage 19: audio, all synthesised with the Web Audio API (no sound files). Punches, heavy hits, blocks, swings, energy shots, enemy gunfire, lasers, shockwaves, explosions, knockouts, jumps and landings, getting hurt, pickups, data shards, level-ups, alerts, event wins and fails, beacons, ultimates, Eclipse's TIME FREEZE wind-down and SUPERNOVA, the TEAM ultimate and chat blips. Sounds near the camera are positional (quieter further away, panned left/right). Music is a little sequencer with its own key, tempo and instruments for the title screen, every district, the Sky Fortress and boss fights; a combat layer (drums, driving bass, fast arpeggios) fades in when enemies are on to you. Each district also has its own background (sea wash and gulls, city hum and horns, park birds, factory rumble and clanks, wind up high). Music and sound volume are in Settings; the debug overlay shows the audio state
- [x] Stage 20: Home Screen app and offline play. A web manifest (full screen, landscape), Apple Home Screen tags and an app icon drawn in code (`node scripts/make-icons.cjs` regenerates `public/icons/`). A service worker, written by the build with the list of every game file, keeps the whole game on the iPad after the first visit, so it plays with no internet (single player; multiplayer needs a connection). New builds replace the old copy automatically. In Safari a small tip on the title screen shows how to Add to Home Screen. Debug: `?nosw` skips the service worker

- [x] Stage 21: final polish, performance pass and this guide
- [x] Phones: the whole interface scales to fit iPhone and Android screens (see Phones above)
- [x] Multiplayer game modes: the host picks Free roam (co-op), PvP arena, Hide & seek or Saboteur (an original social-deduction game: secret saboteur, tasks, reports, council votes). See Game modes above
- [x] Destructible buildings: every hero attack that hits a building wears it down (a BUILDING health bar appears at the top of the screen, CRACK! and CRUMBLING! show how close it is, and badly damaged buildings smoke). When its health runs out the building collapses: it breaks into jagged slabs that fall, bounce and pile up in a cloud of dust, anyone underneath gets knocked flat, and a heap of rubble you can climb is left behind. About a minute later it is rebuilt. Small houses fall in about 15 punches, big blocks and towers take a real fight (ultimates and Eclipse's thrown buildings help). Damage you stop dealing heals after 25 seconds. Landmarks can't be destroyed. In multiplayer a collapse happens for everyone
- [x] Audit and fixes: every hero's powers retested (Vexmor's lightning, missiles, rock throw and trap orbs now find their target; Curry Muncher's 67 STORM rains on the enemies in range; small heroes' punches close the gap; Eclipse's WARP stays on for chained warps); hold ATTACK to charge a heavy attack; and the parts of the original plan that were missing: day/night cycle (Settings and a co-op host setting: cycle, always day or always night; lit windows, street lamps and neon after dark, different enemies at night), blimps and drone patrols, the elevated train (land on its roof to ride the loop; platform behind the station), a rideable Ferris wheel and rollercoaster, subway stations in every district (fast travel underground), the Outskirts race with checkpoint rings and a best time, breakable quarry boulders, window-cleaner cradles, plants that wilt in Owais' MEGA BREATH, Eclipse's ∞ health bar, victory poses, and single-player VICTORY and GAME OVER screens
- [x] The big update:
  - **Fighting:** DODGE (dodge just before a hit for a PERFECT DODGE: slow motion and a stronger counter), takedowns on worn-out enemies, style ranks and longer combos, lock-on that hops to the next enemy.
  - **A second special for every hero** with the normal buttons: Orbit 67, Mighty roar, Relish bomb, Sunfall, Thunderbolt, Super hiccups and Time echo (Vexmor and Eclipse already have seven powers).
  - **Things to do:** 20 activities on the map (street races, sky races, rooftop runs, errands, balloon hunts and survival) with bronze, silver and gold medals; three daily challenges; achievements; hero mastery; and new events (bomb scare, meteor shower, elite squad).
  - **Enemies:** medics, bombers, ninjas and captains, five kinds of elite (they wear a crown), eight wanted villains with their own moves, and a signature attack for each story boss from its second phase.
  - **Journal and wardrobe** (title screen and pause menu): records, wanted posters, and hats and trails bought with coins.
  - **Emotes**, **photo mode** (poses, filters, frames, time of day; saves or shares the picture) and **weather** (sun, cloud, fog, rain and thunderstorms, the same for everyone in a multiplayer game; Settings › Weather fixes it).
  - **Multiplayer:** City race, King of the hill and Crown chase.
  - Two more upgrade branches: Reflexes and Fortune.

## Controls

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
| Special / Ultimate / Move ability | buttons (hold SPECIAL for beams and sprays) | K / L / Shift | Y / RT / B |
| Second special | Button above SPECIAL | H | LB |
| Punch (Glizzy Gobbler, Curry Muncher, Eclipse; everyone else punches with ATTACK) | PUNCH | N (Eclipse: J too) | D-pad right |
| Sprint (stays on until you stop) | SPRINT | Z | click the left stick while moving |
| Smash through a building (every hero) | SPRINT straight at it, or fly at it at speed; the hole stays open for about 45 seconds | | |
| Dodge | DODGE | X | RB (Eclipse: D-pad down) |
| Emotes | Face button (top right) | B | |
| Vexmor: switch special / shield | CYCLE / hold SHIELD | Q / F | LB / D-pad right |
| Eclipse: fly, nova, slam, blast, warp, grip, freeze | his own buttons; WARP then tap where to go (tap WARP again to warp straight ahead) | 1-7 | own mapping |
| Eclipse: control time | FREEZE stops it; SLOW and FAST change how fast the city runs (tap again for normal); hold REWIND to play the last ten seconds backwards | 3, 9, 0, hold 8 | LB; hold LT and press D-pad down, right, left |
| Eclipse: shadow powers | four buttons switch power type (ECLIPSE, SHADOW, COSMOS, RUIN); SHADOW: ARMY calls the shadow soldiers, ARISE adds enemies knocked out nearby (saved, no limit; 24 to 50 stand on the street at once depending on the device, beaten ones re-form and waiting ones step up; Stat control sets a number or ∞), GUARD / HUNT / HOLD orders them, SWAP trades places with one, SPIKES, GRASP, SHADE (completely invisible to other players) hides him, GLOAM is a giant, TOTALITY (nobody can get in or out) puts the sun out | U, then 3, 5, 9, 4, 6, 2, 0, 8, 7 | hold LT and press D-pad up, then the same buttons |
| Eclipse: cosmos powers | tap COSMOS: FARAWAY (shots and enemies slow down the nearer they get and never arrive), SINK (a dark star that drags enemies, cars and rubble in and goes where he looks), FLARE (throws everything away), CORONA (both at once: a big eclipse that goes through buildings), STARWELL (solid black from outside; inside, a black hole and open space, and whoever is in there can only stare), ALL-SEE (everyone, through walls), BLINK (straight to whoever he looks at), MEND (heals), CRUSH (heavier punches, now and then a BLACKOUT) | same keys as his other pages | same buttons |
| Eclipse: ruin powers | tap RUIN: SLICE (rapid cuts nobody can see, only the wound), CARVE (close up, hits harder the tougher they are), WEB (cracks the ground all round), PYRE (an arrow of fire), SPLIT (one long cut through whole buildings), SHRINE (a black shrine that shreds everything in range; PYRE burns twice as wide while it stands), POUNCE (dash through a crowd), REGROW (heals), LEARN (turns the ring on his back one notch, so the last attack that hit him hurts less) | U steps through the types, same keys as his other pages | same buttons |
| Eclipse: titan | TITAN grows him to 60 m until it is tapped again (SHRINK): PUNCH, STOMP, GRAB / THROW a building, hold BEAM, ROAR, LEAP. Buildings he walks into come down and are rebuilt about a minute later; landmarks stop him | Y, then N, 6, 2, hold 5, 7, 1 | hold LT and click the right stick, then the same buttons |
| Eclipse: super speed | keep the stick pushed all the way, running or flying; run at a building to go straight up it, or off the quay to run across the sea; hold PUNCH for a blur of punches (Stat control switches it off) | hold W | hold the left stick over |
| Eclipse: Stat control and outfits | the sliders button next to the emotes (only he has it): power, speed, jump, health, shield, soldiers, and a switch between his new look and his original armour, which friends see too | same button | same button |
| Eclipse: the ring | learns every kind of attack that hits him: each lit moon means that attack hurts less, and at six it does nothing; a new kind starts from zero, and it forgets after 30 s or a knockout. Only matters with the orbit shield off | automatic | automatic |
| Lock on | Tap an enemy (tap again to release) | | |
| Pause | Pause button or two-finger tap | P / Esc | Start |

Add `?play` to the URL to skip straight into the city (with `?hero=`), `?select` to open character select, and `?arena` to use the stage 3 test arena instead.
With `?debug` (or the backquote key / a three-finger tap), the **Next hero** button cycles through all nine heroes; `?hero=helion` etc. picks one at start (ids: glizzy, vexmor, ghallung, kid, helion, owais, eclipse, timepuh, curry). Ultimates charge slowly over time until enemies arrive.
