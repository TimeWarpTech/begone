import assert from 'node:assert/strict';
import test from 'node:test';
import { nearshore, shapeCoast, shoreDistance } from '#world/coast.ts';

test('distance to land', () => {
  const n = 9,
    d = new Float32Array(n * n).fill(5);
  for (let j = 0; j < n; j++) d[j * n] = -2;
  const s = shoreDistance(d, n, 3);
  assert.equal(s[4 * n + 0], 0);
  assert.equal(s[4 * n + 5], 15);
  assert.ok(shoreDistance(new Float32Array(n * n).fill(5), n, 3).every((v) => v >= 1e9));
});

test('the bed falls gently from the shore and meets the map further out', () => {
  assert.ok(nearshore(40, 3, 10, 10) < 0.6);
  assert.ok(nearshore(1, 120, 0, 0) > 2);
  assert.equal(nearshore(40, 500, 0, 0), 40);
  assert.equal(nearshore(40, 1e9, 0, 0), 40);
});

test('land stays land', () => {
  const n = 5,
    d = Float32Array.from({ length: 25 }, (_, q) => (q % 5 ? 20 : -3));
  shapeCoast(d, n, 3, (i, j) => [i, j]);
  assert.equal(d[0], -3);
  assert.ok(d[1] > 0 && d[1] < 1);
});
