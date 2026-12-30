// The stars inside a galaxy, one by one. Catalogues only know the stars near home, so everywhere else they are filled in from what is measured:
// how many stars of each brightness there are, and how they are spread over a galaxy of this kind. The same place always gives the same stars. Pure module: runs in Node.

import type { Triple } from '#core/types.ts';
import type { GalaxyData, PlacedGalaxy, Veil } from './types.ts';

/** A table of [x, value], sorted by x. */
type Table = [x: number, value: number][];
type Shape = ReturnType<typeof shape>;
/** `keep(M, p)`: false for a star that a catalogue would already have. `veil(p)`: the dust before a star. */
type Rules = { keep?: (M: number, p: Triple) => boolean; veil?: (p: Triple) => Veil };
/** The filled stars of one class of brightness, around `at`. */
type Part = {
  at: Triple | null;
  r: number;
  n: number;
  P: number[];
  M: number[];
  C: number[];
  D: (Veil | null)[];
  id: string[];
};

/** Classes of brightness: middle (absolute magnitude) and how many magnitudes each spans. */
export const CLASSES: [middle: number, span: number][] = [
  [-6, 1],
  [-5, 1],
  [-4, 1],
  [-3, 1],
  [-2, 1],
  [-1, 1],
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
  [6.5, 2],
  [8.5, 2],
  [10.5, 2],
  [12.5, 2],
  [15, 3],
];
/** log10 of stars per cubic parsec and magnitude near the Sun. DISC: with young stars (Hipparcos, CNS5). OLD: bulge, thick disc, halo and round galaxies, where no star was born for long. */
const DISC: Table = [
  [-7, -8.9],
  [-6, -7.9],
  [-5, -7.05],
  [-4, -6.35],
  [-3, -5.8],
  [-2, -5.2],
  [-1, -4.5],
  [0, -3.9],
  [1, -3.5],
  [2, -3.3],
  [3, -2.92],
  [4, -2.7],
  [5, -2.55],
  [6, -2.5],
  [7, -2.5],
  [8, -2.45],
  [9, -2.35],
  [10, -2.15],
  [11, -2],
  [12, -1.85],
  [13, -1.9],
  [14, -1.95],
  [16, -2.1],
];
const OLD: Table = [
  [-2.5, -7],
  [-2, -5.6],
  [-1, -4.7],
  [0, -4.2],
  [1, -3.8],
  [2, -4],
  [3, -3.6],
  [4, -2.75],
  [5, -2.55],
];
/** Share of giants in a disc, the colour (B-V) of giants and of ordinary stars. */
const GIANTS: Table = [
    [-5, 0.27],
    [-4, 0.25],
    [-3, 0.4],
    [-2, 0.41],
    [-1, 0.59],
    [0, 0.53],
    [1, 0.47],
    [2, 0.12],
    [3, 0.06],
    [4, 0],
  ],
  RED: Table = [
    [-4, 1.5],
    [-2, 1.43],
    [-1, 1.45],
    [0, 1.14],
    [1, 1.03],
    [2, 0.99],
    [3, 0.86],
  ];
const COLOUR: Table = [
  [-5, -0.3],
  [-2, -0.22],
  [0, -0.03],
  [1, 0.08],
  [2, 0.22],
  [3, 0.42],
  [4, 0.57],
  [4.8, 0.65],
  [6, 0.86],
  [7, 1.07],
  [8, 1.28],
  [9, 1.42],
  [10, 1.5],
  [12, 1.6],
  [14, 1.83],
  [16, 2],
];
const PC3 = 34.7,
  SEE = 6.5,
  OWN_R = 52000,
  OWN_M = -21.2; // cubic light years in a cubic parsec; the faintest star an eye sees; the size and light of the Milky Way
const line = (t: Table, x: number) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (x < t[i][0]) {
      const [a, p] = t[i - 1],
        [b, q] = t[i];
      return p + ((q - p) * (x - a)) / (b - a);
    }
  return t[t.length - 1][1];
};
/** Stars per cubic parsec in a class: of a disc, and of an old crowd. */
const discOf = (M: number, span: number) => 10 ** line(DISC, M) * span,
  oldOf = (M: number, span: number) => (M < -2.6 ? 0 : 10 ** line(M < 5 ? OLD : DISC, M) * span);
