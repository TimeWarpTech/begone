// Tau Ceti: its confirmed planets, from the star outwards.

import { AU, DAY, derived, type KnownPlanet, M_EARTH, measured, R_EARTH, UNKNOWN } from '../types.ts';

const CALCULATED = {
  ref: 'Calculated by the NASA Exoplanet Archive',
  url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
};
const REF4 = { ref: 'Feng et al. 2017', url: 'https://ui.adsabs.harvard.edu/abs/2017AJ....154..135F/abstract' };
const RADIUS_FROM_MASS = 'Chen & Kipping (2017) mass-radius relation: log10(R/Re) = C + S log10(M/Me). An estimate';
const DENSITY = '3 M / (4 pi R^3)';
const INSOLATION = '(L / Lsun) (1 AU / a)^2';
const EQUILIBRIUM = 'Teff sqrt(Rstar / a) (1/4)^(1/4), or the variant of the cited paper';
const KEPLER = 'a^3 = G (Mstar + Mp) P^2 / (4 pi^2), as published';

export const PLANETS: KnownPlanet[] = [
  {
    name: 'tau Cet g',
    disputed: true,
    discoveryYear: 2017,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 1.18),
    mass: measured(REF4, M_EARTH, 1.75, 0.25, 0.4),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 5.85),
    period: measured(REF4, DAY, 20, 0.02, 0.01),
    semiMajorAxis: derived(KEPLER, REF4, AU, 0.133, 0.001, 0.002),
    eccentricity: measured(REF4, 1, 0.06, 0.13, 0.06),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, CALCULATED, 1, 27.9835, 0.6536, 0.6536),
    equilibriumTemperature: derived(EQUILIBRIUM, CALCULATED, 1, 639.65, 8.75, 8.75),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'tau Cet h',
    disputed: true,
    discoveryYear: 2017,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 1.19),
    mass: measured(REF4, M_EARTH, 1.83, 0.68, 0.26),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 5.97),
    period: measured(REF4, DAY, 49.41, 0.08, 0.1),
    semiMajorAxis: derived(KEPLER, REF4, AU, 0.243, 0.003, 0.003),
    eccentricity: measured(REF4, 1, 0.23, 0.16, 0.15),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, CALCULATED, 1, 8.3829, 0.2131, 0.2131),
    equilibriumTemperature: derived(EQUILIBRIUM, CALCULATED, 1, 473.22, 6.58, 6.58),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
  {
    name: 'tau Cet f',
    disputed: true,
    discoveryYear: 2017,
    method: 'Radial Velocity',
    radius: derived(RADIUS_FROM_MASS, CALCULATED, R_EARTH, 1.81),
    mass: measured(REF4, M_EARTH, 3.93, 1.05, 1.37),
    massIsMinimum: true,
    density: derived(DENSITY, CALCULATED, 1000, 3.64),
    period: measured(REF4, DAY, 636.13, 11.7, 47.69),
    semiMajorAxis: derived(KEPLER, REF4, AU, 1.334, 0.017, 0.044),
    eccentricity: measured(REF4, 1, 0.16, 0.07, 0.16),
    inclination: UNKNOWN,
    insolation: derived(INSOLATION, CALCULATED, 1, 0.2782, 0.0128, 0.0128),
    equilibriumTemperature: derived(EQUILIBRIUM, CALCULATED, 1, 201.97, 3.42, 3.42),
    surface: UNKNOWN,
    atmosphere: UNKNOWN,
    vegetation: UNKNOWN,
    colour: UNKNOWN,
  },
];
