// The small things of a real city, worked out in a worker: roof shapes, single trees, lamps, benches, and where each shop has its sign.
import earcut from 'earcut';
import { EXT, tileDir, Z } from '#world/tile.ts';
import { addTo, along, span as bounds, tangents } from './geometry.ts';
import type { GroveData, Layers, MapProps, Pair, PlantKind, Point2, Ring, Terrain } from './types.ts';

type Thing = Point2 & { kind: string; h: number | null; leaf: string };
export type RoofTag = Point2 & {
  shape: string;
  rise: number | null;
  col: number[] | null;
  dir: number | null;
  across: boolean;
  levels: number | null;
};
type Extra = { things: Thing[]; trees: number; roof(ring: Ring, unit: number): RoofTag | null };
/** Says for a spot how high something is, or 0 to 1. */
type Field = (x: number, y: number) => number;
export type RoofPlan = {
  rise: number;
  f: Field;
  cuts: Field[];
  profile?: Pair[];
  cx: number;
  cy: number;
};
type Corner = [x: number, y: number, z: number];
/** A road near a spot: the way to it, how it runs, half its width and how far it is. */
export type RoadHit = { x: number; y: number; dx: number; dy: number; half: number; d: number };
export type RoadFinder = (x: number, y: number) => RoadHit | null;
export type GroveBuild = Omit<GroveData, 'kinds' | 'mid' | 'rad'> & { kinds: Partial<Record<PlantKind, number[]>> };
/** [ax, ay, bx, by, base, top]. */
export type WallPiece = number[];
export type ShopSpot = [name: string, kind: string, x: number, y: number, nx: number, ny: number, r: number, w: number];

const N = 2 ** Z,
  RAD = Math.PI / 180,
  num = (s: string) => {
    const v = parseFloat(s);
    return Number.isFinite(v) ? v : null;
  },
  rnd = (a: number, b: number) => {
    const s = Math.sin(a * 91.7 + b * 233.1) * 43758.5453;
    return s - Math.floor(s);
  };
// The colour names every browser knows.
const words =
    'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'.split(
      ' ',
    ),
  NAMES = new Map(words.flatMap((w, i): [string, string][] => (i % 2 ? [] : [[w, words[i + 1]]])));
/** Any way people write a colour on the map ("beige", "#abc", "light yellow", "af9e82") as [r, g, b], or null. */
export function colour(c: string | undefined) {
  if (!c) return null;
  let s = String(c).toLowerCase().replace(/[\s_]/g, '');
  s = NAMES.get(s) ?? s.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(s) && String(c).includes('#')) s = [...s].map((q) => q + q).join('');
  return /^[0-9a-f]{6}$/.test(s) ? [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) : null;
}

/** Reads the lines sent by detail.js. */
export function readExtra(text: string | null | undefined, tx: number, ty: number): Extra {
  const roofs = new Map<number, RoofTag[]>(),
    things: Thing[] = [];
  for (const line of (text ?? '').split('\n')) {
    const f = line.split('|');
    if (f.length < 12) continue;
    const lat = +f[1],
      lon = +f[2],
      s = Math.sin(lat * RAD),
      x = ((lon / 360 + 0.5) * N - tx) * EXT,
      y = ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N - ty) * EXT;
    if (f[0] === 'node') {
      const kind = f[3] || f[4] || f[5] || f[6] || f[7];
      if (x >= 0 && y >= 0 && x < EXT && y < EXT) things.push({ kind, x, y, h: num(f[8]), leaf: f[9] });
    } else if (f[0] === 'way' || f[0] === 'relation') {
      const r = {
          x,
          y,
          shape: f[10],
          rise: num(f[11]),
          col: colour(f[12]),
          dir: num(f[13]),
          across: f[14] === 'across',
          levels: num(f[15]),
        },
        k = Math.floor(x / 32) * 1000 + Math.floor(y / 32);
      addTo(roofs, k, r);
    }
  }
  return {
    things,
    trees: things.filter((t) => t.kind === 'tree').length,
    roof(ring, unit) {
      const [x0, y0, x1, y1] = bounds(ring);
      const x = (x0 + x1) / 2,
        y = (y0 + y1) / 2;
      let best = 1.6 / unit,
        hit: RoofTag | null = null;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const r of roofs.get((Math.floor(x / 32) + i) * 1000 + Math.floor(y / 32) + j) ?? []) {
            const e = Math.hypot(r.x - x, r.y - y);
            if (e < best) {
              best = e;
              hit = r;
            }
          }
      return hit;
    },
  };
}

