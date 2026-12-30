import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '#core/babylon.ts';
import {
  bellContour,
  buildEngine,
  chamberContour,
  lathe,
  PLUMES,
  radiusAt,
  SPECS,
  throatRadius,
} from '#ship/engines.ts';

const bells = Object.entries(SPECS).flatMap(([kind, s]) => ('eps' in s && s.eps ? [[kind, s] as const] : []));

test('bell starts at the throat, only widens and ends at the exit', () => {
  for (const [kind, s] of bells) {
    const rt = throatRadius(s.exit, s.eps),
      c = bellContour({ rt, ...s });
    assert.deepEqual(c[0], [0, rt], kind);
    assert.ok(Math.abs(c.at(-1)![1] - s.exit / 2) < 1e-9, kind);
    assert.ok(c.at(-1)![0] < s.length, kind);
    for (let i = 1; i < c.length; i++) assert.ok(c[i][0] > c[i - 1][0] && c[i][1] > c[i - 1][1], `${kind} ${i}`);
    const slope = (a: [number, number], b: [number, number]) =>
      (Math.atan((b[1] - a[1]) / (b[0] - a[0])) * 180) / Math.PI;
    assert.ok(Math.abs(slope(c.at(-2)!, c.at(-1)!) - s.thetaE) < 3, `${kind} lip angle`);
    for (let i = 2; i < c.length; i++)
      if (i > 7) assert.ok(slope(c[i - 1], c[i]) <= slope(c[i - 2], c[i - 1]) + 0.5, `${kind} bell curves inward`);
  }
});
test('chamber necks down to the throat', () => {
  const c = chamberContour({ rt: 0.1, len: 0.6 });
  assert.equal(c[0][0], -0.6);
  assert.equal(c.at(-1)![0], 0);
  assert.ok(Math.abs(c.at(-1)![1] - 0.1) < 1e-12);
  assert.ok(Math.abs(c[0][1] ** 2 / 0.01 - 2.8) < 1e-9);
  assert.equal(radiusAt(c, 1), c.at(-1)![1]);
});
test('lathe faces point out, or in when asked', () => {
  const cases: [boolean, number][] = [
    [false, 0],
    [true, 0],
    [false, 12],
  ];
  for (const [inward, ribs] of cases) {
    const { positions: p, normals: n } = lathe(
      [
        [0, 1],
        [1, 1.2],
      ],
      16,
      { inward, ribs },
    );
    let dot = 0;
    for (let i = 0; i < p.length; i += 3) dot += p[i] * n[i] + p[i + 1] * n[i + 1];
    assert.ok(inward ? dot < 0 : dot > 0);
  }
});
test('every engine builds, hangs aft of its mount, has its real size and few draw calls', () => {
  const scene = new Scene(new NullEngine());
  for (const [kind, s] of Object.entries(SPECS)) {
    const e = buildEngine(scene, kind),
      solid = e.meshes.filter((m) => !e.flame.includes(m));
    assert.ok(PLUMES[s.plume] && e.gimbal.parent === e.root && solid.length <= 14, `${kind} ${solid.length}`);
    let min = Infinity,
      max = -Infinity,
      wide = 0,
      tris = 0;
    for (const m of solid) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      min = Math.min(min, b.minimumWorld.z);
      max = Math.max(max, b.maximumWorld.z);
      wide = Math.max(wide, b.maximumWorld.x, -b.minimumWorld.x);
      tris += m.getTotalIndices() / 3;
    }
    assert.ok(max < 0.15, `${kind} ahead of mount ${max}`);
    assert.ok(wide >= e.exitRadius * 0.99, kind);
    if (kind !== 'rcs') assert.ok(Math.abs(-min - s.length) < 0.12, `${kind} length ${-min} vs ${s.length}`);
    assert.ok(tris > 500 && tris < 80000, `${kind} ${tris}`);
    console.log(`${kind}: ${tris} triangles, ${solid.length} meshes`);
    e.setPlume(1, 0);
    assert.ok(e.flame.some((f) => f.isEnabled()));
    e.setPlume(0, 0);
    e.updatePlume(2);
    assert.ok(e.flame.every((f) => !f.isEnabled()));
  }
});
test('plume widens in vacuum, one RCS jet at a time, scale', () => {
  const scene = new Scene(new NullEngine()),
    e = buildEngine(scene, 'raptor', { scale: 2, detail: 0.5 }),
    f = e.flame[0];
  e.setPlume(1, 0);
  e.updatePlume(1);
  const wide = f.scaling.x;
  assert.ok(f.isEnabled());
  e.setPlume(1, 1);
  e.updatePlume(1);
  assert.ok(f.scaling.x < wide);
  assert.equal(e.length, SPECS.raptor.length * 2);
  const q = buildEngine(scene, 'rcs');
  q.setPlume(1, 0, 2);
  assert.ok(q.flame.every((f) => (f.isEnabled() ? f.metadata.jet === 2 : true)) && q.flame.some((f) => f.isEnabled()));
  assert.throws(() => buildEngine(scene, 'constructor'));
});
