import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seaBed } from '#world/seabed.ts';

test('where the finest map says exactly 0 at sea, the coarser depth is used, shallow water included', () => {
  assert.equal(seaBed(0, -25), -25); // 3 km off Bondi: it used to stay at 0 and read as 1 m of water
  assert.equal(seaBed(0, -103), -103);
});

test('the coarser map does not replace what the finest map really knows', () => {
  assert.equal(seaBed(-7, -25), -7);
  assert.equal(seaBed(12, -25), 12);
  assert.equal(seaBed(0, 9), 0); // the coarse map sees land there: nothing better is known
  assert.equal(seaBed(0, -0.4), 0);
});

test('a hole deeper than any sea is mended too, and deep water keeps coming from the coarser map', () => {
  assert.equal(seaBed(-20000, -4000), -4000);
  assert.equal(seaBed(-7, -300), -300);
});
