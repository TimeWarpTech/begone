import assert from 'node:assert/strict';
import test from 'node:test';
import type { RippleSource } from '#water/types.ts';
import {
  apparentDepth,
  detailWaves,
  fresnel,
  meanSquareSlope,
  N_WATER,
  packDetail,
  pureWater,
  Ripples,
  shallowReflectance,
  snell,
  sourceWave,
  waterOptics,
} from '#water/water.ts';

const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const deg = Math.PI / 180;

test('Snell: light bends toward the normal, and total reflection from inside', () => {
  near(Math.asin(snell(Math.sin(45 * deg))!) / deg, 32.04, 0.05, 'air to water at 45');
  near(snell(1)!, 1 / N_WATER, 1e-12, 'grazing');
  assert.equal(snell(Math.sin(60 * deg), N_WATER, 1), null);
});

test('Fresnel: 2 percent head on, all of it grazing', () => {
  near(fresnel(1), 0.0204, 0.0005, 'normal');
  near(fresnel(0), 1, 1e-9, 'grazing');
  assert.ok(fresnel(Math.cos(60 * deg)) > 0.055 && fresnel(Math.cos(60 * deg)) < 0.065);
});

test('a floor looks closer than it is', () => {
  near(apparentDepth(4, 1), 4 / N_WATER, 1e-9, 'straight down');
  assert.ok(apparentDepth(4, 0.3) < apparentDepth(4, 1));
});

test('pure water takes red first (Pope & Fry 1997) and scatters blue most', () => {
  const { a, bb } = pureWater();
  assert.deepEqual(a, [0.465, 0.0565, 0.00635]);
  assert.ok(bb[2] > bb[1] && bb[1] > bb[0]);
});

test('clear sea is blue, coastal sea is greener and murkier', () => {
  const clear = waterOptics(0),
    coast = waterOptics(1);
  assert.ok(clear.deep[2] > clear.deep[1] && clear.deep[1] > clear.deep[0]);
  assert.ok(coast.deep[1] > coast.deep[2], `${coast.deep}`);
  for (let i = 0; i < 3; i++) assert.ok(coast.K[i] > clear.K[i]);
});

test('floor colour fades into the water colour with depth', () => {
  const o = waterOptics(0),
    floor = [0.4, 0.35, 0.25];
  const at0 = shallowReflectance(o, floor, 0, 1, 1),
    far = shallowReflectance(o, floor, 2000, 1, 1),
    mid = shallowReflectance(o, floor, 8, 1, 1);
  for (let i = 0; i < 3; i++) {
    near(at0[i], floor[i], 1e-9, 'no water');
    near(far[i], o.deep[i], 1e-6, 'deep');
  }
  assert.ok(mid[0] / floor[0] < mid[1] / floor[1], 'red goes first');
});

const P = (o: Partial<RippleSource>) => ({ x: 0, y: 0, fx: 1, fy: 0, type: 2, a: 0.1, k: 2, age: 1, ...o });

test('ring and downwash slopes are the derivative of the height', () => {
  for (const s of [P({ type: 2 }), P({ type: 3, a: 0.05, k: 3, size: 4 })])
    for (const [x, y] of [
      [0.8, 0.3],
      [3, -2],
      [6, 5],
    ]) {
      const e = 1e-4,
        [, gx, gy] = sourceWave(s, x, y);
      near(gx, (sourceWave(s, x + e, y)[0] - sourceWave(s, x - e, y)[0]) / (2 * e), 2e-3, 'dx');
      near(gy, (sourceWave(s, x, y + e)[0] - sourceWave(s, x, y - e)[0]) / (2 * e), 2e-3, 'dy');
    }
});

test('wake is a Kelvin wedge behind the boat, wavelength 2 pi U^2 / g on the track', () => {
  const U = 6,
    s = P({ type: 1, k: 9.81 / U ** 2, a: 0.2, size: 2 });
  assert.equal(sourceWave(s, 5, 0)[0], 0, 'nothing ahead');
  assert.equal(sourceWave(s, -20, 12)[0], 0, 'outside the wedge');
  const L = (2 * Math.PI * U ** 2) / 9.81,
    crests: number[] = [];
  for (let x = -40, prev = 0, up = false; x > -120; x -= 0.05) {
    const h = sourceWave(s, x, 0)[0];
    if (up && h < prev) crests.push(x);
    up = h > prev;
    prev = h;
  }
  near(Math.abs(crests[1] - crests[0]), L, 1, 'wavelength');
});

test('Ripples: packing keeps CPU and GPU on the same numbers, old things die', () => {
  const r = new Ripples(),
    R = 6371000,
    focus = { x: 0, y: R, z: 0 },
    up = { x: 0, y: 1, z: 0 };
  r.splash({ x: 2, y: R, z: 1 }, 10, 0.1, 1.5);
  r.craft('boat', { x: -5, y: R, z: 0 }, { x: 1, y: 0, z: 0 }, 6, 2, 10);
  r.hover('ship', { x: 0, y: R, z: 9 }, 5, 3, 10);
  const u = r.pack(focus, up, 10.5);
  assert.equal(u.count, 3);
  const p = { x: -15, y: R, z: 0.5 };
  let h = 0;
  const x = p.x * u.E[0] + (p.y - R) * u.E[1] + p.z * u.E[2],
    y = p.x * u.N[0] + (p.y - R) * u.N[1] + p.z * u.N[2];
  for (let i = 0; i < u.count; i++) {
    const A = u.A.subarray(i * 4, i * 4 + 4),
      B = u.B.subarray(i * 4, i * 4 + 4);
    h += sourceWave(
      { x: A[0], y: A[1], fx: A[2], fy: A[3], type: B[0], a: B[1], k: B[2], age: B[3], size: u.S[i] },
      x,
      y,
    )[0];
  }
  near(r.height(p), h, 1e-6, 'same height');
  assert.equal(r.pack(focus, up, 40).count, 0);
});

test('rest of the wake fades when the boat stops being reported', () => {
  const r = new Ripples(),
    focus = { x: 0, y: 1e6, z: 0 },
    up = { x: 0, y: 1, z: 0 };
  r.craft('boat', focus, { x: 1, y: 0, z: 0 }, 6, 2, 0);
  const a = r.pack(focus, up, 0).B[1],
    b = r.pack(focus, up, 2).B[1];
  assert.ok(b < a && b > 0);
});

test('detail waves follow the live wave direction and give the Cox-Munk slope', () => {
  const up = { x: 0, y: 1, z: 0 },
    D = { x: 1, y: 0, z: 0 };
  const d = detailWaves([{ D, a: 0.3, k: 0.15 }], up, 8, 12);
  assert.equal(d.waves.length, 12);
  for (const w of d.waves) {
    assert.ok(w.D.x > 0.2, 'downwind');
    near(w.D.y, 0, 1e-12, 'tangent');
    near(w.o, Math.sqrt(9.81 * w.k), 1e-9, 'deep water');
  }
  near((12 * d.steep ** 2) / 2 + (0.3 * 0.15) ** 2 / 2, meanSquareSlope(8), 1e-9, 'slope');
  const v = packDetail(d, { x: 100, y: 0, z: 0 }, 3);
  const w = d.waves[0];
  near(v[0], w.D.x * w.k, 1e-5, 'kx');
  near(v[3], (w.k * w.D.x * 100 - w.o * 3) % (2 * Math.PI), 1e-4, 'phase');
});
