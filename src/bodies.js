import { WORLDS } from './worlds.js';
import { SMALL_WORLDS } from './smallworlds.js';

export const AU = 1.495978707e11, C = 299792458;
const exp = (P0, H, T, M) => (h) => { const P = P0 * Math.exp(-h / H); return { T, P, rho: P * M / (8.314 * T) }; };
const table = (rows, M) => (h) => {
  const k = h / 1000, n = rows.length;
  let i = 0; while (i < n - 2 && k > rows[i + 1][0]) i++;
  const [a, b] = [rows[i], rows[i + 1]], t = Math.max(-1, (k - a[0]) / (b[0] - a[0]));
  const P = Math.exp(Math.log(a[1]) + (Math.log(b[1]) - Math.log(a[1])) * t), T = a[2] + (b[2] - a[2]) * Math.min(1, t);
  return { T, P, rho: P * M / (8.314 * T) };
};
// The fast spin makes the gas giants flat. shape: [radius at the equator, radius at the poles (both at 1 bar, IAU), mass times G, J2 = how much the bulge bends the gravity (NASA/JPL)]. R stays the mean radius.
// Gas giants: altitude is measured from the 1-bar level; below it the gas warms along an adiabat.
const giantAir = (T1, H, lapse, M) => (h) => {
  const T = h < 0 ? T1 - h / 1000 * lapse : T1, P = h < 0 ? 1e5 * (T / T1) ** 3.4 : 1e5 * Math.exp(-h / H);
  return { T, P, rho: P * M / (8.314 * T) };
};

// 1976 US Standard Atmosphere up to 86 km, then an exponential tail.
const ISA = [[0, 288.15, -0.0065, 101325], [11000, 216.65, 0, 22632.1], [20000, 216.65, 0.001, 5474.89], [32000, 228.65, 0.0028, 868.02], [47000, 270.65, 0, 110.91], [51000, 270.65, -0.0028, 66.94], [71000, 214.65, -0.002, 3.956]];
const earthAir = (z) => {
  const h = Math.max(-500, z) * 6356766 / (6356766 + Math.max(-500, z)), g = 0.0341632;
  if (z > 86000) { const P = 0.373 * Math.exp(-(z - 86000) / 6500); return { T: Math.min(900, 187 + Math.max(0, z - 100000) * 0.008), P, rho: P / (287 * 187) }; }
  let L = ISA[0]; for (const l of ISA) if (h >= l[0]) L = l;
  const T = L[1] + L[2] * (h - L[0]), P = L[2] ? L[3] * (L[1] / T) ** (g / L[2]) : L[3] * Math.exp(-g * (h - L[0]) / L[1]);
  return { T, P, rho: P / (287.05 * T) };
};

/**
 * Colours of air are scattering coefficients per km (ray, mie) with scale heights in km.
 * top: height in km above which the air is treated as gone.
 */
