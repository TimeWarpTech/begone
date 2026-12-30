import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBase,
  buildDetail,
  equalize,
  liveCover,
  orbitBlend,
  perlin,
  shadowFrame,
  worley,
  wrap01,
} from '#atmosphere/cloudMath.ts';
import type { Triple } from '#core/types.ts';

test('noise tiles without a seam', () => {
  for (const [x, y, z] of [
    [0.1, 0.4, 0.7],
    [0.9, 0.2, 0.05],
  ])
    for (const f of [4, 8]) {
      assert.ok(Math.abs(perlin(x, y, z, f) - perlin(x + 1, y, z - 1, f)) < 1e-9);
      assert.ok(Math.abs(worley(x, y, z, f) - worley(x, y + 1, z + 1, f)) < 1e-9);
    }
});
test('equalize makes the part above a limit match the limit', () => {
  const v = equalize(Float32Array.from({ length: 20000 }, (_, i) => (((i * 7919) % 20000) / 20000) ** 3));
  for (const lim of [0.25, 0.5, 0.75]) {
    const over = v.filter((q) => q / 255 > lim).length / v.length;
    assert.ok(Math.abs(over - (1 - lim)) < 0.02, `${lim}: ${over}`);
  }
});
test('the noise volumes have the right size and use the whole range', () => {
  for (const [f, n] of [
    [buildBase, 32],
    [buildDetail, 16],
  ] as const) {
    const v = f(n);
    assert.equal(v.length, n ** 3);
    assert.ok(Math.min(...v) < 8 && Math.max(...v) > 247);
  }
});
test('wrapped camera offset stays precise far from the middle of the Earth', () => {
  const a = wrap01(6371.0001234, 0.9),
    b = wrap01(6371.0001234 + 0.9 * 5, 0.9);
  assert.ok(a >= 0 && a < 1);
  assert.ok(Math.abs(a - b) < 1e-9);
});
test('shadow frame: axes across the sun, centre snapped to whole texels', () => {
  const sun: Triple = [0.6, 0.64, 0.48],
    c: Triple = [6371.3, 12.7, -40.2],
    f = shadowFrame(sun, c, 60, 512),
    dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  assert.ok(Math.abs(dot(f.u, sun)) < 1e-9 && Math.abs(dot(f.v, sun)) < 1e-9 && Math.abs(dot(f.u, f.v)) < 1e-9);
  for (const a of [f.u, f.v]) {
    const k = dot(f.centre, a) / (60 / 512);
    assert.ok(Math.abs(k - Math.round(k)) < 1e-6);
  }
  assert.ok(Math.hypot(...f.centre.map((x, i) => x - c[i])) < 0.2);
});
test('volumetric clouds give way to the flat shell towards space', () => {
  assert.equal(orbitBlend(2), 1);
  assert.equal(orbitBlend(200), 0);
  assert.ok(orbitBlend(60) > 0 && orbitBlend(60) < 1);
});
test('live cover: low clouds count fully, middle ones partly', () => {
  assert.equal(liveCover(0, 0), 0);
  assert.equal(liveCover(1, 0), 1);
  assert.ok(liveCover(0, 1) > 0 && liveCover(0, 1) < 1);
});
test('fog lies on the ground: thin from above, and never too thick to play', async () => {
  const { FOG_MOST, fogAt } = await import('#atmosphere/cloudMath.ts');
  assert.deepEqual(fogAt(0, 0.9), { here: 1, down: 1 });
  let last = 1;
  for (const h of [0.05, 0.3, 1, 3, 8]) {
    const f = fogAt(h, 0.15);
    assert.ok(f.here < f.down && f.down < last);
    last = f.down;
  }
  const lost = (h: number) => 1 - Math.exp(-FOG_MOST[1] * h * fogAt(h, 0.15).down);
  assert.ok(lost(1) < 0.2 && lost(5) < 0.2); // straight down you see the ground
  assert.ok(3.4 / FOG_MOST[1] > 3 && FOG_MOST[0] === 0);
});
