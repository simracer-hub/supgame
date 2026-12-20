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
