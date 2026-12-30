// Shadows of mountains and hills: for every vertex the height of the horizon in 8 directions, worked out while a tile is built.
import type { Triple } from '#core/types.ts';
import { FACES, faceDir, GRID, type Terrain } from './terrain.ts';

/** What the horizons are worked out from. */
type Ground = Pick<Terrain, 'height' | 'lim' | 'maps' | 'maxLevel'>;
/** Heights that are kept, for one version of the map of the whole world. */
type Memory = { maps: number; m: Map<number, number> };

export const AZ = 8,
  SIZE = 4; // directions, and bytes in each of the two attributes (hz0, hz1)
const V = GRID + 1,
  B = GRID + 3,
  QUARTER = Math.PI / 2;
const RING = Array.from({ length: AZ }, (_, k): [number, number] => [
  Math.cos((k * 2 * Math.PI) / AZ),
  Math.sin((k * 2 * Math.PI) / AZ),
]);
const NEAR = [1, 2, 3, 4, 6, 8],
  M = 8,
  W = (GRID + 2 * M) / 2 + 1; // near steps in cells, and a grid of every second point that reaches M cells past the tile
const NODE = 4,
  N = GRID / NODE + 1; // far horizons are looked up every 4th vertex and blended between

// One byte per angle, finest near zero where shadows are long. 128 is level. The shader has the same formula.
export const encodeAngle = (a: number) =>
  Math.round(128 + 127 * Math.sign(a) * Math.sqrt(Math.min(1, Math.abs(a) / QUARTER)));
export const decodeAngle = (b: number) => {
  const q = (b - 128) / 127;
  return Math.sign(q) * q * q * QUARTER;
};

const POLAR = (y: number) => Math.abs(y) > 0.99;
/** East and north at a unit direction; east turns about another axis close to the poles. `polar` asks for one of the two axes. */
export function azimuthFrame(x: number, y: number, z: number, polar = POLAR(y)): [Triple, Triple] {
  let ex = z,
    ey = 0,
    ez = -x;
  if (polar) {
    ex = 0;
    ey = -z;
    ez = y;
  }
  if (Math.hypot(ex, ey, ez) < 1e-6) return azimuthFrame(x, y, z, !polar); // exactly on the axis it turns about
  const l = 1 / Math.hypot(ex, ey, ez);
  ex *= l;
  ey *= l;
  ez *= l;
  return [
    [ex, ey, ez],
    [y * ez - z * ey, z * ex - x * ez, x * ey - y * ex],
  ];
}

// Heights outside a tile are kept, because the tiles around ask for the same points.
const kept = new WeakMap<Ground, Memory>();
/** Call when the height data changes (a live elevation tile came or went). A new map of the whole world is noticed by itself. */
export const forgetHeights = (t: Ground) => {
  kept.delete(t);
};
function memory(t: Ground) {
  let c = kept.get(t);
  if (!c || c.maps !== t.maps || c.m.size > 150000) {
    c = { maps: t.maps, m: new Map() };
    kept.set(t, c);
  }
  return c.m;
}

/** The far ground seen from the nodes: height at every distance and direction. The directions are counted in the frame the vertices use (polar or not). */
function profiles(t: Ground, R: number, l: number, D: Triple[], far: number[], mem: Memory['m'], polar: boolean) {
  const P = new Float64Array(N * N * AZ * far.length);
  const point = (f: number, m: number, n: number, i: number, j: number, wave: number) => {
    const key = ((i * (n + 1) + j) * 6 + f) * 64 + m;
    let h = mem.get(key);
    if (h === undefined) {
      const d = faceDir(f, (i / n) * 2 - 1, (j / n) * 2 - 1);
      h = t.lim(t.height(d[0], d[1], d[2], wave));
      mem.set(key, h);
    }
    return h;
  };
  const steps = far.map((s) => {
    const m = Math.max(0, Math.min(22, l + 3, Math.ceil(Math.log2(QUARTER / (s / 8))))),
      n = 2 ** m;
    return { c: Math.cos(s), s: Math.sin(s), m, n, wave: (QUARTER / n) * R * 1.9 };
  });
  for (let a = 0, o = 0; a < N; a++)
    for (let b = 0; b < N; b++) {
      const d = D[(a * NODE + 1) * B + b * NODE + 1],
        [e, n] = azimuthFrame(d[0], d[1], d[2], polar);
      for (const [cs, sn] of RING) {
        const ux = e[0] * cs + n[0] * sn,
          uy = e[1] * cs + n[1] * sn,
          uz = e[2] * cs + n[2] * sn;
        for (const q of steps) {
          const x = d[0] * q.c + ux * q.s,
            y = d[1] * q.c + uy * q.s,
            z = d[2] * q.c + uz * q.s,
            X = Math.abs(x),
            Y = Math.abs(y),
            Z = Math.abs(z);
          const f = X >= Y && X >= Z ? (x > 0 ? 0 : 1) : Y >= Z ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5,
            [w, r, s] = FACES[f],
            v = w[0] * x + w[1] * y + w[2] * z;
          const gx = ((Math.atan((r[0] * x + r[1] * y + r[2] * z) / v) / Math.PI) * 2 + 0.5) * q.n,
            gy = ((Math.atan((s[0] * x + s[1] * y + s[2] * z) / v) / Math.PI) * 2 + 0.5) * q.n;
          const i = Math.max(0, Math.min(q.n - 1, Math.floor(gx))),
            j = Math.max(0, Math.min(q.n - 1, Math.floor(gy))),
            fx = gx - i,
            fy = gy - j;
          P[o++] =
            (point(f, q.m, q.n, i, j, q.wave) * (1 - fy) + point(f, q.m, q.n, i, j + 1, q.wave) * fy) * (1 - fx) +
            (point(f, q.m, q.n, i + 1, j, q.wave) * (1 - fy) + point(f, q.m, q.n, i + 1, j + 1, q.wave) * fy) * fx;
        }
      }
    }
  return P;
}

