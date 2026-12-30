import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Dive, diveStep } from '../src/game/swim.ts';

// Radii in metres: the surface at 100, floating with the feet 1.37 below it, the bed 20 below.
const water = { float: 98.63, bed: 80 };
const run = (from: Dive, down: boolean, up: boolean, seconds: number, place = water) => {
  let at: Dive | null = from;
  for (let t = 0; t < seconds; t += 1 / 60) at = diveStep(at ?? from, place, { down, up }, 1 / 60);
  return at;
};

test('floating on the water without diving is left to the walking', () => {
  assert.equal(diveStep({ r: water.float, speed: 0 }, water, { down: false, up: false }, 1 / 60), null);
});

test('holding down takes you under, and the bed stops you', () => {
  const some = run({ r: water.float, speed: 0 }, true, false, 2);
  assert.ok(some && some.r < water.float - 3 && some.r > water.bed);
  assert.equal(run({ r: water.float, speed: 0 }, true, false, 30)?.r, water.bed);
});

test('letting go keeps your depth, and up brings you back to the surface and no higher', () => {
  const held = run({ r: 90, speed: 0 }, false, false, 3);
  assert.ok(held && Math.abs(held.r - 90) < 0.01);
  const up = diveStep({ r: 98.5, speed: 2.5 }, water, { down: false, up: true }, 0.1);
  assert.equal(up?.r, water.float);
});

test('in water too shallow to go under there is no diving', () => {
  assert.equal(diveStep({ r: 98.63, speed: 0 }, { float: 98.63, bed: 99 }, { down: true, up: false }, 1 / 60), null);
});
