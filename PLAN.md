# Novaport Heroes — Build Plan

Working title: **NOVAPORT HEROES** (original IP; no Marvel/DC names, costumes or logos).
Target: iPad Safari, landscape, 60fps (120 optional), offline single player, opt-in P2P multiplayer.

---

## 1. File structure

```
/index.html                 viewport meta, safe areas, UI root, "rotate your iPad" overlay
/vite.config.js             Rapier WASM + worker bundling, service-worker generation
/public/manifest.json       PWA (icons generated at build time by a small node script)
/scripts/gen-icons.mjs      draws the app icon with node-canvas-free SVG -> PNG
/src
  main.js                   boot: tap-to-start -> loading/warm-up -> title
  core/loop.js              fixed 60Hz step + render interpolation, dt clamp
  core/pool.js              generic object pools
  core/events.js            tiny event bus (no per-frame allocations)
  core/math.js              scratch vectors/quats, seeded RNG
  renderer/renderer.js      WebGLRenderer, quality tiers, dynamic resolution, context loss
  renderer/post.js          FXAA + lightweight bloom (half-res, Medium/High only)
  renderer/materials.js     shared MeshToonMaterial palette, gradient ramps, outline material
  renderer/textures.js      canvas textures: windows, signs, halftone, "67", logos
  camera/thirdPerson.js     damped follow, collision pull-in, speed FOV, lock-on
  camera/firstPerson.js     eye height per hero, look limits, head bob (opt), transitions
  camera/cinematic.js       scripted shots for ultimates, intros, bosses, KOs
  camera/shake.js           trauma-based shake scaled by settings
  world/chunks.js           256 m grid of chunks, time-sliced build/stream, LOD swap
  world/map.js              district layout data (pure data, easy to extend)
  world/districts/*.js      one generator per district (docks, oldtown, downtown, ...)
  world/buildings.js        procedural building kit -> merged geometry per chunk
  world/props.js            instanced props: lamps, trees, containers, benches
  world/underground.js      subway tunnel ring, sewers, bases (separate "layer" chunks)
  world/sky.js              sky dome, sun, clouds, blimps, day/night
  world/train.js            elevated loop train (rideable) + subway fast travel
  world/destructible.js     building pieces -> debris -> 30 s rebuild
  physics/worker.js         Rapier world in a Web Worker (dynamic bodies)
  physics/physics.js        main-thread proxy: SharedArray/transferable state buffers
  physics/staticCollide.js  main-thread static collision (AABB grid) for heroes & camera
  entities/civilians.js     instanced crowds, flee/cheer/cough states, AI LOD
  entities/traffic.js       lane-following cars (instanced), stop for fights, physics on hit
  entities/enemies/*.js     grunt, gunner, brute, drone, sniper, district types, bosses
  entities/ai.js            patrol/chase/attack/retreat/backup, flow-field nav per chunk
  entities/spatialHash.js   uniform grid for queries
  entities/pickups.js       health, power boost, invincibility
  heroes/heroBase.js        shared controller, stats, state machine, upgrade hooks
  heroes/rig.js             primitive-built rig + procedural animation blending
  heroes/fpArms.js          first-person arm models (separate scene/overlay pass)
  heroes/glizzy.js  vexmor.js  ghallung.js  kid.js  helion.js
  heroes/owais.js   eclipse.js timepuh.js   curry.js
  heroes/registry.js        list of heroes (adding a hero = 1 file + 1 line)
  combat/combat.js          hit detection, hit-stop, knockback, combo, auto-aim
  combat/effects.js         pooled particles, beams, shockwaves, POW pops, damage numbers
  input/touch.js            multi-touch by identifier, floating joystick, camera drag
  input/buttons.js          button layouts (default + Eclipse), edit mode, left-handed
  input/gamepad.js  input/keyboard.js  input/inputState.js (frame-latched snapshot)
  missions/events.js        random events + waypoints + threat level
  missions/story.js         3 arcs, dialogue, boss phases
  missions/collectibles.js  50 data shards, beacons, fog of war
  progression/save.js       localStorage autosave, XP, upgrade trees, colour schemes
  network/net.js            PeerJS host/join, room codes, channels, relay fallback
  network/protocol.js       binary packing (DataView), delta compression, interest mgmt
  network/predict.js        client prediction + reconciliation, 100 ms interp buffer
  network/modes.js          co-op & PvP rules, scoring, host settings
  network/chat.js           text messages + quick chat: send, host re-filter, rate limit, relay
  network/chatFilter.js     bad-word / personal-info filter (shared by sender and host)
  audio/audio.js            Web Audio graph, positional panners, voice limits
  audio/synth.js            pre-rendered SFX buffers (OfflineAudioContext at load)
  audio/music.js            step-sequenced music, explore/combat layers, per district
  ui/*.js + ui/styles.css   all screens as HTML/CSS overlays; HUD with dirty-checking
  ui/chatPanel.js           chat panel, message toasts, speech bubbles, mute list
  debug/debug.js            FPS, frame graph, draw calls, tris, entities, ping, stress test
/server/relay.js            ~100-line `ws` WebSocket relay (rooms by code)
/server/package.json
README.md
```

