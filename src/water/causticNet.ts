// The moving net of light on the bed: sunlight that small waves gather and spread, worked out from their curvature. Pure module.
// The waves are invented, all directions alike, but they move as water of that length does.
const TAU = 2 * Math.PI,
  G = 9.81,
  BEND = 0.25; // how far a slope of 1 pushes the light aside per metre of depth: 1 - 1/1.333
export const RIPPLES = 8;
/** Wave numbers from 1.1 to 6 per metre, directions turned by the golden angle. */
const WAVES = Array.from({ length: RIPPLES }, (_, i) => {
  const k = 1.1 * (6 / 1.1) ** (i / (RIPPLES - 1)),
    a = i * 2.399963 + 0.4;
  return { x: Math.cos(a) * k, z: Math.sin(a) * k, o: Math.sqrt(G * k), a: 0.062 / k, ph: i * 1.7 };
});
/** The waves at a moment as the shader takes them: wave vector, phase, height. rough: 0 for a mirror, 1 for a light breeze. */
export function packRipples(t: number, rough: number, out: Float32Array) {
  WAVES.forEach((w, i) => {
    out.set([w.x, w.z, (w.ph - w.o * t) % TAU, w.a * rough], i * 4);
  });
  return out;
}
/** Light at a place of the bed, 1 without waves: that of the piece of surface it comes from, by how much its rays run together. */
export function focus(x: number, z: number, depth: number, ripples: Float32Array) {
  const s = Math.min(1.7, depth * BEND);
  let gx = 0,
    gz = 0;
  for (let i = 0; i < ripples.length; i += 4) {
    const c = Math.cos(ripples[i] * x + ripples[i + 1] * z + ripples[i + 2]) * ripples[i + 3];
    gx += ripples[i] * c;
    gz += ripples[i + 1] * c;
  }
  let a = 0,
    b = 0,
    m = 0;
  for (let i = 0; i < ripples.length; i += 4) {
    const h = Math.sin(ripples[i] * (x + gx * s) + ripples[i + 1] * (z + gz * s) + ripples[i + 2]) * ripples[i + 3] * s;
    a += ripples[i] * ripples[i] * h;
    b += ripples[i + 1] * ripples[i + 1] * h;
    m += ripples[i] * ripples[i + 1] * h;
  }
  return Math.min(4, 0.9 / Math.max(0.2, Math.abs((1 + a) * (1 + b) - m * m)));
}
export const NET_GLSL = `
uniform vec4 uRipple[${RIPPLES}];
float focusNet(vec2 p, float depth){
  float s = min(1.7, depth * ${BEND}); vec2 g = vec2(0.); vec3 h = vec3(0.);
  for (int i = 0; i < ${RIPPLES}; i++) { vec4 w = uRipple[i]; g += w.xy * cos(dot(w.xy, p) + w.z) * w.w; }
  p += g * s;
  for (int i = 0; i < ${RIPPLES}; i++) { vec4 w = uRipple[i]; h += vec3(w.xy * w.xy, w.x * w.y) * sin(dot(w.xy, p) + w.z) * w.w * s; }
  return min(4., .9 / max(.2, abs((1. + h.x) * (1. + h.y) - h.z * h.z)));
}`;
