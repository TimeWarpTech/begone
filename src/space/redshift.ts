// What a long way does to light: space stretches the light of far galaxies, dust in our galaxy reddens far stars.
// Pure: nothing it imports runs. Places are light years from the Sun on the axes of the stars, as in cosmos.js. Colours are factors on the colour you already have.
import type { Triple } from '#core/types.ts';
import type { Veil } from './types.ts';

const C = 299792.458,
  H0 = 70,
  OM = 0.3,
  OR = 9e-5,
  HUBBLE = (C / H0) * 3261564; // c / H0 in light years
const WAVE = [610e-9, 550e-9, 465e-9],
  LUM = [0.2126, 0.7152, 0.0722],
  lum = (c: number[]) => c[0] * LUM[0] + c[1] * LUM[1] + c[2] * LUM[2];

// ---------- galaxies ----------
// Comoving distance for each z in a flat universe, in steps of ln(1 + z). Close by this is Hubble's law: z = H0 d / c.
const STEP = 0.005,
  TAB: number[] = [0];
for (let u = STEP / 2; u < 14; u += STEP) {
  const a = Math.exp(u);
  TAB.push(TAB[TAB.length - 1] + ((STEP * a) / Math.sqrt(OM * a ** 3 + OR * a ** 4 + 1 - OM - OR)) * HUBBLE);
}
export function zAt(d: number) {
  let lo = 0,
    hi = TAB.length - 1;
  if (d >= TAB[hi]) return Math.expm1(hi * STEP);
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (TAB[m] > d) hi = m;
    else lo = m;
  }
  return Math.expm1((lo + (d - TAB[lo]) / (TAB[hi] - TAB[lo])) * STEP);
}
/** How long the light was on its way, in years, from something that is `d` light years away today. Less than `d`, because space grew meanwhile. */
export function lightTime(d: number) {
  const end = Math.log1p(zAt(d)),
    n = 200,
    h = end / n;
  let s = 0;
  for (let i = 0; i < n; i++) s += 1 / Math.sqrt(0.3 * Math.exp(3 * (i + 0.5) * h) + 0.7);
  return s * h * 13968e6;
}
// The mean warmth of the stars in a galaxy of this type: elliptical and lens, spiral, irregular.
const WARM = [4500, 5500, 7000],
  cls = (t: number) => (t < 1.5 ? 0 : t < 5.5 ? 1 : 2);
// Glow of a black body at T, at z over the glow at rest. A shifted black body with its (1 + z)^-5 is one at T / (1 + z), so this holds all dimming of each patch.
const shifted = (z: number, T: number) =>
  WAVE.map((l) => {
    const x = 0.014388 / (l * T);
    return Math.expm1(x) / Math.expm1(x * (1 + z));
  });
/**
 * A galaxy of type `t` at `d` light years from the eye. `from`: the distance its brightness and size were measured at (0 for invented ones).
 * `rgb`: factor for the brightness of each patch, `size`: factor for its width on the screen, `dm`: magnitudes to add to its total light.
 */
export function galaxyShift(d: number, t: number, from = 0) {
  const z = zAt(d),
    zf = zAt(from),
    T = WARM[cls(t)],
    base = lum(shifted(zf, T)),
    rgb = shifted(z, T).map((f) => f / base),
    size = (1 + z) / (1 + zf);
  return { z, rgb, size, dm: -2.5 * Math.log10(lum(rgb) * size * size) };
}
// A short fit of the colour by z, good to a few percent up to z = 0.6 only: far beyond it grows where it must fade. FIT[class] = [a, b].
export const FIT = WARM.map((T) => {
  const p = shifted(0.2, T).map(Math.log),
    q = shifted(0.5, T).map(Math.log),
    b = p.map((v, c) => (q[c] / 0.5 - v / 0.2) / 0.3);
  return [p.map((v, c) => v / 0.2 - b[c] * 0.2), b];
});
// The graphics card works out the full formula of `shifted`, written so that nothing overflows a float. Only z is fitted:
// z = x + x^2 (a + b x + c x^2 + d x^3), x = d H0 / c, within 0.002 up to 23,000 million light years. Farther out nothing is left to see.
const ZFIT = [0.14132, 0.45804, -0.31112, 0.16932],
  GLOW = WARM.map((T) => WAVE.map((l) => 0.014388 / (l * T)));
