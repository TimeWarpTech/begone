// 51 Pegasi: its confirmed planets, from the star outwards.

import { AU, DAY, DEGREE, derived, type KnownPlanet, limit, M_EARTH, measured, R_EARTH, UNKNOWN } from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF2 = { ref: 'Cont et al. 2026', url: 'https://ui.adsabs.harvard.edu/abs/2026A&A...710A.345C/abstract' };
const RADIUS_FROM_MASS = 'Chen & Kipping (2017) mass-radius relation: log10(R/Re) = C + S log10(M/Me). An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: '51 Peg b',
    disputed: false,
    discoveryYear: 1995,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 14.1),
    mass: measured(REF2, M_EARTH, 193.87532827, 19.06970442, 15.89142035),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 0.38),
    period: measured(REF2, DAY, 4.2307966, 0.0000027, 0.0000027),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.052),
    eccentricity: limit('upper', REF2, 1, 0.0063),
    inclination: measured(REF2, DEGREE, 49.8, 5.8, 5.7),
    insolation: derived(INSOLATION, CALCULATED, 1, 506.1775),
    equilibriumTemperature: derived(EQUILIBRIUM, CALCULATED, 1, 1328.93),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
