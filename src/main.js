// Novaport Heroes: entry point.
// Boot flow: tap to start (unlocks audio) -> loading + warm-up -> title.
import './ui/styles.css';
import { Loop } from './core/loop.js';
import { settings } from './core/settings.js';
import { playSting } from './audio/audio.js';
import { on } from './core/events.js';
import { measureRefreshRate, isTouch } from './core/device.js';
import { GameRenderer } from './renderer/renderer.js';
import { invalidateAllMaterials } from './renderer/materials.js';
import { windowTexture, windowLitTexture, groundTexture, halftoneTexture, toonRamp, allTextures } from './renderer/textures.js';
import { showTapToStart, LoadingScreen, showTitle, showGlLost } from './ui/screens.js';
import { toast, confirmBox } from './ui/dom.js';
import { openMultiplayer } from './ui/multiplayer.js';
import { unlockAudio, playUiPop, suspendAudio, resumeAudio, setMusic, setAmbience, setCombat, audioStats } from './audio/audio.js';
import { DebugOverlay } from './debug/debug.js';
import { City } from './world/city.js';
import { buildTestArena } from './world/testArena.js';
import { signTextures } from './world/landmarks.js';
import { PerspectiveCamera } from 'three';
import { Session } from './game/session.js';
import { Showcase } from './game/showcase.js';
import { requireEclipse, eclipseUnlocked } from './ui/eclipseLock.js';
import { feats } from './game/feats.js';
import { ACTIVITIES } from './game/activities.js';
import { showJournal } from './ui/journal.js';
import { showHeroSelect } from './ui/heroSelect.js';
import { HeroIntro } from './ui/heroIntro.js';
import { HEROES } from './heroes/registry.js';
import { beginFrame as inputBeginFrame } from './input/inputState.js';
import { KeyboardMouse } from './input/keyboard.js';
import { GamepadInput } from './input/gamepad.js';
import { readSave, clearSave } from './game/saveGame.js';
import { showSettings, showHowTo } from './ui/settings.js';
import { showEditControls } from './ui/editControls.js';
import { storyState } from './missions/story.js';
import { updateUiScale } from './ui/uiScale.js';
import { mapState } from './map/mapState.js';
import { progress } from './game/progress.js';