const RADIAL: Record<string, Pair[]> = {
  pyramidal: [
    [1, 0],
    [0, 1],
  ],
  cone: [
    [1, 0],
    [0, 1],
  ],
  dome: [0, 18, 36, 54, 72, 90].map((a): Pair => [Math.cos(a * RAD), Math.sin(a * RAD)]),
  onion: [
    [1, 0],
    [1.14, 0.14],
    [1.1, 0.3],
    [0.72, 0.52],
    [0.3, 0.74],
    [0.08, 0.9],
    [0, 1],
  ],
};
/** Turns a mapped roof into something to build: how high it rises, its height (0 to 1) at any spot, and the lines where it bends. */
export function roofPlan(R: RoofTag | null, ring: Ring, unit: number, h: number): RoofPlan | null {
  if (!R?.shape || R.shape === 'flat') return null;
  const n = ring.length;
  let long = 0,
    ax = 1,
    ay = 0;
  for (let i = 0; i < n; i++) {
    const p = ring[i],
      q = ring[(i + 1) % n],
      l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l > long) {
      long = l;
      ax = (q.x - p.x) / l;
      ay = (q.y - p.y) / l;
    }
  }
  const span = (a: number, b: number) => {
    let lo = 1e9,
      hi = -1e9;
    for (const p of ring) {
      const k = p.x * a + p.y * b;
      lo = Math.min(lo, k);
      hi = Math.max(hi, k);
    }
    return [(lo + hi) / 2, Math.max(0.01, (hi - lo) / 2)];
  };
  let [cu, hl] = span(ax, ay),
    [cv, hw] = span(-ay, ax);
  if (hl < hw !== R.across) {
    [ax, ay] = [-ay, ax];
    [cu, hl] = span(ax, ay);
    [cv, hw] = span(-ay, ax);
  }
  const wide = Math.min(hl, hw) * unit,
    shape = R.shape,
    U = (x: number, y: number) => (x * ax + y * ay - cu) / hl,
    V = (x: number, y: number) => (-x * ay + y * ax - cv) / hw,
    k = hl / hw,
    cap = Math.max(0, h * 0.95 - 0.3);
  const rise = (d: number) => Math.min(cap, R.rise ?? (R.levels ? R.levels * 2.8 : Math.min(d, h * 0.45)));
  const mid = { cx: ax * cu - ay * cv, cy: ay * cu + ax * cv };
  if (RADIAL[shape])
    return {
      profile: RADIAL[shape],
      rise: rise(shape === 'pyramidal' || shape === 'cone' ? wide * 0.9 : wide),
      ...mid,
      cuts: [],
      f: () => 0,
    };
  const u = (s: number, c: number) => (x: number, y: number) => s * U(x, y) + c,
    v = (s: number, c: number) => (x: number, y: number) => s * V(x, y) + c,
    hip = (x: number, y: number) => Math.max(0, Math.min(1 - Math.abs(V(x, y)), (1 - Math.abs(U(x, y))) * k)),
    gable = (x: number, y: number) => Math.max(0, 1 - Math.abs(V(x, y))),
    corners = [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ].map(
      ([a, b]) =>
        (x: number, y: number) =>
          k - 1 - k * a * U(x, y) + b * V(x, y),
    ),
    steep = (g: number) => (g < 0.35 ? (g / 0.35) * 0.72 : 0.72 + ((g - 0.35) / 0.65) * 0.28);
  if (shape === 'gabled' || shape === 'half-hipped' || shape === 'saltbox')
    return { ...mid, rise: rise(wide * 0.75), f: gable, cuts: [v(1, 0)] };
  if (shape === 'hipped' || shape === 'side_hipped')
    return { ...mid, rise: rise(wide * 0.7), f: hip, cuts: [v(1, 0), ...corners] };
  if (shape === 'gambrel')
    return { ...mid, rise: rise(wide), f: (x, y) => steep(gable(x, y)), cuts: [v(1, 0), v(1, 0.65), v(1, -0.65)] };
  if (shape === 'mansard')
    return {
      ...mid,
      rise: rise(Math.min(5, wide)),
      f: (x, y) => steep(hip(x, y)),
      cuts: [v(1, 0), v(1, 0.65), v(1, -0.65), u(1, 1 - 0.35 / k), u(1, 0.35 / k - 1), ...corners],
    };
  if (shape === 'round')
    return {
      ...mid,
      rise: rise(wide),
      f: (x, y) => Math.sqrt(Math.max(0, 1 - V(x, y) ** 2)),
      cuts: [0, 0.38, -0.38, 0.71, -0.71, 0.92, -0.92].map((c) => v(1, c)),
    };
  if (shape === 'skillion') {
    let a = -ay,
      b = ax;
    if (R.dir !== null) {
      a = -Math.sin(R.dir * RAD);
      b = Math.cos(R.dir * RAD);
    }
    const [m, w] = span(a, b);
    return {
      ...mid,
      rise: rise(wide * 0.4),
      f: (x, y) => Math.min(1, Math.max(0, ((x * a + y * b - m) / w) * 0.5 + 0.5)),
      cuts: [],
    };
  }
  return null;
}
/** Points where a wall has to bend with the roof above it. */
export function bends(p: Point2, q: Point2, cuts: Field[]) {
  const t = [0, 1];
  for (const c of cuts) {
    const a = c(p.x, p.y),
      b = c(q.x, q.y);
    if (a * b < 0) {
      const k = a / (a - b);
      if (k > 0.01 && k < 0.99) t.push(k);
    }
  }
  return t.sort((a, b) => a - b).map((k) => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, k }));
}
/** The roof as triangles of [x, y, height 0 to 1]. */
export function roofFaces(plan: RoofPlan, rings: Ring[]): Corner[][] {
  if (plan.profile) {
    const out: Corner[][] = [],
      at = (p: Point2, [s, z]: Pair): Corner => [plan.cx + (p.x - plan.cx) * s, plan.cy + (p.y - plan.cy) * s, z],
      r = rings[0],
      A = plan.profile;
    for (let i = 0; i < r.length; i++) {
      const p = r[i],
        q = r[(i + 1) % r.length];
      for (let j = 1; j < A.length; j++) {
        const a = at(p, A[j - 1]),
          b = at(q, A[j - 1]),
          c = at(q, A[j]),
          d = at(p, A[j]);
        out.push([a, b, c]);
        if (A[j][0] > 0) out.push([a, c, d]);
      }
    }
    return out;
  }
  const flat = rings.flat(),
    holes: number[] = [];
  let at = 0;
  for (const r of rings) {
    if (at) holes.push(at);
    at += r.length;
  }
  const T = earcut(
    flat.flatMap((p) => [p.x, p.y]),
    holes,
  );
  let tris: Pair[][] = [];
  for (let i = 0; i < T.length; i += 3)
    tris.push(
      [0, 1, 2].map((j): Pair => {
        const p = flat[T[i + j]];
        return [p.x, p.y];
      }),
    );
  for (const c of plan.cuts) {
    const next: Pair[][] = [];
    for (const t of tris) {
      const d = t.map((p) => {
          const v = c(p[0], p[1]);
          return Math.abs(v) < 1e-4 ? 0 : v;
        }),
        pos: Pair[] = [],
        neg: Pair[] = [];
      if (!d.some((v) => v > 0) || !d.some((v) => v < 0)) {
        next.push(t);
        continue;
      }
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (d[i] >= 0) pos.push(t[i]);
        if (d[i] <= 0) neg.push(t[i]);
        if (d[i] * d[j] < 0) {
          const k = d[i] / (d[i] - d[j]),
            m: Pair = [t[i][0] + (t[j][0] - t[i][0]) * k, t[i][1] + (t[j][1] - t[i][1]) * k];
          pos.push(m);
          neg.push(m);
        }
      }
      for (const g of [pos, neg]) for (let i = 2; i < g.length; i++) next.push([g[0], g[i - 1], g[i]]);
    }
    tris = next;
  }
  return tris.map((t) => t.map(([x, y]): Corner => [x, y, plan.f(x, y)]));
}

