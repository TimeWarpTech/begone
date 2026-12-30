import assert from 'node:assert/strict';
import { test } from 'node:test';
import { banks } from '#world/ground.ts';

test('the ground right beside a railway is marked calm, so no bumps are invented there', () => {
  const W = 64;
  const h = new Float32Array(W * W).fill(20);
  const track: [number, number][] = [
    [4, 32],
    [32, 32],
    [60, 32],
  ];
  const calm = banks(h, W, 4, [track]);
  assert.ok(calm);
  assert.ok(calm[32 * W + 32] > 0.9, 'on the track');
  assert.equal(calm[4 * W + 32], 0, 'far from it');
});