## 2. Rendering setup

- `WebGLRenderer({ antialias:false, powerPreference:'high-performance' })`, sRGB output, ACES-free (toon look).
- **Toon look:** `MeshToonMaterial` with a shared 3-step gradient ramp; ~40 shared materials total (palette per district via vertex colours, not new materials).
- **Outlines:** inverted-hull (back-face, scaled) only on heroes, enemies and key props. Buildings get dark edge lines baked into their canvas textures + fog, which keeps draw calls low.
- **Bloom:** half-res, 1 blur level, emissive-threshold. Off on Low.
- **Shadows:** one 1024 directional shadow map that follows the player, only heroes/enemies/large props cast. Off on Low.
- **Quality tiers:** pixel ratio cap 1.0 / 1.5 / 2.0, draw distance, crowd counts, bloom/shadow toggles. Auto tier picked from GPU string + a 1 s benchmark during loading; drops a tier if fps stays low for ~5 s.
- **Dynamic resolution:** render scale 0.6–1.0 adjusted on a smoothed frame time.
- **First-person arms:** rendered in a second tiny scene with its own camera after the main pass (depth cleared), so they never clip into walls and cost ~2–4 draw calls.

## 3. World / chunk system

- City is 1536 m × 1536 m → **6 × 6 grid of 256 m chunks** (+ an outer ring of cheap "horizon" hills/fog).
- Each chunk, built during loading, becomes: 1 merged building mesh (LOD0), 1 low-poly box LOD1, a few `InstancedMesh`es (windows emissive, props, trees), and static collision AABBs in a grid.
- Build is **time-sliced** (≤4 ms per frame) via a generator queue; the loading screen builds the start district fully and the rest streams in behind the title/intro.
- Visibility: chunks within radius are shown with LOD0, further LOD1, beyond fog distance hidden. Frustum culling per chunk.
- Underground is a separate layer of chunks at y < 0 only shown when the player is below ground (or near an entrance), so it costs nothing above ground.
- Sky Fortress is its own chunk at y ≈ 400 above Skyscraper Heights, loaded once Arc 3 unlocks.

## 4. Map layout data (`world/map.js`)

```
          x: -768 ............................................ +768
 z:-768   [    sea    ][ Skyscraper Heights (N) ]                     Sky Fortress above Heights
          [    sea    ][Docks][Old Town][Downtown][Industrial][Outskirts]
 z:+768   [    sea    ]      [ Novaport Park (S) ]
```
Each district entry: bounds polygon, palette, building style params (height range, density, roof props), music key, enemy table (day/night), beacon position, event spawn points, easter-egg landmarks. Edges blend by lerping palette/height across a 40 m band. Adding a district = one generator file + one data entry.

## 5. Physics

- **Heroes & enemies:** custom kinematic controllers on the main thread (capsule vs. static AABB grid + ground heightmap). Deterministic and instant → good for touch feel and netcode prediction.
- **Rapier in a Web Worker** for dynamic bodies only: cars hit by heroes, debris, throwable objects, grabbed buildings. Main thread sends impulses/spawns; worker steps at 60 Hz and posts back a transferable `Float32Array` of positions/rotations; main thread interpolates. Fallback to main-thread Rapier if workers/WASM fail.
- Hard caps: 64 dynamic bodies (Low 32); oldest debris sleeps and fades first. Large throws use a few big compound chunks rather than many small bodies.
- Toxic pools, water, kill-planes handled as triggers in the main-thread grid.

## 6. Hero model & animation system

- `rig.js` builds a hierarchy (hips → spine → chest → head, shoulders → upper/lower arm → hand, legs) from primitives; each hero file supplies part shapes, colours and attachments (cape, debris ring, gears, floating 6/7s).
- Each hero's static parts are merged per bone → ~10–14 draw calls per hero, plus 1 instanced particle mesh.
- **Procedural animation:** pose functions (idle, run, jump, fly, attack variants, hit, victory, signature poses) output bone rotations; a blender cross-fades weights. No keyframe data needed.
- LOD: far heroes/players drop to a merged single-mesh version; very far → coloured capsule + name tag.
- Hero file exports: `{ id, name, createdBy, look, backstory, catchphrase, stats, abilities[], build(rig), fpArms(), controller overrides, powers{ basic, special, move, ultimate }, upgrades, colourSchemes[3] }`.

