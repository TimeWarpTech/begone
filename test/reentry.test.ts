// node --test test/reentry.test.js

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adaptExposure,
  airAt,
  atmosphereVelocity,
  dragAccel,
  dynamicPressure,
  exposure,
  flowBasis,
  flowState,
  heatFlux,
  localFlux,
  occlusion,
  planetAir,
  proxySpheres,
  shipPatches,
  shipProxy,
  shockField,
  shockShape,
  ThermalHull,
  Trail,
} from '#ship/reentry.ts';
import type { AirConfig, ShockField, Vec3 } from '#ship/types.ts';
import { SOL } from '#world/bodies.ts';

const world = (n: string) => planetAir(SOL.find((d) => d.name === n)!)!;
const EARTH = world('Earth'),
  MARS = world('Mars'),
  VENUS = world('Venus'),
  JUPITER = world('Jupiter');
const east = (v: Vec3) => ({ h: 0, velocity: v, atmosphereVelocity: [0, 0, 0] });
const entry = (cfg: AirConfig, h: number, speed: number, o: Partial<Parameters<typeof flowState>[1]> = {}) =>
  flowState(cfg, { h, velocity: [speed, 0, 0], ...o });

test('every world with air gets a full configuration', () => {
  for (const d of SOL.filter((d) => d.air)) {
    const c = planetAir(d)!,
      a = airAt(c, 0);
    for (const k of ['R', 'gravity', 'top', 'rho0', 'scaleHeight', 'rotation', 'heatK', 'gamma', 'molar'] as const)
      assert.ok(Number.isFinite(c[k]), `${d.name} ${k}`);
    assert.ok(a.rho > 0 && a.T > 0 && a.P > 0 && a.sound > 50, d.name);
    for (const k of ['core', 'shock', 'plasma', 'outer', 'wake'] as const)
      assert.equal(c.palette[k].length, 3, `${d.name} ${k}`);
  }
  assert.equal(planetAir(SOL.find((d) => d.name === 'Moon')!), null);
});

test('density is continuous and ends at zero above the air', () => {
  for (const c of [
    EARTH,
    MARS,
    VENUS,
    JUPITER,
    planetAir(SOL.find((d) => d.name === 'Earth')!, { model: 'exponential' })!,
  ]) {
    let last = airAt(c, 0).rho;
    for (let h = 500; h <= c.top * 1.2; h += 500) {
      const r = airAt(c, h).rho;
      assert.ok(r <= last * 1.02, `${c.name} rises at ${h}`);
      assert.ok(r >= last * 0.7 - 1e-6, `${c.name} jumps at ${h}`);
      last = r;
    }
    assert.equal(airAt(c, c.top * 1.2).rho, 0);
  }
});

test('layered profile is interpolated between the layers', () => {
  const c = planetAir(SOL.find((d) => d.name === 'Mars')!, {
    model: 'layers',
    layers: [
      [0, 0.02],
      [20000, 0.002],
      [80000, 1e-6],
    ],
  })!;
  assert.ok(Math.abs(airAt(c, 10000).rho - Math.sqrt(0.02 * 0.002)) < 1e-6);
});

test('speed of sound follows gas and temperature', () => {
  assert.ok(Math.abs(airAt(EARTH, 0).sound - 340) < 3);
  assert.ok(Math.abs(airAt(MARS, 0).sound - 240) < 12);
  assert.ok(airAt(JUPITER, 0).sound > 800);
});

test('atmosphere velocity: co-rotating frame is wind only, inertial adds the turn', () => {
  const up: Vec3 = [1, 0, 0],
    g = atmosphereVelocity(EARTH, up, 0, { localWind: [0, 0, 10] });
  assert.deepEqual(g.map(Math.round), [0, 0, 10]);
  const i = atmosphereVelocity(EARTH, up, 0, { frame: 'inertial' });
  assert.ok(Math.abs(i[2] - 7.2921159e-5 * EARTH.R) < 1); // eastward (+z at longitude 0)
  assert.ok(atmosphereVelocity(VENUS, up, 65000)[2] < -50); // the whole air races round, westward
});

test('relative velocity drives the flow', () => {
  const f = flowState(EARTH, { h: 50000, velocity: [1000, 0, 0], atmosphereVelocity: [1000, 0, 0] });
  assert.equal(f.speed, 0);
  assert.equal(f.intensity, 0);
  assert.equal(f.heat, 0);
  const g = flowState(EARTH, { h: 50000, velocity: [0, 0, 100], atmosphereVelocity: [-100, 0, 0] });
  assert.ok(Math.abs(g.speed - Math.hypot(100, 100)) < 1e-9);
  assert.ok(Math.abs(g.dir[0] - Math.SQRT1_2) < 1e-9);
});

