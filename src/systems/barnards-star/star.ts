// Barnard's Star: the star.

import { DEGREE, type KnownStar, L_SUN, M_SUN, measured, PARSEC, R_SUN, UNKNOWN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = {
  ref: 'González Hernández et al. 2024',
  url: 'https://ui.adsabs.harvard.edu/abs/2024A&A...690A..79G/abstract',
};

export const STAR: KnownStar = {
  name: "Barnard's Star",
  catalogueName: "Barnard's Star",
  spectralType: 'M3.5-4 V',
  ra: 269.4486144 * DEGREE,
  dec: 4.7379808 * DEGREE,
  distance: measured(REF1, PARSEC, 1.82655, 0.000975, 0.000975),
  temperature: measured(REF2, 1, 3195, 28, 28),
  radius: measured(REF2, R_SUN, 0.185, 0.006, 0.006),
  mass: measured(REF2, M_SUN, 0.162, 0.007, 0.007),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF2, L_SUN, 0.00355, 0.000072, 0.000072),
  age: UNKNOWN,
};
