// The shapes the flight modules share. Types only.
import type { Quaternion, Vector3 } from '../core/babylon.ts';
import type { Air, CelestialBody, Ground } from '../types/body.ts';

// ---- vectors ----
/** [x, y, z] in plain doubles. */
export type Vec3 = [number, number, number];
/** [x, y, z, w] */
export type Quat = [number, number, number, number];
export type Axis = 0 | 1 | 2;

// ---- the ship ----
export type ControlKind = 'flaps' | 'aileron' | 'elevator' | 'rudder';
export interface Surface {
  id: string;
  area: number;
  pos: Vec3;
  /** The side lift points to at positive angle of attack. */
  normal: Vec3;
  /** Points forward. */
  chord: Vec3;
  incidence: number;
  stall: number;
  slope: number;
  cd0: number;
  induced: number;
  cm0: number;
  control: ControlKind | null;
  tau: number;
  limit: number;
  wake: number;
  /** Which way an aileron or a rudder answers. */
  sign?: number;
}
export type EngineGroup = 'main' | 'lift' | 'rcs';
export interface EngineConfig {
  id: string;
  group: EngineGroup;
  pos: Vec3;
  dir: Vec3;
  maxThrust: number;
  tau: number;
  rate: number;
  isp: number;
  min: number;
  gimbal: number;
}
export interface Engine extends EngineConfig {
  command: number;
  throttle: number;
  boost: number;
  tilt: [number, number];
  tiltCommand: [number, number];
  thrust: number;
}
export interface Wheel {
  pos: Vec3;
  steer: boolean;
  brake: boolean;
  k: number;
  c: number;
  travel: number;
}
export interface Fuselage {
  areas: Vec3;
  pos: Vec3;
  lift: number;
  airbrake: { area: number; cd: number; pos: Vec3 };
  gearDrag: number;
  damping: Vec3;
}
export interface ShipConfig {
  com: Vec3;
  dryMass: number;
  fuelMass: number;
  inertia: Vec3;
  gearHeight: number;
  span: number;
  surfaces: Surface[];
  fuselage: Fuselage;
  engines: EngineConfig[];
  wheels: Wheel[];
  hull: Vec3[];
  crash: { gear: number; hull: number };
  keel: number;
  turn?: number;
}
/** What a ship of the hangar (fleet.js) changes: times what the Atlas does. */
export interface ShipTraits {
  id: string;
  accel: number;
  top: number;
  turn: number;
  brake: number;
}

// ---- worlds ----
/** A world as bodies.js defines it, as far as flying needs it. */
export type WorldDef = Pick<CelestialBody['def'], 'name'> & {
  type?: string;
  air?: ((h: number) => Air) | null;
  gravity?: number;
  R?: number;
  atmo?: { top?: number; HR?: number };
  shape?: number[];
};
/** The game's body, as much of it as the simulation reads. */
export type GameBody = Pick<CelestialBody, 'name' | 'R' | 'gravity'> & { def: WorldDef; J2?: number };
export interface GravityBody {
  mu: number;
  R: number;
  pos: Vec3;
  /** Replaces the pull of a ball of mass `mu`. */
  accel?: (p: Vec3) => Vec3;
  J2?: number;
  axis?: Vec3;
  omega?: Vec3;
}
/** The primary body as the simulation is given it. */
export interface BodyInput extends Omit<GravityBody, 'pos'> {
  name: string;
  pos?: Vec3;
  def?: WorldDef;
  /** false: the frame does not turn with a world that has no spin. */
  spins?: boolean;
}
export type FlightBody = BodyInput & { pos: Vec3; omega: Vec3 };
export type FlightGround = Omit<Ground, 'n'> & { n: Vec3 };
export type GroundAt = (p: Vec3) => FlightGround;

export interface Environment {
  wind?: (p: Vec3, h: number) => Vec3 | null;
  turbulence?: number;
  others?: GravityBody[];
  frameAccel?: Vec3 | null;
}
export interface AirSample {
  rho: number;
  P: number;
  T: number;
  sound: number;
  h: number;
  velocity: Vec3;
  turbulence: number;
}

// ---- controls ----
export interface PilotInput {
  pitch?: number;
  yaw?: number;
  roll?: number;
  throttle?: number;
  throttleRate?: number;
  lift?: number;
  brake?: number | boolean;
  boost?: number;
  flaps?: number;
  airbrake?: number;
  gear?: boolean;
  hover?: boolean;
  flightAssist?: boolean;
  assist?: boolean;
  rcs?: boolean;
  gimbal?: boolean;
  limiter?: boolean;
}
/** What the game's keys remember from frame to frame. */
export interface KeyMemo {
  hover?: boolean;
  assist?: boolean;
  flaps?: number;
  gear?: boolean;
  gearNow?: boolean;
}
/** 0..1 for any of the key codes. */
export type KeyReader = (...codes: string[]) => number;
/** The game's mouse stick and its switches. */
export interface Stick {
  sx: number;
  sy: number;
  turbo?: boolean;
  safety?: boolean;
}
export type Guide = { type: 'point'; dir: Vec3 } | { type: 'retro' } | { type: 'land'; move?: Vec3 | null };
export interface GuideOrder {
  stick?: Vec3;
  throttle?: number;
  lift?: number;
}
export interface SurfaceControls {
  elevator: number;
  aileron: number;
  rudder: number;
  flaps: number;
  airbrake: number;
}
/** What the instruments read. */
export interface FlightState {
  p: Vec3;
  v: Vec3;
  q: Quat;
  w: Vec3;
  up: Vec3;
  mass: number;
  inertiaScale?: number;
  weight: number;
  onGround: boolean;
  agl: number;
  q_dyn: number;
  rho: number;
  aoa: number;
  sideslip: number;
  stall: number;
  speed: number;
  liftForce: number;
  noFuel: boolean;
}
export interface WheelCommand {
  brake: number;
  /** -1..1 */
  steer: number;
}

// ---- what happens to the ship ----
export type ImpactPart = 'gear' | 'hull' | 'water';
export interface FlightEvent {
  type: 'crash' | 'touch';
  speed: number;
  part: ImpactPart | null;
}
export interface Forces {
  lift: Vec3;
  drag: Vec3;
  thrust: Vec3;
  gravity: Vec3;
  contact: Vec3;
}
export interface Snapshot {
  p: Vec3;
  q: Quat;
}

/** The game's ship object. */
export interface GameShip {
  pos: Vector3;
  vel: Vector3;
  q: Quaternion;
  landed?: boolean;
}
