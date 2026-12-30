import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { FreeCamera, Scene, Vector3 } from '#core/babylon.ts';
import { OceanScene, spread } from '#water/oceanScene.ts';
import { makeSim } from '#water/oceanWorker.ts';

const size = 129,
  cell = 2,
  x0 = -200,
  z0 = -128,
  data = new Float32Array(size * size);
for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) data[j * size + i] = Math.min(10, -(x0 + i * cell) / 22);
const bathy = { size, cell, x0, z0, data };
const state = { height: 1.5, period: 9, dir: 0.1, windSpeed: 5, windDir: 0.4 };
const small = { n: 64, cell: 1.2, x0: -60, z0: -38 };

test('the sim takes steps with impacts and hands back copies only when something changed', () => {
  const sim = makeSim({ state, bathy, surf: small });
  const first = sim.run({
    steps: [{ dt: 1 / 30, t: 1, impacts: [{ x: -15, z: 0, t: 1, energy: 9000, vx: 3, vz: 0 }] }],
  });
  assert.equal(first.packed!.state.length, 64 * 64 * 4);
  assert.notEqual(first.packed!.state, sim.surf.packed.state);
  assert.ok(sim.surf.foamAt(-15, 0).fresh > 0.3);
  assert.equal(sim.run({ steps: [] }).packed, null);
  const next = sim.run({ steps: [{ dt: 1 / 30, t: 1.03 }], spare: first.packed });
  assert.equal(next.packed!.state, first.packed!.state, 'the returned arrays are used again');
});

test('mesh places are fine where asked and open out elsewhere, ends kept', () => {
  const s = spread(-100, 20, -30, 10, 0.5);
  assert.equal(s[0], -100);
  assert.equal(s.at(-1), 20);
  for (let i = 1; i < s.length; i++) assert.ok(s[i] > s[i - 1]);
  const gap = (x: number) => {
    const i = s.findIndex((v) => v > x);
    return s[i] - s[i - 1];
  };
  assert.ok(gap(0) < 0.51 && gap(-90) > 1);
});

test('the three together: waves break, the lips reach the surf, the window can be read', async () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  scene.activeCamera = new FreeCamera('c', new Vector3(10, 8, -30), scene);
  const ocean = new OceanScene(scene, {
    bathy,
    state,
    surf: small,
    worker: false,
    area: { x: [-100, 10], z: [-40, 40], fine: [-60, 10, -38, 38], cell: 2 },
  });
  let impacts = 0;
  const add = ocean.pending.push.bind(ocean.pending);
  ocean.pending.push = (i) => {
    impacts++;
    return add(i);
  };
  const t = await ocean.advance(0, 24, { x: -30, z: 0 });
  assert.ok(Math.abs(t - 24) < 1e-6);
  assert.ok(impacts > 0, 'lips landed');
  assert.ok(
    ocean.sim!.surf.struck.some((v) => v > 0),
    'and were heard by the surf',
  );
  const w = ocean.surfAt(-40, 0);
  assert.ok(w && w.depth > 0.5 && Number.isFinite(w.y), JSON.stringify(w));
  assert.equal(ocean.surfAt(500, 0), null);
  ocean.update(1 / 60, t + 1 / 60, { x: -30, z: 0 });
  scene.render();
  assert.ok(ocean.timing().breaker!.n > 0);
  ocean.dispose();
  engine.dispose();
});
