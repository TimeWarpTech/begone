// Types shared inside src/ui. Nothing here runs.
import type { Vector3 } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { CelestialBody } from '#types/body.ts';

// ---------- drawing ----------
/** [x, y] on a canvas or on a flat picture. */
export type Point2 = [number, number];
export type CanvasSize = { W: number; H: number };
/** A picture of the whole Earth that can be laid on a map. */
export type EarthPicture = HTMLCanvasElement | HTMLImageElement | ImageBitmap | OffscreenCanvas;
/** Pictures of worlds by their name, loaded once. */
export type PictureCache = Record<string, HTMLImageElement>;

// ---------- the search ----------
export type KindId = 'planet' | 'moon' | 'small' | 'star' | 'hole' | 'galaxy' | 'verse' | 'station' | 'city' | 'sight';
export type KindInfo = [group: string, one: string, colour: string, words: string];
export type KindMatch = { kind: KindId; rest: string; sure: boolean };
/** What `search` needs of a thing. */
export type Searchable = {
  kind: KindId;
  /** The plain names. */
  names: string[];
  /** Small = more important. */
  order: number;
  /** False for bare catalogue numbers. */
  common?: boolean;
};
export type SearchOptions = { only?: KindId | null; most?: number };
export type SearchResult<T> = { list: T[]; all: number; kind: KindId | null };
/** What the list of the search field writes. */
export type Findable = Searchable & { name: string; what?: string };
export type FinderSource<T extends Findable> = {
  make(): T[];
  about(item: T): string | undefined;
  go(item: T): void;
};

// ---------- the flat maps ----------
/** A place on the Earth, in degrees. */
export type LonLat = { lon: number; lat: number };
/** Where you are and which way you head (radians from north). */
export type MapMe = LonLat & { turn: number };
/** A spot picked on the map; `name` when a city stands for it. */
export type PickedPlace = LonLat & { name: string | null };
export type ScreenPoint = { clientX: number; clientY: number };
export type CityEntry = [name: string, lon: number, lat: number, pop: number];
/** The parts of the place names (world/earth) that the maps draw. Outlines are lon, lat, lon, lat... */
export type MapPlaces = { countries: { p: number[][] }[]; cities: CityEntry[] };
/** A city name that the flat map has written. */
export type ShownCity = { c: CityEntry; x: number; y: number; w: number };

export type LabelKind = 'country' | 'state' | 'city' | 'spot' | 'road' | 'poi' | 'water';
/** A name on a street-map picture. `u`, `v`: its place on the whole map, 0 to 1. */
export type MapLabel = [text: string, u: number, v: number, kind: LabelKind, rank: number, turn: number];
export type TileRequest = { k: string; z: number; x: number; y: number; lang?: string };
export type TileArt = { image: ImageBitmap; names: MapLabel[] };
export type TileReply = ({ k: string; error?: undefined } & TileArt) | { k: string; error: string };
/** A street-map picture, or the wait for one. */
export type Tile = { ok: false; image?: undefined; names?: undefined } | ({ ok: true } & TileArt);

// ---------- the corner map ----------
export type DotStyle = [colour: string, size: number, keep?: boolean, letter?: string | null];
export type EarthMark = [lon: number, lat: number, ...style: DotStyle];
export type WorldMark = [
  direction: Vector3,
  colour: string,
  size: number,
  keep?: boolean,
  letter?: string | null,
  name?: string,
];
/** A planet in the sky, `direction` in radians from north. */
export type SkyMark = [direction: number, colour: string, name: string, chosen: boolean, above: boolean];
/** Another world seen from close by. */
export type LandedWorld = {
  R: number;
  def: { map?: string; rock?: string; glint?: string };
  terrain?: { height(x: number, y: number, z: number, cell: number): number };
};
export type LandedMe = MapMe & { up: Vector3; north: Vector3; east: Vector3 };
/** The hills around you, worked out a few rows at a time. */
export type Relief = {
  b: LandedWorld;
  reach: number;
  row: number;
  H: Float32Array;
  up: Vector3;
  north: Vector3;
  east: Vector3;
  /** Metres to the east and north of where they were made. */
  away(up: Vector3): Point2;
};
export type DrawnRelief = Relief & { o: HTMLCanvasElement };
/** A world or station around you in space, seen from above. */
export type NearbyPoint = {
  name: string;
  x: number;
  y: number;
  d: number;
  R: number;
  col: string;
  near?: boolean;
  close?: boolean;
  craft?: boolean;
  map?: string;
};