const zShort = (x: number) => x + x * x * (ZFIT[0] + x * (ZFIT[1] + x * (ZFIT[2] + x * ZFIT[3])));
/** What GALAXY_GLSL computes for an invented galaxy `d` million light years away: { z, rgb }. */
export const gpuShift = (d: number, t: number) => {
  const z = zShort(d / (HUBBLE / 1e6));
  return { z, rgb: GLOW[cls(t)].map((x) => (Math.exp(-x * z) * (1 - Math.exp(-x))) / (1 - Math.exp(-x * (1 + z)))) };
};
const v3 = (a: number[]) => `vec3(${a.map((v) => v.toFixed(5)).join(', ')})`;
/** vec4 redshift(d, home, t): distances in millions of light years. Returns the factor for the colour (xyz) and for the width (w). */
export const GALAXY_GLSL = `
vec3 shiftRGB(float z, float t){ vec3 x = t < 1.5 ? ${v3(GLOW[0])} : t < 5.5 ? ${v3(GLOW[1])} : ${v3(GLOW[2])}; return exp(-x * z) * (1. - exp(-x)) / (1. - exp(-x * (1. + z))); }
float shiftZ(float x){ return x + x * x * (${ZFIT[0]} + x * (${ZFIT[1]} + x * (${ZFIT[2]} + x * ${ZFIT[3]}))); }
vec4 redshift(float d, float home, float t){ float z = shiftZ(d / ${(HUBBLE / 1e6).toFixed(1)}), zh = shiftZ(home / ${(HUBBLE / 1e6).toFixed(1)});
  return vec4(shiftRGB(z, t) / dot(shiftRGB(zh, t), vec3(${LUM.join(', ')})), (1. + z) / (1. + zh)); }
`;

// ---------- dust in our galaxy ----------
// A flat disc of dust: thins out upwards and outwards. Around the Sun there is a hole in it, the Local Bubble.
/** The place `d` away towards a right ascension and declination, on the axes of the stars. */
export const skyPoint = (ra: number, de: number, d = 1): Triple => {
  const k = Math.PI / 180,
    c = Math.cos(de * k);
  return [c * Math.cos(ra * k) * d, Math.sin(de * k) * d, c * Math.sin(ra * k) * d];
};
const UP = skyPoint(192.8595, 27.1283),
  R0 = 26700,
  MID = skyPoint(266.4168, -29.0078).map((v) => v * R0),
  END = 60000;
const AV = 0.7 / 3261.564,
  HIGH = 360,
  LONG = 11400,
  BUBBLE = 300,
  dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// The part of the line a + t (b - a), t in 0..1, that is inside a ball.
const ball = (a: number[], v: number[], o: number[], r: number): [number, number] => {
  const w = a.map((x, k) => x - o[k]),
    A = dot(v, v),
    B = dot(w, v),
    q = B * B - A * (dot(w, w) - r * r);
  return A > 0 && q > 0 ? [Math.max(0, (-B - Math.sqrt(q)) / A), Math.min(1, (-B + Math.sqrt(q)) / A)] : [0, 0];
};
// Dust between two points of the line, exact upwards, in steps outwards.
const along = (a: number[], v: number[], len: number, t0: number, t1: number, steps: number) => {
  if (!(t1 > t0)) return 0;
  const z0 = dot(a, UP),
    dz = dot(v, UP),
    F = (z: number) => Math.sign(z) * HIGH * (1 - Math.exp(-Math.abs(z) / HIGH)),
    h = (t1 - t0) / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const s = t0 + i * h,
      m = s + h / 2,
      za = z0 + dz * s,
      zb = za + dz * h,
      p = a.map((x, k) => x + v[k] * m - MID[k]),
      up = dot(p, UP),
      R = Math.sqrt(Math.max(0, dot(p, p) - up * up));
    if (R > END) continue;
    sum +=
      (Math.abs(zb - za) > 1 ? (F(zb) - F(za)) / (zb - za) : Math.exp(-Math.abs(z0 + dz * m) / HIGH)) *
      Math.exp((R0 - Math.max(3000, R)) / LONG) *
      h *
      len;
  }
  return sum;
};
/** Magnitudes of V light that dust takes away between two places. */
export function dustColumn(a: Triple, b: Triple) {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    len = Math.hypot(...v);
  if (!len) return 0;
  let [t0, t1] = ball(a, v, MID, END);
  const z = dot(a, UP),
    dz = dot(v, UP); // only the slab near the middle of the disc holds dust
  if (dz) {
    const p = (-8 * HIGH - z) / dz,
      q = (8 * HIGH - z) / dz;
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  } else if (Math.abs(z) > 8 * HIGH) return 0;
  const [h0, h1] = ball(a, v, [0, 0, 0], BUBBLE),
    part = (p: number, q: number) => along(a, v, len, p, q, Math.min(16, 1 + Math.ceil(((q - p) * len) / 1500)));
  return AV * (h1 > h0 ? part(t0, Math.min(t1, h0)) + part(Math.max(t0, h1), t1) : part(t0, t1)); // nothing inside the bubble
}
// Dust by colour (Cardelli, Clayton, Mathis): red, green and blue against V. Blue minus green is the colour excess, AV / 3.1.
const LAW = [0.83, 1, 1.32];
/**
 * A star at `pos` seen from `eye`. The catalogue holds it as seen from `home`, dust included, so only the difference counts.
 * `av`: change in dust in magnitudes, `dm`: add to the magnitude, `rgb`: factor for the colour (same brightness).
 */
export function starShift(eye: Triple, pos: Triple, home: Triple = [0, 0, 0]): Veil & { av: number } {
  const av = dustColumn(eye, pos) - dustColumn(home, pos),
    c = LAW.map((k) => 10 ** (-0.4 * av * (k - 1))),
    y = lum(c);
  return { av, dm: av, rgb: av ? c.map((v) => v / y) : [1, 1, 1] };
}
