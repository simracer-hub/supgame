# Novaport Heroes

An original 3D open-world superhero game for iPad (Safari, landscape), built with Three.js and Vite. Heroes designed by our class.

> Work in progress. See `PLAN.md` for the full design and build stages.

## Run it

```bash
npm install
npm run dev      # dev server, also reachable from an iPad on the same Wi-Fi (use the Network URL)
npm run build    # static site in dist/
npm run preview  # serve the built site
```

## Debug mode

Add `?debug` to the URL, press the backquote key (`` ` ``), or tap with three fingers. The overlay shows FPS, a frame-time graph, CPU time, draw calls, triangles, render scale and quality tier.

## Build progress

- [x] Stage 1: Vite + Three.js setup, fixed-timestep loop, loading screen and shader warm-up
- [x] Stage 2: touch controls (floating joystick, camera drag, button arc, two-finger pause), keyboard/mouse and controller input, third-person camera
- [x] Stage 3: test hero moving around a flat test area (run, jump, double jump, steps, ramps, walls)
- [x] Stage 4: Novaport City: 8 districts, roads, sea, landmarks and hero beacons, chunked meshes with distance LOD (perf check: < 140 draw calls, < 130k triangles on the high tier)

## Controls so far

| Action | iPad | Keyboard | Controller |
|---|---|---|---|
| Move | Left thumb anywhere on the left half | WASD / arrows | Left stick |
| Look | Drag on the right half | Mouse (click to capture) | Right stick |
| Jump / double jump | JUMP | Space | A |
| Attack | ATTACK | J / left click | X |
| Special / Ultimate / Move ability | buttons | K / L / Shift | Y / RB / B |
| Lock on | Tap an enemy (tap again to release) | | |
| Pause | Pause button or two-finger tap | P / Esc | Start |

Add `?play` to the URL to skip straight into the city, and `?arena` to use the stage 3 test arena instead.
