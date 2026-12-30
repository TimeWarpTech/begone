// The free elevation maps were measured by radar from space, and in most countries the radar saw roofs and treetops.
// This takes narrow bumps off nearly flat land, so cities stand on their real ground. Hills, cliffs and mountains stay as they are.
import { smooth as step } from '#core/math.ts';

type Point = [number, number];
/** A railway in the pixels of a tile. */
export type Track = Point[] & { bridge?: boolean };
/** A stretch that hangs free: its points at the two ends, and its length in metres. */
type Span = { p: Track; a: number; b: number; l: number };
type Node = { h: number; d: number; to: [Node, number][] };
/** A number for one line of a window: from `p` to `q`, `s` apart, starting at `o`. */
type Window = (a: Float32Array, o: number, s: number, p: number, q: number, i: number) => number;
/** One pass over all rows or all columns with a small window. */
function pass(a: Float32Array, W: number, R: number, fn: Window, down?: boolean) {
  const o = new Float32Array(a.length),
    s = down ? W : 1,
    t = down ? 1 : W;
  for (let r = 0; r < W; r++)
    for (let i = 0; i < W; i++) o[r * t + i * s] = fn(a, r * t, s, Math.max(0, i - R), Math.min(W - 1, i + R), i);
  return o;
}
const low: Window = (a, o, s, p, q) => {
    let v = 1e9;
    for (let k = p; k <= q; k++) {
      const h = a[o + k * s];
      if (h < v) v = h;
    }
    return v;
  },
  high: Window = (a, o, s, p, q) => {
    let v = -1e9;
    for (let k = p; k <= q; k++) {
      const h = a[o + k * s];
      if (h > v) v = h;
    }
    return v;
  },
  mean: Window = (a, o, s, p, q) => {
    let v = 0;
    for (let k = p; k <= q; k++) v += a[o + k * s];
    return v / (q - p + 1);
  };
const both = (a: Float32Array, W: number, R: number, fn: Window) => pass(pass(a, W, R, fn), W, R, fn, true);
/** How many pixels around a tile are needed for one of this size (metres per pixel). */
export const apron = (m: number) => {
  const R = Math.max(2, Math.min(9, Math.round(85 / m)));
  return { R, A: R * 6 + 2 };
};
// Real rocks standing on flat land, which would otherwise be taken for buildings: longitude, latitude, metres.
export const ROCKS: [number, number, number][] = [
  [-1.5113, 48.636, 450],
  [23.7263, 37.9715, 320],
  [23.7431, 37.9819, 400],
  [-3.2003, 55.9486, 400],
  [80.76, 7.957, 300],
  [-5.477, 50.117, 300],
];
/** `h` is a square of W pixels in metres; returns the middle without its outer `A` pixels, of which `more` lie outside the tile. Something high and narrow is a rock or a tower: `ask` gets those pixels and tells which of them belong to buildings or piers. */
export async function bare(
  h: Float32Array,
  W: number,
  m: number,
  rocks: [number, number, number][] = [],
  ask: ((tall: Uint8Array) => Promise<Uint8Array | null>) | null = null,
  more = 0,
) {
  const { R, A } = apron(m),
    n = W - 2 * A,
    soft = both(h, W, 1, mean),
    open = both(both(soft, W, R, low), W, R, high),
    flat = both(both(open, W, Math.ceil(R * 0.7), mean), W, Math.ceil(R * 0.5), mean),
    out = new Float32Array(n * n);
  const keep = new Float32Array(W * W),
    tall = new Uint8Array(W * W),
    d = R * 2;
  let odd = false;
  for (let j = d; j < W - d; j++)
    for (let i = d; i < W - d; i++) {
      const o = j * W + i,
        slope = Math.hypot(flat[o + d] - flat[o - d], flat[o + d * W] - flat[o - d * W]) / (2 * d * m);
      const s = 1 - step(0.05, 0.13, slope),
        t = 1 - step(20, 34, Math.abs(h[o] - flat[o]));
      keep[o] = s * t;
      if (t < 1 && s > 0 && h[o] > flat[o]) {
        tall[o] = 1 + Math.round(s * 254);
        odd = true;
      }
    }
  if (odd && ask) {
    const made = await ask(tall);
    if (made) for (let o = 0; o < tall.length; o++) if (tall[o] && made[o]) keep[o] = (tall[o] - 1) / 254;
  }
  const k = both(keep, W, Math.ceil(R * 0.8), mean); // a lone tower does what its surroundings do
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const o = (j + A) * W + i + A,
        was = h[o];
      let c = k[o];
      for (const [x, y, r] of rocks) c *= step(r * 0.8, r * 1.2, Math.hypot(i - more - x, j - more - y) * m);
      let v = was + (flat[o] - was) * c;
      if (was > 1.6 && v < 1.6) v = 1.6;
      out[j * n + i] = v; // never turns a pier or a low island into sea
    }
  return out;
}

