import assert from 'node:assert/strict';
import test from 'node:test';
import { toTriple } from '#core/triple.ts';
import type { Triple } from '#core/types.ts';
import {
  atlasCells,
  boundingBall,
  cellBasis,
  cellDirection,
  fadeAt,
  hemiOctDecode,
  hemiOctEncode,
  lodPick,
} from '#world/impostor.ts';

const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  unit = (v: Triple) => toTriple(v.map((x) => x / Math.hypot(...v)));
const near = (a: number[], b: number[], e = 1e-9) => {
  a.forEach((x, i) => {
    assert.ok(Math.abs(x - b[i]) < e, `${a} != ${b}`);
  });
};

test('the top of the hemisphere is the middle of the atlas, the horizon its border', () => {
  near(hemiOctEncode([0, 1, 0]), [0.5, 0.5]);
  for (let a = 0; a < 6.3; a += 0.37) {
    const [u, v] = hemiOctEncode([Math.cos(a), 0, Math.sin(a)]);
    assert.ok(Math.abs(Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) - 0.5) < 1e-9);
  }
});
test('decode undoes encode for every direction above the horizon', () => {
  for (let a = 0; a < 6.3; a += 0.41)
    for (let y = 0; y <= 1; y += 0.1) {
      const d = unit([Math.cos(a) * (1 - y), y, Math.sin(a) * (1 - y)]);
      near(hemiOctDecode(...hemiOctEncode(d)), d);
    }
});
test('views from below use the horizon', () => {
  near(hemiOctEncode([1, -0.8, 0]), hemiOctEncode([1, 0, 0]));
});
test('a direction of a cell gets that cell alone', () => {
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const best = atlasCells(cellDirection(i, j, 8), 8).reduce((a, b) => (b.w > a.w ? b : a));
      assert.equal(best.i, i);
      assert.equal(best.j, j);
      assert.ok(best.w > 0.999999);
    }
});
test('four cells stay inside the atlas and their weights make one', () => {
  for (let a = 0; a < 6.3; a += 0.29)
    for (const y of [-0.5, 0, 0.3, 0.999, 1]) {
      const c = atlasCells(unit([Math.cos(a), y, Math.sin(a)]), 8);
      assert.equal(c.length, 4);
      for (const q of c) assert.ok(q.i >= 0 && q.i < 8 && q.j >= 0 && q.j < 8 && q.w >= 0);
      assert.ok(Math.abs(c.reduce((s, q) => s + q.w, 0) - 1) < 1e-9);
    }
});
test('the blend changes smoothly when the view moves a little', () => {
  const at = (t: number) => {
    const w = new Array<number>(64).fill(0);
    for (const c of atlasCells(unit([Math.cos(t), 0.4, Math.sin(t)]), 8)) w[c.j * 8 + c.i] += c.w;
    return w;
  };
  for (let t = 0; t < 6.3; t += 0.01) {
    const a = at(t),
      b = at(t + 0.001);
    a.forEach((x, k) => {
      assert.ok(Math.abs(x - b[k]) < 0.02);
    });
  }
});
test('each view has a square frame, straight down included', () => {
  const ways: Triple[] = [[0, 1, 0], [0, 0, 1], unit([1, 2, 3])];
  for (const d of ways) {
    const { r, u } = cellBasis(d);
    for (const v of [r, u]) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-9 && Math.abs(dot(v, d)) < 1e-9);
    assert.ok(Math.abs(dot(r, u)) < 1e-9);
  }
  near(cellBasis([0, 0, 1]).r, [1, 0, 0]);
  near(cellBasis([0, 0, 1]).u, [0, 1, 0]);
});
test('near and far overlap only inside the band, and fade across it', () => {
  assert.deepEqual(lodPick(100, 150, 0.2), { mesh: true, impostor: false });
  assert.deepEqual(lodPick(165, 150, 0.2), { mesh: true, impostor: true });
  assert.deepEqual(lodPick(200, 150, 0.2), { mesh: false, impostor: true });
  assert.equal(fadeAt(150, 150, 0.2), 0);
  assert.equal(fadeAt(180, 150, 0.2), 1);
  assert.ok(Math.abs(fadeAt(165, 150, 0.2) - 0.5) < 1e-9);
});
test('the ball holds every point', () => {
  const p = [-1, 0, 0, 3, 0, 0, 1, 6, 0, 1, 1, -2],
    b = boundingBall(p);
  for (let i = 0; i < p.length; i += 3)
    assert.ok(Math.hypot(p[i] - b.c[0], p[i + 1] - b.c[1], p[i + 2] - b.c[2]) <= b.r + 1e-9);
});
