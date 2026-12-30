// Pure maths of the volumetric clouds: tiling Perlin-Worley noise, and where the camera and the shadow map are in it. Only pure imports, so it runs in a worker and in Node.
import { clamp, smooth } from '../core/math.ts';
import { toTriple } from '../core/triple.ts';
import type { Triple } from '../core/types.ts';
import { dot } from './shared.ts';

const mod = (a: number, n: number) => ((a % n) + n) % n;
// A fixed number for every cell: three of them make the feature point or the slope there.
const hash = (i: number, j: number, k: number, s: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const GRAD = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1],
];

/** Perlin noise about -1..1 that repeats after 1 in x, y and z; f cells on a side. */
export function perlin(x: number, y: number, z: number, f: number) {
  x = mod(x, 1) * f;
  y = mod(y, 1) * f;
  z = mod(z, 1) * f;
  const i = x | 0,
    j = y | 0,
    k = z | 0,
    a = x - i,
    b = y - j,
    c = z - k;
  const e = (t: number) => t * t * t * (t * (t * 6 - 15) + 10),
    at = (p: number, q: number, r: number) => {
      const g = GRAD[(hash((i + p) % f, (j + q) % f, (k + r) % f, 1) * 12) | 0];
      return g[0] * (a - p) + g[1] * (b - q) + g[2] * (c - r);
    };
  const u = e(a),
    v = e(b),
    w = e(c),
    l = (p: number, q: number, t: number) => p + (q - p) * t;
  return l(
    l(l(at(0, 0, 0), at(1, 0, 0), u), l(at(0, 1, 0), at(1, 1, 0), u), v),
    l(l(at(0, 0, 1), at(1, 0, 1), u), l(at(0, 1, 1), at(1, 1, 1), u), v),
    w,
  );
}
const points = new Map<number, Float32Array>(); // the feature points of each grid, made once
function cells(f: number) {
  let p = points.get(f);
  if (p) return p;
  p = new Float32Array(f * f * f * 3);
  points.set(f, p);
  for (let k = 0, o = 0; k < f; k++)
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) for (let s = 2; s < 5; s++) p[o++] = hash(i, j, k, s);
  return p;
}
/** Worley noise 0..1, high near the feature points (round puffs). Repeats after 1. */
export function worley(x: number, y: number, z: number, f: number) {
  x = mod(x, 1) * f;
  y = mod(y, 1) * f;
  z = mod(z, 1) * f;
  const i = x | 0,
    j = y | 0,
    k = z | 0,
    P = cells(f);
  let best = 9;
  for (let r = k - 1; r <= k + 1; r++) {
    const rr = (r + f) % f;
    for (let q = j - 1; q <= j + 1; q++) {
      const qq = (q + f) % f;
      for (let p = i - 1; p <= i + 1; p++) {
        const o = ((rr * f + qq) * f + ((p + f) % f)) * 3,
          dx = p + P[o] - x,
          dy = q + P[o + 1] - y,
          dz = r + P[o + 2] - z,
          d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
    }
  }
  return 1 - Math.min(1, Math.sqrt(best));
}
/** Turns any numbers into bytes spread evenly over 0..255, so that "above the limit L" is exactly the part 1 - L of the volume. */
export function equalize(v: Float32Array | number[]) {
  let lo = Infinity,
    hi = -Infinity;
  for (const q of v) {
    if (q < lo) lo = q;
    if (q > hi) hi = q;
  }
  const N = 4096,
    k = (N - 1) / (hi - lo || 1),
    hist = new Uint32Array(N);
  for (const q of v) hist[((q - lo) * k) | 0]++;
  const to = new Uint8Array(N);
  for (let i = 0, sum = 0; i < N; i++) {
    to[i] = Math.round(((sum + hist[i] / 2) / v.length) * 255);
    sum += hist[i];
  }
  const out = new Uint8Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = to[((v[i] - lo) * k) | 0];
  return out;
}
/** The shape of the clouds: billows of Worley noise carved into Perlin noise (Schneider 2015, technique only). x runs fastest. */
export function buildBase(n: number) {
  const v = new Float32Array(n * n * n);
  for (let k = 0, o = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = i / n,
          y = j / n,
          z = k / n,
          p = 0.5 + 0.55 * (perlin(x, y, z, 4) + 0.5 * perlin(x, y, z, 8) + 0.25 * perlin(x, y, z, 16)),
          w = worley(x, y, z, 4) * 0.62 + worley(x, y, z, 9) * 0.26 + worley(x, y, z, 17) * 0.12;
        v[o++] = clamp(p) * 0.45 + w * 0.75;
      }
  return equalize(v);
}
/** Small curls that eat the edges. */
export function buildDetail(n: number) {
  const v = new Float32Array(n * n * n);
  for (let k = 0, o = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        v[o++] =
          worley(i / n, j / n, k / n, 3) * 0.625 +
          worley(i / n, j / n, k / n, 6) * 0.25 +
          worley(i / n, j / n, k / n, 11) * 0.125;
  return equalize(v);
}
/** Where `km` falls inside a tile of the noise, 0..1. Done in double precision: the graphics card only gets the small remainder. */
export const wrap01 = (km: number, tile: number) => mod(km / tile, 1);
/** The frame of the shadow map: two axes across the sun and a centre near `c` (planet km) that moves in whole texels, so shadows do not shimmer. */
export function shadowFrame(sun: Triple, c: Triple, size: number, res: number) {
  const cross = (a: Triple, b: Triple): Triple => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    norm = (a: Triple) => {
      const l = Math.hypot(...a);
      return toTriple(a.map((q) => q / l));
    };
  const s = norm(sun),
    u = norm(cross(Math.abs(s[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], s)),
    v = cross(s, u),
    texel = size / res,
    du = Math.round(dot(c, u) / texel) * texel - dot(c, u),
    dv = Math.round(dot(c, v) / texel) * texel - dot(c, v);
  return { u, v, centre: toTriple(c.map((q, i) => q + u[i] * du + v[i] * dv)) };
}
/** 1 near the ground, 0 from 100 km up, where the flat picture of the clouds takes over. */
export const orbitBlend = (h: number) => 1 - smooth(30, 100, h);
/** The part of the sky the volume must cover, from the live numbers for low and middle clouds. */
export const liveCover = (low: number, mid: number) => 1 - (1 - clamp(low)) * (1 - 0.45 * clamp(mid));
/** Fog lies on the ground and thins out upwards. `above`: km over the ground, `deep`: the height in which it falls to a third. Gives how thick it is there, and its mean on the way down: 1 = as thick as on the ground. */
export function fogAt(above: number, deep: number) {
  const a = Math.max(0, above) / Math.max(0.05, deep);
  return { here: Math.exp(-a), down: a < 0.01 ? 1 : (1 - Math.exp(-a)) / a };
}
/** The most fog for each setting: off, light (you still see some 3 km), real. */
export const FOG_MOST = [0, 1.1, 99];