/** How the stars of a galaxy are spread. `g`: { R, n, t, M }. Lengths in light years. A galaxy with more light in the same room has more stars. */
export function shape(g: Pick<GalaxyData, 'R' | 'n' | 't' | 'M'>) {
  const L = 10 ** (-0.4 * (g.M - OWN_M)),
    l = Math.hypot(...g.n) || 1,
    lens = g.t === 1;
  return {
    n: g.n.map((v) => v / l),
    L,
    R: g.R,
    k: L * (OWN_R / g.R) ** 3 * (lens ? 0.4 : 1),
    round: g.t < 0.5,
    lens,
    young: g.t === 6 ? 2.5 : 1,
    bulge: g.t === 6 ? 0 : lens ? 640 : g.t > 3.5 ? 45 : g.t > 2.5 ? 120 : 150,
  };
}
/** All the stars of the Milky Way, counted as cubic light years filled like the neighbourhood of the Sun. */
const WHOLE = 0.21 * OWN_R ** 3;
/** How crowded it is `v` from the middle, compared to the neighbourhood of the Sun: [disc, old stars]. Bright stars are young and lie in a thinner layer. `slack`: the most it can be this near to `v`. */
export function crowd(s: Shape, x: number, y: number, z: number, M = 5, slack = 0): [disc: number, old: number] {
  const R = s.R,
    r = Math.max(0, Math.hypot(x, y, z) - slack);
  if (r > R * 1.3) return [0, 0];
  if (s.round) {
    const a = R / 6;
    return [0, (s.L * WHOLE * a) / (2 * Math.PI * Math.max(r, R * 1e-3) * (r + a) ** 3)];
  }
  const up = Math.abs(x * s.n[0] + y * s.n[1] + z * s.n[2]),
    h = Math.max(0, up - slack),
    q = Math.max(0, Math.sqrt(Math.max(0, x * x + y * y + z * z - up * up)) - slack),
    at = 26700 / OWN_R;
  const thin =
      s.k *
      Math.exp(6 * (at - q / R) - h / (s.lens ? R / 30 : (R / 53) * (0.3 + 0.7 * Math.min(1, Math.max(0, M / 5))))),
    old =
      s.k *
      (0.04 * Math.exp(8 * (at - q / R) - (h * 18) / R) +
        0.005 * (Math.max(0.05 * R, Math.hypot(q, h / 0.64)) / (at * R)) ** -2.8 +
        s.bulge * Math.exp(-r / (0.025 * R)));
  return s.lens ? [0, thin + old] : [thin * (M < 1 ? s.young : 1), old];
}
export const thickness = (s: Shape, x: number, y: number, z: number) => {
  const c = crowd(s, x, y, z);
  return c[0] + c[1];
};
const colour = (s: Shape, M: number, old: boolean, a: number, b: number) =>
  (old ? M < 4 : a < line(GIANTS, M) / (s.young > 1 ? 2 : 1))
    ? line(RED, M) + (b - 0.5) * 0.24
    : line(COLOUR, M) + (b - 0.5) * 0.1;

function hash(a: number, b: number, c: number, d: number) {
  let h = Math.imul(a, 0x27d4eb2f) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1) ^ d;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
let seed = 0;
const next = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** A random count with this mean. */
const some = (m: number) => {
  if (m > 30)
    return Math.max(
      0,
      Math.round(m + Math.sqrt(m) * (next() + next() + next() + next() + next() + next() - 3) * (1414 / 1000)),
    );
  let k = 0,
    p = next();
  const e = Math.exp(-m);
  while (p > e) {
    k++;
    p *= next();
  }
  return k;
};

/** How far stars of a class are looked for, where there are `rho` times as many as here: as far as the eye sees them, but in a crowd only the brightest, and always a few near ones. */
export function reach(M: number, rho: number) {
  const step = Math.ceil(2 * Math.max(-9, Math.log2(Math.max(1e-3, rho)) / 3)) / 2,
    s = 2 ** -step;
  return Math.max(32.6156 * 10 ** ((SEE - M) / 5) * Math.min(1, s), 9 * s);
}

export class StarField {
  declare key: string | null;
  declare parts: Part[];
  declare turn: number;
  declare version: number;
  /** The galaxy and how its stars are spread. Only there while `key` is set. */
  declare g: PlacedGalaxy;
  declare s: Shape;
  declare seed: number;

