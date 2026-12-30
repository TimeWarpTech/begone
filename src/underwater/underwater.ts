// The underwater world in one piece. It owns its own Babylon scene and draws it with render(): the game calls that instead of
// its own picture while the camera is at or under the sea. Everything is in the local frame of the sea (metres, y up, 0 = mean level).

import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { EffectRenderer, EffectWrapper } from '@babylonjs/core/Materials/effectRenderer.js';
import type { IVector3Like, IVector4Like } from '@babylonjs/core/Maths/math.like.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import {
  Color4,
  Constants,
  Effect,
  FreeCamera,
  Matrix,
  Mesh,
  Quaternion,
  RawTexture,
  RenderTargetTexture,
  Scene,
  ShaderMaterial,
  Texture,
  Vector3,
  Vector4,
  VertexData,
} from '../core/babylon.ts';
import { makeSea, packSea, prepare, samplePosition } from '../water/oceanWaves.ts';
import { detailWaves, MAX_DETAIL, packDetail } from '../water/water.ts';
import { FIELD_UNIFORMS, makeField, packField } from './field.ts';
import { School, SPECIES } from './fish.ts';
import { coral, fishShape, random } from './flora.ts';
import { adapt, downwelling, extinction, medium as makeMedium, submersion } from './optics.ts';
import { CHUNK, makeReef, meshChunk, sites, skyVisibility } from './reef.ts';
import * as S from './shaders.ts';
import type {
  Array4Sink,
  Bathymetry,
  BathymetryField,
  ChunkGeometry,
  Field,
  FieldUniforms,
  Fish,
  FloorHeight,
  Medium,
  PlantKind,
  Point,
  Reef,
  Sea,
  SeaState,
  ShadedMesh,
  ShapeGeometry,
  Site,
  Submersion,
  UwMesh,
  Vec3,
} from './types.ts';

export const LEVELS = {
  low: {
    scale: 0.6,
    shadow: 1024,
    caustics: 0,
    causticGrid: 128,
    steps: 10,
    volume: 0.33,
    particles: 900,
    fish: 70,
    radius: 1,
    fine: 0.6,
    far: 0.9,
    rings: 90,
  },
  medium: {
    scale: 0.8,
    shadow: 1536,
    caustics: 512,
    causticGrid: 160,
    steps: 16,
    volume: 0.4,
    particles: 2000,
    fish: 130,
    radius: 2,
    fine: 0.55,
    far: 0.9,
    rings: 120,
  },
  high: {
    scale: 1,
    shadow: 2048,
    caustics: 1024,
    causticGrid: 256,
    steps: 24,
    volume: 0.5,
    particles: 3500,
    fish: 220,
    radius: 2,
    fine: 0.4,
    far: 0.8,
    rings: 160,
  },
  ultra: {
    scale: 1,
    shadow: 3072,
    caustics: 1536,
    causticGrid: 256,
    steps: 36,
    volume: 0.5,
    particles: 6000,
    fish: 340,
    radius: 3,
    fine: 0.35,
    far: 0.8,
    rings: 200,
  },
};
const BOX = 26; // half width of what has shadows and caustics, m
const names = (n: string, v: { v: string; f: string }) => {
  Effect.ShadersStore[`${n}VertexShader`] = v.v;
  Effect.ShadersStore[`${n}FragmentShader`] = v.f;
};
names('uwSolid', { v: S.SOLID_VERT, f: S.SOLID_FRAG });
names('uwShadow', { v: S.SOLID_VERT, f: S.SHADOW_FRAG });
names('uwJelly', { v: S.SOLID_VERT, f: S.JELLY_FRAG });
names('uwCaustic', { v: S.CAUSTIC_VERT, f: S.CAUSTIC_FRAG });
names('uwSurface', { v: S.SURFACE_VERT, f: S.SURFACE_FRAG });
names('uwParticle', { v: S.PARTICLE_VERT, f: S.PARTICLE_FRAG });
const OCEAN_U = ['uOwA', 'uOwB', 'uOwDir', 'uOwGamma', 'uOwGrid', 'uOwRef'];

// ---------- what grows ----------
const PIGMENTS = [
  [0.36, 0.2, 0.07],
  [0.55, 0.3, 0.1],
  [0.12, 0.26, 0.09],
  [0.4, 0.12, 0.28],
  [0.1, 0.18, 0.4],
  [0.55, 0.45, 0.14],
  [0.45, 0.08, 0.05],
];
const KINDS: Record<PlantKind, { flex: boolean; far: number }> = {
  branch: { flex: false, far: 40 },
  brain: { flex: false, far: 45 },
  table: { flex: false, far: 55 },
  crust: { flex: false, far: 24 },
  fan: { flex: true, far: 36 },
  kelp: { flex: true, far: 50 },
  anemone: { flex: true, far: 24 },
  rubble: { flex: false, far: 22 },
};
const VARIANTS = 3;

/** Which thing grows at a site, if any. */
function choose(reef: Reef, s: Site): [PlantKind, number] | null {
  const { r, r2, ny, sand } = s,
    patch = reef.noise(s.x * 0.13, 0, s.z * 0.13);
  // corals with algae in them and kelp need light: deeper there are only fans and crusts, few and far between
  if (s.y < -60)
    return r > 0.12 || sand > 0.6 ? null : ny > 0.25 && r < 0.04 ? ['fan', 0.4 + 0.8 * r2] : ['crust', 0.3 + 0.6 * r2];
  if (sand > 0.6) {
    if (patch > 0.35 && r < 0.28) return ['kelp', 0.7 + 0.6 * r2];
    return r < 0.035 ? ['rubble', 0.3 + r2] : r < 0.037 ? ['brain', 0.6 + 0.5 * r2] : null;
  }
  if (s.sky < 0.12) return r < 0.12 ? ['crust', 0.35 + 0.4 * r2] : null;
  if (ny > 0.7)
    return r < 0.2
      ? ['branch', 0.45 + 0.9 * r2 * r2]
      : r < 0.29
        ? ['brain', 0.4 + 1.1 * r2 * r2]
        : r < 0.34 && s.y < -3
          ? ['table', 0.5 + 0.8 * r2]
          : r < 0.38
            ? ['anemone', 0.6 + 0.8 * r2]
            : r < 0.55
              ? ['crust', 0.35 + 0.5 * r2]
              : r < 0.6
                ? ['rubble', 0.3 + 0.6 * r2]
                : null;
  if (ny > 0.25)
    return r < 0.14
      ? ['fan', 0.45 + 0.8 * r2]
      : r < 0.34
        ? ['branch', 0.3 + 0.7 * r2]
        : r < 0.6
          ? ['crust', 0.35 + 0.5 * r2]
          : null;
  return r < 0.09 ? ['fan', 0.4 + 0.6 * r2] : r < 0.4 ? ['crust', 0.35 + 0.5 * r2] : null;
}
const UP = new Vector3(0, 1, 0);
function placement(kind: PlantKind, s: Site, size: number): number[] {
  const n = new Vector3(s.nx, s.ny, s.nz),
    lean = kind === 'crust' || kind === 'rubble' ? 0 : kind === 'kelp' ? 1 : kind === 'fan' ? 0.55 : 0.4;
  const y = Vector3.Lerp(n, UP, lean).normalize(),
    x = Vector3.Cross(y, Math.abs(y.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)).normalize(),
    z = Vector3.Cross(x, y);
  const a = s.r2 * 43,
    c = Math.cos(a) * size,
    d = Math.sin(a) * size,
    sink = (kind === 'table' || kind === 'branch' ? 0.07 : kind === 'crust' ? 0.08 : 0.04) * size;
  return [
    x.x * c + z.x * d,
    x.y * c + z.y * d,
    x.z * c + z.z * d,
    0,
    y.x * size,
    y.y * size,
    y.z * size,
    0,
    z.x * c - x.x * d,
    z.y * c - x.y * d,
    z.z * c - x.z * d,
    0,
    s.x - n.x * sink,
    s.y - n.y * sink,
    s.z - n.z * sink,
    1,
  ];
}

