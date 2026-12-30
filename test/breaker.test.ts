import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '#core/babylon.ts';
import type { Bathymetry, Sea } from '#underwater/types.ts';
import {
  Breaker,
  ballistic,
  breakStrength,
  carve,
  crestOffset,
  crossSection,
  FADE,
  FRAY,
  faceHeight,
  fallTime,
  impactEnergy,
  lipPoint,
  PROFILE_N,
  peelSpeed,
  schedulePeel,
  sheetThickness,
} from '#water/breaker.ts';
import type {
  BreakerNode,
  CrestNode,
  Impact,
  Knot,
  SeaFunction,
  SeaLookup,
  SectionInput,
  WaterSample,
} from '#water/types.ts';

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('a falling lip lands after the ballistic time, and accelerates downward', () => {
  const T = fallTime(2, 0.6),
    p = lipPoint(T, { fR: 0, yR: 2, urel: 2, w0: 0.6 });
  near(p.y, 0, 1e-6);
  near(p.f, 2 * T);
  const at = (a: number) => lipPoint(a, { fR: 0, yR: 2, urel: 2, w0: 0.6 }).y;
  assert.ok(at(0.2) - at(0.4) < at(0.4) - at(0.6));
});

test('the sheet is thick at the root, thin where it has stretched, with a small rim', () => {
  assert.ok(sheetThickness(0, 0.4) > sheetThickness(0.5, 0.4) && sheetThickness(0.5, 0.4) > sheetThickness(0.85, 0.4));
  assert.ok(sheetThickness(1, 0.4) > 0.05 && sheetThickness(0, 0.4) <= 0.4 + 1e-9);
});

test('breaking grows before the throw and leaves gradually', () => {
  assert.equal(breakStrength(-5, 0.7, 2), 0);
  near(breakStrength(0, 0.7, 2), 1);
  near(breakStrength(0.7, 0.7, 2), 1);
  near(breakStrength(2.7, 0.7, 2), 0);
  for (let t = -1; t < 2.7; t += 0.02)
    assert.ok(Math.abs(breakStrength(t + 0.02, 0.7, 2) - breakStrength(t, 0.7, 2)) < 0.08, `jump at ${t}`);
});

const P: SectionInput = { H: 2, c: 5, yC: 1.4, yL: -0.4, sea: () => 0 };
const section = (tau: number) => crossSection(P, tau);

test('the curl overhangs: the lip goes beyond the face under it and encloses air', () => {
  const s = section(0.6),
    tip = s.tip;
  const face = s.points.filter((p) => p.part === 'face');
  assert.ok(Math.min(...face.map((p) => p.f)) < s.root.f - 0.3, 'face is not recessed');
  const under = face.filter((p) => p.y < tip.y + 0.3 && p.y > tip.y - 0.3);
  assert.ok(
    under.every((p) => p.f < tip.f - 0.3),
    'no air between tip and face',
  );
  assert.ok(tip.f > s.root.f + 1 && tip.y < s.root.y - 0.5);
});

test('the lip lands on the water ahead of the wave, and only then', () => {
  const T = section(0).Tf;
  assert.ok(section(T * 0.5).tip.y > P.yL + 0.5);
  near(section(T).tip.y, P.yL, 0.02);
});

test('the profile has a fixed size, moves continuously and ends on the sea', () => {
  let prev: ReturnType<typeof section>['points'] | null = null;
  for (let tau = -1.2; tau < 3; tau += 1 / 60) {
    const s = section(tau);
    assert.equal(s.points.length, PROFILE_N);
    for (const p of s.points)
      assert.ok(Number.isFinite(p.f) && Number.isFinite(p.y) && p.th >= 0 && p.foam >= 0 && p.foam <= 1);
    const last = prev;
    if (last)
      s.points.forEach((p, i) => {
        assert.ok(Math.hypot(p.f - last[i].f, p.y - last[i].y) < 0.35, `jump at tau ${tau} point ${i}`);
      });
    prev = s.points;
  }
  const flat = section(-9).points;
  for (const p of flat) assert.ok(Math.abs(p.y) < 0.1, `not flat before breaking: ${p.y}`);
});

test('no stretched triangles along the curl', () => {
  const pts = section(0.65).points.filter((p) => p.part === 'outer');
  const d = pts.slice(1).map((p, i) => Math.hypot(p.f - pts[i].f, p.y - pts[i].y));
  assert.ok(Math.max(...d) < 3 * Math.min(...d), `${Math.min(...d)} ${Math.max(...d)}`);
});

