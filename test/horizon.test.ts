import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toTriple } from '#core/triple.ts';
import type { Triple } from '#core/types.ts';
import {
  AZ,
  azimuthFrame,
  bakeHorizon,
  decodeAngle,
  encodeAngle,
  forgetHeights,
  HORIZON_GLSL,
  horizonAngle,
  SIZE,
  sunShade,
} from '#world/horizon.ts';
import { faceDir, GRID, type Terrain } from '#world/terrain.ts';

const V = GRID + 1,
  B = GRID + 3,
  R = 1737400,
  DEG = Math.PI / 180;
const norm = (v: Triple) => {
    const l = Math.hypot(...v);
    return toTriple(v.map((q) => q / l));
  },
  dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
type Height = Terrain['height'];
type Stub = Pick<Terrain, 'height' | 'lim' | 'maps' | 'maxLevel'> & { calls: number };
const make = (h: Height) => {
  const t: Stub = {
    calls: 0,
    maps: 0,
    maxLevel: Infinity,
    lim: (q) => q,
    height: (x, y, z, w) => {
      t.calls++;
      return h(x, y, z, w);
    },
  };
  return t;
};
// The same grid with a one-cell border as tileWorker.js makes.
function tile(t: Stub, f: number, l: number, i: number, j: number, radius = R) {
  const S = 2 ** l,
    D = new Array<Triple>(B * B),
    Hs = new Float64Array(B * B);
  for (let a = 0; a < B; a++)
    for (let b = 0; b < B; b++) {
      const d = faceDir(f, ((i + (a - 1) / GRID) / S) * 2 - 1, ((j + (b - 1) / GRID) / S) * 2 - 1);
      D[a * B + b] = d;
      Hs[a * B + b] = t.height(...d);
    }
  return { ...bakeHorizon(t, radius, f, l, i, j, D, Hs), D, Hs, at: (a: number, b: number) => D[(a + 1) * B + b + 1] };
}
const L = 8,
  I = 100,
  J = 140,
  centre = faceDir(0, ((I + 0.5) / 256) * 2 - 1, ((J + 0.5) / 256) * 2 - 1),
  [east, north] = azimuthFrame(...centre);
const toward = (dir: Triple, dist: number) => norm(toTriple(centre.map((q, k) => q + (dir[k] * dist) / R)));
/** The sun `el` radians above the horizontal of `up`, at azimuth vector `side`. */
const sunAt = (up: Triple, side: Triple, el: number) => {
  const s = norm(toTriple(side.map((q, k) => q - up[k] * dot(side, up))));
  return toTriple(up.map((q, k) => q * Math.sin(el) + s[k] * Math.cos(el)));
};
type Tile = ReturnType<typeof tile>;
const hzAt = (T: Tile, a: number, b: number, side: Triple) => {
  const up = T.at(a, b);
  return horizonAngle(T.hz0, T.hz1, a * V + b, up, sunAt(up, side, 0));
};
// A broad mountain of 3000 m, 20 km to the east: the whole of it lies outside the tile (half width 5.3 km).
const peak = toward(east, 20000),
  hill = (x: number, y: number, z: number) =>
    3000 * Math.max(0, 1 - (Math.hypot(x - peak[0], y - peak[1], z - peak[2]) * R) / 8000);

