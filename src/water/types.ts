// Types shared inside src/water. Nothing here runs.
import type { Mesh, RawTexture, ShaderMaterial, Vector3 } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { CelestialBody, Ground } from '#types/body.ts';
import type { Bathymetry, BathymetryField, Point, Sea, SeaState, Vec3 } from '#underwater/types.ts';
import type { BodyDef } from '#world/types.ts';

// ---------- the waves ----------
export type SeaOptions = {
  gamma?: number;
  gammaSlope?: number;
  gammaMax?: number;
  gammaStable?: number;
  mono?: boolean;
};
export type WaveBuffers = { A: Float32Array<ArrayBuffer>; B: Float32Array<ArrayBuffer> };
/** What the card gets every frame. */
export type PackedSea = WaveBuffers & {
  ref: number[];
  dir: number[];
  windDir: number[];
  gamma: number[];
};
/** A packed sea that remembers the moment and the origin it was made for. */
export type CachedSea = PackedSea & { t: number; ox: number; oz: number };
/** A sea as makeSea builds it. */
export type OceanSea = Sea & {
  state: SeaState;
  ref: number[];
  dir: number;
  windDir: number;
  fields: WeakMap<Bathymetry, BathymetryField>;
  gamma: number;
  gammaSlope: number;
  gammaMax: number;
  gammaStable: number;
  table?: Float64Array;
  scratch?: WaveBuffers | null;
  packed?: CachedSea | null;
};
/** The water particle and the wave it is in, without its normal and velocity. */
export type Particle = Point & {
  H: number;
  h: number;
  c: number;
  breaking: number;
  age: number;
  dirx: number;
  dirz: number;
};
export type WaterSample = Particle & { nx: number; ny: number; nz: number; vx: number; vy: number; vz: number };
export type SeaLookup<T extends Particle = Particle> = (
  sea: Sea,
  bathy: Bathymetry,
  x: number,
  z: number,
  t: number,
) => T;
/** A lookup that may carry its cheaper twin, as sample carries samplePosition. */
export type SeaFunction = SeaLookup & { position?: SeaLookup };

// ---------- the surf ----------
/** The sea outside the surf, with sea and bathymetry bound. */
export type Wave = (
  x: number,
  z: number,
  t: number,
) => { x?: number; y: number; z?: number; dirx?: number; dirz?: number; breaking: number };
export type Impact = { x: number; z: number; t?: number; energy: number; vx?: number; vz?: number };
export type SurfOptions = {
  n?: number;
  cell?: number;
  x0?: number;
  z0?: number;
  foamScale?: number;
  manning?: number;
  soak?: number;
  life?: number[];
  force?: number[];
  impactEnergy?: number;
  quiet?: number;
};
/** The arrays of the two textures. */
export type SurfArrays = { state: Float32Array<ArrayBuffer>; foam: Uint8Array<ArrayBuffer> };
export type SurfSnapshot = SurfArrays & { x0: number; z0: number };
/** What the textures and the CPU readers see of a simulation, wherever it runs. */
export type SurfSource = {
  n: number;
  m: number;
  cell: number;
  x0: number;
  z0: number;
  version: number;
  pack(): SurfArrays;
};
export type SurfMirror = SurfSource & { packed: SurfArrays };
export type SurfTextures = {
  state: RawTexture;
  foam: RawTexture;
  update(): void;
  bind(material: ShaderMaterial, time: number): void;
  dispose(): void;
};

// ---------- the worker ----------
export type SimOptions = {
  state: SeaState;
  seed?: number;
  seaOptions?: SeaOptions;
  origin?: number[];
  bathy: Bathymetry;
  level?: number;
  surf?: SurfOptions;
};
export type SimMove = {
  bathy: Bathymetry;
  origin: number[];
  shift: number[];
  level?: number;
  state?: SeaState | null;
};
export type SimRun = {
  steps: { dt: number; t: number; impacts?: Impact[] }[];
  focus?: { x: number; z: number } | null;
  spare?: SurfArrays | null;
};
export type SimResult = { ms: number; packed: SurfSnapshot | null };
export type WorkerRequest = ({ type: 'init' } & SimOptions) | ({ type: 'move' } & SimMove) | ({ type: 'run' } & SimRun);
export type WorkerReply =
  | { type: 'ready' | 'moved'; a: Float32Array<ArrayBuffer>; b: Float32Array<ArrayBuffer> }
  | ({ type: 'done' } & SimResult);

