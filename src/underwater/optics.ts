// The liquid as a volume: what it is and what it does to light. Pure module. Lengths in metres, coefficients per metre,
// colours linear [red, green, blue] at 680, 550, 440 nm (as water.js and air.js).
import { pureWater, snell, waterOptics } from '../water/water.js';
import type { Medium, MediumOptics, Rgb, Submersion } from './types.ts';

const G = 9.81;
// Scattering of the whole sphere, from water.js: its backscatter is half of the water's own scattering and 1.8 % of the particles'.
function seaWater(turbid: number): MediumOptics {
  const o: { a: Rgb; bb: Rgb } = waterOptics(turbid),
    w: { bb: Rgb } = pureWater();
  return { a: o.a, bb: o.bb, s: o.bb.map((v, i) => 2 * w.bb[i] + ((v - w.bb[i]) / 0.018) * 0.35) }; // 0.35: what is not thrown so nearly ahead that the eye still gets it
}
// g: forwardness of the scattering (Henyey-Greenstein). particles: relative amount of floating matter.
type Derived = 'name' | 'currents' | 'density' | 'ior' | keyof MediumOptics;
/** What tells a medium apart: the rest follows from it, where it is not given. */
type MediumSpec = Omit<Medium, Derived> & Partial<Pick<Medium, Derived>>;
const MEDIA: Record<string, MediumSpec> = {
  clear: {
    turbidity: 0,
    temperature: 26,
    salinity: 35,
    viscosity: 0.00092,
    particles: 0.35,
    depth: 4000,
    chemistry: { pH: 8.1, oxygen: 6.5 },
    g: 0.8,
  },
  coast: {
    turbidity: 0.45,
    temperature: 18,
    salinity: 32,
    viscosity: 0.0011,
    particles: 1,
    depth: 60,
    chemistry: { pH: 8.0, oxygen: 7.2 },
    g: 0.75,
  },
  // Liquid methane and ethane at 93 K, as on Titan: clear, hazed with tholins that eat blue.
  methane: {
    turbidity: 0.2,
    temperature: -180,
    salinity: 0,
    viscosity: 0.0002,
    particles: 0.5,
    depth: 160,
    chemistry: { methane: 0.75, ethane: 0.2 },
    g: 0.7,
    density: 520,
    ior: 1.28,
    a: [0.09, 0.13, 0.42],
    s: [0.02, 0.028, 0.05],
  },
  // Heavy iron-rich brine of another world.
  brine: {
    turbidity: 0.6,
    temperature: 4,
    salinity: 260,
    viscosity: 0.0025,
    particles: 1.4,
    depth: 300,
    chemistry: { pH: 3.4, iron: 0.4 },
    g: 0.6,
    density: 1210,
    ior: 1.385,
    a: [0.11, 0.075, 0.3],
    s: [0.09, 0.11, 0.14],
  },
};
const isLit = (m: MediumSpec): m is MediumSpec & Medium => [m.a, m.s, m.density, m.ior].every((v) => v !== undefined);
/** A medium by name, with any property overridden. Water gets its index and weight from temperature and salinity, its optics from water.js. */
export function medium(name = 'clear', over: Partial<Medium> = {}): Medium {
  const m: MediumSpec = {
    name,
    ...(MEDIA[name] ?? MEDIA.clear),
    currents: { speed: 0.12, dir: 0.4, turbulence: 0.06 },
    ...over,
  };
  if (m.density === undefined) m.density = 1000 + 0.78 * m.salinity - 0.0045 * (m.temperature - 4) ** 2;
  if (m.ior === undefined) m.ior = 1.333 + 0.000185 * (m.salinity - 0) * 1 - 0.0001 * (m.temperature - 20);
  if (!m.a) Object.assign(m, seaWater(m.turbidity));
  if (!isLit(m)) throw new Error(`medium ${name}: absorption and scattering go together`);
  m.bb ??= m.s.map((v) => v * 0.04);
  return m;
}
export const extinction = (m: Medium): Rgb => m.a.map((a, i) => a + m.s[i]);
/** Beer-Lambert over a way in the liquid. */
export const transmit = (m: Medium, d: number): Rgb => extinction(m).map((c) => Math.exp(-c * Math.max(0, d)));
/** How fast daylight as a whole is lost going down: what is scattered ahead still arrives. */
export const downwelling = (m: Medium): Rgb => m.a.map((a, i) => a + m.bb[i]);
/** What the eye gets of a white thing: sunlight goes `depth` down (at cosine mu), then `view` to the eye. With `lamp` (its distance) the light is a lamp instead. */
type Look = { depth?: number; view?: number; mu?: number; lamp?: number };
export const seen = (m: Medium, { depth = 0, view = 0, mu = 1, lamp = 0 }: Look): Rgb => {
  const kd = downwelling(m),
    c = extinction(m),
    t = transmit(m, view);
  return kd.map((k, i) => (lamp ? Math.exp(-c[i] * lamp) : Math.exp((-k * depth) / mu)) * t[i]);
};
/** Light the water itself sends along a line of length t from `depth`, rising with cosine `up`, for daylight 1 at the surface. */
export const inscatter = (m: Medium, depth: number, t: number, up: number): Rgb => {
  const kd = downwelling(m),
    c = extinction(m);
  return kd.map((k, i) => {
    let a = c[i] - k * up;
    if (Math.abs(a) < 1e-4) a = 1e-4;
    return (
      ((m.s[i] / (4 * Math.PI)) * 1.6 * Math.exp(-k * Math.max(0, depth)) * (1 - Math.exp(-Math.min(60, a * t)))) / a
    );
  });
};
/** Full width in degrees of the cone through which the sky is seen from below a flat surface. */
export const snellWindow = (ior: number) => (2 * Math.asin(1 / ior) * 180) / Math.PI;
export { snell };
/** Where the camera is. `reach`: how far up and down its near plane goes. */
export const submersion = (camY: number, surfaceY: number, reach: number): Submersion =>
  camY - reach > surfaceY ? 'above' : camY + reach < surfaceY ? 'below' : 'crossing';
/** Eyes and cameras follow the light slowly: fast when it brightens, slow in the dark. */
export const adapt = (now: number, target: number, dt: number) => {
  const rate = target < now ? 2.5 : 0.9;
  return Math.exp(Math.log(now) + (Math.log(target) - Math.log(now)) * (1 - Math.exp(-rate * dt)));
};
/** Speed something of density `rho` and size d sinks (positive) or rises in this liquid, m/s: Stokes, held at the speed of turbulent drag. */
export const settling = (m: Medium, rho: number, d: number) => {
  const s = ((rho - m.density) * G * d * d) / (18 * m.viscosity);
  return Math.sign(s) * Math.min(Math.abs(s), Math.sqrt((Math.abs(rho - m.density) / m.density) * G * d * 1.5));
};
