// node --test test/flight.test.js

import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { coefficientsAt, surfaceForce } from '#flight/Aerodynamics.ts';
import { AtmosphericModel } from '#flight/AtmosphericModel.ts';
import { attach, fromGame } from '#flight/adapter.ts';
import { SHIP } from '#flight/config.ts';
import { fromKeys } from '#flight/FlightController.ts';
import { FlightDynamics, type FlightOptions, STEP } from '#flight/FlightDynamics.ts';
import { gravityOf } from '#flight/GravitySystem.ts';
import { add, cross, dot, len, mul, qlook, rotate, sub, unit } from '#flight/math.ts';
import type { BodyInput, PilotInput, Vec3 } from '#flight/types.ts';
import { SOL } from '#world/bodies.ts';

type Def = (typeof SOL)[number] & { gravity: number };
const def = (n: string): Def => {
  const d = SOL.find((d): d is Def => d.name === n && d.gravity !== undefined);
  assert.ok(d, n);
  return d;
};
const EARTH = def('Earth'),
  MOON = def('Moon');
const body = (d: typeof EARTH, over: Partial<BodyInput> = {}) => ({
  name: d.name,
  mu: d.gravity * d.R ** 2,
  R: d.R,
  pos: [0, 0, 0] as Vec3,
  def: d,
  omega: [0, 0, 0] as Vec3,
  ...over,
});
const UP: Vec3 = [1, 0, 0],
  NORTH: Vec3 = [0, 1, 0],
  EAST: Vec3 = [0, 0, 1];
const flatGround = (R: number) => (p: Vec3) => ({ r: R, n: unit(p), liquid: false });
/** A ship over longitude 0 on the equator, nose to `nose`, h m above the ground. */
interface MakeOptions extends Pick<FlightOptions, 'config' | 'q' | 'w' | 'fuel'> {
  d?: typeof EARTH;
  h?: number;
  v?: Vec3;
  nose?: Vec3;
  ground?: boolean;
}
function make({ d = EARTH, h = 3000, v = [0, 0, 0], nose = EAST, q, ground = true, fuel, ...rest }: MakeOptions = {}) {
  return new FlightDynamics({
    body: body(d),
    ground: ground ? flatGround(d.R) : null,
    p: [d.R + h, 0, 0],
    v,
    q: q ?? qlook(nose, UP),
    fuel,
    ...rest,
  });
}
type Input = PilotInput | ((f: FlightDynamics, t: number) => PilotInput);
const run = (f: FlightDynamics, seconds: number, input: Input = {}, each?: (f: FlightDynamics, t: number) => void) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    f.step(typeof input === 'function' ? input(f, i * STEP) : input);
    each?.(f, i * STEP);
  }
  return f;
};
const alt = (f: FlightDynamics) => len(f.p) - f.body.R,
  vs = (f: FlightDynamics) => dot(f.v, unit(f.p)),
  fwd = (f: FlightDynamics) => rotate([0, 0, 1], f.q),
  upOf = (f: FlightDynamics) => rotate([0, 1, 0], f.q);
const pitchDeg = (f: FlightDynamics) => (Math.asin(dot(fwd(f), unit(f.p))) * 180) / Math.PI;

test('gravity is mu/r^2 towards the centre, not along a global axis', () => {
  const b = body(EARTH);
  const places: Vec3[] = [
    [EARTH.R, 0, 0],
    [0, -2 * EARTH.R, 0],
    [0, 0, 3 * EARTH.R],
  ];
  for (const p of places) {
    const g = gravityOf([b], p),
      r = len(p);
    assert.ok(Math.abs(len(g) - b.mu / r ** 2) < 1e-9);
    assert.ok(dot(unit(g), unit(p)) < -0.999999);
  }
});

test('free fall in vacuum: no drag, no lift, falls at g', () => {
  const f = make({ d: MOON, h: 5000, v: [0, 0, 100] });
  run(f, 10);
  assert.ok(Math.abs(vs(f) + MOON.gravity * 10) < 0.3, `vs ${vs(f)}`);
  assert.equal(len(f.forces.lift), 0);
  assert.equal(len(f.forces.drag), 0);
});

