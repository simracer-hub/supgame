// WebGL renderer wrapper: quality tiers, pixel-ratio caps, dynamic resolution,
// auto-quality governor, resize handling and WebGL context-loss recovery.
import { WebGLRenderer, SRGBColorSpace, NoToneMapping, PCFShadowMap, ShaderChunk } from 'three';

// Fog by true distance from the camera instead of depth along the view direction.
// With depth fog, things at the sides of a wide phone screen were less fogged than
// their distance, so looking down from high up the bare ground past the draw distance
// showed at the screen edges, as if parts of the city were missing.
// Measured per pixel, not per corner: the middle of a very long shape (the motorway deck,
// the quay, the countryside) is close by even when all its corners are lost in the fog.
ShaderChunk.fog_pars_vertex = ShaderChunk.fog_pars_vertex.replace('varying float vFogDepth;', 'varying vec3 vFogPos;');
ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogPos = mvPosition.xyz;');
ShaderChunk.fog_pars_fragment = ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying vec3 vFogPos;');
ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace('#ifdef FOG_EXP2', 'float vFogDepth = length( vFogPos );\n\t#ifdef FOG_EXP2');
import { PostFX } from './post.js';
import { settings } from '../core/settings.js';
import { pickAutoTier } from '../core/device.js';
import { emit } from '../core/events.js';

export const TIERS = {
  low: { name: 'low', pixelRatio: 1.0, post: false, bloom: false, blur: 0, shadows: false, shadowSize: 0, drawDistance: 380, crowd: 0.4, fxaa: false },
  medium: { name: 'medium', pixelRatio: 1.3, post: true, bloom: true, blur: 1, shadows: true, shadowSize: 1024, drawDistance: 520, crowd: 0.7, fxaa: true },
  high: { name: 'high', pixelRatio: 2.0, post: true, bloom: true, blur: 2, shadows: true, shadowSize: 2048, drawDistance: 700, crowd: 1.0, fxaa: true },
};
const ORDER = ['low', 'medium', 'high'];

const SCALE_MIN = 0.6;
const SCALE_MAX = 1.0;
const SCALE_STEP = 0.05;

