// Types shared inside src/world, also between each worker and the module that asks it.

import type { AtmoDef } from '#atmosphere/types.ts';
import type { buildCity } from '#city/cityBuild.ts';
import type { Vector3 } from '#core/babylon.ts';
import type { Triple, TurningDef } from '#core/types.ts';
import type { Air, CelestialBody } from '#types/body.ts';
import type { ImpostorTemplate } from './impostor.ts';
import type { Terrain } from './terrain.ts';

// ---------- the worlds, as written in bodies.ts ----------
export type BodyKind = 'rock' | 'giant' | 'sun' | 'hole';
export type TerrainKind = 'earth' | 'moon' | 'mars' | 'venus' | 'mercury' | 'small';
/** The hand data of a world's air: what the tables need, and how the sky looks with it. */
export type WorldAtmo = AtmoDef & {
  /** How far forward the haze throws the light. */
  g?: number;
  amb?: Triple;
  under?: Triple;
};
export type CloudDef = { alt: number; cover: number; map: string; live?: boolean; tint: Triple };
export type BodyDef = {
  name: string;
  type: BodyKind;
  R: number;
  gravity: number;
  facts: string;
  /** Where it stands, set by the game for the time it is. */
  pos?: Triple;
  small?: boolean;
  moonOf?: string;
  terrain?: TerrainKind;
  /** File of the height map. */
  dem?: string;
  seed?: number;
  map?: string;
  night?: string;
  sat?: number;
  gain?: number;
  rock?: string;
  glint?: string;
  surfaceT?: [number, number];
  liquid?: number;
  liquidColor?: Triple;
  air?: (h: number) => Air;
  atmo?: WorldAtmo;
  clouds?: CloudDef;
  /** [radius at the equator, radius at the poles, mass times G, J2] */
  shape?: [number, number, number, number];
  deep?: Triple;
  ring?: { inner: number; outer: number };
  pole?: [number, number];
  /** Surface temperature of a star in kelvin, its light against the Sun and its colour. */
  T?: number;
  lum?: number;
  tint?: Triple;
  /** How much the air bends light: n - 1 and sqrt(pi R / 2 HR). */
  bend?: { N: number; F: number };
};
/** A world with ground, placed in the sky. */
export type PlanetDef = BodyDef & {
  seed: number;
  terrain: TerrainKind;
  rock: string;
  sat: number;
  gain: number;
  pos: Triple;
};
/** What a worker needs of a world to make its ground. */
export type TerrainDef = Pick<PlanetDef, 'name' | 'R' | 'seed' | 'terrain' | 'dem' | 'rock' | 'map' | 'liquid'>;

// ---------- ground ----------
/** Heights of one live tile in metres times 3.5, sometimes with where the ground was made for a railway behind them. */
export type ElevationTile = Int16Array<ArrayBufferLike> & { flat?: Uint8Array; calm?: Uint8Array };
export type ElevationTiles = Map<number, ElevationTile>;
/** The maps a world is shaped from. `color` and `cities` ([x, y, z, radius in km]) are of the Earth. */
export type TerrainData = {
  dem?: Int16Array;
  tiles?: ElevationTiles;
  color?: Uint8Array;
  cities?: number[][];
};
export type PropKind =
  | 'lamp'
  | 'signal'
  | 'busstop'
  | 'bench'
  | 'bin'
  | 'postbox'
  | 'fountain'
  | 'hydrant'
  | 'bollard'
  | 'house'
  | 'tower'
  | 'pine'
  | 'snowpine'
  | 'round'
  | 'rock'
  | 'palm'
  | 'cactus'
  | 'shard'
  | 'spike'
  | 'mushroom';

// ---------- the drawing ----------
/** Smallest and largest x, y, z. */
export type Box = [number, number, number, number, number, number];
export type CameraView = { f: Vector3; c: number; s: number };
/** What every world is told before a frame is drawn. */
export type ViewContext = { cam: Vector3; focus: Vector3; view: CameraView };
/** The axes of a world in the game's axes: longitude 0, the pole and 90° east. */
export type Basis = [Vector3, Vector3, Vector3];
/** A world as far as turning it is concerned. `basisN` and `basis` are remembered here. */
export type BasisOwner = { still?: boolean; def: TurningDef; basisN?: number; basis?: Basis };
/** A world as far as the light on it is concerned. The rest is remembered here. */
export type ShadedBody = Pick<CelestialBody, 'name' | 'R' | 'pos' | 'still'> & {
  def: { name: string; moonOf?: string };
  gain?: number;
  kin?: ShadedBody[];
  shadeN?: number;
  shades?: ShadedBody[];
  toldN?: number;
  toldLit?: number;
};
export type TurnedBody = ShadedBody & BasisOwner & { sun: Vector3; light?: Vector3; wasTurned?: boolean };