test('a circular orbit stays circular', () => {
  const h = 400e3,
    v = Math.sqrt((EARTH.gravity * EARTH.R ** 2) / (EARTH.R + h)),
    period = (2 * Math.PI * (EARTH.R + h)) / v;
  const f = make({ h, v: [0, 0, v] });
  let lo = Infinity,
    hi = -Infinity;
  run(f, period, {}, (s) => {
    const a = alt(s);
    lo = Math.min(lo, a);
    hi = Math.max(hi, a);
  });
  console.log(
    `orbit: v=${v.toFixed(0)} m/s period=${(period / 60).toFixed(1)} min altitude ${(lo / 1000).toFixed(2)}..${(hi / 1000).toFixed(2)} km`,
  );
  assert.ok(hi - lo < 4000, `spread ${hi - lo}`);
  assert.ok(Math.abs(len(f.v) - v) < 5);
});

test('keys never move the ship directly: full pitch in vacuum leaves the path alone at the first instant', () => {
  const a = make({ d: MOON, h: 20000, v: [0, 0, 1500] }),
    b = make({ d: MOON, h: 20000, v: [0, 0, 1500] });
  run(a, STEP);
  run(b, STEP, { pitch: 1, yaw: 1, roll: 1 });
  assert.ok(len(sub(a.p, b.p)) < 0.01 && len(sub(a.v, b.v)) < 0.05);
  run(b, 6, { yaw: 1 });
  assert.ok(Math.abs(b.v[2] - 1500) < 40, 'velocity does not follow the nose');
  assert.ok(Math.acos(dot(fwd(b), unit(b.v))) > 0.2, 'the nose turned away from the path');
});

test('engines off: no instant stop, momentum is kept in space', () => {
  const f = make({ d: MOON, h: 100e3, v: [0, 0, 2000] });
  run(f, 2, { brake: true, flightAssist: false });
  assert.ok(f.v[2] > 1900);
});

test('torque is r cross F about the centre of mass', () => {
  const f = make({ d: MOON, h: 10000 });
  f.clearForces();
  f.applyForce([0, 1000, 0], add(SHIP.com, [0, 0, 10]));
  assert.ok(Math.abs(f.torque[0] + 10000) < 1e-6 && Math.abs(f.torque[1]) < 1e-9 && Math.abs(f.torque[2]) < 1e-9);
});

test('the same result at 30, 60 and 144 frames per second', () => {
  const at = (fps: number) => {
    const f = make({ h: 2000, v: [0, 0, 150] });
    for (let i = 0; i < 3 * fps; i++) f.advance(1 / fps, { pitch: 0.3, throttle: 1 });
    return f;
  };
  const a = at(30),
    b = at(60),
    c = at(144);
  assert.ok(len(sub(a.p, b.p)) < 2 && len(sub(a.p, c.p)) < 2, `${len(sub(a.p, b.p))} ${len(sub(a.p, c.p))}`);
  const r = c.render();
  assert.ok(len(sub(r.p, c.p)) <= len(c.v) * STEP + 1e-6);
});

test('atmosphere: properties, wind, turbulence and vacuum', () => {
  const air = new AtmosphericModel(EARTH);
  const s = air.sample([EARTH.R, 0, 0], 0);
  assert.ok(Math.abs(s.rho - 1.225) < 0.02 && Math.abs(s.sound - 340) < 3 && s.P > 1e5 && s.T > 280);
  const w = air.sample([EARTH.R + 10, 0, 0], 0, { wind: [0, 0, 20] });
  assert.ok(Math.abs(w.velocity[2] - 20) < 0.5);
  const t = air.sample([EARTH.R + 100, 0, 0], 3, { wind: [0, 0, 20], turbulence: 1 });
  assert.ok(len(sub(t.velocity, w.velocity)) > 0.05 && len(sub(t.velocity, w.velocity)) < 12);
  assert.equal(air.sample([EARTH.R + 300e3, 0, 0], 0).rho, 0);
  assert.equal(new AtmosphericModel(MOON).sample([MOON.R, 0, 0], 0).rho, 0);
});

