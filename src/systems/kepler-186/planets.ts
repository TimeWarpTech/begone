// Kepler-186: its confirmed planets, from the star outwards.

import {
  AU,
  assumed,
  DAY,
  DEGREE,
  derived,
  type KnownPlanet,
  limit,
  M_EARTH,
  measured,
  R_EARTH,
  UNKNOWN,
} from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF2 = { ref: 'Quintana et al. 2014', url: 'https://ui.adsabs.harvard.edu/abs/2014Sci...344..277Q/abstract' };
const REF3 = {
  ref: 'Q1-Q17 DR25 KOI Table',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/Kepler_KOI_docs.html',
};
const REF4 = { ref: 'Berger et al. 2018', url: 'https://ui.adsabs.harvard.edu/abs/2018ApJ...866...99B/abstract' };
const REF5 = {
  ref: 'Dressing & Charbonneau 2013',
  url: 'https://ui.adsabs.harvard.edu/abs/2013ApJ...767...95D/abstract',
};
const REF6 = { ref: 'Torres et al. 2015', url: 'https://ui.adsabs.harvard.edu/abs/2015ApJ...800...99T/abstract' };
const MASS_FROM_RADIUS =
  'Chen & Kipping (2017) mass-radius relation inverted: log10(M/Me) = (log10(R/Re) - C) / S. An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: 'Kepler-186 b',
    disputed: false,
    discoveryYear: 2014,
    method: 'Transit',
    radius: measured(REF2, R_EARTH, 1.07, 0.12, 0.12),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 1.24),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.56),
    period: measured(REF2, DAY, 3.8867907, 0.0000062, 0.0000063),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.0343, 0.0046, 0.0046),
    eccentricity: assumed(REF3, 1, 0),
    inclination: measured(REF3, DEGREE, 89.6),
    insolation: derived(INSOLATION, REF4, 1, 37.372, 3.802, 3.484),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 571),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Kepler-186 c',
    disputed: false,
    discoveryYear: 2014,
    method: 'Transit',
    radius: measured(REF2, R_EARTH, 1.25, 0.14, 0.14),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 2.1),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.91),
    period: measured(REF2, DAY, 7.267302, 0.000012, 0.000011),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.0451, 0.007, 0.007),
    eccentricity: assumed(REF3, 1, 0),
    inclination: measured(REF3, DEGREE, 89.9),
    insolation: derived(INSOLATION, REF5, 1, 13.98, 1.36, 0.83),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 464),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Kepler-186 d',
    disputed: false,
    discoveryYear: 2014,
    method: 'Transit',
    radius: measured(REF2, R_EARTH, 1.4, 0.16, 0.16),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 2.54),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.09),
    period: measured(REF2, DAY, 13.342996, 0.000025, 0.000024),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.0781, 0.01, 0.01),
    eccentricity: assumed(REF3, 1, 0),
    inclination: measured(REF3, DEGREE, 89.1),
    insolation: derived(INSOLATION, REF4, 1, 7.204, 0.733, 0.672),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 379),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Kepler-186 e',
    disputed: false,
    discoveryYear: 2014,
    method: 'Transit',
    radius: measured(REF2, R_EARTH, 1.27, 0.15, 0.14),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 2.15),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.77),
    period: measured(REF2, DAY, 22.407704, 0.000074, 0.000072),
    semiMajorAxis: derived(KEPLER, REF2, AU, 0.11, 0.015, 0.015),
    eccentricity: assumed(REF3, 1, 0),
    inclination: measured(REF3, DEGREE, 89.84),
    insolation: derived(INSOLATION, REF4, 1, 3.608, 0.367, 0.336),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 319),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'Kepler-186 f',
    disputed: true,
    discoveryYear: 2014,
    method: 'Transit',
    radius: measured(REF6, R_EARTH, 1.17, 0.08, 0.08),
    mass: derived(MASS_FROM_RADIUS, CALCULATED, M_EARTH, 1.71),
    massIsMinimum: false,
    density: derived(DENSITY, CALCULATED, 1000, 5.87),
    period: measured(REF6, DAY, 129.9441, 0.0013, 0.0012),
    semiMajorAxis: derived(KEPLER, REF6, AU, 0.432, 0.171, 0.053),
    eccentricity: limit('lower', REF6, 1, 0.04),
    inclination: measured(REF6, DEGREE, 89.96, 0.04, 0.1),
    insolation: derived(INSOLATION, REF6, 1, 0.3, 0.1, 0.15),
    equilibriumTemperature: derived(EQUILIBRIUM, REF3, 1, 177),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
