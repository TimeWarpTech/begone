// Tau Ceti: the star.

import { DEGREE, GIGAYEAR, type KnownStar, L_SUN, limit, M_SUN, measured, PARSEC, R_SUN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = { ref: 'Sousa et al. 2008', url: 'https://ui.adsabs.harvard.edu/abs/2008A&A...487..373S/abstract' };
const REF3 = { ref: 'Takeda et al. 2007', url: 'https://ui.adsabs.harvard.edu/abs/2007ApJS..168..297T/abstract' };
const REF4 = { ref: 'Feng et al. 2017', url: 'https://ui.adsabs.harvard.edu/abs/2017AJ....154..135F/abstract' };

export const STAR: KnownStar = {
  name: 'Tau Ceti',
  catalogueName: 'Tau Cet',
  spectralType: 'G8.5V',
  ra: 26.0093029 * DEGREE,
  dec: -15.9337987 * DEGREE,
  distance: measured(REF1, PARSEC, 3.60304, 0.00678, 0.00675),
  temperature: measured(REF2, 1, 5310, 17, 17),
  radius: measured(REF3, R_SUN, 0.83, 0.02, 0.02),
  mass: measured(REF4, M_SUN, 0.783, 0.012, 0.012),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF2, L_SUN, 0.49501, 0.00299, 0.003),
  age: limit('lower', REF3, GIGAYEAR, 12.12),
};
