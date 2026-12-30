// 51 Pegasi: the star.

import { DEGREE, GIGAYEAR, type KnownStar, L_SUN, M_SUN, measured, PARSEC, R_SUN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = { ref: 'Cont et al. 2026', url: 'https://ui.adsabs.harvard.edu/abs/2026A&A...710A.345C/abstract' };
const REF3 = { ref: 'Butler et al. 2006', url: 'https://ui.adsabs.harvard.edu/abs/2006ApJ...646..505B/abstract' };
const REF4 = { ref: 'Mayor & Queloz 1995', url: 'https://ui.adsabs.harvard.edu/abs/1995Natur.378..355M/abstract' };

export const STAR: KnownStar = {
  name: '51 Pegasi',
  catalogueName: 'Helvetios',
  spectralType: 'G5V',
  ra: 344.3675399 * DEGREE,
  dec: 20.7690958 * DEGREE,
  distance: measured(REF1, PARSEC, 15.4614, 0.0297, 0.0297),
  temperature: measured(REF2, 1, 5761, 95, 95),
  radius: measured(REF2, R_SUN, 1.19, 0.03, 0.03),
  mass: measured(REF2, M_SUN, 1.07, 0.05, 0.05),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF3, L_SUN, 1.3687, 0.0236, 0.0472),
  age: measured(REF4, GIGAYEAR, 10),
};