test('lift is perpendicular to the flow, zero at rest and in vacuum, and banks with the ship', () => {
  const wing = SHIP.surfaces.find((s) => s.id === 'wingL');
  assert.ok(wing);
  const rest = surfaceForce(wing, [0, 0, 0], { rho: 1.2, sound: 340 }, 0);
  assert.equal(len(rest.lift), 0);
  assert.equal(len(rest.drag), 0);
  assert.equal(len(surfaceForce(wing, [0, -10, 100], { rho: 0, sound: 340 }, 0).lift), 0);
  const v: Vec3 = [0, -10, 100],
    f = surfaceForce(wing, v, { rho: 1.2, sound: 340 }, 0);
  assert.ok(Math.abs(dot(unit(f.lift), unit(v))) < 1e-9 && f.lift[1] > 0 && dot(f.drag, v) < 0);
  const bank = qlook(EAST, add(mul(UP, Math.cos(0.7)), mul(NORTH, Math.sin(0.7))));
  const s = make({ h: 3000, v: [0, 0, 180], q: bank });
  run(s, STEP);
  assert.ok(Math.abs(dot(unit(s.forces.lift), upOf(s))) > 0.95);
});

test('stall comes from the angle of attack: lift falls, drag rises; Mach curves are continuous', () => {
  const wing = SHIP.surfaces.find((s) => s.id === 'wingL');
  assert.ok(wing);
  const at = (deg: number, M = 0.2) => coefficientsAt(wing, (deg * Math.PI) / 180, M);
  assert.ok(at(wing.stall - 2).cl > at(wing.stall + 12).cl);
  assert.ok(at(wing.stall + 12).cd > 2.5 * at(wing.stall - 8).cd);
  assert.ok(at(wing.stall + 12).stalled > 0.9 && at(5).stalled < 0.05);
  let last = at(5, 0);
  for (let M = 0.01; M < 12; M += 0.01) {
    const c = at(5, M);
    assert.ok(Math.abs(c.cl - last.cl) < 0.03 && Math.abs(c.cd - last.cd) < 0.01, `jump at Mach ${M}`);
    last = c;
  }
  assert.ok(at(3, 1.1).cd > 1.5 * at(3, 0.5).cd, 'wave drag');
});

test('parked: settles on its wheels and does not creep', () => {
  const f = make({ h: SHIP.gearHeight + 0.05 });
  run(f, 6, { brake: true });
  console.log(
    `parked: origin height ${alt(f).toFixed(2)} m, speed ${len(f.v).toFixed(4)} m/s, pitch ${pitchDeg(f).toFixed(2)} deg`,
  );
  assert.ok(
    f.onGround &&
      len(f.v) < 0.05 &&
      Math.abs(pitchDeg(f)) < 2 &&
      alt(f) > SHIP.gearHeight - 0.6 &&
      alt(f) < SHIP.gearHeight + 0.05,
  );
  const at: Vec3 = [...f.p];
  run(f, 20, { brake: true });
  assert.ok(len(sub(f.p, at)) < 0.3);
});

test('runway takeoff comes out of the forces', () => {
  const f = make({ h: SHIP.gearHeight - 0.2 });
  run(f, 2, { brake: true });
  const start: Vec3 = [...f.p];
  const lift: { off?: { t: number; v: number; run: number } } = {};
  run(
    f,
    40,
    (s) => ({ throttle: 1, flaps: 1, pitch: len(s.v) > 90 && pitchDeg(s) < 14 ? 0.8 : 0 }),
    (s, t) => {
      if (!lift.off && !s.onGround && alt(s) > SHIP.gearHeight + 1.5)
        lift.off = { t, v: len(s.v), run: len(sub(s.p, start)) };
    },
  );
  const off = lift.off;
  console.log(
    `takeoff: ${off ? `${off.t.toFixed(1)} s, ${off.v.toFixed(0)} m/s, ${off.run.toFixed(0)} m run` : 'none'}; after 40 s: ${alt(f).toFixed(0)} m, ${len(f.v).toFixed(0)} m/s`,
  );
  assert.ok(off && off.v > 60 && off.v < 200 && off.run < 2500 && alt(f) > 100);
});

test('no takeoff with engines off or without the wings biting', () => {
  const f = make({ h: SHIP.gearHeight - 0.2 });
  run(f, 10, { pitch: 1 });
  assert.ok(f.onGround && alt(f) < SHIP.gearHeight + 0.2);
});