declare module '@babylonjs/core/Meshes/mesh.js' {
  interface Mesh {
    /** How many corners a mesh made by solid() draws. */
    count?: number;
    /** Drawn together with the others of its material (flock.ts), with what that takes. */
    flock?: boolean;
    box?: Box | null;
    rad?: number;
    world?: { wasTurned?: boolean };
    near?: number;
    /** The matrices of the thin instances, and whether they are invented houses. */
    mats?: Float32Array;
    built?: boolean;
    /** Simpler shapes and flat pictures of the same scenery, for further away. */
    low?: Mesh;
    flat?: Mesh;
    /** Attributes of single bytes, which the types of the library leave out. */
    setVerticesData(kind: string, data: Uint8Array, updatable?: boolean, stride?: number): Mesh;
    /** Where the flat pictures of a thing take over from the mesh, and the pictures a layer of them shows. */
    impostorNear?: number;
    template?: ImpostorTemplate;
  }
}

declare module '@babylonjs/core/Materials/drawWrapper.js' {
  interface DrawWrapper {
    /** Which state of the settings it was last found ready with (shaders.ts). */
    sure?: number;
  }
}

// ---------- what is built on a square of the map ----------
/** The corners and triangles of one part of a square, as they are filled. */
export type Bucket = { pos: number[]; nor: number[]; col: number[]; uv: number[]; idx: number[] };
/** Things you cannot walk through, and can stand on. */
export type Footprint = { pts: number[]; rings: number[]; items: number[] };
/** What the landmarks are built into: one square of the map, and how to add to it. */
export type LandmarkSite = {
  R: number;
  t: Terrain;
  tx: number;
  ty: number;
  bucket(x: number, y: number): Bucket;
  put(b: Bucket, d: Triple, r: number, n: Triple, c: number[], u: number, v: number): number;
  tri(b: Bucket, i: number, j: number, k: number): void;
  foot: Footprint | null;
};

// ---------- the tile workers ----------
export type TileAddress = { f: number; l: number; i: number; j: number };
/** A square of the map to build. */
export type CityTile = Parameters<typeof buildCity>[1];
export type TileJob = TileAddress & { body: string; city?: undefined };
export type CityJob = { body: string; city: CityTile };
export type TileWorld = { def: TerrainDef; tiles?: ElevationTiles; t: Terrain };
/** The meshes and the scenery of one tile. */
export type TileData = {
  /** The map of the whole world shaped it, and which version of that map there was. */
  dem: boolean;
  maps: number;
  pos: Float32Array<ArrayBuffer>;
  nor: Float32Array<ArrayBuffer>;
  col: Float32Array<ArrayBuffer>;
  dp: Float32Array<ArrayBuffer>;
  hz0: Uint8Array<ArrayBuffer>;
  hz1: Uint8Array<ArrayBuffer>;
  C: Triple;
  rad: number;
  hi: number;
  /** Matrices of the scenery, by kind. */
  props?: Partial<Record<PropKind, Float32Array<ArrayBuffer>>>;
  /** x, y, z and radius of what you cannot go through: real things, and invented houses. */
  solids?: number[];
  invented?: number[];
  transfer: ArrayBuffer[];
};
export type CityResult = ReturnType<typeof buildCity> | { error: string; transfer: ArrayBuffer[] };
export type TileRequest =
  | { tileFor: string; key: number; data: ElevationTile | null; flat?: Uint8Array | null }
  | { def: TerrainDef; data?: TerrainData }
  | { demFor: string; dem: Int16Array }
  | ((TileJob | CityJob) & { id: number });
export type TileAnswer = { id: number } & (TileData | CityResult);

// ---------- the other workers ----------
export type DemRequest = { name: string; colour?: boolean };
export type DemAnswer = { id: number; v?: Int16Array | Uint8Array; error?: string };
/** One square of a web map. `tpl`: its address with {z}, {x} and {y}. */
export type MapSquare = { tpl: string; z: number; x: number; y: number };
export type PictureRequest = { url: string; tile?: undefined };
export type HeightRequest = { key: number; tile: MapSquare; url?: undefined };
export type PictureAnswer = { a: Uint8ClampedArray<ArrayBuffer> | Uint8Array<ArrayBuffer> };
export type HeightAnswer = { a: ElevationTile; flat: Uint8Array | null };
export type PixelRequest = (PictureRequest | HeightRequest) & { id: number };
