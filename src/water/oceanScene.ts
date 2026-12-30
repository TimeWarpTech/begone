// The sea in one piece: oceanWaves (the surface), breaker (the lips and spray), surf (swash, foam, wet sand, in a worker).
// Everything is in the local frame of the sea (metres, x and z level, y up, 0 = mean sea level) and hangs from `root`:
// to put it on the planet, place that node on the tangent plane, give setEnv() the sun in the world, and give update() a local focus.
// The sea, breaker and sand shaders write the same logarithmic depth as breaker.js.
import {
  Constants,
  Effect,
  Matrix,
  type Mesh,
  RawTexture,
  type Scene,
  ShaderMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '../core/babylon.ts';
import type { Array4Sink, Bathymetry, SeaState } from '../underwater/types.ts';
import { BREAKER_CARVE_GLSL, Breaker, defaultEnv } from './breaker.ts';
import { floatTexture, gridMesh, setWaveUniforms, surfMirror } from './meshes.ts';
import { makeSea, OCEAN_GLSL, packSea, prepare, sample } from './oceanWaves.ts';
import { buffersOf, makeSim } from './oceanWorker.ts';
import { depthOf, SURF_GLSL, surfTextures } from './surf.ts';
import type {
  BreakerOptions,
  Detail,
  Impact,
  OceanSea,
  PackedSea,
  SeaEnv,
  SimResult,
  SimRun,
  SurfArrays,
  SurfMirror,
  SurfOptions,
  SurfTextures,
  WorkerReply,
} from './types.ts';
import { detailWaves, MAX_DETAIL, packDetail, WATER_DETAIL_GLSL, WATER_OPTICS_GLSL, waterOptics } from './water.ts';

type SceneOptions = {
  bathy: Bathymetry;
  state: SeaState;
  seed?: number;
  level?: number;
  env?: Partial<SeaEnv>;
  surf?: SurfOptions;
  breaker?: BreakerOptions;
  area?: { x: number[]; z: number[]; fine: number[]; cell: number };
  ground?: boolean;
  worker?: boolean;
};
type Timed = 'breaker' | 'surf' | 'upload' | 'worker';

// ---------- shaders ----------
const LOGV = 'uniform float uLogC; varying float vFD;';
const LOG_OUT = 'vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * uLogC;';

// What sea and sand share: the light, the sand and the wetting of it.
const LOOK = `
uniform vec3 uEye, uSun, uSunCol, uSkyTop, uSkyHor; uniform sampler2D uGround; uniform vec4 uGroundBox; // corner x, corner z, cell, size
uniform float uLevel;
float groundY(vec2 p){ return texture2D(uGround, ((p - uGroundBox.xy) / uGroundBox.z + .5) / uGroundBox.w).r; }
vec3 skyAt(vec3 d){ return mix(uSkyHor, uSkyTop, sqrt(clamp(d.y, 0., 1.))); }
vec3 sandColor(vec2 p, float foot){
  float g = surfNoise(p * 9.), m = (surfNoise(p * .7) + surfNoise(mat2(.8, .6, -.6, .8) * p * 1.13 + 3.7)) * .5, big = surfNoise(p * .13 + 7.), r = surfNoise(vec2(p.x * 3.1 + surfNoise(p * .8) * 2.5, p.y * .5));
  float fine = smoothstep(.2, .02, foot);
  return vec3(.36, .27, .155) * (.86 + .2 * m + .16 * (big - .5) + (.22 * (g - .5) + .1 * (r - .5)) * fine);
}
// Sunlight gathered and spread by the ripples overhead: a moving net of bright lines on the bed.
float caustic(vec2 p, float depth, float foot){
  float t = uSurfTime;
  vec2 q = p * 1.6 + (vec2(surfNoise(p * .8 + t * .35), surfNoise(p * .8 - t * .3 + 9.)) - .5) * 2.2;
  float a = surfCells(q, t * 1.4), b = surfCells(q * 1.7 + 4.2, t * 2.);
  float net = pow(1. - clamp(min(a, b) * 1.4, 0., 1.), 4.);
  return 1. + (net * .5 - .1) * smoothstep(.05, .35, depth) * smoothstep(2.5, .8, depth) * smoothstep(.12, .02, foot);
}
vec3 sandLit(vec3 albedo, vec3 n){ return albedo * (uSunCol * max(0., dot(n, uSun)) * .55 + (uSkyTop + uSkyHor) * .55); }
vec3 foamLight(vec2 p, vec3 n, float cover){ return surfFoamColor(p, n, uSun, uSunCol * .32, (uSkyTop + uSkyHor) * .36, cover); }
`;

Effect.ShadersStore.oceanSeaVertexShader = `precision highp float; attribute vec3 position; attribute float gap;
uniform mat4 world, viewProjection; ${LOGV}
varying vec3 vP, vN; varying vec4 vS;
${OCEAN_GLSL}
${BREAKER_CARVE_GLSL}
${SURF_GLSL}
void main(){
  owFoot = gap;
  vec2 rest = position.xz; Ocean o = oceanSample(rest, 0.); vec3 n = oceanNormal(rest, o.pos);
  // Where the shallow flow rules, the surface is its water, and the orbit of the waves dies out.
  float w = surfInside(rest) * surfFoam(rest).a;
  vec3 p = vec3(mix(o.pos.x, rest.x, w), o.pos.y, mix(o.pos.z, rest.y, w));
  if (w > 0.) {
    float flow = surfState(p.xz).x, e = uSurfBox.z / uSurfBox.w;
    p.y = mix(o.pos.y, flow, w);
    vec3 m = vec3(surfState(p.xz - vec2(e, 0.)).x - surfState(p.xz + vec2(e, 0.)).x, 2. * e, surfState(p.xz - vec2(0., e)).x - surfState(p.xz + vec2(0., e)).x);
    n = normalize(mix(n, normalize(m), w));
  }
  p.y = breakerCarve(p.xz, p.y);
  vP = p; vN = n; vS = vec4(o.breaking * (1. - surfInside(rest)), o.H, o.h, w);
  gl_Position = viewProjection * world * vec4(p, 1.); ${LOG_OUT}
}`;

Effect.ShadersStore.oceanSeaFragmentShader = `#extension GL_OES_standard_derivatives : enable
precision highp float; varying vec3 vP, vN; varying vec4 vS; ${LOGV}
${SURF_GLSL}
${WATER_OPTICS_GLSL}
${WATER_DETAIL_GLSL}
${LOOK}
void main(){
  vec2 p = vP.xz; float foot = length(fwidth(p));
  vec4 s = surfState(p), fm = surfFoam(p); float w = surfInside(p) * fm.a;
  float depth = mix(vP.y - groundY(p), min(s.y, vP.y - groundY(p) + .05), w);
  if (depth < .002 || (w > .5 && s.y < .004)) discard;
  vec3 up = vec3(0., 1., 0.), toEye = uEye - vP; float dist = length(toEye); vec3 rd = -toEye / dist;
  // Ripples too small for a pixel are left out and counted as roughness instead: far water stays smooth, not grainy.
  // Bent by noise and in gusts: twelve straight waves alone rule the water with parallel lines.
  vec3 bent = vP - vec3(s.z, 0., s.w) * uSurfTime * w * .3 + vec3(surfNoise(p * .23 + uSurfTime * .11) - .5, 0., surfNoise(p * .23 + 17. - uSurfTime * .09) - .5) * 3.;
  float gust = .35 + 1.15 * surfNoise(p * .09 + vec2(uSurfTime * .13, 4.));
  float lost; vec3 slope = waterDetail(bent, foot, lost) * gust * smoothstep(.01, .25, depth);
  vec3 n = normalize(normalize(vN) - slope);
  if (dot(n, rd) > -.03) n = normalize(n - rd * (dot(n, rd) + .03));
  float fr = waterFresnel(-dot(n, rd));
  float rough = clamp(lost * 6. + smoothstep(.4, 4., foot) * .6, 0., 1.);
  fr = mix(fr, min(fr, .42), rough);
  vec3 r = reflect(rd, n); r.y = mix(abs(r.y), max(abs(r.y), .12), rough);
  float sunUp = clamp(uSun.y * 2.5, 0., 1.), lit = max(0., dot(n, uSun));
  // The same body of water as the thrown lip, so that they meet without a seam.
  vec3 deep = uWaterDeep * (uSunCol * (.55 + .6 * lit) * sunUp + uSkyHor) * 1.5;
  vec3 path = waterToFloor(rd, n, up, max(0., depth)); vec2 at = p + path.xz; float len = length(path);
  vec3 bed = sandLit(surfWetSand(sandColor(at, foot), 1.), up) * caustic(at, depth, foot);
  vec3 through = exp(-uWaterK * (len + max(0., depth)));
  vec3 body = mix(deep, bed, through);
  // Crests: thin water with the light coming through, turquoise, most against the sun.
  float crest = smoothstep(.3, .95, vP.y / max(.35, vS.y)) * smoothstep(.02, .3, 1. - n.y) * (1. - w);
  float back = pow(max(0., dot(rd, normalize(vec3(uSun.x, 0., uSun.z)))), 3.);
  body += vec3(.012, .14, .11) * crest * (.3 + 1.2 * back) * sunUp;
  float gloss = mix(500., 40., rough);
  vec3 col = body * (1. - fr) + skyAt(r) * fr + uSunCol * sunUp * pow(max(0., dot(r, uSun)), gloss) * fr * gloss * .03 * smoothstep(0., .05, depth);
  float cover = surfFoamCover(p, s.zw, fm.rg, foot) * surfInside(p);
  // Past the window of the simulation there is only the waves' own word for where they break: ragged, and thin.
  if (vS.x > .3) cover = max(cover, smoothstep(.45, .95, vS.x) * smoothstep(.4, .8, surfNoise(p * vec2(.7, .2) + uSurfTime * .2) * .7 + surfNoise(p * 1.7) * .3) * .6 * smoothstep(.7, .15, foot));
  col = mix(col, foamLight(p, n, cover), cover * .94);
  // The very edge of the sheet thins into the sand.
  float edge = smoothstep(.002, .035, depth);
  col = mix(sandLit(surfWetSand(sandColor(p, foot), 1.), up) + skyAt(r) * .05, col, max(edge, cover));
  col = mix(col, uSkyHor, 1. - exp(-dist / 1800.));
  gl_FragColor = vec4(pow(col, vec3(1. / 2.2)), 1.);
  gl_FragDepthEXT = log2(vFD) * uLogC * .5;
}`;

Effect.ShadersStore.oceanSandVertexShader = `precision highp float; attribute vec3 position, normal; uniform mat4 world, viewProjection; ${LOGV}
varying vec3 vP, vN;
void main(){ vP = position; vN = normal; gl_Position = viewProjection * world * vec4(position, 1.); ${LOG_OUT} }`;

Effect.ShadersStore.oceanSandFragmentShader = `#extension GL_OES_standard_derivatives : enable
precision highp float; varying vec3 vP, vN; ${LOGV}
${SURF_GLSL}
${WATER_OPTICS_GLSL}
${LOOK}
void main(){
  vec2 p = vP.xz; float foot = length(fwidth(p));
  vec4 fm = surfFoam(p); float inside = surfInside(p);
  // Ragged at the edge, as sand dries in patches. Outside the window only what the still sea covers is wet.
  // read a little to the side, by noise: the grid of the wetness must not show as stairs
  vec2 nudge = (vec2(surfNoise(p * 1.3), surfNoise(p * 1.3 + 31.)) - .5) * 1.1 + (vec2(surfNoise(p * 4.), surfNoise(p * 4. + 7.)) - .5) * .35;
  float wet = max(surfFoam(p + nudge).b * inside, smoothstep(.12, -.02, vP.y - uLevel) * (1. - inside));
  wet = clamp(wet * (1. + (surfNoise(p * 1.9) - .5) * .7 * (1. - wet)), 0., 1.);
  vec3 n = normalize(vN);
  vec3 col = sandLit(surfWetSand(sandColor(p, foot), wet), n);
  // Freshly left sand still has a skin of water that mirrors the sky.
  vec3 rd = normalize(vP - uEye), r = reflect(rd, n); r.y = abs(r.y);
  col = mix(col, skyAt(r), min(.5, waterFresnel(-dot(rd, n))) * smoothstep(.6, 1., wet));
  float cover = surfFoamCover(p, vec2(0.), fm.rg, foot) * inside;
  col = mix(col, foamLight(p, n, cover), cover * .88);
  col = mix(col, uSkyHor, 1. - exp(-length(uEye - vP) / 1800.));
  gl_FragColor = vec4(pow(col, vec3(1. / 2.2)), 1.);
  gl_FragDepthEXT = log2(vFD) * uLogC * .5;
}`;

const COMMON = [
  'world',
  'viewProjection',
  'uLogC',
  'uEye',
  'uSun',
  'uSunCol',
  'uSkyTop',
  'uSkyHor',
  'uGroundBox',
  'uLevel',
  'uSurfBox',
  'uSurfTime',
  'uWaterK',
  'uWaterDeep',
];
const SEA_UNIFORMS = [
  ...COMMON,
  'uOwA',
  'uOwB',
  'uOwDir',
  'uOwGamma',
  'uOwGrid',
  'uOwRef',
  'uBrkA',
  'uBrkB',
  'uBrkC',
  'uBrkN',
  'uDW',
  'uDSteep',
  'uRain',
];
const SURF_SAMPLERS = ['uSurfState', 'uSurfFoam', 'uGround'];

/** Places from a to b, `fine` apart between lo and hi, opening out by `grow` metres per metre outside. */
export function spread(a: number, b: number, lo: number, hi: number, fine: number, grow = 0.02) {
  const out: number[] = [];
  for (let v = a; v < b; v += fine + Math.max(0, lo - v, v - hi) * grow) out.push(v);
  out.push(b);
  return out;
}
export class OceanScene {
  declare scene: Scene;
  declare bathy: Bathymetry;
  declare level: number;
  declare state: SeaState;
  declare pending: Impact[];
  declare queue: SimRun['steps'];
  declare time: number | null;
  declare spent: Record<Timed, number[]>;
  declare busy: boolean;
  declare waiting: (() => void)[];
  declare env: SeaEnv;
  declare sea: OceanSea;
  declare root: TransformNode;
  declare surf: SurfMirror;
  declare textures: SurfTextures;
  declare worker: Worker | undefined;
  declare sim: ReturnType<typeof makeSim> | undefined;
  declare ready: Promise<void>;
  declare breaker: Breaker;
  declare groundTex: RawTexture;
  declare bedA: RawTexture;
  declare bedB: RawTexture;
  declare water: Mesh;
  declare seaMaterial: ShaderMaterial;
  declare ground: Mesh | undefined;
  declare sandMaterial: ShaderMaterial | undefined;
  declare detail: Detail;
  declare detailData: Float32Array<ArrayBuffer>;
  declare observer: ReturnType<Scene['onBeforeRenderObservable']['add']>;
  declare spare: SurfArrays | null | undefined;
  declare packed: PackedSea | undefined;
  /** Set to let the surf window move with the focus. */
  declare follow: boolean | undefined;
  /**
   * scene: Babylon scene. options:
   * bathy (contract of the spec), state (sea state), seed, level (tide, m).
   * env: as breaker.setEnv ({ sun, sunColor, skyTop, skyHorizon, turbid }); windSpeed and windDir come from state.
   * surf: options of Surf (n, cell, x0, z0, force, impactEnergy, ...). breaker: options of Breaker.
   * area: { x: [from, to], z: [from, to], fine: [x0, x1, z0, z1], cell }: the sea mesh. ground: false when the game draws the terrain itself.
   * worker: false runs the surf in this thread. Set `follow` to let the surf window move with the focus (the meshes stay).
   */
  constructor(
    scene: Scene,
    {
      bathy,
      state,
      seed = 1,
      level = 0,
      env = {},
      surf = {},
      breaker = {},
      area,
      ground = true,
      worker = typeof Worker !== 'undefined',
    }: SceneOptions,
  ) {
    Object.assign(this, {
      scene,
      bathy,
      level,
      state: { ...state },
      pending: [],
      queue: [],
      time: null,
      spent: { breaker: [], surf: [], upload: [], worker: [] },
      busy: false,
      waiting: [],
    });
    this.env = { ...defaultEnv(), ...env };
    this.sea = makeSea(state, seed);
    const field = prepare(this.sea, bathy);
    this.root = new TransformNode('ocean', scene);

    const options: SurfOptions & { n: number; cell: number } = {
      n: 128,
      cell: 0.9,
      force: [0.7, 1.5],
      impactEnergy: 22000,
      quiet: 1.4 * (state.period || 8),
      ...surf,
    };
    const { n, cell } = options,
      m = n * (options.foamScale ?? 2);
    options.x0 ??= (-n * cell) / 2;
    options.z0 ??= (-n * cell) / 2;
    const { x0, z0 } = options;
    const init = {
      type: 'init' as const,
      state: this.state,
      seed,
      origin: this.sea.origin,
      bathy,
      level,
      surf: options,
    };
    // What the textures and the CPU readers see of the simulation, wherever it runs.
    this.surf = surfMirror(n, m, cell, x0, z0);
    this.textures = surfTextures({ RawTexture, Texture, Constants }, scene, this.surf);
    if (worker) {
      this.worker = new Worker(new URL('./oceanWorker.ts', import.meta.url), { type: 'module' });
      const sim = this.worker;
      this.ready = new Promise<void>((resolve, reject) => {
        sim.onerror = (e) => {
          console.error('ocean worker', e.message);
          reject(new Error(e.message));
        };
        sim.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
          if (data.type === 'ready') resolve();
          else if (data.type === 'done') this.receive(data);
        };
      });
      this.worker.postMessage(init);
    } else {
      this.sim = makeSim(init);
      this.ready = Promise.resolve();
    }

    this.breaker = new Breaker(scene, sample, {
      columns: 72,
      range: 30,
      ...breaker,
      env: this.env,
      onImpact: (i) => this.pending.push(i),
    });
    this.breaker.setEnv({ windSpeed: state.windSpeed ?? 0, windDir: state.windDir ?? state.dir });
    this.breaker.root.parent = this.root;

    // the bed, for the fragment shaders
    const size = bathy.size,
      heights = new Float32Array(size * size * 4);
    for (let c = 0; c < size * size; c++) heights[4 * c] = -bathy.data[c];
    this.groundTex = floatTexture(scene, heights, size, Texture.BILINEAR_SAMPLINGMODE);
    this.bedA = floatTexture(scene, field.a, size);
    this.bedB = floatTexture(scene, field.b, size);

    const material = (name: string, attributes: string[], uniforms: string[], samplers: string[]) => {
      const mat = new ShaderMaterial(name, scene, { vertex: name, fragment: name }, { attributes, uniforms, samplers });
      mat.backFaceCulling = false;
      mat.setTexture('uGround', this.groundTex);
      mat.setVector4('uGroundBox', { x: bathy.x0, y: bathy.z0, z: bathy.cell, w: size });
      return mat;
    };
    const end = bathy.x0 + (size - 1) * bathy.cell,
      endZ = bathy.z0 + (size - 1) * bathy.cell;
    const a = area ?? {
      x: [bathy.x0, end],
      z: [bathy.z0, endZ],
      fine: [options.x0, options.x0 + n * cell, options.z0, options.z0 + n * cell],
      cell: 0.45,
    };
    this.water = gridMesh(
      'oceanSea',
      scene,
      spread(a.x[0], a.x[1], a.fine[0], a.fine[1], a.cell),
      spread(a.z[0], a.z[1], a.fine[2], a.fine[3], a.cell),
      () => 0,
      true,
    );
    this.water.parent = this.root;
    this.seaMaterial = this.water.material = material('oceanSea', ['position', 'gap'], SEA_UNIFORMS, [
      ...SURF_SAMPLERS,
      'uOwBedA',
      'uOwBedB',
    ]);
    this.seaMaterial.setTexture('uOwBedA', this.bedA);
    this.seaMaterial.setTexture('uOwBedB', this.bedB);
    this.seaMaterial.setVector4('uOwGrid', { x: field.x0, y: field.z0, z: field.cell, w: field.size });
    if (ground) {
      this.ground = gridMesh(
        'oceanSand',
        scene,
        spread(bathy.x0, end, a.fine[0], a.fine[1], 0.6, 0.05),
        spread(bathy.z0, endZ, a.fine[2], a.fine[3], 0.6, 0.05),
        (x, z) => -depthOf(bathy, x, z),
        true,
      );
      this.ground.parent = this.root;
      this.sandMaterial = this.ground.material = material('oceanSand', ['position', 'normal'], COMMON, SURF_SAMPLERS);
    }
    const short = this.sea.waves
      .filter((w) => w.cls === 2 && w.a > 0)
      .sort((p, q) => p.k - q.k)
      .map((w) => ({ D: { x: Math.cos(w.dir), y: 0, z: Math.sin(w.dir) }, a: w.a, k: w.k }));
    this.detail = detailWaves(
      short.length ? short : [{ D: { x: Math.cos(this.sea.dir), y: 0, z: Math.sin(this.sea.dir) }, a: 0.01, k: 2 }],
      { x: 0, y: 1, z: 0 },
      state.windSpeed ?? 0,
      MAX_DETAIL,
    );
    this.detailData = new Float32Array(MAX_DETAIL * 4);
    this.observer = scene.onBeforeRenderObservable.add(() => this.bind());
  }

  /** Light and sky: { sun, sunColor, skyTop, skyHorizon, turbid }. The sun is in the world; `up` is taken from root. */
  setEnv(env: Partial<SeaEnv>) {
    Object.assign(this.env, env);
    this.breaker.setEnv(env);
  }

  note(name: Timed, ms: number) {
    const a = this.spent[name];
    a.push(ms);
    if (a.length > 300) a.shift();
  }
  /** Mean and 95th centile (ms) of the last frames: breaker (main thread), surf (main thread: messages), upload (textures), worker (surf, off the main thread). */
  timing() {
    return Object.fromEntries(
      Object.entries(this.spent).map(([k, v]) => {
        const a = [...v].sort((x, y) => x - y);
        return [
          k,
          a.length
            ? {
                mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2),
                p95: +a[(a.length * 0.95) | 0].toFixed(2),
                n: a.length,
              }
            : null,
        ];
      }),
    );
  }

  step(dt: number, t: number, focus: { x: number; z: number }) {
    this.time = t;
    const from = performance.now();
    this.breaker.update(this.sea, this.bathy, t, focus);
    this.note('breaker', performance.now() - from);
    this.queue.push({ dt, t, impacts: this.pending.splice(0) });
  }
  /** Once a frame. dt: frame time, t: clock of the sea, focus: { x, z } in the local frame, near the surf that is looked at. */
  update(dt: number, t: number, focus: { x: number; z: number }) {
    this.step(dt, t, focus);
    const from = performance.now();
    this.flush(focus);
    this.note('surf', performance.now() - from);
  }
  flush(focus: { x: number; z: number }) {
    if (this.busy || !this.queue.length) return;
    const message = {
      type: 'run' as const,
      steps: this.queue.splice(0),
      focus: this.follow ? focus : null,
      spare: this.spare,
    };
    this.spare = null;
    if (this.sim) {
      this.receive(this.sim.run(message));
      return;
    }
    this.busy = true;
    this.worker?.postMessage(message, buffersOf(message.spare));
  }
  receive({ ms, packed }: SimResult) {
    this.busy = false;
    this.note('worker', ms);
    if (packed) {
      // The arrays of the frame before last go back to be filled again; those in the textures stay.
      if (this.surf.version) this.spare = this.surf.packed;
      this.surf.packed = { state: packed.state, foam: packed.foam };
      this.surf.x0 = packed.x0;
      this.surf.z0 = packed.z0;
      this.surf.version++;
    }
    for (const done of this.waiting.splice(0)) done();
  }
  /** Run ahead without drawing, from the clock `from`: for previews and so that the beach is not bare on arrival. */
  async advance(from: number, seconds: number, focus: { x: number; z: number }, dt = 1 / 30) {
    await this.ready;
    const idle = () => (this.busy ? new Promise<void>((resolve) => this.waiting.push(resolve)) : null);
    let t = from;
    for (let i = 0, count = Math.round(seconds / dt); i < count; i++) {
      t += dt;
      this.step(dt, t, focus);
      if (this.queue.length >= 30 || i === count - 1) {
        await idle();
        this.flush(focus);
      }
    }
    await idle();
    return t;
  }

  /** Water at a place, for things that float near the shore: { y (surface), depth, vx, vz, flow 0..1 (how much the shallow water rules) }. */
  surfAt(x: number, z: number) {
    const {
        n,
        cell,
        x0,
        z0,
        packed: { state, foam },
      } = this.surf,
      i = Math.floor((x - x0) / cell),
      j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= n || j >= n) return null;
    const c = 4 * (j * n + i),
      f = 4 * (j * 2 * this.surf.m + i * 2);
    return { y: state[c], depth: state[c + 1], vx: state[c + 2], vz: state[c + 3], flow: foam[f + 3] / 255 };
  }

  bind() {
    const cam = this.scene.activeCamera;
    if (!cam || this.time === null) return;
    const from = performance.now();
    this.textures.update();
    this.note('upload', performance.now() - from);
    const t = this.time,
      env = this.env,
      s = env.sun,
      l = Math.hypot(s.x, s.y, s.z) || 1,
      optics = waterOptics(env.turbid);
    // The breaker's shader works in the world, these two in the frame of the sea: the sun is given in the world and turned for them.
    const world = this.root.computeWorldMatrix(true),
      inverse = Matrix.Invert(world),
      eye = Vector3.TransformCoordinates(cam.globalPosition, inverse);
    const up = Vector3.TransformNormal(Vector3.UpReadOnly, world).normalize();
    env.up = { x: up.x, y: up.y, z: up.z };
    const sun = Vector3.TransformNormal(new Vector3(s.x / l, s.y / l, s.z / l), inverse).normalize();
    for (const mat of [this.seaMaterial, this.sandMaterial]) {
      if (!mat) continue;
      this.textures.bind(mat, t);
      mat.setVector3('uEye', eye);
      mat.setVector3('uSun', sun);
      mat.setArray3('uSunCol', env.sunColor);
      mat.setArray3('uSkyTop', env.skyTop);
      mat.setArray3('uSkyHor', env.skyHorizon);
      mat.setArray3('uWaterK', optics.K);
      mat.setArray3('uWaterDeep', optics.deep);
      mat.setFloat('uLogC', 2 / Math.log2(cam.maxZ + 1));
      mat.setFloat('uLevel', this.level);
    }
    const m = this.seaMaterial,
      u = packSea(this.sea, t, this.packed),
      arrays: Array4Sink = m;
    this.packed = u;
    setWaveUniforms(m, u, this.breaker.carveUniforms());
    arrays.setArray4('uDW', packDetail(this.detail, { x: 0, y: 0, z: 0 }, t, this.detailData));
    m.setFloat('uDSteep', this.detail.steep);
    m.setFloat('uRain', 0);
  }

  dispose() {
    this.scene.onBeforeRenderObservable.remove(this.observer);
    this.worker?.terminate();
    this.breaker.dispose();
    this.textures.dispose();
    for (const x of [
      this.water,
      this.ground,
      this.seaMaterial,
      this.sandMaterial,
      this.groundTex,
      this.bedA,
      this.bedB,
      this.root,
    ])
      x?.dispose();
  }
}