test('VTOL: rises from the ground, holds a hover through the thrusters, burns fuel', () => {
  const f = make({ h: SHIP.gearHeight - 0.2 });
  run(f, 2, { brake: true });
  const fuel = f.fuel;
  run(f, 6, { lift: 1, hover: true });
  assert.ok(alt(f) > 15, `climbed to ${alt(f)}`);
  run(f, 8, { hover: true });
  const h0 = alt(f);
  run(f, 10, { hover: true });
  console.log(
    `hover: at ${h0.toFixed(1)} m, drift after 10 s ${(alt(f) - h0).toFixed(2)} m, vs ${vs(f).toFixed(3)} m/s, side ${len(sub(f.v, mul(unit(f.p), vs(f)))).toFixed(3)} m/s, lift throttle ${f.engine('liftFL')!.throttle.toFixed(2)}/${f.engine('liftRL')!.throttle.toFixed(2)}, fuel ${((fuel - f.fuel) / 20).toFixed(1)} kg/s`,
  );
  assert.ok(Math.abs(alt(f) - h0) < 1.5 && Math.abs(vs(f)) < 0.3 && Math.abs(pitchDeg(f)) < 3 && f.fuel < fuel - 100);
  assert.ok(f.engine('liftFL')!.throttle > 0.4);
});

test('VTOL: comes down gently with C held, and a hard fall is reported as a crash', () => {
  const f = make({ h: 120 });
  run(f, 6, { hover: true });
  let touch = 0;
  run(f, 60, { hover: true, lift: -1 }, (s) => {
    for (const e of s.events.splice(0)) {
      assert.notEqual(e.type, 'crash');
      touch = Math.max(touch, e.speed);
    }
  });
  console.log(`vertical landing: hardest touch ${touch.toFixed(1)} m/s`);
  assert.ok(f.onGround && touch < 4 && len(f.v) < 0.5);
  const g = make({ h: 300 });
  run(g, 12);
  assert.ok(g.events.some((e) => e.type === 'crash'));
});

test('brake on a fast ship slows it over time, never at once', () => {
  const f = make({ h: 2000, v: [0, 0, 250] });
  run(f, STEP, { brake: true });
  assert.ok(len(f.v) > 249);
  run(f, 5, { brake: true });
  assert.ok(len(f.v) < 235 && len(f.v) > 60, `${len(f.v)}`);
});

test('the keys of the game drive actuators', () => {
  const keys =
      (...on: string[]) =>
      (...c: string[]) =>
        c.some((k) => on.includes(k)) ? 1 : 0,
    memo = {};
  const i = fromKeys(keys('KeyW', 'Space', 'KeyA'), new Set(), { sx: 0.5, sy: 0.5 }, memo, 0);
  assert.ok(i.throttleRate === 1 && i.lift === 1 && i.hover && i.pitch === -0.5 && i.yaw === 0.5 && i.roll > 0);
  assert.equal(fromKeys(keys(), new Set(), { sx: 0, sy: 0 }, memo, 200).hover, false);
});

test('VTOL obeys thrust to weight and fuel', () => {
  const weak = structuredClone(SHIP);
  for (const e of weak.engines) if (e.group === 'lift') e.maxThrust *= 0.4;
  const a = make({ h: SHIP.gearHeight - 0.2, config: weak });
  run(a, 8, { lift: 1, hover: true });
  assert.ok(alt(a) < SHIP.gearHeight + 0.2);
  const b = make({ h: 500, fuel: 0 });
  run(b, 3, { lift: 1, hover: true });
  assert.ok(vs(b) < -25);
});

test('engines spool up, and horizontal engines push nothing upwards', () => {
  const f = make({ d: MOON, h: 50000 });
  run(f, 0.1, { throttle: 1 });
  assert.ok(f.engine('mainC')!.throttle > 0 && f.engine('mainC')!.throttle < 0.6);
  run(f, 0.8, { throttle: 1, gimbal: false, rcs: false });
  assert.ok(len(f.forces.thrust) > 1.1e6);
  assert.ok(Math.abs(dot(unit(f.forces.thrust), upOf(f))) < 1e-2);
});

