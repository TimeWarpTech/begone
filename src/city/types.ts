// Types shared by the city modules and their workers. Nothing here runs.
import type { VectorTileLayer } from '@mapbox/vector-tile';
import type { Mesh, Vector3 } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { Planet } from '#world/planet.ts';
import type { Box, PropKind } from '#world/types.ts';

// ---------- the map ----------
export type Point2 = { x: number; y: number };
export type Ring = Point2[];
/** [x0, y0, x1, y1]. */
export type Bounds = [number, number, number, number];
/** A spot as two numbers, in map units. */
export type Pair = [number, number];
export type Layers = Record<string, VectorTileLayer>;
/** What the map says about a thing. */
export type MapProps = {
  class?: string;
  subclass?: string;
  brunnel?: string;
  service?: string;
  access?: string;
  surface?: string;
  colour?: string;
  name?: string;
  'name:latin'?: string;
  layer?: number;
  level?: number;
  indoor?: number;
  ramp?: number;
  oneway?: number;
  rank?: number;
  hide_3d?: boolean;
  render_height?: number;
  render_min_height?: number;
};

// ---------- the world around ----------
export type GroundHit = { r: number; liquid: boolean };
/** The ground of a world as the workers ask it, by direction. */
export type Terrain = { ground(x: number, y: number, z: number): GroundHit };

/** The Earth, with what the city tells it: where the ground is built over. */
export type Earth = Planet & { blocked?(dir: Vector3): boolean | undefined };
/** The scenery that a grove can be planted with. */
export type PlantKind = Exclude<PropKind, 'rock'>;

// ---------- buildings, made in a worker ----------
export type CityJob = {
  x: number;
  y: number;
  full: boolean;
  buf: ArrayBuffer;
  /** The squares to the west, east, north and south. */
  beside?: (ArrayBuffer | null)[] | null;
  extra?: string | null;
  photo?: Uint8Array | Uint8ClampedArray | null;
};
export type MeshData = {
  pos: Float32Array<ArrayBuffer>;
  nor: Float32Array<ArrayBuffer>;
  col: Float32Array<ArrayBuffer>;
  uv: Float32Array<ArrayBuffer>;
  idx: Uint32Array<ArrayBuffer>;
  box: Box;
};
export type Foot = {
  pts: Float32Array<ArrayBuffer>;
  rings: Uint32Array<ArrayBuffer>;
  items: Float64Array<ArrayBuffer>;
  unit: number;
};
/** Trees and street things that are shown together. */
export type GroveData = {
  C: number[];
  kinds: Partial<Record<PlantKind, Float32Array<ArrayBuffer>>>;
  solids: number[];
  mid: number[];
  rad: number;
  reach?: number;
};
export type Woods = { any: boolean; groves: GroveData[] };
/** The outline of a platform; `S` holds the pieces of track of one up on a bridge. */
export type SlabData = { ring: Ring; box: Bounds; high?: boolean; S?: Float64Array<ArrayBuffer> };
export type ShopData = [name: string, kind: string, d: Triple, r: number, n: number[], w: number];
export type CityBuilt = {
  meshes: MeshData[];
  C: number[];
  foot: Foot | null;
  decks: Float64Array<ArrayBuffer> | null;
  slabs: SlabData[];
  woods: Woods | null;
  shops: ShopData[] | null;
  lights: Float64Array<ArrayBuffer> | null;
  gates: Float64Array<ArrayBuffer> | null;
  transfer: ArrayBuffer[];
};
/** A name on a wall. */
export type Shop = { name: string; kind: string; d: Vector3; r: number; n: Vector3; w: number };

// ---------- tracks ----------
export type TrackRoad = {
  rail?: boolean;
  metro?: boolean;
  tram?: boolean;
  slow?: boolean;
  bridge?: boolean;
  /** A ramp under the open sky. */
  open?: boolean;
  /** Which way trains keep: 1 or -1, once chosen. */
  way?: number;
};
export type TrackPoint = {
  x: number;
  y: number;
  d: Triple;
  /** Radius; 0 while it is not known. */
  h: number;
  v?: Vector3 | null;
  due?: number;
  node?: boolean;
  dir?: Pair;
  bridge?: boolean;
  way?: Pair;
};
/** One piece of track or road from `a` to `b`. */
export type TrackSeg = {
  a: TrackPoint;
  b: TrackPoint;
  dx: number;
  dy: number;
  road: TrackRoad;
  i: number;
  unit: number;
  open?: boolean;
  out?: boolean;
  /** The key of its square, for tracks above ground. */
  T?: string;
  halt?: string;
  haltM?: number;
  haltT?: number;
  /** No train is sent here before this time. */
  next?: number;
};
/** The tracks that belong together: a tunnel, or one square above ground. */
export type Net = {
  key: string;
  segs: TrackSeg[];
  out?: boolean;
  spurs?: boolean;
  adj?: Map<TrackPoint, TrackSeg[]>;
  ends?: TrackPoint[];
};

