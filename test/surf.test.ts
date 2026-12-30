import assert from 'node:assert/strict';
import test from 'node:test';
import { SURF_GLSL, Surf, surfTextures } from '#water/surf.ts';

// A bathymetry of the contract's shape: depth positive under water, negative on land. data[j * size + i] at (x0 + i*cell, z0 + j*cell).
function bathy(depth: (x: number, z: number) => number, size = 65, cell = 1, x0 = 0, z0 = 0) {
  const data = new Float32Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) data[j * size + i] = depth(x0 + i * cell, z0 + j * cell);
  return { size, cell, x0, z0, data };
}
const make = (depth: (x: number, z: number) => number, opts: ConstructorParameters<typeof Surf>[0] = {}) => {
  const s = new Surf({ n: 64, cell: 1, x0: 0, z0: 0, ...opts });
  s.setBathymetry(bathy(depth));
  return s;
};
const run = (s: Surf, seconds: number, dt = 1 / 30) => {
  for (let t = 0; t < seconds; t += dt) s.step(dt);
};
const lumpy = (x: number, z: number) => 1.5 - x * 0.07 + 0.5 * Math.sin(x * 0.31) * Math.sin(z * 0.23);
const beach = (x: number) => 2 - x * 0.08;
const healthy = (s: Surf) => {
  for (let c = 0; c < s.h.length; c++)
    assert.ok(Number.isFinite(s.h[c]) && s.h[c] >= -1e-12, `depth ${s.h[c]} at ${c}`);
};
const maxSpeed = (s: Surf) => Math.max(...s.u.map(Math.abs), ...s.v.map(Math.abs));

test('water at rest over uneven ground with islands stays at rest', () => {
  const s = make(lumpy, { soak: 0 }),
    before = Float64Array.from(s.h);
  run(s, 10);
  assert.ok(maxSpeed(s) < 1e-9, `speed ${maxSpeed(s)}`);
  for (let c = 0; c < before.length; c++) assert.ok(Math.abs(s.h[c] - before[c]) < 1e-9);
});

test('a big disturbance stays stable, positive and keeps its volume', () => {
  const s = make(lumpy, { soak: 0 });
  for (let j = 10; j < 24; j++) for (let i = 4; i < 18; i++) s.h[j * 64 + i] += 1.2;
  const v0 = s.volume();
  run(s, 30);
  healthy(s);
  assert.ok(maxSpeed(s) <= 8.001, `speed ${maxSpeed(s)}`);
  assert.ok(Math.abs(s.volume() - v0) / v0 < 1e-9, `volume ${v0} -> ${s.volume()}`);
  run(s, 60);
  assert.ok(maxSpeed(s) < 2, `friction calms it: ${maxSpeed(s)}`);
});

test('wet/dry front: a surge runs up dry sand, stops, and drains back', () => {
  const s = make(beach, { soak: 0 }),
    dryAt = 25; // still water line at x = 25
  for (let j = 0; j < 64; j++) for (let i = 0; i < 12; i++) s.h[j * 64 + i] += 0.7;
  const front = () => {
    for (let i = 63; i >= 0; i--) if (s.h[32 * 64 + i] > 0.01) return i + 0.5;
    return 0;
  };
  const start = front();
  let far = start,
    when = 0;
  for (let t = 0; t < 40; t += 1 / 30) {
    s.step(1 / 30);
    const f = front();
    if (f > far) {
      far = f;
      when = t;
    }
  }
  healthy(s);
  assert.ok(far > dryAt + 3, `ran up to ${far}`);
  assert.ok((far - dryAt) * 0.08 < 1.8, `no higher than its energy allows: ${(far - dryAt) * 0.08} m`);
  assert.ok(front() < far - 2, `came back: ${front()} from ${far} at ${when}`);
});

