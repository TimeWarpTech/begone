// One current field for everything that lives or floats: mean flow (tide), orbits of the waves dying with depth, turbulence,
// standing vortices, and what moving bodies drag along. CPU and GLSL twin. Pure module.
import { settling } from './optics.ts';
import type { CurrentWave, Field, FieldUniforms, Sdf, Vec3 } from './types.ts';

const TAU = 2 * Math.PI,
  G = 9.81;
export const NW = 4,
  NB = 4;
export { settling };

/** waves: [{ k, o, a, dir, ph }] as in oceanWaves makeSea().waves. */
type FieldOptions = { waves?: CurrentWave[]; flow?: number; dir?: number; turbulence?: number };
export function makeField(seed = 1, { waves, flow = 0.12, dir = 0.4, turbulence = 0.06 }: FieldOptions = {}): Field {
  const w = (waves ?? [{ k: 0.09, o: Math.sqrt(G * 0.09), a: 0.35, dir: 0.2, ph: seed % TAU }])
    .filter((q) => q.a > 0)
    .sort((p, q) => q.a / q.k ** 0.5 - p.a / p.k ** 0.5)
    .slice(0, NW);
  return { waves: w, flow: [Math.cos(dir) * flow, 0, Math.sin(dir) * flow], turbulence, seed, bodies: [] };
}
// A sum of curls: it swirls and never piles water up.
const curl = (x: number, y: number, z: number, t: number): Vec3 => [
  Math.sin(y * 0.71 + t * 0.53) + Math.cos(z * 1.13 - t * 0.31),
  Math.sin(z * 0.83 - t * 0.47) * 0.45 + Math.cos(x * 0.97 + t * 0.29) * 0.45,
  Math.sin(x * 0.67 + t * 0.41) + Math.cos(y * 1.27 - t * 0.37),
];
export function current(f: Field, x: number, y: number, z: number, t: number, out: Vec3 = [0, 0, 0]): Vec3 {
  let [vx, vy, vz] = f.flow;
  for (const w of f.waves) {
    const dx = Math.cos(w.dir),
      dz = Math.sin(w.dir),
      p = w.k * (dx * x + dz * z) - w.o * t + w.ph,
      u = w.a * w.o * Math.exp(w.k * Math.min(0, y)),
      c = Math.cos(p) * u;
    vx += dx * c;
    vz += dz * c;
    vy += Math.sin(p) * u;
  }
  const n = curl(x, y, z, t),
    m = curl(x * 0.21 + 9, y * 0.21, z * 0.21, t * 0.4);
  vx += (n[0] + 2 * m[0]) * f.turbulence;
  vy += (n[1] + m[1]) * f.turbulence;
  vz += (n[2] + 2 * m[2]) * f.turbulence;
  for (const b of f.bodies) {
    const k = Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2 + (z - b.z) ** 2) / (b.r * b.r * 2.5));
    vx += b.vx * k;
    vy += b.vy * k;
    vz += b.vz * k;
  }
  out[0] = vx;
  out[1] = vy;
  out[2] = vz;
  return out;
}
/** Flow bent along rock: near a surface the part into it is taken out. `sdf` positive in the water. */
export function deflect(sdf: Sdf, x: number, y: number, z: number, v: Vec3, reach = 1.5): Vec3 {
  const d = sdf(x, y, z);
  if (d > reach) return v;
  const e = 0.2,
    n = [sdf(x + e, y, z) - d, sdf(x, y + e, z) - d, sdf(x, y, z + e) - d],
    l = Math.hypot(...n) || 1,
    k = 1 - Math.max(0, d) / reach;
  const into = Math.min(0, (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / l);
  for (let i = 0; i < 3; i++) v[i] -= (n[i] / l) * into * k;
  return v;
}
export function packField(
  f: Field,
  out: FieldUniforms = {
    uCurFlow: new Float32Array(4),
    uCurW: new Float32Array(NW * 4),
    uCurP: new Float32Array(NW * 4),
    uCurB: new Float32Array(NB * 4),
    uCurV: new Float32Array(NB * 4),
  },
): FieldUniforms {
  out.uCurFlow.set([...f.flow, f.turbulence]);
  out.uCurW.fill(0);
  out.uCurP.fill(0);
  out.uCurB.fill(0);
  out.uCurV.fill(0);
  f.waves.forEach((w, i) => {
    out.uCurW.set([Math.cos(w.dir) * w.k, Math.sin(w.dir) * w.k, w.o, w.a * w.o], i * 4);
    out.uCurP.set([w.ph, w.k, 0, 0], i * 4);
  });
  f.bodies.slice(0, NB).forEach((b, i) => {
    out.uCurB.set([b.x, b.y, b.z, b.r], i * 4);
    out.uCurV.set([b.vx, b.vy, b.vz, 0], i * 4);
  });
  return out;
}
export const FIELD_UNIFORMS = ['uCurFlow', 'uCurW', 'uCurP', 'uCurB', 'uCurV'];
export const FIELD_GLSL = `
uniform vec4 uCurFlow, uCurW[${NW}], uCurP[${NW}], uCurB[${NB}], uCurV[${NB}];
vec3 curlF(vec3 p, float t){ return vec3(sin(p.y*.71+t*.53)+cos(p.z*1.13-t*.31), sin(p.z*.83-t*.47)*.45+cos(p.x*.97+t*.29)*.45, sin(p.x*.67+t*.41)+cos(p.y*1.27-t*.37)); }
vec3 currentAt(vec3 p, float t){
  vec3 v = uCurFlow.xyz;
  for (int i = 0; i < ${NW}; i++) {
    vec4 w = uCurW[i]; float k = uCurP[i].y; if (k <= 0.) continue;
    float a = dot(w.xy, p.xz) - w.z * t + uCurP[i].x, u = w.w * exp(k * min(0., p.y)); vec2 d = w.xy / k;
    v += vec3(d.x * cos(a), sin(a), d.y * cos(a)) * u;
  }
  vec3 n = curlF(p, t), m = curlF(vec3(p.x*.21+9., p.y*.21, p.z*.21), t*.4);
  v += (n + m * vec3(2.,1.,2.)) * uCurFlow.w;
  for (int i = 0; i < ${NB}; i++) { float r = uCurB[i].w; if (r <= 0.) continue; vec3 d = p - uCurB[i].xyz; v += uCurV[i].xyz * exp(-dot(d,d) / (r*r*2.5)); }
  return v;
}`;
