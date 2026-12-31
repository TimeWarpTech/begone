import assert from 'node:assert/strict';
import test from 'node:test';
import { arcadeBrake, arcadeSpeeds, arcadeStep, blendSet, capSet, handover, warpSpeed } from '#flight/arcade.ts';
import { spaceLine } from '#flight/drive.ts';
import type { Vec3 } from '#flight/types.ts';
import { FLEET, shipOf } from '#ship/fleet.ts';

const atlas = shipOf('atlas'),
  MOON = { R: 1737400, def: {} };
const until = (from: number, to: number, fps: number, craft = atlas) => {
  let v: Vec3 = [0, 0, from],
    t = 0;
  while (Math.abs(v[2] - to) > 0.05 * Math.max(to, from) && t < 60) {
    v = arcadeStep(v, [0, 0, to], 1 / fps, craft);
    t += 1 / fps;
  }
  return t;
};
test('boost beats cruise and turbo beats boost, for every ship and height', () => {
  for (const craft of FLEET)
    for (const [room, limit] of [
      [4, 1500],
      [500, 1700],
      [1e4, 2100],
      [5e4, 6000],
      [1e6, Infinity],
    ]) {
      const a = arcadeSpeeds({ room, limit, craft }),
        b = arcadeSpeeds({ room, limit, craft, turbo: 1 });
      assert.ok(
        a.fast > a.cruise * 1.2 && b.fast > a.fast * 1.1 && b.fast <= limit,
        `${craft.id} ${room} ${a.cruise} ${a.fast} ${b.fast}`,
      );
    }
});
test('gaining speed takes seconds, and the same time at every frame rate', () => {
  for (const [a, b, most] of [
    [0, 250, 2],
    [0, 700, 3],
    [0, 1e6, 7],
    [700, 0, 2],
  ]) {
    const t = [30, 60, 144].map((f) => until(a, b, f));
    assert.ok(Math.max(...t) < most && Math.max(...t) - Math.min(...t) < 0.12, `${a} ${b} ${t}`);
  }
  assert.ok(until(0, 700, 60, shipOf('wasp')) < until(0, 700, 60, shipOf('mule')) * 0.6);
});
test('the brake stands still in the end', () => {
  let v = 1e6,
    t = 0;
  while (v && t < 10) {
    v = arcadeBrake(v, 1 / 60, atlas);
    t += 1 / 60;
  }
  assert.ok(t > 1 && t < 3, `${t}`);
});
test('the set speed comes in without a jump', () => {
  const line = spaceLine(MOON),
    at = (k: number) => blendSet(1e4, 1e6, line * k, MOON);
  assert.equal(at(0.8), 1e4);
  assert.ok(Math.abs(at(2) - 1e6) < 1e-3);
  for (let k = 0.8; k < 2; k += 0.01) assert.ok(at(k + 0.01) / at(k) < 1.1);
  assert.equal(blendSet(1e4, 0, line, MOON), 1e4);
});
test('the handover is gentle near the ground and never above the heat limit', () => {
  assert.equal(handover(0), 250);
  assert.ok(handover(1e5) > 5000);
  assert.equal(handover(1e5, 1000), 600);
});
test('the set speed caps the ship, and never speeds it up near a world', () => {
  assert.equal(capSet(1e4, 1e6), 1e4);
  assert.equal(capSet(1e8, 1e6), 1e6);
  assert.equal(capSet(1e4, 0), 1e4);
});
test('warp gets away from every world in seconds, but not in an instant', () => {
  for (const craft of FLEET) {
    let h = 3e5,
      t = 0;
    while (h < 1.5e11 && t < 60) {
      h += warpSpeed(h, craft) / 60;
      t += 1 / 60;
    }
    assert.ok(t > 4 && t < 16, `${craft.id} ${t}`);
  }
});