export class GameRenderer {
  constructor(container) {
    this.container = container;
    this.renderer = new WebGLRenderer({
      antialias: false, // FXAA instead: MSAA at retina resolution is too expensive on iPad
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    const r = this.renderer;
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = NoToneMapping; // flat toon colours
    r.shadowMap.type = PCFShadowMap;
    r.info.autoReset = false; // we reset once per frame so post passes are counted too
    container.appendChild(r.domElement);
    r.domElement.setAttribute('tabindex', '-1');

    this.post = new PostFX(r);
    const auto = pickAutoTier(r.getContext());
    this.gpu = auto.gpu;
    this.autoTier = this.firstTier = auto.tier;
    this.capped = false;
    this.tier = TIERS[settings.quality === 'auto' ? auto.tier : settings.quality] || TIERS.medium;

    this.scale = 1; // dynamic resolution scale
    this.width = 1;
    this.height = 1;
    this.needsResize = true;
    this.contextLost = false;

    // Governor state
    this._emaFrame = 16.7;
    this._emaCpu = 4;
    this._slowTime = 0;
    this._fastTime = 0;
    this._cooldown = 1.5;
    this._floorTime = 0;
    // Shadow map refresh: every frame, or every 2nd frame when Auto quality is struggling
    // (halves the shadow pass without the shader recompile that turning shadows off costs).
    this.shadowEvery = 1;
    this._frameN = 0;

    const onResize = () => { this.needsResize = true; };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.visualViewport?.addEventListener('resize', onResize);

    r.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // tells the browser we want the context back
      this.contextLost = true;
      emit('gl-lost');
    }, false);
    r.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.needsResize = true;
      this.applyTier(this.tier.name, true);
      emit('gl-restored');
    }, false);

    this.applyTier(this.tier.name, true);
  }

  get canvas() { return this.renderer.domElement; }

  applyTier(name, force = false) {
    const t = TIERS[name] || TIERS.medium;
    const shadowChanged = force || t.shadows !== this.tier.shadows;
    this.tier = t;
    this.renderer.shadowMap.enabled = t.shadows;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.shadowEvery = 1;
    this.post.bloomEnabled = t.bloom;
    this.post.blurIterations = t.blur;
    this.post.fxaaEnabled = t.fxaa;
    if (!t.bloom) this.post.clearBloom();
    this.scale = 1;
    this._sizeKey = null;
    this.needsResize = true;
    emit('quality', t, shadowChanged);
  }

  /** Called when the player changes the quality setting. */
  setQualitySetting(q) {
    this.applyTier(q === 'auto' ? this.autoTier : q);
  }

  _resize() {
    this.needsResize = false;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier.pixelRatio);
    const r = this.renderer;
    if (this.tier.post) {
      // Canvas at full (capped) resolution; the 3D scene renders into a scaled part of
      // the post target. A scale change alone touches neither the canvas nor the targets:
      // resizing either reallocates GPU memory, which showed up as a stutter.
      const key = w + 'x' + h + '@' + dpr + 'p';
      if (key !== this._sizeKey) {
        this._sizeKey = key;
        r.setPixelRatio(dpr);
        r.setSize(w, h, true);
      }
      this.post.setSize(w * dpr, h * dpr, this.scale);
    } else {
      // No post: scale the canvas itself.
      const key = w + 'x' + h + '@' + dpr * this.scale;
      if (key !== this._sizeKey) {
        this._sizeKey = key;
        r.setPixelRatio(dpr * this.scale);
        r.setSize(w, h, true);
      }
    }
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      emit('resize', w, h);
    }
  }

  get aspect() { return this.width / this.height; }

  /**
   * Render one frame.
   * @param {Scene} scene @param {Camera} camera
   * @param {Scene} [overlayScene] drawn after the main scene with depth cleared (first-person arms)
   * @param {Camera} [overlayCamera]
   */
  render(scene, camera, overlayScene, overlayCamera) {
    if (this.contextLost) return;
    if (this.needsResize) this._resize();
    const r = this.renderer;
    r.info.reset();
    if (r.shadowMap.enabled && (this._frameN++ % this.shadowEvery) === 0) r.shadowMap.needsUpdate = true;
    if (this.tier.post) {
      this.post.begin();
      r.render(scene, camera);
      if (overlayScene) {
        r.autoClear = false;
        r.clearDepth();
        r.render(overlayScene, overlayCamera);
        r.autoClear = true;
      }
      this.post.end();
    } else {
      r.setRenderTarget(null);
      r.render(scene, camera);
      if (overlayScene) {
        r.autoClear = false;
        r.clearDepth();
        r.render(overlayScene, overlayCamera);
        r.autoClear = true;
      }
    }
  }

  /**
   * Dynamic resolution + auto-quality governor. Call once per rendered frame.
   * frameMs: time since previous rendered frame. cpuMs: JS time spent on this frame.
   */
  govern(frameMs, cpuMs, targetFps, dt) {
    if (frameMs > 250) return; // ignore pauses
    // Low Power Mode locks the browser to 30 frames a second whatever is drawn. That is not a slow
    // phone, and a blurrier picture can't help it, so aim for what the screen allows.
    if (this.capped && this._emaFrame < 1000 / 42) this.capped = false;
    const target = 1000 / (this.capped ? Math.min(30, targetFps) : targetFps);
    this._emaFrame += (frameMs - this._emaFrame) * 0.08;
    this._emaCpu += (cpuMs - this._emaCpu) * 0.08;
    this._cooldown -= dt;

    const slow = this._emaFrame > target * 1.18;
    const fast = this._emaFrame < target * 1.06 && this._emaCpu < target * 0.5;
    this._slowTime = slow ? this._slowTime + dt : 0;
    this._fastTime = fast ? this._fastTime + dt : 0;
    if (this._cooldown > 0) return;

    // With post-processing a scale change is free; without it the canvas is resized,
    // so those changes are bigger and much rarer.
    const cheap = this.tier.post;
    if (this._slowTime > (cheap ? 0.5 : 1.5) && this.scale > SCALE_MIN) {
      this._setScale(this.scale - (cheap ? SCALE_STEP : SCALE_STEP * 2));
      this._cooldown = cheap ? 0.5 : 2;
      this._slowTime = 0;
    } else if (this._fastTime > (cheap ? 4 : 10) && this.scale < SCALE_MAX) {
      this._setScale(this.scale + SCALE_STEP);
      this._cooldown = cheap ? 3 : 10;
      this._fastTime = 0;
    }

    // At the resolution floor and still slow: step the quality tier down (Auto only).
    if (this.scale <= SCALE_MIN + 1e-3 && slow) this._floorTime += dt;
    else this._floorTime = 0;
    if (this._floorTime > 2.5 && settings.quality === 'auto') {
      const i = ORDER.indexOf(this.tier.name);
      if (!this.capped && i === 0 && this._emaFrame > 31.5 && this._emaFrame < 35.5 && this._emaCpu < 16) {
        // as low as it goes and still exactly 30: that's the cap. Put the picture back.
        this.capped = true;
        this.autoTier = this.firstTier;
        this.applyTier(this.autoTier);
        this._emaFrame = 1000 / 30;
        this._cooldown = 3;
      } else if (this.tier.shadows && this.shadowEvery === 1) {
        // first: refresh shadows every other frame and give the resolution another go
        this.shadowEvery = 2;
        this._setScale(0.85);
        this._cooldown = 3;
      } else if (i > 0) {
        this.autoTier = ORDER[i - 1];
        this.applyTier(this.autoTier);
        this.scale = 0.85;
        this._cooldown = 3;
        emit('toast', 'Graphics lowered for smoother play');
      }
      this._floorTime = 0;
    }
  }

  _setScale(s) {
    s = Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, s)) * 100) / 100;
    if (s === this.scale) return;
    this.scale = s;
    this.needsResize = true;
  }

  /** Compile every material in the scene ahead of time (uses parallel compile where supported). */
  async compile(scene, camera) {
    const r = this.renderer;
    // Parallel compile only helps when the driver supports it; otherwise compile directly
    // (three.js warns and falls back anyway).
    if (r.compileAsync && r.extensions.has('KHR_parallel_shader_compile')) await r.compileAsync(scene, camera);
    else r.compile(scene, camera);
  }
}
