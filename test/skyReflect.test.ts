import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chap,
  cloudShare,
  SHADOW,
  SHEET,
  SKY_REFLECT_GLSL,
  type SkyUniforms,
  shellT,
  skyColor,
  sunT,
} from '#atmosphere/skyReflect.ts';
import type { Triple } from '#core/types.ts';

const RAD = Math.PI / 180,
  dir = (el: number, az = 0): Triple => [
    Math.cos(el * RAD) * Math.cos(az * RAD),
    Math.sin(el * RAD),
    Math.cos(el * RAD) * Math.sin(az * RAD),
  ],
  up: Triple = [0, 1, 0];
const earth = (sun: number, o: Partial<SkyUniforms> = {}): SkyUniforms => ({
  R: 6371,
  HR: 8.4,
  HM: 1.2,
  G: 0.76,
  ray: [0.0058, 0.0135, 0.0331],
  mie: [0.004, 0.004, 0.004],
  ext: [0.0044, 0.0044, 0.0044],
  E: 9,
  lit: [1, 1, 1],
  amb: [0.05, 0.07, 0.1],
  has: true,
  oz: true,
  fog: 0,
  fogCol: [0, 0, 0],
  sun: dir(sun),
  ...o,
});
const sum = (c: Triple) => c[0] + c[1] + c[2],
  see = (u: SkyUniforms, el: number, az = 90, gain = 0) => skyColor(u, dir(el, az), up, 0, gain);

test('noon: blue above, paler and brighter at the horizon', () => {
  const top = see(earth(60), 85),
    low = see(earth(60), 3);
  assert.ok(top[2] > top[0] * 2);
  assert.ok(sum(low) > sum(top));
  assert.ok(low[2] / low[0] < top[2] / top[0]);
});
test('sunset: warm band towards the Sun', () => {
  const u = earth(1),
    to = see(u, 3, 0),
    away = see(u, 3, 180);
  assert.ok(to[0] > to[2]);
  assert.ok(to[0] > away[0] * 1.5);
});
test('night is dark but not black, twilight is between', () => {
  const night = sum(see(earth(-30), 40)),
    dusk = sum(see(earth(-6), 40)),
    day = sum(see(earth(40), 40));
  assert.ok(night > 0 && night < 0.02);
  assert.ok(dusk > night && dusk < day);
});
test('Sun disc has the colour of the star and keeps its light when blurred', () => {
  const u = earth(40, { lit: [1, 0.5, 0.2] }),
    c = skyColor(u, dir(40), up);
  assert.ok(c[0] > c[1] && c[1] > c[2]);
  assert.ok(c[0] > 5);
  assert.ok(sum(skyColor(u, dir(40), up, 0, 1, 0.05)) < sum(c));
  assert.ok(sum(skyColor(u, dir(41), up)) < 1);
});
test('overcast is grey and hides the disc; airless is black', () => {
  const c = skyColor(earth(40, { sheet: 1, cover: 1 }), dir(40), up);
  assert.ok(sum(c) < 3);
  assert.ok(c[2] / c[0] < 1.3);
  assert.equal(sum(skyColor(earth(40, { has: false }), dir(70), up, 0, 0)), 0);
});
test('looking down gives the ground, darker than the horizon', () =>
  assert.ok(sum(see(earth(40), -30)) < sum(see(earth(40), 3))));
test('finite in the corners', () => {
  for (const s of [-90, -10, 0, 90])
    for (const el of [-90, 0, 90])
      for (const v of skyColor(earth(s, { fog: 0.5, fogCol: [0.5, 0.5, 0.5] }), dir(el), up))
        assert.ok(Number.isFinite(v) && v >= 0);
});
test('cloud shadows', () => {
  assert.equal(cloudShare(0, 0.8), 1);
  assert.ok(Math.abs(cloudShare(1, 0.8) - (1 - SHADOW)) < 1e-9);
  assert.equal(cloudShare(1, -0.1), 1);
  assert.equal(cloudShare(1, 0.8, -1), 1);
  assert.ok(Math.abs(cloudShare(0, 0.8, 1, 1) - (1 - SHEET)) < 1e-9);
});
test('shellT reaches the shell', () => {
  for (const mu of [1, 0.3, 0.02]) {
    const t = shellT(6371, 0.1, 2, mu),
      r = 6371.1,
      end = Math.sqrt(r * r + 2 * r * mu * t + t * t);
    assert.ok(Math.abs(end - 6373) < 1e-6);
  }
});
test('helpers and GLSL text', () => {
  assert.ok(chap(758, 0) > 30 && Math.abs(chap(758, 1) - 1) < 0.01);
  assert.equal(sum(sunT(earth(0), 0, -0.3)), 0);
  assert.ok(!SKY_REFLECT_GLSL.includes('SUN_RADIUS_'));
  assert.ok(!/undefined|NaN/.test(SKY_REFLECT_GLSL));
});
test('fog in a mirror lies on the ground: thick low down, almost gone high up, no jump at the horizon', () => {
  const grey: Triple = [0.5, 0.5, 0.5],
    fogged = (h: number, el: number) => {
      const o: Partial<SkyUniforms> = { fogCol: grey, fogH: [0, 1 / 0.15] },
        clear = skyColor(earth(40), dir(el, 90), up, h, 0),
        c = skyColor(earth(40, { ...o, fog: 3 }), dir(el, 90), up, h, 0);
      return (c[2] - clear[2]) / (grey[2] - clear[2]);
    };
  assert.ok(fogged(0, 2) > 0.95);
  assert.ok(fogged(0, 60) > 0.2 && fogged(0, 60) < 0.6);
  assert.ok(fogged(1.5, 2) < 0.02);
  assert.ok(Math.abs(fogged(0, 0.01) - fogged(0, -0.01)) < 0.02);
  for (const h of [0, 1, 50]) for (const el of [-90, 0, 90]) assert.ok(Number.isFinite(fogged(h, el)));
});
