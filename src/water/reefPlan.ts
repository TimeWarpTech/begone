// The reef in the world: which pieces of the real sea floor are needed round the eye, and how a piece is made.
// Every place belongs to one patch of the Earth with its own seed, so the same rock and the same coral are always there. Pure module: runs in the worker and in Node.
import { coral } from '#underwater/flora.ts';
import { grow, KINDS, VARIANTS } from '#underwater/growth.ts';
import { makeReef, meshChunk, sites } from '#underwater/reef.ts';
import type { FloorHeight, PlantKind, ShapeGeometry } from '#underwater/types.ts';

/** Deepest bed with a reef on it, m. Light from there does not come back up. */
export const DEEPEST = 42;
/** Sides of the coarse and the fine pieces, and the size of their cells, m. */
export const COARSE = 64,
  FINE = 32,
  COARSE_STEP = 1.6,
  FINE_STEP = 0.6;
/** How far the floor and its fine pieces reach from an eye at this height over the water, m. big: for strong graphics cards. */
export const reachFor = (height: number, big: boolean) => ({
  far: big && height > 15 ? 230 : 150,
  fine: big ? 100 : 48,
});
/** Distance between the heights a piece is made from, and how far they go past its edge (rocks of the neighbours lean over it), m. */
export const GRID = 4,
  MARGIN = 36;

// ---------- patches ----------
const PATCH = 0.05; // degrees
export type Patch = { key: string; lon: number; lat: number; seed: number };
/** The patch of the Earth a place lies in: its middle and its seed. Patches are about 5.5 km wide everywhere. */
export function patchOf(lon: number, lat: number): Patch {
  const row = Math.floor(lat / PATCH),
    mid = (row + 0.5) * PATCH,
    n = Math.max(1, Math.round((360 / PATCH) * Math.cos((mid * Math.PI) / 180))),
    col = Math.floor((((((lon + 180) % 360) + 360) % 360) / 360) * n);
  const mixed = Math.imul(row + 5000, 73856093) ^ Math.imul(col + 1, 19349663);
  return { key: `${row},${col}`, lon: ((col + 0.5) / n) * 360 - 180, lat: mid, seed: (mixed >>> 0) % 100003 };
}

// ---------- pieces ----------
export type Piece = { key: string; x: number; z: number; size: number; d: number };
const gap = (x: number, z: number, size: number, ex: number, ez: number) =>
  Math.hypot(Math.max(x * size - ex, 0, ex - (x + 1) * size), Math.max(z * size - ez, 0, ez - (z + 1) * size));
/** The pieces of one size within `reach` of the eye, nearest first. */
export function piecesNear(ex: number, ez: number, size: number, reach: number): Piece[] {
  const out: Piece[] = [];
  for (let x = Math.floor((ex - reach) / size); x <= Math.floor((ex + reach) / size); x++)
    for (let z = Math.floor((ez - reach) / size); z <= Math.floor((ez + reach) / size); z++) {
      const d = gap(x, z, size, ex, ez);
      if (d < reach) out.push({ key: `${size}:${x},${z}`, x, z, size, d });
    }
  return out.sort((a, b) => a.d - b.d);
}
/** The four fine pieces a coarse one is made of. */
export const partsOf = (x: number, z: number) =>
  [0, 1].flatMap((a) =>
    [0, 1].map((b) => ({ key: `${FINE}:${2 * x + a},${2 * z + b}`, x: 2 * x + a, z: 2 * z + b, size: FINE })),
  );
/** Radius round the eye in which the real floor is there: up to the nearest piece that is still missing. */
export const reachOf = (pieces: Piece[], has: (key: string) => boolean, far: number) =>
  pieces.reduce((r, p) => (has(p.key) ? r : Math.min(r, p.d)), far);