test('heat flux and dynamic pressure follow their formulas', () => {
  assert.equal(heatFlux(2, 0.04, 1, 10), 2 * Math.sqrt(0.04) * 1000);
  assert.equal(dynamicPressure(2, 10), 100);
});

test('no plasma from altitude alone, none in vacuum, none when slow', () => {
  assert.equal(entry(EARTH, 65000, 0).intensity, 0);
  assert.equal(entry(EARTH, 65000, 900).intensity, 0);
  assert.equal(entry(EARTH, 400000, 7800).intensity, 0);
  assert.equal(entry(EARTH, 65000, 900).excitation, 0);
  assert.ok(entry(EARTH, 65000, 7500).intensity > 0.6);
});

test('plasma can weaken in denser air once the speed is lost', () => {
  const high = entry(EARTH, 70000, 7500),
    low = entry(EARTH, 35000, 2500);
  assert.ok(low.rho > high.rho * 10);
  assert.ok(low.intensity < high.intensity * 0.2);
});

test('intensity is continuous in speed', () => {
  let last = 0;
  for (let v = 0; v <= 12000; v += 50) {
    const i = entry(EARTH, 60000, v).intensity;
    assert.ok(Math.abs(i - last) < 0.08, `jump at ${v}`);
    last = i;
  }
});

test('ionisation is apart from heat flux and depends on the gas', () => {
  assert.ok(entry(MARS, 40000, 5500).dissociation > entry(EARTH, 65000, 5500).dissociation);
  assert.ok(entry(JUPITER, 100000, 8000).ionisation < entry(EARTH, 65000, 8000).ionisation);
  assert.notDeepEqual(MARS.palette.plasma, EARTH.palette.plasma);
  assert.notDeepEqual(VENUS.palette.plasma, MARS.palette.plasma);
  assert.notDeepEqual(JUPITER.palette.plasma, EARTH.palette.plasma);
});

test('exposure is the windward cosine', () => {
  assert.equal(exposure([0, 0, 1], [0, 0, 1]), 1);
  assert.equal(exposure([0, 0, -1], [0, 0, 1]), 0);
  assert.equal(exposure([1, 0, 0], [0, 0, 1]), 0);
});

test('bow shock stands off, and closes in and sharpens with Mach and real gas', () => {
  const a = shockShape(1.2, 6, 1.4, 0),
    b = shockShape(1.2, 25, 1.4, 0),
    c = shockShape(1.2, 25, 1.4, 1);
  assert.ok(a.standoff > b.standoff && b.standoff > c.standoff && c.standoff > 0);
  assert.ok(a.angle > b.angle);
  assert.ok(a.radius > b.radius);
});

test('occlusion and curvature: the hot zone follows the flow', () => {
  const proxy = shipProxy(),
    patches = shipPatches(),
    by = (dir: Vec3) => patches.map((p) => localFlux(1e6, p, dir, occlusion(proxy, p, dir), 1.2));
  const hottest = (dir: Vec3) => {
    const q = by(dir),
      i = q.indexOf(Math.max(...q));
    return patches[i].p;
  };
  assert.ok(hottest([0, 0, 1])[2] > 14, 'nose first');
  assert.ok(hottest([0, 0, -1])[2] < -9, 'tail first');
  assert.ok(hottest([1, 0, 0])[0] > 1, 'right side first');
  // The left flank hides behind the fuselage when the right side leads.
  const left = patches.findIndex((p) => p.p[0] < -2 && p.p[2] > 0 && p.p[2] < 8 && p.n[0] > -0.5);
  if (left >= 0) assert.ok(by([1, 0, 0])[left] < 1e5);
});

test('hull: heats, keeps its heat, cools by radiation, ablates only when coated', () => {
  const patches = shipPatches(),
    hull = new ThermalHull(patches, shipProxy());
  const hot = { heat: 9e5, dir: [0, 0, 1], airT: 250, rho: 2e-4, speed: 7500 };
  let lost = 0;
  for (let i = 0; i < 600; i++) lost += hull.step(0.1, hot).ablated;
  const peak = Math.max(...hull.T);
  assert.ok(peak > 1500 && peak < 3000, `${peak}`);
  assert.ok(lost > 0, 'nose coating ablates');
  const cold = { heat: 0, dir: [0, 0, 1], airT: 250, rho: 0, speed: 0 };
  hull.step(1, cold);
  assert.ok(Math.max(...hull.T) > peak - 200, 'no instant loss of heat');
  for (let i = 0; i < 3000; i++) hull.step(0.1, cold);
  assert.ok(Math.max(...hull.T) < 800);
  const bare = new ThermalHull(shipPatches({ ablator: 0 }), shipProxy());
  let none = 0;
  for (let i = 0; i < 300; i++) none += bare.step(0.1, hot).ablated;
  assert.equal(none, 0);
  assert.ok(hull.T.every(Number.isFinite));
});

