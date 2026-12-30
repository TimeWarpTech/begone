import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILDS, bodyOf, gait, LOOKS, lookOf, paces, reach, stepLength, TALL, tipOf } from '#life/personShape.ts';

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ${b}`);
test('the normal person is 175 cm tall, and bad choices are put right', () => {
  assert.equal(lookOf().tall, 175);
  assert.equal(lookOf({ tall: 9999 }).tall, TALL.max);
  assert.equal(lookOf({ tall: 10 }).tall, TALL.min);
  assert.deepEqual(lookOf({ skin: 77, build: -1, hair: 'x', tall: null }), LOOKS);
  assert.equal(lookOf({ helmet: 'on' }).helmet, 'on');
});
test('the joints add up from the sole to the crown', () => {
  for (const H of [1.4, 1.75, 2.1])
    for (const b of BUILDS) {
      const P = bodyOf(H, b);
      near(P.hip - P.thigh - P.shank, P.ankle, 1e-9);
      near(P.eye, 0.936 * H);
      assert.ok(P.hip < P.waist && P.waist < P.shoulder && P.shoulder < P.chin && P.chin < P.eye && P.eye < H);
    }
});
test('hands and feet get to what they reach for', () => {
  for (const bend of [1, -1])
    for (const [y, z] of [
      [-0.6, 0.2],
      [-0.5, -0.3],
      [-0.3, 0.5],
    ]) {
      const q = reach(y, z, 0.41, 0.42, bend),
        t = tipOf(q, 0.41, 0.42);
      near(t[0], y);
      near(t[1], z);
      assert.ok(q[1] * bend > 0);
    }
  const far = tipOf(reach(-3, 0, 0.4, 0.4), 0.4, 0.4);
  near(far[0], -0.8, 1e-3);
});
test('knees and elbows never bend the wrong way', () => {
  for (const v of [0, 1.4, 5.5, 8])
    for (let p = 0; p < 6.3; p += 0.1) {
      const g = gait(p, v, 1.75);
      assert.ok(g.knees.every((k) => k >= 0) && g.elbows.every((k) => k <= 0) && g.drop! >= 0);
    }
});
test('people walk and run as fast as people do', () => {
  const p = paces(1.75, false);
  near(p.walk, 1.4);
  near(p.run, 5.5);
  assert.ok(paces(2, false).walk > p.walk && paces(1.75, true).run > p.run);
  const s = stepLength(1.4, 1.75);
  assert.ok(s > 0.65 && s < 0.8, `${s}`);
});
