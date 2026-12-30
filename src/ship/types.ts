// The shapes the ship modules share. Types only.
import type { Mesh, Quaternion, StandardMaterial, TransformNode, Vector3 } from '#core/babylon.ts';
import type { Vec3 } from '#flight/types.ts';
import type { Air, Ground } from '#types/body.ts';

export type { Vec3 };

// ---- layout ----
export interface GridData {
  positions: number[];
  indices: number[];
  uvs: number[];
}
/** A block of skin: from z0 to z1, between the angles a0 and a1. */
export interface Plate {
  z0: number;
  z1: number;
  a0: number;
  a1: number;
  lift: number;
}
/** Where a leg stands in the way of someone walking. */
export interface Leg {
  at: Vec3;
  r: number;
}

// ---- plumes and engines ----
export interface PlumeLook {
  core: Vec3;
  tail: Vec3;
  shock: Vec3;
  len: number;
  alpha: number;
  diamonds: number;
}
export interface Envelope {
  power: number;
  grow: number;
  shock: number;
}
export interface Plume {
  mesh: Mesh;
  radius: number;
  state: Envelope;
  target: number;
  throttle: number;
  air: number;
  time: number;
  length: number;
  width: number;
  set(throttle: number, air?: number): void;
  update(dt: number): void;
  shape(): void;
}
export interface EngineHandle {
  root: TransformNode;
  gimbal: TransformNode;
  flame: Mesh[];
  plumes: Plume[];
  meshes: Mesh[];
  length: number;
  exitRadius: number;
  setPlume(throttle: number, pressure?: number, jet?: number): void;
  updatePlume(dt: number): void;
}

// ---- ship models ----
/** What main.js does with a flame: the old meshes and the handles of the engines both answer to it. */
export interface Flame {
  air?: number;
  setEnabled(on: boolean): void;
  scaling: { y: number };
}
export interface ShipModel {
  id?: string;
  root: TransformNode;
  flames: Flame[];
  gear: TransformNode;
  canopy: Mesh | null;
  hull: StandardMaterial;
  dark: StandardMaterial;
  engines: EngineHandle[];
  vtol: TransformNode[];
  /** 0: solar wings and radiators open, 1: folded away for flight in air. */
  stow(k: number): void;
}

// ---- entry ----
export type Gases = Record<string, number>;
export interface Species {
  gamma: number;
  k: number;
  glow: [number, number];
  diss: [number, number];
  ion: [number, number];
  line: Vec3;
  warm: Vec3;
}
export interface Palette {
  core: Vec3;
  shock: Vec3;
  plasma: Vec3;
  outer: Vec3;
  wake: Vec3;
}
/** Everything about the air of a world (planetAir). */
export interface AirConfig {
  name: string;
  R: number;
  gravity?: number;
  gases: Gases;
  molar: number;
  gamma: number;
  heatK: number;
  top: number;
  rho0: number;
  T0: number;
  scaleHeight: number;
  model: 'body' | 'exponential' | 'layers';
  air?: ((h: number) => Air) | null;
  /** [[h m, rho], ...] */
  layers?: [number, number][] | null;
  rotation: number;
  airRotation: number;
  /** [height km, wind m/s] */
  windProfile: [number, number][];
  /** The name of the world whose jets lie side by side, or null. */
  bands: string | null;
  heatScale: number;
  palette: Palette;
}
export type AirOverride = Partial<AirConfig> & { T?: number };
export interface Tuning {
  noseRadius: number;
  machOn: [number, number];
  rhoHalf: number;
  heatRef: number;
}
export interface FlowState {
  rel: Vec3;
  speed: number;
  dir: Vec3;
  mach: number;
  rho: number;
  T: number;
  /** Without air there is no pressure and no speed of sound. */
  P?: number;
  sound?: number;
  q: number;
  heat: number;
  excitation: number;
  dissociation: number;
  ionisation: number;
  intensity: number;
}
export interface ShockShape {
  standoff: number;
  radius: number;
  angle: number;
}
/** A capsule with two radii. flat: height against width of the section. */
export interface Capsule {
  a: Vec3;
  b: Vec3;
  ra: number;
  rb: number;
  flat: number;
}
export interface Sphere {
  p: Vec3;
  r: number;
}
export type MaterialName = 'rcc' | 'tile' | 'skin';
export interface HullMaterial {
  C: number;
  e: number;
  k: number;
  limit: number;
  ablates: number;
}
export interface HullPatch {
  p: Vec3;
  n: Vec3;
  radius: number;
  mat: MaterialName;
  ablator: number;
}
export interface HullStep {
  heat: number;
  dir: readonly number[];
  airT: number;
  rho?: number;
  speed?: number;
}
export interface TrailNode {
  pos: Vec3;
  wind: Vec3;
  age: number;
  life: number;
  strength: number;
  r0: number;
  run: number;
  gap: boolean;
}
export interface FlowBasis {
  e1: Vec3;
  e2: Vec3;
  u: Vec3;
}
export interface ShockField {
  data: Float32Array<ArrayBuffer>;
  size: number;
  min: number;
  span: number;
  tip: number;
  smin: number;
  smax: number;
  reach: number;
}
/** A quaternion as Babylon has it. */
export type Rotation = Pick<Quaternion, 'x' | 'y' | 'z' | 'w'>;

