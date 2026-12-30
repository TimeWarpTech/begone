// Famous bridges and buildings in their real shape and size. The map only has their outlines, so the form comes from here.
// All sizes are real metres. x points east, y north, z up, counted from the middle of the thing. Runs in a worker.
import type { Triple } from '#core/types.ts';
import { cross, dot, sub, vec } from '#flight/math.ts';
import { EXT, tileDir, Z } from './tile.ts';
import type { LandmarkSite } from './types.ts';

type Pair = [number, number];
/** Red, green and blue, 0 to 1. */
type Colour = number[];
/** Where a place lies in a square, in its steps, and the metres of one step there. */
type Spot = { x: number; y: number; m: number };
type BridgeSpot = Spot & { s: number };
/** The closest spot of the middle line of a bridge. */
type Closest = { d: number; s: number; over: number; v: number; dx: number; dy: number };
type BridgeStyle = 'portal' | 'stone' | 'cross' | 'lattice' | 'plain' | 'arch' | 'masts' | 'twin';
type Bridge = {
  name: string;
  mid?: number;
  line: Pair[];
  ends: Pair;
  spans?: Pair[][];
  masts?: Pair[];
  deck?: Pair;
  arch?: Pair;
  side?: Pair;
  top?: number;
  width: number;
  truss?: number;
  box?: number;
  half?: number;
  plate?: number;
  style: BridgeStyle;
  color: string;
  steel?: string;
  stays?: boolean;
  bare?: boolean;
  layer?: number;
  drop?: number;
  rise?: number;
};
/** A bridge as one square of the map sees it. */
export type Famous = Bridge & {
  p: Spot[];
  S: number[];
  L: number;
  m: number;
  on(x: number, y: number): Closest;
  height(s: number): number;
  spansAt: BridgeSpot[][];
  from: number;
  to: number;
  road(
    x: number,
    y: number,
    dx: number,
    dy: number,
    layer?: number,
  ): { h: number; s: number; rest: number; free: boolean } | null;
};
/** Says whether a part of the map is in the way of something better. */
type Gone = (x: number, y: number, area: number, lo: number, hi: number) => boolean;
/** The tools to build with around one place. */
type Kit = {
  base: number;
  warp: ((p: Triple) => Triple) | null;
  part: boolean;
  c: Spot;
  px(p: readonly number[]): Pair;
  face(p: Triple[], ref: Triple | null | undefined, col: Colour): void;
  skin(a: Triple[], b: Triple[], col: Colour, lid?: boolean): void;
  bar(a: Triple, b: Triple, w: number, col: Colour, h?: number, n?: number): void;
  turn(x: number, y: number, prof: Pair[], n: number, col: Colour | Colour[], rot?: number, flat?: number): void;
  rect(x: number, y: number, hx: number, hy: number, rot?: number, z?: number): Triple[];
  box(
    x: number,
    y: number,
    hx: number,
    hy: number,
    z0: number,
    z1: number,
    col: Colour,
    rot?: number,
    top?: number,
    solid?: boolean,
  ): void;
  solid(rings: Triple[][], z0: number, z1: number): void;
};
/** Towers of iron bars, see EIFFEL below. */
type Iron = {
  rows: Triple[];
  floors: [number, number, number, number][];
  arch?: Triple;
  foot: number;
  cap: Triple[];
  pole: number;
  bar: number;
  bands?: boolean;
};
/** A spot on a bridge: s along it, v to the side. */
type At = (s: number, v: number, z: number) => Triple;

const N = 2 ** Z,
  RAD = Math.PI / 180,
  TAU = Math.PI * 2,
  rgb = (h: string): Triple => vec((i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255);
const add = (a: Triple, b: Triple, k = 1): Triple => vec((i) => a[i] + b[i] * k),
  unitv = (a: Triple): Triple => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  mix = (a: Triple, b: Triple, k: number): Triple => vec((i) => a[i] + (b[i] - a[i]) * k);
const opposite = ([x, y, z]: Triple): Triple => [-x, -y, -z];
/** Where a place lies in a square of the map, and how many metres one step there is. */
const spot = (lon: number, lat: number, tx: number, ty: number): Spot => {
  const s = Math.sin(lat * RAD);
  return {
    x: (((lon + 180) / 360) * N - tx) * EXT,
    y: ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N - ty) * EXT,
    m: (40075017 * Math.cos(lat * RAD)) / N / EXT,
  };
};

// ---------- the bridges ----------
// line: one lane of the bridge, as mapped. mid: how far the middle is to the side of it. ends: height of the road at both ends. spans: the two towers of each hanging part. deck: height of the road at the towers and in the middle.
// side: how far the cables reach past the towers. layer, drop, rise: which level of the map is the main road, and how much lower or higher the others are.
export const BRIDGES: Bridge[] = [
  {
    name: 'Golden Gate Bridge',
    mid: 4.5,
    line: [
      [-122.476471, 37.808123],
      [-122.476788, 37.80847],
      [-122.477018, 37.808796],
      [-122.477201, 37.809152],
      [-122.477319, 37.809572],
      [-122.47954, 37.828552],
    ],
    ends: [53.6, 47.5],
    spans: [
      [
        [-122.4779, 37.81403],
        [-122.47923, 37.8255],
      ],
    ],
    deck: [70, 76],
    top: 227.4,
    side: [343, 343],
    width: 27.4,
    truss: 7.6,
    style: 'portal',
    color: '#b8432f',
  },
  {
    name: 'Brooklyn Bridge',
    mid: 10.5,
    line: [
      [-74.00367, 40.71139],
      [-73.99064, 40.70102],
      [-73.989642, 40.700333],
    ],
    ends: [6.4, 17.5],
    spans: [
      [
        [-73.998339, 40.707267],
        [-73.994359, 40.704102],
      ],
    ],
    deck: [38, 43],
    top: 84.3,
    side: [284, 284],
    width: 25.9,
    truss: 5.2,
    style: 'stone',
    color: '#b9a98c',
    steel: '#8d7f6b',
    stays: true,
    layer: 3,
    drop: 0.01,
    rise: 4.5,
  },
  {
    name: 'Manhattan Bridge',
    mid: 11.2,
    line: [
      [-73.994932, 40.714728],
      [-73.986354, 40.699361],
    ],
    ends: [12.6, 18],
    spans: [
      [
        [-73.991494, 40.708811],
        [-73.989441, 40.705115],
      ],
    ],
    deck: [46, 50],
    top: 102,
    side: [221, 221],
    width: 36.5,
    truss: 7.3,
    style: 'cross',
    color: '#6f8fa8',
    layer: 3,
    drop: 6,
    rise: 0.01,
  },
  {
    name: 'Verrazzano-Narrows Bridge',
    mid: -0.5,
    line: [
      [-74.059289, 40.601914],
      [-74.058409, 40.602158],
      [-74.03201, 40.610691],
      [-74.031098, 40.611081],
      [-74.030803, 40.611293],
      [-74.030621, 40.611493],
      [-74.030058, 40.612393],
      [-74.029741, 40.612735],
      [-74.029393, 40.612991],
    ],
    ends: [31.2, 11.7],
    spans: [
      [
        [-74.05254, 40.60408],
        [-74.03841, 40.60865],
      ],
    ],
    deck: [71, 78],
    top: 211,
    side: [370, 370],
    width: 31.4,
    truss: 7.3,
    style: 'portal',
    color: '#7f8b92',
    layer: 3,
    drop: 6.4,
  },
  {
    name: 'George Washington Bridge',
    mid: 5.3,
    line: [
      [-73.941384, 40.849491],
      [-73.96068, 40.853293],
    ],
    ends: [53.9, 72.7],
    spans: [
      [
        [-73.946537, 40.850505],
        [-73.958936, 40.852949],
      ],
    ],
    deck: [70, 75],
    top: 184,
    side: [198, 186],
    width: 36,
    truss: 8.8,
    style: 'lattice',
    color: '#8c959a',
    layer: 2,
    drop: 7.5,
  },
  {
    name: 'San Francisco–Oakland Bay Bridge',
    mid: 0.4,
    line: [
      [-122.366323, 37.808983],
      [-122.390732, 37.786203],
      [-122.39123, 37.78583],
      [-122.393693, 37.784448],
      [-122.39564, 37.782956],
    ],
    ends: [56.2, 14.1],
    spans: [
      [
        [-122.36994, 37.80565],
        [-122.37511, 37.8008],
      ],
      [
        [-122.38068, 37.7956],
        [-122.38586, 37.79076],
      ],
    ],
    deck: [71, 75],
    top: 160,
    side: [352, 352],
    width: 20,
    truss: 9,
    style: 'cross',
    color: '#9aa1a5',
    layer: 2,
    drop: 6,
  },
  {
    name: 'Ponte 25 de Abril',
    mid: 6,
    line: [
      [-9.17801, 38.708378],
      [-9.178069, 38.708026],
      [-9.178192, 38.707666],
      [-9.17934, 38.70484],
      [-9.179699, 38.703518],
      [-9.179785, 38.702831],
      [-9.179807, 38.70214],
      [-9.179742, 38.701454],
      [-9.17963, 38.70078],
      [-9.176277, 38.68551],
      [-9.174904, 38.679463],
    ],
    ends: [40, 61.4],
    spans: [
      [
        [-9.17804, 38.69401],
        [-9.17605, 38.68502],
      ],
    ],
    deck: [76, 81],
    top: 190.5,
    side: [483, 483],
    width: 23,
    truss: 10.6,
    style: 'cross',
    color: '#b4483a',
    layer: 4,
    drop: 8.8,
  },
  {
    name: 'Bosphorus Bridge',
    mid: 5.8,
    line: [
      [29.04017, 41.040027],
      [29.030503, 41.049336],
      [29.027343, 41.052342],
      [29.026512, 41.053078],
      [29.025262, 41.054],
      [29.023771, 41.054898],
      [29.021507, 41.056177],
    ],
    ends: [30, 40.9],
    spans: [
      [
        [29.03821, 41.04181],
        [29.030275, 41.04946],
      ],
    ],
    deck: [62, 67],
    top: 165,
    side: [255, 231],
    width: 28,
    box: 3,
    style: 'plain',
    color: '#a7adb2',
    bare: true,
  },
  {
    name: 'Akashi Kaikyō Bridge',
    mid: -7.3,
    line: [
      [135.036376, 34.635816],
      [135.035979, 34.634828],
      [135.035571, 34.633998],
      [135.034772, 34.632775],
      [135.034252, 34.632096],
      [135.008368, 34.601978],
      [135.007703, 34.601038],
      [135.007333, 34.600314],
      [135.00706, 34.599558],
    ],
    ends: [26, 44.4],
    spans: [
      [
        [135.0273, 34.624],
        [135.01473, 34.60939],
      ],
    ],
    deck: [72, 80],
    top: 298.3,
    side: [960, 960],
    width: 35.5,
    truss: 14,
    style: 'cross',
    color: '#8fa39b',
  },
  {
    name: 'Humber Bridge',
    mid: -4.5,
    line: [
      [-0.449211, 53.696922],
      [-0.450906, 53.716771],
    ],
    ends: [2.8, 14.8],
    spans: [
      [
        [-0.449575, 53.701638],
        [-0.450637, 53.714312],
      ],
    ],
    deck: [31, 35],
    top: 155.5,
    side: [530, 280],
    width: 22,
    box: 4,
    style: 'plain',
    color: '#b7b2a6',
  },
  {
    name: 'Forth Road Bridge',
    mid: -4.6,
    line: [
      [-3.403455, 56.011995],
      [-3.404142, 55.99695],
      [-3.404582, 55.989149],
    ],
    ends: [30.5, 28.9],
    spans: [
      [
        [-3.40379, 56.00598],
        [-3.40422, 55.99695],
      ],
    ],
    deck: [46, 50],
    top: 156,
    side: [408, 408],
    width: 22,
    truss: 8.4,
    style: 'cross',
    color: '#9aa3a6',
  },
  {
    name: 'Sydney Harbour Bridge',
    mid: -3,
    line: [
      [151.211475, -33.843339],
      [151.212489, -33.846253],
      [151.212747, -33.847541],
      [151.212795, -33.84796],
      [151.212784, -33.84841],
      [151.212618, -33.849234],
      [151.212489, -33.849572],
      [151.209034, -33.855074],
      [151.208997, -33.855195],
      [151.206878, -33.858625],
      [151.206631, -33.859088],
    ],
    ends: [34.1, 31.7],
    spans: [
      [
        [151.21206, -33.85025],
        [151.20918, -33.85485],
      ],
    ],
    deck: [54, 57],
    arch: [116, 134],
    width: 30,
    half: 27,
    plate: 25,
    style: 'arch',
    color: '#5d666c',
  },
  {
    name: 'Millau Viaduct',
    mid: 7.3,
    line: [
      [3.024684, 44.068979],
      [3.023574, 44.073959],
      [3.023, 44.076911],
      [3.02249, 44.07999],
      [3.022056, 44.083057],
      [3.021691, 44.08609],
      [3.02124, 44.091026],
    ],
    ends: [659.2, 580.9],
    masts: [
      [3.0242, 44.07064],
      [3.02356, 44.07362],
      [3.02296, 44.0767],
      [3.02243, 44.07985],
      [3.02197, 44.08295],
      [3.0216, 44.08613],
      [3.02128, 44.08921],
    ],
    width: 28,
    box: 4.2,
    style: 'masts',
    color: '#dcdad4',
  },
  {
    name: 'Tower Bridge',
    line: [
      [-0.0742, 51.5072],
      [-0.075161, 51.505814],
      [-0.075569, 51.505217],
      [-0.0766, 51.50372],
    ],
    ends: [5, 4],
    spans: [
      [
        [-0.07514, 51.50586],
        [-0.0756, 51.50517],
      ],
    ],
    deck: [9.4, 9.8],
    width: 15,
    style: 'twin',
    color: '#b8ab91',
  },
];
const near = new Map<number, Famous[]>();
/** The famous bridges that touch this square, ready to be asked for the height of their road. */
export function famous(tx: number, ty: number): Famous[] {
  const key = tx * N + ty,
    known = near.get(key);
  if (known) return known;
  const out: Famous[] = [];
  for (const b of BRIDGES) {
    const p = b.line.map((q) => spot(...q, tx, ty)),
      m = p[0].m;
    if (!p.some((q) => q.x > -4 * EXT && q.x < 5 * EXT && q.y > -4 * EXT && q.y < 5 * EXT)) continue;
    const S = [0];
    for (let i = 1; i < p.length; i++) S.push(S[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y) * m);
    const L = S[S.length - 1];
    /** The closest spot of the middle line: how far along (s), how far to the side (v), and the way it runs. */
    const on = (x: number, y: number): Closest => {
      let best: Closest | null = null;
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1],
          dx = p[i].x - a.x,
          dy = p[i].y - a.y,
          l2 = dx * dx + dy * dy,
          k = ((x - a.x) * dx + (y - a.y) * dy) / l2,
          c = Math.min(1, Math.max(0, k)),
          d = Math.hypot(a.x + dx * c - x, a.y + dy * c - y) * m;
        if (!best || d < best.d) {
          const l = Math.sqrt(l2);
          best = {
            d,
            s: S[i - 1] + l * c * m,
            over: Math.abs(k - c) * l * m,
            v: (((x - a.x) * dy - (y - a.y) * dx) / l) * m,
            dx: dx / l,
            dy: dy / l,
          };
        }
      }
      return best as Closest;
    };
    const spans = (b.spans ?? [])
        .map((q) =>
          q
            .map((t): BridgeSpot => {
              const e = spot(...t, tx, ty);
              return { ...e, s: on(e.x, e.y).s };
            })
            .sort((u, v) => u.s - v.s),
        )
        .sort((u, v) => u[0].s - v[0].s),
      stops: Pair[] = [[0, b.ends[0]]];
    const deck = b.deck ?? b.ends;
    for (const [u, v] of spans) stops.push([u.s, deck[0]], [v.s, deck[0]]);
    stops.push([L, b.ends[1]]);
    const height = (s: number) => {
      let i = 1;
      while (i < stops.length - 1 && stops[i][0] < s) i++;
      const [s0, h0] = stops[i - 1],
        [s1, h1] = stops[i],
        k = (s - s0) / (s1 - s0 || 1),
        q = spans.find((e) => s > e[0].s && s < e[1].s);
      if (!q) return h0 + (h1 - h0) * k;
      const c = 2 * k - 1;
      return deck[0] + (deck[1] - deck[0]) * (1 - c * c);
    };
    const side = b.side ?? [0, 0],
      from = b.masts || b.arch ? 0 : spans[0][0].s - side[0],
      to = b.masts || b.arch ? L : spans[spans.length - 1][1].s + side[1],
      half = b.half ?? b.width / 2 + 5;
    out.push({
      ...b,
      p,
      S,
      L,
      m,
      on,
      height,
      spansAt: spans,
      from,
      to,
      /** Height of the road above the sea at a spot, for a line that runs along the bridge. Null if it is not part of it. */
      road(x, y, dx, dy, layer) {
        const q = on(x, y);
        if (q.over > 1 || Math.abs(q.v - (b.mid ?? 0)) > half || Math.abs(q.dx * dx + q.dy * dy) < 0.94) return null;
        let z = 0;
        if (layer !== undefined && b.layer) {
          if (layer < b.layer) {
            if (!b.drop || layer < b.layer - 2) return null;
            z = -b.drop;
          } else if (layer > b.layer) z = b.rise ?? 0;
        }
        return {
          h: height(q.s) + z * Math.min(1, Math.min(q.s, L - q.s) / 150),
          s: q.s,
          rest: Math.min(q.s, L - q.s),
          free: q.s > from && q.s < to,
        };
      },
    });
  }
  if (near.size > 300) near.clear();
  near.set(key, out);
  return out;
}

