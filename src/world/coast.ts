// The bed near the shore, where the elevation data is too coarse to hold it: a beach profile and sand bars, invented.
// Only the near sea uses it (nearSea.js); the terrain data is not touched. Pure module: runs in Node.
import { makeNoise, smooth } from '#core/noise.ts';

const noise = makeNoise(77);

/** Metres from every cell to the nearest land, over an n x n grid (depth <= 0 is land). Far away or no land: 1e9. Two sweeps (chamfer). */
export function shoreDistance(depth: Float32Array, n: number, cell: number) {
  const d = new Float32Array(n * n),
    D = Math.SQRT2 * cell;
  for (let q = 0; q < d.length; q++) d[q] = depth[q] <= 0 ? 0 : 1e9;
  for (const s of [1, -1])
    for (let J = 0; J < n; J++)
      for (let I = 0; I < n; I++) {
        const i = s > 0 ? I : n - 1 - I,
          j = s > 0 ? J : n - 1 - J,
          q = j * n + i,
          a = i - s >= 0 && i - s < n,
          b = j - s >= 0 && j - s < n;
        let v = d[q];
        if (a) v = Math.min(v, d[q - s] + cell);
        if (b) {
          v = Math.min(v, d[q - s * n] + cell);
          if (a) v = Math.min(v, d[q - s * n - s] + D);
          if (i + s >= 0 && i + s < n) v = Math.min(v, d[q - s * n + s] + D);
        }
        d[q] = v;
      }
  return d;
}

/**
 * Depth at `s` metres off the shore where the map says `real`; (x, z): a fixed place, so the bars stay where they are.
 * Dean's profile (h = A s^2/3) with a bar about 55 m out cut by rip channels, and the map's own depth wherever that is deeper.
 * Near coasts the map often says 1 m far out to sea: that means it does not know.
 */
export function nearshore(real: number, s: number, x: number, z: number) {
  s = Math.min(s, 900); // no land in reach: as deep as it gets
  const wander = 14 * noise.n3(x / 90, z / 90, 0.5),
    cut = smooth(0.15, 0.55, noise.n3(x / 55, z / 55, 7.5));
  const bar = 1.0 * Math.exp(-(((s - 55 - wander) / 15) ** 2)) * (1 - cut);
  const made = Math.max(0.05, 0.13 * s ** (2 / 3) - bar + 0.12 * noise.n3(x / 14, z / 14, 3.5) * smooth(3, 20, s));
  return made + (Math.max(real, made) - made) * smooth(2, 40, s);
}

/** Shapes a whole grid in place: every wet cell gets its nearshore depth. `place(i, j)` gives the fixed place of a cell. */
export function shapeCoast(
  depth: Float32Array,
  n: number,
  cell: number,
  place: (i: number, j: number) => [number, number],
) {
  const s = shoreDistance(depth, n, cell);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (depth[q] > 0) {
        const [x, z] = place(i, j);
        depth[q] = nearshore(depth[q], s[q], x, z);
      }
    }
  return depth;
}