## 7. Input & camera

- **Input** is latched once per frame into an `InputState` (no events reach gameplay directly). Touch: each pointer id is classified on touch-down as joystick / camera / button. Buttons fire on down with an 8-frame input buffer. Gamepad + keyboard write to the same state; on-screen controls hide when they're used.
- **Eclipse layout** swaps the button set; GRIP/WARP targeting turns a *tap* on the world into a raycast (drag still rotates).
- **Third person:** spring-damped orbit; sphere-cast against static grid to pull in; FOV +8° at speed; distance grows with altitude; lock-on keeps target framed.
- **First person:** eye height from hero data; pitch ±85°; body hidden via layer mask; arms overlay; crosshair raycast every frame drives aim assist and GRIP/WARP "button-again" targeting. Camera is never rolled; spins/rolls/rewinds are shown with screen effects (speed lines, tint, vignette).
- **Transitions:** 0.35 s eased zoom between views; cinematic shots temporarily take over then return to the stored view.

## 8. Performance strategy (top priority)

- Fixed 60 Hz simulation, render interpolation, dt clamp at 100 ms.
- **Zero allocation in the loop**: module-level scratch vectors, pooled everything (enemies, civilians, cars, projectiles, particles, debris, damage numbers, POW sprites, net messages). A debug check counts allocations via `performance.memory` where available.
- Instancing for windows, lamps, trees, crowds, cars, debris, particles, flying 6s/7s; merged static geometry per chunk. Budget: <150 draw calls, <300k triangles (shown live in debug).
- Warm-up: `renderer.compile()` on a scene containing every material/effect/hero/arms, then render one offscreen frame with all pooled effects visible.
- AI LOD: near = every tick, mid = every 4th tick, far = every 15th, beyond = despawned.
- HUD: values dirty-checked, DOM writes batched once per frame, no layout reads.
- Heavy moments (Supernova, Black Hole, 67 Storm, Mega Breath, 10/10 Baddie, building throw) use pre-allocated instanced effects + simplified physics.
- Debug **stress test** button: max enemies + Supernova + building throw + 67 Storm, logging min fps for both views.

## 9. Networking design

- **Nothing connects** until the player picks Multiplayer and confirms. PeerJS is dynamically `import()`ed at that point, and torn down fully on leave.
- Host peer id = `nvp-` + 5-char room code (no ambiguous chars). Joiners connect to it; no public listing.
- Two data channels per client: **unreliable/unordered** (input @ 60 Hz batched to 30 Hz, snapshots @ 20 Hz) and **reliable** (joins, hero picks, hits, events, chat presets, kicks).
- **Binary protocol** with `DataView`: quantised positions (16-bit per axis within chunk), 8-bit yaw, delta vs. last acked snapshot, interest management (only entities within ~200 m of each client).
- **Client prediction** for own hero (same deterministic controller), reconciliation by replaying unacked inputs. Others: 100 ms interpolation buffer.
- Host-authoritative hits; local attacks show instantly, host confirms damage.
- **Relay fallback:** if WebRTC fails within ~8 s, connect to `/server/relay.js` over WebSocket with the same room code and binary messages.
- Host leaving → everyone gets a clear "Host left" screen, XP/unlocks saved locally.

## 9a. Multiplayer messaging

Text messaging for players in the same room. It sits alongside the quick-chat wheel and replaces the earlier "no free-text chat" rule, with child-safety limits built in.

**Where it appears**
- **CHAT button** (speech-bubble icon) in the top bar during multiplayer, next to quick chat. Also in the lobby, so players can talk while picking heroes.
- **Chat panel** slides in from the left and keeps clear of the right-side controls. It shows the last 50 messages, each with the sender's nickname in their hero colour and a hero icon. Text is large and readable on iPad. The text box uses the iPad keyboard, plus an emoji row.
- While the panel is open, only your own hero's controls pause (multiplayer never pauses the game) and your hero shows a "typing…" bubble to others.
- With the panel closed, new messages pop up as toasts in the top-left for 5 seconds, plus a small speech bubble above the sender's hero if they're on screen. An unread badge sits on the CHAT button.
- **Channels:** *All* and *Team* (Team only in PvP Team battle). Co-op uses All.
- System lines in the same log: "Sam joined", "Ali was knocked out", "Host kicked a player".

