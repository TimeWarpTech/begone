import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { type EnvProbe, SHINE } from '#atmosphere/envProbe.ts';
import { Color3, Material, Scene, StandardMaterial } from '#core/babylon.ts';
import { applyClass, CLASSES, classOf, dress, MATERIALS, PART_CLASS, power, shineOf } from '#world/materials.ts';

class Spy extends Color3 {
  v: number[] = [];
  override set(r: number, g: number, b: number) {
    this.v = [r, g, b];
    return super.set(r, g, b);
  }
}
const scene = new Scene(new NullEngine());
const fake = (name: string, o: Partial<Pick<StandardMaterial, 'disableLighting'>> = {}) =>
  Object.assign(new StandardMaterial(name, scene), { specularColor: new Spy() }, o);
type Shine = Parameters<EnvProbe['apply']>[1];
const probe = () => ({
  got: new Map<Material, Shine>(),
  apply(m: Material, s?: Shine) {
    if (!this.got.has(m)) this.got.set(m, s);
  },
});

test('every class is in range and every name points to a class', () => {
  for (const k of Object.values(CLASSES)) {
    assert.ok(k.spec >= 0 && k.spec <= 1 && k.rough > 0 && k.rough <= 1 && k.env >= 0 && k.env <= 1);
    for (const v of [k.f0].flat()) assert.ok(v > 0 && v <= 1);
  }
  for (const cls of [...Object.values(MATERIALS), ...Object.values(PART_CLASS)]) assert.ok(CLASSES[cls], cls);
  for (const name of Object.keys(SHINE)) assert.ok(classOf(name), name);
});
test('names, ride prefix and unknown ones', () => {
  assert.equal(classOf('rideglass'), 'glass');
  assert.equal(classOf('ridedark'), 'rubber');
  assert.equal(classOf('foil'), 'goldFoil');
  for (const n of ['lamp', 'city', 'constructor', 'toString']) assert.equal(classOf(n), null);
});
test('smoother is sharper, matte mirrors nothing', () => {
  assert.ok(power(CLASSES.glass.rough) > power(CLASSES.plastic.rough));
  assert.equal(power(1), 2);
  assert.equal(power(0.01), 256);
  assert.equal(shineOf(CLASSES.matte), null);
  for (const k of Object.values(CLASSES)) {
    const s = shineOf(k);
    if (s) assert.ok(s[0] <= s[1]);
  }
});
test('applies highlight and hands the sky to the probe', () => {
  const p = probe(),
    foil = fake('foil'),
    hull = fake('hull');
  dress([foil, hull], p);
  assert.ok(foil.specularColor.v[0] > foil.specularColor.v[2]);
  assert.ok(foil.specularPower > 2);
  assert.equal(p.got.get(hull), SHINE.hull);
  assert.deepEqual(p.got.get(foil), shineOf(CLASSES.goldFoil));
});
test('leaves lamps, shaders, unknown and matte things alone', () => {
  const p = probe(),
    lamp = fake('carPaint', { disableLighting: true }),
    shader = new Material('ice', scene);
  assert.equal(applyClass(lamp, undefined, p), false);
  assert.equal(applyClass(shader, undefined, p), false);
  assert.equal(applyClass(fake('x'), undefined, p), false);
  assert.equal(applyClass(fake('prop'), undefined, p), true);
  assert.equal(p.got.size, 0);
  assert.ok(applyClass(fake('hull'))); // without a probe: highlight only
});