// ---------- roads, to know which way things face ----------
const HALF: Record<string, number> = {
    motorway: 6,
    trunk: 5.5,
    primary: 5.5,
    secondary: 5,
    tertiary: 4.3,
    minor: 3.3,
    busway: 3.3,
    service: 1.8,
  },
  G = 64;
export function roadFinder(layers: Layers, unit: number): RoadFinder {
  const grid = new Map<number, number[][]>(),
    L = layers.transportation;
  for (let i = 0; L && i < L.length; i++) {
    const f = L.feature(i),
      P: MapProps = f.properties,
      w = HALF[P.class ?? ''];
    if (!w || f.type !== 2 || P.brunnel) continue;
    for (const l of f.loadGeometry())
      for (let j = 1; j < l.length; j++) {
        const a = l[j - 1],
          b = l[j],
          s = [a.x, a.y, b.x, b.y, w],
          n = Math.max(1, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) / G) * 2));
        let last = -1;
        for (let q = 0; q <= n; q++) {
          const c =
            Math.floor((a.x + ((b.x - a.x) * q) / n) / G) * 1000 + Math.floor((a.y + ((b.y - a.y) * q) / n) / G);
          if (c !== last) {
            addTo(grid, c, s);
            last = c;
          }
        }
      }
  }
  /** Nearest road: distance in metres, the way to it, and half its width. */
  return (x, y) => {
    let best = 1e18,
      out: RoadHit | null = null;
    const a = Math.floor(x / G),
      b = Math.floor(y / G);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        for (const s of grid.get((a + i) * 1000 + b + j) ?? []) {
          const dx = s[2] - s[0],
            dy = s[3] - s[1],
            k = along(s[0], s[1], dx, dy, x, y),
            qx = s[0] + dx * k - x,
            qy = s[1] + dy * k - y,
            l = qx * qx + qy * qy;
          if (l < best) {
            best = l;
            out = { x: qx, y: qy, dx, dy, half: s[4], d: 0 };
          }
        }
    if (out) {
      out.d = Math.sqrt(best) * unit;
      const l = Math.sqrt(best) || 1;
      out.x /= l;
      out.y /= l;
    }
    return out;
  };
}

