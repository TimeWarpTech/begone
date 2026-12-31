// One current field for everything that lives or floats: mean flow (tide), orbits of the waves dying with depth, turbulence,
// standing vortices, and what moving bodies drag along. Pure module.
import type { CurrentWave, Field, Sdf, Vec3 } from './types.ts';

const TAU = 2 * Math.PI,
  G = 9.81,
  NW = 4;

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
