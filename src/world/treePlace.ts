// Where a real tree stands and how green it is. Pure module.
import type { Triple } from '#core/types.ts';

/** The simple tree counts as 6.6 m tall where the map tells the height of a tree; the model is 8 m tall. */
export const FIT = 6.6 / 8;
const SINK = 0.12;

/** The place of a real tree where a simple one stands: the same axes, brought to size, a little into the ground for slopes. False if that tree was taken away. */
export function placeTree(from: Float32Array, i: number, at: { x: number; y: number; z: number }, to: number[]) {
  if (!from[i] && !from[i + 1] && !from[i + 2]) return false;
  for (let k = 0; k < 12; k++) to[k] = from[i + k] * FIT;
  to[3] = to[7] = to[11] = 0;
  to[12] = from[i + 12] + at.x - to[4] * SINK;
  to[13] = from[i + 13] + at.y - to[5] * SINK;
  to[14] = from[i + 14] + at.z - to[6] * SINK;
  to[15] = 1;
  return true;
}
/** No two trees are quite the same green. The same place always gives the same one. */
export function greenOf(x: number, z: number): Triple {
  const a = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1,
    b = (a * 57) % 1;
  return [0.72 + a * 0.2, 0.84 + b * 0.14, 0.95 + a * 0.1];
}
