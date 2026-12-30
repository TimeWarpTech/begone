import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bathymetry, SeaState } from '#underwater/types.ts';
import {
  breakerGamma,
  breakerType,
  heightAt,
  makeSea,
  N_WAVES,
  OCEAN_GLSL,
  packSea,
  prepare,
  sample,
  samplePosition,
  wavenumber,
} from '#water/oceanWaves.ts';

type Sea = ReturnType<typeof makeSea>;

const G = 9.81,
  TAU = 2 * Math.PI,
  deg = Math.PI / 180;
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
/** Depth from a function of place. */
function bed(depth: (x: number, z: number) => number, size = 160, cell = 2, x0 = -160, z0 = -160) {
  const data = new Float32Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) data[j * size + i] = depth(x0 + i * cell, z0 + j * cell);
  return { size, cell, x0, z0, data };
}
const deep = bed(() => 200);
const beach = bed((x) => Math.min(12, -x / 20), 256, 1.5, -300, -190); // 1:20, shore at x = 0
const state = { height: 1.2, period: 9, dir: 0, windSpeed: 4, windDir: 0.3 };
const mono = (s: Partial<SeaState> = {}) => makeSea({ ...state, ...s }, 1, { mono: true });

test('dispersion: omega^2 = g k tanh(k h) at any depth', () => {
  for (const T of [2, 6, 14])
    for (const h of [0.2, 1, 5, 30, 500]) {
      const w = TAU / T,
        k = wavenumber(w, h);
      near((G * k * Math.tanh(k * h)) / (w * w), 1, 2e-3, `T ${T} h ${h}`);
    }
});

test('a sea is the same for the same seed, has the height asked for, and no two waves alike', () => {
  const a = makeSea(state, 7),
    b = makeSea(state, 7),
    c = makeSea(state, 8);
  assert.deepEqual(a.waves, b.waves);
  assert.notDeepEqual(a.waves, c.waves);
  near(4 * Math.sqrt(a.waves.reduce((s, w) => s + (w.a * w.a) / 2, 0)), state.height, 0.08, 'significant height');
  assert.equal(a.waves.length, N_WAVES);
  assert.equal(new Set(a.waves.map((w) => w.o.toFixed(5))).size, N_WAVES);
});

test('the surface moves in x, y and z: circles in deep water, flat ellipses in shallow', () => {
  const orbit = (bathy: Bathymetry, x: number, sea: Sea) => {
    let X = [1e9, -1e9],
      Y = [1e9, -1e9];
    for (let i = 0; i < 90; i++) {
      const p = sample(sea, bathy, x, 0, i / 10);
      X = [Math.min(X[0], p.x), Math.max(X[1], p.x)];
      Y = [Math.min(Y[0], p.y), Math.max(Y[1], p.y)];
    }
    return (X[1] - X[0]) / (Y[1] - Y[0]);
  };
  const s = mono({ height: 0.4, windSpeed: 0 });
  near(orbit(deep, 0, s), 1, 0.08, 'deep');
  assert.ok(orbit(beach, -40, s) > 2, 'shallow');
});

test('a crest travels at the physical phase speed', () => {
  const s = mono({ height: 0.3, windSpeed: 0 }),
    w = s.waves[0];
  const p = sample(s, deep, 0, 0, 3);
  near(p.c, w.o / wavenumber(w.o, 200), 0.02, 'c');
  near(p.c, (G * state.period) / TAU, 0.1, 'deep');
  const a = sample(s, deep, 10, 0, 3).y,
    b = sample(s, deep, 10 + p.c * 0.7, 0, 3.7).y;
  near(a, b, 0.01, 'carried');
});

test('shoaling: slower, shorter, higher, same period', () => {
  const s = mono({ height: 0.5, windSpeed: 0 });
  const far = sample(s, beach, -240, 0, 0),
    in_ = sample(s, beach, -30, 0, 0);
  assert.ok(in_.c < far.c * 0.6, `c ${far.c} ${in_.c}`);
  assert.ok(in_.H > far.H * 1.05, `H ${far.H} ${in_.H}`);
  near(in_.h, 1.5, 1e-6, 'depth');
  // the same period at both places
  for (const x of [-240, -30]) {
    const at = (t: number) => sample(s, beach, x, 0, t).y;
    near(at(1.3), at(1.3 + state.period), 0.02, 'period');
  }
});

test('refraction: crests turn towards the shore, about as Snell says', () => {
  const s = mono({ height: 0.3, windSpeed: 0, dir: 45 * deg });
  const p = sample(s, beach, -40, 0, 0),
    w = s.waves[0];
  const c0 = w.o / wavenumber(w.o, 12),
    snell = Math.asin((Math.sin(45 * deg) * p.c) / c0);
  near(Math.atan2(p.dirz, p.dirx), snell, 6 * deg, 'angle');
});

test('long waves outrun short ones, and waves of near periods make groups', () => {
  assert.ok(TAU / 12 / wavenumber(TAU / 12, 100) > (TAU / 4 / wavenumber(TAU / 4, 100)) * 2);
  const s = makeSea({ ...state, windSpeed: 0 }, 3),
    H: number[] = [];
  for (let t = 0; t < 600; t += 4) H.push(sample(s, deep, 0, 0, t).H);
  assert.ok(Math.max(...H) > 2 * Math.min(...H), 'groups');
});

/** The surface along x at one moment, as [x, y] of the moved particles. */
const profile = (sea: Sea, bathy: Bathymetry, x0: number, x1: number, t: number, n = 800) =>
  Array.from({ length: n }, (_, i) => {
    const p = sample(sea, bathy, x0 + ((x1 - x0) * i) / (n - 1), 0, t);
    return [p.x, p.y];
  });
