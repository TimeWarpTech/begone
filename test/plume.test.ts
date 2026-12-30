import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '#core/babylon.ts';
import {
  cellCount,
  cellIntensity,
  cellSpacing,
  createPlume,
  cylinderData,
  newEnvelope,
  plumeSize,
  shockStrength,
  stepEnvelope,
} from '#ship/plume.ts';

test('cells are longer with more power and in thinner air; there are 4 to 7', () => {
  assert.ok(cellSpacing(1, 1) > cellSpacing(0.5, 1) && cellSpacing(0.5, 0.3) > cellSpacing(0.5, 1));
  assert.equal(cellCount(0), 4);
  assert.equal(cellCount(1), 7);
  assert.equal(cellCount(9), 7);
});
test('cells fade with distance and end after the last', () => {
  for (let u = 0.5; u < 7; u++) assert.ok(cellIntensity(u + 1, 7) < cellIntensity(u, 7), `${u}`);
  assert.equal(cellIntensity(7.5, 7), 0);
});
test('no shocks in vacuum, and the jet is wider there', () => {
  assert.equal(shockStrength(0), 0);
  assert.equal(shockStrength(1), 1);
  assert.ok(plumeSize(1, 0).radius > 2 * plumeSize(1, 1).radius);
  assert.ok(plumeSize(1, 1).length > plumeSize(0.3, 1).length);
});
test('ignition grows fast, cells settle after it, and cutoff dies quickly to nothing', () => {
  const s = newEnvelope();
  for (let i = 0; i < 12; i++) stepEnvelope(s, 1, 1 / 60);
  assert.ok(s.power > 0.8 && s.shock < s.power, `${s.power} ${s.shock}`);
  for (let i = 0; i < 120; i++) stepEnvelope(s, 1, 1 / 60);
  assert.ok(s.shock > 0.99);
  for (let i = 0; i < 9; i++) stepEnvelope(s, 0, 1 / 60);
  assert.ok(s.shock < 0.1 && s.power > s.shock);
  for (let i = 0; i < 60; i++) stepEnvelope(s, 0, 1 / 60);
  assert.deepEqual(s, newEnvelope());
});
test('the envelope does not depend on the frame rate', () => {
  const a = newEnvelope(),
    b = newEnvelope();
  stepEnvelope(a, 1, 0.1);
  for (let i = 0; i < 10; i++) stepEnvelope(b, 1, 0.01);
  assert.ok(Math.abs(a.power - b.power) < 1e-9);
});
test('the marching cylinder is closed and faces outward', () => {
  const { positions: p, indices: ix } = cylinderData(8),
    at = (i: number) => p.slice(i * 3, i * 3 + 3);
  let volume = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]].map(at);
    volume +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  assert.ok(Math.abs(Math.abs(volume / 6) - 8 * Math.tan(Math.PI / 8)) < 1e-9);
});
test('a plume shows while firing and leaves after cutoff', () => {
  const p = createPlume(new Scene(new NullEngine()), 1, {
    core: [1, 1, 1],
    tail: [0, 0, 1],
    shock: [1, 1, 1],
    len: 8,
    alpha: 1,
    diamonds: 1,
  });
  assert.ok(!p.mesh.isEnabled());
  p.set(1, 1);
  assert.ok(p.mesh.isEnabled());
  p.update(0.5);
  p.set(0, 1);
  assert.ok(p.mesh.isEnabled());
  p.update(2);
  assert.ok(!p.mesh.isEnabled());
});