// ---------- the buildings ----------
// gone: which parts of the map make room for it. It gets the middle of the part (x, y in metres), its size, and its lowest and highest point.
const far = (r: number) => (x: number, y: number) => Math.hypot(x, y) < r;
const PLACES: { name: string; at: Pair; gone: Gone; make(k: Kit): void }[] = [
  {
    name: 'Eiffel Tower',
    at: [2.2945, 48.8584],
    gone: (x, y) => Math.hypot(x, y + 16) < 85,
    make: (k) => iron(k, 0, -16, 45, '#706550', EIFFEL),
  },
  {
    name: 'Tokyo Tower',
    at: [139.74543, 35.65858],
    gone: (x, y, _a, _lo, hi) => Math.hypot(x, y) < 60 && hi > 22,
    make: (k) => iron(k, 0, 0, 45, '#d5502e', TOKYO, '#ece8e0'),
  },
  {
    name: 'Statue of Liberty',
    at: [-74.0445, 40.6892],
    gone: (x, y, _a, _lo, hi) => hi > 48 && Math.hypot(x, y) < 30,
    make: liberty,
  },
  { name: 'Leaning Tower of Pisa', at: [10.3966, 43.723], gone: (x, y) => Math.hypot(x - 3, y) < 6, make: pisa },
  { name: 'Christ the Redeemer', at: [-43.210487, -22.951916], gone: far(14), make: cristo },
  { name: 'Sydney Opera House', at: [151.2153, -33.8568], gone: () => false, make: opera },
  {
    name: 'Taj Mahal',
    at: [78.0421, 27.175],
    gone: (x, y, a, _lo, hi) => Math.hypot(x, y) < 80 && (hi > 40 || a < 130) && hi > 6,
    make: taj,
  },
  { name: 'Colosseum', at: [12.4922, 41.8902], gone: (x, y) => Math.hypot(x - 9, y - 1) < 100, make: colosseum },
  {
    name: 'Gateway Arch',
    at: [-90.1848, 38.6247],
    gone: (x, y, _a, _lo, hi) => Math.hypot(x + 15, y + 10) < 105 && hi > 40,
    make: gateway,
  },
  {
    name: 'London Eye',
    at: [-0.1195, 51.5033],
    gone: (x, y, a) => Math.abs(x + 12) < 24 && Math.abs(y - 5) < 70 && a < 800,
    make: eye,
  },
  { name: 'Stonehenge', at: [-1.826189, 51.178844], gone: far(30), make: stonehenge },
];
/** Open ground around these places, where no invented trees grow: [longitude, latitude, metres]. */
export const CLEAR: Triple[] = [
  [2.2945, 48.85826, 75],
  [10.39664, 43.723, 14],
  [-43.210487, -22.951916, 16],
  [12.49231, 41.89021, 98],
  [-1.826189, 51.178844, 120],
  [139.74543, 35.65858, 55],
];
/** Says for the parts of the map in this square whether something better stands there. x and y are steps of the square, a is square metres. */
export function replaced(tx: number, ty: number): Gone {
  const L = PLACES.map((p) => ({ ...spot(...p.at, tx, ty), gone: p.gone })).filter(
      (p) => p.x > -EXT && p.x < 2 * EXT && p.y > -EXT && p.y < 2 * EXT,
    ),
    T = famous(tx, ty).flatMap((b) => [
      ...b.spansAt.flat().map((q) => ({ ...q, r: b.arch ? 45 : 26 })),
      ...(b.masts ?? []).map((q) => ({ ...spot(...q, tx, ty), r: 16 })),
    ]);
  const twins = famous(tx, ty).filter((b) => b.style === 'twin');
  if (!L.length && !T.length) return () => false;
  return (x, y, a, lo, hi) =>
    L.some((p) => p.gone((x - p.x) * p.m, (p.y - y) * p.m, a, lo, hi)) ||
    ((hi > 20 || lo > 5) && T.some((p) => Math.hypot(x - p.x, y - p.y) * p.m < p.r)) ||
    (hi < 15 &&
      twins.some((b) => {
        const q = b.on(x, y);
        return q.d < 24 && q.s > 60 && q.s < b.L - 60;
      }));
}

