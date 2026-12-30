// The performance display at the bottom right: speed of the game, and the load of the computer when the game's own server can tell it.
import type { Engine } from './babylon.ts';

export type Speeds = { fps: number; ms: number; low1: number; low01: number };
/** The load of the computer, as the game's server tells it. */
export type Machine = {
  cpu?: number;
  cores?: number;
  gpu?: number;
  heat?: number;
  watts?: number;
  vram?: number;
  vramAll?: number;
  ram?: number;
  ramAll: number;
};
/** What the game measures itself. */
export type Measured = { cpu: number; gpu?: number; heap?: number };
export type Line = [name: string, value: string, colour: string, more: string];
/** What the display needs to know. `stats`: 0 off, 1 simple, 2 full. */
export type StatsChoice = typeof PARTS & { stats: number };
type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

declare global {
  interface Performance {
    memory?: { usedJSHeapSize: number };
  }
}

const GB = 1073741824,
  MB = 1048576;
export const PARTS = { pCpu: true, pGpu: true, pRam: true, pLow: true, pGraph: true, pScene: true };
const isPart = (key: string): key is keyof typeof PARTS => key in PARTS;
/** Pictures per second over the last second, and the mean of the slowest 1% and 0.1% (as speeds). */
export function speeds(gaps: number[]): Speeds {
  let n = 0,
    t = 0;
  for (let i = gaps.length - 1; i >= 0 && t < 1000; i--) {
    t += gaps[i];
    n++;
  }
  const worst = [...gaps].sort((a, b) => b - a),
    low = (part: number) => {
      const k = Math.max(1, Math.round(worst.length * part));
      return Math.round((1000 * k) / worst.slice(0, k).reduce((a, b) => a + b, 0));
    };
  return { fps: Math.round((n / t) * 1000), ms: t / n, low1: low(0.01), low01: low(0.001) };
}
const size = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : `${Math.round(b / MB)} MB`),
  heat = (v = 0) => (v >= 90 ? 'hot' : v >= 70 ? 'warm' : '');
/** The lines to show: [name, value, colour, more]. A number nobody knows gives no line. */
export function lines(s: Speeds, m: Machine | null | undefined, on: typeof PARTS, x: Measured): Line[] {
  const l: (Line | null)[] = [
    ['FPS', `${s.fps}`, s.fps < 30 ? 'hot' : s.fps < 50 ? 'warm' : '', `${s.ms.toFixed(1)} ms`],
  ];
  if (on.pLow) l.push(['1% low', `${s.low1}`, s.low1 < 25 ? 'hot' : s.low1 < 45 ? 'warm' : '', `0.1%: ${s.low01}`]);
  if (on.pGpu && (m?.gpu != null || x.gpu))
    l.push([
      'GPU',
      m?.gpu != null ? `${m.gpu}%` : `${x.gpu?.toFixed(1)} ms`,
      heat(m?.gpu),
      [
        m?.gpu != null && x.gpu && `${x.gpu.toFixed(1)} ms`,
        m?.heat && `${m.heat} °C`,
        m?.watts && `${Math.round(m.watts)} W`,
      ]
        .filter(Boolean)
        .join(' · '),
    ]);
  if (on.pGpu && m?.vram)
    l.push([
      'VRAM',
      size(m.vram),
      m.vramAll ? heat((m.vram / m.vramAll) * 100) : '',
      m.vramAll ? `/ ${size(m.vramAll)}` : '',
    ]);
  if (on.pCpu)
    l.push(m?.cpu != null ? ['CPU', `${m.cpu}%`, heat(m.cpu), `${m.cores} cores`] : null, [
      'Game',
      `${x.cpu.toFixed(1)} ms`,
      x.cpu > 30 ? 'hot' : x.cpu > 15 ? 'warm' : '',
      'per picture',
    ]);
  if (on.pRam)
    l.push(
      m?.ram ? ['RAM', size(m.ram), heat((m.ram / m.ramAll) * 100), `/ ${size(m.ramAll)}`] : null,
      x.heap ? ['Game RAM', size(x.heap), '', ''] : null,
    );
  return l.filter((line) => line !== null);
}

