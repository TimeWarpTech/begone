import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Triple } from '#core/types.ts';
import { focus, packRipples, RIPPLES } from '#water/causticNet.ts';
import {
  FADE,
  glowAlong,
  glowOf,
  liquid,
  opening,
  sunBelow,
  toneOf,
  VEIL_DEEP,
  veilAbove,
  veilOver,
} from '#water/liquid.ts';
import { pixelOf } from '#water/seaTone.ts';

const close = (a: number, b: number, e: number, m = '') => assert.ok(Math.abs(a - b) < e, `${m} ${a} != ${b}`);

test('at the waterline the water has one colour, seen from the air and from inside, along every line down', () => {
  const all: Triple = [1.2, 1.1, 1];
  for (const bed of [3, 12, 30]) {
    const { K, C } = liquid(bed),
      V = glowOf(bed, [9, 9, 9], all);
    for (const [d, way] of [
      [bed, bed],
      [bed, bed * 1.4],
      [bed / 2, bed * 3],
    ]) {
      const inside = glowAlong(V, K, C, 0, way, -d / way),
        air = veilAbove(veilOver(bed).map((v, i) => v * all[i]) as Triple, K, d, way);
      for (let i = 0; i < 3; i++) close(inside[i], air[i], 1e-9, `bed ${bed}`);
    }
  }
});
test('the open sea keeps its measured blue, the shelf is greener, and there is no step between', () => {
  assert.deepEqual(liquid(4000).K, FADE);
  assert.ok(liquid(10).K[2] > FADE[2]);
  for (let b = 1; b < 300; b++) close(liquid(b).K[2], liquid(b + 1).K[2], 0.002);
});
test('light dies with depth, looking level most of all is seen, and nothing is negative', () => {
  const { K, C } = liquid(20),
    V: Triple = [0.01, 0.08, 0.1];
  for (const mu of [-1, -0.3, 0, 0.5, 1]) {
    let last = 0;
    for (const t of [0.1, 1, 10, 100]) {
      const g = glowAlong(V, K, C, 5, t, mu)[1];
      assert.ok(g >= last && Number.isFinite(g));
      last = g;
    }
  }
  assert.ok(glowAlong(V, K, C, 20, 50, 0)[1] < glowAlong(V, K, C, 2, 50, 0)[1]);
});
test('the eye opens without a jump at the surface', () => {
  assert.equal(opening(0, 1), 1);
  close(opening(0.1, 0.997), 1, 0.01);
  assert.ok(opening(100, 0.06) > 5);
});
test('the Sun from inside stands in the round window, and one overhead stays there', () => {
  const up: Triple = [0, 1, 0];
  close(sunBelow([0, 1, 0], up)[1], 1, 1e-9);
  const low = sunBelow([1, 0, 0], up);
  close(low[0], 1 / 1.333, 1e-6);
  close(Math.hypot(...low), 1, 1e-9);
  assert.deepEqual(
    sunBelow([0.8, -0.6, 0], up).map((v) => v.toFixed(6)),
    low.map((v) => v.toFixed(6)),
  );
});
test('the net on the bed: still water makes none, and waves only move the light about', () => {
  const still = packRipples(2, 0, new Float32Array(RIPPLES * 4)),
    waves = packRipples(2, 1, new Float32Array(RIPPLES * 4));
  close(focus(3, 4, 5, still), 0.9, 1e-9);
  for (const depth of [1, 4, 10]) {
    let sum = 0,
      top = 0,
      n = 0;
    for (let x = 0; x < 30; x += 0.21)
      for (let z = 0; z < 30; z += 0.23) {
        const f = focus(x, z, depth, waves);
        sum += f;
        top = Math.max(top, f);
        n++;
      }
    close(sum / n, 1, 0.15, `mean at ${depth} m`);
    assert.ok(depth < 3 || top > 2.5, 'bright lines');
  }
});
test('the colour of deep water stays in the range the far sea is painted with, without its red', () => {
  assert.deepEqual(toneOf(0, 0, 0), [0.006, 0.022, 0.05]);
  assert.deepEqual(toneOf(1, 1, 1), [0.03, 0.1, 0.13]);
  assert.equal(VEIL_DEEP.length, 3);
});
test('the pixel of the picture from space for a direction', () => {
  const p = pixelOf([1, 0, 0]);
  assert.deepEqual([p.x, p.y], [8192, 8192]);
  const q = pixelOf([-0.7279, -0.5577, 0.3987]); // near Sydney
  assert.ok(q.x > 14000 && q.x < 16384 && q.y > 9000 && q.i % 4 === 0 && q.i < 262144);
});
test('no semicolon in a comment of the sea shaders: Babylon would cut the line there', () => {
  for (const f of ['reefShaders', 'floating', 'ocean', 'bentView', 'causticNet', 'liquid', 'bendMaterial']) {
    const glsl = [...readFileSync(new URL(`../src/water/${f}.ts`, import.meta.url), 'utf8').matchAll(/`[^`]*`/g)];
    for (const [text] of glsl)
      assert.deepEqual(
        text.split('\n').filter((l) => /\/\/.*;/.test(l)),
        [],
        f,
      );
  }
});
