// Shape of the large spaceplane: numbers and geometry only, no Babylon, so Node can test it. Metres, +Z is the nose, +Y up.
// An original design that borrows ideas from real flight hardware: lifting-body flat belly with dark tiles, pale upper side,
// reinforced carbon leading edges, double-delta wing, saddle propellant tanks, radiators, solar wings, thruster blocks.

import { clamp } from '../core/math.ts';
import { cross, dot, lerp, sub, vec } from '../flight/math.ts';
import type { GridData, Plate, Vec3 } from './types.ts';

/** Sizes the game has to agree with. `gear`: origin height above ground with the wheels down. */
export const DIM: {
  nose: number;
  tail: number;
  halfSpan: number;
  gear: number;
  eye: Vec3;
  board: Vec3;
  chase: Vec3;
  hangarDistance: number;
  hangarHeight: number;
} = {
  nose: 18,
  tail: -13,
  halfSpan: 11.6,
  gear: 4.2,
  eye: [0, 2.62, 12.15], // pilot's eyes, above the nose so that only its tip shows
  board: [-9, 0, 10.2], // where to stand: at the foot of the ramp, left side
  chase: [0, 10.5, -44],
  hangarDistance: 52,
  hangarHeight: 12,
};

/** Piecewise linear table lookup. Rows are [x, ...values] with rising x. */
export function at(table: readonly (readonly number[])[], x: number) {
  const n = table.length,
    i = clamp(
      table.findIndex((r) => r[0] >= x),
      0,
      n - 1,
    );
  if (table[0][0] >= x) return table[0].slice(1);
  if (table[n - 1][0] <= x) return table[n - 1].slice(1);
  const a = table[i - 1],
    b = table[i],
    k = (x - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((v, j) => lerp(v, b[j + 1], k));
}

// Fuselage stations: z, half width, top, bottom.
export const STATIONS: number[][] = [
  [-13, 2.75, 2.35, -1.6],
  [-11.5, 3.0, 2.6, -1.85],
  [-6, 3.05, 2.8, -2.0],
  [4, 2.9, 2.8, -2.0],
  [9, 2.75, 2.75, -2.0],
  [11.5, 2.5, 2.6, -1.95],
  [13, 2.2, 2.15, -1.85],
  [14.5, 1.85, 1.45, -1.65],
  [16, 1.35, 0.8, -1.35],
  [17.2, 0.8, 0.28, -1.0],
  [17.75, 0.42, -0.02, -0.78],
  [18, 0.04, -0.38, -0.46],
];
export const BELT = -0.55; // height of the widest point: tiles below, pale skin above

/** Point of the fuselage skin. `a` runs round the section: 0 right side, PI/2 top, PI left side, 3PI/2 belly. `lift` pushes it outwards. */
export function skin(z: number, a: number, lift = 0): Vec3 {
  const [w, top, bot] = at(STATIONS, z),
    c = Math.cos(a),
    s = Math.sin(a),
    belt = clamp(BELT, bot + 0.02, top - 0.02);
  const n = s >= 0 ? 2.5 : 4,
    h = s >= 0 ? top - belt : belt - bot; // a rounder back, a flatter belly
  const x = Math.sign(c) * Math.abs(c) ** (2 / n) * (w + lift),
    y = belt + Math.sign(s) * Math.abs(s) ** (2 / n) * (h + lift);
  return [x, y, z];
}

/** Normal of a triangle the way Babylon's ComputeNormals sees it (left handed). */
export const faceNormal = (a: Vec3, b: Vec3, c: Vec3) => cross(sub(a, b), sub(c, b));

/**
 * A grid of (ni+1) x (nj+1) points as triangles that face `out(centre, i, j)`.
 * UVs are metres along the surface divided by `tile`, so panel lines keep their size on every part.
 */
export function grid(
  point: (i: number, j: number) => Vec3,
  ni: number,
  nj: number,
  out: (centre: Vec3, i: number, j: number) => Vec3,
  tile = 4,
): GridData {
  const P: Vec3[] = [],
    positions: number[] = [],
    indices: number[] = [],
    uvs: number[] = [];
  for (let i = 0; i <= ni; i++) for (let j = 0; j <= nj; j++) P.push(point(i / ni, j / nj));
  const id = (i: number, j: number) => i * (nj + 1) + j,
    dist = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
  const u = Array(P.length).fill(0),
    v = Array(P.length).fill(0);
  for (let i = 0; i <= ni; i++)
    for (let j = 0; j <= nj; j++) {
      if (i) u[id(i, j)] = u[id(i - 1, j)] + dist(P[id(i, j)], P[id(i - 1, j)]);
      if (j) v[id(i, j)] = v[id(i, j - 1)] + dist(P[id(i, j)], P[id(i, j - 1)]);
    }
  P.forEach((p, k) => {
    positions.push(...p);
    uvs.push(u[k] / tile, v[k] / tile);
  });
  for (let i = 0; i < ni; i++)
    for (let j = 0; j < nj; j++) {
      for (const t of [
        [id(i, j), id(i + 1, j), id(i + 1, j + 1)],
        [id(i, j), id(i + 1, j + 1), id(i, j + 1)],
      ]) {
        const [a, b, c] = t.map((k) => P[k]),
          n = faceNormal(a, b, c);
        if (Math.hypot(...n) < 1e-9) continue;
        const mid = vec((q) => (a[q] + b[q] + c[q]) / 3),
          want = out(mid, i, j);
        indices.push(...(dot(n, want) >= 0 ? t : [t[0], t[2], t[1]]));
      }
    }
  return { positions, indices, uvs };
}

const radial = (p: Vec3): Vec3 => {
  const [, top, bot] = at(STATIONS, p[2]);
  return [p[0], p[1] - (top + bot) / 2, 0];
};
/** A patch of fuselage between z0..z1 and angles a0..a1, raised by `lift`. */
export const patch = (z0: number, z1: number, a0: number, a1: number, lift = 0, ni = 4, nj = 6, tile = 4) =>
  grid((i, j) => skin(lerp(z0, z1, i), lerp(a0, a1, j), lift), ni, nj, radial, tile);
const zs = STATIONS.map((s) => s[0]);
/** Whole length of the fuselage between two angles, one ring per station and two between. */
export function barrel(a0: number, a1: number, nj = 20) {
  const rings = zs.flatMap((z, i) =>
    i < zs.length - 1 ? [z, lerp(z, zs[i + 1], 1 / 3), lerp(z, zs[i + 1], 2 / 3)] : [z],
  );
  return grid((i, j) => skin(rings[Math.round(i * (rings.length - 1))], lerp(a0, a1, j)), rings.length - 1, nj, radial);
}
/** Flat end of the fuselage at the tail. */
export const bulkhead = () =>
  grid(
    (i, j) => {
      const p = skin(DIM.tail, j * Math.PI * 2);
      return [p[0] * i, (p[1] - 0.3) * i + 0.3, DIM.tail];
    },
    1,
    40,
    () => [0, 0, -1],
  );

// Wing stations going outwards: x, leading edge z, trailing edge z, thickness, height of the chord line.
export const WING: number[][] = [
  [2.6, 9.5, -12.2, 0.95, -1.35],
  [3.7, 3.6, -12.0, 0.8, -1.33],
  [5.0, -1.4, -11.8, 0.66, -1.28],
  [8, -5.0, -11.6, 0.44, -1.1],
  [11.6, -9.3, -11.7, 0.2, -0.88],
];
/** Point of the right wing (side = 1) or left (-1). `u`: 0 leading edge .. 1 trailing edge. `face`: 1 upper, -1 lower. */
export function wingPoint(x: number, u: number, face: number, side = 1): Vec3 {
  const [le, te, t, y] = at(WING, x),
    half = t * (face > 0 ? 0.6 : 0.4) * 2.6 * Math.sqrt(Math.max(u, 0)) * (1 - u) + 0.03 * u;
  return [x * side, y + face * half, lerp(le, te, u)];
}
export function wingSurface(face: number, side: number, u0 = 0, u1 = 1, lift = 0, x0 = WING[0][0], x1 = DIM.halfSpan) {
  const xs = [x0, ...WING.map((r) => r[0]).filter((x) => x > x0 + 0.01 && x < x1 - 0.01), x1];
  const span = (i: number) => {
    const k = i * (xs.length - 1),
      n = Math.min(xs.length - 2, Math.floor(k));
    return lerp(xs[n], xs[n + 1], k - n);
  };
  return grid(
    (i, j) => {
      const p = wingPoint(span(i), lerp(u0, u1, u0 === 0 ? j * j : j), face, side);
      p[1] += face * lift;
      return p;
    },
    (xs.length - 1) * 3,
    14,
    () => [0, face, 0],
  );
}

/** Twin canted fins. `k`: 0 root .. 1 tip, `u`: 0 leading .. 1 trailing edge. */
export const FIN = {
  rootX: 2.15,
  rootY: 2.1,
  height: 4.6,
  cant: 0.42,
  rootLe: -6.6,
  rootTe: -12.6,
  tipLe: -11.2,
  tipTe: -13.6,
  thick: 0.34,
};
export function finPoint(k: number, u: number, face: number, side = 1): Vec3 {
  const F = FIN,
    t = F.thick * (1 - 0.65 * k) * 2.6 * Math.sqrt(u) * (1 - u) * 0.5 + 0.015;
  const x = F.rootX + Math.sin(F.cant) * F.height * k + face * t * Math.cos(F.cant),
    y = F.rootY + Math.cos(F.cant) * F.height * k - face * t * Math.sin(F.cant);
  return [x * side, y, lerp(lerp(F.rootLe, F.tipLe, k), lerp(F.rootTe, F.tipTe, k), u)];
}
export const finSurface = (face: number, side: number, u0 = 0, u1 = 1) =>
  grid(
    (i, j) => finPoint(i, lerp(u0, u1, j), face, side),
    6,
    10,
    () => [face * side * Math.cos(FIN.cant), -face * Math.sin(FIN.cant), 0],
  );

/** Main engines on the tail bulkhead. `radius`: largest exit radius that still leaves them apart. */
export const ENGINES: { at: Vec3; radius: number }[] = [
  { at: [0, 1.35, DIM.tail], radius: 0.95 },
  { at: [-1.6, -0.45, DIM.tail], radius: 0.95 },
  { at: [1.6, -0.45, DIM.tail], radius: 0.95 },
];
/** Wheel contact points: nose leg and the two main legs. */
export const WHEELS: { at: Vec3; r: number; n: number; top: Vec3 }[] = [
  { at: [0, -DIM.gear, 11.5], r: 0.55, n: 2, top: [0, -1.7, 11.2] },
  { at: [-4.1, -DIM.gear, -5.4], r: 0.8, n: 2, top: [-3.7, -1.45, -5.0] },
  { at: [4.1, -DIM.gear, -5.4], r: 0.8, n: 2, top: [3.7, -1.45, -5.0] },
];

/** A repeatable number 0..1 from two integers. */
export const hash = (i: number, j: number) => {
  const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

/** Skin panels as grey RGBA texels: seams every `step` texels and a slight change of shade from panel to panel. */
export function panelTexels(size: number, step: number, seam: number, spread: number) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / step),
        sx = (x + (row % 2) * (step >> 1)) % size,
        col = Math.floor(sx / step);
      const line = y % step === 0 || sx % step === 0,
        v = Math.round(255 * clamp(line ? seam : 1 - spread * hash(col, row), 0, 1));
      data.set([v, v, v, 255], (y * size + x) * 4);
    }
  return data;
}

/** A stretch of skin cut into separate blocks with gaps between them, each raised a little differently; every other row is staggered. */
export function plates(
  z0: number,
  z1: number,
  a0: number,
  a1: number,
  nz: number,
  na: number,
  { gap = 0.08, rise = 0.02, seed = 0 } = {},
) {
  const list: Plate[] = [],
    dz = (z1 - z0) / nz,
    da = (a1 - a0) / na;
  for (let j = 0; j < na; j++)
    for (let i = 0; i <= nz; i++) {
      const off = j % 2 ? 0.5 : 0,
        q0 = Math.max(z0, z0 + (i - off) * dz),
        q1 = Math.min(z1, z0 + (i + 1 - off) * dz);
      if (q1 - q0 < dz * 0.3) continue;
      list.push({
        z0: q0 + (gap * dz) / 2,
        z1: q1 - (gap * dz) / 2,
        a0: a0 + (j + gap / 2) * da,
        a1: a0 + (j + 1 - gap / 2) * da,
        lift: 0.008 + rise * hash(i + seed, j),
      });
    }
  return list;
}