export const SOL = [
  { name: 'Mercury', type: 'rock', R: 2439700, gravity: 3.7, terrain: 'mercury', dem: 'mercury', seed: 3, map: 'mercury', sat: 0.6, gain: 0.8, rock: '#6e675f', surfaceT: [100, 700], glint: '#c9beb0',
    facts: 'No air and no weather. It is about 430 °C by day and -180 °C at night.' },
  { name: 'Venus', type: 'rock', R: 6051800, gravity: 8.87, terrain: 'venus', dem: 'venus', seed: 9, map: 'venus', sat: 0.8, gain: 0.7, rock: '#6b4a30', glint: '#fff1cf',
    air: table([[0, 9.21e6, 735], [10, 4.74e6, 658], [20, 2.25e6, 580], [30, 9.85e5, 495], [40, 3.5e5, 416], [50, 1.066e5, 348], [60, 23570, 263], [70, 3690, 230], [80, 476, 197], [90, 37, 169], [100, 2.7, 175]], 0.0434),
    atmo: { ray: [0.0035, 0.0045, 0.006], HR: 15.9, mie: [0.03, 0.021, 0.009], ext: [0.032, 0.026, 0.018], HM: 14, g: 0.6, top: 110, amb: [0.34, 0.21, 0.09], under: [1.0, 0.62, 0.26] },
    clouds: { alt: 62, cover: 1, map: 'venus_clouds', tint: [1.0, 0.93, 0.76] },
    facts: 'The air presses as hard as 900 m of ocean and is hot enough to melt lead.' },
  { name: 'Earth', type: 'rock', R: 6371000, gravity: 9.81, terrain: 'earth', dem: 'earth', seed: 11, map: 'earth', night: 'earth_night', sat: 1.15, gain: 1.25, rock: '#6f675d', liquid: 1, glint: '#a9ccff',
    air: earthAir,
    atmo: { ray: [0.0058, 0.0135, 0.0331], HR: 8.4, mie: [0.0035, 0.0035, 0.0035], ext: [0.0039, 0.0039, 0.0039], HM: 1.3, g: 0.78, top: 100, amb: [0.17, 0.25, 0.4] },
    clouds: { alt: 6, cover: 0, map: 'earth_clouds', live: true, tint: [1, 1, 1] },
    facts: 'Half of the air is below 5.5 km. Space officially starts at 100 km.' },
  { name: 'Moon', type: 'rock', R: 1737400, moonOf: 'Earth', gravity: 1.62, terrain: 'moon', dem: 'moon', seed: 5, map: 'moon', sat: 0.35, gain: 0.85, rock: '#77746f', surfaceT: [120, 390], glint: '#dddddd',
    facts: 'With no air the sky is black even at midday, and shadows are sharp.' },
  { name: 'Mars', type: 'rock', R: 3389500, gravity: 3.71, terrain: 'mars', dem: 'mars', seed: 23, map: 'mars', sat: 0.68, gain: 0.95, rock: '#7d4a33', glint: '#ffb08a',
    air: (h) => { const T = Math.max(140, h > 7000 ? 249.7 - 0.00222 * h : 242.1 - 0.000998 * h), P = 699 * Math.exp(-0.00009 * h); return { T, P, rho: P / (192.1 * T) }; },
    atmo: { ray: [0.0003, 0.0006, 0.0013], HR: 11.1, mie: [0.030, 0.0215, 0.0125], ext: [0.031, 0.027, 0.0225], HM: 11.1, g: 0.55, top: 90, amb: [0.28, 0.2, 0.13] },
    facts: 'Olympus Mons rises 21 km. The air is under 1% of Earth’s, and sunsets are blue.' },
  { name: 'Jupiter', type: 'giant', R: 69911000, shape: [71492000, 66854000, 1.26686534e17, 0.014696], gravity: 24.79, map: 'jupiter', deep: [0.32, 0.17, 0.08], glint: '#ffe6c4',
    air: giantAir(165, 27000, 1.9, 0.0022), atmo: { ray: [0.0011, 0.0018, 0.0034], HR: 27, top: 260 },
    facts: 'There is no ground: only gas that gets hotter and heavier until it crushes you. It turns once in 10 hours, which makes it 9,300 km wider than it is tall.' },
  { name: 'Saturn', type: 'giant', R: 58232000, shape: [60268000, 54364000, 3.7931208e16, 0.016291], gravity: 10.44, map: 'saturn', deep: [0.36, 0.25, 0.1], ring: { inner: 74500000, outer: 140220000 }, pole: [40.589, 83.537], glint: '#ffeec2',
    air: giantAir(134, 59500, 0.7, 0.0021), atmo: { ray: [0.0008, 0.0011, 0.0014], HR: 59, top: 480 },
    facts: 'The rings span 280,000 km but are mostly only about 10 m thick. The planet spins so fast that it is 10% wider than it is tall.' },
  { name: 'Uranus', type: 'giant', R: 25362000, shape: [25559000, 24973000, 5.793951e15, 0.003511], gravity: 8.87, map: 'uranus', deep: [0.06, 0.2, 0.25], glint: '#c4f4ff',
    air: giantAir(76, 27700, 0.7, 0.0026), atmo: { ray: [0.0012, 0.0036, 0.0052], HR: 27, top: 260 },
    facts: 'The coldest air of any planet, down to -224 °C.' },
  { name: 'Neptune', type: 'giant', R: 24622000, shape: [24764000, 24341000, 6.835100e15, 0.003536], gravity: 11.15, map: 'neptune', deep: [0.02, 0.07, 0.24], glint: '#9dbcff',
    air: giantAir(72, 20000, 0.85, 0.0026), atmo: { ray: [0.0012, 0.003, 0.0072], HR: 20, top: 200 },
    facts: 'The fastest winds in the solar system, over 2,000 km/h.' },
  ...SMALL_WORLDS,
  { name: 'Sun', type: 'sun', R: 695700000, gravity: 274, facts: '5,500 °C at the surface, 15 million °C in the core. Your shield lets you fly inside; with safety off you melt.' },
  { name: 'Black hole', type: 'hole', R: 1.27e10, gravity: 3.54e6, facts: 'It has the mass of Sagittarius A*, 4.3 million Suns. Its gravity bends light around it.' },
];