export type TunnelPoint = TrackPoint & {
  mouth: boolean;
  /** Radius of the ground. */
  g: number;
  far: number;
  deep: number;
  line: number;
  up: number;
  lift?: number;
};
export type TunnelRoad = TrackRoad & { s: number[]; w: number; open: boolean; own: boolean; layer: number };
export type TunnelSeg = TrackSeg & {
  a: TunnelPoint;
  b: TunnelPoint;
  road: TunnelRoad;
  half: number;
  open: boolean;
  /** Half widths at both ends, once known. */
  wa?: number;
  wb?: number;
  bend?: boolean;
  /** It has a platform. */
  st?: boolean;
};
export type WideSeg = TunnelSeg & { wa: number; wb: number };
export type TunnelMesh = Mesh & { C: Vector3; open: boolean; seen: boolean };
export type Tunnel = Omit<Net, 'segs'> & {
  meshes: TunnelMesh[];
  segs: TunnelSeg[];
  tiles: Set<number>;
  unit: number;
  wide?: boolean;
  /** The pieces under the open sky. */
  open?: WideSeg[];
  roads?: Set<TunnelRoad>;
  shown?: boolean;
  near?: boolean;
};
export type RailSquare = Net & { k: number; out: true; spurs: boolean; unit?: number };

/** Where a train stops beside a platform, and where you stand. */
export type PlatformSpot = {
  q: TrackSeg;
  t: number;
  d: Vector3;
  r: number;
  along: Vector3;
  up?: boolean;
  sign?: Vector3 | null;
  T?: Tunnel;
};
export type Station<Seg extends TrackSeg = TrackSeg, Square extends Net = Net> = {
  name: string;
  metro: boolean;
  tram?: boolean;
  out?: boolean;
  d: Vector3;
  x: number;
  y: number;
  unit: number;
  k?: number;
  /** The closest piece of track with a platform. */
  q?: Seg;
  tracks: { m: number; q: Seg; T?: Square; t: number }[];
  at?: PlatformSpot | null;
};
export type TunnelStation = Station<TunnelSeg, Tunnel>;
export type Halting<Seg extends TrackSeg, Square extends Net> = { s: Seg; T: Square; v?: Vector3; e?: number };

// ---------- messages of the tunnel worker ----------
export type SquareRequest = {
  url: string;
  x: number;
  y: number;
  rail?: boolean;
  surface?: boolean;
  cars?: boolean;
};
export type MapStop = { name: string; metro: boolean; light: boolean; tram: boolean; p: Pair };
export type TunnelNode = { p: Pair; mouth: boolean };
export type TunnelEdge = {
  a: number;
  b: number;
  p: number[];
  w: number;
  layer: number;
  open: boolean;
  own: boolean;
  /** Length in metres, worked out by the game. */
  len?: number;
};
export type TunnelData = {
  rail: boolean;
  key: string;
  nodes: TunnelNode[];
  edges: TunnelEdge[];
  deep: boolean;
  local?: boolean;
};
export type TunnelReply = { list: TunnelData[]; stops?: MapStop[] };
export type SurfaceEdge = {
  a: number;
  b: number;
  p: number[];
  metro: boolean;
  tram: boolean;
  bridge: boolean;
  slow: boolean;
};
export type SurfaceReply = { nodes: Pair[]; edges: SurfaceEdge[]; spurs: boolean; stops: MapStop[] };
export type CarEdge = {
  a: number;
  b: number;
  p: number[];
  w: number;
  /** Place in the list of kinds of street, the biggest first. */
  c: number;
  one: number;
  ramp: boolean;
  kind: string;
  layer: number;
};
export type CarsReply = { nodes: [x: number, y: number, cut: boolean][]; edges: CarEdge[]; town?: boolean };

// ---------- messages of the parking worker ----------
/** A place for one car. */
export type ParkPlace = {
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Kind of car. */
  k: number;
  tone: number;
  lot: boolean;
};
export type ParkRequest = { text: string; x: number; y: number; left: boolean };
export type ParkReply = { spots: ParkPlace[] };

// ---------- messages of the street worker ----------
export type StreetRequest = { id: number; z: number; x: number; y: number; px: number };
/** A street name as a line: x, y, x, y, ... in units of the whole map. */
export type StreetName = [name: string, line: number[]];
export type StreetPicture = {
  data: Uint8Array<ArrayBuffer>;
  mask: Uint8Array<ArrayBuffer> | null;
  names: StreetName[];
};
export type StreetReply = StreetPicture & { id: number; error?: string };