// ---------- the radar in space ----------
export type VectorLike = Triple | { x: number; y: number; z: number };
/** The axes of the radar. */
export type RadarAxes = { right: Triple; up: Triple; fwd: Triple };
export type RadarBody = {
  name: string;
  pos: VectorLike;
  R: number;
  def?: { type?: string; map?: string; glint?: string; ring?: unknown };
  craft?: boolean;
  galaxy?: boolean;
};
export type RadarView = {
  pos: VectorLike;
  forward: VectorLike;
  up: VectorLike;
  velocity?: VectorLike | null;
  bodies: RadarBody[];
  here?: RadarBody | null;
  target?: RadarBody | null;
  north?: VectorLike;
};
export type RadarOptions = {
  tr?: (text: string) => string;
  distance?: (metres: number) => string;
};
/** A body where the radar draws it. */
export type RadarThing = {
  b: RadarBody;
  d: number;
  p: Triple;
  x: number;
  y: number;
  /** The foot of its stalk on the plate. */
  fx: number;
  fy: number;
  z: number;
  near: boolean;
  wide: number;
  goal: boolean;
};
/** A place on the screen that is taken. */
export type Area = [x: number, y: number, w: number, h: number];

// ---------- the map of space ----------
/** Anything that can be picked on the map of space. */
export type MapTarget = {
  name: string;
  R: number;
  kind?: string;
  /** In light years, outside the solar system. */
  p?: Triple;
  galaxy?: boolean;
};
/** A star, galaxy or black hole as the cosmos hands it out. */
export type SkyThing = MapTarget & { p: Triple };
/** What the map needs to draw a galaxy: size in light years, normal of its disc, type and brightness. */
export type GalaxyShape = { R: number; n: Triple; t: number; M: number };
export type PlacedGalaxy = GalaxyShape & { p: Triple };
export type CatalogueGalaxy = PlacedGalaxy & { id: number };
/** The parts of space/cosmos that the map draws. */
export type SkyCatalogue = {
  ready: boolean;
  /** The other universe you are in, or null at home. */
  verse: unknown;
  milky: PlacedGalaxy;
  holes: SkyThing[];
  /** Stars: how many, places, brightness and colour. */
  n: number;
  sp: Float32Array;
  sM: Float32Array;
  sC: Float32Array;
  /** Galaxies of the catalogue. */
  g: number;
  gal: CatalogueGalaxy[];
  /** Invented galaxies, placed around `at` by `_gen`. */
  gen: GalaxyShape[];
  names: { stars: string[]; galaxies: ([name: string, messier?: number] | null | undefined)[] };
  _gen(q: GalaxyShape, at: Triple): Triple;
  thing(kind: 'star' | 'galaxy' | 'milky' | 'sun' | 'gen', i: number, p?: Triple, g?: GalaxyShape): SkyThing;
  holeOf(galaxy: SkyThing): SkyThing | null;
};

/** A planet, moon, star or station of the game. */
export type SystemBody = MapTarget & {
  pos: CelestialBody['pos'];
  def: { type: string; moonOf?: string; rock?: string; ring?: unknown; small?: unknown };
  craft?: boolean;
};
/** A body where the map of space draws it. */
export type MapBody = {
  b: SystemBody;
  sys: number;
  x: number;
  y: number;
  col: string | undefined;
  size: number;
  /** Distance from the Sun on the map, for those that stand still. */
  r?: number;
  ring?: boolean;
  /** Small ones show only when zoomed in further than this. */
  small?: number;
  /** Its path around the Sun. */
  way?: Point2[];
  /** The planet of a moon, and how far from it the moon is drawn. */
  of?: MapBody;
  orbit?: number;
};
export type SpaceScene = {
  /** Two lists of bodies. */
  systems: SystemBody[][];
  /** Stations near Earth. */
  craft: SystemBody[];
  me: { sys: number; pos: CelestialBody['pos'] } | null;
  /** Julian day. */
  now: number;
  /** Turns a place in the game into ecliptic axes. */
  flat(x: number, y: number, z: number): number[];
  /** Where you are among the stars, in light years. */
  at: Triple | null;
};
