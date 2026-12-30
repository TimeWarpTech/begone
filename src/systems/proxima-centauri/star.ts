// Proxima Centauri: the star.

import { DEGREE, type KnownStar, L_SUN, M_SUN, measured, PARSEC, R_SUN, UNKNOWN } from '../types.ts';

const REF1 = { ref: 'TICv8', url: 'https://ui.adsabs.harvard.edu/abs/2019AJ....158..138S/abstract' };
const REF2 = {
  ref: 'Suárez Mascareño et al. 2025',
  url: 'https://ui.adsabs.harvard.edu/abs/2025A&A...700A..11M/abstract',
};

export const STAR: KnownStar = {
  name: 'Proxima Centauri',
  catalogueName: 'Proxima Centauri',
  spectralType: 'M5.5 V',
  ra: 217.3934657 * DEGREE,
  dec: -62.6761821 * DEGREE,
  distance: measured(REF1, PARSEC, 1.30119, 0.00034, 0.00035),
  temperature: measured(REF2, 1, 2900, 100, 100),
  radius: measured(REF2, R_SUN, 0.141, 0.021, 0.021),
  mass: measured(REF2, M_SUN, 0.1221, 0.0022, 0.0022),
  // The archive gives log10(L / Lsun); written here as L / Lsun.
  luminosity: measured(REF2, L_SUN, 0.00151, 0.00008, 0.00008),
  age: UNKNOWN,
};
