import assert from 'node:assert/strict';
import test from 'node:test';
import type { Triple } from '#core/types.ts';
import { frame, local, place, project, range, rings, squeeze } from '#ui/minimap3d.ts';

const near = (a: number[], b: number[]) => {
  a.forEach((v, i) => {
    assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} != ${b}`);
  });
};
const N: Triple = [0, 1, 0];

test('level flight: nose ahead, right is right (left handed, as the game)', () => {
  const at = frame([0, 0, 1], [0, 1, 0], N);
  near(local([1, 0, 0], at), [1, 0, 0]);
  near(local([0, 5, 2], at), [0, 5, 2]);
});

test('pitching through straight up does not spin the map (it turns about only once well on your back)', () => {
  for (const deg of [0, 45, 89, 90, 91, 120]) {
    const a = (deg * Math.PI) / 180,
      at = frame([0, Math.sin(a), Math.cos(a)], [0, Math.cos(a), -Math.sin(a)], N);
    near(at.fwd, [0, 0, 1]);
  }
});

test('nose and roof both along the normal still gives axes', () => {
  const at = frame(N, N, N);
  assert.ok(Math.abs(Math.hypot(...at.fwd) - 1) < 1e-9);
});

test('distances are squeezed in order, between the middle and the rim', () => {
  const [lo, hi] = range([3.8e8, 1.5e11, 4.5e12]);
  const r = [3.8e8, 1.5e11, 4.5e12].map((d) => squeeze(d, lo, hi));
  assert.ok(r[0] >= 0.2 && r[0] < r[1] && r[1] < r[2]);
  assert.equal(r[2], 1);
  assert.equal(squeeze(1e30, lo, hi), 1);
  assert.deepEqual(range([]), [3, 6]);
});

test('direction is kept when distance is squeezed', () => {
  const at = frame([0, 0, 1], [0, 1, 0], N),
    { d, p } = place([3e9, -4e9, 0], at, 8, 12);
  assert.equal(d, 5e9);
  assert.ok(Math.abs(p[0] / p[1] + 0.75) < 1e-9 && p[1] < 0);
});

test('rings are at most three powers of ten inside the range', () => {
  const l = rings(8.3, 12.7);
  assert.ok(l.length > 0 && l.length <= 3);
  for (const d of l)
    assert.ok(d > 10 ** 8.3 && d < 10 ** 12.7 && Number.isInteger(Math.round(Math.log10(d) * 1e9) / 1e9));
});

test('seen from behind and above: higher and farther are both higher on the screen', () => {
  assert.ok(project([0, 1, 0])[1] < 0 && project([0, 0, 1])[1] < 0);
  assert.ok(project([0, 0, -1])[2] > project([0, 0, 1])[2]);
});
