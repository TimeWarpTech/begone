import assert from 'node:assert/strict';
import test from 'node:test';
import { FIT, greenOf, placeTree } from '#world/treePlace.ts';

const upright = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 20, 30, 1];

test('a real tree stands where the simple one stood, in its size', () => {
  const to = new Array<number>(16).fill(0);
  assert.ok(placeTree(Float32Array.from([...upright, ...upright]), 16, { x: 1, y: 2, z: 3 }, to));
  assert.ok(Math.abs(to[0] - 2 * FIT) < 1e-6 && Math.abs(to[5] - 2 * FIT) < 1e-6);
  assert.equal(to[12], 11);
  assert.ok(to[13] < 22 && to[13] > 21.5); // a little into the ground
  assert.equal(to[14], 33);
  assert.equal(to[15], 1);
});
test('a tree that was taken away stays away', () => {
  const gone = Float32Array.from([...new Array<number>(12).fill(0), 10, 20, 30, 1]);
  assert.equal(placeTree(gone, 0, { x: 0, y: 0, z: 0 }, new Array<number>(16).fill(0)), false);
});
test('the green of a place is always the same and never strange', () => {
  assert.deepEqual(greenOf(3, 4), greenOf(3, 4));
  for (let i = 0; i < 50; i++) for (const v of greenOf(i * 1.7, i * -3.1)) assert.ok(v >= 0.72 && v <= 1.06);
});
