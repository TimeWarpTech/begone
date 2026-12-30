// Types shared inside src/space. Nothing here runs.
import type { Matrix, Quaternion, Vector3 } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { BodyDef, ViewContext, WorldAtmo } from '#world/types.ts';

// ---------- the Sun and the planets ----------
/** Something on the face of the Sun. Angles in degrees, `size` in radii of the Sun. */
export type SunPatch = { lat: number; lon: number; size: number; tilt: number };
/** A group of spots; `n` is its number in the lot. */
export type SpotGroup = SunPatch & { n: number };
/** A painted spot on a giant: place and half size in degrees. */
export type PaintedSpot = {
  lon: number;
  lat: number;
  w: number;
  h: number;
  /** Days for one turn, + = anticlockwise. */
  turn?: number;
  /** Gone since this moment. */
  until?: number;
};
/** A methane storm on Titan. */
export type TitanStorm = { from: number; days: number; lat: number; lon: number; wide: number };

// ---------- what the bodies are made from ----------
/** A world as written in bodies.ts, once it has its place. */
export type PlacedDef = BodyDef & { pos: Triple };
export type GiantDef = PlacedDef & {
  atmo: WorldAtmo;
  /** How far a ring drawn without a pole leans, in degrees. */
  ring?: { tilt?: number };
};
export type StarDef = PlacedDef & { tint: Triple };
/** What the eye sees of the stars. */
export type EyeView = { limit: number; air: number; up: Vector3; px: number; dim: number };
/** The air of the world the camera is in, as far as it bends the light from outside. */
export type AirView = {
  def: { R: number; atmo: { HR: number }; bend?: { N: number; F: number } };
  up: Vector3;
  h: number;
  /** Makes the Sun as bright behind the air as it looks. */
  boost?: number;
};
/** What a body needs to know to draw a frame. */
export type DrawContext = ViewContext & {
  q: Quaternion;
  stars: Matrix;
  sky?: AirView;
  tint?: Vector3;
  /** How much the eye has got used to the light. */
  eye?: number;
  /** The part of the Sun that nothing stands in front of. */
  free?: number;
};

// ---------- galaxies and universes ----------
/** The rules of a universe: see `invent`. */
export type Law = { seed: number; mix: Triple; size: Triple; M: number; tone: Triple };
export type Universe = Law & { id: number; name: string; facts: string };
/** A galaxy. Surveyed ones have `p` and `id`, invented ones `b`. Lengths in light years. */
export type GalaxyData = {
  R: number;
  /** The way the disc faces. */
  n: Triple;
  /** Type: elliptical, lens-shaped, spirals, irregular. */
  t: number;
  M: number;
  q: number;
  p?: Triple;
  b?: Triple;
  id?: number;
  name?: string;
};
export type PlacedGalaxy = GalaxyData & { p: Triple };
export type InventedGalaxy = GalaxyData & { b: Triple };
/** A measured black hole that stands alone. */
export type HoleEntry = [
  name: string,
  ra: number,
  dec: number,
  lightYears: number,
  suns: number,
  otherNames: string[],
  facts: string,
];
/** What dust does to a star: magnitudes to add and factors for its colour. */
export type Veil = { dm: number; rgb: number[] };

// ---------- things to choose and fly to, outside the solar system ----------
export type StarKind = 'star' | 'sun';
export type GalaxyKind = 'milky' | 'galaxy' | 'gen';
export type ThingKind = StarKind | GalaxyKind;
type CosmicCommon = {
  name: string;
  facts: string;
  key: string;
  /** Light years from the Sun, along the axes of the stars. */
  p: Triple;
  R: number;
  gravity: number;
  cosmic: true;
  still: true;
  landable: false;
  verse: Universe | null;
  /** Where it is in the game. */
  readonly pos: Vector3;
};
export type CosmicStar = CosmicCommon & {
  kind: StarKind | 'fill';
  M: number;
  def: { type: 'sun'; lum: number; T: number; tint: Triple };
};
export type CosmicGalaxy = CosmicCommon & {
  kind: GalaxyKind;
  galaxy: GalaxyData;
  /** Mass of the black hole in its middle, in Suns; 0: none. */
  hole: number;
  /** That mass was measured. */
  sure: boolean;
  def: { type: 'galaxy' };
};
export type CosmicHole = CosmicCommon & {
  kind: 'hole';
  mass: number;
  def: { type: 'hole' };
  /** The galaxy it is in the middle of. */
  of?: CosmicGalaxy;
};
/** What `Cosmos.thing` and its neighbours hand out. */
export type CosmicThing = CosmicStar | CosmicGalaxy | CosmicHole;
/** A universe as something to choose. It has no place. */
export type CosmicVerse = {
  name: string;
  facts: string;
  key: string;
  verse: Universe | null;
  kind: 'verse';
  cosmic: true;
  still: true;
  landable: false;
  gravity: number;
  R: number;
  def: { type: 'universe' };
};
