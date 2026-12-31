import assert from 'node:assert/strict';
import test from 'node:test';
import { grow, roomFor } from '#underwater/growth.ts';
import { makeReef, meshChunk, sites } from '#underwater/reef.ts';
import { CROSSING_GLSL, crossing, packShakes, SHAKES } from '#water/bentView.ts';
import {
  bilinear,
  COARSE,
  FINE,
  FINE_STEP,
  footing,
  GRID,
  gridOf,
  makePiece,
  partsOf,
  patchOf,
  piecesNear,
  plantShapes,
  rangeOf,
  reachFor,
  reachOf,
  shrink,
  sunkBeach,
} from '#water/reefPlan.ts';
import { apparentDepth, N_WATER } from '#water/water.ts';

const close = (a: number, b: number, e: number, m = '') => assert.ok(Math.abs(a - b) < e, `${m} ${a} != ${b}`);
const R = 6371000,
  FAR = 150;
const job = (x: number, z: number, size: number, depth: (x: number, z: number) => number) => {
  const g = gridOf(x, z, size),
    heights = new Float32Array(g.n * g.n);
  for (let j = 0; j < g.n; j++)
    for (let i = 0; i < g.n; i++) heights[j * g.n + i] = -depth((g.i0 + i) * GRID, (g.j0 + j) * GRID);
  return { key: '', seed: 5, x, z, size, R, ...g, heights };
};

