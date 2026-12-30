// TOI-700: its confirmed planets, from the star outwards.

import { AU, DAY, DEGREE, derived, type KnownPlanet, M_EARTH, measured, R_EARTH, UNKNOWN } from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF2 = { ref: 'Gilbert et al. 2023', url: 'https://ui.adsabs.harvard.edu/abs/2023ApJ...944L..35G/abstract' };
const REF3 = { ref: 'Pass et al. 2026', url: 'https://ui.adsabs.harvard.edu/abs/2026AJ....172..175P/abstract' };
const REF5 = { ref: 'Gilbert et al. 2020', url: 'https://ui.adsabs.harvard.edu/abs/2020AJ....160..116G/abstract' };
const REF6 = { ref: 'Rodriguez et al. 2020', url: 'https://ui.adsabs.harvard.edu/abs/2020AJ....160..117R/abstract' };
const REF7 = { ref: 'ExoFOP', url: 'https://exofop.ipac.caltech.edu/tess/view_toi.php' };
const MASS_FROM_RADIUS =
  'Chen & Kipping (2017) mass-radius relation inverted: log10(M/Me) = (log10(R/Re) - C) / S. An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: 'TOI-700 b',
    disputed: false,
    discoveryYear: 2020,
    method: 'Transit',
    radius: measured(REF3, R_EARTH, 0.963, 0.037, 0.034),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 0.849),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.22),
    period: measured(REF3, DAY, 9.97722, 0.000012, 0.000012),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.0678, 0.0011, 0.0011),
    eccentricity: measured(REF5, 1, 0.032, 0.05, 0.024),
    inclination: measured(REF3, DEGREE, 89.63, 0.23, 0.21),
    insolation: derived(INSOLATION, REF2, 1, 4.98, 0.5, 0.58),
    equilibriumTemperature: derived(EQUILIBRIUM, REF6, 1, 417, 12, 12),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'TOI-700 c',
    disputed: false,
    discoveryYear: 2020,
    method: 'Transit',
    radius: measured(REF3, R_EARTH, 2.535, 0.084, 0.073),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 6.96),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 2.35),
    period: measured(REF3, DAY, 16.0511039, 0.0000056, 0.0000055),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.0931, 0.0015, 0.0015),
    eccentricity: measured(REF5, 1, 0.033, 0.063, 0.025),
    inclination: measured(REF3, DEGREE, 88.942, 0.032, 0.036),
    insolation: derived(INSOLATION, REF2, 1, 2.64, 0.26, 0.31),
    equilibriumTemperature: derived(EQUILIBRIUM, REF6, 1, 356, 10, 10),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'TOI-700 e',
    disputed: false,
    discoveryYear: 2023,
    method: 'Transit',
    radius: measured(REF3, R_EARTH, 0.919, 0.028, 0.024),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 0.718),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.08),
    period: measured(REF3, DAY, 27.810124, 0.000071, 0.000087),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.1336, 0.002, 0.002),
    eccentricity: measured(REF2, 1, 0.059, 0.057, 0.042),
    inclination: measured(REF3, DEGREE, 89.89, 0.076, 0.099),
    insolation: derived(INSOLATION, REF2, 1, 1.27, 0.13, 0.15),
    equilibriumTemperature: derived(EQUILIBRIUM, REF7, 1, 272.9),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'TOI-700 d',
    disputed: false,
    discoveryYear: 2020,
    method: 'Transit',
    radius: measured(REF3, R_EARTH, 1.145, 0.032, 0.026),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 1.58),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.78),
    period: measured(REF3, DAY, 37.423457, 0.000018, 0.000017),
    semiMajorAxis: derived(KEPLER, REF3, AU, 0.1642, 0.0025, 0.0027),
    eccentricity: measured(REF2, 1, 0.042, 0.045, 0.03),
    inclination: measured(REF3, DEGREE, 89.83, 0.086, 0.068),
    insolation: derived(INSOLATION, REF2, 1, 0.85, 0.09, 0.1),
    equilibriumTemperature: derived(EQUILIBRIUM, REF6, 1, 268.8, 7.7, 7.6),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