// ---------------------------------------------------------------------------
// iPad / phone hardening: no page scrolling, pinch zoom, double-tap zoom, callouts.
// Elements with .scroll (long character cards) are allowed to scroll.
// ---------------------------------------------------------------------------
function hardenPage() {
  const block = (e) => {
    if (!e.cancelable) return; // a scroll already under way can't be stopped
    if (e.target.closest && e.target.closest('.scroll, .allow-pinch')) return;
    // phones: menu panels that don't fit the screen scroll
    if (e.target.closest && document.documentElement.classList.contains('phone') && e.target.closest('.screen > .panel')) return;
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

// Phones: shrink the HUD and menus to fit (see ui/uiScale.js). Before any UI is built.
updateUiScale();
window.addEventListener('resize', updateUiScale);
window.visualViewport?.addEventListener('resize', updateUiScale);

async function boot() {
  hardenPage();

  const params = new URLSearchParams(location.search);
  const debugEl = document.getElementById('debug');
  const debug = new DebugOverlay(debugEl);
  if (params.has('debug') || settings.debug) debug.toggle(true);

  // Skip the tap screen for automated tests (?autostart). Real players always tap.
  // Audio must be unlocked synchronously inside the tap handler (iOS rule).
  if (!params.has('autostart')) {
    await showTapToStart(() => {
      unlockAudio();
      playUiPop();
    });
  }

  // Two modes: the title fly-over and a play session. The loop calls whichever is active.
  // Title: a slow helicopter orbit over Downtown and the Heights.
  let camTime = 0;
  const titleMode = {
    update(dt) { world.update(dt); },
    render(alpha, dt) {
      camTime += dt;
      const cam = titleCam;
      const aspect = gr.width / gr.height;
      if (cam.aspect !== aspect) {
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
      }
      const a = camTime * 0.045 + 0.6;
      cam.position.set(Math.cos(a) * 210, 95 + Math.sin(camTime * 0.1) * 20, -160 + Math.sin(a) * 210);
      cam.lookAt(0, 70, -220);
      world.aimSun(cam.position.x * 0.5, 0, -160 + (cam.position.z + 160) * 0.5);
      world.stream(cam.position);
      gr.render(world.scene, cam);
    },
    entityCount: () => world.entityCount(),
  };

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
  let session = null;
  let loop = null;
  const keyboard = new KeyboardMouse(document.getElementById('ui'));
  const gamepad = new GamepadInput();
  steps.push(['Laying out Novaport City', async () => {
    world = new City();
    world.setTier(gr.tier);
  }]);
  steps.push(['Building the districts', async (setSub) => {
    // Time-sliced so the loading bar keeps moving.
    while (!world.buildStep(30)) {
      setSub(world.buildProgress);
      await nextFrame();
    }
  }]);
  const titleCam = new PerspectiveCamera(58, 16 / 9, 0.5, 2600);
  steps.push(['Getting the hero ready', async () => {
    // The loop is created now so the session can pause/resume it.
    loop = new Loop({ update: () => {}, render: () => {} });
    session = new Session(gr, loop, keyboard, params.has('arena') ? buildTestArena() : world);
  }]);
  let unwarmHeroes = null;
  const showcase = new Showcase();
  steps.push(['Suiting up every hero', async () => {
    unwarmHeroes = session.prewarmHeroes();
    showcase.prewarm();
    showcase.fx.warm(0, 1, 0);
    const s = session.arena.spawn;
    session.fx.warm(s.x, s.y + 1, s.z);
  }]);
  steps.push(['Uploading textures', async () => {
    for (const t of allTextures()) gr.renderer.initTexture(t);
    for (const t of signTextures) gr.renderer.initTexture(t);
  }]);
  steps.push(['Compiling shaders', async () => {
    titleCam.aspect = window.innerWidth / window.innerHeight;
    titleCam.updateProjectionMatrix();
    world.showAll();
    await gr.compile(world.scene, titleCam);
    session.camera.aspect = titleCam.aspect;
    session.camera.updateProjectionMatrix();
    if (session.scene !== world.scene) await gr.compile(session.scene, session.camera);
    await gr.compile(gr.post.scene, gr.post.camera);
    await gr.compile(showcase.scene, showcase.camera);
  }]);
  steps.push(['Warming up effects', async () => {
    // Render real frames (scene + every post pass) so nothing compiles or allocates
    // GPU memory the first time it is seen in-game.
    for (let i = 0; i < 3; i++) {
      titleMode.update(1 / 60);
      titleMode.render(1, 1 / 60);
      session.update(1 / 60);
      session.render(1, 1 / 60);
      showcase.update(1 / 60);
      showcase.render(gr);
      await nextFrame();
    }
    unwarmHeroes();
    showcase.hideAll();
  }]);

  for (let i = 0; i < steps.length; i++) {
    const [label, fn] = steps[i];
    loading.set(i / steps.length, label + '\u2026');
    await nextFrame(); // let the bar paint before heavy work
    try {
      await fn((f) => loading.set((i + f) / steps.length, label + '\u2026'));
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
  let mode = titleMode;
  loop.hooks = {
    beginFrame() {
      gamepad.poll(loop.lastFrameDt || 1 / 60);
      inputBeginFrame(loop.lastFrameDt || 1 / 60);
    },
    update(dt) { mode.update(dt); },
    render(alpha, dt) { loop.lastFrameDt = dt; mode.render(alpha, dt); },
    endFrame(cpuMs, frameMs) {
      gr.govern(frameMs, cpuMs, loop.targetFps, frameMs / 1000);
      debug.frame(frameMs, cpuMs, frameMs / 1000, gr);
    },
  };

  // Character select + hero intro run on the showcase stage.
  let intro = null;
  const selectMode = {
    update(dt) {
      intro?.update(dt);
      showcase.update(dt);
    },
    render() { showcase.render(gr); },
    entityCount: () => 1 + showcase.fx.liveCount,
  };

  let titleEl = null;
  let selectUi = null;
  const LAST_HERO = 'nvp.hero';
  const SEEN = 'nvp.introSeen';
  const TUT_DONE = 'nvp.tutorialDone';
  const store = {
    get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };
  let netGame = null; // the multiplayer game being played, if any
  const goTitle = () => {
    if (mode === session) session.stop();
    if (netGame) {
      netGame.ui.unmount?.();
      netGame.leave();
      netGame = null;
    }
    titleEl?.remove();
    selectUi?.close();
    selectUi = null;
    mode = titleMode;
    setMusic('title');
    setAmbience('none');
    setCombat(0);
    const sv = session.isCity ? readSave() : null;
    titleEl = showTitle({
      onSingle: openSelect,
      onMulti: () => {
        titleEl?.remove();
        titleEl = null;
        openMultiplayer(mpApp);
      },
      onSettings: () => openSettings(() => {}, false),
      onHowTo: () => showHowTo(() => {}),
      onJournal: () => showJournal({ heroId: store.get(LAST_HERO, 'glizzy') }),
      onContinue: sv ? continueGame : null,
      saveInfo: sv ? `${HEROES[sv.hero]?.name || ''} \u00b7 Level ${progress.level}` : '',
    });
    // iPad Safari: how to get the full-screen app (once, until dismissed)
    if (navigator.standalone === false && !store.get('nvp.a2hs', '') && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && isTouch) {
      const tip = document.createElement('div');
      tip.className = 'a2hs';
      tip.innerHTML = '<b>Play full screen:</b> tap <span class="a2hs-share"></span> Share, then <b>Add to Home Screen</b>. It works offline too! <button aria-label="Close">\u2715</button>';
      tip.querySelector('button').addEventListener('pointerup', () => { store.set('nvp.a2hs', '1'); tip.remove(); });
      titleEl.appendChild(tip);
    }
  };
  // Picked a hero: play their intro (per the settings), then go on.
  const pickHero = (id, then) => {
    playSting('hit');
    selectUi.close();
    selectUi = null;
    store.set(LAST_HERO, id);
    const seen = store.get(SEEN, '').split(',');
    const want = settings.heroIntros === 'always' || (settings.heroIntros === 'first' && !seen.includes(id));
    if (!want) return then(id);
    if (!seen.includes(id)) store.set(SEEN, seen.concat(id).filter(Boolean).join(','));
    intro = new HeroIntro(showcase, HEROES[id], () => {
      intro = null;
      then(id);
    });
  };
  const openSelect = () => {
    titleEl?.remove();
    titleEl = null;
    mode = selectMode;
    selectUi = showHeroSelect({
      showcase,
      initial: store.get(LAST_HERO, 'glizzy'),
      onBack: goTitle,
      onSelect: (id) => pickHero(id, startPlay),
    });
  };
  const startPlay = (id) => {
    titleEl?.remove();
    titleEl = null;
    if (id && (id !== session.hero.def.id || session.hero.rig.look !== progress.lookOf(id))) session.setHero(id, true);
    session.reset();
    mode = session;
    session.start(goTitle);
    if (session.isCity && !store.get(TUT_DONE, '') && (!params.has('autostart') || params.has('tutorial')) && !params.has('mission')) {
      session.startTutorial(() => store.set(TUT_DONE, '1'));
    }
  };
  // ---- multiplayer: the lobby screens drive these
  const mpApp = {
    session,
    lastHero: () => { const h = store.get(LAST_HERO, 'glizzy'); return h === 'eclipse' && !eclipseUnlocked() ? 'glizzy' : h; },
    goTitle: () => goTitle(),
    openSelect: ({ initial, canPick, onBack, onSelect }) => {
      mode = selectMode;
      selectUi = showHeroSelect({
        showcase,
        initial: initial || store.get(LAST_HERO, 'glizzy'),
        canPick,
        onBack: () => {
          selectUi.close();
          selectUi = null;
          showcase.hideAll();
          mode = titleMode;
          onBack();
        },
        onSelect: (id) => pickHero(id, (h) => {
          showcase.hideAll();
          mode = titleMode;
          onSelect(h);
        }),
      });
    },
    startNet: (net, id) => {
      titleEl?.remove();
      titleEl = null;
      netGame = net;
      if (id && id !== session.hero.def.id) session.setHero(id, true);
      session.reset();
      session.setNet(net);
      mode = session;
      session.start(() => {
        // pause menu: leave (or end the game for everyone, as host)
        if (net.isHost) confirmBox('End the game?', 'Everyone will be sent back to the title screen. Your XP and unlocks are saved.', 'End game', 'Keep playing', () => goTitle(), () => {});
        else goTitle();
      });
    },
    stopNet: () => {
      if (mode === session) session.stop();
      mode = titleMode;
    },
  };
  on('open-multiplayer', () => {
    if (mode === session) {
      session.save();
      session.stop();
    }
    mode = titleMode;
    openMultiplayer(mpApp);
  });

  // Settings (title screen or pause menu). back() returns to where it was opened.
  const openSettings = (back, inGame) => {
    showSettings({
      inGame,
      onClose: back,
      onTutorial: inGame && session.isCity ? () => {
        session.resume();
        session.startTutorial(() => store.set(TUT_DONE, '1'));
      } : null,
      onEditControls: (ret) => showEditControls(ret, inGame ? session.hero.def.layout || 'default' : 'default'),
      onNewGame: inGame ? null : () => {
        progress.reset();
        session.shadows.forget();
        storyState.reset();
        mapState.reset();
        clearSave();
        store.set(TUT_DONE, '');
        session.shards?.sync();
        session.beacons.sync();
        toast('New game! Everything has been reset.');
        goTitle();
      },
    });
  };
  on('open-settings', (back, inGame) => openSettings(back, inGame));
  on('settings', (key, value) => {
    if (key === 'quality') gr.setQualitySetting(value);
    if (key === 'fps') loop.setTargetFps(value === 120 && refresh >= 120 ? 120 : 60);
  });
  // Continue: the saved hero, back where they were.
  const continueGame = () => {
    const sv = readSave();
    if (!sv || !HEROES[sv.hero]) return openSelect();
    const go = () => {
      startPlay(sv.hero);
      session.restore(sv);
    };
    if (sv.hero === 'eclipse') requireEclipse(go, openSelect);
    else go();
  };
  // Hero swap at a lit beacon: the city waits exactly as it was.
  const resumePlay = (id) => {
    if (id && id !== session.hero.def.id) session.setHero(id, true);
    mode = session;
    session.start(goTitle, true);
  };
  on('hero-swap', () => {
    if (mode !== session) return;
    if (netGame) return toast('In multiplayer, pick your hero in the lobby.');
    session.stop();
    mode = selectMode;
    selectUi = showHeroSelect({
      showcase,
      initial: session.hero.def.id,
      title: 'Swap hero',
      backLabel: 'Cancel',
      onBack: () => {
        selectUi.close();
        selectUi = null;
        showcase.hideAll();
        resumePlay(null);
      },
      onSelect: (id) => pickHero(id, (h) => {
        showcase.hideAll();
        resumePlay(h);
      }),
    });
  });
  loop.setTargetFps(settings.fps === 120 && refresh >= 120 ? 120 : 60);
  loop.start();

  debug.addProvider('entities', () => String(mode.entityCount()));
  debug.addProvider('display', () => `${refresh}Hz  target ${loop.targetFps}fps`);
  debug.addButton('Next hero', () => session.cycleHero());
  // Stress test: keeps 14 enemies fighting around you and drops a pile of props for
  // 20 seconds; watch the FPS and frame graph. Tap again to stop early.
  let stressT = 0;
  debug.addButton('Stress test', () => {
    if (stressT) {
      clearInterval(stressT);
      stressT = 0;
      toast('Stress test stopped');
      return;
    }
    if (mode !== session) return toast('Start playing first');
    if (netGame) return toast('Not in multiplayer');
    const s = session;
    const T = ['bin', 'barrel', 'crate', 'cone'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, x = s.ctrl.pos.x + Math.cos(a) * 7, z = s.ctrl.pos.z + Math.sin(a) * 7;
      s.dynamics.place(T[i & 3], x, s.arena.world.groundHeight(x, z, 0.3, s.ctrl.pos.y + 4) + 1 + (i % 3), z, a);
    }
    let n = 0;
    toast('Stress test: 20 seconds');
    stressT = setInterval(() => {
      if (mode === session && !s.paused && s.enemies.active.filter((e) => e.alive).length < 14) {
        const h = s.ctrl.heading;
        s.enemies.spawnGroup(['grunt', 'gunner', 'brute', 'grunt', 'drone'], s.ctrl.pos.x + Math.sin(h) * 10, s.ctrl.pos.z - Math.cos(h) * 10, h + Math.PI, null, true, s.ctrl.pos.y + 3);
      }
      if (++n >= 17) {
        clearInterval(stressT);
        stressT = 0;
        toast('Stress test done');
      }
    }, 1200);
  });
  debug.addProvider('ping', () => (netGame ? (netGame.isHost ? `host ${netGame.code}` : `${netGame.ping} ms (${netGame.transport?.mode || '?'})`) : 'offline'));
  debug.addProvider('audio', () => { const a = audioStats(); return a.state === 'none' ? 'off' : `${a.state} ${a.voices}v ${a.music}${a.combat > 0.5 ? ' FIGHT' : ''}`; });
  debug.addButton('Toggle tier', () => {
    const order = ['low', 'medium', 'high'];
    gr.applyTier(order[(order.indexOf(gr.tier.name) + 1) % 3]);
  });

  on('quality', (tier, shadowChanged) => {
    if (shadowChanged) invalidateAllMaterials();
    world.setTier(tier);
    for (const sun of new Set([world.sun, session.arena.sun])) {
      sun.shadow.mapSize.set(tier.shadowSize || 512, tier.shadowSize || 512);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
  });
  on('toast', (msg) => toast(msg));
  on('hero-layout', (name) => gamepad.setLayout(name));
  gamepad.setLayout(session.hero.def.layout || 'default');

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
      // multiplayer keeps its connection (and reconnects if it drops); single player pauses
      if (mode === session && session.active && !netGame) {
        session.save();
        session.pause(); // come back to the pause menu, not straight into a fight
      }
      loop.pause();
      suspendAudio();
    } else {
      if (!(mode === session && session.paused)) loop.resume();
      resumeAudio();
    }
  });

  on('gl-lost', () => { loop.pause(); showGlLost(true); });
  on('gl-restored', () => { invalidateAllMaterials(); showGlLost(false); loop.resume(); });

  // Offline play (PWA): keep every game file on the iPad after the first visit.
  // Not in dev, not inside another page (the claude.ai preview), not for automated tests.
  if (__SW__ && import.meta.env.PROD && 'serviceWorker' in navigator && window.top === window && !params.has('nosw')) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline play just isn't available */ });
  }

  if (params.has('continue')) continueGame();
  else if (params.has('play')) {
    const h = HEROES[params.get('hero')] ? params.get('hero') : null;
    if (h === 'eclipse') requireEclipse(() => startPlay(h), openSelect);
    else startPlay(h);
  }
  else if (params.has('select')) openSelect();
  else goTitle();
  if (!isTouch) document.body.classList.add('no-touch');

  // Expose for automated checks / console debugging.
  window.__pg = progress;
  window.__feats = feats;
  window.__acts = ACTIVITIES;
  window.__nvp = { loop, gr, world, debug, session, mapState, showcase, selectMode, audioStats, unlockAudio, get intro() { return intro; }, get mode() { return mode; } };
}

boot();