/** Tools to build with, around one place. `o`: { R, t, tx, ty, bucket, put, tri, foot }. */
function tools(o: LandmarkSite, at: Pair, base: number): Kit {
  const { tx, ty, bucket, put, tri, foot } = o,
    c = spot(...at, tx, ty),
    d = tileDir(tx, ty, c.x, c.y),
    l = Math.hypot(d[0], d[2]),
    E = [-d[2] / l, 0, d[0] / l],
    F = [(-d[1] * d[0]) / l, l, (-d[1] * d[2]) / l],
    px = (p: readonly number[]): Pair => [c.x + p[0] / c.m, c.y - p[1] / c.m],
    clampx = (v: number) => Math.min(EXT - 1, Math.max(0, v));
  const k: Kit = {
    base,
    warp: null,
    part: false,
    c,
    px,
    /** A flat piece. `ref`: a point behind it, or null to show it from both sides. */
    face(p, ref, col) {
      let v = p;
      if (k.warp) {
        v = p.map(k.warp);
        ref &&= k.warp(ref);
      }
      const mid = vec((i) => v.reduce((a, q) => a + q[i], 0) / v.length),
        m = px(mid);
      if (k.part && (m[0] < 0 || m[1] < 0 || m[0] >= EXT || m[1] >= EXT)) return;
      let n = unitv(cross(sub(v[1], v[0]), sub(v[2], v[0])));
      if (n.some(Number.isNaN) || !dot(n, n)) return;
      if (ref && dot(n, sub(mid, ref)) < 0) n = opposite(n);
      const b = bucket(clampx(m[0]), clampx(m[1]));
      for (const s of ref ? [1] : [1, -1]) {
        const w = vec((i) => (E[i] * n[0] + F[i] * n[1] + d[i] * n[2]) * s),
          id = v.map((q) => put(b, tileDir(tx, ty, ...px(q)), base + q[2], w, [...col, 0.2], -1, -1));
        for (let i = 2; i < id.length; i++) tri(b, id[0], id[i - 1], id[i]);
      }
    },
    /** Side walls between two rings of the same length, and a lid if asked for. */
    skin(a, b, col, lid) {
      const mid = vec(
        (i) => (a.reduce((s, q) => s + q[i], 0) + b.reduce((s, q) => s + q[i], 0)) / (a.length + b.length),
      );
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length,
          q = [a[i], a[j], b[j], b[i]].filter((p, n, all) => n === 0 || Math.hypot(...sub(p, all[n - 1])) > 1e-3);
        if (q.length > 2) k.face(q, mid, col);
      }
      if (lid) k.face(b, mid, col);
    },
    /** A straight bar. */
    bar(a, b, w, col, h = w, n = 4) {
      const ax = unitv(sub(b, a)),
        s = unitv(cross(ax, Math.abs(ax[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1])),
        t = cross(s, ax),
        ring = (p: Triple) =>
          Array.from({ length: n }, (_, i) => {
            const u = ((i + 0.5) / n) * TAU,
              r = n === 4 ? Math.SQRT1_2 : 0.5;
            return add(add(p, s, Math.cos(u) * w * r), t, Math.sin(u) * h * r);
          });
      k.skin(ring(a), ring(b), col);
    },
    /** A round body: [radius, height] from the bottom up. `flat` squeezes it in one direction. */
    turn(x, y, prof, n, col, rot = 0, flat = 1) {
      const ring = ([r, z]: Pair) =>
        Array.from({ length: n }, (_, i): Triple => {
          const u = (i / n) * TAU,
            a = Math.cos(u) * r,
            b = Math.sin(u) * r * flat;
          return [x + a * Math.cos(rot) - b * Math.sin(rot), y + a * Math.sin(rot) + b * Math.cos(rot), z];
        });
      for (let i = 1; i < prof.length; i++)
        k.skin(
          ring(prof[i - 1]),
          ring(prof[i]),
          (Array.isArray(col[0]) ? col[i - 1] : col) as Colour,
          i === prof.length - 1 && prof[i][0] > 0.05,
        );
    },
    rect: (x, y, hx, hy, rot = 0, z = 0) =>
      (
        [
          [-hx, -hy],
          [hx, -hy],
          [hx, hy],
          [-hx, hy],
        ] as Pair[]
      ).map(
        ([a, b]): Triple => [x + a * Math.cos(rot) - b * Math.sin(rot), y + a * Math.sin(rot) + b * Math.cos(rot), z],
      ),
    box(x, y, hx, hy, z0, z1, col, rot = 0, top = 1, solid = true) {
      const a = k.rect(x, y, hx, hy, rot, z0),
        b = k.rect(x, y, hx * top, hy * top, rot, z1);
      k.skin(a, b, col, true);
      if (z0 > 0.5) k.face(a, [x, y, z1], col);
      if (solid) k.solid([a], z0, z1);
    },
    /** Something you cannot walk through, and can stand on. `rings`: the outline, then holes. */
    solid(rings, z0, z1) {
      if (!foot) return;
      const R = rings.map((r) => r.map((p) => px(k.warp ? k.warp([p[0], p[1], z0]) : p)));
      const m = R[0].reduce((a, q): Pair => [a[0] + q[0] / R[0].length, a[1] + q[1] / R[0].length], [0, 0]);
      if (k.part && (m[0] < 0 || m[1] < 0 || m[0] >= EXT || m[1] >= EXT)) return;
      foot.items.push(foot.rings.length / 2, R.length, base + z0, base + z1, 0);
      for (const r of R) {
        foot.rings.push(foot.pts.length / 2, r.length);
        for (const p of r) foot.pts.push(p[0], p[1]);
      }
    },
  };
  return k;
}
/** Builds everything famous that stands in this square. */
export function landmarks(o: LandmarkSite) {
  for (const p of PLACES) {
    const c = spot(...p.at, o.tx, o.ty);
    if (c.x < 0 || c.y < 0 || c.x >= EXT || c.y >= EXT) continue;
    p.make(tools(o, p.at, o.t.ground(...tileDir(o.tx, o.ty, c.x, c.y)).r));
  }
  for (const b of famous(o.tx, o.ty)) {
    const k = tools(o, b.line[0], o.R);
    k.part = true;
    build(k, b, o);
  }
}

// Towers of iron bars: [height, half the width at the outside, width of one leg]. Where the legs meet they become one.
const EIFFEL: Iron = {
  rows: [
    [0, 62.5, 25],
    [14, 54.5, 22.5],
    [28, 47, 20],
    [43, 39.8, 17.5],
    [57, 34, 15],
    [72, 29, 13.4],
    [87, 24.6, 12],
    [101, 21.2, 11],
    [115, 18.4, 10.2],
    [130, 15.4, 9.2],
    [146, 13, 8.6],
    [162, 11, 8.2],
    [178, 9.6, 8],
    [194, 8.5, 8.5],
    [210, 7.6, 7.6],
    [226, 6.8, 6.8],
    [242, 6.2, 6.2],
    [259, 5.7, 5.7],
    [276, 5.3, 5.3],
  ],
  floors: [
    [57, 61.5, 36, 15],
    [115, 119.5, 21, 0],
    [274, 278, 8.6, 0],
  ],
  arch: [57, 37, 39],
  foot: 4.5,
  cap: [
    [278, 283, 6],
    [283, 290, 4.2],
    [290, 300, 2.4],
  ],
  pole: 330,
  bar: 1.5,
};
const TOKYO: Iron = {
  rows: [
    [0, 47, 13],
    [18, 37.5, 11],
    [36, 29.5, 9.4],
    [54, 23.4, 8.2],
    [72, 18.8, 7.4],
    [90, 15.2, 6.8],
    [106, 12.6, 6.4],
    [122, 10.6, 6.4],
    [138, 9, 9],
    [150, 8, 8],
    [166, 6.9, 6.9],
    [182, 6, 6],
    [198, 5.2, 5.2],
    [214, 4.5, 4.5],
    [226, 4, 4],
    [240, 3.2, 3.2],
    [252, 2.6, 2.6],
  ],
  floors: [
    [143, 151, 12.5, 0],
    [222, 228, 6, 0],
  ],
  foot: 3,
  cap: [
    [252, 285, 1.6],
    [285, 310, 1],
  ],
  pole: 332.6,
  bar: 1.1,
  bands: true,
};
function iron(k: Kit, x: number, y: number, turn: number, color: string, T: Iron, second?: string) {
  const A = rgb(color),
    B = second ? rgb(second) : A,
    a = turn * RAD,
    at = (u: number, v: number, z: number): Triple => [
      x + u * Math.cos(a) - v * Math.sin(a),
      y + u * Math.sin(a) + v * Math.cos(a),
      z,
    ],
    R = T.rows,
    sides: Pair[] = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ],
    pale = A.map((v) => v * 0.82);
  const at2 = (s: Pair, o: number, w: number, i: number): Pair => {
    const [ou, ov] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ][i];
    return [s[0] * (o - w * ou), s[1] * (o - w * ov)];
  };
  for (let i = 1; i < R.length; i++) {
    const [z0, o0, w0] = R[i - 1],
      [z1, o1, w1] = R[i],
      one = w0 >= o0 - 0.01,
      col = T.bands && z0 > 105 ? (Math.floor((z0 - 105) / 30) % 2 ? B : A) : A,
      w = T.bar * (0.45 + (0.55 * o0) / R[0][1]);
    if (one) {
      const p = sides.map((s) => at(s[0] * o0, s[1] * o0, z0)),
        q = sides.map((s) => at(s[0] * o1, s[1] * o1, z1));
      for (let j = 0; j < 4; j++) {
        const n = (j + 1) % 4;
        k.bar(p[j], q[j], w * 1.5, col);
        k.bar(p[j], q[n], w * 0.7, col);
        k.bar(p[n], q[j], w * 0.7, col);
        k.bar(q[j], q[n], w * 0.7, col);
      }
      k.solid([p], z0, z1);
      continue;
    }
    for (const s of sides) {
      const P = [0, 1, 2, 3].map((j) => at(...at2(s, o0, w0, j), z0)),
        Q = [0, 1, 2, 3].map((j) => at(...at2(s, o1, w1, j), z1));
      k.solid([P.map((v, j) => mix(v, Q[j], 0.5))], z0, z1);
      for (let j = 0; j < 4; j++) {
        const n = (j + 1) % 4;
        k.bar(P[j], Q[j], w, col);
        k.bar(Q[j], Q[n], w * 0.6, col);
        const m = 2;
        for (let h = 0; h < m; h++) {
          const g = (v: Triple, u: Triple, r: number) => mix(v, u, (h + r) / m);
          k.bar(g(P[j], Q[j], 0), g(P[n], Q[n], 1), w * 0.5, col);
          k.bar(g(P[n], Q[n], 0), g(P[j], Q[j], 1), w * 0.5, col);
        }
      }
    }
  }
  for (const s of sides) {
    const [, o, w] = R[0];
    const [fx, fy] = at(s[0] * (o - w / 2), s[1] * (o - w / 2), 0);
    k.box(fx, fy, w / 2 + 1.5, w / 2 + 1.5, -3, T.foot, rgb('#a39a86'), a);
  }
  for (const [z0, z1, h, hole] of T.floors) {
    const sq = (r: number, z: number) => sides.map((s) => at(s[0] * r, s[1] * r, z)),
      c = T.bands ? B : A;
    k.skin(sq(h - 1, z0), sq(h, z1), c, !hole);
    if (hole) {
      k.skin(sq(h, z1), sq(h, z1 + 1.1), c);
      for (const z of [z0, z1])
        for (let j = 0; j < 4; j++) {
          const n = (j + 1) % 4;
          k.face([sq(h, z)[j], sq(h, z)[n], sq(hole, z)[n], sq(hole, z)[j]], [x, y, (z0 + z1) / 2], pale);
        }
      for (let j = 0; j < 4; j++)
        k.face([sq(hole, z0)[j], sq(hole, z0)[(j + 1) % 4], sq(hole, z1)[(j + 1) % 4], sq(hole, z1)[j]], null, c);
    } else k.face(sq(h - 1, z0), [x, y, z1], c);
    k.solid(hole ? [sq(h, z0), sq(hole, z0)] : [sq(h, z0)], z0, z1);
  }
  if (T.arch) {
    const [top, r, z] = T.arch,
      off = (h: number) => {
        let i = 1;
        while (i < R.length - 1 && R[i][0] < h) i++;
        const u = (h - R[i - 1][0]) / (R[i][0] - R[i - 1][0]);
        return R[i - 1][1] + (R[i][1] - R[i - 1][1]) * u;
      };
    for (let j = 0; j < 4; j++) {
      const b = (j * Math.PI) / 2,
        g = (q: number, h: number) => {
          const f = off(h);
          return at(q * Math.cos(b) - f * Math.sin(b), q * Math.sin(b) + f * Math.cos(b), h);
        },
        n = 18,
        pt = (i: number, e: number) => {
          const t = (i / n) * Math.PI;
          return g(Math.cos(t) * (r + e), Math.min(top - 2, z - r + 14 + Math.sin(t) * (r + e - 12)));
        };
      for (let i = 0; i < n; i++) {
        k.bar(pt(i, 0), pt(i + 1, 0), 1, A);
        k.bar(pt(i, 3), pt(i + 1, 3), 0.8, A);
        k.bar(pt(i, i % 2 ? 0 : 3), pt(i + 1, i % 2 ? 3 : 0), 0.5, A);
      }
    }
  }
  for (const [z0, z1, h] of T.cap) k.box(x, y, h, h, z0, z1, T.bands ? A : pale, a, 0.85);
  const last = T.cap[T.cap.length - 1][1];
  k.bar([x, y, last], [x, y, T.pole], 1, A);
}

