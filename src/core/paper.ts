// A small painter for filled shapes and lines. In Safari every canvas, also in a worker, waits for one shared drawing process. With many of them at once that gets stuck, and Safari then stops the whole game. There this painter does the work; other browsers keep their own faster canvas.
export const SAFARI = /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium/.test(navigator.userAgent);
/** A closed outline is filled and stroked back to its start. */
type Outline = number[] & { closed?: boolean };
type Edge = { a: number; b: number; x: number; k: number; d: number };

export const paper = (w: number, h: number) =>
  SAFARI ? new Paper(w, h) : new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
const SUB = 4;
/** Understands the part of the canvas commands the game uses for its maps. */
export class Paper {
  canvas: Paper;
  w: number;
  h: number;
  px: Uint8ClampedArray<ArrayBuffer>;
  cov: Float32Array;
  m: number[];
  path: Outline[];
  dash: number[];
  globalAlpha: number;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  lineCap: CanvasLineCap;
  constructor(w: number, h: number) {
    this.canvas = this;
    this.w = w;
    this.h = h;
    this.px = new Uint8ClampedArray(w * h * 4);
    this.cov = new Float32Array(w + 2);
    this.m = [1, 0, 0, 1, 0, 0];
    this.path = [];
    this.dash = [];
    this.globalAlpha = 1;
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.lineCap = 'butt';
  }
  setTransform(...m: number[]) {
    this.m = m;
  }
  setLineDash(d: number[]) {
    this.dash = d;
  }
  clearRect() {
    this.px.fill(0);
  }
  fillRect() {
    const [r, g, b] = rgb(this.fillStyle),
      p = this.px;
    for (let i = 0; i < p.length; i += 4) {
      p[i] = r;
      p[i + 1] = g;
      p[i + 2] = b;
      p[i + 3] = 255;
    }
  } // the game only ever fills the whole picture
  getImageData() {
    return { data: this.px.slice() };
  }
  beginPath() {
    this.path = [];
  }
  moveTo(x: number, y: number) {
    const m = this.m;
    this.path.push([x * m[0] + m[4], y * m[3] + m[5]]);
  }
  lineTo(x: number, y: number) {
    const m = this.m,
      l = this.path[this.path.length - 1];
    if (l) l.push(x * m[0] + m[4], y * m[3] + m[5]);
    else this.moveTo(x, y);
  }
  closePath() {
    const l = this.path[this.path.length - 1];
    if (l) l.closed = true;
  }
  arc(x: number, y: number, r: number) {
    for (let i = 0; i < 24; i++)
      this[i ? 'lineTo' : 'moveTo'](x + r * Math.cos((i * Math.PI) / 12), y + r * Math.sin((i * Math.PI) / 12));
  }
  fill(rule?: CanvasFillRule) {
    this._paint(this.path, rule === 'evenodd', this.fillStyle);
  }
  stroke() {
    const r = (this.lineWidth * this.m[0]) / 2,
      W = this.w + r,
      H = this.h + r,
      out: number[][] = [],
      round = this.lineCap === 'round',
      n = Math.max(6, Math.min(24, Math.ceil(r * 3))),
      disc = (x: number, y: number) => {
        if (x < -r || y < -r || x > W || y > H) return;
        const c: number[] = [];
        for (let i = 0; i < n; i++)
          c.push(x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI));
        out.push(c);
      };
    const piece = (x: number, y: number, X: number, Y: number) => {
      const dx = X - x,
        dy = Y - y,
        l = Math.hypot(dx, dy);
      if (!l || Math.max(x, X) < -r || Math.max(y, Y) < -r || Math.min(x, X) > W || Math.min(y, Y) > H) return;
      const a = (-dy / l) * r,
        b = (dx / l) * r;
      out.push([x - a, y - b, X - a, Y - b, X + a, Y + b, x + a, y + b]);
    };
    const dash = this.dash.map((d) => d * this.m[0]),
      D = dash.reduce((a, b) => a + b, 0);
    for (const l of this.path) {
      const e = l.length,
        end = l.closed ? e + 2 : e;
      let at = 0;
      for (let i = 2; i < end; i += 2) {
        const x = l[i - 2],
          y = l[i - 1],
          X = l[i % e],
          Y = l[(i + 1) % e];
        if (D > 0) {
          const s = Math.hypot(X - x, Y - y);
          if (!s) continue;
          let t = 0;
          while (t < s) {
            let q = (at + t) % D,
              k = 0;
            while (k < dash.length - 1 && q >= dash[k]) q -= dash[k++];
            const u = Math.min(s, t + Math.max(1e-3, dash[k] - q));
            if (!(k & 1))
              piece(x + ((X - x) * t) / s, y + ((Y - y) * t) / s, x + ((X - x) * u) / s, y + ((Y - y) * u) / s);
            t = u;
          }
          at += s;
          continue;
        }
        piece(x, y, X, Y);
        if (r > 0.6 && (i + 2 < end || l.closed)) disc(X, Y);
      }
      if (round && !D && !l.closed && r > 0.4) {
        disc(l[0], l[1]);
        disc(l[e - 2], l[e - 1]);
      }
    }
    this._paint(out, false, this.strokeStyle);
  }
  /** Fills shapes with soft edges: four lines per pixel row, each measured exactly from left to right. */
  _paint(shapes: number[][], odd: boolean, colour: string) {
    const { w, h, px, cov } = this,
      E: Edge[] = [];
    for (const s of shapes)
      for (let i = 0, n = s.length; i < n; i += 2) {
        let x = s[i],
          y = s[i + 1] * SUB - 0.5,
          X = s[(i + 2) % n],
          Y = s[(i + 3) % n] * SUB - 0.5,
          d = 1;
        if (y === Y) continue;
        if (y > Y) {
          [x, X] = [X, x];
          [y, Y] = [Y, y];
          d = -1;
        }
        const a = Math.max(0, Math.ceil(y)),
          b = Math.min(h * SUB, Math.ceil(Y));
        if (a >= b) continue;
        const k = (X - x) / (Y - y);
        E.push({ a, b, x: x + (a - y) * k, k, d });
      }
    if (!E.length) return;
    E.sort((p, q) => p.a - q.a);
    const [R, G, B] = rgb(colour),
      A = this.globalAlpha;
    let live: Edge[] = [],
      next = 0,
      lo = w,
      hi = -1;
    const span = (p: number, q: number) => {
      p = Math.max(0, p);
      q = Math.min(w, q);
      if (q <= p) return;
      const i = Math.floor(p),
        j = Math.min(w - 1, Math.floor(q));
      if (i < lo) lo = i;
      if (j > hi) hi = j;
      if (i === j) {
        cov[i] += q - p;
        return;
      }
      cov[i] += i + 1 - p;
      for (let t = i + 1; t < j; t++) cov[t] += 1;
      cov[j] += q - j;
    };
    for (let y = E[0].a; y < h * SUB; y++) {
      while (next < E.length && E[next].a <= y) live.push(E[next++]);
      if (live.length) {
        let n = 0;
        for (const e of live) if (e.b > y) live[n++] = e;
        live.length = n;
        for (let i = 1; i < n; i++) {
          const e = live[i];
          let j = i - 1;
          while (j >= 0 && live[j].x > e.x) {
            live[j + 1] = live[j];
            j--;
          }
          live[j + 1] = e;
        }
        let c = 0,
          from = 0;
        for (let i = 0; i < n; i++) {
          const was = odd ? c & 1 : c;
          c += odd ? 1 : live[i].d;
          const is = odd ? c & 1 : c;
          if (!was && is) from = live[i].x;
          else if (was && !is) span(from, live[i].x);
        }
        for (const e of live) e.x += e.k;
      }
      if (y % SUB === SUB - 1 && hi >= lo) {
        for (let i = lo, o = (((y / SUB) | 0) * w + lo) * 4; i <= hi; i++, o += 4) {
          const a = Math.min(1, cov[i] / SUB) * A;
          cov[i] = 0;
          if (a <= 0.002) continue;
          if (a > 0.998) {
            px[o] = R;
            px[o + 1] = G;
            px[o + 2] = B;
            px[o + 3] = 255;
            continue;
          }
          const u = (px[o + 3] / 255) * (1 - a),
            t = a + u;
          px[o] = (R * a + px[o] * u) / t;
          px[o + 1] = (G * a + px[o + 1] * u) / t;
          px[o + 2] = (B * a + px[o + 2] * u) / t;
          px[o + 3] = t * 255;
        }
        lo = w;
        hi = -1;
      }
      if (!live.length) {
        if (hi >= lo) continue;
        if (next >= E.length) break;
        y = Math.max(y, E[next].a - 1);
      }
    }
  }
}
const known = new Map<string, number[]>();
function rgb(s: string) {
  let c = known.get(s);
  if (!c) {
    const v = s.length < 6 ? [...s.slice(1)].map((q) => q + q).join('') : s.slice(1);
    c = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
    known.set(s, c);
  }
  return c;
}
