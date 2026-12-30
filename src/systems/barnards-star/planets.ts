// Barnard's Star: its confirmed planets, from the star outwards.

import { AU, DAY, derived, type KnownPlanet, M_EARTH, measured, R_EARTH, UNKNOWN } from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF2 = {
  ref: 'González Hernández et al. 2024',
  url: 'https://ui.adsabs.harvard.edu/abs/2024A&A...690A..79G/abstract',
};
const REF3 = { ref: 'Basant et al. 2025', url: 'https://ui.adsabs.harvard.edu/abs/2025ApJ...982L...1B/abstract' };
const RADIUS_FROM_MASS = 'Chen & Kipping (2017) mass-radius relation: log10(R/Re) = C + S log10(M/Me). An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: 'Barnard d',
    disputed: false,
    discoveryYear: 2025,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 0.694),
    mass: measured(REF3, M_EARTH, 0.263, 0.024, 0.024),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 4.32),
    period: measured(REF3, DAY, 2.3402, 0.0003, 0.0003),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.0188, 0.0003, 0.0003),
    eccentricity: measured(REF3, 1, 0.04, 0.05, 0.03),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, CALCULATED, 1, 10.0441, 0.3798, 0.3798),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 483),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Barnard b',
    disputed: false,
    discoveryYear: 2024,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 0.72),
    mass: measured(REF3, M_EARTH, 0.299, 0.026, 0.026),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 4.4),
    period: measured(REF3, DAY, 3.1542, 0.0004, 0.0004),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.0229, 0.0003, 0.0003),
    eccentricity: measured(REF3, 1, 0.03, 0.03, 0.02),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, REF2, 1, 6.76, 0.05, 0.05),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 438),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Barnard c',
    disputed: false,
    discoveryYear: 2025,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 0.743),
    mass: measured(REF3, M_EARTH, 0.335, 0.03, 0.03),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 4.49),
    period: measured(REF3, DAY, 4.1244, 0.0006, 0.0006),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.0274, 0.0004, 0.0004),
    eccentricity: measured(REF3, 1, 0.08, 0.06, 0.05),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, CALCULATED, 1, 4.7285, 0.1681, 0.1681),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 400),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Barnard e',
    disputed: false,
    discoveryYear: 2025,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 0.637),
    mass: measured(REF3, M_EARTH, 0.193, 0.033, 0.033),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 4.1),
    period: measured(REF3, DAY, 6.7392, 0.003, 0.003),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.0381, 0.0005, 0.0005),
    eccentricity: measured(REF3, 1, 0.04, 0.03, 0.04),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, CALCULATED, 1, 2.4456, 0.0811, 0.0811),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 340),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
