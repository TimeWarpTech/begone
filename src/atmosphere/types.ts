// Types shared inside src/atmosphere, also between each worker and the module that asks it.

import type { Material, Vector3 } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { CelestialBody, Ground } from '#types/body.ts';
import type { BodyDef, WorldAtmo } from '#world/types.ts';

// ---------- the gas of a world ----------
export interface Gas {
  /** Molar mass in kg/mol. */
  molar: number;
  /** Cross sections in m2 per molecule at a wavelength in nm. */
  absorption(nm: number): number;
  rayleigh(nm: number): number;
  /** n - 1 at 0 C and 1 atm. */
  refractivity(nm: number): number;
}
/** An absorber with its own height profile: full at `center` km, gone `half` km away. `column` in molecules per m2. */
export type AbsorberLayer = { name: string; gas: string; column: number; center: number; half: number };
export type PlanetAtmosphere = {
  gases: Record<string, number>;
  P: number;
  T: number;
  g: number;
  layers: AbsorberLayer[];
};

/** Haze and dust, per km, with their own scale height. */
type Haze = { mie: Triple; ext: Triple; HM: number } | { mie?: undefined; ext?: undefined; HM?: undefined };
/** The hand data of a world's air in bodies.js: what the tables need of it. */
export type AtmoDef = Haze & {
  top: number;
  HR: number;
  ray?: Triple;
  /** The part of the gas above the haze deck that the pictures of a giant show. */
  above?: number;
};

export type MediumPart = { sca: number[]; abs: number[]; density(h: number): number };
export type Medium = {
  R: number;
  top: number;
  albedo?: number;
  wl: number[];
  sun: number[];
  toRGB(spectrum: number[]): Triple;
  parts: MediumPart[];
};
export type MediumOptions = { R: number; starT?: number; albedo?: number; hand?: boolean };
export type AirTables = { transmittance: Float32Array<ArrayBuffer>; multiple: Float32Array<ArrayBuffer> };

// ---------- what the workers are asked and what they answer ----------
export type AirRequest = MediumOptions & { id: string; name: string; atmo: AtmoDef };
export type AirAnswer = { id: string; error: string } | (AirTables & { id: string; error?: undefined });

export type CloudNoiseRequest = { n: number };
export type CloudNoise = { base: Uint8Array<ArrayBuffer>; detail: Uint8Array<ArrayBuffer> };

/** `pic`: address of the picture, `key`: of its colour key. */
export type IceRequest = { pic: string; key: string };
export type CloudMapRequest = { url: string; cover: number[] | null };
/** A map in plain numbers, the first row in the south. */
export type ByteMap = { W: number; H: number; v: Uint8Array<ArrayBuffer> };

// ---------- the worlds, as far as the weather and the sea need them ----------
/** The Earth as the sky over it needs it. */
export type SkyHome = Pick<CelestialBody, 'pos' | 'sun'> & {
  /** Where the light really comes from, when that is not the Sun's own direction. */
  light?: Vector3;
  def: BodyDef & { atmo: WorldAtmo & { mie: Triple; ext: Triple } };
  materials: Material[];
};
export type TideLevels = { now: number; low: number; high: number };
/** The Earth as the sea needs it. */
export type SeaHome = Pick<CelestialBody, 'pos' | 'R'> & {
  terrain: { tide: TideLevels; height(x: number, y: number, z: number): number };
};
export type SeaGround = Ground & { ice?: boolean };

// ---------- the weather ----------
/** The numbers of the weather that change gently from one reading to the next. */
export type Conditions = {
  cover: number;
  dim: number;
  gloom: number;
  fog: number;
  snow: number;
  wet: number;
  rain: number;
  flakes: number;
  e: number;
  n: number;
  low: number;
  mid: number;
  high: number;
  base: number;
  thick: number;
  hail: number;
  dust: number;
  haze: number;
  deep: number;
};
export type Reading = Conditions & {
  name: string;
  temp?: number;
  pressure?: number;
  elevation: number;
  thunder: boolean;
  speed: number;
  gust: number;
  from: number;
};

declare module '@babylonjs/core/scene.js' {
  interface Scene {
    /** How the fog lies on the ground, for the pictures of far trees. */
    fogLies?: { most: number; a: number; per: number } | null;
  }
}