const vec3 = ([x, y, z]: readonly number[]) => new Vector3(x, y, z);

type QualityLevel = keyof typeof LEVELS;
type MediumChange = { where: Submersion; depth: number; lowpass: number };
type UnderwaterOptions = {
  seed?: number;
  medium?: string | Medium;
  depth?: number;
  origin?: number[];
  floor?: FloorHeight | null;
  state?: SeaState;
  quality?: QualityLevel;
  onMedium?: (change: MediumChange) => void;
};
type Environment = { sunDir: number[]; sunColor: number[]; skyTop: number[]; skyHorizon: number[]; clouds?: number };
type Frame = {
  camera: { position: Vector3; target: Vector3; fov?: number };
  env: Environment;
  lamp?: boolean;
  diver?: Point | null;
};
type RenderTarget = RenderTargetTexture & { renderList: AbstractMesh[] };
type TargetOptions = { type?: number; sampling?: number; depth?: boolean; clear?: Color4 };
type MaterialOptions = {
  defines?: string[];
  attributes: string[];
  uniforms: string[];
  samplers?: string[];
  blend?: number;
};
type SolidKind = 'reef' | 'stone' | 'soft' | 'fish';
/** Seen, and as a shadow. */
type SolidMaterials = [ShaderMaterial, ShaderMaterial];
type PlantMesh = UwMesh<{ count: number }>;
type FishMesh = UwMesh<{ fish: Fish[]; matrix: Float32Array; data: Float32Array }>;
type JellyMesh = UwMesh<{ matrix: Float32Array }>;
type Growth = { m: number[]; d: number[] };
type Chunk = { mesh: UwMesh; step: number; grown: Record<string, Growth[]>; x: number; z: number };
type Jelly = { home: Vec3; size: number; phase: number; hue: number };
type SiltParticle = { p: Vec3; v: Vec3; s: number };
type Cloud = { mesh: ShadedMesh; parts: SiltParticle[]; born: number; data: Float32Array };
type PackedSea = {
  A: Float32Array<ArrayBuffer>;
  B: Float32Array<ArrayBuffer>;
  ref: number[];
  dir: number[];
  windDir: number[];
  gamma: number[];
};
type UniformSink = {
  setVector3(name: string, value: IVector3Like): unknown;
  setVector4(name: string, value: IVector4Like): unknown;
  setFloat(name: string, value: number): unknown;
};
type SeaSink = UniformSink & Array4Sink & { setTexture(name: string, texture: RawTexture): unknown };
const isUwMesh = (mesh: AbstractMesh): mesh is UwMesh => 'uw' in mesh;

export class Underwater {
  declare engine: AbstractEngine;
  declare Q: (typeof LEVELS)[QualityLevel];
  declare seed: number;
  declare onMedium: UnderwaterOptions['onMedium'];
  declare m: Medium;
  declare scene: Scene;
  declare camera: FreeCamera;
  declare reef: Reef;
  declare sea: Sea;
  declare packed: PackedSea | undefined;
  declare bathy: Bathymetry;
  declare bedA: RawTexture;
  declare bedB: RawTexture;
  declare grid: IVector4Like;
  declare detail: { waves: object[]; steep: number };
  declare detailData: Float32Array<ArrayBuffer>;
  declare field: Field;
  declare fieldData: FieldUniforms;
  declare school: School;
  // the state of the frame
  declare time: number;
  declare frame: number;
  declare exposure: number;
  declare drops: number;
  declare where: Submersion | null;
  declare depthNow: number;
  declare wave: Vec3;
  declare tan: [number, number];
  declare forward: Vector3;
  declare right: Vector3;
  declare up: Vector3;
  declare env: Environment;
  declare lamp: boolean;
  declare diver: Point | null;
  declare last: Point | null | undefined;
  declare first: number | undefined;
  declare stirred: number | undefined;
  declare silted: number | undefined;
  declare stirredAt: [number, number, number, number] | undefined;
  declare ms: { stream?: number; life?: number; render?: number };
  // the light
  declare L: Vector3;
  declare sunDir: Vector3;
  declare sunAir: number[];
  declare sunE: number[];
  declare skyE: number[];
  declare open: number;
  declare openNow: number | undefined;
  declare white: number[] | undefined;
  declare shX: Vector3;
  declare shY: Vector3;
  declare shC: Vector3;
  declare shP: Vector4;
  declare caP: Vector4;
  // targets and passes
  declare size: [number, number];
  declare vsize: [number, number];
  declare tSolid: RenderTarget;
  declare tSurf: RenderTarget;
  declare tPart: RenderTarget;
  declare tVol: RenderTarget[];
  declare tShadow: RenderTarget;
  declare tCaustic: RenderTarget;
  declare tPos: RenderTarget;
  declare tSlope: RenderTarget;
  declare fx: EffectRenderer;
  declare pWaves: EffectWrapper;
  declare pVol: EffectWrapper;
  declare pCompose: EffectWrapper;
  declare prevView: { r: Vector3; u: Vector3; f: Vector3; eye: Vector3 } | null | undefined;
  // what is drawn
  declare materials: ShaderMaterial[];
  declare _cache: Partial<Record<SolidKind, SolidMaterials>> | undefined;
  declare solids: UwMesh[];
  declare soft: UwMesh[];
  declare chunks: Map<string, Chunk>;
  declare view: { seen: string[]; casting: string[] };
  declare shown: string;
  declare plants: Record<string, PlantMesh[]>;
  declare surface: Mesh;
  declare mSurface: ShaderMaterial;
  declare lightGrid: ShadedMesh[];
  declare motes: ShadedMesh[];
  declare clouds: Cloud[];
  declare siltMaterial: ShaderMaterial | undefined;
  declare fishMesh: FishMesh[];
  declare jelly: JellyMesh;
  declare jellies: Jelly[];
  declare trail: Float32Array;
  declare trailAt: number;

  /**
   * engine: Babylon engine (WebGL2). options: seed, medium (name or object of optics.medium), depth (usual depth of the sand, m),
   * origin [x, z] (planet metres of the local frame), state (sea state of the ocean spec), quality ('low'...'ultra'), onMedium (sound hook).
   */
  constructor(
    engine: AbstractEngine,
    {
      seed = 1,
      medium = 'clear',
      depth = 11,
      origin = [0, 0],
      floor = null,
      state = { height: 0.9, period: 7, dir: 0.3, windSpeed: 4, windDir: 0.5 },
      quality = 'high',
      onMedium,
    }: UnderwaterOptions = {},
  ) {
    this.engine = engine;
    this.Q = { ...LEVELS[quality] };
    this.seed = seed;
    this.onMedium = onMedium;
    this.m = typeof medium === 'string' ? makeMedium(medium) : medium;
    const scene = new Scene(engine);
    this.scene = scene;
    scene.skipPointerMovePicking = true;
    scene.autoClear = false;
    this.camera = new FreeCamera('uwCam', new Vector3(0, -3, 0), scene);
    this.camera.minZ = 0.12;
    this.camera.maxZ = 2000;
    scene.activeCamera = this.camera;
    this.reef = makeReef(seed, { depth, origin, floor });
    // the sea over it
    this.sea = makeSea(state, seed, { gamma: 0.78 });
    this.sea.origin = [...origin];
    const n = 33,
      cell = 16,
      data = new Float32Array(n * n),
      x0 = -256,
      z0 = -256;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) data[j * n + i] = -this.reef.sandY(x0 + i * cell, z0 + j * cell);
    this.bathy = { size: n, cell, x0, z0, data };
    const field: BathymetryField = prepare(this.sea, this.bathy);
    const raw = (d: Float32Array) => {
      const t = RawTexture.CreateRGBATexture(
        d,
        n,
        n,
        scene,
        false,
        false,
        Texture.NEAREST_SAMPLINGMODE,
        Constants.TEXTURETYPE_FLOAT,
      );
      t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
      return t;
    };
    this.bedA = raw(field.a);
    this.bedB = raw(field.b);
    this.grid = { x: field.x0, y: field.z0, z: field.cell, w: field.size };
    const short = this.sea.waves
      .filter((w) => w.cls === 2 && w.a > 0)
      .sort((p, q) => p.k - q.k)
      .map((w) => ({ D: { x: Math.cos(w.dir), y: 0, z: Math.sin(w.dir) }, a: w.a, k: w.k }));
    this.detail = detailWaves(
      short.length ? short : [{ D: { x: 1, y: 0, z: 0 }, a: 0.01, k: 2 }],
      { x: 0, y: 1, z: 0 },
      state.windSpeed ?? 0,
      MAX_DETAIL,
    );
    this.detailData = new Float32Array(MAX_DETAIL * 4);
    // and the water moving in it
    this.field = makeField(seed, {
      waves: this.sea.waves,
      flow: this.m.currents.speed,
      dir: this.m.currents.dir,
      turbulence: this.m.currents.turbulence,
    });
    this.fieldData = packField(this.field);

