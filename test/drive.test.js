import test from 'node:test';
import assert from 'node:assert/strict';
import { fastDrive, spaceLine } from '../src/flight/drive.ts';

const earth = { R: 6371000, def: { atmo: { top: 100 } } }, moon = { R: 1737400, def: {} };

test('the space line is the top of the air, or 2% of the radius if that is higher', () => {
  assert.equal(spaceLine(earth), 6371000 * 0.02);
  assert.equal(spaceLine(moon), 1737400 * 0.02);
});
test('near the ground the ship flies by forces', () => {
  assert.equal(fastDrive({ body: earth, h: 2000, alt: 2000, boost: false, off: false }), false);
  assert.equal(fastDrive({ body: earth, h: 100, alt: 100, boost: true, off: false }), false);
});
test('above the space line the fast drive takes over, unless the engines are off (orbits)', () => {
  assert.equal(fastDrive({ body: earth, h: 200000, alt: 200000, boost: false, off: false }), true);
  assert.equal(fastDrive({ body: earth, h: 200000, alt: 200000, boost: false, off: true }), false);
});
test('boost leaves a planet fast from 500 m up', () => {
  assert.equal(fastDrive({ body: earth, h: 900, alt: 900, boost: true, off: false }), true);
});

test('the main engines push hard, as the player is used to', async () => {
  const { SHIP } = await import('../src/flight/config.ts');
  const thrust = SHIP.engines.filter((e) => e.group === 'main').reduce((a, e) => a + e.maxThrust, 0);
  assert.ok(thrust / (SHIP.dryMass + SHIP.fuelMass) > 65, 'at least 65 m/s² with full tanks');
});
