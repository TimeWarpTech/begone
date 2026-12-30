import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene, Vector3 } from '#core/babylon.ts';
import { Volcanoes } from '#world/volcano.ts';

test('switched off and on again while the ground is still loading, a volcano draws its lava once', async () => {
  const scene = new Scene(new NullEngine());
  const R = 6_371_000;
  const earth = { R, pos: Vector3.Zero(), ground: () => ({ r: R + 100 }) };
  const arrived: (() => void)[] = [];
  const hooks = {
    load: () => new Promise<void>((ok) => arrived.push(ok)),
    near: () => {},
    rumble: () => {},
  };
  const volcanoes = new Volcanoes(scene, earth, [['Mauna Loa', -155.608, 19.475, 4170, 2022, 'United States']], hooks);
  const eye = new Vector3(...volcanoes.list[0].dir.asArray()).scale(R + 2000);
  const tick = (on: boolean) => volcanoes.update(0.016, eye, eye, on);

  tick(true); // starts loading
  tick(false); // a menu, or the option switched off
  for (let frame = 0; frame < 80; frame++) tick(true); // and on again: starts loading once more
  for (const ok of arrived) ok();
  await new Promise((r) => setImmediate(r));

  assert.equal(arrived.length, 2);
  const drawn = scene.meshes.filter((m) => m.name === 'lava');
  assert.equal(drawn.length, 1);
  assert.equal(volcanoes.lava, drawn[0]); // kept, so that it moves with the world
  tick(false);
  assert.equal(scene.meshes.filter((m) => m.name === 'lava').length, 0);
});
