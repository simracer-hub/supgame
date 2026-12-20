// Novaport Heroes: entry point.
// Boot flow: tap to start (unlocks audio) -> loading + warm-up -> title.
import './ui/styles.css';
import { Loop } from './core/loop.js';
import { settings } from './core/settings.js';
import { on } from './core/events.js';
import { measureRefreshRate, isTouch } from './core/device.js';
import { GameRenderer } from './renderer/renderer.js';
import { invalidateAllMaterials } from './renderer/materials.js';
import { windowTexture, windowLitTexture, groundTexture, halftoneTexture, toonRamp, allTextures } from './renderer/textures.js';
import { showTapToStart, LoadingScreen, showTitle, showGlLost } from './ui/screens.js';
import { toast } from './ui/dom.js';
import { unlockAudio, playUiPop, suspendAudio, resumeAudio } from './audio/audio.js';
import { DebugOverlay } from './debug/debug.js';
import { buildTestScene } from './world/testScene.js';

// ---------------------------------------------------------------------------
// iPad hardening: no page scrolling, pinch zoom, double-tap zoom, callouts.
// Elements with .scroll (long character cards) are allowed to scroll.
// ---------------------------------------------------------------------------
function hardenPage() {
  const block = (e) => {
    if (e.target.closest && e.target.closest('.scroll, .allow-pinch')) return;
    e.preventDefault();
  };
  document.addEventListener('touchmove', block, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('selectstart', (e) => {
    if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) e.preventDefault();
  });
  // Prevent double-tap zoom on iOS: a second touchend within 300 ms is cancelled.
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = performance.now();
    if (now - lastTouchEnd < 300 && !(e.target.closest && e.target.closest('input, textarea, .scroll'))) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function boot() {
  hardenPage();

  const params = new URLSearchParams(location.search);
  const debugEl = document.getElementById('debug');
  const debug = new DebugOverlay(debugEl);
  if (params.has('debug') || settings.debug) debug.toggle(true);

  // Skip the tap screen for automated tests (?autostart). Real players always tap.
  if (!params.has('autostart')) await showTapToStart();
  unlockAudio();
  playUiPop();

  // ----------------------------- loading -----------------------------
  const loading = new LoadingScreen();
  const steps = [];
  let world = null;
  let gr = null;
  let refresh = 60;

  steps.push(['Checking your device', async () => {
    refresh = await measureRefreshRate();
  }]);
  steps.push(['Starting the graphics engine', async () => {
    gr = new GameRenderer(document.getElementById('stage'));
  }]);
  steps.push(['Painting textures', async () => {
    toonRamp(3);
    windowTexture();
    windowLitTexture();
    groundTexture();
    halftoneTexture('#ffd23f', '#e8323c');
  }]);
  steps.push(['Building Novaport City', async () => {
    world = buildTestScene();
  }]);
  steps.push(['Uploading textures', async () => {
    for (const t of allTextures()) gr.renderer.initTexture(t);
  }]);
  steps.push(['Compiling shaders', async () => {
    world.camera.aspect = window.innerWidth / window.innerHeight;
    world.camera.updateProjectionMatrix();
    await gr.compile(world.scene, world.camera);
    await gr.compile(gr.post.scene, gr.post.camera);
  }]);
  steps.push(['Warming up effects', async () => {
    // Render real frames (scene + every post pass) so nothing compiles or allocates
    // GPU memory the first time it is seen in-game.
    for (let i = 0; i < 3; i++) {
      world.update(1 / 60);
      world.render(1, 1 / 60, 0);
      gr.render(world.scene, world.camera);
      await nextFrame();
    }
  }]);

  for (let i = 0; i < steps.length; i++) {
    const [label, fn] = steps[i];
    loading.set(i / steps.length, label + '\u2026');
    await nextFrame(); // let the bar paint before heavy work
    try {
      await fn();
    } catch (err) {
      console.error(err);
      loading.set(i / steps.length, 'Something went wrong: ' + (err?.message || err));
      throw err;
    }
  }
  loading.set(1, 'Ready!');
  await nextFrame();
  loading.close();

  // ------------------------------ loop -------------------------------
  let camTime = 0;
  const loop = new Loop({
    update(dt) {
      world.update(dt);
    },
    render(alpha, dt) {
      camTime += dt;
      const cam = world.camera;
      const aspect = gr.width / gr.height;
      if (cam.aspect !== aspect) {
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
      }
      world.render(alpha, dt, camTime);
      gr.render(world.scene, cam);
    },
    endFrame(cpuMs, frameMs) {
      gr.govern(frameMs, cpuMs, loop.targetFps, frameMs / 1000);
      debug.frame(frameMs, cpuMs, frameMs / 1000, gr);
    },
  });
  loop.setTargetFps(settings.fps === 120 && refresh >= 120 ? 120 : 60);
  loop.start();

  debug.addProvider('entities', () => String(world.entityCount()));
  debug.addProvider('net', () => 'offline');
  debug.addProvider('display', () => `${refresh}Hz  target ${loop.targetFps}fps`);
  debug.addButton('Toggle tier', () => {
    const order = ['low', 'medium', 'high'];
    gr.applyTier(order[(order.indexOf(gr.tier.name) + 1) % 3]);
  });

  on('quality', (tier, shadowChanged) => {
    if (shadowChanged) invalidateAllMaterials();
    world.sun.shadow.mapSize.set(tier.shadowSize || 512, tier.shadowSize || 512);
    if (world.sun.shadow.map) {
      world.sun.shadow.map.dispose();
      world.sun.shadow.map = null;
    }
  });
  on('toast', (msg) => toast(msg));

  // Debug toggles: backquote key or three-finger tap.
  window.addEventListener('keydown', (e) => {
    if (e.key === '`') debug.toggle();
  });
  window.addEventListener('touchstart', (e) => {
    if (e.touches.length === 3) debug.toggle();
  }, { passive: true });

  // Pause + (later) autosave when the app goes to the background.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      loop.pause();
      suspendAudio();
    } else {
      loop.resume();
      resumeAudio();
    }
  });

  on('gl-lost', () => { loop.pause(); showGlLost(true); });
  on('gl-restored', () => { invalidateAllMaterials(); showGlLost(false); loop.resume(); });

  showTitle({});
  if (!isTouch) document.body.classList.add('no-touch');

  // Expose for automated checks / console debugging.
  window.__nvp = { loop, gr, world, debug };
}

boot();
