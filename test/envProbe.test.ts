import assert from 'node:assert/strict';
import test from 'node:test';
import { changed, DISC, envColor, faceDir, type SkyInput, skyEnv } from '#atmosphere/envProbe.ts';
import type { Triple } from '#core/types.ts';

const up: Triple = [0, 1, 0],
  sunAt = (deg: number): Triple => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0];
const earth = (deg: number, o: Partial<SkyInput> = {}) =>
  skyEnv({ up, sunDir: sunAt(deg), R: 6371, h: 0, air: [0.17, 0.25, 0.4], thick: 1, ...o });
const sum = (c: Triple) => c[0] + c[1] + c[2];

test('noon: blue zenith, darker ground, bright Sun disc', () => {
  const e = earth(60),
    top = envColor(up, e),
    sun = envColor(sunAt(60), e),
    down = envColor([0, -1, 0], e);
  assert.ok(top[2] > top[0] * 1.5);
  assert.ok(sum(sun) > 10);
  assert.ok(sum(down) < sum(envColor(sunAt(2), e)));
});
test('the disc takes the colour of the star', () => {
  const c = envColor(sunAt(40), earth(40, { star: [1, 0.5, 0.2] }));
  assert.ok(c[0] > c[1] && c[1] > c[2]);
  assert.ok(sum(envColor(sunAt(40 + DISC * 200), earth(40))) < 3);
});
test('sunset is warm toward the Sun only', () => {
  const e = earth(3, { sun: [1, 0.55, 0.25] }),
    to = envColor(sunAt(12), e),
    away = envColor([-Math.cos(0.2), Math.sin(0.2), 0], e);
  assert.ok(to[0] > to[2]);
  assert.ok(to[0] > away[0] * 1.5);
});
test('night is dark, eclipse removes the disc', () => {
  assert.ok(sum(envColor(up, earth(-40))) < 0.06);
  assert.ok(sum(envColor(sunAt(50), earth(50, { open: 0 }))) < 0.5);
});
test('the ground hides the Sun below the horizon, altitude lowers the horizon', () => {
  assert.ok(sum(envColor(sunAt(-20), earth(-20))) < 0.2);
  const low: Triple = [Math.cos(0.3), -Math.sin(0.3), 0];
  const high = earth(30, { h: 2000, thick: 0 });
  assert.ok(high.dip > 0.6);
  assert.ok(sum(envColor(low, high)) < 0.2); // black space where the ground was
});
test('deep space has no ground', () => {
  const e = skyEnv({ up, sunDir: sunAt(-60) });
  assert.ok(sum(envColor(sunAt(-60), e)) > 10);
});
test('all directions are finite and not negative', () => {
  for (const e of [earth(90), earth(0), earth(-90), skyEnv({ up, sunDir: up })])
    for (let f = 0; f < 6; f++)
      for (const s of [-1, 0, 1])
        for (const t of [-1, 0, 1])
          for (const v of envColor(faceDir(f, s, t), e)) assert.ok(Number.isFinite(v) && v >= 0);
});
test('repaints only on noticeable change', () => {
  assert.ok(changed(null, earth(30)));
  assert.ok(!changed(earth(30), earth(30.3)));
  assert.ok(changed(earth(30), earth(33)));
  assert.ok(changed(earth(30), earth(30, { dim: 0.3 })));
});
