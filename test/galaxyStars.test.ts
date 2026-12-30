import assert from 'node:assert/strict';
import test from 'node:test';
import type { Triple } from '#core/types.ts';
import { crowd, StarField, shape, thickness } from '#space/galaxyStars.ts';
import { lightTime } from '#space/redshift.ts';
import type { GalaxyData, PlacedGalaxy } from '#space/types.ts';

const AT: { q: number; p: Triple } = { q: 1, p: [0, 0, 0] };
const MW: PlacedGalaxy = { R: 52000, n: [0, 1, 0], t: 3, M: -21.2, ...AT },
  ELL: PlacedGalaxy = { R: 80000, n: [0, 1, 0], t: 0, M: -22, ...AT },
  HOME: Triple = [26700, 60, 0];
const fill = (g: PlacedGalaxy, at: Triple, key = 'a') => {
  const f = new StarField();
  f.into(key, g);
  f.step(at, 99);
  return f;
};
const total = (g: GalaxyData) => {
  const s = shape(g);
  let sum = 0;
  const N = 160;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const r = ((i + 0.5) / N) * 1.3 * g.R,
        u = (j + 0.5) / N,
        h = u ** 3 * g.R;
      sum += (((thickness(s, r, h, 0) * 2 * Math.PI * r * 1.3 * g.R) / N) * 2 * 3 * u * u * g.R) / N;
    }
  return sum;
};

test('near the Sun there is as much as was counted: a star for every 350 to 450 cubic light years, the nearest a few light years away', () => {
  const s = shape(MW),
    c = crowd(s, ...HOME);
  assert.ok(Math.abs(c[0] + c[1] - 1) < 0.1);
  const f = fill(MW, HOME),
    l = f.closest(HOME, 1)[0][0];
  assert.ok(l > 1.5 && l < 12, `${l}`);
  assert.ok(f.count > 6000 && f.count < 26000, `${f.count}`);
  const near = f.closest(HOME, 4000).filter((e) => e[0] < 9).length;
  assert.ok(near >= 2 && near <= 20, `${near} within 9 light years`);
});
test('the bulge holds about a quarter of the stars and the middle is more than 100 times as crowded', () => {
  const s = shape(MW),
    all = total(MW),
    b = s.bulge * s.k * 8 * Math.PI * (0.025 * MW.R) ** 3;
  assert.ok(b / all > 0.12 && b / all < 0.35, `${b / all}`);
  assert.ok(thickness(s, 20, 0, 0) > 100);
});
test('the same light means about the same number of stars in every kind of galaxy', () => {
  const a = total(MW),
    b = total({ ...MW, t: 1 }),
    c = total({ ...MW, t: 0 });
  assert.ok(b / a > 0.7 && b / a < 1.4 && c / a > 0.6 && c / a < 1.4, `${b / a} ${c / a}`);
});
test('the same place always has the same stars, another galaxy has others', () => {
  const a = fill(MW, HOME),
    b = fill(MW, HOME),
    c = fill(MW, HOME, 'b');
  assert.deepEqual(
    a.closest(HOME, 5).map((e) => a.star(e[1], e[2]).id),
    b.closest(HOME, 5).map((e) => b.star(e[1], e[2]).id),
  );
  const [, ai, aj] = a.closest(HOME)[0],
    [, ci, cj] = c.closest(HOME)[0];
  assert.notDeepEqual(a.star(ai, aj).v, c.star(ci, cj).v);
  const [, i, j] = a.closest(HOME)[0],
    id = a.star(i, j).id,
    on: Triple = [HOME[0] + 2.2, HOME[1] + 0.4, HOME[2]];
  a.step(on, 99);
  assert.ok(a.parts[i].id.includes(id)); // flying on does not swap it
});
test('no young blue stars in an elliptical galaxy, but some in a spiral', () => {
  const blue = (f: StarField) => f.parts.reduce((n, p) => n + p.M.filter((M, k) => M < 0 && p.C[k] < 0.3).length, 0);
  assert.equal(blue(fill(ELL, [9000, 0, 0])), 0);
  assert.ok(blue(fill(MW, HOME)) > 50);
});
test('outside a galaxy there are none', () => {
  assert.equal(fill(MW, [90000, 0, 0]).count, 0);
});
test('light was under way for less long than a galaxy is far today', () => {
  assert.ok(Math.abs(lightTime(1e6) / 1e6 - 1) < 0.01);
  assert.ok(lightTime(2.3e9) > 2e9 && lightTime(2.3e9) < 2.2e9);
  assert.ok(lightTime(46e9) < 13.8e9 && lightTime(46e9) > 13e9);
});