export class Stats {
  el: HTMLElement;
  engine: Engine;
  gaps: number[];
  at: number;
  mode: string;
  work: number;
  fails: number;
  asks: WebGLQuery[];
  gl: WebGL2RenderingContext | undefined;
  timer: TimerExtension | null | undefined;
  card: string;
  // these appear while the game runs
  declare from: number;
  declare full: boolean;
  declare open: boolean;
  declare gpu?: number;
  declare asking: boolean;
  declare asked?: number;
  declare machine: Machine | null;
  declare table: HTMLDivElement | null;
  declare graph: HTMLCanvasElement | null;
  declare foot: HTMLElement | null;
  constructor(el: HTMLElement, engine: Engine) {
    this.el = el;
    this.engine = engine;
    this.gaps = [];
    this.at = 0;
    this.mode = '';
    this.work = 0;
    this.fails = 0;
    this.asks = [];
    this.gl = engine._gl;
    this.timer = this.gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
    this.card = (engine.getGlInfo?.().renderer ?? '')
      .replace(/^ANGLE \((.*)\)$/, '$1')
      .replace(/^[^,]*, (ANGLE Metal Renderer: )?/, '')
      .split(/, | Direct3D| \(0x/)[0]
      .trim();
    // The key hints and the touch buttons move up by the height of the display, so that nothing covers it.
    const lift = () =>
      document.documentElement.style.setProperty('--fps', el.offsetHeight ? `${el.offsetHeight + 10}px` : '0px');
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(lift).observe(el);
  }
  /** Before and after the work of a picture: measures the time of the processor and of the graphics card. */
  begin() {
    this.from = performance.now();
    const g = this.gl;
    if (!this.full || !g || !this.timer || this.asks.length > 3) return;
    const q = g.createQuery();
    g.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    this.asks.push(q);
    this.open = true;
  }
  end() {
    this.work += (performance.now() - this.from - this.work) * 0.1;
    const g = this.gl;
    if (!g || !this.timer) return;
    if (this.open) {
      g.endQuery(this.timer.TIME_ELAPSED_EXT);
      this.open = false;
    }
    while (this.asks.length && g.getQueryParameter(this.asks[0], g.QUERY_RESULT_AVAILABLE)) {
      const [q] = this.asks.splice(0, 1),
        v = g.getQueryParameter(q, g.QUERY_RESULT) / 1e6;
      g.deleteQuery(q);
      if (!g.getParameter(this.timer.GPU_DISJOINT_EXT) && v > 0 && v < 1000)
        this.gpu = this.gpu ? this.gpu + (v - this.gpu) * 0.1 : v;
    }
  }
  /** Asks the game's server for the load of this computer. On a web site there is none: after two tries it stops asking. */
  async ask() {
    if (this.asking || this.fails > 1) return;
    this.asking = true;
    try {
      const r = await fetch('/live/machine'),
        v: Machine | null = r.ok && /json/.test(r.headers.get('content-type') ?? '') ? await r.json() : null;
      if (!v) throw 0;
      this.machine = v;
      this.fails = 0;
    } catch {
      this.fails++;
      this.machine = null;
    }
    this.asking = false;
  }
  frame(gap: number, now: number, hud: StatsChoice, level: string, draw: number) {
    const mode = `${hud.stats}${Object.keys(PARTS)
      .filter(isPart)
      .map((k) => +hud[k])}`;
    this.full = hud.stats === 2;
    if (mode !== this.mode) {
      this.mode = mode;
      this.at = 0;
      this.el.replaceChildren();
      this.el.className = ['', 'simple', 'full'][hud.stats];
      this.table = this.graph = this.foot = null;
      if (this.full) {
        this.table = document.createElement('div');
        this.el.append(this.table);
        if (hud.pGraph) {
          this.graph = document.createElement('canvas');
          this.graph.width = 440;
          this.graph.height = 80;
          this.el.append(this.graph);
        }
        if (hud.pScene) {
          this.foot = document.createElement('small');
          this.el.append(this.foot);
        }
      }
    }
    if (!hud.stats) return;
    if (gap < 1000) {
      this.gaps.push(gap);
      if (this.gaps.length > 1200) this.gaps.shift();
    }
    if (now - this.at < 500 || !this.gaps.length) return;
    this.at = now;
    const s = speeds(this.gaps);
    if (!this.full) {
      this.el.textContent = `${s.fps} fps`;
      return;
    }
    if ((hud.pCpu || hud.pGpu || hud.pRam) && now - (this.asked ?? -1e9) > 990) {
      this.asked = now;
      this.ask();
    }
    const table = this.table;
    if (!table) return;
    const list = lines(s, this.machine, hud, {
        cpu: this.work,
        gpu: this.gpu,
        heap: performance.memory?.usedJSHeapSize,
      }),
      cells = table.children;
    while (cells.length > list.length * 3) table.lastElementChild?.remove();
    while (cells.length < list.length * 3) table.append(document.createElement(['i', 'b', 'span'][cells.length % 3]));
    for (const [i, [name, value, colour, more]] of list.entries()) {
      for (const [k, t] of [name, value, more].entries()) {
        const c = cells[i * 3 + k];
        if (c.textContent !== t) c.textContent = t;
        if (k === 1) c.className = colour;
      }
    }
    if (this.foot)
      this.foot.textContent = [
        `${this.engine.getRenderWidth()} × ${this.engine.getRenderHeight()} · ${level}`,
        `${draw} things drawn`,
        this.card,
      ]
        .filter(Boolean)
        .join('\n');
    if (this.graph) this.draw(this.graph);
  }
  /** Time of the last pictures. The lines stand at 60 and 30 pictures a second. */
  draw(graph: HTMLCanvasElement) {
    const g = graph.getContext('2d');
    if (!g) return;
    const W = 440,
      H = 80,
      l = this.gaps.slice(-220),
      y = (v: number) => H - Math.min(H, v * 1.9);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#ffffff30';
    for (const v of [16.7, 33.3]) g.fillRect(0, y(v), W, 1);
    l.forEach((v, i) => {
      g.fillStyle = v < 20 ? '#7dffe0' : v < 36 ? '#ffc21a' : '#ff5a4a';
      g.fillRect(W - (l.length - i) * 2, y(v), 2, H);
    });
  }
}