  /** `keep(M, p)`: false for a star that a catalogue would already have. `veil(p)`: the dust before a star, { dm, rgb }. */
  constructor() {
    this.key = null;
    this.parts = CLASSES.map(() => ({ at: null, r: 0, n: 0, P: [], M: [], C: [], D: [], id: [] }));
    this.turn = 0;
    this.version = 0;
  }
  /** Goes into a galaxy (null: out of all of them). */
  into(key: string | null, g?: PlacedGalaxy | null) {
    if (key === this.key) return;
    this.key = key;
    this.g = g as PlacedGalaxy;
    this.s = (g && shape(g)) as Shape;
    let h = 7;
    for (const c of key ?? '') h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
    this.seed = h;
    for (const p of this.parts) {
      p.at = null;
      p.n = 0;
    }
    this.version++;
  }
  /** Keeps the stars around `at` (light years from the middle of the galaxy) up to date, `most` classes at a time. */
  step(at: Triple, most = 1, rules: Rules = {}) {
    if (!this.key) return;
    const rho = thickness(this.s, ...at),
      late: [off: number, i: number, r: number][] = [];
    this.parts.forEach((p, i) => {
      const r = reach(CLASSES[i][0], rho),
        off = p.at ? Math.hypot(at[0] - p.at[0], at[1] - p.at[1], at[2] - p.at[2]) / p.r : 9;
      if (off > 0.22) late.push([off, i, r]);
    });
    late.sort((a, b) => b[0] - a[0]);
    for (const [, i, r] of late.slice(0, most)) this._fill(i, at, r, rules);
  }
  _fill(i: number, at: Triple, r: number, { keep, veil }: Rules) {
    const p = this.parts[i],
      s = this.s,
      [mid, span] = CLASSES[i];
    Object.assign(p, { at: [...at], r, n: 0, P: [], M: [], C: [], D: [], id: [] });
    this.version++;
    const disc = discOf(mid, span),
      old = oldOf(mid, span);
    if (s.round && !old) return;
    // In each cube as many stars are thrown as could be there at most. Those that fall where it is emptier are taken away again.
    const R = r * 1.22,
      c = r * 0.35,
      room = c ** 3 / PC3,
      from = at.map((v) => Math.floor((v - R) / c)),
      to = at.map((v) => Math.floor((v + R) / c));
    for (let x = from[0]; x <= to[0]; x++)
      for (let y = from[1]; y <= to[1]; y++)
        for (let z = from[2]; z <= to[2]; z++) {
          const X = (x + 0.5) * c,
            Y = (y + 0.5) * c,
            Z = (z + 0.5) * c;
          if (Math.hypot(X - at[0], Y - at[1], Z - at[2]) > R + c * 0.87) continue;
          const [a, b] = crowd(s, X, Y, Z, mid, c * 0.87),
            top = a * disc + b * old;
          if (top * room < 1e-7) continue;
          seed = hash(x, y, z, this.seed + Math.round(Math.log2(c) * 64) * 7919 + i);
          const n = Math.min(20000, some(top * room));
          for (let k = 0; k < n; k++) {
            const q: Triple = [(x + next()) * c, (y + next()) * c, (z + next()) * c],
              M = mid + (next() - 0.5) * span,
              t = next() * top,
              e = next(),
              f = next();
            if (Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]) > R) continue;
            const [u, w] = crowd(s, ...q, mid);
            if (t > u * disc + w * old || (keep && !keep(M, q))) continue;
            p.P.push(q[0], q[1], q[2]);
            p.M.push(M);
            p.C.push(colour(s, M, t < w * old, e, f));
            p.D.push(veil ? veil(q) : null);
            p.id.push(`${i}:${Math.round(c * 100)}:${x},${y},${z}:${k}`);
            p.n++;
          }
        }
  }
  get count() {
    return this.parts.reduce((n, p) => n + p.n, 0);
  }
  /** The closest `most` stars, as [distance, class, number], nearest first. */
  closest(at: Triple, most = 1) {
    const l: [distance: number, i: number, j: number][] = [];
    let lim = Infinity;
    this.parts.forEach((p, i) => {
      for (let j = 0; j < p.n; j++) {
        const d = Math.hypot(p.P[j * 3] - at[0], p.P[j * 3 + 1] - at[1], p.P[j * 3 + 2] - at[2]);
        if (d >= lim) continue;
        l.push([d, i, j]);
        l.sort((a, b) => a[0] - b[0]);
        if (l.length > most) l.pop();
        if (l.length === most) lim = l[most - 1][0];
      }
    });
    return l;
  }
  star(i: number, j: number) {
    const p = this.parts[i],
      v: Triple = [p.P[j * 3], p.P[j * 3 + 1], p.P[j * 3 + 2]];
    return { v, M: p.M[j], ci: p.C[j], id: p.id[j] };
  }
}
