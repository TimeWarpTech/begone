// Types shared by the underwater world. Nothing here runs.
import type { Mesh, ShaderMaterial } from '#core/babylon.ts';

export type Vec3 = [number, number, number];
export type Point = { x: number; y: number; z: number };
/** Seeded generator of numbers in [0, 1). */
export type Random = () => number;

// ---------- the liquid ----------
/** Linear [red, green, blue]. */
export type Rgb = number[];
export type Currents = { speed: number; dir: number; turbulence: number };
export type MediumOptics = { a: Rgb; s: Rgb; bb: Rgb };
export type Medium = MediumOptics & {
  name: string;
  turbidity: number;
  temperature: number;
  salinity: number;
  viscosity: number;
  particles: number;
  depth: number;
  chemistry: Record<string, number>;
  /** Forwardness of the scattering (Henyey-Greenstein). */
  g: number;
  density: number;
  ior: number;
  currents: Currents;
};
export type Submersion = 'above' | 'below' | 'crossing';

// ---------- the sea over it ----------
export type SeaState = { height: number; period: number; dir: number; windSpeed?: number; windDir?: number };
export type CurrentWave = { k: number; o: number; a: number; dir: number; ph: number };
export type SeaWave = CurrentWave & { cls: number };
export type Sea = { waves: SeaWave[]; origin: number[] };
export type Bathymetry = { size: number; cell: number; x0: number; z0: number; data: Float32Array };
export type BathymetryField = Omit<Bathymetry, 'data'> & { a: Float32Array; b: Float32Array };

// ---------- the water moving ----------
export type Body = Point & { vx: number; vy: number; vz: number; r: number };
export type Field = { waves: CurrentWave[]; flow: Vec3; turbulence: number; seed: number; bodies: Body[] };
export type FieldUniforms = Record<'uCurFlow' | 'uCurW' | 'uCurP' | 'uCurB' | 'uCurV', Float32Array>;

// ---------- the solid ----------
export type Sdf = (x: number, y: number, z: number) => number;
export type FloorHeight = (x: number, z: number) => number;
export type StructureKind = 'mound' | 'shelf' | 'arch' | 'cave' | 'wall';
export type Structure = {
  kind: StructureKind;
  x: number;
  y: number;
  z: number;
  size: number;
  turn: number;
  cos: number;
  sin: number;
};
export type Reef = {
  seed: number;
  depth: number;
  origin: number[];
  floor: FloorHeight | null;
  sandY: FloorHeight;
  sdf: Sdf;
  /** The same distance for one vertical line: much cheaper for many heights over one place. */
  column: (x: number, z: number) => (y: number) => number;
  /** No rock stands near this place. */
  bare: (x: number, z: number) => boolean;
  /** About the same distance without the small bumps, for light. */
  rough: Sdf;
  structure: (i: number, j: number) => Structure | null;
  top: number;
  noise: Sdf;
};
export type Geometry = { positions: Float32Array; normals: Float32Array; indices: Uint32Array };
/** Something that grows or swims: each vertex has its give and its place from root to tip. */
export type ShapeGeometry = Geometry & { flex: Float32Array; along: Float32Array };
/** A chunk of the reef. surface: how many of the vertices are the surface itself, the rest is the rim. */
export type SkirtedGeometry = Geometry & { colors: Float32Array; surface: number };
export type ChunkGeometry = SkirtedGeometry & { step: number };
export type Site = Point & {
  nx: number;
  ny: number;
  nz: number;
  sand: number;
  sky: number;
  r: number;
  r2: number;
  bed: number;
};

// ---------- what lives ----------
export type PlantKind = 'branch' | 'brain' | 'table' | 'crust' | 'fan' | 'kelp' | 'anemone' | 'rubble';
export type Species = {
  name: string;
  share: number;
  size: number;
  cruise: number;
  burst: number;
  home: number;
  school: number;
  wide: number;
  deep: number;
  colour: Rgb;
  predator?: boolean;
};
export type FishState = 'explore' | 'feed' | 'flee' | 'shelter' | 'regroup' | 'rest' | 'chase' | 'territory';
export type Fish = {
  sp: Species;
  /** Index of its species. */
  k: number;
  home: Vec3;
  p: Vec3;
  v: Vec3;
  size: number;
  state: FishState;
  timer: number;
  phase: number;
  effort: number;
  turn: number;
  roll: number;
  energy: number;
  /** What it flees from. */
  from?: Vec3;
};

// ---------- drawing ----------
/** What the game keeps on a mesh of the underwater scene. */
export type MeshData = { tris: number; shadow: ShaderMaterial | undefined; count?: number; fish?: Fish[] };
export type ShadedMesh = Mesh & { material: ShaderMaterial };
export type UwMesh<Extra extends object = object> = ShadedMesh & { uw: MeshData & Extra };
/** A material or an effect that takes arrays of vec4: Babylon reads a Float32Array as well as a plain array. */
export interface Array4Sink {
  setArray4(name: string, values: Float32Array | number[]): unknown;
}
