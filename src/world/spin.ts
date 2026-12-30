// How every world turns. Values from the IAU working group on cartographic coordinates (NAIF pck00011).
// Per world: right ascension and declination of the north pole, both with their change in a century, then the angle of longitude 0 at noon on 1 January 2000 and its change per day.

import type { Axes, Triple, TurningDef } from '#core/types.ts';
import { cross, dot } from '#flight/math.ts';
import { moonAt, toEquator } from './orbits.ts';

const R = Math.PI / 180,
  J2000 = 2451545;
const SPIN: Record<string, number[]> = {
  Sun: [286.13, 0, 63.87, 0, 84.176, 14.1844],
  Mercury: [281.0103, -0.0328, 61.4155, -0.0049, 329.5988, 6.1385108],
  Venus: [272.76, 0, 67.16, 0, 160.2, -1.4813688],
  Mars: [317.681, -0.106, 52.886, -0.061, 176.632, 350.891982],
  Jupiter: [268.056595, -0.006499, 64.495303, 0.002413, 284.95, 870.536],
  Saturn: [40.589, -0.036, 83.537, -0.004, 38.9, 810.7939024],
  Uranus: [257.311, 0, -15.175, 0, 203.81, -500.932],
  Neptune: [299.36, 0, 43.46, 0, 249.978, 541.1397757],
  Pluto: [132.993, 0, -6.163, 0, 302.695, 56.3625225],
  Charon: [132.993, 0, -6.163, 0, 122.695, 56.3625225],
  Moon: [269.9949, 0.0031, 66.5392, 0.013, 38.3213, 13.17635815],
  Ceres: [291.418, 0, 66.764, 0, 170.65, 952.1532],
  Vesta: [309.031, 0, 42.235, 0, 285.39, 1617.3329428],
  Pallas: [33, 0, -3, 0, 38, 1105.8036],
  Eros: [11.35, 0, 17.22, 0, 326.07, 1639.38864745],
};
// Hours for one turn. The direction of their pole is not well known, so here it stands upright on the paths of the planets.
const HOURS: Record<string, number> = {
  Hygiea: 13.83,
  Bennu: -4.296,
  Ryugu: -7.633,
  Haumea: 3.915,
  Makemake: 22.83,
  Eris: 379,
  Halley: 52.8,
};
const unit = (a: Triple, k = 1): Triple => {
  const l = k / Math.hypot(...a);
  return [a[0] * l, a[1] * l, a[2] * l];
};
/** The axes of a world among the stars (Earth's equator of 2000): longitude 0, 90° east and the north pole. `spin` is the angle of the Earth. */
export function axesOf(def: TurningDef, jd: number, spin = 0): Axes {
  const n = def.name,
    d = jd - J2000,
    T = d / 36525;
  if (n === 'Earth')
    return [
      [Math.cos(spin), Math.sin(spin), 0],
      [-Math.sin(spin), Math.cos(spin), 0],
      [0, 0, 1],
    ];
  const q = SPIN[n];
  if (!q && def.moonOf) {
    // large moons always show their planet the same face
    const r = toEquator(moonAt(n, jd)),
      Z = unit(cross(r, toEquator(moonAt(n, jd + 0.01)))),
      X = unit(r, -1),
      up: Triple = Z[2] * Math.cos(23.43928 * R) - Z[1] * Math.sin(23.43928 * R) < 0 ? [-Z[0], -Z[1], -Z[2]] : Z;
    return [X, cross(up, X), up];
  }
  let ra: number, dec: number, w: number;
  if (q) {
    ra = q[0] + q[1] * T;
    dec = q[2] + q[3] * T;
    w = q[4] + q[5] * d;
    if (n === 'Neptune') {
      const N = (357.85 + 52.316 * T) * R;
      ra += 0.7 * Math.sin(N);
      dec -= 0.51 * Math.cos(N);
      w -= 0.48 * Math.sin(N);
    }
    if (n === 'Moon') {
      const E = [
          125.045 - 0.0529921 * d,
          250.089 - 0.1059842 * d,
          260.008 + 13.0120009 * d,
          176.625 + 13.3407154 * d,
          357.529 + 0.9856003 * d,
          311.589 + 26.4057084 * d,
          134.963 + 13.064993 * d,
        ].map((v) => v * R),
        s = E.map(Math.sin),
        c = E.map(Math.cos);
      ra += -3.8787 * s[0] - 0.1204 * s[1] + 0.07 * s[2] - 0.0172 * s[3] + 0.0072 * s[5];
      dec += 1.5419 * c[0] + 0.0239 * c[1] - 0.0278 * c[2] + 0.0068 * c[3] - 0.0029 * c[5];
      w += 3.561 * s[0] + 0.1208 * s[1] - 0.0642 * s[2] + 0.0158 * s[3] + 0.0252 * s[4] - 0.0066 * s[5] - 0.0047 * s[6];
    }
  } else {
    ra = 270;
    dec = 66.56;
    w = (8640 / (HOURS[n] ?? 10)) * d;
  }
  const A = (ra + 90) * R,
    I = (90 - dec) * R,
    W = (w % 360) * R,
    ca = Math.cos(A),
    sa = Math.sin(A),
    ci = Math.cos(I),
    si = Math.sin(I),
    f = (x: number, y: number, z: number): Triple => [
      ca * x - sa * ci * y + sa * si * z,
      sa * x + ca * ci * y - ca * si * z,
      si * y + ci * z,
    ];
  return [f(Math.cos(W), Math.sin(W), 0), f(-Math.sin(W), Math.cos(W), 0), f(0, 0, 1)];
}
/** Radians per second around the north pole. */
export function rateOf(def: TurningDef) {
  const n = def.name;
  if (n === 'Earth') return 7.2921159e-5;
  if (SPIN[n]) return (SPIN[n][5] * R) / 86400;
  if (HOURS[n]) return (2 * Math.PI) / HOURS[n] / 3600;
  if (!def.moonOf) return 0;
  const jd = 2461402.5,
    a = axesOf(def, jd),
    b = axesOf(def, jd + 0.001);
  return Math.atan2(dot(b[0], a[1]), dot(b[0], a[0])) / 86.4;
}
/** Something counted among the stars, in the game's axes when these belong to `axes`: x to longitude 0, y to the pole, z to 90° east. And back. */
export const into = (axes: Axes, v: Triple): Triple => [dot(v, axes[0]), dot(v, axes[2]), dot(v, axes[1])];
export const outOf = ([X, Y, Z]: Axes, [x, y, z]: Triple): Triple => [
  X[0] * x + Z[0] * y + Y[0] * z,
  X[1] * x + Z[1] * y + Y[1] * z,
  X[2] * x + Z[2] * y + Y[2] * z,
];