function faces(pts: number[][]) {
  let front = 0,
    back = 0,
    folded = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0],
      dy = pts[i][1] - pts[i - 1][1];
    if (dx <= 0) {
      folded++;
      continue;
    }
    front = Math.max(front, -dy / dx);
    back = Math.max(back, dy / dx);
  }
  return { front, back, folded };
}

test('near breaking the front is steep and the back long; in deep water both are alike', () => {
  const s = mono({ height: 1.2, windSpeed: 0 });
  let best = { front: 0, back: 1 };
  for (let t = 0; t < 9; t += 0.25) {
    const f = faces(profile(s, beach, -60, -12, t));
    assert.equal(f.folded, 0, "the sheet never folds, the lip is the breaker's");
    if (f.front > best.front) best = f;
  }
  assert.ok(best.front > 0.8, `front ${best.front}`);
  assert.ok(best.front > 3 * best.back, `${best.front} vs ${best.back}`);
  const d = faces(profile(mono({ height: 1.2, windSpeed: 0 }), deep, -150, 0, 1));
  near(d.front / d.back, 1, 0.1, 'deep');
});

test('breaking starts near H/h = 0.78, ages shoreward, loses height and dies at the shore', () => {
  const s = mono({ height: 1.2, windSpeed: 0 });
  const max = (x: number, key: 'breaking' | 'age' | 'H') => {
    let m = 0;
    for (let t = 0; t < 9; t += 0.15) m = Math.max(m, sample(s, beach, x, 0, t)[key]);
    return m;
  };
  assert.ok(max(-150, 'breaking') < 0.05, 'not in 7 m');
  assert.ok(max(-24, 'breaking') > 0.7, 'in 1.2 m');
  assert.ok(max(-150, 'age') === 0 && max(-24, 'age') > 0 && max(-8, 'age') > max(-24, 'age'), 'age');
  for (const x of [-30, -20, -10, -4]) assert.ok(max(x, 'H') <= (1.2 * x) / -20 + 1e-6, `H limited at ${x}`);
  assert.ok(max(-8, 'H') < max(-30, 'H'), 'energy lost');
  for (const x of [-10, -1, 0, 5])
    for (let t = 0; t < 9; t += 0.3) {
      const p = sample(s, beach, x, 0, t);
      assert.ok(p.y >= -Math.max(0, p.h) - 1e-6, 'through the bed');
      assert.ok(x < 0 || Math.abs(p.y) < 1e-6, 'on land');
    }
});

test('the breaker index is configurable and grows with the slope of the bed', () => {
  assert.equal(breakerGamma(makeSea(state, 1), 0), 0.78);
  assert.ok(breakerGamma(makeSea(state, 1), 0.1) > 0.85);
  assert.equal(breakerGamma(makeSea(state, 1, { gamma: 0.6, gammaSlope: 0 }), 0.1), 0.6);
  assert.equal(breakerType(0.01, 1, 9), 'spilling');
  assert.equal(breakerType(0.08, 1, 9), 'plunging');
  assert.equal(breakerType(0.5, 0.5, 12), 'surging');
});

test('no jumps in time or place, and the numbers are finite everywhere', () => {
  const s = makeSea(state, 5);
  for (const x of [-200, -40, -20, -6, -0.5, 3]) {
    let last: ReturnType<typeof sample> | undefined;
    for (let t = 0; t < 30; t += 0.02) {
      const p = sample(s, beach, x, 7, t);
      for (const v of Object.values(p)) assert.ok(Number.isFinite(v));
      if (last)
        assert.ok(
          Math.abs(p.y - last.y) < 0.12 && Math.abs(p.x - last.x) < 0.4,
          `jump at ${x} ${t}: ${p.y - last.y} ${p.x - last.x}`,
        );
      near(Math.hypot(p.nx, p.ny, p.nz), 1, 1e-6, 'normal');
      last = p;
    }
  }
});

test('heightAt finds the water under a place, for boats', () => {
  const s = makeSea(state, 2),
    p = sample(s, deep, 12, -5, 4);
  near(heightAt(s, deep, p.x, p.z, 4).y, p.y, 0.01, 'y');
});

test('the card gets the same waves, and its phases stay small however late it is', () => {
  const s = makeSea(state, 2),
    u = packSea(s, 1e7);
  assert.equal(u.A.length, N_WAVES * 4);
  assert.ok(u.A.every((v, i) => i % 4 !== 2 || Math.abs(v) <= TAU));
  const f = prepare(s, beach);
  assert.equal(f.a.length, beach.size ** 2 * 4);
  assert.ok(f.b.every(Number.isFinite));
  assert.ok(OCEAN_GLSL.includes('oceanSample'));
});

test('the cheap sampler gives the same place and state of the wave as sample()', () => {
  const s = makeSea(state, 5);
  s.origin = [137.5, -48];
  let breaking = 0;
  for (const bathy of [beach, deep])
    for (let x = -200; x <= 4; x += 1.7)
      for (const t of [0, 3.3, 8.1, 1000.25]) {
        const a = sample(s, bathy, x, 0.6 * x + 7, t),
          b = samplePosition(s, bathy, x, 0.6 * x + 7, t);
        breaking += Number(a.breaking > 0.3);
        for (const k of ['x', 'y', 'z', 'H', 'h', 'c', 'dirx', 'dirz'] as const)
          near(b[k], a[k], 2e-3, `${k} at ${x} ${t}`);
        near(b.breaking, a.breaking, 0.01, `breaking at ${x} ${t}`);
        near(b.age, a.age, 0.02, `age at ${x} ${t}`);
      }
  assert.ok(breaking > 5, 'the surf zone was visited');
  assert.equal(sample.position, samplePosition);
});
