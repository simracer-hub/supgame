// Lightweight post-processing for Medium/High quality:
//   scene -> HalfFloat RT (scaled by dynamic resolution)
//   bright-pass + 4x downsample -> quarter-res RT
//   separable gaussian blur (1-2 iterations) at quarter res
//   final pass: FXAA + bloom add + linear->sRGB, straight to the canvas
// That's 4-6 cheap full-screen triangles; far lighter than UnrealBloomPass's mip chain.
import {
  WebGLRenderTarget, HalfFloatType, UnsignedByteType, LinearFilter, RGBAFormat,
  ShaderMaterial, Mesh, BufferGeometry, Float32BufferAttribute, OrthographicCamera, Scene, Vector2,
} from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 texel;
uniform vec2 uvScale; // the part of the scene target drawn this frame (dynamic resolution)
uniform vec2 uvMax;
uniform float threshold;
uniform float knee;
varying vec2 vUv;
vec3 tap(vec2 o) { return texture2D(tDiffuse, min(vUv * uvScale + texel * o, uvMax)).rgb; }
void main() {
  // 4 bilinear taps cover a 4x4 texel block: a cheap, flicker-free 4x downsample.
  vec3 c = tap(vec2(-1.0, -1.0));
  c += tap(vec2( 1.0, -1.0));
  c += tap(vec2(-1.0,  1.0));
  c += tap(vec2( 1.0,  1.0));
  c *= 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float contrib = max(soft, br - threshold) / max(br, 1e-4);
  gl_FragColor = vec4(min(c * contrib, vec3(8.0)), 1.0);
}`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 dir; // texel-sized step in blur direction
varying vec2 vUv;
void main() {
  // 9-tap gaussian using 5 linearly-filtered samples.
  vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
  c += texture2D(tDiffuse, vUv + dir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv - dir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv + dir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tDiffuse, vUv - dir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform vec2 rcp;
uniform vec2 uvScale;
uniform vec2 uvMax;
uniform float bloomStrength;
uniform float useFxaa;
varying vec2 vUv;

const vec3 LUMA = vec3(0.299, 0.587, 0.114);
float lum(vec3 c) { return dot(sqrt(max(c, 0.0)), LUMA); } // sqrt ~ perceptual

vec3 S(vec2 uv) { return texture2D(tDiffuse, min(uv, uvMax)).rgb; }

vec3 fxaa(vec2 uv) {
  vec3 rgbNW = S(uv + vec2(-1.0, -1.0) * rcp);
  vec3 rgbNE = S(uv + vec2( 1.0, -1.0) * rcp);
  vec3 rgbSW = S(uv + vec2(-1.0,  1.0) * rcp);
  vec3 rgbSE = S(uv + vec2( 1.0,  1.0) * rcp);
  vec3 rgbM  = S(uv);
  float lNW = lum(rgbNW), lNE = lum(rgbNE), lSW = lum(rgbSW), lSE = lum(rgbSE), lM = lum(rgbM);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.0312, lMax * 0.125)) return rgbM; // early out on flat areas
  vec2 d = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcpMin = 1.0 / (min(abs(d.x), abs(d.y)) + reduce);
  d = clamp(d * rcpMin, vec2(-8.0), vec2(8.0)) * rcp;
  vec3 a = 0.5 * (S(uv + d * (1.0 / 3.0 - 0.5)) + S(uv + d * (2.0 / 3.0 - 0.5)));
  vec3 b = a * 0.5 + 0.25 * (S(uv - d * 0.5) + S(uv + d * 0.5));
  float lB = lum(b);
  return (lB < lMin || lB > lMax) ? a : b;
}

void main() {
  vec2 suv = vUv * uvScale;
  vec3 col = useFxaa > 0.5 ? fxaa(suv) : S(suv);
  col += texture2D(tBloom, vUv).rgb * bloomStrength;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function fullscreenTriangle() {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return g;
}

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    const caps = renderer.capabilities;
    // Half-float targets avoid banding in darks and let emissives exceed 1.0 for bloom.
    const hf = caps.isWebGL2 !== false && (renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float'));
    this.type = hf ? HalfFloatType : UnsignedByteType;
    const opts = { type: this.type, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, stencilBuffer: false };
    this.sceneRT = new WebGLRenderTarget(4, 4, { ...opts, depthBuffer: true });
    this.rtA = new WebGLRenderTarget(4, 4, opts);
    this.rtB = new WebGLRenderTarget(4, 4, opts);

    this.bloomEnabled = true;
    this.fxaaEnabled = true;
    this.blurIterations = 1;
    this.bloomStrength = 0.9;

    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new Mesh(fullscreenTriangle());
    this.quad.frustumCulled = false;
    this.scene = new Scene();
    this.scene.add(this.quad);

    this.brightMat = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: BRIGHT_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, texel: { value: new Vector2() }, uvScale: { value: new Vector2(1, 1) }, uvMax: { value: new Vector2(1, 1) }, threshold: { value: 0.95 }, knee: { value: 0.35 } },
    });
    this.blurMat = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, dir: { value: new Vector2() } },
    });
    this.finalMat = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FINAL_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tDiffuse: { value: null }, tBloom: { value: null }, rcp: { value: new Vector2() },
        uvScale: { value: new Vector2(1, 1) }, uvMax: { value: new Vector2(1, 1) },
        bloomStrength: { value: this.bloomStrength }, useFxaa: { value: 1 },
      },
    });
    this.width = 4;
    this.height = 4;
    this.scale = 1;
  }

  /** w/h are drawing-buffer pixels already multiplied by the dynamic resolution scale. */
  /**
   * w/h: full drawing-buffer size. scale: dynamic resolution. The targets are only
   * reallocated when the screen size changes: a new scale just draws the scene into a
   * smaller corner of the same target (reallocating mid-game made the frame rate hitch).
   */
  setSize(w, h, scale = 1) {
    w = Math.max(4, Math.round(w));
    h = Math.max(4, Math.round(h));
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      this.sceneRT.setSize(w, h);
      const qw = Math.max(4, w >> 2);
      const qh = Math.max(4, h >> 2);
      this.rtA.setSize(qw, qh);
      this.rtB.setSize(qw, qh);
      this.brightMat.uniforms.texel.value.set(1 / w, 1 / h);
      this.finalMat.uniforms.rcp.value.set(1 / w, 1 / h);
    }
    this.scale = scale;
    const sw = Math.max(4, Math.round(w * scale));
    const sh = Math.max(4, Math.round(h * scale));
    this.sceneRT.viewport.set(0, 0, sw, sh);
    this.sceneRT.scissor.set(0, 0, sw, sh);
    this.sceneRT.scissorTest = scale < 1;
    for (const m of [this.brightMat, this.finalMat]) {
      m.uniforms.uvScale.value.set(sw / w, sh / h);
      m.uniforms.uvMax.value.set((sw - 0.5) / w, (sh - 0.5) / h);
    }
  }

  /** Starts a frame: subsequent renderer.render calls draw into the scene target. */
  begin() {
    this.renderer.setRenderTarget(this.sceneRT);
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  /** Finishes the frame: bloom + FXAA + output to the canvas. */
  end() {
    const r = this.renderer;
    const bloom = this.bloomEnabled;
    if (bloom) {
      this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
      this._pass(this.brightMat, this.rtA);
      const qw = this.rtA.width;
      const qh = this.rtA.height;
      for (let i = 0; i < this.blurIterations; i++) {
        this.blurMat.uniforms.tDiffuse.value = this.rtA.texture;
        this.blurMat.uniforms.dir.value.set((i + 1) / qw, 0);
        this._pass(this.blurMat, this.rtB);
        this.blurMat.uniforms.tDiffuse.value = this.rtB.texture;
        this.blurMat.uniforms.dir.value.set(0, (i + 1) / qh);
        this._pass(this.blurMat, this.rtA);
      }
    }
    const u = this.finalMat.uniforms;
    u.tDiffuse.value = this.sceneRT.texture;
    u.tBloom.value = this.rtA.texture;
    u.bloomStrength.value = bloom ? this.bloomStrength : 0;
    u.useFxaa.value = this.fxaaEnabled ? 1 : 0;
    this._pass(this.finalMat, null);
    r.setRenderTarget(null);
  }

  /** Clear the bloom target so a disabled bloom never shows stale data. */
  clearBloom() {
    const r = this.renderer;
    r.setRenderTarget(this.rtA);
    r.clear(true, false, false);
    r.setRenderTarget(null);
  }

  dispose() {
    this.sceneRT.dispose();
    this.rtA.dispose();
    this.rtB.dispose();
    this.brightMat.dispose();
    this.blurMat.dispose();
    this.finalMat.dispose();
    this.quad.geometry.dispose();
  }
}
