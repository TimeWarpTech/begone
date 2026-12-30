import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Relief, reliefWanted } from '#world/relief.ts';

/** A loader whose files arrive only when the test says so. */
function world(tags: Record<string, string> = {}) {
  const asked: string[] = [],
    applied: [string, string | null | undefined][] = [];
  const open = new Map<string, { ok: (m: Int16Array) => void; no: (e: Error) => void }>();
  // The maps are opaque to Relief: each is an empty array that is told apart by its name.
  const names = new Map<Int16Array, string>();
  const map = (name: string) => {
    const m = new Int16Array();
    names.set(m, name);
    return m;
  };
  const base = Object.fromEntries(Object.entries(tags).map(([world, name]) => [world, map(name)]));
  let time = 0;
  const load = (name: string) => {
    asked.push(name);
    return new Promise<Int16Array>((ok, no) => open.set(name, { ok, no }));
  };
  const relief = new Relief({
    load,
    apply: (world, d) => applied.push([world, d && names.get(d)]),
    base,
    now: () => time,
  });
  const arrive = async (name: string) => {
    open.get(name)!.ok(map(name.toUpperCase()));
    await new Promise((r) => setImmediate(r));
  };
  const fail = async (name: string) => {
    open.get(name)!.no(new Error('offline'));
    await new Promise((r) => setImmediate(r));
  };
  return {
    relief,
    asked,
    applied,
    arrive,
    fail,
    later: (ms: number) => {
      time += ms;
    },
  };
}

test('coming close loads the small map first, then the full one', async () => {
  const w = world();
  w.relief.want('mars', true);
  w.relief.want('mars', true);
  await w.arrive('mars_s');
  await w.arrive('mars');
  assert.deepEqual(w.asked, ['mars_s', 'mars']);
  assert.deepEqual(w.applied, [
    ['mars', 'MARS_S'],
    ['mars', 'MARS'],
  ]);
});

test('a world whose small map is already here asks only for the full one', async () => {
  const w = world({ earth: 'EARTH_S' });
  w.relief.want('earth', true);
  await w.arrive('earth');
  assert.deepEqual(w.asked, ['earth']);
});

test('going far away puts the small map back, and coming again loads only the full one', async () => {
  const w = world();
  w.relief.want('moon', true);
  await w.arrive('moon_s');
  await w.arrive('moon');
  w.relief.want('moon', false);
  w.relief.want('moon', false);
  assert.deepEqual(w.applied.slice(2), [['moon', 'MOON_S']]);
  w.relief.want('moon', true);
  await w.arrive('moon');
  assert.deepEqual(w.asked, ['moon_s', 'moon', 'moon']);
  assert.deepEqual(w.applied.at(-1), ['moon', 'MOON']);
});

test('a full map that arrives after you left is thrown away', async () => {
  const w = world({ venus: 'VENUS_S' });
  w.relief.want('venus', true);
  w.relief.want('venus', false);
  await w.arrive('venus');
  assert.deepEqual(w.applied, []);
});

test('leaving while the small map is on its way does not ask for the full one', async () => {
  const w = world();
  w.relief.want('mars', true);
  w.relief.want('mars', false);
  await w.arrive('mars_s');
  assert.deepEqual(w.asked, ['mars_s']);
});

test('a map that did not arrive is asked for again, but not at once', async () => {
  const w = world({ mars: 'MARS_S' });
  w.relief.want('mars', true);
  await w.fail('mars');
  w.relief.want('mars', true);
  assert.deepEqual(w.asked, ['mars']);
  w.later(9000);
  w.relief.want('mars', true);
  assert.deepEqual(w.asked, ['mars', 'mars']);
});

test('the full map is wanted close by, and kept until well away', () => {
  assert.equal(reliefWanted(0.03, false, false), true);
  assert.equal(reliefWanted(0.02, false, false), false);
  assert.equal(reliefWanted(0.02, false, true), true);
  assert.equal(reliefWanted(0.005, false, true), false);
  assert.equal(reliefWanted(0, true, false), true); // you are flying there
});
