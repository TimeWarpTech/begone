import assert from 'node:assert/strict';
import test from 'node:test';
import { atmosphereVelocity, planetAir } from '#ship/reentry.ts';
import {
  centric,
  driftAt,
  driftOf,
  driftPicture,
  dustTau,
  FLAT,
  globalStorm,
  JETS,
  jetAt,
  marsLs,
  marsWind,
  marsYear,
  phase,
  SPOTS,
  stormsAt,
  TITAN_FALL,
  titanBelt,
  titanCloud,
  titanRain,
  titanStorm,
  venusTurn,
  WHITE,
  WIDE,
  whiteStorm,
} from '#space/storms.ts';
import { SOL } from '#world/bodies.ts';

const near = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`),
  jd = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000 + 2440587.5;
test('latitudes: from the slope of the surface to the centre', () => {
  near(centric(22.4, FLAT.Jupiter), 19.8, 0.1);
  near(centric(78.1, FLAT.Saturn), 75.5, 0.1);
});
test('the jets have the measured winds', () => {
  for (const n in JETS) for (const [a, v] of JETS[n]) near(jetAt(n, a), v, 1e-9);
  assert.ok(
    jetAt('Jupiter', centric(23.7, FLAT.Jupiter)) === 149 &&
      jetAt('Neptune', 0) < -300 &&
      jetAt('Neptune', -74) > 200 &&
      jetAt('Pluto', 10) === 0,
  );
});
test('the picture of the drift keeps its values', () => {
  for (const n in JETS) {
    const p = driftPicture(n);
    for (let i = 0; i < 256; i++) near(driftOf(p[i * 4], p[i * 4 + 1]), driftAt(n, ((i + 0.5) / 256) * 180 - 90), 0.01);
  }
  near(driftAt('Jupiter', 0), 5.26, 0.1);
  assert.ok(driftPicture('Osiris').every((v) => Number.isInteger(v)));
});
test('moving pictures never tear: offsets stay small and jump only while unseen', () => {
  let last: [number, number] | null = null;
  for (let d = 9000; d < 9003; d += 0.001) {
    const [a, b, k] = phase(d, 1);
    assert.ok(Math.abs(a) <= 0.5 && Math.abs(b) <= 0.5 && k >= 0 && k <= 1);
    if (last) {
      if (Math.abs(a - last[0]) > 0.1) assert.ok(k > 0.99);
      if (Math.abs(b - last[1]) > 0.1) assert.ok(k < 0.01);
    }
    last = [a, b];
  }
});
test('the Great Red Spot is 16,500 km wide or a little more; the dark spot of Neptune is gone', () => {
  const s = SPOTS.Jupiter,
    km = ((((2 * s.w * Math.PI) / 180) * WIDE.Jupiter) / 1000) * Math.cos((s.lat * Math.PI) / 180);
  assert.ok(km > 16000 && km < 21000, `${km}`);
  assert.equal(stormsAt('Neptune', Date.UTC(1989, 7, 25), 0).mode, 0);
  assert.equal(stormsAt('Neptune', Date.UTC(2026, 0, 1), 0).mode, 2);
});
test('the clouds of Venus go round in four days', () => near(venusTurn(1) - venusTurn(0), Math.PI / 2, 1e-9));
test('the seasons and years of Mars', () => {
  near(marsLs(jd(2018, 6, 10)), 190.5, 1);
  near(marsLs(jd(2026, 4, 25)), 270, 1.5);
  assert.equal(marsYear(jd(2018, 6, 10)), 34);
});
test('dust: clear in the northern summer, a great storm in 2018', () => {
  for (let l = 0; l < 130; l += 10) for (const y of [34, 38, 41]) assert.ok(dustTau(l, 10, 20, y) <= 0.6);
  assert.ok(dustTau(198, 0, 0, 34) > 5);
  assert.ok(dustTau(200, 0, 0, 36) < 1);
  assert.equal(dustTau(50, 0, 0, 38, true), 8);
  assert.equal(globalStorm(36), null);
  let n = 0;
  for (let y = 38; y < 338; y++) if (globalStorm(y) !== null) n++;
  near(n / 300, 1 / 3, 0.1);
  near(marsWind(9), 27, 0.1);
  near(marsWind(0.4), 6, 0.1);
});
test('the ship feels the same jets as the clouds', () => {
  const c = planetAir(SOL.find((b) => b.name === 'Jupiter')!)!,
    a = (centric(23.7, FLAT.Jupiter) * Math.PI) / 180;
  near(atmosphereVelocity(c, [Math.cos(a), Math.sin(a), 0], 0)[2], 149, 0.5);
  near(
    atmosphereVelocity(c, [Math.cos(-0.32), Math.sin(-0.32), 0], 0)[2],
    jetAt('Jupiter', (-0.32 * 180) / Math.PI),
    0.5,
  );
});
test("Saturn's white storm: on its dates, drifting as measured, round the planet in 55 days", () => {
  const D = 86400000,
    t0 = Date.UTC(2010, 11, 5);
  assert.equal(whiteStorm(Date.UTC(2009, 0, 1)), null);
  assert.equal(whiteStorm(Date.UTC(2026, 11, 30)), null);
  for (const [t] of WHITE) assert.ok(whiteStorm(t + 30 * D)!.head > 0.9);
  const a = whiteStorm(t0 + 20 * D),
    b = whiteStorm(t0 + 30 * D);
  near(((((b!.lon - a!.lon) % 360) + 360) % 360) - 360, -27.9, 0.01);
  assert.ok(a!.reach < 180);
  assert.equal(whiteStorm(t0 + 56 * D)!.reach, 360);
  near(whiteStorm(t0 + 37 * D)!.vortex, 40, 1);
  near(((whiteStorm(t0 + 37 * D)!.lon + 360) % 360) + whiteStorm(t0 + 37 * D)!.vortex, -0.85 * 572.5 + 540, 2); // the measured line of the vortex
  assert.ok(whiteStorm(Date.UTC(2011, 5, 10))!.head > 0.95);
  const late = whiteStorm(Date.UTC(2011, 7, 15));
  assert.equal(late!.head, 0);
  assert.ok(late!.tail > 0.3);
  assert.equal(whiteStorm(Date.UTC(2012, 0, 1)), null);
  const n = whiteStorm(Date.UTC(2026, 11, 30), true);
  assert.ok(n!.head === 1 && n!.tail === 1 && n!.reach > 300);
  assert.equal(stormsAt('Jupiter', t0 + D, 0, true).white, null);
});
test('methane storms on Titan: rare, at the equator in 2010, in the north in 2017 and 2023, in the south in 2004', () => {
  const t = Date.UTC(2010, 8, 30);
  assert.equal(titanRain(t, -5, 105).rain, 1);
  assert.equal(titanRain(t, 60, -60).rain, 0);
  assert.ok(
    titanBelt(Date.UTC(2004, 9, 1)) < -60 &&
      titanBelt(Date.UTC(2017, 5, 1)) > 60 &&
      titanBelt(Date.UTC(2023, 6, 1)) > 20,
  );
  assert.equal(titanRain(Date.UTC(2010, 9, 20), -5, 105).rain, 0);
  assert.ok(titanRain(Date.UTC(2010, 9, 20), -5, 105).wet > 0.3);
  assert.equal(titanRain(t, 60, -60, true).rain, 1);
  let n = 0;
  for (let i = 1; i <= 400; i++) {
    const s = titanStorm(i);
    if (!s) continue;
    n++;
    assert.ok((s.days <= 12 && s.wide <= 600 && Math.abs(s.lat - titanBelt(s.from)) < 17) || Math.abs(s.lat) === 88);
  }
  near(n / 400, 0.45, 0.1);
  let wet = 0;
  for (let i = 0; i < 4000; i++) if (titanRain(t + i * 3 * 86400000, 0, ((i * 37) % 360) - 180).rain > 0.1) wet++;
  assert.ok(wet / 4000 < 0.02, `${wet}`);
  const drag = Math.sqrt(((((4 / 3) * 450) / 5.4) * 1.35 * 0.0095) / 0.6);
  near(drag, TITAN_FALL, 0.15);
});
test('the cloud over Titan stands where it rains', () => {
  const D = 86400000,
    t0 = Date.UTC(2010, 8, 30),
    c = titanCloud(t0);
  assert.ok(c!.k === 1 && c!.arrow === 1 && c!.wide === 600);
  assert.equal(titanCloud(Date.UTC(2010, 9, 15)), null);
  let seen = 0;
  for (let i = 0; i < 6000; i++) {
    const t = t0 + i * D,
      q = titanCloud(t);
    if (!q || q.k < 0.99) continue;
    seen++;
    assert.ok(titanRain(t, q.lat, q.lon).rain > 0.9);
    assert.equal(titanRain(t, -q.lat || 40, q.lon + 180).rain, 0);
  }
  assert.ok(seen > 300);
});
