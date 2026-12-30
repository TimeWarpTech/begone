// What the parts of the game's glue hand to each other.

import type { bent } from '#atmosphere/skytables.ts';
import type { Train } from '#city/trains.ts';
import type { RailSquare, Station, TrackSeg, TunnelStation } from '#city/types.ts';
import type { Mesh, Quaternion, ShaderMaterial, TransformNode, Vector3 } from '#core/babylon.ts';
import type { GraphicsChoice } from '#core/rescue.ts';
import type { Options } from '#core/settings.ts';
import type { Triple } from '#core/types.ts';
import type { units } from '#core/units.ts';
import type { SavedLook } from '#life/types.ts';
import type { RideGround } from '#ship/types.ts';
import type { Nearest } from '#space/cosmos.ts';
import type { Hole, Star } from '#space/space.ts';
import type { CosmicThing, CosmicVerse, DrawContext, GalaxyData, Universe } from '#space/types.ts';
import type { Air, CelestialBody } from '#types/body.ts';
import type { Findable } from '#ui/types.ts';
import type { Places } from '#world/earth.ts';
import type { Planet } from '#world/planet.ts';
import type { BodyDef } from '#world/types.ts';

/** Any world, star or black hole, with what only some of them have. */
export type Body = CelestialBody & {
  def: BodyDef;
  update(ctx: DrawContext): void;
  materials?: ShaderMaterial[];
  propTiles?: Planet['propTiles'];
  /** Kept by the ones that turn. */
  J2?: number;
  pullAside?(d: Vector3, r: number): Vector3;
  pull?(d: Vector3, r: number): number;
  radius?(d: Vector3): number;
  felt?(d: Vector3, r: number): number;
  ringGap?(pos: Vector3): number | null | undefined;
  ringN?: Vector3;
  layer?(h: number): string;
  dust?: number;
  rain?: number;
  gain?: number;
  /** The star or black hole out there that this one stands for. */
  of?: CosmicThing;
};

/** Anything that can be chosen, marked and flown to. */
export interface Target {
  name: string;
  pos: Vector3;
  R: number;
  facts?: string;
  def: { type: string; moonOf?: string; small?: boolean; ring?: unknown; lum?: number };
  cosmic?: boolean;
  /** The world a named place is on. */
  body?: CelestialBody;
  dir?: Vector3;
  mark?: boolean;
  craft?: boolean;
  crystal?: boolean;
  minor?: boolean;
  move?: Vector3;
  galaxy?: GalaxyData;
  of?: object;
  on?: boolean;
  kind?: string;
  p?: Triple;
  mass?: number;
  gravity?: number;
  verse?: Universe | null;
}
/** What can be jumped to: a place, or another universe. */
export type Destination = Target | CosmicVerse;

export interface Crystal extends Target {
  crystal: true;
  sys: number;
  planet: Planet;
  dir: Vector3;
  node: TransformNode;
  gem: Mesh;
  beam: Mesh;
  r: number;
  taken: boolean;
}
export interface Mark extends Target {
  mark: true;
  on: boolean;
  lon: number;
  lat: number;
  dir: Vector3;
  landable: boolean;
  facts: string;
}

export type DeathKind =
  'impact' | 'burn' | 'wall' | 'star' | 'melt' | 'sea' | 'crush' | 'hole' | 'venus' | 'meteor' | 'ring';

export type Ship = {
  pos: Vector3;
  vel: Vector3;
  q: Quaternion;
  throttle: number;
  /** The mouse stick. */
  sx: number;
  sy: number;
  /** Turning speeds. */
  wx: number;
  wy: number;
  wz: number;
  landed: boolean;
  auto: boolean;
  nav: Target | null | undefined;
  face: Target | null;
  boost: number;
  alt: number;
  h: number;
  body: Body;
  hull: number;
  temp: number;
  safety: boolean;
  dead: { body: Body; kind: DeathKind; t: number } | null;
  turbo: boolean;
  turboK: number;
  /** Warp: seconds since it was asked for. */
  drive: { t: number } | null;
  driveK: number;
  homing: boolean;
  shield: number;
  /** Flown by forces. */
  phys: boolean;
  /** Engines off, when flown by forces. */
  off: boolean;
  /** Metres under ground, and under water. */
  rock: number;
  deep: number;
  stag: number;
  coast?: boolean;
  /** The world it moves along with. */
  ref?: Body | null;
  own?: boolean;
  carry?: boolean;
  dig?: boolean;
  held?: boolean;
  heldTold?: boolean;
  afloat?: boolean;
  onBed?: boolean;
  dived?: boolean;
  restAlt?: number;
  spot?: Vector3 | null;
  spotOk?: boolean;
  layer?: string;
  skyT?: number;
  airNow?: Air;
  outside?: number;
  glow?: number;
  warn?: DeathKind | null;
};

