import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AssetCache } from '../src/core/assets.ts';

/** A loader whose files arrive only when the test says so. */
function setup() {
  const asked: string[] = [];
  const freed: string[] = [];
  const open = new Map<string, { ok(v: string): void; no(e: Error): void }>();
  let time = 0;
  const cache = new AssetCache<string>({
    load: (name) => {
      asked.push(name);
      return new Promise((ok, no) => open.set(name, { ok, no }));
    },
    free: (asset) => freed.push(asset),
    keep: 1000,
    now: () => time,
  });
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    cache,
    asked,
    freed,
    later: (ms: number) => {
      time += ms;
    },
    arrive: async (name: string) => {
      open.get(name)?.ok(name.toUpperCase());
      await settle();
    },
    fail: async (name: string) => {
      open.get(name)?.no(new Error('offline'));
      await settle();
    },
  };
}

test('nothing is loaded before somebody needs it, and then only once', async () => {
  const s = setup();
  assert.deepEqual(s.asked, []);
  assert.equal(s.cache.use('bench'), undefined);
  assert.equal(s.cache.use('bench'), undefined);
  await s.arrive('bench');
  assert.equal(s.cache.use('bench'), 'BENCH');
  assert.deepEqual(s.asked, ['bench']);
});

test('an asset nobody has used for a while is let go, one still in use is kept', async () => {
  const s = setup();
  s.cache.use('bench');
  s.cache.use('lamp');
  await s.arrive('bench');
  await s.arrive('lamp');
  s.later(600);
  s.cache.use('lamp');
  s.later(600);
  s.cache.sweep();
  assert.deepEqual(s.freed, ['BENCH']);
  assert.equal(s.cache.use('lamp'), 'LAMP');
});

test('an asset that arrives after nobody wants it any more is freed by the next sweep', async () => {
  const s = setup();
  s.cache.use('bin');
  s.later(5000);
  s.cache.sweep();
  await s.arrive('bin');
  s.later(5000);
  s.cache.sweep();
  assert.deepEqual(s.freed, ['BIN']);
});

test('a download that failed is asked for again, but not at once', async () => {
  const s = setup();
  s.cache.use('bin');
  await s.fail('bin');
  s.cache.use('bin');
  assert.deepEqual(s.asked, ['bin']);
  s.later(9000);
  s.cache.use('bin');
  assert.deepEqual(s.asked, ['bin', 'bin']);
});