test('stall in flight: held nose up it stalls, released it recovers', () => {
  const f = make({ h: 4000, v: [0, 0, 130] });
  let worst = 0,
    stalled = 0;
  run(f, 8, { pitch: 1, assist: false, throttle: 0 }, (s) => {
    worst = Math.max(worst, s.aoa);
    stalled = Math.max(stalled, s.stall);
  });
  const low = len(f.v);
  run(f, 15, { throttle: 1, flightAssist: true });
  console.log(
    `stall: max AoA ${((worst * 180) / Math.PI).toFixed(0)} deg, stall ${stalled.toFixed(2)}, speed ${low.toFixed(0)} m/s; recovered AoA ${((f.aoa * 180) / Math.PI).toFixed(1)} deg at ${len(f.v).toFixed(0)} m/s`,
  );
  assert.ok(stalled > 0.7 && f.stall < 0.1 && Math.abs(f.aoa) < 0.25 && len(f.v) > 80);
});

test('control authority follows dynamic pressure; in vacuum only jets turn the ship', () => {
  const rate = (o: MakeOptions, input: PilotInput) => {
    const f = make(o);
    run(f, 1, input);
    return Math.abs(f.w[0]);
  };
  const noRcs = { pitch: 1, flightAssist: false, rcs: false, gimbal: false };
  assert.ok(rate({ d: MOON, h: 50000, v: [0, 0, 200] }, noRcs) < 1e-4, 'surfaces do nothing in vacuum');
  assert.ok(rate({ h: 3000, v: [0, 0, 200] }, noRcs) > 5 * rate({ h: 3000, v: [0, 0, 40] }, noRcs));
  assert.ok(rate({ d: MOON, h: 50000 }, { pitch: 1, flightAssist: false }) > 0.02, 'RCS works in vacuum');
});

test('flight assist stops rotation using only what the actuators can do', () => {
  const f = make({ d: MOON, h: 50000, w: [0, 0.3, 0] });
  run(f, STEP, { flightAssist: true });
  for (const e of f.engines) assert.ok(e.command >= 0 && e.command <= 1);
  run(f, 30, { flightAssist: true });
  assert.ok(len(f.w) < 0.01);
});

test('atmosphere to space is one smooth model', () => {
  const f = make({ h: 90e3, v: [500, 0, 2500] });
  let last: number | null = null;
  run(f, 90, {}, (s) => {
    const d = len(s.forces.drag);
    if (last !== null) assert.ok(Math.abs(d - last) < 3000, `drag jumps ${d - last}`);
    last = d;
  });
});

test('telemetry and hull temperature', () => {
  const f = make({ h: 45000, v: [0, 0, 3000] });
  run(f, 30);
  const t = f.telemetry();
  for (const k of [
    'mass',
    'groundSpeed',
    'airSpeed',
    'verticalSpeed',
    'altitude',
    'density',
    'mach',
    'aoa',
    'sideslip',
    'lift',
    'drag',
    'weight',
    'thrust',
    'twr',
    'q',
    'g',
    'angularSpeed',
    'hullT',
  ] as const)
    assert.ok(Number.isFinite(t[k]), k);
  assert.ok(t.mach > 7 && t.hullT > 400 && t.regime === 'hypersonic' && t.drag > 1e4);
});

test('suspend and resume hand the state across the fictional drive', () => {
  const f = make({ h: 400e3, v: [0, 0, 7600] });
  run(f, 1, { throttle: 1 });
  const s = f.suspend();
  assert.ok(s.fuel > 0 && f.suspended);
  f.step({ throttle: 1 });
  assert.deepEqual(f.p, s.p);
  f.resume({ p: [0, EARTH.R * 3, 0], v: [0, 0, 0] });
  assert.equal(len(f.w), 0);
  assert.equal(f.engine('mainC')!.throttle, 0);
  assert.equal(f.fuel, s.fuel);
});

