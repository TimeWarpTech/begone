// Proxima Centauri: its confirmed planets, from the star outwards.

import { AU, assumed, DAY, derived, type KnownPlanet, M_EARTH, measured, R_EARTH, UNKNOWN } from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF2 = {
  ref: 'Suárez Mascareño et al. 2025',
  url: 'https://ui.adsabs.harvard.edu/abs/2025A&A...700A..11M/abstract',
};
const RADIUS_FROM_MASS = 'Chen & Kipping (2017) mass-radius relation: log10(R/Re) = C + S log10(M/Me). An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: 'Proxima Cen d',
    disputed: false,
    discoveryYear: 2025,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 0.692),
    mass: measured(REF2, M_EARTH, 0.26, 0.038, 0.038),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 4.31),
    period: measured(REF2, DAY, 5.12338, 0.00035, 0.00035),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.02881, 0.00017, 0.00017),
    eccentricity: assumed(REF2, 1, 0),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, REF2, 1, 1.814, 0.098, 0.098),
    equilibriumTemperature: derived(EQUILIBRIUM, REF2, 1, 282, 23, 23),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Proxima Cen b',
    disputed: false,
    discoveryYear: 2016,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 1.02),
    mass: measured(REF2, M_EARTH, 1.055, 0.055, 0.055),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 5.46),
    period: measured(REF2, DAY, 11.18465, 0.00053, 0.00053),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.04848, 0.00029, 0.00029),
    eccentricity: assumed(REF2, 1, 0),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, REF2, 1, 0.641, 0.065, 0.065),
    equilibriumTemperature: derived(EQUILIBRIUM, REF2, 1, 218, 18, 18),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