// The six original worlds, now 5,000 times wider, orbiting a star in the second galaxy.
const NOVA_T = { Verdia: 291, Luna: 230, Rustara: 312, Glacius: 238, Infernis: 640, Xenia: 285 };
const NOVA_POS = { Verdia: [0, 0, 1.2e11], Luna: [1.1e8, 2.5e7, 1.2e11 - 1.6e8], Rustara: [1.5e11, 4e9, 7e10], Glacius: [-2.4e11, -5e9, 1.6e11], Infernis: [-5e10, 1e9, -4.5e10], Xenia: [1.1e11, -6e9, -1.7e11] };
export const NOVA = [
  ...WORLDS.map((w) => {
    const t = w.atmo?.color, R = w.R * 5000, name = w.name === 'Luna' ? 'Selene' : w.name;
    return {
      name, type: 'rock', R, pos: NOVA_POS[w.name], gravity: w.gravity * 0.55, terrain: 'nova', world: w.name, seed: w.seed, rock: w.rock, gain: 1, sat: 1,
      liquid: w.liquid ? (w.liquid.glow ? 2 : 1) : 0, liquidColor: w.liquid?.color, glint: '#ffffff', surfaceT: [NOVA_T[w.name], NOVA_T[w.name]],
      air: t && exp(101325 * w.atmo.density, 8500, NOVA_T[w.name], 0.029),
      atmo: t && { ray: t.map((c) => c * 0.03 * w.atmo.density), HR: 8.5, mie: w.atmo.fog.map((c) => c * 0.006), ext: [0.006, 0.006, 0.006], HM: 2, g: 0.7, top: 95, amb: t.map((c) => 0.12 + c * 0.25) },
      facts: 'An uncharted world in the second galaxy.',
    };
  }),
  { name: 'Colossus', type: 'giant', R: 92000000, pos: [-3.4e11, 2e10, -2.2e11], gravity: 20, map: 'jupiter', deep: [0.3, 0.14, 0.12], ring: { inner: 124000000, outer: 220000000, tilt: 20 }, glint: '#ffd9b0',
    air: giantAir(150, 30000, 1.5, 0.0022), atmo: { ray: [0.002, 0.0015, 0.003], HR: 30, top: 260 }, facts: 'A ringed giant larger than Jupiter.' },
  { name: 'Nova', type: 'sun', R: 800000000, gravity: 200, facts: 'The star of the second galaxy.' },
  { name: 'Black hole', type: 'hole', R: 1.27e10, pos: [5.5e11, 6e10, 1.2e12], gravity: 0, facts: 'The way back to the solar system.' },
];
/** Direction of the bright spiral galaxy in the solar system sky. The black hole sits in front of it. */
export const GALAXY_DIR = [0.62, 0.2, 0.76];