test('backwash leaves by the lowest ground', () => {
  const channel = (x: number, z: number) => beach(x) + 0.5 * Math.exp(-(((z - 32) / 4) ** 2));
  const s = make(channel, { soak: 0 });
  for (let j = 0; j < 64; j++) for (let i = 34; i < 44; i++) s.h[j * 64 + i] += 0.2;
  let low = 0,
    high = 0;
  for (let t = 0; t < 8; t += 1 / 30) {
    s.step(1 / 30);
    low += Math.max(0, -s.u[32 * 64 + 30] * s.h[32 * 64 + 31]);
    high += Math.max(0, -s.u[8 * 64 + 30] * s.h[8 * 64 + 31]);
  }
  assert.ok(low > high * 1.5, `channel ${low} vs flank ${high}`);
});

test('sand soaks up the film left on land, and counts it', () => {
  const s = make(beach);
  for (let j = 0; j < 64; j++) s.h[j * 64 + 40] = 0.004;
  const v0 = s.volume();
  run(s, 20);
  healthy(s);
  assert.ok(s.soaked > 0);
  assert.ok(Math.abs(s.volume() + s.soaked - v0) < 1e-6, 'all water accounted for');
});

const total = (a: Float64Array) => a.reduce((p, q) => p + q, 0);
function centre(s: Surf) {
  let m = 0,
    x = 0,
    z = 0;
  const n = s.m,
    f = s.fresh;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = f[j * n + i];
      m += a;
      x += a * (i + 0.5) * s.fine;
      z += a * (j + 0.5) * s.fine;
    }
  return { m: m * s.fine * s.fine, x: x / m, z: z / m };
}

test('foam is carried by the water', () => {
  const s = make(() => 3, { life: [1e9, 1e9] });
  s.splat(20, 24, 3, 0.8);
  s.u.fill(1.5);
  s.v.fill(0.5);
  const a = centre(s);
  for (let t = 0; t < 8 - 1e-9; t += 0.05) s.stepFoam(0.05);
  const b = centre(s);
  assert.ok(Math.abs(b.x - a.x - 12) < 0.8, `x moved ${b.x - a.x}`);
  assert.ok(Math.abs(b.z - a.z - 4) < 0.4, `z moved ${b.z - a.z}`);
  assert.ok(Math.abs(b.m - a.m) / a.m < 0.08, `amount ${a.m} -> ${b.m}`);
  assert.ok(Math.max(...s.fresh) > 0.5, `not smeared away: ${Math.max(...s.fresh)}`);
});

test('foam fades: white water first, the lace outlives it', () => {
  const s = make(() => 3);
  s.splat(32, 32, 4, 1);
  const at = () => s.foamAt(32, 32);
  let last = at().fresh + at().old;
  for (let t = 0; t < 8; t += 0.05) {
    s.stepFoam(0.05);
    const f = at(),
      now = f.fresh + f.old;
    assert.ok(now <= last + 1e-4 && f.fresh >= 0 && f.old >= 0);
    last = now;
  }
  assert.ok(at().fresh < 0.25 && at().old > at().fresh, `${JSON.stringify(at())}`);
  for (let t = 0; t < 90; t += 0.05) s.stepFoam(0.05);
  assert.equal(total(s.fresh) + total(s.old), 0);
});

test('foam gathers where the water runs together', () => {
  const s = make(() => 3, { life: [1e9, 1e9] });
  s.splat(32, 32, 8, 0.3);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) s.u[j * 64 + i] = i < 32 ? 0.5 : -0.5;
  for (let t = 0; t < 4; t += 0.05) s.stepFoam(0.05);
  assert.ok(s.foamAt(32, 32).fresh > 0.45, `${s.foamAt(32, 32).fresh}`);
});

test('sand stays wet for a while after the water has gone', () => {
  const s = make(beach);
  for (let j = 0; j < 64; j++) s.h[j * 64 + 35] = 0.2;
  s.stepFoam(0.05);
  assert.ok(s.wetAt(35.5, 32) > 0.95);
  for (let j = 0; j < 64; j++) s.h[j * 64 + 35] = 0;
  for (let t = 0; t < 8; t += 0.05) s.stepFoam(0.05);
  const w = s.wetAt(35.5, 32);
  assert.ok(w > 0.4 && w < 0.9, `still damp: ${w}`);
  for (let t = 0; t < 180; t += 0.1) s.stepFoam(0.1);
  assert.ok(s.wetAt(35.5, 32) < 0.02);
  assert.equal(s.wetAt(50, 32), 0, 'never wetted sand stays dry');
});