// ---- rides ----
interface RideBase {
  name: string;
  max: number;
  boost: number;
  /** Half width. */
  w: number;
  cam: [number, number];
  len: number;
  wheel?: number;
  engine?: number;
  water?: boolean;
  lean?: number;
  climb?: number;
  seat?: Vec3;
  pose?: 'ride' | 'pedal' | 'stand';
}
export interface GroundRide extends RideBase {
  kind: 'ground';
  acc: number;
  brake: number;
  R: number;
  mu: number;
  off: number;
  roll: number;
  drag: number;
  hop?: number;
}
export interface PlaneRide extends RideBase {
  kind: 'plane';
  acc: number;
  stall: number;
}
export interface HoverRide extends RideBase {
  kind: 'hover';
  climb: number;
  yaw: number;
  resp: number;
}
export type Ride = GroundRide | PlaneRide | HoverRide;
export type RideName = 'car' | 'sedan' | 'moto' | 'bike' | 'skate' | 'boat' | 'plane' | 'heli' | 'balloon';

export interface RideInput {
  gas: number;
  turn: number;
  up: number;
  boost?: boolean;
  brake?: boolean;
  hop?: boolean;
  mx: number;
  my: number;
  tilt: number;
}
export type RideGround = Ground & { tunnel?: { top: number } | null };
export interface RideWorld {
  stand(d: Vector3, r: number): RideGround;
  grav(d: Vector3, r: number): number;
  rho(r: number): number;
  road(d: Vector3): boolean;
  block(local: Vector3, feet: number, halfWidth: number): Vector3 | null | undefined;
}
export type RideEvent = 'crash' | 'hit' | 'land' | 'water' | 'shore' | 'thin' | 'hop' | null;
export interface RideMesh {
  root: TransformNode;
  wheels: TransformNode[];
  front: TransformNode[];
  /** Node, axis and speed of what turns by itself. */
  spin: [TransformNode, 'x' | 'y' | 'z', number][];
  crank?: TransformNode;
  fire?: Mesh;
}
export interface RiderPose {
  legs: number[];
  knees: number[];
  arms: number[];
  elbows: number[];
  lean?: number;
  drop?: number;
}
/** As much of the person (life/person) as sitting on a ride needs. */
export interface Rider {
  size: { hip: number };
  sit(hips: [number, number], feet: [number, number][], hands: [number, number], lean: number): Vector3;
  pose(p: RiderPose): void;
}