export type Player = {
  pos: Vector3;
  v: Vector3;
  vr: number;
  heading: Vector3;
  pitch: number;
  grounded: boolean;
  fuel: number;
  face: Vector3;
  step: number;
  planet: Body;
  jet: boolean;
  swim: boolean;
  /** How far under the floating place you have dived, in metres, and how fast you sink or rise. */
  deep: number;
  sink: number;
  up: Vector3;
  chute?: boolean;
};

/** Between the stars. */
export type Deep = {
  guest: CosmicThing | null;
  body: Star | Hole;
  near: Nearest | { thing: CosmicThing } | null;
  from: Triple;
  facing: boolean;
  lens: number;
  list: Target[] | null;
  listAt: number;
  told?: boolean;
};

/** While you ride, your place is counted inside the carriage. */
export type Ride = {
  t: Train;
  i: number;
  x: number;
  z: number;
  yaw: number;
  at: Vector3;
  face?: number;
};

/** What the player chose, and what is saved of them. */
export type GameOptions = Options &
  GraphicsChoice & {
    trial?: GraphicsChoice;
    vol: number;
    sens: number;
    invert: boolean;
    set: number;
    fps: boolean;
    ship: string;
    paint: number;
    suit: number;
    seen: string[];
    taken: string[];
    visited: string[];
    lang?: string;
    units?: Partial<typeof units>;
    person?: SavedLook;
  };

/** A mesh as the scene and a root node hand them out. */
export type AnyMesh = ReturnType<TransformNode['getChildMeshes']>[number];
/** A station of the metro under the ground, or of a railway out in the open. */
export type RailStation = Station<TrackSeg, RailSquare>;
export type AnyStation = (TunnelStation | RailStation) & {
  /** Where the way down is, found once. */
  dir?: Vector3;
  /** What its sign in the street says, made once. */
  sign?: { dir: Vector3 | null | undefined; name: string; along: Vector3 };
};
/** The station you can use from where you stand. */
export type Stop = { s: AnyStation; e: number; below: boolean };
/** The camera's axes and the screen, to put a label on a place. */
export type View = { w: number; h: number; f: number; Fw: Vector3; U: Vector3; R: Vector3 };
/** A city or a continent with its name on the screen. */
export type Tag = { name: string; lon: number; lat: number; big?: boolean; dir?: Vector3; pop?: number };
export type PlaceInfo = ReturnType<Places['at']> & { city?: ReturnType<Places['near']>[number] };
/** A label of the screen: what it names, and its element. */
export type Label = { b: Target | null; el: HTMLDivElement; off: boolean; hide(): void };
/** A line of the list of places at the left. */
export type Spot = { name: string; far: string; kind: string; gem?: boolean } & (
  | { go: Target; lon?: undefined; lat?: undefined }
  | { go?: undefined; lon: number; lat: number }
);
/** Something the search knows. */
export type FoundItem = Findable & {
  get: (() => Destination) | null;
  far?: () => number;
  spot?: [string, number, number, number?];
};
export type FoundMore = {
  also?: string[];
  far?: () => number;
  common?: boolean;
  spot?: [string, number, number, number?];
  what?: string;
};
/** Specks around the ship: dust, ice and flakes. */
export type Motes = { m: Mesh; buf: Float32Array; size: number; pts: number[][] };
/** A button of the options, which also steps through its choices. */
export type OptionControl = HTMLElement & { step?: (direction: number) => void };
/** A mesh with what flocks know of it. */
export type Drawn = Mesh & { flock?: boolean; count?: number };
/** Ground as something stands on it: a roof, a tunnel's floor, the sea floor or ice. */
export type Standing = RideGround & { roof?: boolean; bed?: boolean; ice?: boolean };
export type BendingDef = Parameters<typeof bent>[0];
