import { AIRS, coefficients, refractivity } from '#atmosphere/air.ts';
import type { Triple } from '#core/types.ts';
import type { Air } from '#types/body.ts';
import { SMALL_WORLDS } from './smallworlds.ts';
import type { BodyDef } from './types.ts';

export const AU = 1.495978707e11,
  C = 299792458;
const table =
  (rows: Triple[], M: number) =>
  (h: number): Air => {
    const k = h / 1000,
      n = rows.length;
    let i = 0;
    while (i < n - 2 && k > rows[i + 1][0]) i++;
    const [a, b] = [rows[i], rows[i + 1]],
      t = Math.max(-1, (k - a[0]) / (b[0] - a[0]));
    const P = Math.exp(Math.log(a[1]) + (Math.log(b[1]) - Math.log(a[1])) * t),
      T = a[2] + (b[2] - a[2]) * Math.min(1, t);
    return { T, P, rho: (P * M) / (8.314 * T) };
  };
// The fast spin makes the gas giants flat. shape: [radius at the equator, radius at the poles (both at 1 bar, IAU), mass times G, J2 = how much the bulge bends the gravity (NASA/JPL)]. R stays the mean radius.
// Gas giants: altitude is measured from the 1-bar level; below it the gas warms along an adiabat.
const giantAir =
  (T1: number, H: number, lapse: number, M: number) =>
  (h: number): Air => {
    const T = h < 0 ? T1 - (h / 1000) * lapse : T1,
      P = h < 0 ? 1e5 * (T / T1) ** 3.4 : 1e5 * Math.exp(-h / H);
    return { T, P, rho: (P * M) / (8.314 * T) };
  };

// 1976 US Standard Atmosphere up to 86 km, then an exponential tail.
const ISA = [
  [0, 288.15, -0.0065, 101325],
  [11000, 216.65, 0, 22632.1],
  [20000, 216.65, 0.001, 5474.89],
  [32000, 228.65, 0.0028, 868.02],
  [47000, 270.65, 0, 110.91],
  [51000, 270.65, -0.0028, 66.94],
  [71000, 214.65, -0.002, 3.956],
];
const earthAir = (z: number): Air => {
  const h = (Math.max(-500, z) * 6356766) / (6356766 + Math.max(-500, z)),
    g = 0.0341632;
  if (z > 86000) {
    const P = 0.373 * Math.exp(-(z - 86000) / 6500);
    return { T: Math.min(900, 187 + Math.max(0, z - 100000) * 0.008), P, rho: P / (287 * 187) };
  }
  let L = ISA[0];
  for (const l of ISA) if (h >= l[0]) L = l;
  const T = L[1] + L[2] * (h - L[0]),
    P = L[2] ? L[3] * (L[1] / T) ** (g / L[2]) : L[3] * Math.exp((-g * (h - L[0])) / L[1]);
  return { T, P, rho: P / (287.05 * T) };
};

/**
 * Colours of air are scattering coefficients per km (ray, mie) with scale heights in km.
 * top: height in km above which the air is treated as gone.
 */