test('angle code is fine near zero and keeps its range', () => {
  for (let a = -1.5; a <= 1.5; a += 0.013)
    assert.ok(Math.abs(decodeAngle(encodeAngle(a)) - a) < 0.002 + 0.02 * Math.sqrt(Math.abs(a)), `angle ${a}`);
  assert.ok(Math.abs(decodeAngle(encodeAngle(0.01)) - 0.01) < 0.0025);
  assert.equal(decodeAngle(encodeAngle(0)), 0);
  assert.ok(encodeAngle(9) <= 255 && encodeAngle(-9) >= 0);
});
test('azimuth frame is square everywhere, also at the poles', () => {
  const ways: Triple[] = [[0, 1, 0], [0, -1, 0], [1, 0, 0], norm([1, 2, 3]), norm([0.01, 1, 0])];
  for (const d of ways) {
    const [e, n] = azimuthFrame(...d);
    assert.ok(
      Math.abs(dot(e, n)) < 1e-9 &&
        Math.abs(dot(e, d)) < 1e-9 &&
        Math.abs(dot(n, d)) < 1e-9 &&
        Math.abs(Math.hypot(...e) - 1) < 1e-9,
    );
  }
});
test('flat ground has a flat horizon and the skirt copies its edge', () => {
  const T = tile(
      make(() => 0),
      0,
      L,
      I,
      J,
    ),
    total = V * V + 4 * V;
  assert.equal(T.hz0.length, total * SIZE);
  assert.equal(T.hz1.length, total * SIZE);
  assert.equal(AZ, SIZE * 2);
  for (let o = 0; o < V * V * 4; o++)
    for (const q of [T.hz0, T.hz1]) assert.ok(Math.abs(decodeAngle(q[o])) < 0.2 * DEG);
  for (let q = 0; q < V; q++)
    for (let k = 0; k < 4; k++) {
      assert.equal(T.hz0[(V * V + q) * 4 + k], T.hz0[q * 4 + k]);
      assert.equal(T.hz1[(V * V + 3 * V + q) * 4 + k], T.hz1[(q * V + GRID) * 4 + k]);
    }
});
test('a mountain outside the tile raises the horizon on its side only', () => {
  const T = tile(make(hill), 0, L, I, J),
    want = Math.atan(3000 / 20000) - 10000 / R,
    got = hzAt(T, 16, 16, east);
  assert.ok(got > want - 2 * DEG && got < want + 0.5 * DEG, `${got / DEG} against ${want / DEG}`); // the far steps can pass a little beside the very top
  assert.ok(Math.abs(hzAt(T, 16, 16, toTriple(east.map((q) => -q)))) < 0.3 * DEG);
  assert.ok(Math.abs(hzAt(T, 16, 16, north)) < 0.3 * DEG);
});
test('a far mountain also shades the finest tiles', () => {
  const l = 15,
    S = 2 ** l,
    i = Math.floor(((I + 0.5) / 256) * S),
    j = Math.floor(((J + 0.5) / 256) * S),
    T = tile(make(hill), 0, l, i, j),
    want = Math.atan(3000 / 20000) - 10000 / R;
  assert.ok(Math.abs(hzAt(T, 16, 16, east) - want) < 1.5 * DEG, `${hzAt(T, 16, 16, east) / DEG}`);
});
test('a small hill inside the tile casts a shadow', () => {
  const top = toward(east, 1500),
    t = make((x, y, z) => 200 * Math.max(0, 1 - (Math.hypot(x - top[0], y - top[1], z - top[2]) * R) / 700)),
    T = tile(t, 0, L, I, J);
  assert.ok(hzAt(T, 16, 16, east) > 3 * DEG, `${hzAt(T, 16, 16, east) / DEG}`);
});
test('tiles side by side agree on their shared edge', () => {
  const bumps = (x: number, y: number, z: number) =>
      900 * Math.sin((x * R) / 1700) * Math.sin((y * R) / 2300) * Math.sin((z * R) / 1900) + hill(x, y, z),
    t = make(bumps);
  const P = tile(t, 0, L, I, J),
    Qa = tile(t, 0, L, I + 1, J),
    Qb = tile(t, 0, L, I, J + 1);
  for (let q = 0; q < V; q++)
    for (let k = 0; k < 4; k++)
      for (const n of ['hz0', 'hz1'] as const) {
        assert.ok(Math.abs(P[n][(GRID * V + q) * 4 + k] - Qa[n][q * 4 + k]) <= 1, `a edge ${q}`);
        assert.ok(Math.abs(P[n][(q * V + GRID) * 4 + k] - Qb[n][q * V * 4 + k]) <= 1, `b edge ${q}`);
      }
});
test('heights far away are asked once and remembered until forgotten', () => {
  const t = make(() => 0),
    grid = B * B;
  tile(t, 0, L, I, J);
  const first = t.calls - grid;
  t.calls = 0;
  tile(t, 0, L, I, J);
  assert.equal(t.calls, grid);
  forgetHeights(t);
  t.calls = 0;
  tile(t, 0, L, I, J);
  assert.equal(t.calls, grid + first);
  t.maps = 1;
  t.calls = 0;
  tile(t, 0, L, I, J);
  assert.equal(t.calls, grid + first);
});
test('tiles at face edges, poles, the coarsest level and tiny worlds give numbers', () => {
  for (const [f, l, i, j, radius] of [
    [0, 0, 0, 0, R],
    [2, 6, 31, 31, R],
    [4, 3, 7, 0, R],
    [1, 1, 1, 1, 900],
  ]) {
    const T = tile(
      make(() => 10),
      f,
      l,
      i,
      j,
      radius,
    );
    for (let o = 0; o < V * V * 4; o++) assert.ok(Math.abs(decodeAngle(T.hz0[o])) < 25 * DEG);
  }
});
test('the Sun sets behind the horizon softly, over its own width', () => {
  const r = 0.00465,
    h = 0.1;
  assert.equal(sunShade(h, Math.sin(h - r * 1.01), r), 0);
  assert.equal(sunShade(h, Math.sin(h + r * 1.01), r), 1);
  assert.ok(Math.abs(sunShade(h, Math.sin(h), r) - 0.5) < 1e-6);
  assert.ok(sunShade(h, Math.sin(h + r / 2), r) > 0.75);
  assert.equal(sunShade(decodeAngle(0), -0.9, r), 1);
  assert.ok(Number.isFinite(sunShade(0, 0.3, 0)));
});
test('the shader text has the same constants', () => {
  for (const s of [
    'float horizonAt(vec4 a, vec4 b, vec3 up, vec3 sun)',
    'float horizonShade(float hz, float mu, float sunR)',
    '128.',
    '127.',
    '.99',
  ])
    assert.ok(HORIZON_GLSL.includes(s), s);
});
test('far horizons stay right where the azimuth frame changes, near 81.9 degrees of latitude', () => {
  const dirAt = (T: Tile, a: number, b: number, z: number) => {
    const up = T.at(a, b),
      [e, n] = azimuthFrame(...up),
      k = (z * 2 * Math.PI) / AZ;
    return { up, side: toTriple(e.map((q, c) => q * Math.cos(k) + n[c] * Math.sin(k))) };
  };
  const flat = tile(
    make(() => 0),
    2,
    L,
    111,
    111,
  );
  for (const [a, b] of [
    [26, 16],
    [24, 16],
    [16, 16],
    [6, 16],
    [26, 26],
  ])
    for (let z = 0; z < AZ; z += 2) {
      const { up, side } = dirAt(flat, a, b, z),
        top = norm(toTriple(up.map((q, c) => q + (side[c] * 20000) / R)));
      const T = tile(
        make((x, y, w) => 3000 * Math.max(0, 1 - (Math.hypot(x - top[0], y - top[1], w - top[2]) * R) / 8000)),
        2,
        L,
        111,
        111,
      );
      const want = Math.atan(3000 / 20000) - 10000 / R,
        got = decodeAngle((z < 4 ? T.hz0 : T.hz1)[(a * V + b) * SIZE + (z & 3)]);
      assert.ok(
        got > want - 2.5 * DEG && got < want + 0.5 * DEG,
        `vertex ${a},${b} azimuth ${z} (y=${up[1].toFixed(4)}): ${got / DEG} against ${want / DEG}`,
      );
    }
});