test('breaking peels along the crest, never all at once, and stops where the wave is not ready', () => {
  const nodes: CrestNode[] = Array.from({ length: 10 }, (_, i) => ({
    j: i,
    brk: i === 4 ? 1 : i === 9 ? 0 : 0.8,
    start: null,
  }));
  schedulePeel(nodes, 10, 1.2, 5);
  assert.equal(nodes[9].start, null);
  const s = nodes.slice(0, 9).map((n) => n.start);
  assert.equal(Math.min(...s.map((v) => v!)), s[4]);
  assert.ok(s[4]! > 10);
  for (let i = 5; i < 9; i++) assert.ok(s[i]! - s[i - 1]! > 0.15, `${i}`);
  for (let i = 3; i >= 0; i--) assert.ok(s[i]! - s[i + 1]! > 0.15, `${i}`);
  const again = nodes.map((n) => n.start);
  schedulePeel(nodes, 10.5, 1.2, 5);
  assert.deepEqual(
    nodes.map((n) => n.start),
    again,
  );
});

test('nothing breaks without a node over the onset', () => {
  const nodes: CrestNode[] = [
    { j: 0, brk: 0.3, start: null },
    { j: 1, brk: 0.3, start: null },
  ];
  schedulePeel(nodes, 0, 1, 5);
  assert.ok(nodes.every((n) => n.start === null));
});

test('a smaller peel angle peels faster', () => {
  assert.ok(peelSpeed(5, 0.5) > peelSpeed(5, 1));
});

test('the crest is irregular but smooth', () => {
  let lo = 9,
    hi = -9;
  for (let l = 0; l < 60; l += 0.2) {
    const v = crestOffset(l, 3);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
    assert.ok(Math.abs(crestOffset(l + 0.2, 3) - v) < 0.25);
  }
  assert.ok(hi - lo > 0.5 && hi <= 1 && lo >= -1);
});

