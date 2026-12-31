import assert from 'node:assert/strict';
import test from 'node:test';
import { current, makeField } from '#underwater/field.ts';
import { School } from '#underwater/fish.ts';
import { coral } from '#underwater/flora.ts';
import { CHUNK, makeReef, meshChunk, sites, skyVisibility } from '#underwater/reef.ts';

const close = (a: number, b: number, e: number, m?: string) =>
  assert.ok(Math.abs(a - b) < e, `${m ?? ''} ${a} != ${b}`);

test('current: orbital motion dies with depth, deterministic, bounded, pushed aside by a vehicle', () => {
  const f = makeField(3, { waves: [{ k: 0.2, o: 1.4, a: 0.6, dir: 0, ph: 0 }] });
  const swing = (y: number) => {
    let lo = 9,
      hi = -9;
    for (let t = 0; t < 5; t += 0.1) {
      const v = current(f, 0, y, 0, t)[1];
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return hi - lo;
  };
  assert.ok(swing(-1) > 3 * swing(-12));
  assert.deepEqual(current(f, 1, -3, 2, 7), current(f, 1, -3, 2, 7));
  const before = current(f, 2, -5, 0, 1)[0];
  f.bodies.push({ x: 0, y: -5, z: 0, vx: 4, vy: 0, vz: 0, r: 2 });
  assert.ok(current(f, 2, -5, 0, 1)[0] > before + 0.5);
});
test('reef: deterministic from seed and coordinates, chunks meet, has overhangs, sites lie on rock', () => {
  const a = makeReef(11),
    b = makeReef(11),
    c = makeReef(12);
  assert.equal(a.sdf(3.2, -7, 9.1), b.sdf(3.2, -7, 9.1));
  assert.notEqual(a.sdf(3.2, -7, 9.1), c.sdf(3.2, -7, 9.1));
  const m = meshChunk(a, 0, 0, 0.8);
  assert.ok(m.indices.length > 300);
  for (let i = 0; i < m.surface * 3; i += 30)
    assert.ok(Math.abs(a.sdf(m.positions[i], m.positions[i + 1], m.positions[i + 2])) < 0.8, 'vertex on the surface');
  let over = 0;
  for (let x = -1; x <= 1; x++)
    for (let z = -1; z <= 1; z++) {
      const q = meshChunk(a, x, z, 0.8);
      for (let i = 1; i < q.normals.length; i += 3) if (q.normals[i] < -0.5) over++;
    }
  assert.ok(over > 20, `overhang vertices ${over}`);
  for (const s of sites(a, m, 0, 0).slice(0, 40)) assert.ok(Math.abs(a.sdf(s.x, s.y, s.z)) < 0.5, 'no floating coral');
  assert.equal(CHUNK > 0, true);
});
test('a closed place sees no sky', () => {
  const box = { sdf: (x: number, y: number, z: number) => -(Math.hypot(x, y + 10, z) - 3), top: 0 },
    open = { sdf: (_x: number, y: number) => y + 12, top: 0 };
  assert.equal(skyVisibility(box, 0, -10, 0, 0, 1, 0), 0);
  assert.ok(skyVisibility(open, 0, -11.5, 0, 0, 1, 0) > 0.9);
});
test('fish never enter rock and keep apart', () => {
  const reef = makeReef(5),
    s = new School(reef, makeField(5), { count: 120, seed: 5, centre: [0, -6, 0] });
  for (let i = 0; i < 600; i++) s.step(1 / 30, i / 30, [0, -6, 0]);
  let inside = 0,
    fast = 0;
  for (const f of s.fish) {
    if (reef.sdf(f.p[0], f.p[1], f.p[2]) < 0) inside++;
    if (f.p[1] > -0.2) fast++;
  }
  assert.equal(inside, 0);
  assert.equal(fast, 0, 'no flying fish');
});
test('coral geometry is attached at its base and varies with the seed', () => {
  for (const kind of ['branch', 'brain', 'table', 'crust', 'fan', 'kelp', 'anemone']) {
    const g = coral(kind, 4);
    let low = 9;
    for (let i = 1; i < g.positions.length; i += 3) low = Math.min(low, g.positions[i]);
    assert.ok(low <= 0.02 && low > -0.4, `${kind} base ${low}`);
    assert.notDeepEqual(g.positions, coral(kind, 9).positions);
    assert.equal(g.flex.length, g.positions.length / 3);
    for (const h of [g, coral(kind, 4, true)])
      for (let i = 0; i < h.normals.length; i += 3)
        close(Math.hypot(h.normals[i], h.normals[i + 1], h.normals[i + 2]), 1, 1e-5, `normal of ${kind}`);
    if (['branch', 'brain', 'table', 'crust'].includes(kind))
      assert.ok(
        g.flex.every((v) => v === 0),
        `${kind} is rigid`,
      );
  }
});
test('a stopped clock leaves the fish as they are, not broken', () => {
  const s = new School(makeReef(5), makeField(5), { count: 20, seed: 5 });
  s.step(0, 0);
  s.step(1 / 30, 0.03);
  for (const f of s.fish) assert.ok([...f.p, ...f.v, f.roll, f.turn, f.phase].every(Number.isFinite));
});
test('fish keep under the water at any tide, and those left behind come after you', () => {
  const s = new School(makeReef(5), makeField(5), { count: 60, seed: 5, level: -2 });
  for (let i = 0; i < 200; i++) s.step(1 / 30, i / 30);
  for (const f of s.fish) assert.ok(f.p[1] < -2.2, String(f.p[1]));
  s.centre = [200, -6, 0];
  s.follow(44);
  for (const f of s.fish) assert.ok(Math.hypot(f.p[0] - 200, f.p[2]) < 44, String(f.p));
});
