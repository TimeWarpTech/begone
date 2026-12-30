// Types shared by the living things. Nothing here runs.
import type { InstancedMesh, Mesh, TransformNode, Vector3 } from '../core/babylon.ts';
import type { Triple } from '../core/types.ts';
import type { CelestialBody } from '../types/body.ts';
import type { bodyOf } from './personShape.ts';

// ---------- the person ----------
export type Build = {
  id: string;
  name: string;
  shoulder: number;
  chest: number;
  waist: number;
  hips: number;
  neck: number;
};
export type Swatch = [name: string, colour: string];
export type HairStyle = 'short' | 'long' | 'bun' | 'curly' | 'none';
/** The saved choices of how you look. `tall` is in cm; the others are places in the lists. */
export type Look = {
  tall: number;
  build: number;
  skin: number;
  hair: number;
  hairColour: number;
  helmet: 'auto' | 'on';
};
/** Choices as they were saved: anything may be missing or impossible. */
export type SavedLook = Partial<Record<keyof Look, unknown>>;
export type BodySize = ReturnType<typeof bodyOf>;
/** Turns of the joints about X, left and right. */
export type Pose = {
  legs: number[];
  knees: number[];
  arms: number[];
  elbows: number[];
  lean?: number;
  drop?: number;
};
export type Person = {
  root: TransformNode;
  rig: TransformNode;
  trunk: TransformNode;
  head: TransformNode;
  legs: TransformNode[];
  knees: TransformNode[];
  arms: TransformNode[];
  elbows: TransformNode[];
  jets: Mesh[];
  look: Look;
  size: BodySize;
  pose(pose: Pose): void;
  walk(phase: number, v: number, air?: boolean): void;
  /** Sits with the hips at [y, z]; feet (one each) and hands go to [y, z]. All in the frame of what is ridden. Gives where the root goes. */
  sit(hips: number[], feet: number[][], hands: number[], lean: number): Vector3;
  /** Under the helmet hair would stick out of the glass, so only short hair stays as it is. */
  helmet(on: boolean): void;
  dispose(): void;
};

// ---------- the animals ----------
/** A four-legged animal. */
export type Quad = {
  /** Real height at the shoulder, which the finished animal is brought to. */
  tall?: number;
  /** Body length, width and depth in metres. */
  L: number;
  W: number;
  B: number;
  /** Leg length. */
  H: number;
  t: number;
  neck: [length: number, lean: number];
  head: [size: number, snout: number];
  col: string;
  speed: number;
  trunk?: number;
  ears?: [size: number, colour: string];
  spots?: string;
  stripes?: string;
  mane?: string;
  face?: string;
  hump?: number;
  antlers?: number;
  horns?: number;
  glow?: boolean;
  six?: boolean;
};
/** How a two-legged one is dressed and built. */
export type Outfit = {
  skin: string;
  top: string;
  trousers: string;
  hs?: number;
  H?: number;
  tall?: number;
  eye?: string;
  es?: number;
  hair?: string;
  alien?: boolean;
};
/** The meshes and the ways of one kind of animal, from which each one is an instance. */
export type Template = {
  body: Mesh;
  /** Missing for those without legs. */
  leg?: Mesh;
  /** Where each leg is and its place in the step. */
  legs: Triple[];
  H: number;
  speed: number;
  r: number;
  k?: number;
  biped?: boolean;
  hop?: number;
  waddle?: number;
  swim?: number;
  fly?: number;
  float?: boolean;
};
/** A world as animals need it. `blocked`: built over, so that they cannot stand there. */
export type LivingWorld = Pick<CelestialBody, 'name' | 'R' | 'landable' | 'pos' | 'ground'> & {
  blocked?(dir: Vector3): boolean | undefined;
};
export type Place = { lat: number; lon: number; continent: string | null; town?: boolean };
/** A place with what the ground there is like. */
export type Spot = Place & { sea: boolean; depth: number; h: number };
export type Animal<Name extends string> = {
  t: Template;
  name: Name;
  root: TransformNode;
  b: InstancedMesh;
  legs: { l: InstancedMesh; ph: number }[];
  dir: Vector3;
  r: number;
  n: Vector3;
  liquid: boolean;
  head: Vector3;
  turn?: Vector3;
  v: number;
  goal: number;
  wait: number;
  ph: number;
  size: number;
  alt: number;
};
export type Herd<Name extends string> = {
  name: Name;
  body: LivingWorld;
  all: Animal<Name>[];
  centre: Vector3;
  t: number;
  /** Height above the ground that the flying ones keep. */
  alt: number;
  over?: boolean;
};
export type LifeEvents<Name extends string> = {
  saved?: Iterable<string>;
  found(name: Name, count: number): void;
  contact(name: Name): void;
};
/** Where you are and what you do, as the animals notice it. */
export type Surroundings = {
  on: boolean;
  playing: boolean;
  body: LivingWorld;
  focus: Vector3;
  up: Vector3;
  alt: number;
  frame: number;
  inShip: boolean;
  landed?: boolean;
  speed: number;
  forward: Vector3;
  place(dir: Vector3): Place;
  playerRun?: boolean;
};
