import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Triple } from '#core/types.ts';
import { dustColumn, FIT, GALAXY_GLSL, galaxyShift, gpuShift, starShift, zAt } from '#space/redshift.ts';

const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not within ${tol} of ${b}`);
const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const D = Math.PI / 180,
  sky = (ra: number, de: number, d: number): Triple => [
    Math.cos(de * D) * Math.cos(ra * D) * d,
    Math.sin(de * D) * d,
    Math.cos(de * D) * Math.sin(ra * D) * d,
  ];
const centre = (d: number) => sky(266.4168, -29.0078, d),
  pole = (d: number) => sky(192.8595, 27.1283, d),
  anti = (d: number) => centre(-d),
  sun: Triple = [0, 0, 0];

test("z follows Hubble's law nearby and grows to the edge of what can be seen", () => {
  assert.equal(zAt(0), 0);
  near(zAt(100e6), 100e6 / 13968e6, 1e-4); // c / H0 = 13,968 million light years at 70 km/s/Mpc
  near(zAt(3.3e9), 0.25, 0.01);
  let last = 0;
  for (let d = 1e8; d <= 46.5e9; d *= 1.3) {
    const z = zAt(d);
    assert.ok(z > last && Number.isFinite(z));
    last = z;
  }
  assert.ok(zAt(44e9) > 100);
});

test('galaxies near us look unchanged', () => {
  for (const t of [0, 3, 6]) {
    const s = galaxyShift(2.5e6, t);
    for (const c of s.rgb) near(c, 1, 0.002);
    near(s.size, 1, 0.001);
    near(s.dm, 0, 0.002);
  }
});

test('far galaxies turn red and dim', () => {
  for (const t of [0, 3, 6]) {
    const a = galaxyShift(1e9, t),
      b = galaxyShift(4e9, t);
    assert.ok(a.rgb[0] / a.rgb[2] > 1 && b.rgb[0] / b.rgb[2] > a.rgb[0] / a.rgb[2]);
    assert.ok(lum(b.rgb) < lum(a.rgb) && lum(a.rgb) < 1 && b.dm > a.dm && a.dm > 0);
  }
  // at least the energy loss of (1+z)^-4 for each patch of the picture, and more: blue light moves out of sight
  const s = galaxyShift(4e9, 3);
  assert.ok(lum(s.rgb) < (1 + s.z) ** -4 * 1.1);
  near(s.size, 1 + s.z, 1e-9);
  near(s.dm, -2.5 * Math.log10(lum(s.rgb) * s.size ** 2), 1e-9); // total light = surface brightness x area
});

test('a measured galaxy keeps its brightness and size seen from where it was measured, but shows its colour shift', () => {
  const s = galaxyShift(2e9, 0, 2e9);
  near(lum(s.rgb), 1, 1e-9);
  near(s.size, 1, 1e-9);
  near(s.dm, 0, 1e-9);
  assert.ok(s.rgb[0] > 1 && s.rgb[2] < 1);
  assert.ok(lum(galaxyShift(2e8, 0, 2e9).rgb) > 1); // closer than home: brighter than measured
});

test('past the edge nothing is left, without NaN', () => {
  const s = galaxyShift(46e9, 3);
  for (const c of s.rgb) {
    assert.ok(c >= 0 && c < 1e-6 && Number.isFinite(c));
  }
  assert.ok(s.dm > 20 && !Number.isNaN(s.dm));
});

test('the short form for the graphics card agrees with the full spectrum', () => {
  for (const [k, t] of [0, 3, 6].entries())
    for (let d = 0; d <= 7000; d += 500) {
      const x = d / 13968,
        z = x * (1 + 0.3 * x),
        full = galaxyShift(d * 1e6, t);
      near(z, full.z, 0.01 + 0.01 * full.z, 'z');
      FIT[k][0].forEach((a, c) => {
        const f = Math.exp(a * z + FIT[k][1][c] * z * z);
        near(f / full.rgb[c], 1, 0.08, `type ${t}, ${d} Mly, channel ${c}`);
      });
    }
  assert.match(GALAXY_GLSL, /vec4 redshift\(float d, float home, float t\)/);
});

test('the graphics card stays with the full spectrum far away too', () => {
  for (const t of [0, 3, 6])
    for (let d = 0; d <= 46000; d += 250) {
      const full = galaxyShift(d * 1e6, t),
        gpu = gpuShift(d, t);
      if (d <= 23000) near(gpu.z, full.z, 0.003, `z at ${d} Mly`);
      gpu.rgb.forEach((f, c) => {
        near(f, full.rgb[c], d <= 23500 ? 0.03 * full.rgb[c] : 3e-6, `type ${t}, ${d} Mly, channel ${c}`);
      });
    }
});

test('seen from the Sun every star keeps its catalogue colour and brightness', () => {
  for (const p of [sky(101, -16, 8.6), centre(5000), pole(3000), sun]) {
    const s = starShift(sun, p);
    assert.equal(s.av, 0);
    assert.equal(s.dm, 0);
    assert.deepEqual(s.rgb, [1, 1, 1]);
  }
});

test('dust: about 0.7 magnitudes per 1,000 parsecs in the disc, little towards the pole, none close by', () => {
  assert.equal(dustColumn(sun, centre(200)), 0); // inside the Local Bubble
  near(dustColumn(sun, sky(0, 90, 3000)), dustColumn(sky(0, 90, 3000), sun), 1e-9);
  near(dustColumn(sun, anti(3262)), 0.55, 0.15);
  assert.ok(dustColumn(sun, pole(3262)) < 0.12);
  near(dustColumn(sun, pole(3262)), dustColumn(sun, pole(50000)), 0.01);
  const c = dustColumn(sun, centre(26700));
  assert.ok(c > 18 && c < 35, `to the centre: ${c}`); // measured: about 30
  near(dustColumn(sun, anti(2000)) + dustColumn(anti(2000), anti(6000)), dustColumn(sun, anti(6000)), 0.02);
  near(dustColumn(sun, pole(2e7)), dustColumn(sun, pole(50000)), 0.01); // from another galaxy
  assert.ok(dustColumn(anti(2e7), sun) >= 0 && Number.isFinite(dustColumn(anti(2e7), sun)));
});

test('a star seen through more dust than from home turns red and dim', () => {
  const s = starShift(anti(6000), anti(1000)); // nothing in common with the way home
  assert.ok(s.av > 0.3 && s.dm === s.av && s.rgb[0] > 1 && s.rgb[2] < 1);
  near(lum(s.rgb), 1, 1e-9);
});

test('dust already in the catalogue is taken away when you come closer', () => {
  const p = anti(3000),
    s = starShift(anti(2999), p); // next to the star
  near(s.av, -dustColumn(sun, p), 0.01);
  assert.ok(s.dm < 0 && s.rgb[2] > 1 && s.rgb[0] < 1);
});

test('colour excess is AV / 3.1', () => {
  const s = starShift(anti(8000), anti(100)),
    mag = (i: number) => -2.5 * Math.log10(s.rgb[i]);
  near(mag(2) - mag(1), s.av / 3.1, s.av * 0.12); // blue minus green, close to B-V
});
