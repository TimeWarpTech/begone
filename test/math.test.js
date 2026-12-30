import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, smooth } from '../src/core/math.ts';

test('clamp keeps a number between two bounds, 0 and 1 when none are given', () => {
  assert.deepEqual([clamp(-2), clamp(0.3), clamp(7), clamp(7, 2, 5), clamp(1, 2, 5)], [0, 0.3, 1, 5, 2]);
});

test('smooth goes from 0 to 1 between two edges without a corner', () => {
  assert.deepEqual([smooth(10, 20, 5), smooth(10, 20, 15), smooth(10, 20, 25)], [0, 0.5, 1]);
});