test('adapter: the game keeps its own objects and gets doubles back', () => {
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z),
    earth = { name: 'Earth', pos: V(1e11, 0, 0), R: EARTH.R, gravity: EARTH.gravity, def: EARTH };
  const ship = { pos: V(1e11 + EARTH.R + 5000, 0, 0), vel: V(0, 0, 100), q: new Quaternion(0, 0, 0, 1) };
  const link = attach(ship);
  link.update(1 / 60, {}, fromGame(earth, { turns: true }), { centre: earth.pos });
  assert.ok(ship.pos.z > 1 && ship.pos.z < 2, `${ship.pos.z}`);
  ship.pos.x += 1000;
  link.update(1 / 60, {}, fromGame(earth, { turns: true }), { centre: earth.pos });
  assert.ok(Math.abs(link.flight!.p[0] - (EARTH.R + 6000)) < 5, 'an outside teleport is taken over');
});

test('each control turns the ship the way it says', () => {
  const after = (input: PilotInput) => {
    const f = make({ h: 3000, v: [0, 0, 180] });
    run(f, 0.5, { rcs: false, gimbal: false, ...input });
    return f;
  };
  for (const assist of [true, false]) {
    assert.ok(after({ pitch: 1, flightAssist: assist }).w[0] < -0.05, 'nose up');
    assert.ok(after({ yaw: 1, flightAssist: assist }).w[1] > 0.02, 'nose right');
    assert.ok(after({ roll: 1, flightAssist: assist }).w[2] > 0.1, 'roll left');
  }
});

test('the turning frame matches what main.js freeFall counts', () => {
  const w = 7.2921159e-5,
    f = make({ h: 400e3, v: [0, 0, 7000] });
  f.body.omega = [0, -w, 0];
  const p = f.p,
    v = f.v,
    a = gravityOf([f.body], p, v);
  const fict = sub(a, gravityOf([body(EARTH)], p));
  const want: Vec3 = [2 * w * v[2] + w * w * p[0], 0, -2 * w * v[0] + w * w * p[2]];
  assert.ok(len(sub(fict, want)) < 1e-9, `${fict} vs ${want}`);
});

test('the limiter (safety on) keeps the wing below the stall with the stick held back', () => {
  const f = make({ h: 4000, v: [0, 0, 180] });
  let worst = 0;
  run(f, 8, { pitch: 1, throttle: 1, limiter: true }, (s) => {
    worst = Math.max(worst, s.aoa);
  });
  console.log(`limiter: max AoA ${(worst * 57.3).toFixed(1)} deg`);
  assert.ok(worst < 0.4, `${worst}`);
});

test('full power keeps the nose steady: the nozzles take out the off-centre thrust', () => {
  const f = make({ d: MOON, h: 50000 }),
    before = fwd(f);
  run(f, 3, { throttle: 1 });
  assert.ok(dot(fwd(f), before) > Math.cos((3 * Math.PI) / 180));
});

const water = (R: number) => (p: Vec3) => ({ r: R, n: unit(p), liquid: true });
const drops: [string, MakeOptions & { h: number }][] = [
  ['dropped', { h: 6 }],
  ['splashing down at 80 m/s', { h: 5, v: [-4, 0, 80] }],
];
for (const [name, start] of drops) {
  test(`floats on water: ${name}`, () => {
    const f = make({ h: start.h, v: start.v ?? [0, 0, 0] });
    f.ground = water(EARTH.R);
    let low = 1e9;
    run(f, 60, { throttle: 0, gear: true, flightAssist: true }, (s) => {
      low = Math.min(low, alt(s));
    });
    assert.ok(alt(f) > 0.5 && alt(f) < 2.5, `rides at ${alt(f)} m`);
    assert.ok(low > -0.5, `dipped to ${low} m`);
    assert.ok(len(f.v) < 0.5 && f.onGround, `speed ${len(f.v)}`);
    assert.ok(dot(upOf(f), unit(f.p)) > Math.cos((6 * Math.PI) / 180));
  });
}

test('the autoland looks for flat ground for a while, then comes down anyway', async () => {
  const { slideWay } = await import('#flight/pilot.ts');
  const up: Vec3 = [1, 0, 0],
    steep = unit([1, 0.8, 0]);
  assert.ok(slideWay(steep, up, 0), 'slides at first');
  assert.equal(slideWay(steep, up, 7), null, 'gives up');
  assert.equal(slideWay(up, up, 0), null, 'flat ground needs no sliding');
});
