import assert from 'node:assert/strict';
import test from 'node:test';
import { toTriple } from '#core/triple.ts';
import {
  at,
  barrel,
  DIM,
  ENGINES,
  faceNormal,
  finPoint,
  grid,
  panelTexels,
  plates,
  STATIONS,
  skin,
  WHEELS,
  wingPoint,
  wingSurface,
} from '#ship/shipLayout.ts';

const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const tris = (d: ReturnType<typeof barrel>) =>
  Array.from({ length: d.indices.length / 3 }, (_, i) =>
    d.indices.slice(i * 3, i * 3 + 3).map((k) => toTriple(d.positions.slice(k * 3, k * 3 + 3))),
  );

test('the table lookup interpolates and holds its ends', () => {
  assert.deepEqual(
    at(
      [
        [0, 1],
        [10, 3],
      ],
      5,
    ),
    [2],
  );
  assert.deepEqual(
    at(
      [
        [0, 1],
        [10, 3],
      ],
      -4,
    ),
    [1],
  );
  assert.deepEqual(
    at(
      [
        [0, 1],
        [10, 3],
      ],
      40,
    ),
    [3],
  );
});
test('the fuselage runs from tail to nose along its stations', () => {
  assert.equal(STATIONS[0][0], DIM.tail);
  assert.equal(STATIONS.at(-1)![0], DIM.nose);
  near(skin(0, Math.PI / 2)[1], at(STATIONS, 0)[1]);
  near(skin(0, -Math.PI / 2)[1], at(STATIONS, 0)[2]);
  near(skin(0, 0)[0], -skin(0, Math.PI)[0]);
});
test('fuselage and wing triangles face outwards, with UVs for each corner', () => {
  for (const d of [barrel(0, Math.PI), barrel(Math.PI, 2 * Math.PI)]) {
    assert.equal(d.uvs.length / 2, d.positions.length / 3);
    for (const [a, b, c] of tris(d)) {
      const n = faceNormal(a, b, c),
        x = (a[0] + b[0] + c[0]) / 3;
      assert.ok(n[0] * x >= -0.05 * Math.hypot(...n));
    }
  }
  for (const face of [1, -1])
    for (const [a, b, c] of tris(wingSurface(face, -1))) assert.ok(faceNormal(a, b, c)[1] * face > 0);
});
test('a grid measures its UVs in metres', () => {
  const d = grid(
    (i, j) => [i * 8, 0, j * 4],
    1,
    1,
    () => [0, 1, 0],
    4,
  );
  assert.equal(Math.max(...d.uvs.filter((_, i) => i % 2 === 0)), 2);
  assert.equal(Math.max(...d.uvs.filter((_, i) => i % 2 === 1)), 1);
});
test('plates stay inside their stretch of skin and do not overlap', () => {
  const list = plates(0, 10, 1, 2, 5, 3, { gap: 0.1, rise: 0.02 });
  assert.ok(list.length >= 15);
  for (const [i, p] of list.entries()) {
    assert.ok(p.z0 >= 0 && p.z1 <= 10 && p.a0 >= 1 && p.a1 <= 2 && p.z1 > p.z0 && p.lift > 0 && p.lift <= 0.028);
    for (const q of list.slice(i + 1)) assert.ok(p.z1 <= q.z0 || q.z1 <= p.z0 || p.a1 <= q.a0 || q.a1 <= p.a0);
  }
});
test('the wings mirror each other and reach the stated span', () => {
  const r = wingPoint(DIM.halfSpan, 0.5, 1, 1),
    l = wingPoint(DIM.halfSpan, 0.5, 1, -1);
  assert.equal(r[0], DIM.halfSpan);
  assert.equal(l[0], -r[0]);
  assert.equal(l[2], r[2]);
  assert.ok(wingPoint(5, 0.3, 1)[1] > wingPoint(5, 0.3, -1)[1]);
});
test('wheels touch the ground at the gear height and hold the middle of the ship between them', () => {
  for (const w of WHEELS) near(w.at[1], -DIM.gear);
  const [nose, left, right] = WHEELS.map((w) => w.at);
  assert.ok(nose[2] > 0 && left[2] < 0 && right[2] < 0);
  assert.equal(left[0], -right[0]);
});
test('engine bells sit on the tail bulkhead without touching each other', () => {
  for (const [i, a] of ENGINES.entries()) {
    assert.equal(a.at[2], DIM.tail);
    const [w, top, bot] = at(STATIONS, DIM.tail);
    assert.ok(Math.abs(a.at[0]) < w && a.at[1] < top && a.at[1] > bot);
    for (const b of ENGINES.slice(i + 1))
      assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) >= a.radius + b.radius);
  }
});
test('the pilot looks out above the nose, and fins stay behind the eye', () => {
  const [, y, z] = DIM.eye;
  for (let q = z; q <= DIM.nose; q += 0.25) assert.ok(at(STATIONS, q)[1] < y);
  assert.ok(finPoint(1, 0, 1)[2] < z);
});
test('panel texels are opaque grey with dark seams', () => {
  const d = panelTexels(64, 16, 0.5, 0.1);
  assert.equal(d.length, 64 * 64 * 4);
  assert.deepEqual([...d.slice(0, 4)], [128, 128, 128, 255]);
  const inside = d[(5 * 64 + 5) * 4];
  assert.ok(inside >= 229 && inside <= 255);
});
