import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AIRS,
  coefficients,
  GASES,
  layerDensity,
  refractivity,
  starColor,
  starSpectrum,
  toRGB,
  WAVELENGTHS,
} from '#atmosphere/air.ts';

const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a / b - 1) <= tol, `${what}: ${a} vs ${b}`);
const PLANETS = ['Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

test('wavelengths run from 380 to 730', () => {
  assert.equal(WAVELENGTHS[0], 380);
  assert.equal(WAVELENGTHS.at(-1), 730);
  for (let i = 1; i < WAVELENGTHS.length; i++) assert.ok(WAVELENGTHS[i] > WAVELENGTHS[i - 1]);
});

test('spectrum peaks in blue for hot stars and in red for cool ones', () => {
  const hot = starSpectrum(10000),
    cool = starSpectrum(3000);
  assert.equal(hot.length, WAVELENGTHS.length);
  assert.ok(hot[0] > hot.at(-1)!);
  assert.ok(cool[0] < cool.at(-1)!);
});

test('toRGB of a flat spectrum is near white and linear', () => {
  const one = toRGB(WAVELENGTHS.map(() => 1)),
    two = toRGB(WAVELENGTHS.map(() => 2));
  for (let i = 0; i < 3; i++) {
    assert.ok(one[i] > 0.8 && one[i] < 1.3, `${one}`);
    near(two[i], 2 * one[i], 1e-9, 'linear');
  }
});

test('star colour is white for the Sun, red when cool, blue when hot', () => {
  assert.deepEqual(starColor(5772), [1, 1, 1]);
  const m = starColor(3000),
    b = starColor(20000);
  assert.ok(m[0] > m[1] && m[1] > m[2]);
  assert.ok(b[2] > b[1] && b[1] > b[0]);
  for (const T of [1000, 3000, 20000, 1e5]) for (const c of starColor(T)) assert.ok(c >= 0 && c <= 1, `${T}`);
});

test('gas cross sections match published values at 550 nm (m2)', () => {
  near(GASES.N2.rayleigh(550), 4.6e-31, 0.08, 'N2');
  near(GASES.CO2.rayleigh(550), 1.24e-30, 0.1, 'CO2');
  near(GASES.H2.rayleigh(550), 1.0e-31, 0.05, 'H2');
  near(GASES.O3.absorption(600), 5.0e-25, 0.05, 'O3');
  assert.ok(GASES.CH4.absorption(730) > 20 * GASES.CH4.absorption(550));
  assert.equal(GASES.CO2.absorption(550), 0);
});

test('every air has fractions that add to one and finite coefficients', () => {
  assert.deepEqual(Object.keys(AIRS), PLANETS);
  for (const n of PLANETS) {
    const a = AIRS[n],
      c = coefficients(n);
    near(
      Object.values(a.gases).reduce((s, x) => s + x, 0),
      1,
      0.01,
      n,
    );
    for (const g in a.gases) assert.ok(GASES[g], g);
    assert.ok(a.P > 0 && a.T > 0 && a.g > 0 && c.HR > 0);
    for (const x of [...c.ray, ...c.abs]) assert.ok(Number.isFinite(x) && x >= 0, n);
    assert.ok(c.ray[2] > c.ray[1] && c.ray[1] > c.ray[0], n);
  }
});

test('Earth comes out close to the values in bodies.js', () => {
  const c = coefficients('Earth'),
    ray = [0.0058, 0.0135, 0.0331];
  for (let i = 0; i < 3; i++) near(c.ray[i], ray[i], 0.2, 'ray ' + i); // old values use an older formula, about 15% higher
  near(c.HR, 8.4, 0.02, 'HR');
  [0.00065, 0.00188, 0.000085].forEach((x, i) => {
    near(c.abs[i], x, 0.03, 'ozone ' + i);
  }); // Bruneton 2017
});

test('ozone layer holds 300 Dobson units', () => {
  const l = AIRS.Earth.layers[0];
  let sum = 0;
  for (let h = 0; h < 100; h += 0.1) sum += layerDensity(l, h) * 100;
  near((sum * l.column) / (l.half * 1000), 300 * 2.687e20, 0.01, 'column');
});

test('methane makes the ice giants absorb red most', () => {
  for (const n of ['Uranus', 'Neptune']) {
    const { abs } = coefficients(n);
    assert.ok(abs[0] > abs[1] && abs[1] > abs[2], `${n} ${abs}`);
  }
});

test('refractivity of the mixture', () => {
  near(refractivity('Earth', 550), 2.8e-4, 0.03, 'Earth');
  assert.ok(refractivity('Earth', 440) > refractivity('Earth', 680)); // blue bends more
  assert.ok(refractivity('Venus', 550) > 0.01 && refractivity('Mars', 550) < 1e-5);
});
