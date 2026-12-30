import assert from 'node:assert/strict';
import test from 'node:test';
import { archesAt, beltAt, cycleAt, flareAt, placeOf, spotsAt, sunTurn } from '#space/sun.ts';

const day = (y: number, m: number, d = 15) => (Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1, 12)) / 86400000,
  near = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
test('the Sun turns in 24.5 days at the equator and in 30 days at 60 degrees', () => {
  near(360 / sunTurn(0), 24.5, 0.1);
  near(360 / sunTurn(60), 30.2, 0.2);
});
test('the cycle is quiet and busy in the measured months, and goes on before and after them', () => {
  for (const [y, m] of [
    [1996, 8],
    [2008, 12],
    [2019, 12],
  ])
    assert.ok(cycleAt(day(y, m)).active < 0.01);
  for (const [y, m] of [
    [2001, 11],
    [2014, 4],
    [2024, 10],
  ])
    assert.ok(cycleAt(day(y, m)).active > 0.99);
  for (let y = 1900; y < 2150; y++) {
    const c = cycleAt(day(y, 6));
    assert.ok(c.active >= 0 && c.active <= 1 && c.months >= 0 && c.months <= 150);
  }
  near(beltAt(0), 28, 0.01);
  near(beltAt(54), 15.4, 0.2);
});
test('many spots at the peak, few in a quiet time, close to the belts and in both halves', () => {
  const mean = (y: number, m: number) => {
    let n = 0;
    for (let i = 0; i < 300; i++) n += spotsAt(day(y, m) - 150 + i).length;
    return n / 300;
  };
  assert.ok(mean(2024, 10) > 4);
  assert.ok(mean(2019, 12) < 1);
  let south = 0,
    all = 0;
  for (let i = 0; i < 900; i += 3)
    for (const s of spotsAt(day(2023, 6) + i)) {
      all++;
      south += Number(s.lat < 0);
      assert.ok(Math.abs(s.lat) < 28 && s.size <= 0.03 && s.tilt * s.lat > 0);
    }
  assert.ok(south > all * 0.25 && south < all * 0.75);
});
test('spots and arches grow, move and fade without a jump', () => {
  // 0.002 is where a group begins to be drawn. The quickest change is a large arch that fades in two days
  for (const f of [spotsAt, (d: number) => archesAt(d).map((a, i) => ({ ...a, n: `${i}` }))]) {
    let last: Map<number | string, { size: number }> | null = null;
    for (let d = day(2024, 1); d < day(2024, 4); d += 0.02) {
      const now = new Map(f(d).map((s) => [s.n, s]));
      if (last && now.size < 8 && last.size < 8)
        for (const [n, s] of now) near(s.size, last.get(n)?.size ?? 0.002, 0.002);
      last = now;
    }
  }
});
test('the way along a group lies on the surface, its leading end nearer to the equator', () => {
  for (const lat of [-20, 12, 45]) {
    const { n, a } = placeOf({ lat, lon: 70, tilt: 0.27 * lat });
    near(Math.hypot(...n), 1, 1e-9);
    near(Math.hypot(...a), 1, 1e-9);
    near(n[0] * a[0] + n[1] * a[1] + n[2] * a[2], 0, 1e-9);
    assert.ok(a[1] * lat < 0);
  }
});
test('flares come at a group that is there', () => {
  let k = 0;
  for (let s = 0; s < 4000; s++) {
    const f = flareAt(s, 1, 3);
    assert.ok(f.at < 3 && f.k >= 0 && f.k <= 1);
    k += Number(f.k > 0.3);
  }
  assert.ok(k > 100);
  assert.equal(flareAt(5, 1, 0).at, -1);
});
