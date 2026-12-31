// The water as a liquid that swallows and scatters light: clear blue in the open sea, greener over a shelf. The same numbers colour what is seen
// from above and from inside, so that nothing changes its colour when the eye goes under. Pure module; colours linear, lengths in metres.
import { smooth } from '#core/math.ts';
import type { Triple } from '#core/types.ts';
import { N_WATER, waterOptics } from './water.ts';

const rgb = (f: (i: 0 | 1 | 2) => number): Triple => [f(0), f(1), f(2)];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** How much light clear sea water takes away per metre going down (red, green, blue), measured in the open ocean. */
export const FADE: Triple = [0.33, 0.068, 0.028];
/** What is lost on the way to the eye there, and the light the water sends back (fitted by eye). */
const BEAM: Triple = [0.41, 0.105, 0.062],
  BACK: Triple = [0.0012, 0.0052, 0.0085];
/** Clear coastal water: on a white floor the eye loses the last of it at about 25 m. */
const COAST = waterOptics(0.2).K;
/** The colour of the water over a shallow and a deep bed, as an albedo (fitted to the far sea of nearSea.ts). */
export const VEIL: Triple = [0.014, 0.085, 0.112],
  VEIL_DEEP: Triple = [0.006, 0.045, 0.082];

/** K: lost per metre down, C: lost per metre to the eye, coast: 1 over the shelf, 0 in the open sea. bed: its depth. */
export function liquid(bed: number) {
  const coast = 1 - smooth(60, 160, bed);
  return { coast, K: rgb((i) => mix(FADE[i], COAST[i], coast)), C: rgb((i) => mix(BEAM[i], COAST[i], coast)) };
}
export const veilOver = (depth: number, deep: Triple = VEIL_DEEP) =>
  rgb((i) => mix(VEIL[i], deep[i], smooth(2, 25, depth)));
/**
 * The light that endless water sends to an eye just under the surface that looks level. day: light on the open sea as the under-water shaders
 * take it, all: sunlight and skylight on a level surface as the ground has them, both with the opening of the eye.
 */
export function glowOf(bed: number, day: Triple, all: Triple, deep?: Triple) {
  const { coast } = liquid(bed),
    veil = veilOver(bed, deep);
  return rgb((i) => mix((day[i] * BACK[i]) / BEAM[i], veil[i] * all[i], coast));
}
/** The opening of the eye: at the surface as in the air, then wider with the dark. blue: what is left of the blue light. */
export const opening = (depth: number, blue: number) =>
  1 + (1.7 * Math.min(60, Math.max(blue, 1e-6) ** -0.65) - 1) * smooth(0, 3, depth);

/** Direction towards the Sun as it stands for someone in the water. up, sun: unit. A set Sun stays at the rim of the round window. */
export function sunBelow(sun: Triple, up: Triple): Triple {
  const mu = sun[0] * up[0] + sun[1] * up[1] + sun[2] * up[2],
    flat = rgb((i) => sun[i] - up[i] * mu),
    l = Math.hypot(...flat),
    s = (mu > 0 ? Math.min(1, l) : 1) / N_WATER,
    c = Math.sqrt(1 - s * s);
  return rgb((i) => (flat[i] / (l || 1)) * s + up[i] * c);
}
/** glow: light the water sends along a line of length t that rises with cosine mu. Twin of glowAlong(). */
export const GLOW_GLSL = `
uniform vec3 uSeaK, uSeaC, uSeaV; uniform float uDeep;
vec3 glow(float t, float mu){ vec3 a = max(uSeaC - uSeaK * mu, vec3(1e-4)); return uSeaV * exp(-uSeaK * uDeep) * (1. - exp(-a * t)) * uSeaC / min(a, uSeaC); }`;
export const GLOW_UNIFORMS = ['uSeaK', 'uSeaC', 'uSeaV', 'uDeep'];
export const glowAlong = (V: Triple, K: Triple, C: Triple, deep: number, t: number, mu: number) =>
  rgb((i) => {
    const a = Math.max(C[i] - K[i] * mu, 1e-4);
    return (V[i] * Math.exp(-K[i] * deep) * (1 - Math.exp(-a * t)) * C[i]) / Math.min(a, C[i]);
  });
/** What the water adds to a thing at depth d seen from the air, its light having gone `way` to the surface. */
export const veilAbove = (V: Triple, K: Triple, d: number, way: number) =>
  rgb((i) => V[i] * (1 - Math.exp(-K[i] * (d + way))));

/** The colour of deep water in a picture from space, as the far sea is painted (nearSea.ts), without its red. r, g, b: 0 to 1. */
export function toneOf(r: number, g: number, b: number): Triple {
  const lin = (c: number) => c * c * (c * 0.305 + 0.682) + c * 0.0125,
    l = [lin(r), lin(g), lin(b)],
    grey = l[0] * 0.3 + l[1] * 0.6 + l[2] * 0.1,
    gain = [1.95, 1.72, 1.35],
    lo = [0.006, 0.022, 0.05],
    hi = [0.035, 0.1, 0.13];
  const tone = rgb((i) => Math.min(hi[i], Math.max(lo[i], Math.max(0, mix(grey, l[i], 0.92)) * gain[i] * 0.7)));
  return [Math.min(tone[0], 0.3 * tone[1]), tone[1], tone[2]]; // red seldom comes back from water: in the pictures it is haze and foam
}
