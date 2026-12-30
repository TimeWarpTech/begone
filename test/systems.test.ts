import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KNOWN_SYSTEMS, positionOf, type Quantity } from '#systems/index.ts';

const data = (file: string) => readFileSync(new URL(`../public/data/${file}`, import.meta.url));
const names: string[] = JSON.parse(data('cosmos.json').toString()).stars;
const sky = data('cosmos.bin');

/** Every quantity of a star or planet, by name. */
const quantities = (thing: object): [string, Quantity][] =>
  Object.entries(thing).filter(
    (e): e is [string, Quantity] => typeof e[1] === 'object' && e[1] !== null && 'state' in e[1],
  );
const everything = KNOWN_SYSTEMS.flatMap((s) => [s.star, ...s.planets]);

test('every system and every value has a source', () => {
  assert.equal(KNOWN_SYSTEMS.length, 8);
  for (const s of KNOWN_SYSTEMS) {
    assert.match(s.source.url, /^https:\/\/exoplanetarchive\.ipac\.caltech\.edu\//);
    assert.match(s.source.accessed, /^\d{4}-\d\d-\d\d$/);
    assert.ok(s.planets.length > 0);
  }
  for (const thing of everything)
    for (const [key, q] of quantities(thing)) {
      if (q.state === 'unknown') continue;
      assert.match(q.source.url, /^https:\/\//, `${thing.name} ${key}`);
      assert.ok(q.source.ref, `${thing.name} ${key}`);
      if (q.state === 'derived') assert.ok(q.formula, `${thing.name} ${key}`);
    }
});

test('values are finite, and positive where they cannot be zero', () => {
  for (const thing of everything)
    for (const [key, q] of quantities(thing)) {
      if (q.state === 'unknown') continue;
      const what = `${thing.name} ${key} ${q.value}`;
      assert.ok(Number.isFinite(q.value), what);
      assert.ok(key === 'eccentricity' ? q.value >= 0 && q.value < 1 : q.value > 0, what);
      if (q.state === 'measured' || q.state === 'derived')
        for (const e of [q.plus, q.minus]) assert.ok(e === null || (Number.isFinite(e) && e >= 0), what);
    }
});

test('unknown stays unknown: no value, and nothing about surfaces is filled in', () => {
  for (const thing of everything)
    for (const [key, q] of quantities(thing))
      if (q.state === 'unknown') assert.deepEqual(q, { state: 'unknown' }, `${thing.name} ${key}`);
  for (const s of KNOWN_SYSTEMS)
    for (const p of s.planets)
      for (const q of [p.surface, p.atmosphere, p.vegetation, p.colour]) assert.equal(q.state, 'unknown', p.name);
});

test('true scale: metres, orbits outside the star, planets from the star outwards', () => {
  for (const { star, planets } of KNOWN_SYSTEMS) {
    assert.ok(star.distance.state === 'measured' && star.distance.value > 1e16, star.name);
    assert.ok(star.radius.state === 'measured' && star.radius.value > 5e7, star.name);
    let last = 0;
    for (const p of planets) {
      assert.ok(p.semiMajorAxis.state !== 'unknown' && p.radius.state !== 'unknown', p.name);
      assert.ok(p.radius.value > 2e6 && p.radius.value < 2e8, p.name);
      assert.ok(p.semiMajorAxis.value > star.radius.value && p.semiMajorAxis.value > last, p.name);
      last = p.semiMajorAxis.value;
    }
  }
});

test('a radius or mass that was only estimated says so', () => {
  for (const { planets } of KNOWN_SYSTEMS)
    for (const p of planets) {
      // Seen only by its pull on the star: its size cannot have been measured.
      if (p.method === 'Radial Velocity') assert.equal(p.radius.state, 'derived', p.name);
      if (p.massIsMinimum) assert.equal(p.method, 'Radial Velocity', p.name);
    }
});

test('names and places match the catalogue of the sky where the star is in it', () => {
  for (const { star } of KNOWN_SYSTEMS) {
    const at = positionOf(star);
    assert.ok(at, star.name);
    if (star.catalogueName === null) {
      assert.ok(!names.includes(star.name), star.name);
      continue;
    }
    const i = names.indexOf(star.catalogueName);
    assert.ok(i >= 0, star.catalogueName);
    const there = [0, 1, 2].map((k) => sky.readFloatLE(8 + i * 16 + k * 4));
    const cos = at.reduce((sum, v, k) => sum + v * there[k], 0) / Math.hypot(...at) / Math.hypot(...there);
    assert.ok(Math.acos(Math.min(1, cos)) < (0.2 * Math.PI) / 180, `${star.name}: direction`);
    const ly = Math.hypot(...at) / 9.4607304725808e15;
    assert.ok(Math.abs(ly / Math.hypot(...there) - 1) < 0.02, `${star.name}: distance`);
  }
});