test('hull stays stable with a long time step', () => {
  const hull = new ThermalHull(shipPatches(), shipProxy());
  for (let i = 0; i < 50; i++) hull.step(5, { heat: 5e6, dir: [0, 0, 1], airT: 200, rho: 0.01, speed: 9000 });
  assert.ok(hull.T.every((t) => Number.isFinite(t) && t < 6000));
});

test('wake stays where the air is: does not turn with the ship, moves with wind, grows and fades', () => {
  const t = new Trail(64);
  t.step(0.05, { pos: [0, 0, 0], wind: [0, 10, 0], strength: 1, radius: 4, life: 2 });
  t.step(0.05, { pos: [300, 0, 0], wind: [0, 0, 0], strength: 1, radius: 4, life: 2 });
  t.step(0.05, { pos: [300, 0, 300], wind: [0, 10, 0], strength: 1, radius: 4, life: 2 });
  const first = t.nodes[0];
  assert.ok(Math.abs(first.pos[0]) < 1 && first.pos[1] > 0); // only the wind moved it
  const r = t.radius(first),
    a = t.alpha(first);
  for (let i = 0; i < 10; i++) t.step(0.1, { pos: [300, 0, 300], wind: [0, 10, 0], strength: 0, radius: 4, life: 2 });
  assert.ok(t.radius(first) > r && t.alpha(first) < a);
  for (let i = 0; i < 40; i++) t.step(0.1, { pos: [300, 0, 300], wind: [0, 0, 0], strength: 0, radius: 4, life: 2 });
  assert.equal(t.nodes.length, 0);
});

test('wake is dropped after a jump', () => {
  const t = new Trail(64),
    s: Omit<Parameters<Trail['step']>[1], 'pos'> = { wind: [0, 0, 0], strength: 1, radius: 4, life: 2 };
  t.step(0.05, { ...s, pos: [0, 0, 0] });
  t.step(0.05, { ...s, pos: [100, 0, 0] });
  t.step(0.05, { ...s, pos: [5e6, 0, 0] });
  assert.equal(t.nodes.length, 1);
});

test('exposure adapts fast to light and slowly back; drag opposes relative motion', () => {
  const down = adaptExposure(1, 1.5, 0.2),
    up = adaptExposure(down, 0, 0.2);
  assert.ok(down < 0.9);
  assert.ok(up > down && up - down < 1 - down);
  assert.ok(dragAccel(1, [100, 0, 0])[0] < 0);
});

test('shock field: detached ahead of the hull, arched, wraps the sides, follows the angle of attack', () => {
  const look = (dir: Vec3) =>
    shockField(proxySpheres(), flowBasis(dir), shockShape(1.2, 20, 1.4, 0.5), 1.2, { size: 64, wide: 5 });
  const nose = look([0, 0, 1]),
    read = (f: ShockField, a: number, b: number, k: number) => {
      const i = Math.round(((a - f.min) / f.span) * (f.size - 1)),
        j = Math.round(((b - f.min) / f.span) * (f.size - 1));
      return f.data[(j * f.size + i) * 4 + k];
    };
  assert.ok(nose.tip > 18.05 && nose.tip < 21, `tip ${nose.tip}`); // ahead of the nose, detached
  for (const d of [0, 2, 5, 9]) assert.ok(read(nose, d, 0, 0) > read(nose, d, 0, 1), `shock ahead of the body at ${d}`);
  assert.ok(read(nose, 0, 0, 0) > read(nose, 6, 0, 0) + 3, 'arched');
  assert.ok(read(nose, 0, 0, 2) < 0 && read(nose, 14, 14, 2) > 0, 'silhouette');
  const belly = look([0, -1, 0]); // flying belly first: a broad front, not a point
  const spread = (f: ShockField) => {
    let n = 0;
    for (let i = 0; i < f.size * f.size; i++) if (f.data[i * 4] > f.tip - 2.5) n++;
    return n;
  };
  assert.ok(spread(belly) > spread(nose) * 2);
});