/** Middle and size of a group of things, so hidden groups can be skipped. */
export const pack = (groves: Iterable<GroveBuild>): GroveData[] =>
  [...groves].map((g) => {
    const kinds: GroveData['kinds'] = {},
      names = Object.keys(g.kinds) as PlantKind[];
    for (const n of names) kinds[n] = new Float32Array(g.kinds[n] ?? []);
    const a = [0, 0, 0];
    let r = 0,
      m = 0;
    const fields = Object.values(kinds);
    for (const K of fields) {
      m += K.length / 16;
      for (let i = 12; i < K.length; i += 16) for (let j = 0; j < 3; j++) a[j] += K[i + j];
    }
    for (let j = 0; j < 3; j++) a[j] /= m || 1;
    for (const K of fields) {
      for (let i = 12; i < K.length; i += 16)
        r = Math.max(r, Math.hypot(K[i] - a[0], K[i + 1] - a[1], K[i + 2] - a[2]));
    }
    return Object.assign(g, { kinds, mid: a, rad: r + 8 });
  });

const THING: Record<string, [kind: PlantKind, radius: number]> = {
  street_lamp: ['lamp', 0.14],
  traffic_signals: ['signal', 0.14],
  bus_stop: ['busstop', 0.14],
  bench: ['bench', 0],
  waste_basket: ['bin', 0.2],
  post_box: ['postbox', 0.25],
  fountain: ['fountain', 1.6],
  fire_hydrant: ['hydrant', 0.2],
  bollard: ['bollard', 0.12],
};
/** Every mapped tree and piece of street furniture in this tile, in 8 by 8 groups. */
export function furnish(
  extra: Extra,
  t: Terrain,
  tx: number,
  ty: number,
  unit: number,
  road: RoadFinder,
  raised: (x: number, y: number, g: number) => number,
) {
  const lights: number[] = [],
    woods = new Map<number, GroveBuild>(),
    small = new Map<number, GroveBuild>(),
    lat = Math.abs(Math.asin(tileDir(tx, ty, EXT / 2, EXT / 2)[1])) / RAD;
  for (const q of extra.things) {
    let { x, y } = q;
    const tree = q.kind === 'tree',
      T = THING[q.kind];
    if (!tree && !T) continue;
    const a = rnd(x, y),
      b = rnd(y, x + 3),
      R = tree ? null : road(x, y);
    let yaw = a * 6.283;
    if (R) {
      // Traffic lights and stops are often drawn on the middle of the road; they stand beside it.
      if ((q.kind === 'traffic_signals' || q.kind === 'bus_stop') && R.d < R.half + 0.6) {
        const l = Math.hypot(R.dx, R.dy) || 1,
          s = (R.half + 0.9) / unit;
        x += R.d < 0.3 ? (-R.dy / l) * s : -R.x * (s - R.d / unit);
        y += R.d < 0.3 ? (R.dx / l) * s : -R.y * (s - R.d / unit);
        yaw = Math.atan2(-R.dx, -R.dy);
        if (R.d < 0.3 && q.kind === 'bus_stop') yaw = Math.atan2(-R.dy, R.dx);
      } else yaw = Math.atan2(-R.x, -R.y);
    }
    const d = tileDir(tx, ty, x, y),
      g = t.ground(...d),
      h = g.r - 6371000;
    if (g.liquid) continue;
    g.r = raised(x, y, g.r) || g.r;
    const M = tree ? woods : small,
      c = Math.floor(x / 512) * 8 + Math.floor(y / 512);
    let W = M.get(c);
    if (!W) {
      W = { C: d.map((v) => v * g.r), kinds: {}, solids: [], reach: tree ? 0 : 320 };
      M.set(c, W);
    }
    const kind: PlantKind = tree
        ? q.leaf === 'needleleaved'
          ? 'pine'
          : q.leaf === 'palm' || (!q.leaf && lat < 26 && h < 700 && a < 0.4)
            ? 'palm'
            : 'round'
        : T[0],
      z = tree ? (q.h ? Math.min(5, Math.max(0.4, q.h / 6.6)) : 1.15 + a * 0.75) : 1,
      z2 = tree ? z * (0.9 + b * 0.25) : 1,
      w = tree && (q.h ?? 0) > 14 ? z * 0.8 : z;
    const { E, F } = tangents(d),
      cs = Math.cos(yaw),
      sn = Math.sin(yaw),
      X = d.map((v, i) => v * g.r - W.C[i]);
    if (T?.[0] === 'signal')
      lights.push(
        tx * EXT + x,
        ty * EXT + y,
        -sn,
        -cs,
        ...d.map((v) => v * g.r),
        ...F.map((v, i) => v * cs - E[i] * sn),
        unit,
      );
    W.kinds[kind] ??= [];
    W.kinds[kind].push(
      ...E.map((v, i) => (v * cs + F[i] * sn) * w),
      0,
      ...d.map((v) => v * z2),
      0,
      ...F.map((v, i) => (v * cs - E[i] * sn) * w),
      0,
      ...X,
      1,
    );
    const s = tree ? w * 0.4 : T[1];
    if (s) W.solids.push(...X, s);
  }
  return { groves: [...pack(woods.values()), ...pack(small.values())], lights: new Float64Array(lights) };
}

