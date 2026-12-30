// TRAPPIST-1: the star.

import { DEGREE, GIGAYEAR, type KnownStar, L_SUN, M_SUN, measured, PARSEC, R_SUN } from '../types.ts';

const REF1 = { ref: 'Gaia DR2', url: 'https://ui.adsabs.harvard.edu/abs/2018A&A...616A...1G/abstract' };
const REF2 = { ref: 'Agol et al. 2021', url: 'https://ui.adsabs.harvard.edu/abs/2021PSJ.....2....1A/abstract' };
const REF3 = {
  ref: 'Piaulet-Ghorayeb et al. 2025',
  url: 'https://ui.adsabs.harvard.edu/abs/2025ApJ...989..181P/abstract',
};

export const STAR: KnownStar = {
  name: 'TRAPPIST-1',
  catalogueName: null,
  spectralType: 'M8.0 V',
  ra: 346.6263919 * DEGREE,
  dec: -5.0434618 * DEGREE,
  distance: measured(REF1, PARSEC, 12.42988881, 0.01870661, 0.01870661),
  temperature: measured(REF2, 1, 2566, 26, 26),
  radius: measured(REF2, R_SUN, 0.1192, 0.0013, 0.0013),
  mass: measured(REF2, M_SUN, 0.0898, 0.0023, 0.0023),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF2, L_SUN, 0.00055301, 0.000019, 0.000019),
  age: measured(REF3, GIGAYEAR, 7.6, 2.2, 2.2),
};