function liberty(k: Kit) {
  // 46 m of copper on a pedestal that the map has. She looks to the south-east.
  const C = rgb('#79ab98'),
    D = rgb('#6b9c8b'),
    G = rgb('#e2b84c'),
    x = -3,
    y = 6,
    z = 47,
    f = -57 * RAD,
    at = (a: number, b: number, h: number): Triple => [
      x + a * Math.cos(f) + b * Math.sin(f),
      y + a * Math.sin(f) - b * Math.cos(f),
      z + h,
    ]; // a: forward, b: to her right
  const robe: Pair[] = [
      [5.4, 0],
      [5.2, 3],
      [4.7, 9],
      [4.3, 15],
      [4.4, 19],
      [4.5, 22],
      [4.1, 25],
      [3.4, 27],
      [1.5, 28.4],
    ],
    n = 24,
    ring = ([r, h]: Pair) =>
      Array.from({ length: n }, (_, i) => {
        const u = (i / n) * TAU,
          q = r * (1 - (i % 2) * 0.13 * Math.min(1, (28.4 - h) / 12));
        return at(Math.cos(u) * q * 0.86, Math.sin(u) * q, h);
      });
  for (let i = 1; i < robe.length; i++)
    k.skin(ring(robe[i - 1]), ring(robe[i]), i % 2 ? C : C.map((v) => v * 0.97), i === robe.length - 1);
  for (let i = 0; i < 6; i++)
    k.bar(at(-3.8 + i * 1.3, 4.2, 23.5 - i * 1.5), at(-3.2 + i * 1.3, -2, 17 - i * 2.6), 0.9, D); // the cloak
  k.solid([k.rect(x, y, 4.8, 4.8, f)], 47, 74);
  const head = (r: number, h: number, a = 0.25) =>
      Array.from({ length: 12 }, (_, i) =>
        at(a + Math.cos((i / 12) * TAU) * r * 1.08, Math.sin((i / 12) * TAU) * r * 0.92, h),
      ),
    H: Pair[] = [
      [1.05, 28],
      [1.15, 29.4],
      [1.75, 30.4],
      [1.95, 31.8],
      [1.8, 33],
      [1.1, 33.9],
    ];
  for (let i = 1; i < H.length; i++) k.skin(head(...H[i - 1]), head(...H[i]), C, i === H.length - 1);
  k.bar(at(2.1, 0, 31.7), at(2.6, 0, 31), 0.5, C);
  k.skin(head(2.25, 32.1), head(2.5, 33.2), D);
  for (let i = 0; i < 7; i++) {
    const u = (i - 3) * 25 * RAD,
      c = [Math.cos(u), Math.sin(u)];
    const p = at(0.25 + c[0] * 0.5, c[1] * 2.3, 33.2 + Math.cos(u) * 0.8),
      q = at(0.25 + c[0] * 1.6, c[1] * 4.9, 33.8 + Math.cos(u) * 3.1);
    k.skin(k.rect(p[0], p[1], 0.35, 0.35, f, p[2]), k.rect(q[0], q[1], 0.05, 0.05, f, q[2]), C);
  }
  k.bar(at(0, 3, 26), at(0.6, 4.6, 32), 2.3, C, 2.3, 8);
  k.bar(at(0.6, 4.6, 32), at(0.9, 4.7, 38.4), 1.7, C, 1.7, 8);
  k.bar(at(0.9, 4.7, 38.2), at(0.9, 4.7, 41), 0.9, D, 0.9, 8);
  const T = at(0.9, 4.7, 0);
  k.turn(
    T[0],
    T[1],
    [
      [0.6, z + 40],
      [2, z + 41.3],
      [2, z + 42.2],
      [1.1, z + 42.3],
    ],
    12,
    D,
  );
  k.turn(
    T[0],
    T[1],
    [
      [0.8, z + 42.3],
      [1.25, z + 43.6],
      [0.7, z + 45],
      [0.05, z + 46],
    ],
    8,
    G,
  );
  k.bar(at(0, -3.2, 25.6), at(1.2, -4.4, 20.4), 2.2, C, 2.2, 8);
  k.bar(at(1.2, -4.4, 20.4), at(3.8, -3.6, 19.8), 1.6, C, 1.6, 8);
  const t: Pair[] = [
    [3.2, -5.2],
    [4.6, -2],
  ];
  k.skin(
    [at(...t[0], 18), at(...t[1], 18), at(t[1][0] + 0.6, t[1][1], 18), at(t[0][0] + 0.6, t[0][1], 18)],
    [
      at(t[0][0] - 1.2, t[0][1], 25),
      at(t[1][0] - 1.2, t[1][1], 25),
      at(t[1][0] - 0.6, t[1][1], 25),
      at(t[0][0] - 0.6, t[0][1], 25),
    ],
    D,
    true,
  ); // the tablet
}
function pisa(k: Kit) {
  // 56 m high, leaning 3.97 degrees to the south
  const W = rgb('#e6e1d6'),
    S = rgb('#cfc8ba'),
    DARK = rgb('#8f887b'),
    lean = Math.tan(3.97 * RAD),
    x = 3;
  k.warp = ([a, b, h]) => [a, b - h * lean, h - b * lean * 0.9];
  k.turn(
    x,
    0,
    [
      [8.2, -2],
      [8.2, 0.6],
      [7.7, 0.6],
      [7.7, 10.6],
      [8.1, 10.6],
      [8.1, 11.2],
    ],
    30,
    W,
  );
  for (let i = 0; i < 15; i++) {
    const u = (i / 15) * TAU;
    k.bar(
      [x + Math.cos(u) * 7.8, Math.sin(u) * 7.8, 0.6],
      [x + Math.cos(u) * 7.8, Math.sin(u) * 7.8, 10.6],
      0.7,
      S,
      0.7,
      6,
    );
  }
  for (let f = 0; f < 6; f++) {
    const z = 11.2 + f * 6.05,
      top = z + 6.05;
    k.turn(
      x,
      0,
      [
        [6.2, z],
        [6.2, top - 0.6],
      ],
      24,
      DARK,
    );
    k.turn(
      x,
      0,
      [
        [7.4, top - 1.7],
        [7.4, top - 0.6],
        [7.9, top - 0.6],
        [7.9, top],
      ],
      30,
      W,
    );
    k.face(
      Array.from({ length: 30 }, (_, i) => [
        x + Math.cos((i / 30) * TAU) * 7.4,
        Math.sin((i / 30) * TAU) * 7.4,
        top - 1.7,
      ]),
      [x, 0, top + 5],
      S,
    );
    for (let i = 0; i < 30; i++) {
      const u = ((i + 0.5) / 30) * TAU,
        p: Pair = [x + Math.cos(u) * 7.2, Math.sin(u) * 7.2];
      k.bar([...p, z], [...p, top - 1.7], 0.42, W, 0.42, 5);
    }
  }
  const z = 47.5;
  k.turn(
    x,
    0,
    [
      [5.3, z],
      [5.3, z + 6.6],
      [5.8, z + 6.6],
      [5.8, z + 7.4],
      [5, z + 7.4],
      [5, z + 8.4],
    ],
    20,
    W,
  );
  for (let i = 0; i < 8; i++) {
    const u = (i / 8) * TAU + 0.2,
      c = Math.cos(u),
      s = Math.sin(u),
      e = (w: number, h: number): Triple => [x + c * 5.4 - s * w, s * 5.4 + c * w, z + h];
    k.face(
      [e(-0.9, 0.8), e(0.9, 0.8), e(0.9, 4), e(0.55, 4.9), e(0, 5.2), e(-0.55, 4.9), e(-0.9, 4)],
      [x, 0, z + 3],
      DARK.map((v) => v * 0.45),
    );
  }
  k.solid(
    [Array.from({ length: 16 }, (_, i) => [x + Math.cos((i / 16) * TAU) * 7.8, Math.sin((i / 16) * TAU) * 7.8, 0])],
    -1,
    24,
  );
  k.solid(
    [
      Array.from({ length: 16 }, (_, i) => [
        x + Math.cos((i / 16) * TAU) * 7.8,
        Math.sin((i / 16) * TAU) * 7.8 - 2.4,
        0,
      ]),
    ],
    24,
    47.5,
  );
  k.solid(
    [
      Array.from({ length: 12 }, (_, i) => [
        x + Math.cos((i / 12) * TAU) * 5.3,
        Math.sin((i / 12) * TAU) * 5.3 - 3.5,
        0,
      ]),
    ],
    47.5,
    55.9,
  );
}
function cristo(k: Kit) {
  // 30 m on a pedestal of 8 m, the arms 28 m from hand to hand. He looks to the east.
  const C = rgb('#d3cfc3'),
    D = rgb('#bfbaad'),
    f = 12 * RAD,
    at = (a: number, b: number, h: number): Triple => [
      a * Math.cos(f) + b * Math.sin(f),
      a * Math.sin(f) - b * Math.cos(f),
      h,
    ],
    sq = (a: number, b: number, h: number, s = 0) => {
      const n = 12;
      return Array.from({ length: n }, (_, i) => {
        const u = (i / n) * TAU;
        return at(s + Math.cos(u) * a, Math.sin(u) * b, h);
      });
    };
  k.box(0, 0, 4.6, 5.2, -4, 7, rgb('#6d6a66'), f);
  k.box(0, 0, 3.9, 4.4, 7, 8, rgb('#5c5956'), f);
  const L: Triple[] = [
    [2.7, 3.4, 8],
    [2.6, 3.2, 12],
    [2.35, 2.95, 19],
    [2.3, 3, 25],
    [2.4, 3.6, 29],
    [2.1, 3.9, 31.4],
    [1.2, 1.6, 33],
  ];
  for (let i = 1; i < L.length; i++) k.skin(sq(...L[i - 1]), sq(...L[i]), C, i === L.length - 1);
  for (let i = -2; i <= 2; i++) k.bar(at(2.5, i * 1.05, 8), at(2.35, i * 0.9, 27), 0.45, D);
  for (const s of [1, -1]) {
    const A: [number, number, number, number][] = [
        [2.6, 1.5, 2.5, 30],
        [7, 1.35, 1.9, 30.3],
        [11.4, 1.35, 1.75, 30.6],
      ],
      ring = ([b, u, v, h]: [number, number, number, number]) =>
        Array.from({ length: 8 }, (_, i) => {
          const t = (i / 8) * TAU;
          return at(Math.cos(t) * u, s * b, h + Math.sin(t) * v);
        });
    k.skin(ring(A[0]), ring(A[1]), C);
    k.skin(ring(A[1]), ring(A[2]), C, true);
    k.bar(at(0, s * 11.4, 30.8), at(0.1, s * 14, 31), 1.5, D, 0.6);
    k.face(
      [at(0, s * 3, 28.6), at(0, s * 11.3, 29.2), at(0, s * 10.6, 26.6), at(0, s * 6, 26), at(0, s * 3.1, 22)],
      null,
      C,
    );
  }
  const H: Pair[] = [
    [0.9, 32.6],
    [1.25, 33.9],
    [1.5, 35.4],
    [1.45, 36.9],
    [0.8, 38],
  ];
  for (let i = 1; i < H.length; i++)
    k.skin(
      sq(H[i - 1][0] * 1.05, H[i - 1][0] * 0.9, H[i - 1][1], 0.2),
      sq(H[i][0] * 1.05, H[i][0] * 0.9, H[i][1], 0.2),
      C,
      i === H.length - 1,
    );
  k.solid([k.rect(0, 0, 3, 3.6, f)], 8, 37);
  k.solid([k.rect(0, 0, 1.4, 14, f)], 28.5, 32);
}
/** One pair of shells of the Opera House: each half is cut from a ball of 75 m, as in the real building. t: low end of the ridge, a: the high tip, l and r: the feet. */
function shell(k: Kit, t: Triple, a: Triple, l: Pair, r: Pair, z = 5) {
  const W = rgb('#efeade'),
    S = rgb('#ddd7c8'),
    GL = rgb('#4b5c62'),
    n = 10,
    m = 8,
    T: Triple = [t[0], t[1], t[2]],
    A = a,
    plane = unitv(cross(sub(A, T), [0, 0, 1])),
    ribs: Triple[][] = [];
  for (const foot of [l, r]) {
    const P: Triple = [foot[0], foot[1], z],
      ab = sub(A, T),
      ac = sub(P, T),
      q = cross(ab, ac),
      q2 = dot(q, q),
      cc = vec((i) => (cross(q, ab)[i] * dot(ac, ac) + cross(ac, q)[i] * dot(ab, ab)) / (2 * q2)),
      R2 = 75 ** 2 - dot(cc, cc),
      c0 = add(T, cc);
    let u = unitv(q);
    if (u[2] > 0) u = opposite(u);
    const O = add(c0, u, Math.sqrt(Math.max(0, R2))),
      out = (p: Triple) => {
        const v = sub(p, O);
        return add(O, v, 75 / Math.hypot(...v));
      };
    const ridge = (s: number) => {
      const p = mix(T, A, s),
        dir = unitv(cross(plane, sub(A, T))),
        up = dir[2] < 0 ? opposite(dir) : dir,
        v = sub(p, O),
        b = dot(v, up),
        c = dot(v, v) - 5625;
      return add(p, up, Math.max(0, -b + Math.sqrt(Math.max(0, b * b - c))));
    };
    const at = (i: number, j: number) => (j === 0 ? P : j === m ? ridge(i / n) : out(mix(P, ridge(i / n), j / m)));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const v = j ? [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] : [P, at(i + 1, 1), at(i, 1)];
        k.face(v, O, (i + j) % 2 ? W : W.map((e) => e * 0.985));
        k.face(
          v.map((p) => add(p, unitv(sub(p, O)), -0.7)),
          add(v[0], sub(v[0], O)),
          S,
        );
      }
    ribs.push(Array.from({ length: m + 1 }, (_, j) => at(n, j)));
  }
  const [bx, by] = sub(T, A),
    back = unitv([bx, by, 0]),
    [L, Q] = ribs;
  for (let j = 0; j < m; j++) {
    const s = (p: Triple, e: number) => add(p, back, 3 + 4 * (1 - e / m));
    k.face(
      [s(L[j], j), s(Q[j], j), s(Q[j + 1], j + 1), s(L[j + 1], j + 1)].filter(
        (p, i, all) => i === 0 || Math.hypot(...sub(p, all[i - 1])) > 0.01,
      ),
      null,
      GL,
    );
  }
  const c: Pair = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2],
    hi = A[2],
    tip: Pair = [c[0] + (A[0] - c[0]) * 0.55, c[1] + (A[1] - c[1]) * 0.55];
  k.solid([([l, [t[0], t[1]], r, tip] as Pair[]).map((p): Triple => [p[0], p[1], 0])], 0, z + (hi - z) * 0.45);
}
function opera(k: Kit) {
  // heights above the harbour; the base of the shells is the platform the map has
  const g = -4,
    shells: [Triple, Triple, Pair, Pair][] = [
      [
        [-31, -34, 14],
        [-28.5, 13, 67],
        [-54, -7],
        [-5, -9],
      ],
      [
        [-30, 5, 16],
        [-28.3, 31, 54],
        [-56, 13],
        [-1.5, 12],
      ],
      [
        [-28.5, 27, 12],
        [-27.4, 55, 39],
        [-52, 33],
        [-4, 31],
      ],
      [
        [-31, -36, 14],
        [-32, -75, 44],
        [-47, -57],
        [-16, -58],
      ],
      [
        [11.5, -34, 13],
        [26.7, 0, 55],
        [37, -22],
        [2, -7],
      ],
      [
        [24.5, -5, 14],
        [32.4, 14, 45],
        [46.5, -9],
        [7, 9],
      ],
      [
        [31, 9.5, 11],
        [40.8, 31, 33],
        [49.8, 6],
        [16, 21.5],
      ],
      [
        [10, -37, 12],
        [-3, -66, 36],
        [15.5, -56.5],
        [-9, -46],
      ],
      [
        [-55.5, -78, 9],
        [-62, -104, 24],
        [-71, -81],
        [-44, -87],
      ],
      [
        [-57, -84, 9],
        [-52.5, -66, 20],
        [-66, -72],
        [-44, -77],
      ],
    ];
  for (const s of shells) shell(k, [s[0][0], s[0][1], s[0][2] + g + 2], [s[1][0], s[1][1], s[1][2] + g], s[2], s[3], 5);
}
function taj(k: Kit) {
  const W = rgb('#efeae1'),
    D = rgb('#b3ab9f'),
    Y = rgb('#c9a94f'),
    x = -1,
    y = 2.5,
    on = (cx: number, cy: number, z: number, r: number, h: number, n: number) => {
      k.turn(
        cx,
        cy,
        [
          [r * 0.86, z],
          [r * 0.86, z + h * 0.2],
          [r * 1.0, z + h * 0.34],
          [r * 1.04, z + h * 0.46],
          [r * 0.97, z + h * 0.6],
          [r * 0.74, z + h * 0.76],
          [r * 0.38, z + h * 0.9],
          [r * 0.1, z + h],
        ],
        n,
        W,
      );
      k.bar([cx, cy, z + h], [cx, cy, z + h * 1.2], Math.max(0.25, r * 0.05), Y);
    };
  on(x, y, 29, 14.6, 34, 28);
  k.solid(
    [Array.from({ length: 16 }, (_, i) => [x + Math.cos((i / 16) * TAU) * 13, y + Math.sin((i / 16) * TAU) * 13, 0])],
    29,
    52,
  );
  for (const [a, b] of [
    [-18, -14],
    [-19, 20.5],
    [15, 20],
    [15, -13.5],
  ] as Pair[]) {
    k.turn(
      a,
      b,
      [
        [5.4, 30],
        [5.4, 30.8],
      ],
      8,
      W,
    );
    for (let i = 0; i < 8; i++) {
      const u = ((i + 0.5) / 8) * TAU;
      k.bar(
        [a + Math.cos(u) * 4.4, b + Math.sin(u) * 4.4, 30.5],
        [a + Math.cos(u) * 4.4, b + Math.sin(u) * 4.4, 35],
        0.7,
        W,
      );
    }
    k.turn(
      a,
      b,
      [
        [5.6, 35],
        [5.6, 35.7],
      ],
      8,
      W,
    );
    on(a, b, 35.7, 4.7, 8, 14);
  }
  for (const [a, b] of [
    [-48, 49],
    [46, 49],
    [-48, -48],
    [47, -46],
  ] as Pair[]) {
    const P: Pair[] = [
      [2.9, 0],
      [2.6, 15],
      [3.4, 15.4],
      [3.4, 16],
      [2.5, 16],
      [2.2, 28],
      [3, 28.4],
      [3, 29],
      [2.1, 29],
      [1.9, 36],
      [2.8, 36.4],
      [2.8, 37],
    ];
    k.turn(a, b, P, 12, W);
    for (let i = 0; i < 6; i++) {
      const u = (i / 6) * TAU;
      k.bar(
        [a + Math.cos(u) * 1.7, b + Math.sin(u) * 1.7, 37],
        [a + Math.cos(u) * 1.7, b + Math.sin(u) * 1.7, 39.4],
        0.35,
        W,
      );
    }
    on(a, b, 39.4, 2.1, 3.4, 10);
    k.solid([k.rect(a, b, 2.5, 2.5)], 0, 41);
  }
  // The pointed gates: one large in the middle of every side, small ones in two rows next to it.
  const arch = (c: Pair, u: Pair, w: number, z0: number, z1: number) => {
    const p = (s: number, z: number): Triple => [c[0] + u[0] * s, c[1] + u[1] * s, z],
      h = z1 - z0;
    k.face(
      [
        p(-w, z0),
        p(w, z0),
        p(w, z0 + h * 0.66),
        p(w * 0.86, z0 + h * 0.8),
        p(w * 0.5, z0 + h * 0.92),
        p(0, z1),
        p(-w * 0.5, z0 + h * 0.92),
        p(-w * 0.86, z0 + h * 0.8),
        p(-w, z0 + h * 0.66),
      ],
      [x, y, (z0 + z1) / 2],
      D,
    );
  };
  const gates: [Pair, Pair, number][] = [
    [[-1, 31.15], [1, 0], 1],
    [[-1, -26.6], [1, 0], 1],
    [[-29.6, 2.5], [0, 1], 1],
    [[27.2, 2.5], [0, 1], 1],
  ];
  for (const [c, u, half] of gates) {
    const n: Pair = [u[1], -u[0]],
      s = (c[0] - x) * n[0] + (c[1] - y) * n[1] > 0 ? 1 : -1,
      o = (e: number): Pair => [c[0] + n[0] * s * e, c[1] + n[1] * s * e];
    const P = [-9.6, 9.6].map((q): Pair => [o(-1)[0] + u[0] * q, o(-1)[1] + u[1] * q]),
      Q = [-9.6, 9.6].map((q): Pair => [o(1)[0] + u[0] * q, o(1)[1] + u[1] * q]),
      ring = (z: number): Triple[] => [
        [...P[0], z],
        [...P[1], z],
        [...Q[1], z],
        [...Q[0], z],
      ];
    k.skin(ring(4), ring(33), W, true);
    arch(o(1.12), u, 6.6 * half, 5, 27);
    for (const q of [-14.5, 14.5])
      for (const z of [5, 17]) arch([o(0.15)[0] + u[0] * q, o(0.15)[1] + u[1] * q], u, 2.7, z + 0.4, z + 9.6);
  }
}
function colosseum(k: Kit) {
  // 189 by 156 m. Only the north side still has its full height of 48.5 m.
  const W = rgb('#cdb893'),
    S = rgb('#b9a27c'),
    DARK = rgb('#4e4233'),
    cx = 9.5,
    cy = 1,
    t = -22 * RAD,
    bays = 80,
    P = (u: number, a: number, b: number, z: number): Triple => {
      const e = Math.cos(u) * a,
        f = Math.sin(u) * b;
      return [cx + e * Math.cos(t) - f * Math.sin(t), cy + e * Math.sin(t) + f * Math.cos(t), z];
    },
    deg = (i: number) => ((((i + 0.5) / bays) * 360 + 540) % 360) - 180;
  for (let i = 0; i < bays; i++) {
    const u0 = (i / bays) * TAU,
      u1 = ((i + 1) / bays) * TAU,
      um = (u0 + u1) / 2,
      tall = deg(i) > 8 && deg(i) < 176,
      gate = i % 20 === 0 || i % 20 === 19,
      [a, b, top, rows]: [number, number, number, Pair[]] = tall
        ? [
            94.5,
            78,
            48.5,
            [
              [0, 10.5],
              [10.5, 22.3],
              [22.3, 33.9],
            ],
          ]
        : [
            82,
            64.5,
            33,
            [
              [0, 10.8],
              [10.8, 22],
            ],
          ],
      q = (u: number, d: number, z: number) => P(u, a - d, b - d, z),
      low = gate ? 7.4 : -2,
      mid = P(um, 60, 45, 15),
      wd = tall ? 12 : 9;
    k.face([q(u0, 0, low), q(u1, 0, low), q(u1, 0, top), q(u0, 0, top)], mid, i % 2 ? W : W.map((v) => v * 0.975));
    k.face([q(u0, 0, top), q(u1, 0, top), q(u1, 3, top), q(u0, 3, top)], [mid[0], mid[1], 0], S);
    k.face(
      [q(u0, 3, Math.max(low, 20)), q(u1, 3, Math.max(low, 20)), q(u1, 3, top), q(u0, 3, top)],
      add(q(um, 0, 20), sub(q(um, 0, 20), mid)),
      S,
    );
    for (const [z0, z1] of rows) {
      if (gate && !z0) {
        for (const u of [u0, u1])
          if (i % 20 === 0 ? u === u1 : u === u0)
            k.face([q(u, 0, -1), q(u, 34, -1), q(u, 34, 7.4), q(u, 0, 7.4)], null, S);
        k.face([q(u0, 0, 7.4), q(u1, 0, 7.4), q(u1, 34, 7.4), q(u0, 34, 7.4)], null, S);
        continue;
      }
      const w = 0.29,
        e = (s: number, z: number) => q(um + (u1 - u0) * s, -0.12, z),
        h = z1 - z0;
      k.face(
        [
          e(-w, z0 + 0.2),
          e(w, z0 + 0.2),
          e(w, z0 + h * 0.52),
          e(w * 0.7, z0 + h * 0.65),
          e(0, z0 + h * 0.7),
          e(-w * 0.7, z0 + h * 0.65),
          e(-w, z0 + h * 0.52),
        ],
        mid,
        DARK,
      );
      k.bar(q(u0, -0.5, z0), q(u0, -0.5, z1), 1, S);
      k.bar(q(u0, -0.5, z1), q(u1, -0.5, z1), 0.9, S);
    }
    if (tall && i % 2) {
      const e = (s: number, z: number) => q(um + (u1 - u0) * s, -0.12, z);
      k.face([e(-0.14, 40), e(0.14, 40), e(0.14, 42.6), e(-0.14, 42.6)], mid, DARK);
    } // small windows at the top
    const rows2: Triple[] = [
      [a - 3, b - 3, tall ? 30 : 24],
      [66, 50, 17],
      [65, 49, 13],
      [52, 36, 5],
      [43, 27.5, 3],
    ];
    for (let j = 1; j < rows2.length; j++) {
      const A = rows2[j - 1],
        B = rows2[j];
      if (gate && B[2] < 7) {
        if (j === 3) continue;
        continue;
      }
      const v = [P(u0, ...A), P(u1, ...A), P(u1, ...B), P(u0, ...B)];
      k.face(v, [cx, cy, -400], (i + j) % 2 ? S : W.map((c) => c * 0.86));
    }
    if (!gate)
      k.face([P(u0, 43, 27.5, -4), P(u1, 43, 27.5, -4), P(u1, 43, 27.5, 3), P(u0, 43, 27.5, 3)], P(um, 60, 45, 0), S);
    k.solid([[q(u0, 0, 0), q(u1, 0, 0), q(u1, wd, 0), q(u0, wd, 0)]], gate ? 7.4 : -2, gate ? 24 : tall ? 30 : 24);
    k.solid([[q(u0, 0, 0), q(u1, 0, 0), q(u1, 3, 0), q(u0, 3, 0)]], 24, top);
    if (!gate) {
      k.solid([[P(u0, 66, 50, 0), P(u1, 66, 50, 0), P(u1, 52, 36, 0), P(u0, 52, 36, 0)]], -2, 9);
      k.solid([[P(u0, 52, 36, 0), P(u1, 52, 36, 0), P(u1, 43, 27.5, 0), P(u0, 43, 27.5, 0)]], -2, 4);
    }
  }
}
function gateway(k: Kit) {
  // 192 m high and 192 m wide, three-sided steel
  const C = rgb('#c3cace'),
    A: Pair = [-42, -96],
    B: Pair = [12, 77],
    mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2],
    L = Math.hypot(B[0] - A[0], B[1] - A[1]),
    u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L],
    n = [-u[1], u[0]],
    F = 91.2,
    H = 190.5,
    c = 3.0022,
    fa = H / (Math.cosh(c) - 1),
    z = (x: number) => H - fa * (Math.cosh((c * x) / F) - 1),
    rows: Triple[][] = [];
  for (let i = 0; i <= 56; i++) {
    const s = i / 28 - 1,
      x = F * Math.sign(s) * (1 - (1 - Math.abs(s)) ** 1.6),
      h = z(x),
      g = (-fa * Math.sinh((c * x) / F) * c) / F,
      T = unitv([1, 0, g]),
      out = [-T[2], 0, T[0]],
      w = 16.46 + ((5.18 - 16.46) * h) / H,
      r = w / Math.sqrt(3),
      P = (o: number, v: number): Triple => [
        mid[0] + u[0] * (x + out[0] * o) + n[0] * v,
        mid[1] + u[1] * (x + out[0] * o) + n[1] * v,
        h + out[2] * o,
      ];
    rows.push([P(r / 2, -w / 2), P(r / 2, w / 2), P(-r, 0)]);
  }
  for (let i = 1; i < rows.length; i++) {
    k.skin(rows[i - 1], rows[i], i % 2 ? C : C.map((v) => v * 0.97));
    const lo = Math.min(...rows[i - 1].map((p) => p[2]), ...rows[i].map((p) => p[2])),
      hi = Math.max(...rows[i - 1].map((p) => p[2]), ...rows[i].map((p) => p[2]));
    const m = rows[i - 1].map((p, j) => mix(p, rows[i][j], 0.5));
    if (hi < 170) k.solid([m], lo - 2, hi);
  }
}
function eye(k: Kit) {
  // a wheel of 120 m at the edge of the river, 135 m high
  const C = rgb('#e4e8ea'),
    G = rgb('#9db6c2'),
    cx = -12,
    cy = 5,
    H = 74,
    t = 82.4 * RAD,
    u = [Math.cos(t), Math.sin(t)],
    n = [Math.sin(t), -Math.cos(t)],
    at = (a: number, r: number, o: number): Triple => {
      const e = Math.cos(a) * r;
      return [cx + u[0] * e + n[0] * o, cy + u[1] * e + n[1] * o, H + Math.sin(a) * r];
    },
    S = 64;
  for (let i = 0; i < S; i++) {
    const a = (i / S) * TAU,
      b = ((i + 1) / S) * TAU;
    k.bar(at(a, 60, 2.6), at(b, 60, 2.6), 0.8, C);
    k.bar(at(a, 60, -2.6), at(b, 60, -2.6), 0.8, C);
    k.bar(at(a, 55.5, 0), at(b, 55.5, 0), 0.8, C);
    k.bar(at(a, 60, i % 2 ? 2.6 : -2.6), at(b, 60, i % 2 ? -2.6 : 2.6), 0.4, C);
    k.bar(at(a, 55.5, 0), at(a, 60, i % 2 ? 2.6 : -2.6), 0.4, C);
    k.bar(at(a, 55.5, 0), [cx + n[0] * (i % 2 ? 4 : -4), cy + n[1] * (i % 2 ? 4 : -4), H], 0.16, C, 0.16, 3);
  }
  for (let i = 0; i < 32; i++) {
    const a = ((i + 0.5) / 32) * TAU,
      p = at(a, 63.6, 0),
      ring = (o: number, r: number) =>
        Array.from({ length: 8 }, (_, j): Triple => {
          const v = (j / 8) * TAU;
          return [
            p[0] + n[0] * o + u[0] * Math.cos(v) * r,
            p[1] + n[1] * o + u[1] * Math.cos(v) * r,
            p[2] + Math.sin(v) * r,
          ];
        }),
      L: Pair[] = [
        [-3.6, 0.5],
        [-2.6, 1.7],
        [0, 2],
        [2.6, 1.7],
        [3.6, 0.5],
      ];
    for (let j = 1; j < L.length; j++) k.skin(ring(...L[j - 1]), ring(...L[j]), j === 2 || j === 3 ? G : C);
  }
  k.bar([cx - n[0] * 5, cy - n[1] * 5, H], [cx + n[0] * 12, cy + n[1] * 12, H], 3.6, C, 3.6, 10);
  for (const s of [1, -1]) {
    const f: Pair = [cx + n[0] * 38 + u[0] * 26 * s, cy + n[1] * 38 + u[1] * 26 * s];
    k.bar([...f, -2], [cx + n[0] * 11, cy + n[1] * 11, H], 3, C, 3, 8);
    k.box(...f, 3, 3, -2, 2, rgb('#8c9092'));
  }
  for (const s of [1, -1])
    k.bar(
      [cx + n[0] * 11, cy + n[1] * 11, H],
      [cx + n[0] * 62 + u[0] * 5 * s, cy + n[1] * 62 + u[1] * 5 * s, 0],
      0.3,
      C,
    );
  k.box(cx, cy, 30, 5, -5, 5, rgb('#a9adae'), t);
}
function stonehenge(k: Kit) {
  // the stones that stand today, with their numbers from the survey; the ring opens to the north-east
  const C = rgb('#a8a496'),
    D = rgb('#989588'),
    rnd = (i: number) => {
      const s = Math.sin(i * 91.7) * 4375.5;
      return s - Math.floor(s);
    },
    pol = (b: number, r: number): Pair => [Math.sin(b * RAD) * r, Math.cos(b * RAD) * r],
    AX = 49.9;
  const stone = (x: number, y: number, b: number, w: number, th: number, z0: number, z1: number, i: number) => {
    const r = Math.PI / 2 - b * RAD,
      c = mix(C, D, rnd(i));
    k.box(x, y, th / 2, w / 2, z0, z1, c, r + (rnd(i + 5) - 0.5) * 0.1, z0 > 0 ? 1 : 0.86);
  };
  const up = [1, 2, 3, 4, 5, 6, 7, 10, 16, 21, 22, 23, 27, 28, 29, 30],
    b = (i: number) => AX + (i - 0.5) * 12;
  for (const i of up) {
    const [x, y] = pol(b(i), 15.3);
    stone(x, y, b(i), 2.1, 1.1, -1, 4.1, i);
  }
  {
    const [x, y] = pol(b(11), 15.3);
    stone(x, y, b(11), 1.2, 0.8, -1, 2.4, 11);
  }
  for (const i of [30, 1, 4, 6, 21, 29]) {
    const [x, y] = pol(b(i) + 6, 15.2);
    stone(x, y, b(i) + 6, 3.2, 1.05, 4.1, 4.9, i + 40);
  } // stones lying on top
  const trilithons: [number, number, boolean][] = [
    [AX + 62, 6, true],
    [AX + 118, 6.4, true],
    [AX + 180, 7.3, false],
    [AX - 118, 6.4, true],
    [AX - 62, 6, false],
  ];
  for (const [a, h, both] of trilithons) {
    const [x, y] = pol(a, a === AX + 180 ? 8.6 : 7.6),
      s = pol(a + 90, 1.45);
    stone(x + s[0], y + s[1], a, 2.2, 1.2, -1, h - 0.9, a);
    if (both) {
      stone(x - s[0], y - s[1], a, 2.2, 1.2, -1, h - 0.9, a + 1);
      stone(x, y, a, 4.7, 1.2, h - 0.9, h, a + 2);
    }
  }
  for (const i of [0, 2, 3, 5, 8, 9, 12, 14, 18, 21, 24, 27, 31, 35, 38]) {
    const [x, y] = pol(AX + i * 9, 11.8);
    stone(x, y, AX + i * 9, 0.8, 0.5, -0.6, 1 + rnd(i) * 0.9, i + 70);
  }
  for (const a of [70, 100, 130, 160, 180, 200, 230, 260, 290]) {
    const [x, y] = pol(AX + a, 5.4);
    stone(x, y, AX + a, 0.7, 0.5, -0.6, 1.8 + rnd(a) * 0.6, a);
  }
  for (const [x, y, l, w, a, i] of [
    [-3, -5, 6.6, 2, 0.4, 1],
    [2, -4, 4.8, 1.2, 1.3, 2],
    [-12, 9, 4.2, 2, 2, 3],
    [-14, 2, 4, 1.8, 0.7, 4],
    [-9, -11, 4.4, 1.9, 1.1, 5],
  ])
    k.box(x, y, l / 2, w / 2, -0.5, 0.75, mix(C, D, rnd(i)), a, 0.92);
  const [x, y] = pol(AX, 77);
  stone(x, y, AX, 2.4, 2.1, -1, 4.7, 99); // fallen stones, and the Heel Stone
}