    this.time = 0;
    this.frame = 0;
    this.exposure = 1;
    this.drops = 0;
    this.where = null;
    this.chunks = new Map();
    this.shown = '';
    this.trail = new Float32Array(48).fill(-100);
    this.trailAt = 0;
    this.lamp = false;
    this.diver = null;
    this.materials = [];
    this.solids = [];
    this.soft = [];
    this.ms = {};
    this._targets();
    this._passes();
    this._meshes();
    this._particles();
    this.school = new School(this.reef, this.field, { count: this.Q.fish, seed, centre: [0, -depth / 2, 0] });
    this._fish();
    this._jellies();
  }

  // ---------- targets ----------
  _rtt(
    name: string,
    w: number,
    h: number,
    {
      type = Constants.TEXTURETYPE_HALF_FLOAT,
      sampling = Texture.NEAREST_SAMPLINGMODE,
      depth = true,
      clear = new Color4(0, 0, 0, 0),
    }: TargetOptions = {},
  ): RenderTarget {
    const t = new RenderTargetTexture(name, { width: w, height: h }, this.scene, {
      generateMipMaps: false,
      type,
      samplingMode: sampling,
      generateDepthBuffer: depth,
    });
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.clearColor = clear;
    t.activeCamera = this.camera;
    t.ignoreCameraViewport = true;
    const renderList: AbstractMesh[] = [];
    return Object.assign(t, { renderList });
  }
  _targets() {
    const Q = this.Q,
      w = Math.max(2, Math.round(this.engine.getRenderWidth() * Q.scale)),
      h = Math.max(2, Math.round(this.engine.getRenderHeight() * Q.scale));
    this.size = [w, h];
    this.vsize = [Math.round(w * Q.volume), Math.round(h * Q.volume)];
    const F = Constants.TEXTURETYPE_FLOAT,
      L = Texture.BILINEAR_SAMPLINGMODE;
    this.tSolid = this._rtt('solid', w, h, { clear: new Color4(0, 0, 0, S.FAR) });
    this.tSurf = this._rtt('surf', w, h, { type: F });
    this.tPart = this._rtt('part', w, h, { sampling: L, depth: false });
    this.tVol = [0, 1].map((i) => this._rtt(`vol${i}`, ...this.vsize, { depth: false }));
    this.tShadow = this._rtt('shadow', Q.shadow, Q.shadow, { type: F, clear: new Color4(1e5, 0, 0, 1) });
    this.tCaustic = this._rtt('caustic', Q.caustics || 4, Q.caustics || 4, { sampling: L, depth: false });
    this.tPos = this._rtt('wpos', 256, 256, { type: F, depth: false });
    this.tSlope = this._rtt('wslope', 256, 256, { type: F, depth: false });
  }
  _passes() {
    const engine = this.engine;
    this.fx = new EffectRenderer(engine);
    const wrap = (name: string, fragmentShader: string, uniforms: string[], samplers: string[]) =>
      new EffectWrapper({
        engine,
        name,
        fragmentShader: fragmentShader.replace(/varying vec2 vUV;/, 'varying vec2 vUV;'),
        useShaderStore: false,
        uniformNames: uniforms,
        samplerNames: samplers,
      });
    this.pWaves = wrap(
      'uwWaves',
      S.WAVES_FRAG,
      [...OCEAN_U, 'uCaP', 'uOut', 'uDW', 'uDSteep', 'uRain'],
      ['uOwBedA', 'uOwBedB'],
    );
    this.pVol = wrap(
      'uwVolume',
      S.VOLUME_FRAG,
      [
        ...S.MEDIUM_UNIFORMS,
        ...S.LIGHTMAP_UNIFORMS,
        ...S.LAMP_UNIFORMS,
        'uR',
        'uU',
        'uF',
        'uPR',
        'uPU',
        'uPF',
        'uPEye',
        'uTan',
        'uFrame',
        'uG',
        'uBlend',
        'uWet',
        'uSteps',
      ],
      ['uShadow', 'uCaustic', 'uSolid', 'uSurf', 'uPrev'],
    );
    this.pCompose = wrap(
      'uwCompose',
      S.COMPOSE_FRAG,
      [
        ...S.MEDIUM_UNIFORMS,
        ...S.LIGHTMAP_UNIFORMS,
        'uR',
        'uU',
        'uF',
        'uSkyTop',
        'uSkyHor',
        'uTan',
        'uVolSize',
        'uSize',
        'uNearH',
        'uWhite',
        'uExposure',
        'uOpen',
        'uBed',
        'uDrops',
        'uAspect',
      ],
      ['uShadow', 'uCaustic', 'uSolid', 'uSurf', 'uVol', 'uPart'],
    );
  }
  _material(
    name: string,
    { defines = [], attributes, uniforms, samplers = [], blend = 0 }: MaterialOptions,
  ): ShaderMaterial {
    const m = new ShaderMaterial(
      name,
      this.scene,
      { vertex: name, fragment: name },
      {
        attributes,
        uniforms: ['world', 'viewProjection', ...uniforms],
        samplers,
        defines: defines.map((d) => `#define ${d}`),
        needAlphaBlending: blend > 0,
      },
    );
    m.backFaceCulling = false;
    if (blend) {
      m.alphaMode = blend;
      m.disableDepthWrite = true;
    }
    this.materials.push(m);
    return m;
  }
  /** The pair of materials of a solid thing: seen, and as a shadow. */
  _solid(kind: SolidKind): SolidMaterials {
    this._cache ??= {};
    if (this._cache[kind]) return this._cache[kind];
    const defines = { reef: ['REEF'], stone: [], soft: ['FLEX'], fish: ['FISH'] }[kind];
    const attributes =
      kind === 'reef' ? ['position', 'normal', 'color'] : ['position', 'normal', 'flex', 'along', 'idata'];
    const uniforms = [
      'uNear',
      ...S.MEDIUM_UNIFORMS,
      ...S.LIGHTMAP_UNIFORMS,
      ...S.LAMP_UNIFORMS,
      'uFluor',
      ...FIELD_UNIFORMS,
    ];
    const pair: SolidMaterials = [
      this._material('uwSolid', { defines, attributes, uniforms, samplers: ['uShadow', 'uCaustic'] }),
      this._material('uwShadow', { defines: [...defines, 'SHADOW'], attributes, uniforms }),
    ];
    this._cache[kind] = pair;
    return pair;
  }
  _mesh<Extra extends object>(
    name: string,
    g: ShapeGeometry | ChunkGeometry,
    [material, shadow]: [ShaderMaterial, ShaderMaterial?],
    extra: Extra,
  ): UwMesh<Extra> {
    const mesh = new Mesh(name, this.scene),
      d = new VertexData();
    d.positions = g.positions;
    d.normals = g.normals;
    d.indices = g.indices;
    if ('colors' in g) d.colors = g.colors;
    d.applyToMesh(mesh, false);
    if ('flex' in g) {
      mesh.setVerticesData('flex', g.flex, false, 1);
      mesh.setVerticesData('along', g.along, false, 1);
    }
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    return Object.assign(mesh, { material, uw: { tris: g.indices.length / 3, shadow, ...extra } });
  }
  _meshes() {
    this.plants = {};
    for (const [kind, k] of Object.entries(KINDS))
      this.plants[kind] = Array.from({ length: VARIANTS }, (_, i) =>
        this._mesh(kind + i, coral(kind, this.seed * 7 + i), this._solid(k.flex ? 'soft' : 'stone'), { count: 0 }),
      );
    // the surface: rings round the eye, fine near, wide far
    const R = this.Q.rings,
      A = Math.round(R * 1.2),
      pos = new Float32Array((R + 1) * (A + 1) * 3),
      ind = new Uint32Array(R * A * 6);
    for (let j = 0; j <= R; j++) {
      const r = 0.04 * j + 420 * (j / R) ** 4,
        dr = 0.04 + (1680 * (j / R) ** 3) / R;
      for (let i = 0; i <= A; i++) {
        const a = (i / A) * 2 * Math.PI;
        pos.set([Math.cos(a) * r, Math.max(dr, (r * 2 * Math.PI) / A), Math.sin(a) * r], (j * (A + 1) + i) * 3);
        if (i < A && j < R) {
          const q = j * (A + 1) + i;
          ind.set([q, q + 1, q + A + 1, q + 1, q + A + 2, q + A + 1], (j * A + i) * 6);
        }
      }
    }
    this.surface = new Mesh('uwSurface', this.scene);
    const d = new VertexData();
    d.positions = pos;
    d.indices = ind;
    d.applyToMesh(this.surface);
    this.surface.alwaysSelectAsActiveMesh = true;
    this.mSurface = this.surface.material = this._material('uwSurface', {
      attributes: ['position'],
      uniforms: ['uEye', 'uMid', ...OCEAN_U, 'uDW', 'uDSteep', 'uRain'],
      samplers: ['uOwBedA', 'uOwBedB'],
    });
    // the grid of light rays
    const G = this.Q.causticGrid,
      gp = new Float32Array((G + 1) * (G + 1) * 3),
      gi = new Uint32Array(G * G * 6);
    for (let j = 0; j <= G; j++)
      for (let i = 0; i <= G; i++) {
        gp.set([(i + 0.5) / (G + 1), (j + 0.5) / (G + 1), 0], (j * (G + 1) + i) * 3);
        if (i < G && j < G) {
          const q = j * (G + 1) + i;
          gi.set([q, q + G + 1, q + 1, q + 1, q + G + 1, q + G + 2], (j * G + i) * 6);
        }
      }
    this.lightGrid = [2, 6, 14].map((plane, c) => {
      const mesh = new Mesh(`uwRays${c}`, this.scene),
        vd = new VertexData();
      vd.positions = gp;
      vd.indices = gi;
      vd.applyToMesh(mesh);
      mesh.alwaysSelectAsActiveMesh = true;
      const m = this._material('uwCaustic', {
        attributes: ['position'],
        uniforms: ['uCaP', 'uL', 'uSunDir', 'uIor', 'uPlane', 'uTexel', 'uChan'],
        samplers: ['uPos', 'uSlope'],
        blend: Constants.ALPHA_ONEONE,
      });
      m.setFloat('uPlane', plane);
      m.setVector3('uChan', new Vector3(+(c === 0), +(c === 1), +(c === 2)));
      return Object.assign(mesh, { material: m });
    });
    this.tCaustic.renderList.push(...this.lightGrid);
  }
  _particles() {
    const rnd = random(this.seed + 5),
      make = (name: string, count: number, kind: number[], tint: number[], bubble: number) => {
        const P: number[] = [],
          Sd: number[] = [],
          I: number[] = [];
        for (let i = 0; i < count; i++) {
          const s = [rnd(), rnd(), rnd()];
          for (const c of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ]) {
            P.push(c[0], c[1], 0);
            Sd.push(...s);
          }
          I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
        }
        const mesh = new Mesh(name, this.scene),
          d = new VertexData();
        d.positions = P;
        d.indices = I;
        d.applyToMesh(mesh);
        mesh.setVerticesData('pseed', Sd, false, 3);
        mesh.alwaysSelectAsActiveMesh = true;
        const m = this._material('uwParticle', {
          attributes: ['position', 'pseed'],
          uniforms: [
            'uRight',
            'uUp',
            'uKind',
            'uTrail',
            'uFloor',
            'uTint',
            'uBubble',
            'uSize',
            'uNear',
            ...S.MEDIUM_UNIFORMS,
            ...S.LIGHTMAP_UNIFORMS,
            ...S.LAMP_UNIFORMS,
            ...FIELD_UNIFORMS,
          ],
          samplers: ['uShadow', 'uCaustic', 'uSolid'],
          blend: Constants.ALPHA_PREMULTIPLIED,
        });
        m.setVector4('uKind', { x: kind[0], y: kind[1], z: kind[2], w: kind[3] });
        m.setVector4('uTint', { x: tint[0], y: tint[1], z: tint[2], w: tint[3] });
        m.setFloat('uBubble', bubble);
        return Object.assign(mesh, { material: m });
      };
    const n = this.Q.particles,
      amount = Math.min(1, this.m.particles);
    this.motes = [
      make('uwPlankton', n, [14, 0.0045, -0.004, amount], [0.8, 0.85, 0.75, 0.5], 0),
      make('uwSnow', (n / 4) | 0, [18, 0.014, -0.035, amount], [0.9, 0.9, 0.85, 0.55], 0),
      make('uwBubbles', (n / 30) | 0, [12, 0.008, 0.22, 0.6], [1, 1, 1, 0.55], 1),
      make('uwSparks', n, [-1, 0.008, 0, 1], [0, 0, 0, 0], 0),
    ];
    // sand thrown up: a few clouds that live where they were raised
    this.clouds = [];
    this.tPart.renderList.push(...this.motes);
  }
  _fish() {
    this.fishMesh = SPECIES.map((sp, k) => {
      const list = this.school.fish.filter((f) => f.k === k),
        shape = fishShape(sp.deep, sp.wide, this.Q.fish > 100 ? 1 : 0.7);
      const mesh = this._mesh(sp.name, shape, this._solid('fish'), {
        fish: list,
        matrix: new Float32Array(list.length * 16),
        data: new Float32Array(list.length * 4),
      });
      mesh.thinInstanceSetBuffer('matrix', mesh.uw.matrix, 16, false);
      mesh.thinInstanceSetBuffer('idata', mesh.uw.data, 4, false);
      return mesh;
    });
  }
  _jellies() {
    const rnd = random(this.seed + 23),
      N = 9,
      material = this._material('uwJelly', {
        defines: ['JELLY'],
        attributes: ['position', 'normal', 'flex', 'along', 'idata'],
        uniforms: ['uNear', 'uSize', ...S.MEDIUM_UNIFORMS, ...S.LIGHTMAP_UNIFORMS, ...FIELD_UNIFORMS],
        samplers: ['uShadow', 'uCaustic', 'uSolid'],
        blend: Constants.ALPHA_PREMULTIPLIED,
      });
    const mesh = this._mesh('jelly', coral('jelly', this.seed), [material], { matrix: new Float32Array(N * 16) });
    this.jelly = mesh;
    this.jellies = Array.from(
      { length: N },
      (): Jelly => ({
        home: [rnd() * 40 - 20, -2 - rnd() * (this.reef.depth - 4), rnd() * 40 - 20],
        size: 0.5 + rnd(),
        phase: rnd() * 6.28,
        hue: rnd(),
      }),
    );
    const data = new Float32Array(N * 4);
    this.jellies.forEach((j, i) => {
      data.set([...(j.hue < 0.5 ? [0.1, 0.5, 0.9] : [0.6, 0.15, 0.8]), j.phase], i * 4);
    });
    mesh.thinInstanceSetBuffer('matrix', mesh.uw.matrix, 16, false);
    mesh.thinInstanceSetBuffer('idata', data, 4, false);
    this.tPart.renderList.push(mesh);
  }

  // ---------- streaming: the reef around the eye, a piece a frame ----------
  _stream(eye: Vector3, forward: Vector3, budget: number): void {
    const cx = Math.floor(eye.x / CHUNK),
      cz = Math.floor(eye.z / CHUNK),
      R = this.Q.radius,
      want: { x: number; z: number; d: number }[] = [];
    for (let a = -R; a <= R; a++)
      for (let b = -R; b <= R; b++)
        want.push({
          x: cx + a,
          z: cz + b,
          d: Math.hypot((cx + a + 0.5) * CHUNK - eye.x, (cz + b + 0.5) * CHUNK - eye.z),
        });
    want.sort((p, q) => p.d - q.d);
    for (const w of want) {
      const key = `${w.x},${w.z}`,
        step = w.d < CHUNK * 1.4 ? this.Q.fine : this.Q.far,
        have = this.chunks.get(key);
      if (have && (have.step === step || (have.step < step && w.d < CHUNK * 2.2))) continue;
      if (budget-- <= 0) break;
      const geo = meshChunk(this.reef, w.x, w.z, step),
        mesh = this._mesh(`reef${key}`, geo, this._solid('reef'), {});
      const grown: Record<string, Growth[]> = {};
      for (const s of sites(this.reef, geo, w.x, w.z, 0.5)) {
        const c = choose(this.reef, s);
        if (!c) continue;
        const [kind, size] = c,
          v = Math.floor(s.r * 997) % VARIANTS;
        const pig =
          PIGMENTS[
            Math.floor((this.reef.noise(s.x * 0.45, s.y * 0.45, s.z * 0.45) * 1.6 + 1.6 + s.r2 * 0.9) * 2.3) %
              PIGMENTS.length
          ];
        const tint =
          kind === 'kelp'
            ? [0.16, 0.2, 0.04]
            : kind === 'rubble'
              ? [0.3, 0.26, 0.2]
              : kind === 'anemone'
                ? s.r2 < 0.5
                  ? [0.5, 0.18, 0.22]
                  : [0.2, 0.4, 0.2]
                : pig;
        const health =
          kind === 'kelp' || kind === 'rubble' || kind === 'anemone'
            ? 0
            : Math.max(0.001, Math.min(1, this.reef.noise(s.x * 0.08, 2, s.z * 0.08) + s.r2 * 0.2));
        grown[kind + v] ??= [];
        grown[kind + v].push({
          m: placement(kind, s, size),
          d: [...tint, Math.round(s.sky * 15) + health * 0.99],
        }); // whole part: how much sky it sees
      }
      have?.mesh.dispose();
      this.chunks.set(key, { mesh, step, grown, x: (w.x + 0.5) * CHUNK, z: (w.z + 0.5) * CHUNK });
      this.shown = '';
    }
    for (const [key, c] of this.chunks)
      if (Math.hypot(c.x - eye.x, c.z - eye.z) > (R * 1.5 + 1.6) * CHUNK) {
        c.mesh.dispose();
        this.chunks.delete(key);
        this.shown = '';
      }
    // what is in view, and what is near enough to throw a shadow into it
    const seen: string[] = [],
      casting: string[] = [];
    for (const [key, c] of this.chunks) {
      const dx = c.x - eye.x,
        dz = c.z - eye.z,
        d = Math.hypot(dx, dz),
        ahead = d < CHUNK * 1.2 || (dx * forward.x + dz * forward.z) / d > -0.1;
      if (ahead) seen.push(key);
      if (d < BOX + CHUNK * 0.7) casting.push(key);
    }
    this.view = { seen, casting };
    const signature = `${seen.join(';')}|${Math.round(eye.x / 4)},${Math.round(eye.z / 4)}`;
    if (signature !== this.shown) {
      this.shown = signature;
      this._instances(eye);
    }
  }
  _chunk(key: string): Chunk {
    const chunk = this.chunks.get(key);
    if (!chunk) throw new Error(`no chunk at ${key}`);
    return chunk;
  }
  _instances(eye: Vector3): void {
    const keys = new Set([...this.view.seen, ...this.view.casting]);
    for (const [kind, k] of Object.entries(KINDS))
      this.plants[kind].forEach((mesh, v) => {
        const list: Growth[] = [];
        for (const key of keys)
          for (const it of this._chunk(key).grown[kind + v] ?? [])
            if (
              Math.hypot(it.m[12] - eye.x, it.m[13] - eye.y, it.m[14] - eye.z) <
              k.far * (this.Q.radius > 1 ? 1 : 0.7)
            )
              list.push(it);
        mesh.uw.count = list.length;
        if (!list.length) return;
        const M = new Float32Array(list.length * 16),
          D = new Float32Array(list.length * 4);
        list.forEach((it, i) => {
          M.set(it.m, i * 16);
          D.set(it.d, i * 4);
        });
        mesh.thinInstanceSetBuffer('matrix', M, 16, false);
        mesh.thinInstanceSetBuffer('idata', D, 4, false);
      });
  }

  // ---------- one frame ----------
  /** Height of the waves at a place. */
  surfaceY(x: number, z: number): number {
    let rx = x,
      rz = z,
      p: Point = { x, y: 0, z };
    for (let i = 0; i < 4; i++) {
      p = samplePosition(this.sea, this.bathy, rx, rz, this.time);
      rx += (x - p.x) * 0.9;
      rz += (z - p.z) * 0.9;
    }
    return p.y;
  }
  /** Marks water as stirred: the plankton there lights up. */
  stir(x: number, y: number, z: number): void {
    const l = this.stirredAt;
    if (l && Math.hypot(x - l[0], y - l[1], z - l[2]) < 0.35 && this.time - l[3] < 1) return;
    this.stirredAt = [x, y, z, this.time];
    this.trail.set([x, y, z, this.time], this.trailAt * 4);
    this.trailAt = (this.trailAt + 1) % 12;
  }
  /** Raises a cloud of sand at a place of the floor. */
  disturb(x: number, y: number, z: number, strength = 1): void {
    if (this.clouds.length > 10) this.clouds.shift()?.mesh.dispose();
    const rnd = random(this.seed + this.frame),
      n = 220,
      P: SiltParticle[] = [],
      V: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28,
        r = rnd();
      P.push({
        p: [x + Math.cos(a) * r * 0.25, y + rnd() * 0.08, z + Math.sin(a) * r * 0.25],
        v: [Math.cos(a) * r * strength * 0.7, rnd() * strength * 0.45, Math.sin(a) * r * strength * 0.7],
        s: 0.02 + 0.07 * rnd() ** 2,
      });
      V.push(0, 0, 0, 0);
    }
    const mesh = new Mesh('uwSilt', this.scene),
      I: number[] = [];
    for (let i = 0; i < n; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    const d = new VertexData(),
      corners: number[] = [];
    for (let i = 0; i < n; i++) corners.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0);
    d.positions = corners;
    d.indices = I;
    d.applyToMesh(mesh);
    mesh.setVerticesData('pseed', new Float32Array(n * 12), true, 3);
    mesh.alwaysSelectAsActiveMesh = true;
    this.siltMaterial ??= this._silt();
    this.clouds.push({
      mesh: Object.assign(mesh, { material: this.siltMaterial }),
      parts: P,
      born: this.time,
      data: new Float32Array(n * 12),
    });
    this.tPart.renderList.push(mesh);
  }
  _silt(): ShaderMaterial {
    Effect.ShadersStore.uwSiltVertexShader ??= `precision highp float; attribute vec3 position, pseed; uniform mat4 viewProjection; uniform vec3 uRight, uUp; uniform float uAge;
    varying vec2 vC; varying vec3 vP; varying float vBio, vR;
    void main(){ float size = .045 + .09 * min(1., uAge * .4) * fract(float(gl_VertexID / 4) * .618); vC = position.xy; vP = pseed; vBio = 0.; vR = 0.; gl_Position = viewProjection * vec4(pseed + (uRight * position.x + uUp * position.y) * size, 1.); }`;
    Effect.ShadersStore.uwSiltFragmentShader ??= S.PARTICLE_FRAG;
    const m = this._material('uwSilt', {
      attributes: ['position', 'pseed'],
      uniforms: [
        'uRight',
        'uUp',
        'uAge',
        'uTint',
        'uBubble',
        'uSize',
        ...S.MEDIUM_UNIFORMS,
        ...S.LIGHTMAP_UNIFORMS,
        ...S.LAMP_UNIFORMS,
      ],
      samplers: ['uShadow', 'uCaustic', 'uSolid'],
      blend: Constants.ALPHA_PREMULTIPLIED,
    });
    m.setVector4('uTint', { x: 0.75, y: 0.66, z: 0.45, w: 0.16 });
    m.setFloat('uBubble', 0);
    m.setFloat('uAge', 1);
    return m;
  }
  _silting(dt: number): void {
    this.clouds = this.clouds.filter((c) => {
      if (this.time - c.born > 14) {
        this.tPart.renderList.splice(this.tPart.renderList.indexOf(c.mesh), 1);
        c.mesh.dispose();
        return false;
      }
      const drag = Math.exp(-dt * 1.8),
        f = this.field,
        fx = f.flow[0],
        fz = f.flow[2];
      c.parts.forEach((p, i) => {
        p.v[0] = fx + (p.v[0] - fx) * drag;
        p.v[2] = fz + (p.v[2] - fz) * drag;
        p.v[1] = -0.012 + (p.v[1] + 0.012) * drag;
        for (let k = 0; k < 3; k++) p.p[k] += p.v[k] * dt;
        const floor = this.reef.sandY(p.p[0], p.p[2]) + 0.02;
        if (p.p[1] < floor) p.p[1] = floor;
        for (let k = 0; k < 4; k++) c.data.set(p.p, i * 12 + k * 3);
      });
      c.mesh.updateVerticesData('pseed', c.data);
      return true;
    });
  }

  /**
   * dt in s; camera { position, target, fov }; env { sunDir (toward the sun), sunColor (linear, noon about 3), skyTop, skyHorizon, clouds 0..1 }.
   */
  update(dt: number, { camera, env, lamp = false, diver = null }: Frame): void {
    this.time += dt;
    this.frame++;
    const t = this.time,
      cam = this.camera;
    cam.position.copyFrom(camera.position);
    cam.setTarget(camera.target);
    cam.fov = camera.fov ?? 1;
    cam.getViewMatrix(true);
    const eye = cam.position;
    this.env = env;
    this.lamp = lamp;
    this.forward = cam.getDirection(new Vector3(0, 0, 1)).normalize();
    this.right = cam.getDirection(new Vector3(1, 0, 0)).normalize();
    this.up = cam.getDirection(new Vector3(0, 1, 0)).normalize();
    this.tan = [Math.tan(cam.fov / 2) * this.engine.getAspectRatio(cam), Math.tan(cam.fov / 2)];
    // where the eye is, against the real wave
    const h = this.surfaceY(eye.x, eye.z),
      e = 0.25,
      gx = (this.surfaceY(eye.x + e, eye.z) - h) / e,
      gz = (this.surfaceY(eye.x, eye.z + e) - h) / e,
      reach =
        cam.minZ *
        (this.tan[1] * Math.abs(this.up.y) + Math.abs(this.forward.y) + this.tan[0] * Math.abs(this.right.y));
    this.wave = [h, gx, gz];
    const where = submersion(eye.y, h, reach);
    if (where !== this.where) {
      if (where === 'above' && this.where) this.drops = 1;
      if (where === 'below') this.drops = 0;
      this.where = where;
      this.onMedium?.({
        where,
        depth: h - eye.y,
        lowpass: where === 'below' ? 700 : where === 'crossing' ? 2500 : 20000,
      });
    }
    this.depthNow = h - eye.y;
    this.drops = Math.max(0, this.drops - dt * 0.22);
    // the diver or craft stirs the water, the fish, the plankton and the sand
    const body = diver ?? (where === 'above' ? null : { x: eye.x, y: eye.y, z: eye.z });
    this.field.bodies.length = 0;
    if (body && this.last) {
      const v: Vec3 = [
          (body.x - this.last.x) / Math.max(dt, 1e-3),
          (body.y - this.last.y) / Math.max(dt, 1e-3),
          (body.z - this.last.z) / Math.max(dt, 1e-3),
        ],
        speed = Math.hypot(...v);
      if (speed > 0.3 && speed < 40) {
        this.field.bodies.push({ ...body, vx: v[0] * 0.6, vy: v[1] * 0.6, vz: v[2] * 0.6, r: 1.1 });
        if (t - (this.stirred ?? 0) > 0.22 && body.y < 0) {
          this.stirred = t;
          this.stir(body.x, body.y, body.z);
        }
        const floor = this.reef.sandY(body.x, body.z);
        if (body.y - floor < 1.1 && t - (this.silted ?? 0) > 0.5) {
          this.silted = t;
          this.disturb(body.x, floor, body.z, Math.min(1.5, speed * 0.4));
        }
      }
    }
    this.last = body ? { x: body.x, y: body.y, z: body.z } : null;
    packField(this.field, this.fieldData);
    let from = performance.now();
    this._stream(eye, this.forward, this.chunks.size ? 1 : (this.first ?? 99));
    this.ms.stream = performance.now() - from;
    from = performance.now();
    this.school.centre = [eye.x, -this.reef.depth / 2, eye.z];
    this.school.step(dt, t, body ? [body.x, body.y, body.z] : null);
    this._moveFish();
    this._moveJellies();
    this._silting(dt);
    this.ms.life = performance.now() - from;
    this._light(dt, env);
  }
  _moveFish() {
    const M = new Matrix(),
      q = new Quaternion(),
      s = new Vector3(),
      p = new Vector3(),
      eye = this.camera.position;
    for (const mesh of this.fishMesh) {
      const { fish, matrix, data } = mesh.uw;
      let n = 0;
      for (const f of fish) {
        if (Math.hypot(f.p[0] - eye.x, f.p[2] - eye.z) > 45) continue;
        // nose is +x; yaw to the way it goes, pitch with its climb, roll into the turn
        Quaternion.RotationYawPitchRollToRef(-Math.atan2(f.v[2], f.v[0]), 0, 0, q);
        const pitch = Math.atan2(f.v[1], Math.hypot(f.v[0], f.v[2])) * 0.8;
        q.multiplyInPlace(Quaternion.RotationAxis(new Vector3(0, 0, 1), pitch)).multiplyInPlace(
          Quaternion.RotationAxis(new Vector3(1, 0, 0), f.roll),
        );
        s.setAll(f.size);
        p.set(f.p[0], f.p[1], f.p[2]);
        Matrix.ComposeToRef(s, q, p, M);
        M.copyToArray(matrix, n * 16);
        data.set([f.effort, Math.max(-1, Math.min(1, f.turn * 0.4)), f.k, f.phase], n * 4);
        n++;
      }
      mesh.uw.count = n;
      mesh.thinInstanceCount = n;
      if (n) {
        mesh.thinInstanceBufferUpdated('matrix');
        mesh.thinInstanceBufferUpdated('idata');
      }
    }
  }
  _moveJellies() {
    const t = this.time,
      eye = this.camera.position;
    this.jellies.forEach((j, i) => {
      const wrap = (v: number, c: number) => c + ((((v - c + 20) % 40) + 40) % 40) - 20;
      const x = wrap(j.home[0] + t * this.field.flow[0] * 0.6 + Math.sin(t * 0.13 + j.phase) * 1.5, eye.x),
        z = wrap(j.home[2] + t * this.field.flow[2] * 0.6 + Math.cos(t * 0.11 + j.phase) * 1.5, eye.z);
      let y = j.home[1] + Math.sin(t * 0.3 + j.phase) * 0.6 + 0.08 * Math.sin(t * 2.2 + j.phase);
      for (let k = 0; k < 8 && this.reef.sdf(x, y - 0.6, z) < 0.3; k++) y += 0.5;
      this.jelly.uw.matrix.set([j.size, 0, 0, 0, 0, j.size, 0, 0, 0, 0, j.size, 0, x, Math.min(y, -0.8), z, 1], i * 16);
    });
    this.jelly.thinInstanceBufferUpdated('matrix');
  }
  _light(dt: number, env: Environment): void {
    const m = this.m,
      sun = vec3(env.sunDir).normalize(),
      clouds = env.clouds ?? 0,
      eye = this.camera.position;
    const elev = Math.max(0, sun.y),
      sinW = Math.sqrt(1 - elev * elev) / m.ior,
      cosW = Math.sqrt(1 - sinW * sinW),
      hl = Math.hypot(sun.x, sun.z) || 1;
    this.L = new Vector3((sun.x / hl) * sinW, cosW, (sun.z / hl) * sinW);
    this.sunDir = sun.y > 0.02 ? sun : new Vector3(sun.x, 0.02, sun.z).normalize();
    // through the surface: what Fresnel lets in; low sun lights a flat sea weakly
    const F = (() => {
      const c = Math.max(0.02, elev),
        s = Math.sqrt(1 - c * c) / m.ior,
        ct = Math.sqrt(1 - s * s),
        a = (c - m.ior * ct) / (c + m.ior * ct),
        b = (ct - m.ior * c) / (ct + m.ior * c);
      return (a * a + b * b) / 2;
    })();
    const up = Math.min(1, elev * 6) * (1 - 0.8 * clouds);
    this.sunAir = env.sunColor.map((v) => v * up);
    this.sunE = this.sunAir.map((v) => v * (1 - F) * Math.min(1, elev * 1.6 + 0.1));
    this.skyE = env.skyTop.map((v, i) => (v + env.skyHorizon[i]) * 0.55 * (1 + clouds * 0.4));
    this.open = this.depthNow > 0 ? 0.12 + 0.88 * skyVisibility(this.reef, eye.x, eye.y, eye.z, 0, 1, 0) : 1;
    this.openNow =
      this.openNow === undefined ? this.open : this.openNow + (this.open - this.openNow) * Math.min(1, dt * 1.5);
    const kd = downwelling(m),
      depth = Math.max(0, this.depthNow),
      lum = (c: number[]) => 0.25 * c[0] + 0.55 * c[1] + 0.2 * c[2];
    const here =
      lum(this.sunE.map((v, i) => (v * 0.6 + this.skyE[i]) * Math.exp(-kd[i] * (depth + 3)))) *
        (0.35 + 0.65 * this.openNow) +
      (this.lamp ? 0.35 : 0);
    const target =
      this.depthNow > 0
        ? Math.min(9, Math.max(0.55, 1.5 / (here + 0.12) ** 0.85))
        : 0.75 / Math.max(0.35, lum(this.sunAir) * 0.3 + lum(this.skyE) * 0.5);
    this.exposure = this.frame < 3 ? target : adapt(this.exposure, target, dt);
    // and, partly, to its colour: a diver does not see all as cyan
    const tint = kd.map((k) => Math.exp(-k * Math.min(14, depth))),
      mean = lum(tint),
      white = tint.map((v) => Math.min(2.6, (mean / Math.max(v, 1e-3)) ** 0.62));
    this.white = this.white && this.frame >= 3 ? this.white.map((v, i) => adapt(v, white[i], dt)) : white;
  }

  _uniforms(mat: UniformSink): void {
    const m = this.m,
      v3 = (n: string, a: IVector3Like | number[]) => mat.setVector3(n, Array.isArray(a) ? vec3(a) : a);
    v3('uExt', extinction(m));
    v3('uScat', m.s);
    v3('uKd', downwelling(m));
    v3('uSunE', this.sunE);
    v3('uSkyE', this.skyE);
    v3('uL', this.L);
    v3('uSunDir', this.sunDir);
    v3('uEye', this.camera.position);
    mat.setFloat('uIor', m.ior);
    mat.setFloat('uTime', this.time);
    v3('uShX', this.shX);
    v3('uShY', this.shY);
    v3('uShC', this.shC);
    mat.setVector4('uShP', this.shP);
    mat.setVector4('uCaP', this.caP);
    const eye = this.camera.position;
    v3('uLampP', eye.add(this.right.scale(0.35)).add(this.up.scale(-0.2)));
    v3('uLampD', this.forward);
    v3('uLampI', this.lamp ? [13, 12.5, 11.5] : [0, 0, 0]);
  }
  _sea(mat: SeaSink): void {
    const u: PackedSea = packSea(this.sea, this.time, this.packed);
    this.packed = u;
    mat.setArray4('uOwA', u.A);
    mat.setArray4('uOwB', u.B);
    mat.setVector3('uOwRef', vec3(u.ref));
    mat.setVector4('uOwDir', { x: u.dir[0], y: u.dir[1], z: u.windDir[0], w: u.windDir[1] });
    mat.setVector4('uOwGamma', { x: u.gamma[0], y: u.gamma[1], z: u.gamma[2], w: u.gamma[3] });
    mat.setVector4('uOwGrid', this.grid);
    mat.setArray4('uDW', this.detailData);
    mat.setFloat('uDSteep', this.detail.steep);
    mat.setFloat('uRain', 0);
    mat.setTexture('uOwBedA', this.bedA);
    mat.setTexture('uOwBedB', this.bedB);
  }
  _effect(wrapper: EffectWrapper, target: RenderTarget | null, bind: (effect: Effect) => void): boolean {
    const engine = this.engine;
    if (!wrapper.effect.isReady()) return false;
    const obs = wrapper.onApplyObservable.add(() => bind(wrapper.effect));
    this.fx.render(wrapper, target?.renderTarget);
    wrapper.onApplyObservable.remove(obs);
    if (!target) engine.restoreDefaultFramebuffer();
    return true;
  }
  /** Draws the frame to the screen. Call after update(). */
  render(): void {
    const Q = this.Q,
      engine = this.engine,
      eye = this.camera.position,
      L = this.L,
      from = performance.now();
    if (
      Math.round(engine.getRenderWidth() * Q.scale) !== this.size[0] ||
      Math.round(engine.getRenderHeight() * Q.scale) !== this.size[1]
    )
      this.resize();
    this.scene.incrementRenderId();
    this.scene.updateTransformMatrix(true);
    // the box of the shadows, a little ahead of the eye, held to its texels so that edges do not crawl
    const X = Vector3.Cross(new Vector3(0, 0, 1), L).normalize(),
      Y = Vector3.Cross(L, X).normalize(),
      texel = (2 * BOX) / Q.shadow;
    const centre = new Vector3(eye.x + this.forward.x * 9, -this.reef.depth * 0.6, eye.z + this.forward.z * 9),
      a = Vector3.Dot(centre, X),
      b = Vector3.Dot(centre, Y);
    centre
      .addInPlace(X.scale(Math.round(a / texel) * texel - a))
      .addInPlace(Y.scale(Math.round(b / texel) * texel - b));
    this.shX = X;
    this.shY = Y;
    this.shC = centre;
    this.shP = new Vector4(BOX, texel, 0, 0);
    const snap = (2 * BOX * 1.15) / 256;
    this.caP = new Vector4(
      Math.round((centre.x + (L.x / L.y) * -centre.y) / snap) * snap,
      Math.round((centre.z + (L.z / L.y) * -centre.y) / snap) * snap,
      BOX,
      Q.caustics && this.sunDir.y > 0.03
        ? Math.max(0, 1 - 0.85 * (this.env.clouds ?? 0)) / (1 + this.m.turbidity * 1.5)
        : 0,
    );
    packDetail(this.detail, { x: 0, y: 0, z: 0 }, this.time, this.detailData);

    const reefSeen: UwMesh[] = [],
      reefCast: UwMesh[] = [];
    for (const k of this.view.seen) reefSeen.push(this._chunk(k).mesh);
    for (const k of this.view.casting) reefCast.push(this._chunk(k).mesh);
    const plants = Object.values(this.plants)
        .flat()
        .filter((m) => m.uw.count),
      fish = this.fishMesh.filter((m) => m.uw.count);
    const casters = [...reefCast, ...plants, ...fish],
      solids = [...reefSeen, ...plants, ...fish];
    for (const m of this.materials) {
      this._uniforms(m);
    }
    for (const m of new Set([...casters, ...solids].map((x) => x.material))) {
      const sink: Array4Sink = m;
      for (const [k, v] of Object.entries(this.fieldData)) sink.setArray4(k, v);
      m.setTexture('uShadow', this.tShadow);
      m.setTexture('uCaustic', this.tCaustic);
    }
    for (const x of casters) {
      const s = x.uw.shadow;
      if (!s) continue;
      const sink: Array4Sink = s;
      for (const [k, v] of Object.entries(this.fieldData)) sink.setArray4(k, v);
      this.tShadow.setMaterialForRendering(x, s);
    }

    // 1. the waves of this instant, then the sun's rays through them
    if (this.caP.w > 0 && this.frame % 1 === 0) {
      for (const [target, out] of [
        [this.tPos, 0],
        [this.tSlope, 1],
      ] as const)
        this._effect(this.pWaves, target, (e) => {
          this._sea(e);
          e.setVector4('uCaP', this.caP);
          e.setFloat('uOut', out);
        });
      for (const g of this.lightGrid) {
        const m = g.material;
        m.setTexture('uPos', this.tPos);
        m.setTexture('uSlope', this.tSlope);
        m.setFloat('uTexel', 1 / 256);
      }
      this.tCaustic.render();
    }
    // 2. shadows, 3. solids
    this.tShadow.renderList = casters;
    this.tShadow.render();
    this.tSolid.renderList = solids;
    this.tSolid.render();
    // 4. surface
    const step = 0.5,
      sm = this.mSurface;
    this._sea(sm);
    sm.setVector2('uMid', { x: Math.round(eye.x / step) * step, y: Math.round(eye.z / step) * step });
    this.tSurf.renderList = [this.surface];
    this.tSurf.render();
    // 5. things that float
    for (const m of [...this.motes, ...this.clouds.map((c) => c.mesh), this.jelly]) {
      const mat = m.material,
        sink: Array4Sink = mat;
      mat.setTexture('uSolid', this.tSolid);
      mat.setTexture('uShadow', this.tShadow);
      mat.setTexture('uCaustic', this.tCaustic);
      mat.setVector2('uSize', { x: this.size[0], y: this.size[1] });
      mat.setVector3('uRight', this.right);
      mat.setVector3('uUp', this.up);
      sink.setArray4('uTrail', this.trail);
      mat.setFloat('uFloor', -this.reef.depth - 1);
      for (const [k, v] of Object.entries(this.fieldData)) sink.setArray4(k, v);
    }
    this.tPart.render();
    // 6. shafts
    const now = this.frame & 1,
      prev = this.prevView ?? { r: this.right, u: this.up, f: this.forward, eye };
    const camera = (e: Effect) => {
      e.setVector3('uR', this.right);
      e.setVector3('uU', this.up);
      e.setVector3('uF', this.forward);
      e.setFloat2('uTan', ...this.tan);
    };
    this._effect(this.pVol, this.tVol[now], (e) => {
      this._effectUniforms(e);
      camera(e);
      e.setTexture('uSolid', this.tSolid);
      e.setTexture('uSurf', this.tSurf);
      e.setTexture('uPrev', this.tVol[1 - now]);
      e.setVector3('uPR', prev.r);
      e.setVector3('uPU', prev.u);
      e.setVector3('uPF', prev.f);
      e.setVector3('uPEye', prev.eye);
      e.setFloat('uFrame', this.frame % 64);
      e.setFloat('uG', this.m.g);
      e.setFloat('uBlend', this.prevView ? 0.88 : 0);
      e.setFloat('uWet', this.where === 'above' ? 0 : 1);
      e.setInt('uSteps', Q.steps);
    });
    this.prevView = { r: this.right.clone(), u: this.up.clone(), f: this.forward.clone(), eye: eye.clone() };
    // 7. the picture
    const nearH = { x: this.wave[0], y: this.wave[1], z: this.wave[2], w: this.camera.minZ },
      white = this.white ?? [1, 1, 1];
    this._effect(this.pCompose, null, (e) => {
      this._effectUniforms(e);
      camera(e);
      e.setTexture('uSolid', this.tSolid);
      e.setTexture('uSurf', this.tSurf);
      e.setTexture('uVol', this.tVol[now]);
      e.setTexture('uPart', this.tPart);
      e.setVector3('uSkyTop', vec3(this.env.skyTop));
      e.setVector3('uSkyHor', vec3(this.env.skyHorizon));
      e.setFloat2('uVolSize', ...this.vsize);
      e.setFloat2('uSize', ...this.size);
      e.setVector4('uNearH', nearH);
      e.setVector3('uWhite', vec3(white));
      e.setFloat('uExposure', this.exposure);
      e.setFloat('uOpen', this.openNow ?? this.open);
      e.setFloat('uBed', -this.reef.depth);
      e.setFloat('uDrops', this.drops);
      e.setFloat('uAspect', this.size[0] / this.size[1]);
    });
    this.ms.render = performance.now() - from;
  }
  _effectUniforms(e: Effect): void {
    // the same numbers as the materials get
    this._uniforms(e);
    e.setTexture('uShadow', this.tShadow);
    e.setTexture('uCaustic', this.tCaustic);
  }
  triangles(): number {
    return (this.tSolid.renderList ?? [])
      .filter(isUwMesh)
      .reduce((s, m) => s + m.uw.tris * (m.uw.fish || m.uw.count !== undefined ? (m.uw.count ?? 1) : 1), 0);
  }
  resize() {
    for (const t of [
      this.tSolid,
      this.tSurf,
      this.tPart,
      ...this.tVol,
      this.tShadow,
      this.tCaustic,
      this.tPos,
      this.tSlope,
    ])
      t.dispose();
    this._targets();
    this.tCaustic.renderList.push(...this.lightGrid);
    this.tPart.renderList.push(...this.motes, this.jelly, ...this.clouds.map((c) => c.mesh));
    this.prevView = null;
  }
  dispose() {
    this.scene.dispose();
    this.fx.dispose();
  }
}
