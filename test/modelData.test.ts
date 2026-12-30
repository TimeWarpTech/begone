import assert from 'node:assert/strict';
import test from 'node:test';
import { around, detail, joined, type ModelData, painted, shaded, swollen, toScreen } from '#world/modelData.ts';

const triangle = (x = 0): ModelData => ({
  positions: Float32Array.from([x, 0, 0, x + 1, 0, 0, x, 1, 0]),
  normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  colors: new Float32Array(12).fill(0.5),
  uvs: new Float32Array(6),
  indices: Uint32Array.from([0, 1, 2]),
});
const REACH = { near: 20, full: 2, far: 60, plain: 100 };

test('light becomes screen colour, black and white stay', () => {
  assert.equal(toScreen(0), 0);
  assert.ok(Math.abs(toScreen(1) - 1) < 1e-9);
  assert.ok(Math.abs(toScreen(0.2140411) - 0.5) < 1e-4);
});

test('joined shapes keep their own corners', () => {
  const d = joined([triangle(), triangle(5)]);
  assert.deepEqual([...d.indices], [0, 1, 2, 3, 4, 5]);
  assert.equal(d.positions[9], 5);
  assert.equal(d.colors.length, 24);
});

test('painting, shading, moving and swelling leave the shape they started from alone', () => {
  const d = triangle(),
    before = structuredClone(d);
  assert.deepEqual([...painted(d, [1, 0, 0]).colors.slice(0, 4)], [1, 0, 0, 1]);
  assert.deepEqual([...shaded(d, [1, 0.5, 0], 0).colors.slice(0, 4)], [0.5, 0.25, 0, 0]);
  assert.equal(around(d, [1, 2, 3]).positions[2], -3);
  assert.equal(swollen(d, 0.5).positions[2], 0.5);
  assert.deepEqual(d, before);
});

test('only the nearest few get the full shape', () => {
  const l = detail([15, 3, 10, 30, 500], REACH);
  assert.deepEqual(l.full, [1, 2]);
  assert.deepEqual(l.plain, [0, 3]);
  assert.deepEqual(l.flat, [4]);
  assert.equal(l.swap, 60);
});

test('nothing beyond `near` gets the full shape, however few there are', () => {
  assert.deepEqual(detail([25, 40], REACH).full, []);
});

test('every copy is drawn somewhere, and none twice outside the change', () => {
  for (const plain of [0, 5, 40, 1000]) {
    const d = Array.from({ length: 400 }, (_, i) => (i * 37) % 200),
      l = detail(d, { ...REACH, plain }),
      full = new Set(l.full),
      simple = new Set(l.plain),
      flat = new Set(l.flat);
    assert.ok(l.plain.length <= plain && l.full.length <= REACH.full);
    d.forEach((v, i) => {
      if (full.has(i)) assert.ok(!simple.has(i) && !flat.has(i));
      else if (v <= l.swap) assert.ok(simple.has(i) || flat.has(i), `${v} of ${l.swap}`);
      else if (v < l.swap * 1.15) assert.ok(flat.has(i));
      else assert.ok(flat.has(i));
    });
  }
});

test('too many near copies bring the pictures closer', () => {
  const d = Array.from({ length: 300 }, (_, i) => 5 + i * 0.2);
  assert.ok(detail(d, { ...REACH, plain: 100 }).swap < 60);
});
