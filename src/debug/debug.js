// Debug overlay: FPS, frame-time graph, CPU time, draw calls, triangles, render scale,
// quality tier, active entities and network ping. Toggle with ` (backquote), a
// three-finger tap, or ?debug in the URL. Text updates 4x per second to stay cheap.

const GRAPH_W = 180;
const GRAPH_H = 44;
const SAMPLES = GRAPH_W;

export class DebugOverlay {
  constructor(el) {
    this.el = el;
    this.visible = false;
    this.frames = new Float32Array(SAMPLES);
    this.head = 0;
    this.textEl = document.createElement('div');
    this.canvas = document.createElement('canvas');
    this.canvas.width = GRAPH_W;
    this.canvas.height = GRAPH_H;
    this.g = this.canvas.getContext('2d');
    this.buttons = document.createElement('div');
    el.append(this.textEl, this.canvas, this.buttons);
    this._acc = 0;
    this._frames = 0;
    this._cpuSum = 0;
    this._worst = 0;
    this.stats = { fps: 0, ms: 0, cpu: 0, worst: 0 };
    /** Extra lines provided by other systems: name -> () => string */
    this.providers = new Map();
  }

  addButton(label, fn) {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
    this.buttons.appendChild(b);
  }

  addProvider(name, fn) {
    this.providers.set(name, fn);
  }

  toggle(force) {
    this.visible = force ?? !this.visible;
    this.el.hidden = !this.visible;
  }

  /** Record one rendered frame. No allocations. */
  frame(frameMs, cpuMs, dt, renderer) {
    this.frames[this.head] = frameMs;
    this.head = (this.head + 1) % SAMPLES;
    this._acc += dt > 0 ? dt : frameMs / 1000;
    this._frames++;
    this._cpuSum += cpuMs;
    if (frameMs > this._worst) this._worst = frameMs;
    if (this._acc < 0.25) return;

    this.stats.fps = this._frames / this._acc;
    this.stats.ms = (this._acc * 1000) / this._frames;
    this.stats.cpu = this._cpuSum / this._frames;
    this.stats.worst = this._worst;
    this._acc = 0;
    this._frames = 0;
    this._cpuSum = 0;
    this._worst = 0;
    if (this.visible) this._draw(renderer);
  }

  _draw(gr) {
    const info = gr.renderer.info;
    const s = this.stats;
    const calls = info.render.calls;
    const tris = info.render.triangles;
    let txt =
      `FPS ${s.fps.toFixed(0).padStart(3)}  frame ${s.ms.toFixed(1)}ms  worst ${s.worst.toFixed(1)}ms\n` +
      `CPU ${s.cpu.toFixed(2)}ms  scale ${gr.scale.toFixed(2)}  tier ${gr.tier.name}${gr.tier.shadows && gr.shadowEvery > 1 ? " (shadows 1/" + gr.shadowEvery + ")" : ""}\n` +
      `draw calls ${calls}${calls > 150 ? ' (!)' : ''}  tris ${(tris / 1000).toFixed(1)}k${tris > 300000 ? ' (!)' : ''}\n` +
      `geo ${info.memory.geometries}  tex ${info.memory.textures}  programs ${info.programs ? info.programs.length : 0}`;
    for (const [name, fn] of this.providers) txt += `\n${name} ${fn()}`;
    this.textEl.textContent = txt;
    this.textEl.className = s.fps < 30 ? 'bad' : s.fps < 55 ? 'warn' : '';

    const g = this.g;
    g.clearRect(0, 0, GRAPH_W, GRAPH_H);
    g.fillStyle = 'rgba(255,255,255,0.15)';
    const y16 = GRAPH_H - (16.7 / 50) * GRAPH_H;
    const y33 = GRAPH_H - (33.3 / 50) * GRAPH_H;
    g.fillRect(0, y16, GRAPH_W, 1);
    g.fillRect(0, y33, GRAPH_W, 1);
    for (let i = 0; i < SAMPLES; i++) {
      const v = this.frames[(this.head + i) % SAMPLES];
      const h = Math.min(GRAPH_H, (v / 50) * GRAPH_H);
      g.fillStyle = v > 34 ? '#ff5050' : v > 18 ? '#ffcf5a' : '#5f5';
      g.fillRect(i, GRAPH_H - h, 1, h);
    }
  }
}
