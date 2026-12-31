// How a water surface bends the view of what lies under it, for the processor and for the graphics card. Pure module.
import { N_WATER } from './water.ts';

const TAU = 2 * Math.PI,
  N2 = N_WATER * N_WATER;
/**
 * Where the light on its way from a thing under water to an eye above it comes through a flat surface: the distance along the surface from the
 * place under the eye. D: distance along the surface to the thing, h: height of the eye over it, d: depth of the thing. Snell's law, by Newton's
 * method from the straight line on: that side is always too near, so it can only come closer.
 */
export function crossing(D: number, h: number, d: number, turns = 4) {
  let x = (D * h) / (h + d);
  for (let i = 0; i < turns; i++) {
    const l = Math.hypot(x, h),
      s = x / l,
      c = Math.sqrt(N2 - s * s);
    x -= (x + (d * s) / c - D) / (1 + (d * N2 * h * h) / (l * l * l * c * c * c));
  }
  return x;
}
/** The same for the graphics card, turn by turn: written out, so that there is no loop to unroll. */
export const CROSSING_GLSL = `
float crossTurn(float x, float D, float h, float d){
  float l = sqrt(x * x + h * h), s = x / l, c = sqrt(${N2} - s * s);
  return x - (x + d * s / c - D) / (1. + d * ${N2} * h * h / (l * l * l * c * c * c));
}
float crossing(float D, float h, float d){ float x = D * h / (h + d); x = crossTurn(x, D, h, d); x = crossTurn(x, D, h, d); x = crossTurn(x, D, h, d); return crossTurn(x, D, h, d); }`;

/** Waves that shake the view. */
export const SHAKES = 6;
type Shake = { k: number; o: number; a: number; dir: number; ph: number };
/**
 * Slopes of the steepest waves as the shader sums them: wave vector in the patch, phase, steepness. `to` turns a direction of the sea's own
 * frame into the patch's; (ox, oz) is the place of the sea's own origin in the patch.
 */
export function packShakes(
  waves: Shake[],
  t: number,
  to: (x: number, z: number) => [number, number],
  ox: number,
  oz: number,
  out: Float32Array,
) {
  out.fill(0);
  [...waves]
    .filter((w) => w.a > 0 && w.k > 0.15 && w.k < 7)
    .sort((p, q) => q.a * q.k - p.a * p.k)
    .slice(0, SHAKES)
    .forEach((w, i) => {
      const [x, z] = to(Math.cos(w.dir) * w.k, Math.sin(w.dir) * w.k);
      out.set([x, z, (w.ph - w.o * t - x * ox - z * oz) % TAU, Math.min(0.12, w.a * w.k)], i * 4);
    });
  return out;
}

/**
 * bendView: where the picture of the place p stands for `eye`: as far behind the surface as it really is, on the line where its light comes out.
 * The hollows of the waves lie further along that line than the flat surface: the picture goes back by as much (uSwell), or it would stand before them.
 * d: its depth. way: how far its light went through the water. uWet: the eye is in the water too, then nothing bends.
 */
export const BEND_GLSL = `
uniform vec3 uUp, uTop, uPx, uPz, uShift; uniform float uWet, uSwell; uniform vec4 uShake[${SHAKES}];
${CROSSING_GLSL}
vec2 shake(vec4 w, vec2 p){ return w.xy * inversesqrt(dot(w.xy, w.xy) + 1e-6) * w.w * cos(dot(w.xy, p) + w.z); }
vec3 bendView(vec3 p, vec3 eye, out float d, out float way){
  d = dot(uTop - p, uUp); way = distance(p, eye); if (uWet > .5) return p;
  way = 0.; if (d <= 0.) return p;
  vec2 at = vec2(dot(p, uPx), dot(p, uPz)) + uShift.xz, s = shake(uShake[0], at) + shake(uShake[1], at) + shake(uShake[2], at) + shake(uShake[3], at) + shake(uShake[4], at) + shake(uShake[5], at);
  vec3 v = p + (uPx * s.x + uPz * s.y) * min(d, 12.) * .25 - eye; float h = max(.05, dot(eye - uTop, uUp)); vec3 along_ = v - uUp * dot(v, uUp);
  float D = max(1e-3, length(along_)), x = crossing(D, h, d); vec3 dir = along_ / D * x - uUp * h;
  way = sqrt((D - x) * (D - x) + d * d); return eye + dir * (1. + way / length(dir) + uSwell / h);
}`;
export const BEND_UNIFORMS = ['uUp', 'uTop', 'uPx', 'uPz', 'uShift', 'uWet', 'uSwell', 'uShake'];