export const SOL: BodyDef[] = [
  {
    name: 'Mercury',
    type: 'rock',
    R: 2439700,
    gravity: 3.7,
    terrain: 'mercury',
    dem: 'mercury',
    seed: 3,
    map: 'mercury',
    sat: 0.6,
    gain: 0.8,
    rock: '#6e675f',
    surfaceT: [100, 700],
    glint: '#c9beb0',
    facts: 'No air and no weather. It is about 430 °C by day and -180 °C at night.',
  },
  {
    name: 'Venus',
    type: 'rock',
    R: 6051800,
    gravity: 8.87,
    terrain: 'venus',
    dem: 'venus',
    seed: 9,
    map: 'venus',
    sat: 0.8,
    gain: 0.7,
    rock: '#6b4a30',
    glint: '#fff1cf',
    air: table(
      [
        [0, 9.21e6, 735],
        [10, 4.74e6, 658],
        [20, 2.25e6, 580],
        [30, 9.85e5, 495],
        [40, 3.5e5, 416],
        [50, 1.066e5, 348],
        [60, 23570, 263],
        [70, 3690, 230],
        [80, 476, 197],
        [90, 37, 169],
        [100, 2.7, 175],
      ],
      0.0434,
    ),
    atmo: {
      ray: [0.0035, 0.0045, 0.006],
      HR: 15.9,
      mie: [0.03, 0.021, 0.009],
      ext: [0.032, 0.026, 0.018],
      HM: 14,
      g: 0.6,
      top: 110,
      amb: [0.34, 0.21, 0.09],
      under: [1.0, 0.62, 0.26],
    },
    clouds: { alt: 62, cover: 1, map: 'venus_clouds', tint: [1.0, 0.93, 0.76] },
    facts: 'The air presses as hard as 900 m of ocean and is hot enough to melt lead.',
  },
  {
    name: 'Earth',
    type: 'rock',
    R: 6371000,
    gravity: 9.81,
    terrain: 'earth',
    dem: 'earth',
    seed: 11,
    map: 'earth',
    night: 'earth_night',
    sat: 1.15,
    gain: 1.25,
    rock: '#6f675d',
    liquid: 1,
    glint: '#a9ccff',
    air: earthAir,
    atmo: {
      ray: [0.0058, 0.0135, 0.0331],
      HR: 8.4,
      mie: [0.0035, 0.0035, 0.0035],
      ext: [0.0039, 0.0039, 0.0039],
      HM: 1.3,
      g: 0.78,
      top: 100,
      amb: [0.17, 0.25, 0.4],
    },
    clouds: { alt: 6, cover: 0, map: 'earth_clouds', live: true, tint: [1, 1, 1] },
    facts: 'Half of the air is below 5.5 km. Space officially starts at 100 km.',
  },
  {
    name: 'Moon',
    type: 'rock',
    R: 1737400,
    moonOf: 'Earth',
    gravity: 1.62,
    terrain: 'moon',
    dem: 'moon',
    seed: 5,
    map: 'moon',
    sat: 0.35,
    gain: 0.85,
    rock: '#77746f',
    surfaceT: [120, 390],
    glint: '#dddddd',
    facts: 'With no air the sky is black even at midday, and shadows are sharp.',
  },
  {
    name: 'Mars',
    type: 'rock',
    R: 3389500,
    gravity: 3.71,
    terrain: 'mars',
    dem: 'mars',
    seed: 23,
    map: 'mars',
    sat: 0.68,
    gain: 0.95,
    rock: '#7d4a33',
    glint: '#ffb08a',
    air: (h) => {
      const T = Math.max(140, h > 7000 ? 249.7 - 0.00222 * h : 242.1 - 0.000998 * h),
        P = 699 * Math.exp(-0.00009 * h);
      return { T, P, rho: P / (192.1 * T) };
    },
    atmo: {
      ray: [0.0003, 0.0006, 0.0013],
      HR: 11.1,
      mie: [0.03, 0.0215, 0.0125],
      ext: [0.031, 0.027, 0.0225],
      HM: 11.1,
      g: 0.55,
      top: 90,
      amb: [0.28, 0.2, 0.13],
    },
    facts: 'Olympus Mons rises 21 km. The air is under 1% of Earth’s, and sunsets are blue.',
  },
  {
    name: 'Jupiter',
    type: 'giant',
    R: 69911000,
    shape: [71492000, 66854000, 1.26686534e17, 0.014696],
    gravity: 24.79,
    map: 'jupiter',
    deep: [0.32, 0.17, 0.08],
    glint: '#ffe6c4',
    air: giantAir(165, 27000, 1.9, 0.0022),
    atmo: { ray: [0.0011, 0.0018, 0.0034], HR: 27, top: 260 },
    facts:
      'There is no ground: only gas that gets hotter and heavier until it crushes you. It turns once in 10 hours, which makes it 9,300 km wider than it is tall.',
  },
  {
    name: 'Saturn',
    type: 'giant',
    R: 58232000,
    shape: [60268000, 54364000, 3.7931208e16, 0.016291],
    gravity: 10.44,
    map: 'saturn',
    deep: [0.36, 0.25, 0.1],
    ring: { inner: 74500000, outer: 140220000 },
    pole: [40.589, 83.537],
    glint: '#ffeec2',
    air: giantAir(134, 59500, 0.7, 0.0021),
    atmo: { ray: [0.0008, 0.0011, 0.0014], HR: 59, top: 480 },
    facts:
      'The rings span 280,000 km but are mostly only about 10 m thick. The planet spins so fast that it is 10% wider than it is tall.',
  },
  {
    name: 'Uranus',
    type: 'giant',
    R: 25362000,
    shape: [25559000, 24973000, 5.793951e15, 0.003511],
    gravity: 8.87,
    map: 'uranus',
    deep: [0.06, 0.2, 0.25],
    glint: '#c4f4ff',
    air: giantAir(76, 27700, 0.7, 0.0026),
    atmo: { ray: [0.0012, 0.0036, 0.0052], HR: 27, top: 260 },
    facts: 'The coldest air of any planet, down to -224 °C.',
  },
  {
    name: 'Neptune',
    type: 'giant',
    R: 24622000,
    shape: [24764000, 24341000, 6.8351e15, 0.003536],
    gravity: 11.15,
    map: 'neptune',
    deep: [0.02, 0.07, 0.24],
    glint: '#9dbcff',
    air: giantAir(72, 20000, 0.85, 0.0026),
    atmo: { ray: [0.0012, 0.003, 0.0072], HR: 20, top: 200 },
    facts: 'The fastest winds in the solar system, about 1,400 km/h. The Great Dark Spot of 1989 is gone.',
  },
  ...SMALL_WORLDS,
  {
    name: 'Sun',
    type: 'sun',
    R: 695700000,
    T: 5772,
    gravity: 274,
    facts:
      '5,500 °C at the surface, 15 million °C in the core. Your shield lets you fly inside; with safety off you melt.',
  },
];

// The colour of the air comes from its gases (air.js). Haze and dust stay as written above. Venus keeps its hand numbers: light soaking through 92 bar of gas is more than they can tell.
for (const d of SOL) {
  if (!d.atmo || !AIRS[d.name]) continue; // small worlds with a little air keep theirs
  // On a giant the pictures show a haze deck near 0.25 bar: only the gas above it is between you and the picture.
  if (d.name !== 'Venus') {
    const { ray, HR } = coefficients(d.name),
      above = d.type === 'giant' ? 0.25 : 1;
    Object.assign(d.atmo, { ray: [ray[0] * above, ray[1] * above, ray[2] * above], HR, above });
  }
  // How much the air bends light at the horizon: n - 1 and sqrt(pi R / 2 HR), 34 arcminutes on Earth. Capped, or the thick air of Venus would show you the back of your own head.
  const F = Math.sqrt((Math.PI * d.R) / 2000 / d.atmo.HR);
  d.bend = { N: Math.min(refractivity(d.name, 550), 0.03 / F), F };
}
