import assert from 'node:assert/strict';
import test from 'node:test';
import * as air from '#atmosphere/air.ts';
import {
  AIR_SUNT_GLSL,
  AIR_TABLE_GLSL,
  computeTables,
  MS_SIZE,
  mediumFor,
  sampleMS,
  sampleT,
  TRANS_SIZE,
} from '#atmosphere/airTables.ts';
import type { AtmoDef, Medium } from '#atmosphere/types.ts';
import type { Triple } from '#core/types.ts';

// A stub medium with three wavelengths that are red, green and blue themselves.
const stub = (sca: number[], abs = [0, 0, 0], albedo = 0): Medium => ({
  R: 6371,
  top: 100,
  albedo,
  wl: [680, 550, 440],
  sun: [1, 1, 1],
  toRGB: (s) => [s[0], s[1], s[2]],
  parts: [{ sca, abs, density: (h: number) => Math.exp(-h / 8) }],
});
const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not near ${b}`);
const all = (t: Float32Array) => t.every((x) => Number.isFinite(x) && x >= 0);
const RAY: Triple = [0.0058, 0.0135, 0.0331];
const earth: AtmoDef & { g: number } = {
  ray: RAY,
  HR: 8.4,
  mie: [0.0035, 0.0035, 0.0035],
  ext: [0.0039, 0.0039, 0.0039],
  HM: 1.3,
  g: 0.78,
  top: 100,
};
const venus: AtmoDef & { g: number } = {
  ray: [0.0035, 0.0045, 0.006],
  HR: 15.9,
  mie: [0.03, 0.021, 0.009],
  ext: [0.032, 0.026, 0.018],
  HM: 14,
  g: 0.6,
  top: 110,
};

test('straight up matches the integral by hand', () => {
  const t = computeTables(stub(RAY));
  assert.equal(t.transmittance.length, TRANS_SIZE[0] * TRANS_SIZE[1] * 4);
  assert.equal(t.multiple.length, MS_SIZE[0] * MS_SIZE[1] * 4);
  assert.ok(all(t.transmittance) && all(t.multiple));
  for (const h of [0, 5, 20])
    sampleT(t, 6371, 100, h, 1).forEach((v, k) => {
      near(v, Math.exp(-RAY[k] * 8 * Math.exp(-h / 8)), 0.003, `h ${h}`);
    });
});

test('a low sun is red, and above the air nothing is lost', () => {
  const t = computeTables(stub(RAY)),
    low = sampleT(t, 6371, 100, 0, 0);
  assert.ok(low[0] > low[1] && low[1] > low[2] && low[2] < 0.05);
  assert.deepEqual(sampleT(t, 6371, 100, 200, 0.5), [1, 1, 1]);
  assert.ok(sampleT(t, 6371, 100, 200, -0.2)[0] > 0.99); // passes over the air
});

test('multiple scattering: blue by day, fades into night, grows with the ground', () => {
  const t = computeTables(stub(RAY)),
    day = sampleMS(t, 100, 0, 0.8),
    dusk = sampleMS(t, 100, 0, -0.05),
    night = sampleMS(t, 100, 0, -0.6);
  assert.ok(day.every((v) => v > 0 && v < 0.2));
  assert.ok(day[2] * RAY[2] > day[0] * RAY[0]);
  assert.ok(dusk[1] < day[1] && dusk[1] > 0);
  assert.ok(night[1] < 1e-4);
  assert.ok(sampleMS(computeTables(stub(RAY, [0, 0, 0], 0.8)), 100, 0, 0.8)[1] > day[1]);
  assert.ok(sampleMS(computeTables(stub(RAY, RAY)), 100, 0, 0.8)[1] < day[1]); // absorbing air scatters less again
});

test('energy: thick air that absorbs nothing stays bounded', () => {
  const t = computeTables(stub([0.5, 0.5, 0.5], [0, 0, 0], 1));
  assert.ok(all(t.multiple) && t.multiple.every((x, i) => i % 4 === 3 || x < 1));
});

test('every world of air.js gives finite tables; time per world', () => {
  const R: Record<string, number> = {
    Venus: 6051.8,
    Earth: 6371,
    Mars: 3389.5,
    Jupiter: 69911,
    Saturn: 58232,
    Uranus: 25362,
    Neptune: 24622,
  };
  const top: Record<string, number> = {
    Venus: 110,
    Earth: 100,
    Mars: 90,
    Jupiter: 260,
    Saturn: 480,
    Uranus: 260,
    Neptune: 200,
  };
  for (const name in air.AIRS) {
    const atmo = name === 'Earth' ? earth : name === 'Venus' ? venus : { top: top[name], HR: 0 },
      start = performance.now(),
      t = computeTables(mediumFor(air, name, atmo, { R: R[name] }));
    console.log(
      `# ${name}: ${(performance.now() - start).toFixed(0)} ms, noon ground T ${sampleT(t, R[name], top[name], 0, 1).map((v) => v.toFixed(3))}, MS ${sampleMS(t, top[name], 0, 0.7).map((v) => v.toFixed(4))}`,
    );
    assert.ok(all(t.transmittance) && all(t.multiple), name);
    assert.ok(sampleT(t, R[name], top[name], 0, 1)[0] > 0.1, name);
  }
});

test('Earth with real gases: red sunset, ozone dims twilight', () => {
  const m = mediumFor(air, 'Earth', earth, { R: 6371 }),
    t = computeTables(m),
    set = sampleT(t, 6371, 100, 0, 0);
  assert.equal(m.parts.length, 3);
  assert.ok(set[0] > 3 * set[2]);
  const bare = computeTables({ ...m, parts: [m.parts[0], m.parts[2]] });
  assert.ok(sampleT(t, 6371, 100, 10, -0.03)[1] < sampleT(bare, 6371, 100, 10, -0.03)[1]);
});

test('a cool star does not black out blue multiple scattering on hand-data worlds', () => {
  const uneven: AtmoDef = { ...earth, ray: [0.0027, 0.006, 0.0097] };
  for (const atmo of [venus, uneven]) {
    // the second is as uneven as Titan's
    const at = (starT: number) => {
      const m = mediumFor(air, 'Titan', atmo, { R: 2575, starT });
      return sampleMS(computeTables(m, { steps: 40, msSteps: 16 }), m.top, 0, 1);
    };
    const sun = at(5772),
      cool = at(2300);
    cool.forEach((v, k) => {
      assert.ok(v > 0.5 * sun[k] && v < 2 * sun[k], `channel ${k}: ${v} under a cool star, ${sun[k]} under the Sun`);
    });
  }
});

test('a world air.js does not know uses the hand data; GLSL has the lookups', () => {
  const m = mediumFor(air, 'Titan', earth, { R: 2575 });
  near(m.parts[0].sca[air.WAVELENGTHS.indexOf(550)], RAY[1], 1e-9);
  for (const f of ['airT(', 'airMS(', 'uAirTab']) assert.ok(AIR_TABLE_GLSL.includes(f));
  assert.ok(AIR_SUNT_GLSL.includes('vec3 sunT(float h, float mu)'));
});