// ---------- building the bridges ----------
function build(k: Kit, b: Famous, o: LandmarkSite) {
  const C = rgb(b.color),
    ST = rgb(b.steel ?? b.color),
    DK = ST.map((v) => v * 0.8),
    c = k.c,
    loc = (x: number, y: number): Pair => [(x - c.x) * b.m, (c.y - y) * b.m];
  /** A spot on the bridge: s along it, v to the side. */
  const at: At = (s, v, z) => {
    let i = 1;
    while (i < b.S.length - 1 && b.S[i] < s) i++;
    const p = b.p[i - 1],
      q = b.p[i],
      u = (s - b.S[i - 1]) / (b.S[i] - b.S[i - 1]),
      l = Math.hypot(q.x - p.x, q.y - p.y),
      dx = (q.x - p.x) / l,
      dy = (q.y - p.y) / l,
      w = (v + (b.mid ?? 0)) / b.m;
    return [...loc(p.x + (q.x - p.x) * u + dy * w, p.y + (q.y - p.y) * u - dx * w), z];
  };
  const T = b.spansAt.flat(),
    H = b.height,
    W = b.width / 2,
    reach = (s: number) => {
      const p = at(s, 0, 0),
        q = k.px(p);
      return q[0] > -EXT * 0.6 && q[1] > -EXT * 0.6 && q[0] < EXT * 1.6 && q[1] < EXT * 1.6;
    };
  // The plate under the lanes, and the frame or box that makes it stiff.
  const step = b.truss ? Math.max(7.6, b.truss) : 15,
    from = Math.max(0, b.from),
    to = Math.min(b.L, b.to),
    n = Math.max(2, Math.round((to - from) / step));
  for (let i = 0; i < n; i++) {
    const s = from + ((to - from) * i) / n,
      e = from + ((to - from) * (i + 1)) / n;
    if (!reach(s)) continue;
    if (b.style === 'twin' || (b.arch && !(s > T[0].s - 1 && e < T[1].s + 1))) continue;
    const h0 = H(s) - 0.25,
      h1 = H(e) - 0.25,
      ring = (q: number, h: number, d: number, w = b.plate ?? W) => [
        at(q, -w, h),
        at(q, w, h),
        at(q, w * (b.box ? 0.7 : 1), h - d),
        at(q, -w * (b.box ? 0.7 : 1), h - d),
      ];
    if (b.box) {
      k.skin(ring(s, h0, b.box), ring(e, h1, b.box), C);
      continue;
    }
    k.skin(ring(s, h0, 0.8), ring(e, h1, 0.8), DK);
    if (!b.truss) continue;
    for (const v of [W, -W]) {
      const d = b.truss;
      k.bar(at(s, v, h0), at(e, v, h1), 1, ST);
      k.bar(at(s, v, h0 - d), at(e, v, h1 - d), 0.9, ST);
      k.bar(at(s, v, h0), at(s, v, h0 - d), 0.5, ST);
      if (i % 2) k.bar(at(s, v, h0), at(e, v, h1 - d), 0.5, ST);
      else k.bar(at(s, v, h0 - d), at(e, v, h1), 0.5, ST);
    }
    k.bar(at(s, W, h0 - b.truss), at(s, -W, h0 - b.truss), 0.6, ST);
  }
  if (b.masts) {
    masts(k, b, o, at, H, C);
    return;
  }
  if (b.arch) {
    arch(k, b, at, H, C);
    return;
  }
  if (b.style === 'twin') {
    twin(k, b, at, C);
    return;
  }
  for (const [A, B] of b.spansAt) {
    const { deck, top: peak, side } = b;
    if (!deck || peak === undefined || !side) throw new Error(`${b.name} has no hanging parts`);
    const low = deck[1] + 2.5,
      top = peak - (b.style === 'stone' ? 3 : 1),
      L = B.s - A.s,
      main = (s: number) => {
        const u = ((s - A.s) / L) * 2 - 1;
        return low + (top - low) * u * u;
      },
      r = Math.max(0.55, Math.min(1.1, L / 1800));
    const back = (s: number, t: number, end: number) => {
        const u = (s - t) / (end - t),
          z = H(end) + 1;
        return top + (z - top) * u - (b.bare ? 0 : 4 * u * (1 - u) * (top - low) * (Math.abs(end - t) / L) ** 2);
      },
      ends = [Math.max(0, A.s - side[0]), Math.min(b.L, B.s + side[1])];
    const lines = b.style === 'stone' ? [W, W * 0.28, -W * 0.28, -W] : [W, -W],
      hang = Math.max(15, L / 90);
    const cables: [number, number, (s: number) => number, boolean | undefined][] = [
      [A.s, B.s, main, false],
      [A.s, ends[0], (s) => back(s, A.s, ends[0]), b.bare],
      [B.s, ends[1], (s) => back(s, B.s, ends[1]), b.bare],
    ];
    for (const [s0, s1, f, bare] of cables) {
      const m = Math.max(4, Math.round(Math.abs(s1 - s0) / hang));
      for (let i = 0; i < m; i++) {
        const s = s0 + ((s1 - s0) * i) / m,
          e = s0 + ((s1 - s0) * (i + 1)) / m;
        if (!reach(s)) continue;
        for (const v of lines) {
          k.bar(at(s, v, f(s)), at(e, v, f(e)), r, ST, r, 6);
          if (i && !bare && f(s) - H(s) > 1.5) k.bar(at(s, v, f(s)), at(s, v, H(s)), 0.22, ST, 0.22, 3);
        }
      }
    }
    for (const t of [A, B]) {
      if (!reach(t.s)) continue;
      if (b.stays)
        for (const s of [1, -1])
          for (let i = 1; i <= 9; i++)
            for (const v of lines)
              k.bar(at(t.s, v, top), at(t.s + s * i * 13, v, H(t.s + s * i * 13)), 0.14, ST, 0.14, 3);
      tower(k, b, at, t.s, H(t.s), C, W);
    }
  }
}
function tower(k: Kit, b: Famous, at: At, s: number, h: number, C: Colour, W: number) {
  const top = b.top as number,
    D = C.map((v) => v * 0.88),
    block = (v: number, hu: number, hv: number, z0: number, z1: number, col = C, k2 = 1) => {
      const ring = (f: number, z: number) => [
        at(s - hu * f, v - hv * f, z),
        at(s + hu * f, v - hv * f, z),
        at(s + hu * f, v + hv * f, z),
        at(s - hu * f, v + hv * f, z),
      ];
      k.skin(ring(1, z0), ring(k2, z1), col, true);
      k.solid([ring(1, z0)], z0, z1);
    },
    beam = (z: number, d: number, w: number) => {
      const ring = (v: number) => [at(s - w, v, z), at(s + w, v, z), at(s + w, v, z + d), at(s - w, v, z + d)];
      k.skin(ring(-W), ring(W), C);
    };
  if (b.style === 'stone') {
    // three pillars with two pointed gates between them
    const hu = 8.5,
      side = W + 6,
      a = 5.6,
      mid = 2.4,
      open = [mid + a, -(mid + a)],
      spring = h + 23;
    block(0, hu + 1.5, side + 1.5, -12, h - 6, C, 0.97);
    const pillars: Pair[] = [
      [0, mid],
      [side - (side - mid - 2 * a) / 2, (side - mid - 2 * a) / 2],
      [-(side - (side - mid - 2 * a) / 2), (side - mid - 2 * a) / 2],
    ];
    for (const [v, w] of pillars) block(v, hu, w, h - 6, top - 6, C);
    for (const v of open)
      for (let i = 0; i < 10; i++) {
        const q0 = -a + (i * a) / 5,
          q1 = q0 + a / 5,
          z = (q: number) => spring + Math.sqrt(Math.max(0, (2 * a) ** 2 - (Math.abs(q) + a) ** 2));
        for (const e of [-hu, hu])
          k.face(
            [
              at(s + e, v + q0, z(q0)),
              at(s + e, v + q1, z(q1)),
              at(s + e, v + q1, top - 6),
              at(s + e, v + q0, top - 6),
            ],
            at(s, v, top - 8),
            C,
          );
        k.face(
          [at(s - hu, v + q0, z(q0)), at(s + hu, v + q0, z(q0)), at(s + hu, v + q1, z(q1)), at(s - hu, v + q1, z(q1))],
          at(s, v, top + 90),
          D,
        );
      }
    block(0, hu, side, top - 6, top - 2.5, C);
    block(0, hu + 1, side + 1, top - 2.5, top, D);
    return;
  }
  const big = top / 227,
    hv = 3.6 * Math.sqrt(big),
    hu = 7.4 * big,
    steps = b.style === 'portal' ? 5 : 1;
  block(0, hu + 5, W + hv + 5, -12, 5, rgb('#a7a196'));
  for (const v of [W, -W])
    for (let i = 0; i < steps; i++) {
      const f = 1 - i * 0.085;
      block(v, hu * f, hv * f, 5 + ((top - 5) * i) / steps, 5 + ((top - 5) * (i + 1)) / steps, C, steps > 1 ? 1 : 0.72);
    }
  const up = top - h;
  if (b.style === 'portal') {
    for (const f of top > 220 ? [0.3, 0.55, 0.78, 0.985] : [0.93])
      beam(h + up * f - 6, 7 * (1.15 - f * 0.4), hu * 0.55);
    beam(h - 11, 4, hu * 0.6);
    for (const [z0, z1] of [
      [8, h * 0.5],
      [h * 0.5, h - 11],
    ])
      for (const d of [1, -1]) k.bar(at(s, -W * d, z0), at(s, W * d, z1), 2.2, C);
  } else if (b.style === 'plain') {
    for (const f of [0.34, 0.67, 0.985]) beam(h + up * f - 5, 5, hu * 0.5);
    beam(h - 9, 4.5, hu * 0.5);
  } else {
    const n = b.style === 'lattice' ? 8 : top > 250 ? 5 : 3,
      w = b.style === 'lattice' ? 2 : 1.8;
    for (let i = 0; i < n; i++) {
      const z0 = h + 9 + ((up - 12) * i) / n,
        z1 = h + 9 + ((up - 12) * (i + 1)) / n;
      for (const e of b.style === 'lattice' ? [-hu * 0.6, hu * 0.6] : [0])
        for (const d of [1, -1]) k.bar(at(s + e, -W * d, z0), at(s + e, W * d, z1), w, C);
      beam(z1 - 1, 2.2, hu * 0.4);
    }
    beam(h + 8, 2.6, hu * 0.4);
    for (const d of [1, -1]) k.bar(at(s, -W * d, 7), at(s, W * d, h - 10), 1.9, C);
    beam(h - 10, 3, hu * 0.5);
    if (b.style === 'lattice') beam(top - 5, 5, hu);
  }
}
function masts(k: Kit, b: Famous, o: LandmarkSite, at: At, H: Famous['height'], C: Colour) {
  const Y = rgb('#e9e7e0');
  for (const q of b.masts ?? []) {
    const p = {
        x: k.c.x + (spot(...q, 0, 0).x - spot(...b.line[0], 0, 0).x),
        y: k.c.y + (spot(...q, 0, 0).y - spot(...b.line[0], 0, 0).y),
      },
      { s } = b.on(p.x, p.y);
    if (p.x < -EXT || p.y < -EXT || p.x > 2 * EXT || p.y > 2 * EXT) continue;
    const h = H(s),
      inside = p.x >= 0 && p.y >= 0 && p.x < EXT && p.y < EXT;
    if (inside) {
      const g = o.t.ground(...tileDir(o.tx, o.ty, p.x, p.y)).r - o.R,
        ring = (e: number, u: number, v: number, z: number) => [
          at(s + e - u, -v, z),
          at(s + e + u, -v, z),
          at(s + e + u, v, z),
          at(s + e - u, v, z),
        ],
        split = Math.max(g + 8, h - 90),
        wide = 5 + (h - g) * 0.018;
      k.skin(ring(0, wide, wide * 0.9, g - 4), ring(0, 4.6, 5, split), C);
      k.solid([ring(0, wide, wide * 0.9, 0)], g - 4, split);
      for (const e of [1, -1]) {
        k.skin(ring(e * 2.4, 2.2, 5, split), ring(e * 7, 1.5, 4, h - 4), C);
        k.skin(ring(e * 6.5, 1.2, 1.2, h), ring(e * 1.1, 1, 1, h + 58), Y);
      }
      k.skin(ring(0, 2.1, 1, h + 58), ring(0, 1.3, 0.9, h + 87), Y, true);
    }
    for (const e of [1, -1])
      for (let i = 1; i <= 11; i++) {
        const f = s + e * (12 + i * 12.5);
        if (f > 0 && f < b.L) k.bar(at(s, 0, h + 34 + i * 4.4), at(f, 0, H(f)), 0.3, Y, 0.3, 3);
      }
  }
}
function arch(k: Kit, b: Famous, at: At, H: Famous['height'], C: Colour) {
  // two steel arches side by side, the road hangs from them
  const [A, B] = b.spansAt[0],
    L = B.s - A.s,
    n = 28,
    W = b.width / 2,
    lo = (i: number) => {
      const u = (i / n) * 2 - 1;
      return 116 - (116 - 10) * u * u;
    },
    hi = (i: number) => {
      const u = Math.abs((i / n) * 2 - 1);
      return 134 - (134 - 68) * u ** 2.1;
    },
    s = (i: number) => A.s + (L * i) / n;
  for (const v of [W, -W])
    for (let i = 0; i < n; i++) {
      k.bar(at(s(i), v, lo(i)), at(s(i + 1), v, lo(i + 1)), 2.4, C);
      k.bar(at(s(i), v, hi(i)), at(s(i + 1), v, hi(i + 1)), 2, C);
      const m = i < n / 2;
      k.bar(at(s(i), v, m ? hi(i) : lo(i)), at(s(i + 1), v, m ? lo(i + 1) : hi(i + 1)), 1.3, C);
      k.bar(at(s(i), v, lo(i)), at(s(i), v, hi(i)), 1.2, C);
      const h = H(s(i));
      if (lo(i) > h + 3) k.bar(at(s(i), v, lo(i)), at(s(i), v, h), 0.7, C);
      else if (lo(i) < h - 3) k.bar(at(s(i), v, h), at(s(i), v, lo(i)), 1, C);
    }
  for (let i = 0; i <= n; i++) {
    k.bar(at(s(i), W, hi(i)), at(s(i), -W, hi(i)), 1, C);
    if (Math.abs(lo(i) - H(s(i))) > 8) k.bar(at(s(i), W, lo(i)), at(s(i), -W, lo(i)), 1, C);
    if (i < n)
      for (const f of [hi, lo]) {
        if (f === lo && Math.abs(lo(i) - H(s(i))) < 12) continue;
        k.bar(at(s(i), W, f(i)), at(s(i + 1), -W, f(i + 1)), 0.7, C);
        k.bar(at(s(i), -W, f(i)), at(s(i + 1), W, f(i + 1)), 0.7, C);
      }
  }
  k.bar(at(A.s + L / 2, 0, 134), at(A.s + L / 2, 0, 148), 0.4, C);
  const G = rgb('#b5aa97');
  for (const [t, e] of [
    [A, -1],
    [B, 1],
  ] as const) {
    const c = t.s + e * 12,
      ring = (u: number, v: number, z: number, dv = 0) => [
        at(c - u, dv - v, z),
        at(c + u, dv - v, z),
        at(c + u, dv + v, z),
        at(c - u, dv + v, z),
      ],
      h = H(c) - 1.4;
    k.skin(ring(11, 41, -8), ring(10, 40, h), G, true);
    k.solid([ring(10.5, 40, 0)], -8, h);
    for (const v of [23.5, -35]) {
      const w = v > 0 ? 5.5 : 4.5;
      k.skin(ring(8.5, w, h, v), ring(7.4, w * 0.86, 82, v), G, true);
      k.skin(ring(8, w * 0.95, 82, v), ring(8, w * 0.95, 84.5, v), G, true);
      k.skin(ring(6, w * 0.7, 84.5, v), ring(6, w * 0.7, 89, v), G, true);
      k.solid([ring(8, w * 0.95, 0, v)], h, 89);
    }
  }
}
function twin(k: Kit, b: Famous, at: At, C: Colour) {
  // Tower Bridge: 65 m towers, walkways 42 m above the river, blue chains to the shore
  const BL = rgb('#4d86a8'),
    SL = rgb('#5b646c'),
    D = C.map((v) => v * 0.82),
    [A, B] = b.spansAt[0];
  for (const t of [A, B]) {
    const ring = (u: number, v: number, z: number, du = 0, dv = 0) => [
        at(t.s + du - u, dv - v, z),
        at(t.s + du + u, dv - v, z),
        at(t.s + du + u, dv + v, z),
        at(t.s + du - u, dv + v, z),
      ],
      h = b.height(t.s);
    const base = ring(11, 28, -8);
    k.skin(base, ring(10.5, 26, h - 1), rgb('#a59c8a'), true);
    k.solid([ring(10.5, 26, 0)], -8, h - 1);
    for (const v of [5.5, -5.5, 9.75, -9.75]) {
      k.skin(ring(7.4, 0.35, h - 1, 0, v), ring(7.4, 0.35, h + 9, 0, v), C);
      k.solid([ring(7.4, 0.35, 0, 0, v)], h - 1, h + 9);
    }
    const body: Pair = [h + 9, 46];
    k.skin(ring(7.4, 10, body[0]), ring(7.4, 10, body[1]), C, true);
    k.face(ring(7.4, 10, body[0]), at(t.s, 0, 60), D);
    k.solid([ring(7.4, 10, 0)], ...body);
    for (const z of [19.5, 28.5, 37.5, 45.4]) k.skin(ring(7.7, 10.3, z), ring(7.7, 10.3, z + 0.7), D);
    for (const e of [1, -1]) {
      for (const z of [21.5, 30.5, 39]) {
        for (const v of [-4, 0, 4])
          k.face(
            [
              at(t.s + e * 7.5, v - 1, z),
              at(t.s + e * 7.5, v + 1, z),
              at(t.s + e * 7.5, v + 1, z + 4),
              at(t.s + e * 7.5, v, z + 5),
              at(t.s + e * 7.5, v - 1, z + 4),
            ],
            at(t.s, 0, z + 2),
            SL,
          );
        for (const u of [-3, 3])
          k.face(
            [
              at(t.s + u - 1, e * 10.1, z),
              at(t.s + u + 1, e * 10.1, z),
              at(t.s + u + 1, e * 10.1, z + 4),
              at(t.s + u, e * 10.1, z + 5),
              at(t.s + u - 1, e * 10.1, z + 4),
            ],
            at(t.s, 0, z + 2),
            SL,
          );
      }
    }
    const tip = [ring(0.8, 1.2, 61)];
    k.skin(ring(6, 8.4, 46), tip[0], SL, true);
    k.bar(at(t.s, 0, 61), at(t.s, 0, 65), 0.4, rgb('#d8b44a'));
    for (const u of [1, -1])
      for (const v of [1, -1]) {
        const oct = (r: number, z: number) =>
          Array.from({ length: 8 }, (_, i) =>
            at(t.s + u * 7.4 + Math.cos((i / 8) * TAU) * r, v * 10 + Math.sin((i / 8) * TAU) * r, z),
          );
        k.skin(
          oct(1.7, h - 1),
          oct(1.7, 50),
          C.map((q) => q * 0.96),
        );
        k.skin(oct(2, 50), oct(0.1, 58), SL);
      }
  }
  for (const v of [5.4, -5.4]) {
    const ring = (s: number, z: number) => [
      at(s, v - 1.6, z),
      at(s, v + 1.6, z),
      at(s, v + 1.6, z + 3.6),
      at(s, v - 1.6, z + 3.6),
    ];
    k.skin(ring(A.s + 7.4, 41.5), ring(B.s - 7.4, 41.5), rgb('#9fb9c6'));
    for (let i = 0; i < 12; i++) {
      const L = B.s - A.s - 14.8,
        s = A.s + 7.4 + (L * i) / 12,
        e = s + L / 12;
      for (const w of [1.75, -1.75]) k.bar(at(s, v + w, i % 2 ? 41.5 : 45), at(e, v + w, i % 2 ? 45 : 41.5), 0.35, BL);
    }
  }
  for (const [t, e] of [
    [A, -1],
    [B, 1],
  ] as const)
    for (const v of [9.6, -9.6]) {
      const z = (u: number) => 13 + (38 - 13) * (1 - u / 0.72) ** 2,
        f = (u: number) => (u < 0.72 ? z(u) : 13 + (21 - 13) * ((u - 0.72) / 0.28) ** 1.5),
        n = 12;
      for (let i = 0; i < n; i++) {
        const s = t.s + e * (7.4 + (80 * i) / n),
          q = t.s + e * (7.4 + (80 * (i + 1)) / n),
          u = i / n,
          w = (i + 1) / n,
          g = (x: number) => 3.2 * Math.sin(Math.min(1, x / 0.72) * Math.PI);
        k.bar(at(s, v, f(u)), at(q, v, f(w)), 0.7, BL);
        k.bar(at(s, v, f(u) + g(u)), at(q, v, f(w) + g(w)), 0.6, BL);
        if (i) {
          k.bar(at(s, v, f(u) + g(u)), at(s, v, b.height(s)), 0.25, BL);
        }
      }
      const s = t.s + e * 89;
      if (s > 0 && s < b.L) {
        const ring = (r: number, z: number) => [
          at(s - r, v - r, z),
          at(s + r, v - r, z),
          at(s + r, v + r, z),
          at(s - r, v + r, z),
        ];
        k.skin(ring(2.4, 0), ring(2.4, 21), C, true);
        k.skin(ring(2.6, 21), ring(0.2, 27), SL);
        k.solid([ring(2.4, 0)], 0, 22);
      }
    }
}
