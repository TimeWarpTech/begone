import assert from 'node:assert/strict';
import test from 'node:test';
import { configOf, SHIP } from '#flight/config.ts';
import { FlightDynamics, STEP } from '#flight/FlightDynamics.ts';
import { len, qlook, unit } from '#flight/math.ts';
import type { PilotInput, Vec3 } from '#flight/types.ts';
import { FLEET, shipOf } from '#ship/fleet.ts';
import { DIM } from '#ship/shipLayout.ts';
import { SOL } from '#world/bodies.ts';

type Def = (typeof SOL)[number] & { gravity: number };
const EARTH = SOL.find((d): d is Def => d.name === 'Earth' && d.gravity !== undefined)!;
const fly = (id: string, h: number, v: Vec3 = [0, 0, 0]) =>
  new FlightDynamics({
    config: configOf(shipOf(id)),
    thermal: false,
    body: { name: 'Earth', mu: EARTH.gravity * EARTH.R ** 2, R: EARTH.R, def: EARTH },
    ground: (p) => ({ r: EARTH.R, n: unit(p), liquid: false }),
    p: [EARTH.R + h, 0, 0],
    v,
    q: qlook([0, 0, 1], [1, 0, 0]),
  });
const run = (f: FlightDynamics, s: number, input: PilotInput) => {
  for (let i = 0; i < Math.round(s / STEP); i++) f.step(input);
  return f;
};

test('an unknown ship gives the Atlas, and the Atlas flies exactly as before', () => {
  assert.equal(shipOf('nothing').id, 'atlas');
  assert.equal(configOf(shipOf('atlas')), SHIP);
});
test('every ship stands on its gear at the same height', () => {
  for (const f of FLEET) for (const w of f.wheels) assert.equal(w.at[1], -DIM.gear, f.id);
});
test('the racer gains speed faster than the hauler', () => {
  const [w, m] = ['wasp', 'mule'].map((id) => len(run(fly(id, 5000, [0, 0, 200]), 5, { throttle: 1 }).v));
  assert.ok(w > m * 1.3, `${w} ${m}`);
});
test('every ship can hover', () => {
  for (const f of FLEET) {
    const s = run(fly(f.id, 300), 15, { hover: true, lift: 0, gear: true });
    assert.ok(Math.abs(len(s.p) - EARTH.R - 300) < 15 && len(s.v) < 1.5, `${f.id} ${len(s.p) - EARTH.R} ${len(s.v)}`);
  }
});
