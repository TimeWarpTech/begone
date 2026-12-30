import assert from 'node:assert/strict';
import test from 'node:test';
import { persist, proved, report, stepBack, tryOut } from '#core/rescue.ts';

test('a new setting that stops the card is taken back to the last one that worked', () => {
  const o = { quality: 'low', vol: 1 };
  const good = proved(o);
  o.quality = 'medium';
  tryOut(o, good);
  o.quality = 'ultra';
  tryOut(o, { quality: 'medium' });
  assert.equal(stepBack(o, 1), true);
  assert.deepEqual(o, { quality: 'low', vol: 1 });
});
test('a setting that has worked for a while stays after one stop, and becomes low after two', () => {
  const o = { quality: 'high', trial: { quality: 'low' } };
  proved(o);
  assert.equal(stepBack(o, 1), false);
  assert.equal(o.quality, 'high');
  stepBack(o, 2);
  assert.equal(o.quality, 'low');
});
test('own settings come back whole', () => {
  const o = { quality: 'custom', gfx: { shadow: 1024 } },
    good = proved(o);
  o.gfx = { shadow: 4096 };
  tryOut(o, good);
  stepBack(o, 1);
  assert.deepEqual(o, { quality: 'custom', gfx: { shadow: 1024 } });
});
test('tries again until the browser gives out 3D graphics, and gives up at last', async () => {
  const no = () => {
      throw new Error('no');
    },
    quick = { sleep: async () => {} };
  let told = 0;
  assert.equal(
    await persist(
      (n) => (n < 5 ? no() : 'yes'),
      () => told++,
      quick,
    ),
    'yes',
  );
  assert.equal(told, 5);
  await assert.rejects(persist(no, () => {}, { ...quick, most: 3 }));
});
test('the report says what is needed', () =>
  assert.match(
    report({ when: 'now', card: 'RTX', set: 'medium', before: 'low', busy: ['terrain'] }),
    /RTX · set medium, before low · building terrain/,
  ));