// ---------- shop signs ----------
const SKIP =
  /^(bus|entrance|gate|bollard|parking|bicycle_parking|bicycle_rental|motorcycle_parking|waste_basket|garden|pitch|park|toilets|information|recycling|lift_gate|cycle_barrier|sally_port|border_control|toll_booth|playground|picnic_site|drinking_water|atm|railway|swimming|dog_park|campsite|golf|harbor|ferry_terminal|aerialway|telephone|tree|bench|shelter|stile|block|chain|rapid_transit)$/;
/** For every named place: the wall it belongs to and the spot for its sign. `walls` holds [ax, ay, bx, by, base, top]. */
export function shopSigns(
  layers: Layers,
  walls: WallPiece[],
  inside: (x: number, y: number) => boolean,
  _tx: number,
  _ty: number,
  unit: number,
  road: RoadFinder,
) {
  const L = layers.poi,
    out: ShopSpot[] = [],
    used = new Set<number>(),
    grid = new Map<number, number[]>(),
    C = 96;
  if (!L) return out;
  walls.forEach((w, i) => {
    const n = Math.max(1, Math.ceil((Math.hypot(w[2] - w[0], w[3] - w[1]) / C) * 2));
    let last = -1;
    for (let q = 0; q <= n; q++) {
      const c =
        Math.floor((w[0] + ((w[2] - w[0]) * q) / n) / C) * 1000 + Math.floor((w[1] + ((w[3] - w[1]) * q) / n) / C);
      if (c !== last) {
        addTo(grid, c, i);
        last = c;
      }
    }
  });
  const list: [rank: number, p: Point2, P: MapProps][] = [];
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i),
      P: MapProps = f.properties,
      name = P.name;
    if (
      !name ||
      (SKIP.test(String(P.class)) && !(P.class === 'railway' && P.subclass === 'station')) ||
      (P.class === 'post' && P.subclass !== 'post_office') ||
      (P.level ?? 0) < 0
    )
      continue;
    const p = f.loadGeometry()[0][0];
    if (p.x >= 0 && p.y >= 0 && p.x < EXT && p.y < EXT) list.push([P.rank ?? 999, p, P]);
  }
  list.sort((a, b) => a[0] - b[0]);
  const facing = new Map<number, number>(),
    near = (i: number) => {
      let v = facing.get(i);
      if (v === undefined) {
        const w = walls[i],
          r = road((w[0] + w[2]) / 2, (w[1] + w[3]) / 2);
        v = Math.min(40, r?.d ?? 40);
        facing.set(i, v);
      }
      return v;
    };
  for (const [, p, P] of list) {
    const near2 = new Set<number>(),
      a = Math.floor(p.x / C),
      b = Math.floor(p.y / C);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const w of grid.get((a + i) * 1000 + b + j) ?? []) near2.add(w);
    const best: [score: number, wall: number, along: number, len: number][] = [];
    for (const i of near2) {
      const [ax, ay, bx, by] = walls[i],
        dx = bx - ax,
        dy = by - ay,
        l = Math.hypot(dx, dy),
        k = ((p.x - ax) * dx + (p.y - ay) * dy) / (l * l),
        m = Math.min(1, Math.max(0, k)),
        d = Math.hypot(ax + dx * m - p.x, ay + dy * m - p.y) * unit;
      if (d < 32) best.push([d + near(i) * 0.7, i, k * l * unit, l * unit]);
    }
    best.sort((q, r) => q[0] - r[0]);
    const level = Math.min(40, Math.floor(P.level ?? 0) || 0);
    let done = false;
    for (const [, i, at, len] of best.slice(0, 5)) {
      const [ax, ay, bx, by, base, top] = walls[i],
        up = 3.15 + level * 3.5;
      if (top - base < up + 0.4) continue;
      const n = Math.max(1, Math.floor(len / 3.3)),
        s0 = Math.min(n - 1, Math.max(0, Math.floor((at / len) * n)));
      for (const o of [0, 1, -1, 2, -2, 3, -3]) {
        const s = s0 + o,
          key = i * 1e5 + s * 50 + level;
        if (s < 0 || s >= n || used.has(key)) continue;
        const k = (s + 0.5) / n,
          x = ax + (bx - ax) * k,
          y = ay + (by - ay) * k,
          nx = ((by - ay) / len) * unit,
          ny = (-(bx - ax) / len) * unit;
        if (inside(x + (nx * 0.7) / unit, y + (ny * 0.7) / unit)) break;
        used.add(key);
        out.push([String(P.name), String(P.class), x, y, nx, ny, base + up, Math.min(3.1, (len / n) * 0.94)]);
        done = true;
        break;
      }
      if (done) break;
    }
  }
  return out;
}