test('spray flies ballistically, slowed by air, and drifts with the wind', () => {
  const free = ballistic({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }, 0, null, 0.5);
  near(free.x, 1.5);
  near(free.y, 4 * 0.5 - 9.81 * 0.125);
  near(free.vy, 4 - 9.81 * 0.5);
  const drag = ballistic({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }, 2, null, 0.5);
  assert.ok(drag.x < free.x && drag.y < 2);
  assert.ok(ballistic({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 2, { x: 5, z: 0 }, 3).vx > 4.9);
  // Two half steps are the same as one.
  const a = ballistic({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 1 }, 1.5, null, 0.25),
    b = ballistic(a, { x: a.vx, y: a.vy, z: a.vz }, 1.5, null, 0.25),
    c = ballistic({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 1 }, 1.5, null, 0.5);
  near(b.y, c.y, 1e-9);
  near(b.vy, c.vy, 1e-9);
});

test('impact energy grows with the square of speed and with the mass of the sheet', () => {
  near(impactEnergy(10, 4) / impactEnergy(10, 2), 4);
  near(impactEnergy(20, 4) / impactEnergy(10, 4), 2);
});

const knot: Knot = { x: 0, z: 0, dx: 1, dz: 0, fR: 0.5, yR: 1.6, yL: -0.4, fb: 3, fe: 6, rec: 0.6, w: 1, half: 2 };
test('the sea is carved under the lip and left alone elsewhere', () => {
  assert.ok(carve([knot], 1.5, 0, 1.4) < 0.3);
  assert.equal(carve([knot], -4, 0, 1.4), 1.4);
  assert.equal(carve([knot], 1.5, 9, 1.4), 1.4);
  assert.equal(carve([knot], 20, 0, 0.2), 0.2);
  assert.equal(carve([{ ...knot, w: 0 }], 1.5, 0, 1.4), 1.4);
  assert.ok(carve([knot], 1.5, 0, -2) === -2, 'carving never raises');
  assert.ok(faceHeight(knot, 0) > faceHeight(knot, 1) && faceHeight(knot, 1) > faceHeight(knot, 3));
});

// A plain sea for tests: one swell running to +x over a flat shoal.
const SEA: Sea = { waves: [], origin: [0, 0] };
const BED: Bathymetry = { size: 0, cell: 1, x0: 0, z0: 0, data: new Float32Array() };
const stubSample: SeaLookup<WaterSample> = (_sea, _bathy, x, z, t) => {
  const L = 30,
    c = 5,
    k = (2 * Math.PI) / L,
    p = k * (x - c * t),
    H = 2,
    u = (Math.cos(p) + 1) / 2;
  return {
    x,
    y: H * (u * u - 0.375),
    z,
    nx: 0,
    ny: 1,
    nz: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    H,
    h: 2.4,
    c,
    breaking: u > 0.6 ? Math.max(0, 1 - Math.abs(z) / 14) : 0,
    age: 0,
    dirx: 1,
    dirz: 0,
  };
};

test('the breaker finds the crest, peels it and reports impacts that move along it', () => {
  const scene = new Scene(new NullEngine()),
    impacts: Impact[] = [];
  const br = new Breaker(scene, stubSample, { onImpact: (i) => impacts.push(i) });
  const eye = { x: 0, y: 2, z: 0 };
  for (let t = 0; t < 4; t += 1 / 30) br.update(SEA, BED, t, eye);
  assert.ok(impacts.length >= 8, `${impacts.length}`);
  assert.ok(impacts.every((i) => Number.isFinite(i.x + i.z + i.energy + i.vx! + i.vz!) && i.energy > 0 && i.vx! > 0));
  const times = impacts.map((i) => i.t!);
  assert.ok(Math.max(...times) - Math.min(...times) > 1, 'all at once');
  assert.ok(br.particles.count > 100);
  br.dispose();
  scene.dispose();
});

test('the breaker looks for its places with the cheap sampler when the sea brings one', () => {
  const scene = new Scene(new NullEngine());
  let full = 0,
    cheap = 0;
  const sample: SeaFunction = (...a) => (full++, stubSample(...a));
  sample.position = (...a) => (cheap++, stubSample(...a));
  const br = new Breaker(scene, sample);
  const eye = { x: 0, y: 2, z: 0 };
  for (let t = 0; t < 1; t += 1 / 30) br.update(SEA, BED, t, eye);
  assert.equal(full, 0);
  assert.ok(cheap > 100);
  br.dispose();
  scene.dispose();
});

test('only the very tip of the lip is torn, and the patch dissolves into the sea at both ends of its section', () => {
  const s = section(0.6),
    tip = s.points.findIndex((p) => p.f === Math.max(...s.points.filter((q) => q.part === 'outer').map((q) => q.f)));
  assert.equal(FRAY.length, PROFILE_N);
  assert.ok(FRAY[tip] > 0.8);
  FRAY.forEach((v, i) => {
    if (Math.abs(i - tip) > 7) assert.equal(v, 0, `torn at ${i}`);
  });
  assert.equal(FADE[0], 0);
  assert.equal(FADE[PROFILE_N - 1], 0);
  s.points.forEach((p, i) => {
    if (p.part === 'outer' || p.part === 'inner') assert.equal(FADE[i], 1);
  });
});

test('the normals of one strip do not feel the strip next to it in the buffers', () => {
  const scene = new Scene(new NullEngine()),
    br = new Breaker(scene, stubSample),
    P = PROFILE_N;
  // Two flat strips of three rows, far apart in place and height.
  for (let r = 0; r < 6; r++)
    for (let i = 0; i < P; i++) br.vp.set([i * 0.1, r < 3 ? 0 : 30, -(r < 3 ? r : r + 100)], (r * P + i) * 3);
  br.upload(6, [0, 3]);
  for (let v = 0; v < 6 * P; v++) assert.ok(Math.abs(Math.abs(br.vn[v * 3 + 1]) - 1) < 1e-5, `row ${(v / P) | 0}`);
  assert.equal(br.mesh.subMeshes[0].indexCount, 5 * (P - 1) * 6);
  br.dispose();
  scene.dispose();
});

test('the two faces of the thrown sheet never pass through each other', () => {
  const scene = new Scene(new NullEngine()),
    br = new Breaker(scene, stubSample),
    P = PROFILE_N;
  br.D = { x: 1, z: 0 };
  const outer = section(0.5).points.findIndex((p) => p.part === 'outer'),
    n = section(0.5).points.filter((p) => p.part === 'outer').length;
  for (let t = 0; t < 3; t += 0.1) {
    const smp = stubSample(SEA, BED, 0, 0, 0);
    const node: BreakerNode = { j: 0, s: 0, start: 0, brk: 1, c: smp.c, hit: 0, idle: 0, smp, section: section(0.6) };
    br.strip(SEA, BED, t, [node], 0);
    // Row 4 is the node's own column: there the gap of each pair is the thickness of the sheet, however rough its surface.
    for (let k = 0; k < n; k++) {
      const a = 4 * P + outer + k,
        b = 4 * P + outer + 2 * n - 1 - k,
        gap = Math.hypot(
          br.vp[a * 3] - br.vp[b * 3],
          br.vp[a * 3 + 1] - br.vp[b * 3 + 1],
          br.vp[a * 3 + 2] - br.vp[b * 3 + 2],
        );
      assert.ok(Math.abs(gap - br.vc[a * 4]) < 0.06, `gap ${gap} for thickness ${br.vc[a * 4]} at ${k}`);
    }
  }
  br.dispose();
  scene.dispose();
});

test('a lip that has come and gone does not hold back its neighbours', () => {
  const nodes: CrestNode[] = [
    { j: 0, brk: 1, start: 0, spent: true },
    { j: 3, brk: 1, start: null },
  ];
  schedulePeel(nodes, 20, 1.2, 5);
  assert.ok(nodes[1].start! > 20);
});