test('an impact makes foam and a ring of small waves without adding water', () => {
  const s = make(() => 1.5, { soak: 0 }),
    v0 = s.volume();
  s.impact({ x: 32, z: 32, t: 0, energy: 4000, vx: 3, vz: 0 });
  assert.ok(Math.abs(s.volume() - v0) < 1e-6);
  assert.ok(s.foamAt(32, 32).fresh > 0.5);
  run(s, 1);
  assert.ok(maxSpeed(s) > 0.05);
  assert.ok(Math.abs(s.volume() - v0) / v0 < 1e-9);
  s.impact({ x: -500, z: 9, t: 0, energy: 4000, vx: 0, vz: 0 }); // outside the window: nothing
  healthy(s);
});

test('moving the window keeps what is where', () => {
  const s = make(beach);
  s.splat(30, 30, 3, 0.7);
  const f = s.foamAt(30, 30).fresh,
    d = s.depthAt(20.5, 30.5);
  assert.equal(s.follow(32, 32), false);
  assert.equal(s.follow(44, 26), true);
  assert.ok(Math.abs(s.foamAt(30, 30).fresh - f) < 1e-6);
  assert.ok(Math.abs(s.depthAt(20.5, 30.5) - d) < 1e-9);
  healthy(s);
});

// A plain wave train standing in for oceanWaves.sample.
const stub = (x: number, z: number, t: number) => {
  const p = 0.2 * x - 0.9 * t,
    y = 0.45 * Math.sin(-p);
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    H: 0.9,
    h: beach(x),
    c: 4.5,
    breaking: beach(x) < 1.3 && beach(x) > 0.4 && y > 0.3 ? 1 : 0,
    age: 0,
    dirx: 1,
    dirz: 0,
  };
};

test('waves coming in from deep water make swash, backwash, foam and wet sand', () => {
  const s = make(beach);
  const reach: number[] = [];
  let t = 0;
  for (let i = 0; i < 60 * 40; i++) {
    t += 1 / 60;
    s.update(1 / 60, t, stub);
    if (i % 15 === 0 && t > 15) {
      let x = 63;
      while (x > 0 && s.h[32 * 64 + x] < 0.015) x--;
      reach.push(x);
    }
  }
  healthy(s);
  assert.ok(Math.max(...reach) > 26, `above the still line: ${Math.max(...reach)}`);
  assert.ok(
    Math.max(...reach) - Math.min(...reach) >= 3,
    `goes up and down: ${Math.min(...reach)}..${Math.max(...reach)}`,
  );
  assert.ok(total(s.fresh) + total(s.old) > 10, 'foam');
  assert.ok(s.wetAt(26, 32.5) > 0.3, 'wet sand');
});

test('numbers for the card', () => {
  const s = make(beach),
    p = s.pack();
  assert.equal(p.state.length, 64 * 64 * 4);
  assert.equal(p.foam.length, 128 * 128 * 4);
  assert.ok(Math.abs(p.state[1] - s.h[0]) < 1e-6);
  assert.match(SURF_GLSL, /surfState/);
  assert.equal(typeof surfTextures, 'function');
});

test('where a lip lands, seed() keeps away for a while, so the foam is not made twice', () => {
  const s = make(() => 1.5, { quiet: 5 }),
    breaking = (x: number, z: number) => ({ x, y: 0, z, breaking: 1 });
  s.impact({ x: 32, z: 32, t: 100, energy: 4000 });
  s.fresh.fill(0);
  for (let i = 0; i < 40; i++) s.seed(1 / 15, 101, breaking);
  assert.ok(s.foamAt(32, 32).fresh < 0.01, `${s.foamAt(32, 32).fresh}`);
  assert.ok(total(s.fresh) > 10, 'elsewhere it still does');
  for (let i = 0; i < 40; i++) s.seed(1 / 15, 106, breaking);
  assert.ok(s.foamAt(32, 32).fresh > 0.2, 'and comes back');
});
