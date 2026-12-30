// TOI-700: the star.

import { DEGREE, GIGAYEAR, type KnownStar, L_SUN, limit, M_SUN, measured, PARSEC, R_SUN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = { ref: 'Gilbert et al. 2023', url: 'https://ui.adsabs.harvard.edu/abs/2023ApJ...944L..35G/abstract' };
const REF3 = { ref: 'Pass et al. 2026', url: 'https://ui.adsabs.harvard.edu/abs/2026AJ....172..175P/abstract' };
const REF4 = { ref: 'Kokori et al. 2023', url: 'https://ui.adsabs.harvard.edu/abs/2023ApJS..265....4K/abstract' };

export const STAR: KnownStar = {
  name: 'TOI-700',
  catalogueName: null,
  spectralType: 'M2.5 V',
  ra: 97.0957165 * DEGREE,
  dec: -65.5786149 * DEGREE,
  distance: measured(REF1, PARSEC, 31.1265, 0.0206, 0.0206),
  temperature: measured(REF2, 1, 3459, 65, 65),
  radius: measured(REF3, R_SUN, 0.4104, 0.0093, 0.0069),
  mass: measured(REF3, M_SUN, 0.417, 0.02, 0.02),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF4, L_SUN, 0.0233, 0.0011, 0.0011),
  age: limit('lower', REF4, GIGAYEAR, 1.5),
};
