// Kepler-186: the star.

import { DEGREE, GIGAYEAR, type KnownStar, L_SUN, limit, M_SUN, measured, PARSEC, R_SUN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = { ref: 'Quintana et al. 2014', url: 'https://ui.adsabs.harvard.edu/abs/2014Sci...344..277Q/abstract' };

export const STAR: KnownStar = {
  name: 'Kepler-186',
  catalogueName: null,
  spectralType: 'M1',
  ra: 298.652736 * DEGREE,
  dec: 43.9549884 * DEGREE,
  distance: measured(REF1, PARSEC, 177.594, 0.774, 0.774),
  temperature: measured(REF2, 1, 3788, 54, 54),
  radius: measured(REF2, R_SUN, 0.472, 0.052, 0.052),
  mass: measured(REF2, M_SUN, 0.478, 0.055, 0.055),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF2, L_SUN, 0.04121, 0.00902, 0.009),
  age: limit('lower', REF2, GIGAYEAR, 4),
};
