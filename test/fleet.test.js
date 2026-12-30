import test from 'node:test';
import assert from 'node:assert/strict';
import { FLEET, shipOf } from '../src/ship/fleet.js';
import { SHIP, configOf } from '../src/flight/config.js';
import { DIM } from '../src/ship/shipLayout.js';
import { SOL } from '../src/world/bodies.js';
import { FlightDynamics, STEP } from '../src/flight/FlightDynamics.js';
import { qlook, len, unit } from '../src/flight/math.js';

const EARTH = SOL.find((d) => d.name === 'Earth');
const fly = (id, h, v = [0, 0, 0]) => new FlightDynamics({ config: configOf(shipOf(id)), thermal: false, body: { name: 'Earth', mu: EARTH.gravity * EARTH.R ** 2, R: EARTH.R, def: EARTH }, ground: (p) => ({ r: EARTH.R, n: unit(p), liquid: false }), p: [EARTH.R + h, 0, 0], v, q: qlook([0, 0, 1], [1, 0, 0]) });
const run = (f, s, input) => { for (let i = 0; i < Math.round(s / STEP); i++) f.step(input); return f; };

test('an unknown ship gives the Atlas, and the Atlas flies exactly as before', () => { assert.equal(shipOf('nothing').id, 'atlas'); assert.equal(configOf(shipOf('atlas')), SHIP); });
test('every ship stands on its gear at the same height', () => { for (const f of FLEET) for (const w of f.wheels) assert.equal(w.at[1], -DIM.gear, f.id); });
test('the racer gains speed faster than the hauler', () => {
  const [w, m] = ['wasp', 'mule'].map((id) => len(run(fly(id, 5000, [0, 0, 200]), 5, { throttle: 1 }).v)); assert.ok(w > m * 1.3, `${w} ${m}`);
});
test('every ship can hover', () => {
  for (const f of FLEET) { const s = run(fly(f.id, 300), 15, { hover: true, lift: 0, gear: true }); assert.ok(Math.abs(len(s.p) - EARTH.R - 300) < 15 && len(s.v) < 1.5, `${f.id} ${len(s.p) - EARTH.R} ${len(s.v)}`); }
});
