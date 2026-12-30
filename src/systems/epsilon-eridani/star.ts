// Epsilon Eridani: the star.

import { DEGREE, GIGAYEAR, type KnownStar, L_SUN, M_SUN, measured, PARSEC, R_SUN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = { ref: 'Rosenthal et al. 2021', url: 'https://ui.adsabs.harvard.edu/abs/2021ApJS..255....8R/abstract' };
const REF3 = { ref: 'Thompson et al. 2025', url: 'https://ui.adsabs.harvard.edu/abs/2025AJ....170..301T/abstract' };
const REF4 = { ref: 'Gaia DR2', url: 'https://ui.adsabs.harvard.edu/abs/2018A&A...616A...1G/abstract' };
const REF5 = { ref: 'Llop-Sayson et al. 2021', url: 'https://ui.adsabs.harvard.edu/abs/2021AJ....162..181L/abstract' };

export const STAR: KnownStar = {
  name: 'Epsilon Eridani',
  catalogueName: 'Ran',
  spectralType: 'K2 V',
  ra: 53.2284306 * DEGREE,
  dec: -9.4581715 * DEGREE,
  distance: measured(REF1, PARSEC, 3.2026, 0.00483, 0.00483),
  temperature: measured(REF2, 1, 5020.38, 57.69, 57.69),
  radius: measured(REF2, R_SUN, 0.759106, 0.011816, 0.011816),
  mass: measured(REF3, M_SUN, 0.82, 0.02, 0.02),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF4, L_SUN, 0.38082, 0.00154, 0.00154),
  age: measured(REF5, GIGAYEAR, 0.6, 0.2, 0.2),
};
