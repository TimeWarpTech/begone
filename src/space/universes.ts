// Galaxies nobody has mapped: those of our own universe past the edge of the surveys, and whole universes that are made up. Pure module.
// Nobody has ever seen another universe, and nobody knows whether there are any. The game says so.
import { rng } from '#core/noise.ts';
import type { Triple } from '#core/types.ts';
import type { HoleEntry, InventedGalaxy, Law, Universe } from './types.ts';

/** Our own: which share is elliptical, lens-shaped, spiral, irregular; radius in light years: least, more, how rare the large ones are; brightness (magnitudes, less is brighter). */
const OURS: Law = { seed: 4711, mix: [0.18, 0.28, 0.9], size: [9000, 62000, 2.4], M: -18, tone: [1, 1, 1] };
const NOT = 'Made up: nobody has ever seen another universe, or knows if there is one.';
export const UNIVERSES: Universe[] = [
  {
    id: 1,
    name: 'Young universe',
    seed: 101,
    mix: [0.02, 0.05, 0.4],
    size: [5000, 26000, 1.6],
    M: -18.5,
    tone: [0.55, 0.85, 1.7],
    facts: `Here everything has just begun: small ragged galaxies full of new blue stars. ${NOT}`,
  },
  {
    id: 2,
    name: 'Old universe',
    seed: 202,
    mix: [0.72, 0.92, 0.99],
    size: [14000, 60000, 2],
    M: -17.4,
    tone: [1.5, 0.55, 0.28],
    facts: `The blue stars burned out long ago. What still shines are old red suns in round galaxies. ${NOT}`,
  },
  {
    id: 3,
    name: 'Universe of giants',
    seed: 303,
    mix: [0.3, 0.34, 0.99],
    size: [90000, 210000, 1.5],
    M: -21,
    tone: [1.15, 1, 0.8],
    facts: `Gravity is a little stronger here, so galaxies grew several times larger, with monstrous black holes in the middle. ${NOT}`,
  },
  {
    id: 4,
    name: 'Emerald universe',
    seed: 404,
    mix: [0.08, 0.14, 0.97],
    size: [12000, 70000, 2],
    M: -18.6,
    tone: [0.35, 1.5, 0.75],
    facts: `Light itself is different here, and the stars shine green. In our universe no star looks green. ${NOT}`,
  },
];
/** The invented galaxies in a box `box` light years wide that repeats for ever. */
export function invent(n: number, box: number, law: Law | null = null): InventedGalaxy[] {
  const L = law ?? OURS,
    r = rng(L.seed);
  return Array.from({ length: n }, () => {
    const a = r() * 6.283,
      y = r() * 2 - 1,
      c = Math.sqrt(1 - y * y),
      z = r(),
      b: Triple = [r() * box, r() * box, r() * box],
      R = L.size[0] + L.size[1] * r() ** L.size[2];
    return {
      b,
      R,
      n: [c * Math.cos(a), y, c * Math.sin(a)],
      t: z < L.mix[0] ? 0 : z < L.mix[1] ? 1 : z < L.mix[2] ? 2 + Math.floor(r() * 4) : 6,
      M: law ? L.M - 4 * r() : Math.max(-23, -21 - 5 * Math.log10(R / 52000) + 1.5 * (r() - 0.5)),
      q: 0.5 + 0.5 * r(),
    };
  });
}
/** Where you arrive: far outside everything that was ever measured. */
export const ARRIVAL: Triple = [7e9, 1.3e9, -5e9],
  TOO_NEAR = 4e9;

/** Black holes that were really measured and stand in none of the galaxies here: name, right ascension, declination, light years, mass in Suns, other names, what is special. */
export const HOLE_LIST: HoleEntry[] = [
  [
    'Gaia BH27',
    264.2853,
    24.3398,
    422,
    8.9,
    [],
    'The nearest black hole we know, found in December 2026. The heavy cinder of a dead star goes around it once in 16 years. It swallows nothing, so in real life it is completely dark.',
  ],
  [
    'Gaia BH1',
    262.1712,
    -0.5811,
    1560,
    9.6,
    [],
    'The first one found next to a star like the Sun, in 2022. The star goes around it once in half a year. It swallows nothing, so in real life it is completely dark.',
  ],
  [
    'Gaia BH3',
    294.8279,
    14.9309,
    1926,
    33,
    [],
    'The heaviest one known in our galaxy that was made by a star. It was found in 2024 because the star next to it wobbles.',
  ],
  [
    'A0620-00',
    95.6856,
    -0.3457,
    3460,
    6.6,
    ['v616 mon', 'v616 monocerotis'],
    'It pulls gas off a small orange star that goes around it in under 8 hours. In 1975 it flared up brighter in X-rays than anything else in the sky.',
  ],
  [
    'Gaia BH2',
    207.5697,
    -59.239,
    3800,
    8.9,
    [],
    'A red giant goes around it once in three and a half years, far enough away to be left alone.',
  ],
  [
    'Cygnus X-1',
    299.5903,
    35.2016,
    7200,
    21,
    ['cyg x 1', 'cisne x 1'],
    'The first one that people were sure about. It tears gas off a huge blue star. Stephen Hawking bet that it was not a black hole, and lost.',
  ],
  [
    'V404 Cygni',
    306.0159,
    33.8672,
    7800,
    9,
    ['v404 cyg'],
    'In 2015 it woke up after 26 years and flickered so brightly that amateurs could see it through their telescopes.',
  ],
  [
    'GRS 1915+105',
    288.7981,
    10.9456,
    30700,
    11.2,
    [],
    'It spins close to the fastest a black hole can, and throws out jets at up to about nine tenths of the speed of light.',
  ],
  [
    '3C 273',
    187.2779,
    2.0524,
    2.13e9,
    2.6e8,
    ['3c273'],
    'The first quasar that was understood, in 1963. The gas that falls in outshines its whole galaxy, and amateurs can see it from home.',
  ],
  [
    'TON 618',
    187.104,
    31.4771,
    18.2e9,
    4.07e10,
    ['ton618', 'tonantzintla 618'],
    'One of the heaviest known. Its black edge is many times wider than the path of Neptune. The light we see left it over 10 billion years ago.',
  ],
];
