// Epsilon Eridani: its confirmed planets, from the star outwards.

import { AU, DAY, DEGREE, derived, type KnownPlanet, M_EARTH, measured, R_EARTH, UNKNOWN } from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF3 = { ref: 'Thompson et al. 2025', url: 'https://ui.adsabs.harvard.edu/abs/2025AJ....170..301T/abstract' };
const RADIUS_FROM_MASS = 'Chen & Kipping (2017) mass-radius relation: log10(R/Re) = C + S log10(M/Me). An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: 'eps Eri b',
    disputed: false,
    discoveryYear: 2000,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 13.8),
    mass: measured(REF3, M_EARTH, 317.828407, 31.7828407, 31.7828407),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 0.665),
    period: measured(REF3, DAY, 2680, 30, 30),
    semiMajorAxis: derived(KEPLER, REF3, AU, 3.53, 0.04, 0.04),
    eccentricity: measured(REF3, 1, 0.06, 0.06, 0.04),
    inclination: measured(REF3, DEGREE, 40, 6, 5),
    insolation: derived(INSOLATION, CALCULATED, 1, 0.0306, 0.0007, 0.0007),
    equilibriumTemperature: derived(EQUILIBRIUM, CALCULATED, 1, 112.26, 1.68, 1.68),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