// ---------- breaking waves ----------
/** Light and sky over the breaker, linear colours. */
export type SeaEnv = {
  sun: Point;
  sunColor: Vec3;
  skyTop: Vec3;
  skyHorizon: Vec3;
  up: Point;
  turbid: number;
};
export type BreakerEnvUpdate = Partial<SeaEnv> & { windSpeed?: number; windDir?: number };
export type BreakerOptions = {
  onImpact?: (impact: Impact) => void;
  columns?: number;
  spacing?: number;
  range?: number;
  scanPerFrame?: number;
  maxParticles?: number;
  quality?: number;
  peelAngle?: number;
  env?: Partial<SeaEnv>;
  position?: SeaLookup;
  linear?: boolean;
};
export type Direction = { x: number; z: number };
export type LipRoot = { fR: number; yR: number; urel: number; w0: number };
export type Flight = Point & { vx: number; vy: number; vz: number };
export type CrestNode = { j: number; brk: number; start: number | null; spent?: boolean };
export type BreakerShape = {
  H: number;
  fR: number;
  yR: number;
  yL: number;
  th0: number;
  w0: number;
  Tf: number;
  urel: number;
  fb: number;
  fe: number;
  back: number;
  rec: number;
};
export type SectionInput = {
  H: number;
  c: number;
  yC: number;
  yL: number;
  vary?: number;
  l?: number;
  sea: (f: number) => number;
};
export type SectionPart = 'back' | 'outer' | 'inner' | 'face' | 'apron';
export type SectionPoint = {
  part: SectionPart;
  f: number;
  y: number;
  th: number;
  foam: number;
  open: number;
};
export type CrossSection = {
  points: SectionPoint[];
  root: { f: number; y: number };
  tip: { f: number; y: number };
  Tf: number;
  strength: number;
  weight: number;
  shape: BreakerShape;
  q: number;
  A: number;
};
/** Where the plain sea is cut to make room for one breaker. */
export type Knot = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  fR: number;
  yR: number;
  yL: number;
  fb: number;
  fe: number;
  rec: number;
  w: number;
  half: number;
};
export type CarveUniforms = Record<'uBrkA' | 'uBrkB' | 'uBrkC', Float32Array> & { uBrkN: number };
/** What a cross section is made from: a place on a crest. */
export type SectionNode = {
  j: number;
  s: number;
  smp: Particle;
  line?: { fs: number[]; ys: number[] };
  section?: CrossSection;
  ends?: Partial<Record<number, SectionNode>>;
};
export type BreakerNode = CrestNode & SectionNode & { c: number; hit: number; idle: number; Tf?: number };

// ---------- the small waves ----------
export type Optics = { a: number[]; bb: number[]; K: number[]; deep: number[] };
type Stir = { pos: Point; k: number; a: number; t: number };
/** A boat or a swimmer (1), or a craft hovering (3). */
export type Stirrer = Stir & { size: number; born: number } & ({ type: 1; f: Point } | { type: 3; f?: undefined });
/** A ring from one hit on the water. */
export type Ring = Stir & { type: 2; size?: undefined; f?: undefined };
/** A source in the local flat frame. */
export type RippleSource = {
  x: number;
  y: number;
  fx: number;
  fy: number;
  type: number;
  a: number;
  k: number;
  age: number;
  size?: number;
};
export type RippleFrame = { E: Vec3; N: Vec3; focus: Point };
export type MainWave = { D: Point; a: number; k: number };
export type Detail = { waves: { D: Point; k: number; o: number }[]; steep: number };

// ---------- the sea in the game ----------
export type SeaWorld = CelestialBody & {
  def: BodyDef;
  terrain: {
    height(x: number, y: number, z: number): number;
    tide: { now: number; low: number; high: number };
    maps: number;
  };
  /** The materials of the ground. */
  materials: ShaderMaterial[];
};
type Forecast = { swell: number[]; wind: number[]; temp?: number };
/** What the game knows of the sea as it is right now (atmosphere/live). */
export type LiveSea = {
  here?: { data?: Forecast } | null;
  now?: { data?: Forecast } | null;
  air?: Vector3;
  calm?: number;
  icy?: number;
};
export type SeaGround = Ground & { bed?: boolean };
/** light: of the Sun on the sea, sky: of the sky, clear: how free the Sun is. K, C, glow: the liquid (liquid.ts). open: the opening of the eye. */
export type SunLight = {
  dir: Vector3;
  light: Vector3;
  sky: Vector3;
  clear: number;
  K: Triple;
  C: Triple;
  glow: Triple;
  open: number;
};
export type Lamp = { on: number; pos: Vector3; dir: Vector3 };
/** A tangent frame on the planet: straight up, east and north. */
export type Frame = { d: Vector3; e: Vector3; n: Vector3 };
/** A sea floor being built, a few rows each frame. */
export type FloorJob = {
  c: Vector3;
  t: Vector3;
  s: Vector3;
  o: Vector3;
  a: number;
  pos: Float32Array;
  uv: Float32Array;
};
/** A bed of the near sea being sampled. */
export type BedJob = Frame & { j: number; data: Float32Array; wet: number; level: number };
/** A sampled bed that waits for the worker. */
export type NextBed = Frame & {
  bathy: Bathymetry;
  origin: number[];
  shift: number[];
  level: number;
  wet: number;
  far: boolean;
  probe: number[];
  state?: SeaState | null;
  newState?: SeaState;
};
export type NearEnv = { sun: Vector3; sunColor: Vec3; skyTop: Vec3; skyHorizon: Vec3 };
/** A mesh that the game sorts by `near` before drawing. */
export type SortedMesh = Mesh & { near?: number };