/** The tile's own heights and a margin around it, every second point. Inside, they are the ones the tile has already. */
function around(
  t: Ground,
  f: number,
  l: number,
  i: number,
  j: number,
  Hs: Float64Array,
  wave: number,
  mem: Memory['m'],
) {
  const G = new Float64Array(W * W),
    S = 2 ** l;
  for (let p = 0; p < W; p++)
    for (let q = 0; q < W; q++) {
      const a = p * 2 - M,
        b = q * 2 - M;
      if (a >= 0 && a <= GRID && b >= 0 && b <= GRID) {
        G[p * W + q] = t.lim(Hs[(a + 1) * B + b + 1]);
        continue;
      }
      const x = (i * GRID + a) / 2 + M,
        y = (j * GRID + b) / 2 + M,
        key = ((x * (S * GRID + M * 4) + y) * 6 + f) * 64 + 32 + l;
      let h = mem.get(key);
      if (h === undefined) {
        const d = faceDir(f, ((i + a / GRID) / S) * 2 - 1, ((j + b / GRID) / S) * 2 - 1);
        h = t.lim(t.height(d[0], d[1], d[2], wave));
        mem.set(key, h);
      }
      G[p * W + q] = h;
    }
  return G;
}

const blend = (G: Float64Array, n: number, x: number, y: number) => {
  const i = Math.max(0, Math.min(n - 2, Math.floor(x))),
    j = Math.max(0, Math.min(n - 2, Math.floor(y))),
    fx = x - i,
    fy = y - j,
    k = i * n + j;
  return (G[k] * (1 - fy) + G[k + 1] * fy) * (1 - fx) + (G[k + n] * (1 - fy) + G[k + n + 1] * fy) * fx;
};