test('the bent ray obeys Snell, from straight down to a low angle', () => {
  for (const [D, h, d] of [
    [0.01, 2, 5],
    [6, 2, 5],
    [40, 2, 12],
    [120, 1, 20],
    [30, 40, 8],
    [20, 0.05, 6],
  ]) {
    const x = crossing(D, h, d),
      air = x / Math.hypot(x, h),
      water = (D - x) / Math.hypot(D - x, d);
    assert.ok(x >= 0 && x <= D, `${x} lies between eye and thing`);
    close(air, N_WATER * water, 0.02, `D=${D} h=${h} d=${d}`);
  }
});
test('looking straight down the floor seems a quarter nearer', () => {
  const D = 0.02,
    h = 3,
    d = 8,
    x = crossing(D, h, d);
  close((D / x) * h - h, apparentDepth(d), 0.05);
  close(apparentDepth(d), d / N_WATER, 1e-6);
});
test('the shader takes as many turns as the function, without a loop', () => {
  assert.equal(CROSSING_GLSL.match(/x = crossTurn|return crossTurn/g)?.length, 4);
  assert.ok(!/for\s*\(/.test(CROSSING_GLSL));
});
test('a place always lies in the same patch, neighbours have other seeds, the date line is no edge of the world', () => {
  const a = patchOf(151.284, -33.901);
  assert.deepEqual(a, patchOf(151.284, -33.901));
  assert.ok(Math.abs(a.lon - 151.284) < 0.06 && Math.abs(a.lat + 33.901) <= 0.025 + 1e-9);
  assert.notEqual(a.seed, patchOf(151.35, -33.901).seed);
  assert.equal(patchOf(180, 0.01).key, patchOf(-180, 0.01).key);
  for (const lat of [-89.99, 0, 89.99]) assert.ok(Number.isFinite(patchOf(10, lat).lon));
});
test('pieces cover the circle round the eye, nearest first, and fine ones fill their wide one', () => {
  const l = piecesNear(-10, 70, COARSE, FAR);
  assert.equal(l[0].d, 0);
  for (let i = 1; i < l.length; i++) assert.ok(l[i].d >= l[i - 1].d);
  for (let a = 0; a < 6.28; a += 0.3) {
    const x = Math.floor((-10 + Math.cos(a) * (FAR - 1)) / COARSE),
      z = Math.floor((70 + Math.sin(a) * (FAR - 1)) / COARSE);
    assert.ok(l.some((p) => p.x === x && p.z === z));
  }
  const parts = partsOf(-1, 2);
  assert.equal(new Set(parts.map((p) => p.key)).size, 4);
  for (const p of parts) assert.ok(Math.floor((p.x * FINE) / COARSE) === -1 && Math.floor((p.z * FINE) / COARSE) === 2);
});
test('the floor counts as there only up to the first missing piece', () => {
  const l = piecesNear(5, 5, COARSE, FAR),
    gone = l[4];
  assert.equal(
    reachOf(l, () => true, FAR),
    FAR,
  );
  assert.equal(
    reachOf(l, (k) => k !== gone.key, FAR),
    gone.d,
  );
  assert.equal(
    reachOf(l, () => false, FAR),
    0,
  );
});
test('heights between the grid lie on straight lines, and the reef sinks under the beach', () => {
  const f = bilinear((i, j) => i + 10 * j);
  close(f(GRID * 1.5, GRID * 2), 21.5, 1e-9);
  close(f(-GRID / 2, 0), -0.5, 1e-9);
  assert.equal(sunkBeach(-5), -5);
  assert.equal(sunkBeach(2), 0.5);
});
test('the same place gives the same piece, and the pieces of two makers meet', () => {
  const deep = (x: number) => 9 + x * 0.02,
    a = makePiece(job(0, 0, FINE, deep)),
    b = makePiece(job(0, 0, FINE, deep));
  assert.deepEqual(a.positions, b.positions);
  assert.deepEqual(Object.keys(a.plants), Object.keys(b.plants));
  assert.ok(Object.keys(a.plants).length > 6, 'many kinds grow');
  // The sand at the edge is where the neighbour, made on its own, has it.
  const seen = (heightsOf: ReturnType<typeof job>) =>
    makeReef(5, {
      floor: bilinear((i, j) => sunkBeach(heightsOf.heights[(j - heightsOf.j0) * heightsOf.n + (i - heightsOf.i0)])),
    });
  const p = seen(job(0, 0, FINE, deep)),
    q = seen(job(1, 0, FINE, deep));
  for (let z = 1; z < FINE; z += 5)
    for (const y of [-12, -9, -7]) close(p.sdf(FINE, y, z), q.sdf(FINE, y, z), 1e-4, `z=${z}`);
});
test('far from the middle of the patch the floor follows the roundness of the Earth', () => {
  const near = makePiece(job(0, 0, COARSE, () => 10)),
    far = makePiece(job(40, 0, COARSE, () => 10)),
    mean = (p: Float32Array) => {
      let s = 0;
      for (let i = 1; i < p.length; i += 3) s += p[i];
      return s / (p.length / 3);
    };
  close(mean(near.positions) - mean(far.positions), 2592 ** 2 / 2 / R, 1);
  assert.equal(Object.keys(far.plants).length, 0, 'wide pieces are bare');
});
test('nothing grows out of shallow water', () => {
  const reef = makeReef(3, { floor: () => -3 }),
    grown = grow(reef, sites(reef, meshChunk(reef, 0, 0, FINE_STEP, FINE, 0.4), 0, 0, 0.55, FINE));
  assert.ok(Object.keys(grown).length > 0);
  for (const [k, l] of Object.entries(grown))
    for (const g of l) {
      const size = Math.hypot(g.m[4], g.m[5], g.m[6]);
      assert.ok(g.m[13] + size * (k.startsWith('kelp') ? 6 : 1.1) < 0, `${k} at ${g.m[13]} is ${size} big`);
    }
  assert.ok(roomFor('kelp', -3) < roomFor('brain', -3));
});
test('standing: on the sand, on top of a rock, never inside it', () => {
  const rock = (y: number) => Math.min(y + 10, Math.hypot(0, y + 9) - 1.5);
  close(
    footing((y) => y + 10, -4, -50),
    -10,
    0.05,
  );
  close(footing(rock, -4, -50), -7.5, 0.05);
  assert.ok(rock(footing(rock, -9, -50)) >= 0);
  assert.equal(
    footing(() => 5, -4, -20),
    -20,
  );
});
test('plants shrink away before their reach ends', () => {
  assert.equal(shrink(10, 40), 1);
  assert.equal(shrink(40, 40), 0);
  close(shrink(35, 40), 0.5, 1e-9);
});
test('every shape is drawn from the eye on without a gap, and the plain ones are light', () => {
  const shapes = plantShapes();
  for (const big of [true, false])
    for (const name of Object.keys(shapes)) {
      const [from, to] = rangeOf(name, big);
      assert.ok(to > from);
      if (name.endsWith('~')) assert.equal(rangeOf(name.slice(0, -1), big)[1], from);
      else assert.equal(from, 0);
    }
  for (const [name, g] of Object.entries(shapes))
    if (name.endsWith('~')) assert.ok(g.indices.length < shapes[name.slice(0, -1)].indices.length * 0.45, name);
  assert.throws(() => rangeOf('rose0', true));
  assert.ok(reachFor(60, true).far > reachFor(2, true).far && reachFor(60, true).fine < reachFor(60, true).far);
});
test('the waves that shake the view: the steepest few, at the place of the sea', () => {
  const waves = Array.from({ length: 12 }, (_, i) => ({ k: 0.2 + i * 0.3, o: 1, a: 0.02, dir: i, ph: i })),
    out = packShakes(waves, 2, (x, z) => [x, z], 100, -50, new Float32Array(SHAKES * 4));
  for (let i = 0; i < SHAKES; i++) {
    const w = waves[11 - i],
      k = [Math.cos(w.dir) * w.k, Math.sin(w.dir) * w.k];
    close(out[i * 4], k[0], 1e-6);
    const at = (x: number, z: number) => Math.cos(out[i * 4] * x + out[i * 4 + 1] * z + out[i * 4 + 2]);
    close(at(103, -48), Math.cos(k[0] * 3 + k[1] * 2 + w.ph - 2), 1e-3);
  }
  assert.ok(packShakes([], 0, (x, z) => [x, z], 0, 0, out).every((v) => v === 0));
});
test('no semicolon in a comment of the reef shaders: Babylon would cut the line there', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/water/reefShaders.ts', import.meta.url), 'utf8');
  assert.deepEqual(
    src.split('\n').filter((l) => /\/\/.*;/.test(l)),
    [],
  );
});