**Safety (it's for a class)**
- Host setting **Text chat: ON / Quick chat only** (default ON). With Quick chat only, the panel shows just the presets and emotes.
- Messages are limited to 80 characters, and there are no private messages: everything goes to the whole room or team.
- A bad-word filter replaces matches with `***`. It catches leetspeak, spacing and repeated letters ("b a d", "b4d", "baaad").
- Links, email addresses, phone numbers and @handles are blocked, so personal contact details can't be shared.
- Rate limit: 1 message every 2 seconds and at most 5 in 20 seconds. Repeating the same message is blocked.
- **The host filters every message again before relaying it**, so a modified client can't get around the filter.
- Each player can tap a nickname to **mute** that player for themselves. The host can mute a player for everyone, or kick them.
- Messages are kept only in memory for the current game. They're never saved or uploaded, and they're cleared when you leave.

**Network**
- Sent on the **reliable** channel: `CHAT {senderSlot:u8, channel:u8, flags:u8, text:utf8}`. The host checks, filters and rebroadcasts each message (to the team only for Team messages), so peers never message each other directly. It works the same over the WebSocket relay fallback.
- Quick-chat presets and the catchphrase shout use the same message type with a preset id instead of text, which keeps them tiny.

**Other input**
- Keyboard: **Enter** opens chat and sends, **Esc** closes it. **T** still opens the quick-chat wheel, and keys typed in the text box never reach the game.
- Controller: D-pad down opens the quick-chat wheel. Its "Type message…" option opens the panel with the on-screen keyboard.

## 10. Core systems

- **Combat:** hit spheres vs. spatial hash, forgiving radii, hit-stop (40–80 ms), knockback tumble, combo counter, POW pops, damage numbers, telegraph glow on enemy wind-ups, soft auto-aim cone.
- **Enemies:** grunts, gunners, shielded brutes, drones, snipers + district types (dock smugglers, factory bots, park monsters, fortress guards). Knocked out, never killed.
- **Events:** robberies, muggings, runaway cart, burning tower, drone raids, monster escapes, ride malfunctions, car chases; alerts + 3D waypoint + distance; threat level scales spawns.
- **Map:** rotating minimap (canvas, redrawn at 10 Hz), full map with pan/pinch, fog of war, beacons (fast travel + hero swap), 50 data shards.
- **Story:** 3 arcs with original villains, speech-bubble dialogue, cinematic intros, multi-phase bosses in the Docks yard, factory floor and Sky Fortress throne room.
- **Progression:** XP, levels, per-hero upgrade trees, 2 alt colour schemes per hero, autosave on interval + visibilitychange.
- **Audio:** all SFX synthesised and pre-rendered to buffers at load; procedural music with explore/combat layers and district variations; positional panners for nearby sounds with a voice cap.
- **PWA:** manifest, generated icons, service worker precaching the build for offline play.

## 11. Build stages (each run + checked in an emulated iPad Pro landscape viewport)

1. Vite + Three.js setup, fixed-timestep loop, loading/warm-up screen
2. Touch controls + third-person camera
3. Test hero moving around a flat test area
4. World chunks + district layout + buildings → **PERF CHECK**
5. Movement & traversal (run, jump, fly, wall-run, rooftops)
6. Heroes 1–6, 8, 9
7. Character select + backstories + hero intros
8. First-person mode (camera, arms for every hero, crosshair, comfort)
9. Combat → **PERF CHECK**
10. Enemies/AI
11. Civilians, traffic, physics objects
12. Eclipse (layout, redacted card, intro, FP arms) → **PERF CHECK (stress, both views)**
13. Random events
14. Minimap, full map, beacons, fast travel
15. Missions + bosses
16. Progression/saving
17. UI/menus/settings → **PERF CHECK**
18. Multiplayer: opt-in menus/lobby/codes → sync + prediction → co-op → PvP → quick chat + messaging → relay → **PERF CHECK**
19. Audio
20. PWA
21. Final polish + performance pass, README

## Notes / honest constraints

- This is a very large build. I'll deliver it in stages across several working sessions, committing and pushing each stage to `claude/dazzling-keller-gs5eta` so you can try it as it grows.
- My testing here is headless Chromium with iPad emulation (touch + viewport), which checks correctness and relative performance but not real iPad GPU speed. The auto-quality and dynamic-resolution systems are there to cover the gap; real-device numbers from you will help tune them.
- Multiplayer uses the free public PeerJS signalling server; school networks sometimes block WebRTC, which is why the relay fallback exists. I can test it here with multiple browser tabs.