/** Horizons of one tile. D, Hs: the tile's directions and heights with a one-cell border, as in tileWorker.js. Returns hz0 and hz1, 4 bytes per vertex, skirts included. */
export function bakeHorizon(
  t: Ground,
  R: number,
  f: number,
  l: number,
  i: number,
  j: number,
  D: Triple[],
  Hs: Float64Array,
) {
  const cell = QUARTER / 2 ** l / GRID,
    wave = l >= t.maxLevel ? 5 : cell * R * 1.9,
    mem = memory(t),
    total = V * V + 4 * V,
    out: [Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>] = [
      new Uint8Array(total * SIZE),
      new Uint8Array(total * SIZE),
    ];
  const reach = Math.min(Math.sqrt(2 * R * 6000), R * 0.3) / R,
    far: number[] = [];
  for (let s = cell * 11; s < reach; s *= 1.25) far.push(s); // a mountain of 6 km can be seen this far
  const K = far.length,
    sets: Float64Array[] = [],
    G = around(t, f, l, i, j, Hs, wave, mem),
    H = new Float64Array(B * B),
    cot = far.map((s) => 1 / Math.tan(s)),
    inv = far.map((s) => 1 / Math.sin(s));
  for (let k = 0; k < B * B; k++) H[k] = t.lim(Hs[k]);
  for (let a = 0; a < V; a++)
    for (let b = 0; b < V; b++) {
      const k = (a + 1) * B + b + 1,
        d = D[k],
        r0 = R + H[k],
        polar = POLAR(d[1]),
        [e, n] = azimuthFrame(d[0], d[1], d[2]),
        o = (a * V + b) * SIZE;
      // A tile across the line where the frame changes needs both kinds.
      sets[+polar] ??= profiles(t, R, l, D, far, mem, polar);
      const P = sets[+polar];
      // How the direction changes from one vertex to the next, to walk over the grid toward an azimuth.
      const p = D[k + B],
        m = D[k - B],
        q = D[k + 1],
        s = D[k - 1],
        ax = (p[0] - m[0]) / 2,
        ay = (p[1] - m[1]) / 2,
        az = (p[2] - m[2]) / 2,
        bx = (q[0] - s[0]) / 2,
        by = (q[1] - s[1]) / 2,
        bz = (q[2] - s[2]) / 2;
      const aa = ax * ax + ay * ay + az * az,
        ab = ax * bx + ay * by + az * bz,
        bb = bx * bx + by * by + bz * bz,
        det = 1 / (aa * bb - ab * ab);
      const na = Math.min(N - 2, Math.floor(a / NODE)),
        nb = Math.min(N - 2, Math.floor(b / NODE)),
        fa = a / NODE - na,
        fb = b / NODE - nb;
      const c00 = (na * N + nb) * AZ * K,
        c01 = c00 + AZ * K,
        c10 = c00 + N * AZ * K,
        c11 = c10 + AZ * K,
        w00 = (1 - fa) * (1 - fb),
        w01 = (1 - fa) * fb,
        w10 = fa * (1 - fb),
        w11 = fa * fb;
      for (let z = 0; z < AZ; z++) {
        const cs = RING[z][0],
          sn = RING[z][1],
          ux = e[0] * cs + n[0] * sn,
          uy = e[1] * cs + n[1] * sn,
          uz = e[2] * cs + n[2] * sn,
          ua = ux * ax + uy * ay + uz * az,
          ub = ux * bx + uy * by + uz * bz;
        const al = (ua * bb - ub * ab) * det,
          be = (ub * aa - ua * ab) * det,
          len = Math.sqrt(al * al + be * be),
          da = al / len,
          db = be / len;
        let best = -1e9;
        for (const c of NEAR) {
          const h =
              c === 1 ? blend(H, B, a + 1 + da, b + 1 + db) : blend(G, W, (a + c * da + M) / 2, (b + c * db + M) / 2),
            ang = c / len,
            r1 = R + h,
            v = (r1 * Math.cos(ang) - r0) / (r1 * Math.sin(ang));
          if (v > best) best = v;
        }
        for (let y = 0, at = z * K; y < K; y++, at++) {
          const h = P[c00 + at] * w00 + P[c01 + at] * w01 + P[c10 + at] * w10 + P[c11 + at] * w11,
            v = cot[y] - (r0 * inv[y]) / (R + h);
          if (v > best) best = v;
        }
        out[z >> 2][o + (z & 3)] = encodeAngle(Math.atan(best));
      }
    }
  // Skirts take the horizon of the edge they hang from.
  for (let e = 0; e < 4; e++)
    for (let q = 0; q < V; q++) {
      const src = (e === 0 ? q : e === 1 ? GRID * V + q : e === 2 ? q * V : q * V + GRID) * SIZE,
        o = (V * V + e * V + q) * SIZE;
      for (const h of out) for (let x = 0; x < SIZE; x++) h[o + x] = h[src + x];
    }
  return { hz0: out[0], hz1: out[1] };
}

/** The horizon angle toward the Sun at vertex v; the same as horizonAt in the shader. */
export function horizonAngle(hz0: Uint8Array, hz1: Uint8Array, v: number, up: Triple, sun: Triple) {
  const [e, n] = azimuthFrame(up[0], up[1], up[2]),
    x =
      ((Math.atan2(sun[0] * n[0] + sun[1] * n[1] + sun[2] * n[2], sun[0] * e[0] + sun[1] * e[1] + sun[2] * e[2]) /
        (2 * Math.PI)) *
        AZ +
        AZ) %
      AZ;
  const k = Math.floor(x),
    get = (z: number) => decodeAngle((z < 4 ? hz0 : hz1)[v * SIZE + (z & 3)]);
  return get(k % AZ) * (1 - x + k) + get((k + 1) % AZ) * (x - k);
}
/** The part of the Sun's disc above a horizon at angle hz; mu = dot(up, sun), sunR = angular radius of the Sun. */
export function sunShade(hz: number, mu: number, sunR: number) {
  const x = Math.max(-1, Math.min(1, (Math.asin(Math.max(-1, Math.min(1, mu))) - hz) / Math.max(sunR, 0.001)));
  return 0.5 + (x * Math.sqrt(1 - x * x) + Math.asin(x)) / Math.PI;
}

/** horizonAt works in the vertex shader (a = hz0, b = hz1; up and sun in the world's own axes), horizonShade in the fragment shader. */
export const HORIZON_GLSL = `
vec4 hzAng(vec4 v){ vec4 q = (v - 128.) / 127.; return q * abs(q) * 1.5707963; }
float horizonAt(vec4 a, vec4 b, vec3 up, vec3 sun){
  vec3 e = normalize(abs(up.y) > .99 ? vec3(0., -up.z, up.y) : vec3(up.z, 0., -up.x)), n = cross(up, e);
  float x = atan(dot(sun, n), dot(sun, e) + 1e-9) * 1.2732395;
  vec4 wa = max(vec4(0.), 1. - abs(mod(x - vec4(0., 1., 2., 3.) + 4., 8.) - 4.)), wb = max(vec4(0.), 1. - abs(mod(x - vec4(4., 5., 6., 7.) + 4., 8.) - 4.));
  return dot(hzAng(a), wa) + dot(hzAng(b), wb);
}
float horizonShade(float hz, float mu, float sunR){ float x = clamp((asin(clamp(mu, -1., 1.)) - hz) / max(sunR, .001), -1., 1.); return .5 + (x * sqrt(1. - x * x) + asin(x)) / 3.14159265; }
`;