// ---------- banks and cuttings ----------
// Real railways never follow every bump: they lie on banks and in cuttings. The height maps are too coarse to show most of those, so they are made here from the real tracks.
const STEP = 14,
  SOFT = 180,
  BED = 1.45,
  FOOT = 2.75,
  MOST = 15; // metres between points, metres of track that are evened out, pixels from the track that are flat and where the slope ends, the most metres it moves the ground
/** `h`: a square of W pixels with metres in it, changed in place. `lines`: tracks in pixels; those marked `bridge` do not touch the ground, but keep both their ends at a similar height. Returns how much each pixel belongs to a track, 0 to 1, or null. */
export function banks(h: Float32Array, W: number, m: number, lines: Track[]) {
  const X: number[] = [],
    Y: number[] = [],
    H: number[] = [],
    near: [number, number][][] = [],
    line: number[] = [],
    ends = new Map<number, number[]>(),
    span: Span[] = [],
    key = (a: number, b: number) => a * 4096 + b,
    at = (x: number, y: number) => {
      const i = Math.min(W - 2, Math.floor(x)),
        j = Math.min(W - 2, Math.floor(y)),
        u = x - i,
        v = y - j,
        o = j * W + i;
      return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + W] * (1 - u) + h[o + W + 1] * u) * v;
    };
  let now = 0;
  const add = (x: number, y: number) => {
      X.push(x);
      Y.push(y);
      H.push(at(x, y));
      near.push([]);
      line.push(now);
      return X.length - 1;
    },
    inside = (x: number, y: number) => x >= 0 && y >= 0 && x <= W - 1 && y <= W - 1,
    join = (a: number, b: number, w = 1) => {
      if (a !== b) {
        near[a].push([b, w]);
        near[b].push([a, w]);
      }
    };
  // Lines of two squares meet at almost the same spot.
  const end = (x: number, y: number) => {
    const i = Math.round(x * 2),
      j = Math.round(y * 2);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const k of ends.get(key(i + a, j + b)) ?? []) if (Math.hypot(X[k] - x, Y[k] - y) < 0.2) return k;
    const k = add(x, y),
      c = key(i, j);
    const l = ends.get(c);
    if (l) l.push(k);
    else ends.set(c, [k]);
    return k;
  };
  for (const p of lines) {
    now++;
    if (p.bridge) {
      const a = p[0],
        b = p[p.length - 1];
      let l = 0;
      for (let q = 1; q < p.length; q++) l += Math.hypot(p[q][0] - p[q - 1][0], p[q][1] - p[q - 1][1]) * m;
      if (inside(...a) && inside(...b)) {
        const i = end(...a),
          j = end(...b);
        join(i, j, Math.min(1, STEP / l));
        if (i !== j) span.push({ p, a: i, b: j, l });
      }
      continue;
    }
    let last = inside(...p[0]) ? end(...p[0]) : -1;
    for (let q = 1; q < p.length; q++) {
      const [ax, ay] = p[q - 1],
        [bx, by] = p[q],
        n = Math.max(1, Math.round((Math.hypot(bx - ax, by - ay) * m) / STEP));
      for (let i = 1; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n,
          y = ay + ((by - ay) * i) / n;
        if (!inside(x, y)) {
          last = -1;
          continue;
        }
        const k = i === n && q === p.length - 1 ? end(x, y) : add(x, y);
        if (last >= 0) join(last, k);
        last = k;
      }
    }
  }
  // Where two bridges meet high up there is no ground track: that spot gets no bank.
  const count = new Map<number, number>(),
    foot = new Set<number>();
  for (const s of span) for (const k of [s.a, s.b]) count.set(k, (count.get(k) ?? 0) + 1);
  for (const [k, n] of count) if (n < 2 || near[k].length > n) foot.add(k);
  const air = (k: number) => count.has(k) && !foot.has(k);
  // Tracks side by side share one bank.
  const cells = new Map<number, number[]>(),
    spot = (i: number) => key(Math.floor(X[i]), Math.floor(Y[i]));
  for (let i = 0; i < X.length; i++) {
    const c = spot(i);
    const l = cells.get(c);
    if (l) l.push(i);
    else cells.set(c, [i]);
  }
  for (let i = 0; i < X.length; i++) {
    let best = -1,
      e = 1.1;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const k of cells.get(key(Math.floor(X[i]) + a, Math.floor(Y[i]) + b)) ?? []) {
          if (line[k] === line[i]) continue;
          const d = Math.hypot(X[k] - X[i], Y[k] - Y[i]);
          if (d < e) {
            e = d;
            best = k;
          }
        }
    if (best >= 0 && !near[i].some((q) => q[0] === best)) join(i, best);
  }
  if (!X.length) return null;
  let A = Float64Array.from(H),
    B = new Float64Array(A.length);
  for (let k = Math.round(2 * (SOFT / STEP) ** 2); k > 0; k--) {
    for (let i = 0; i < A.length; i++) {
      const l = near[i];
      let s = 0;
      for (const [o, w] of l) s += (A[o] - A[i]) * w;
      B[i] = A[i] + s / Math.max(4, l.length + 1);
    }
    [A, B] = [B, A];
  }
  const sum = new Float32Array(W * W),
    all = new Float32Array(W * W),
    far = new Float32Array(W * W).fill(9),
    R = Math.ceil(FOOT);
  for (let k = 0; k < A.length; k++) {
    if (air(k)) continue;
    const i0 = Math.round(X[k]),
      j0 = Math.round(Y[k]);
    for (let j = Math.max(0, j0 - R); j <= Math.min(W - 1, j0 + R); j++)
      for (let i = Math.max(0, i0 - R); i <= Math.min(W - 1, i0 + R); i++) {
        const e = Math.hypot(i - X[k], j - Y[k]),
          o = j * W + i;
        if (e > FOOT) continue;
        const w = 1 / (e * e + 0.15) ** 2;
        sum[o] += A[k] * w;
        all[o] += w;
        if (e < far[o]) far[o] = e;
      }
  }
  const calm = new Float32Array(W * W);
  for (let o = 0; o < h.length; o++) {
    if (far[o] > FOOT) continue;
    const c = 1 - step(BED, FOOT, far[o]);
    calm[o] = c;
    const was = h[o];
    if (was > 1.6) h[o] = Math.max(1.6, was + Math.max(-MOST, Math.min(MOST, sum[o] / all[o] - was)) * c);
  }
  under(h, W, m, span, A, foot, calm);
  return calm;
}
/** The ground makes room below railway bridges. A hump left over from the rough height map would lift the deck. */
function under(
  h: Float32Array,
  W: number,
  m: number,
  span: Span[],
  A: Float64Array,
  foot: Set<number>,
  calm: Float32Array,
) {
  const nodes = new Map<number, Node>(),
    node = (k: number) => {
      let n = nodes.get(k);
      if (!n) {
        n = { h: A[k], d: foot.has(k) ? 0 : 1e9, to: [] };
        nodes.set(k, n);
      }
      return n;
    };
  for (const s of span) {
    const a = node(s.a),
      b = node(s.b);
    a.to.push([b, s.l]);
    b.to.push([a, s.l]);
  }
  for (let i = 0; i < 80; i++)
    for (const n of nodes.values()) {
      for (const [q, l] of n.to) n.d = Math.min(n.d, q.d + l);
      if (!n.d) continue;
      let s = 0,
        w = 0;
      for (const [q, l] of n.to) {
        s += q.h / l;
        w += 1 / l;
      }
      n.h = s / w;
    }
  const top = new Float32Array(W * W).fill(1e9),
    side = new Float32Array(W * W).fill(9),
    R = Math.ceil(FOOT);
  for (const { p, a, b, l } of span) {
    const u = node(a),
      v = node(b);
    if (u.d > 1e8) continue;
    let run = 0;
    for (let q = 1; q < p.length; q++) {
      const [ax, ay] = p[q - 1],
        [bx, by] = p[q],
        g = Math.hypot(bx - ax, by - ay) * m,
        n = Math.max(1, Math.ceil((g / m) * 2));
      for (let i = 0; i <= n; i++) {
        const s = run + (g * i) / n,
          x = ax + ((bx - ax) * i) / n,
          y = ay + ((by - ay) * i) / n,
          free = u.h + (v.h - u.h) * Math.min(1, s / l) + Math.min(6, Math.min(u.d + s, v.d + l - s) * 0.05) - 0.4,
          i0 = Math.round(x),
          j0 = Math.round(y);
        for (let j = Math.max(0, j0 - R); j <= Math.min(W - 1, j0 + R); j++)
          for (let c = Math.max(0, i0 - R); c <= Math.min(W - 1, i0 + R); c++) {
            const e = Math.hypot(c - x, j - y),
              o = j * W + c;
            if (e <= FOOT && e < side[o]) {
              side[o] = e;
              top[o] = free;
            }
          }
      }
      run += g;
    }
  }
  for (let o = 0; o < h.length; o++)
    if (top[o] < h[o] && h[o] > 1.6)
      h[o] = Math.max(1.6, h[o] - Math.min(MOST, h[o] - top[o]) * (1 - step(BED, FOOT, side[o])) * (1 - calm[o]));
}
