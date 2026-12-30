// Real star systems as data. Sizes, distances and orbits are at true scale (1:1) in SI units.
// Every number says where it comes from: measured, a bound, assumed, derived or unknown.
// A procedural generator may fill what is 'unknown'. It must not replace anything else.

import type { Triple } from '#core/types.ts';

export const AU = 149_597_870_700;
export const PARSEC = (AU * 648_000) / Math.PI;
export const DAY = 86_400;
export const GIGAYEAR = 1e9 * 365.25 * DAY;
export const DEGREE = Math.PI / 180;
/** IAU 2015 nominal values; the NASA Exoplanet Archive counts radii and masses in these. */
export const R_EARTH = 6.3781e6;
export const M_EARTH = 5.9722e24;
export const R_SUN = 6.957e8;
export const M_SUN = 1.98841e30;
export const L_SUN = 3.828e26;

/** Where one value was published. */
export type Source = { ref: string; url: string };
/** Uncertainty above and below, both positive, in the unit of the value; null where none was published. */
type Spread = { plus: number | null; minus: number | null };

export type Measured = { state: 'measured'; value: number; source: Source } & Spread;
/** Only a bound is known: the true value is below ('upper') or above ('lower') it. */
export type Limit = { state: 'limit'; bound: 'upper' | 'lower'; value: number; source: Source };
/** Fixed by the authors to make their fit, not observed. */
export type Assumed = { state: 'assumed'; value: number; source: Source };
/** Worked out from other quantities, or estimated with a relation. */
export type Derived = { state: 'derived'; value: number; formula: string; source: Source } & Spread;
export type Unknown = { state: 'unknown' };
export type Quantity = Measured | Limit | Assumed | Derived | Unknown;

export const UNKNOWN: Unknown = Object.freeze({ state: 'unknown' });

const scaled = (x: number | null, k: number) => (x === null ? null : x * k);
// `scale` turns the published unit into SI, so that the files show the numbers as they were published.
export const measured = (
  source: Source,
  scale: number,
  value: number,
  plus: number | null = null,
  minus: number | null = null,
): Measured => ({
  state: 'measured',
  value: value * scale,
  plus: scaled(plus, scale),
  minus: scaled(minus, scale),
  source,
});
export const derived = (
  formula: string,
  source: Source,
  scale: number,
  value: number,
  plus: number | null = null,
  minus: number | null = null,
): Derived => ({
  state: 'derived',
  value: value * scale,
  plus: scaled(plus, scale),
  minus: scaled(minus, scale),
  formula,
  source,
});
export const limit = (bound: Limit['bound'], source: Source, scale: number, value: number): Limit => ({
  state: 'limit',
  bound,
  value: value * scale,
  source,
});
export const assumed = (source: Source, scale: number, value: number): Assumed => ({
  state: 'assumed',
  value: value * scale,
  source,
});

export type KnownStar = {
  name: string;
  /** The name of this star in public/data/cosmos.json; null where the game's sky does not have it. */
  catalogueName: string | null;
  spectralType: string | null;
  /** Right ascension and declination in radians. */
  ra: number;
  dec: number;
  /** m, from the Sun. */
  distance: Quantity;
  /** Effective temperature in K. */
  temperature: Quantity;
  /** m */
  radius: Quantity;
  /** kg */
  mass: Quantity;
  /** W */
  luminosity: Quantity;
  /** s */
  age: Quantity;
};

export type KnownPlanet = {
  name: string;
  /** The archive flags the planet as controversial. */
  disputed: boolean;
  discoveryYear: number;
  method: 'Radial Velocity' | 'Transit';
  /** m */
  radius: Quantity;
  /** kg. See `massIsMinimum`. */
  mass: Quantity;
  /** The mass is M sin i: the planet weighs at least this much. */
  massIsMinimum: boolean;
  /** kg/m3 */
  density: Quantity;
  /** s */
  period: Quantity;
  /** m */
  semiMajorAxis: Quantity;
  eccentricity: Quantity;
  /** radians, against the plane of the sky */
  inclination: Quantity;
  /** Starlight received, against what the Earth receives. */
  insolation: Quantity;
  /** K. A computed number, not the temperature of the ground. */
  equilibriumTemperature: Quantity;
  // Nothing below has been observed well enough to be written here.
  surface: Unknown;
  atmosphere: Unknown;
  vegetation: Unknown;
  colour: Unknown;
};

export type KnownSystem = {
  /** The query the numbers came from, and the day it was run (YYYY-MM-DD). */
  source: { url: string; accessed: string };
  star: KnownStar;
  /** Confirmed planets only, from the star outwards. */
  planets: KnownPlanet[];
};

/** Where a star stands in metres from the Sun, along the axes of space/cosmos.ts: x spring point, y north pole. */
export function positionOf({ ra, dec, distance }: KnownStar): Triple | null {
  if (distance.state === 'unknown') return null;
  const d = distance.value;
  return [d * Math.cos(dec) * Math.cos(ra), d * Math.sin(dec), d * Math.cos(dec) * Math.sin(ra)];
}