// ---------- the floor ----------
/** A height for the reef: under the beach the reef gets out of the way of the ground that is drawn there. */
export const sunkBeach = (h: number) => h - 1.5 * Math.min(1, Math.max(0, (h + 0.5) / 0.6));
/** Heights on a grid of GRID metres, in between them a straight line. */
export function bilinear(at: (i: number, j: number) => number): FloorHeight {
  return (x, z) => {
    const u = x / GRID,
      w = z / GRID,
      i = Math.floor(u),
      j = Math.floor(w),
      a = u - i,
      b = w - j;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/** heights: n x n of them from grid place (i0, j0) on, m above the sea. R: radius of the world. */
export type PieceJob = {
  key: string;
  seed: number;
  x: number;
  z: number;
  size: number;
  R: number;
  i0: number;
  j0: number;
  n: number;
  heights: Float32Array<ArrayBuffer>;
};
/** All plants of one shape: 16 numbers of the matrix and 4 of the look for each. */
export type Plants = { m: Float32Array<ArrayBuffer>; d: Float32Array<ArrayBuffer> };
export type MadePiece = {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  colors: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
  plants: Record<string, Plants>;
};
/** Where the heights of a piece are asked for. */
export function gridOf(x: number, z: number, size: number) {
  const i0 = Math.floor((x * size - MARGIN) / GRID),
    j0 = Math.floor((z * size - MARGIN) / GRID);
  return { i0, j0, n: Math.ceil((size + 2 * MARGIN) / GRID) + 2 };
}
/** Makes a piece: rock, sand and what grows on them. The roundness of the Earth is in the heights. */
export function makePiece(job: PieceJob): MadePiece {
  const { seed, x, z, size, R, i0, j0, n, heights } = job,
    held = (q: number) => Math.min(n - 1, Math.max(0, q)),
    floor = bilinear((i, j) => sunkBeach(heights[held(j - j0) * n + held(i - i0)])),
    reef = makeReef(seed, { floor }),
    fine = size === FINE,
    geo = meshChunk(reef, x, z, fine ? FINE_STEP : COARSE_STEP, size, 0.4),
    drop = (px: number, pz: number) => (px * px + pz * pz) / (2 * R);
  const plants: Record<string, Plants> = {};
  if (fine)
    for (const [k, list] of Object.entries(grow(reef, sites(reef, geo, x, z, 0.55, size)))) {
      const m = new Float32Array(list.length * 16),
        d = new Float32Array(list.length * 4);
      list.forEach((g, i) => {
        m.set(g.m, i * 16);
        m[i * 16 + 13] -= drop(g.m[12], g.m[14]);
        d.set(g.d, i * 4);
      });
      plants[k] = { m, d };
    }
  const positions = new Float32Array(geo.positions);
  for (let i = 0; i < positions.length; i += 3) positions[i + 1] -= drop(positions[i], positions[i + 2]);
  return {
    positions,
    normals: new Float32Array(geo.normals),
    colors: new Float32Array(geo.colors),
    indices: new Uint32Array(geo.indices),
    plants,
  };
}

/** The shapes of all kinds of plants, by the same names as in MadePiece, and with a '~' the plain ones for far away. */
export const plantShapes = (): Record<string, ShapeGeometry> =>
  Object.fromEntries(
    Object.entries(KINDS).flatMap(([kind, k]) =>
      Array.from({ length: VARIANTS }, (_, i) => i).flatMap((i): [string, ShapeGeometry][] => [
        [kind + i, coral(kind, 49 + i)],
        ...(k.wide ? [[`${kind + i}~`, coral(kind, 49 + i, true)] as [string, ShapeGeometry]] : []),
      ]),
    ),
  );
const isKind = (k: string): k is PlantKind => Object.hasOwn(KINDS, k);
/** From where to where a shape is drawn, m: full ones up close, plain ones from there on. */
export function rangeOf(shape: string, big: boolean): [from: number, to: number] {
  const plain = shape.endsWith('~'),
    k = shape.slice(0, plain ? -2 : -1);
  if (!isKind(k)) throw new Error(`Nothing called ${shape} grows here`);
  const swap = big ? 28 : 20;
  return plain ? [swap, big ? 110 : 55] : [0, KINDS[k].wide ? swap : KINDS[k].far];
}
/** Size of a plant at a distance, as part of the whole: at the end of its reach it shrinks away instead of vanishing. */
export const shrink = (d: number, far: number) => Math.min(1, Math.max(0, (far - d) / (far * 0.25)));

/** The highest solid at or under a height, from the distance field: what you stand on. */
export function footing(down: (y: number) => number, from: number, lowest: number) {
  let y = from;
  if (down(y) < 0) {
    for (let i = 0; i < 60 && down(y) < 0; i++) y += 0.15;
    return y;
  }
  for (let i = 0; i < 80 && y > lowest; i++) {
    const d = down(y);
    if (d < 0.03) break;
    y -= Math.max(0.03, d * 0.7);
  }
  return Math.max(y, lowest);
}
