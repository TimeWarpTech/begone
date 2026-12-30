// Small helpers on the map squares that the city modules share. Pure, so the workers can use it too.

import { clamp } from '#core/math.ts';
import type { Triple } from '#core/types.ts';
import { EXT, tileDir, Z } from '#world/tile.ts';
import type { Bounds, Point2, Ring } from './types.ts';

const N = 2 ** Z;

/** Metres in one map unit, in the middle of the squares of this row. */
export const metresPerUnit = (row: number) => 40075017 / Math.cosh(Math.PI * (1 - (2 * (row + 0.5)) / N)) / N / EXT;
/** Direction to a spot given in units counted over the whole world. */
export const dirAt = (x: number, y: number) => tileDir(0, 0, x, y);
/** East and south along the ground, at a direction from the centre of the Earth. */
export function tangents(d: ArrayLike<number>): { E: Triple; F: Triple } {
  const l = Math.hypot(d[0], d[2]);
  return { E: [-d[2] / l, 0, d[0] / l], F: [(-d[1] * d[0]) / l, l, (-d[1] * d[2]) / l] };
}
/** Adds a value to the list of one cell of a grid. */
export function addTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
/** For values that are there by the way the code works: says which one is missing if that is ever wrong. */
export function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

/** How far along the piece from a, which runs (dx, dy), the point closest to (x, y) lies: 0 to 1. */
export const along = (ax: number, ay: number, dx: number, dy: number, x: number, y: number) =>
  clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));

export function span(r: Ring): Bounds {
  let a = 1e9,
    b = 1e9,
    c = -1e9,
    d = -1e9;
  for (const p of r) {
    a = Math.min(a, p.x);
    b = Math.min(b, p.y);
    c = Math.max(c, p.x);
    d = Math.max(d, p.y);
  }
  return [a, b, c, d];
}
export function signedArea(r: Ring) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].x * r[i].y - r[i].x * r[j].y;
  return a / 2;
}
export function inRing(r: Ring, x: number, y: number) {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i].y > y !== r[j].y > y && x < ((r[j].x - r[i].x) * (y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) hit = !hit;
  return hit;
}
/** The part of a ring inside a box. */
export function clipRing(r: Ring, box: Bounds): Ring {
  const sides = [
    ['x', box[0], 1],
    ['x', box[2], -1],
    ['y', box[1], 1],
    ['y', box[3], -1],
  ] as const;
  for (const [k, v, s] of sides) {
    const out: Point2[] = [];
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[j],
        b = r[i],
        da = (a[k] - v) * s,
        db = (b[k] - v) * s;
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      if (db >= 0) out.push(b);
    }
    r = out;
    if (r.length < 3) return r;
  }
  return r;
}
