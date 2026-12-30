// Shapes from model files as plain numbers: joining them, painting them, and choosing how finely each copy is drawn. Pure module.
import type { Triple } from '#core/types.ts';

export type ModelData = {
  positions: Float32Array;
  normals: Float32Array;
  /** Four numbers for each corner, as the screen wants them (sRGB). */
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
};

/** Model files keep colours as amounts of light, the game's materials want them as the screen shows them. */
export const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** The same shape with every corner in this colour. */
export function painted(d: ModelData, [r, g, b]: Triple, alpha = 1): ModelData {
  const colors = new Float32Array((d.positions.length / 3) * 4);
  for (let i = 0; i < colors.length; i += 4) colors.set([r, g, b, alpha], i);
  return { ...d, colors };
}
/** The same shape with its own colours times this one. */
export function shaded(d: ModelData, [r, g, b]: Triple, alpha = 1): ModelData {
  const colors = d.colors.slice();
  for (let i = 0; i < colors.length; i += 4) {
    colors[i] *= r;
    colors[i + 1] *= g;
    colors[i + 2] *= b;
    colors[i + 3] = alpha;
  }
  return { ...d, colors };
}
/** The same shape, a little bigger all round: every corner moves along its normal. */
export function swollen(d: ModelData, by: number): ModelData {
  return { ...d, positions: d.positions.map((v, i) => v + d.normals[i] * by) };
}
/** The same shape moved so that `p` becomes its origin. */
export function around(d: ModelData, p: Triple): ModelData {
  return { ...d, positions: d.positions.map((v, i) => v - p[i % 3]) };
}
/** Many shapes as one. */
export function joined(list: ModelData[]): ModelData {
  const sum = (k: keyof ModelData) => list.reduce((n, d) => n + d[k].length, 0),
    out: ModelData = {
      positions: new Float32Array(sum('positions')),
      normals: new Float32Array(sum('normals')),
      colors: new Float32Array(sum('colors')),
      uvs: new Float32Array(sum('uvs')),
      indices: new Uint32Array(sum('indices')),
    };
  let corner = 0,
    index = 0;
  for (const d of list) {
    out.positions.set(d.positions, corner * 3);
    out.normals.set(d.normals, corner * 3);
    out.colors.set(d.colors, corner * 4);
    out.uvs.set(d.uvs, corner * 2);
    for (const i of d.indices) out.indices[index++] = i + corner;
    corner += d.positions.length / 3;
  }
  return out;
}

export type Reach = {
  /** At most `full` copies closer than `near` get the full shape. */
  near: number;
  full: number;
  /** Pictures take over at `far`, or sooner if more than `plain` copies would need the simple shape. */
  far: number;
  plain: number;
};
/** The change to the picture ends this much further out, and places are given out for a player who moves this far (metres) meanwhile. */
const BAND = 1.15,
  SLACK = 7;
/** Which copies get the full shape, which the simple one and which a flat picture, from their distances. Around `swap` a copy has both the simple
 * shape and the picture: the shaders let one melt into the other. */
export function detail(d: ArrayLike<number>, { near, full, far, plain }: Reach) {
  const close: number[] = [];
  for (let i = 0; i < d.length; i++) if (d[i] < far * BAND + SLACK) close.push(i);
  close.sort((a, b) => d[a] - d[b]);
  let n = 0;
  while (n < full && n < close.length && d[close[n]] < near) n++;
  const rest = close.slice(n),
    swap = rest.length > plain ? Math.max(1, Math.min(far, (d[rest[plain]] - SLACK) / BAND)) : far,
    best = close.slice(0, n),
    taken = new Set(best),
    flat: number[] = [];
  for (let i = 0; i < d.length; i++) if (d[i] > swap - SLACK && !taken.has(i)) flat.push(i);
  return { full: best, plain: rest.filter((i) => d[i] < swap * BAND + SLACK).slice(0, plain), flat, swap };
}
