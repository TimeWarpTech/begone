import { Mesh, MeshBuilder, type Scene, type ShaderMaterial, Vector2, Vector3, Vector4 } from '#core/babylon.ts';
import { clock } from '#core/clock.ts';
import { Q, World } from '#core/quality.ts';
import type { Triple } from '#core/types.ts';
import { dustTau, marsLs, marsYear, titanCloud, titanRain, venusTurn } from '#space/storms.ts';
import type { CelestialBody, Ground } from '#types/body.ts';
import type { Elevation } from './earth.ts';
import type { Impostors } from './impostor.ts';
import { mat, propTemplates } from './models.ts';
import { setAir, skyMaterial, terrainMaterial } from './shaders.ts';
import { solid } from './solid.ts';
import { forShader, GRID, makeTerrain } from './terrain.ts';
import { turned } from './turned.ts';
import type {
  Basis,
  CityJob,
  CityResult,
  ElevationTile,
  PlanetDef,
  PropKind,
  ShadedBody,
  TerrainData,
  TerrainDef,
  TileAnswer,
  TileData,
  TileJob,
  TileRequest,
  ViewContext,
} from './types.ts';

type TileWorker = Worker & { load: number; city: boolean };
type Job = (TileJob | CityJob) & { id: number };
type Callback = (answer: TileAnswer) => void;
/** Idle work hangs on a tile, and is dropped when that is gone. */
type Owner = { dead?: boolean };
type TileNode = {
  f: number;
  l: number;
  i: number;
  j: number;
  size: number;
  mesh: Mesh | null;
  kids: TileNode[] | null;
  props: Mesh[] | null;
  solids: number[] | null;
  C: Vector3 | null;
  seen: number;
  pending?: boolean;
  dead?: boolean;
  hid?: boolean;
  pri?: number;
  pruned?: unknown;
  dem?: boolean;
  dir?: Vector3;
  rad?: number;
  hi?: number;
  invented?: number[];
};
/** A tile that has its mesh. */
type BuiltNode = TileNode & { mesh: Mesh; C: Vector3; dir: Vector3; rad: number; hi: number };
const isBuilt = (n: TileNode): n is BuiltNode => !!n.mesh;

const V = GRID + 1,
  INDEX = (() => {
    const a: number[] = [];
    for (let i = 0; i < GRID; i++)
      for (let j = 0; j < GRID; j++) {
        const k = i * V + j;
        a.push(k, k + V, k + V + 1, k, k + V + 1, k + 1);
      }
    for (let e = 0; e < 4; e++)
      for (let q = 0; q < GRID; q++) {
        const s = (n: number) => (e === 0 ? n : e === 1 ? GRID * V + n : e === 2 ? n * V : n * V + GRID),
          o = V * V + e * V + q;
        a.push(s(q), s(q + 1), o + 1, s(q), o + 1, o);
      }
    return new Uint16Array(a);
  })();

/** Builds terrain tiles on background threads. */
export class TilePool {
  workers: TileWorker[];
  jobs: Map<number, Callback>;
  id: number;
  ground: Job[];
  cities: Job[];
  later: [TileJob, Owner, Callback][];
  /** Set during a trip: work that can wait then waits. */
  quiet?: boolean;
  constructor() {
    this.workers = Array.from({ length: Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)) }, () => {
      const w: TileWorker = Object.assign(new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' }), {
        load: 0,
        city: false,
      });
      w.onmessage = ({ data }: MessageEvent<TileAnswer>) => {
        w.load--;
        w.city = false;
        const cb = this.jobs.get(data.id);
        this.jobs.delete(data.id);
        this._next();
        if (!cb) throw new Error(`Tile nobody asked for: ${data.id}`);
        cb(data);
      };
      w.onerror = (e) => console.error('tile worker', e.message);
      return w;
    });
    this.jobs = new Map();
    this.id = 0;
    this.ground = [];
    this.cities = [];
    this.later = [];
  }
  add(def: PlanetDef, data?: TerrainData) {
    const { air: _, ...d } = def;
    if (data?.tiles) data = { ...data, tiles: undefined };
    this._tell({ def: d satisfies TerrainDef, data });
  }
  _tell(message: TileRequest) {
    for (const w of this.workers) w.postMessage(message);
  }
  /** Shares (or drops) one live elevation tile with every worker. */
  tile(name: string, key: number, data: ElevationTile | null, flat?: Uint8Array | null) {
    this._tell({ tileFor: name, key, data, flat });
  }
  /** Gives every worker a sharper elevation map of one world. */
  dem(name: string, dem: Int16Array) {
    this._tell({ demFor: name, dem });
  }
  get free() {
    return this.ground.length < this.workers.length * 2;
  }
  run(job: TileJob, cb: (answer: TileData & { id: number }) => void): void;
  run(job: CityJob, cb: (answer: CityResult & { id: number }) => void): void;
  run(
    job: TileJob | CityJob,
    cb: ((answer: TileData & { id: number }) => void) | ((answer: CityResult & { id: number }) => void),
  ) {
    const id = ++this.id;
    this.jobs.set(id, cb as Callback);
    (job.city ? this.cities : this.ground).push({ id, ...job });
    this._next();
  }
  /** Work that can wait: it is done when nothing else is, never during a trip, and not at all when its tile is gone by then. */
  idle(job: TileJob, n: Owner, cb: (answer: TileData & { id: number }) => void) {
    this.later.push([job, n, cb as Callback]);
    this._next();
  }
  /** Ground comes first. Houses take much longer, so some workers always stay free for the ground, and nothing ever waits behind houses. */
  _next() {
    const W = this.workers,
      give = (w: TileWorker, job: Job | undefined) => {
        if (!job) return;
        w.load++;
        w.postMessage(job satisfies TileRequest);
      };
    while (this.ground.length) {
      const w = W.filter((q) => !q.city && q.load < 2).sort((a, b) => a.load - b.load)[0];
      if (!w) break;
      give(w, this.ground.shift());
    }
    while (
      this.cities.length &&
      W.filter((q) => q.city).length < Math.max(1, W.length - (this.ground.length ? 2 : 1))
    ) {
      const w = W.find((q) => !q.load);
      if (!w) break;
      w.city = true;
      give(w, this.cities.shift());
    }
    while (this.later.length && !this.quiet && !this.ground.length && !this.cities.length) {
      if (this.later[0][1].dead) {
        this.later.shift();
        continue;
      }
      const w = W.find((q) => !q.load);
      if (!w) break;
      const next = this.later.shift();
      if (!next) break;
      const [job, , cb] = next,
        id = ++this.id;
      this.jobs.set(id, cb);
      give(w, { id, ...job });
    }
  }
}

/** Materials whose shader is built. */
const warm = new WeakSet<ShaderMaterial>();
const matsOf = (p: Mesh) => {
  if (!p.mats) throw new Error(`${p.name} has no places to stand`);
  return p.mats;
};

/** Moves something only when it really moved: standing still then costs nothing. */
export const put = (m: Mesh, at: Vector3) => {
  if (!m.position.equals(at)) m.position.copyFrom(at);
};
let templates: ReturnType<typeof propTemplates> | undefined;
const props = (scene: Scene) => (templates ??= propTemplates(scene));
export class Planet implements CelestialBody {
  scene: Scene;
  def: PlanetDef;
  pool: TilePool;
  name: string;
  R: number;
  gravity: number;
  landable = true;
  facts: string;
  pos: Vector3;
  sun: Vector3;
  terrain: ReturnType<typeof makeTerrain>;
  trash: (TileNode | { mesh: Mesh; props: Mesh[] | null })[];
  material: ShaderMaterial;
  farMaterial: ShaderMaterial;
  midMaterial: ShaderMaterial;
  highMaterial: ShaderMaterial;
  holesMaterial: ShaderMaterial;
  materials: ShaderMaterial[];
  sky?: Mesh;
  roots: TileNode[];
  live: Set<TileNode>;
  active: boolean;
  /** Close tiles with things on them you cannot go through. */
  propTiles: BuiltNode[];
  wanted: (TileNode & { kids: TileNode[]; pri: number })[] = [];
  // set by the game
  still?: boolean;
  turns?: number;
  velT?: number;
  velV?: Triple;
  elevation?: Elevation;
  city?: { failed?: boolean };
  pictures?: Impostors;
  /** Draws real trees in place of the simple round ones, where it can. */
  leafy?: { take(p: Mesh, at: Vector3): boolean };
  /** Keeps the tiles while the camera dives down. */
  hold?: boolean;
  holes?: boolean;
  gain?: number;
  dust?: number;
  rain?: number;
  // remembered from frame to frame
  propMat?: ReturnType<typeof mat>;
  rockT?: ReturnType<ReturnType<typeof propTemplates>['rock']>;
  maps?: number;
  camH = 0;
  frame = 0;
  gone?: boolean;
  drawn?: ShaderMaterial[];
  horizon = 0;
  finest = 0;
  view?: ViewContext['view'];
  racing?: Vector2;
  stormAt?: Vector3 | null;
  rainKey?: string;
  veil?: Vector4[];
  pale?: Vector3;
  hz?: number;
  hzN?: number;
  // for the light and the turning (shade.ts, turned.ts)
  light?: Vector3;
  wasTurned?: boolean;
  basisN?: number;
  basis?: Basis;
  kin?: ShadedBody[];
  shadeN?: number;
  shades?: ShadedBody[];
  toldN?: number;
  toldLit?: number;

  constructor(scene: Scene, def: PlanetDef, pool: TilePool, data?: TerrainData) {
    this.scene = scene;
    this.def = def;
    this.pool = pool;
    this.name = def.name;
    this.R = def.R;
    this.gravity = def.gravity;
    this.facts = def.facts;
    this.pos = new Vector3(...def.pos);
    this.sun = this.pos.scale(-1).normalize();
    this.terrain = makeTerrain(def, data);
    pool.add(def, data);
    this.trash = [];
    this.material = terrainMaterial(scene, def);
    this.farMaterial = terrainMaterial(scene, def, true);
    this.midMaterial = terrainMaterial(scene, def, 'mid');
    this.highMaterial = terrainMaterial(scene, def, 'high');
    this.holesMaterial = def.name === 'Earth' ? terrainMaterial(scene, def, 'holes') : this.farMaterial;
    this.materials = [
      ...new Set([this.material, this.farMaterial, this.holesMaterial, this.midMaterial, this.highMaterial]),
    ];
    if (def.atmo) {
      this.sky = MeshBuilder.CreateSphere('sky-' + def.name, { diameter: 2, segments: 48 }, scene);
      this.sky.scaling.setAll((def.R + def.atmo.top * 1000) * 1.02);
      this.sky.isPickable = false;
      this.sky.alwaysSelectAsActiveMesh = true;
      this.sky.alphaIndex = 2;
      const sky = skyMaterial(scene, def);
      this.sky.material = sky;
      sky.backFaceCulling = true;
      sky.cullBackFaces = false;
    }
    props(scene);
    this.roots = [];
    this.live = new Set();
    this.active = false;
    this.propTiles = [];
  }

  /** A field of trees or other scenery: one mesh repeated at every matrix in `buf`. */
  plant(kind: Exclude<PropKind, 'rock'>, buf: Float32Array) {
    const p = new Mesh(kind, this.scene);
    props(this.scene)[kind].data.applyToMesh(p);
    p.material = this.propMat ??= mat(this.scene, 'prop', '#ffffff', { spec: 0.03 });
    p.isPickable = false;
    p.receiveShadows = true;
    p.mats = buf;
    p.doNotSyncBoundingInfo = p.alwaysSelectAsActiveMesh = true;
    p.thinInstanceSetBuffer('matrix', buf, 16, true);
    p.setEnabled(false);
    return p;
  }
  /** Real gravity here: weaker with height, and on Earth a little stronger toward the poles. */
  pull(d: Vector3, r: number) {
    const s = d.y * d.y;
    return (
      (this.def.name === 'Earth' ? 9.780327 * (1 + 0.0053024 * s - 0.0000058 * 4 * s * (1 - s)) : this.gravity) *
      (this.R / Math.max(r, 1)) ** 2
    );
  }
  ground(dir: Vector3): Ground {
    const g = this.terrain.ground(dir.x, dir.y, dir.z);
    return { r: g.r, n: new Vector3(...g.n), liquid: g.liquid };
  }
  air(h: number) {
    return this.def.air ? this.def.air(h) : { T: 0, P: 0, rho: 0 };
  }

  /** The flattest dry spot among random candidates around a direction. */
  findSpot(near: Vector3, spread: number, r: () => number, hMin = 15, hMax = 1e9, tries = 260) {
    let best: Vector3 | null = null,
      score = 1e9;
    for (let k = 0; k < tries; k++) {
      const d = near.add(new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).scale(spread * 2)).normalize(),
        h = this.def.liquid ? forShader(this.terrain.height(d.x, d.y, d.z)) : this.terrain.height(d.x, d.y, d.z);
      if ((this.def.liquid && h < hMin) || h > hMax) continue;
      const t = Vector3.Cross(d, new Vector3(0.3, 1, 0.1)).normalize(),
        b = Vector3.Cross(t, d),
        e = 22 / this.R;
      let s = 0;
      for (const [i, j] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const q = d
          .add(t.scale(i * e))
          .add(b.scale(j * e))
          .normalize();
        s = Math.max(s, Math.abs(this.terrain.height(q.x, q.y, q.z) - h));
      }
      if (s < score) {
        score = s;
        best = d;
      }
    }
    return best ?? near.clone();
  }

  /** Swaps in the full elevation map. The coarse ground stays visible until the new one is built. */
  /** Takes a sharper map of the whole world. The old tiles stay until their new version is ready, so there is never a hole. */
  refine(dem: Int16Array) {
    this.terrain.setDem(dem);
    this.pool.dem(this.name, dem);
    this.maps = (this.maps ?? 0) + 1;
    for (const n of [...this.live].sort((a, b) => a.l - b.l)) if (n.dem) this._again(n);
  }
  _again(n: TileNode) {
    this.pool.idle({ body: this.name, f: n.f, l: n.l, i: n.i, j: n.j }, n, (d) => {
      if (!n.dead) this._fill(n, d);
    });
  }
  /** Shows a field of trees: detailed close by, simple shapes further away. Returns the mesh in use. */
  show(p: Mesh, on: boolean, far?: boolean, at?: Vector3 | null) {
    if (on && at && p.name === 'round' && this.leafy?.take(p, at)) {
      p.setEnabled(false);
      p.low?.setEnabled(false);
      p.flat?.setEnabled(false);
      return p;
    }
    const T = props(this.scene),
      shape = T[p.name as PropKind],
      simple = shape && 'low' in shape ? shape : undefined;
    const low = on && far && simple?.low;
    // Far trees are flat pictures of the full tree, once the pictures are taken. Until then, the simple shapes.
    const P = this.pictures;
    if (P && simple) {
      if (low && !P.templates.has(p.name)) P.template(p.name, simple.data);
      const flat = low && P.ready(p.name);
      if (flat && !p.flat) p.flat = P.layer(p.name, { matrices: matsOf(p), near: 1 });
      if (p.flat) {
        p.flat.setEnabled(!!flat);
        if (flat && at) {
          put(p.flat, at);
          p.setEnabled(false);
          p.low?.setEnabled(false);
          return p.flat;
        }
      }
    }
    if (low && !p.low) {
      const m = new Mesh(p.name, this.scene);
      p.low = m;
      low.applyToMesh(m);
      m.material = p.material;
      m.isPickable = false;
      m.doNotSyncBoundingInfo = m.alwaysSelectAsActiveMesh = true;
      m.thinInstanceSetBuffer('matrix', matsOf(p), 16, true);
    }
    const m = (low && p.low) || p;
    p.setEnabled(on && m === p);
    p.low?.setEnabled(on && m === p.low);
    if (on && at) put(m, at);
    return m;
  }
  /** Is a ball around `v` (counted from the camera) inside the cone the camera sees? */
  sees(v: Vector3, rad: number) {
    const w = this.view;
    if (!w) return true;
    const z = Vector3.Dot(v, w.f),
      l = v.lengthSquared();
    return l < rad * rad || Math.sqrt(Math.max(0, l - z * z)) * w.c - z * w.s < rad * 1.05;
  }
  discard(p: Mesh) {
    p.low?.dispose();
    p.flat?.dispose();
    p.dispose();
  }

  /** The first six tiles. A world gets them when you come close enough to see it. */
  _begin() {
    if (!this.roots.length)
      for (let f = 0; f < 6; f++) {
        const n = this._node(f, 0, 0, 0);
        this.roots.push(n);
        this._request(n);
      }
  }
  setActive(on: boolean) {
    this.active = on;
    if (on && this.name === 'Earth') this._begin();
    if (!on) {
      for (const n of this.live) {
        n.mesh?.setEnabled(false);
        n.props?.forEach((p) => {
          this.show(p, false);
        });
      }
      this.sky?.setEnabled(false);
    }
  }

  /** Gives a tile its shader. One that is still being made would leave a hole in the ground, so until then the tile wears the full one, or keeps what it has. Never starts another shader for that: the full one takes longest to build. */
  _dress(mesh: Mesh, want: ShaderMaterial) {
    if (!warm.has(want)) {
      const now = this.materials.find((m) => m === mesh.material);
      if (want.isReady(mesh)) warm.add(want);
      else if (warm.has(this.material)) want = this.material;
      else if (now && warm.has(now)) want = now;
      else want = this.materials.find((m) => warm.has(m)) ?? want;
    }
    if (mesh.material !== want) mesh.material = want;
  }
  _node(f: number, l: number, i: number, j: number): TileNode {
    return {
      f,
      l,
      i,
      j,
      size: (this.R * Math.PI) / 2 / 2 ** l,
      mesh: null,
      kids: null,
      props: null,
      solids: null,
      C: null,
      seen: 0,
    };
  }

  _request(n: TileNode) {
    n.pending = true;
    const cell = n.size / GRID,
      wait = this.elevation?.forNode(n.f, n.l, n.i, n.j, cell, n.l === this.terrain.propLevel);
    if (wait)
      wait.then(() => {
        if (n.dead) return;
        this._build(n);
      });
    else this._build(n);
  }
  _build(n: TileNode) {
    this.pool.run({ body: this.name, f: n.f, l: n.l, i: n.i, j: n.j }, (d) => {
      n.pending = false;
      if (n.dead) return;
      this._fill(n, d);
      this.live.add(n);
      if (n.dem && d.maps < (this.maps ?? 0)) this._again(n); // made just before a sharper map came
    });
  }
  _fill(n: TileNode, d: TileData) {
    const old = n.mesh && { mesh: n.mesh, props: n.props };
    n.props = null;
    n.pruned = undefined;
    n.dem = d.dem;
    const e = d.rad,
      m = solid('tile', this.scene, { pos: d.pos, nor: d.nor, col: d.col, idx: INDEX, box: [-e, -e, -e, e, e, e] });
    m.hasVertexAlpha = false;
    m.setVerticesData('dp', d.dp, false, 3);
    m.setVerticesData('hz0', d.hz0, false, 4);
    m.setVerticesData('hz1', d.hz1, false, 4);
    m.material = this.material;
    m.isPickable = false;
    m.setEnabled(false);
    m.alwaysSelectAsActiveMesh = true;
    m.doNotSyncBoundingInfo = true;
    m.geometry?.clearCachedData();
    m.flock = true;
    m.rad = d.rad;
    m.world = this; // culled in _walk, which is much cheaper
    n.mesh = m;
    n.C = new Vector3(...d.C);
    n.dir = n.C.normalizeToNew();
    n.rad = d.rad;
    n.hi = d.hi;
    n.solids = d.solids ?? null;
    n.invented = d.invented;
    const T = props(this.scene);
    if (d.props)
      n.props = (Object.entries(d.props) as [PropKind, Float32Array][]).map(([kind, buf]) => {
        const t = kind === 'rock' ? this._rock() : T[kind],
          p = new Mesh(kind, this.scene);
        t.data.applyToMesh(p);
        p.material = this.propMat ??= mat(this.scene, 'prop', '#ffffff', { spec: 0.03 });
        p.isPickable = false;
        p.receiveShadows = true;
        p.built = kind === 'house' || kind === 'tower';
        p.mats = buf;
        p.doNotSyncBoundingInfo = p.alwaysSelectAsActiveMesh = true;
        p.thinInstanceSetBuffer('matrix', buf, 16, true);
        p.setEnabled(false);
        return p;
      });
    if (old) {
      old.mesh.setEnabled(false);
      old.props?.forEach((p) => {
        this.show(p, false);
      });
      this.trash.push(old);
    }
  }

  /** The stones of this world, in its own colour. */
  _rock() {
    this.rockT ??= props(this.scene).rock(this.def.rock);
    return this.rockT;
  }

  _drop(n: TileNode) {
    if (n.kids) for (const k of n.kids) this._drop(k);
    n.kids = null;
    n.dead = true;
    this.live.delete(n);
    if (!n.mesh) return;
    n.mesh.setEnabled(false);
    n.props?.forEach((p) => {
      this.show(p, false);
    });
    this.trash.push(n);
  }

  /** Throwing away hundreds of tiles at once would stop the picture, so it is spread out. */
  _clean() {
    const t = performance.now();
    while (this.trash.length && performance.now() - t < 1.5) {
      const n = this.trash.pop();
      n?.mesh?.dispose();
      n?.props?.forEach((p) => {
        this.discard(p);
      });
    }
  }

  update(ctx: ViewContext) {
    this._clean();
    const cam = ctx.cam.subtract(this.pos),
      r = cam.length(),
      up = cam.scale(1 / r),
      h = r - this.R;
    this.camH = h;
    this.frame = (this.frame ?? 0) + 1;
    this.propTiles.length = 0;
    this.wanted = [];
    if (this.R / r < 0.0008) {
      if (!this.gone) {
        this.gone = true;
        this.sky?.setEnabled(false);
        this.roots.forEach((n) => {
          this._hide(n);
        });
      } else if (this.frame % 60 === 0)
        this.roots.forEach((n) => {
          this._hide(n);
        });
      return;
    }
    this.gone = false;
    this._begin();
    this.drawn ??= this._all();
    ctx = turned(this, ctx, this.drawn);
    {
      const c = ctx.cam.subtract(this.pos);
      cam.copyFrom(c);
      up.copyFrom(c).scaleInPlace(1 / r);
    }
    for (const m of this.materials) {
      setAir(m, this, up, h);
      m.setVector3('uCenter', this.pos.subtract(ctx.focus));
    }
    if (this.sky) {
      this.sky.setEnabled(true);
      this.sky.position = this.pos.subtract(ctx.focus);
      setAir(this.sky.material as ShaderMaterial, this, up, h);
    }
    this._storms(up);
    this.horizon = Math.acos(Math.min(1, this.R / Math.max(this.R + 2, r)));
    this.finest = 0;
    this.view = ctx.view;
    for (const n of this.roots) this._walk(n, cam, up, ctx.focus);
    this.wanted.sort((a, b) => a.pri - b.pri);
    for (const w of this.wanted) {
      if (!this.pool.free) break;
      for (const k of w.kids) if (!k.mesh && !k.pending) this._request(k);
    }
  }

  /** Dust on Mars, and the clouds of Venus that race round it. */
  _all(): ShaderMaterial[] {
    return this.sky ? [...this.materials, this.sky.material as ShaderMaterial] : this.materials;
  }
  _storms(up: Vector3) {
    if (this.name === 'Venus') {
      const a = venusTurn(clock.days),
        v = this.racing ?? new Vector2();
      this.racing = v;
      v.set(Math.cos(a), Math.sin(a));
      for (const m of this._all()) m.setVector2('uCloudTurn', v);
    }
    if (this.name === 'Titan') {
      // methane rain: less light, a brown veil, dark wet ground with puddles
      const now = World.titanRain === 1,
        l = this._all(),
        { rain, wet } = titanRain(clock.t, Math.asin(up.y) * 57.29578, Math.atan2(up.z, up.x) * 57.29578, now),
        k = rain * Math.min(1, Math.max(0, (30000 - this.camH) / 15000));
      // With "Storm now" the storm stands below you when you arrive, and stays there. It comes along only where you cannot see that: behind the horizon, or when you are down in the rain.
      if (!now) this.stormAt = null;
      else if (!this.stormAt || Vector3.Dot(this.stormAt, up) < (this.camH < 100000 ? 0.985 : 0.1))
        this.stormAt = up.clone();
      const at = now ? this.stormAt : null,
        c = at
          ? { wide: 600, k: 1, arrow: Math.abs(at.y) < 0.26 ? 1 : 0, look: 3, lat: 0, lon: 0 }
          : titanCloud(clock.t),
        key = `${rain.toFixed(2)},${wet.toFixed(2)},${k.toFixed(2)},${l.length},${c ? c.k.toFixed(2) + c.look : ''},${this.stormAt?.x}`;
      this.rain = rain;
      if (key === this.rainKey) return;
      this.rainKey = key;
      this.veil ??= Array.from({ length: 6 }, () => new Vector4());
      const [x, f, d, A, B, C] = this.veil,
        q = Math.PI / 180;
      x.set(-1, 0.75 * k, 0.32 * k, 0);
      f.set(0.05, 0.028, 0.009, 0);
      d.set(0, 0, 0, wet);
      if (!c) A.set(0, 0, 0, 0);
      else if (at) A.set(at.x, at.y, at.z, c.wide);
      else
        A.set(
          Math.cos(c.lat * q) * Math.cos(c.lon * q),
          Math.sin(c.lat * q),
          Math.cos(c.lat * q) * Math.sin(c.lon * q),
          c.wide,
        );
      B.set(c?.k ?? 0, c?.arrow ?? 0, c?.look ?? 0, 0);
      C.set(c ? 35 : -1, 0, 0, 0); // the tops of the clouds are some 35 km up
      for (const m of l) {
        m.setVector4('uWx', x);
        m.setVector4('uFog', f);
        m.setVector4('uDrift', d);
        m.setVector4('uStormA', A);
        m.setVector4('uStormB', B);
        m.setVector4('uCloud', C);
        this.pale ??= new Vector3(1, 0.88, 0.66);
        m.setVector3('uCloudTint', this.pale);
      }
    }
    if (this.name !== 'Mars') return;
    const l = this._all(),
      tau = dustTau(
        marsLs(clock.jd),
        Math.asin(up.y) * 57.29578,
        Math.atan2(up.z, up.x) * 57.29578,
        marsYear(clock.jd),
        World.marsDust === 1,
      ),
      a = this.def.atmo;
    this.dust = tau;
    if (!a?.ext) throw new Error('Mars has no dust in its air');
    const hz = tau / (a.ext[1] * a.HM); // times the haze that the numbers in bodies.js stand for
    if (Math.abs(hz / (this.hz ?? 1) - 1) < 0.01 && this.hzN === l.length) return;
    this.hz = hz;
    this.hzN = l.length;
    for (const m of l) {
      m.setFloat('uHz', hz);
      m.setVector3('uMie', new Vector3(...a.mie).scaleInPlace(hz));
      m.setVector3('uExt', new Vector3(...a.ext).scaleInPlace(hz));
    }
  }
  /** Switches a tile and all below it off. What is off already is only looked at now and then, to throw it away after a while. */
  _hide(n: TileNode) {
    if (n.hid && (!n.kids || (this.frame + n.i + n.j) & 15)) return;
    n.hid = true;
    n.mesh?.setEnabled(false);
    n.props?.forEach((p) => {
      this.show(p, false);
    });
    if (n.kids) {
      if (this.frame - n.seen > 240 && !this.hold) {
        for (const k of n.kids) this._drop(k);
        n.kids = null;
      } else for (const k of n.kids) this._hide(k);
    }
  }

  _walk(n: TileNode, cam: Vector3, up: Vector3, focus: Vector3) {
    if (!isBuilt(n)) return;
    n.hid = false;
    const dist = Vector3.Distance(cam, n.C),
      edge = Math.max(0, dist - n.rad);
    // Tiles beyond the horizon are skipped, allowing for mountains that rise above it.
    const ang = Math.acos(Math.min(1, Math.max(-1, Vector3.Dot(up, n.dir)))) - n.rad / this.R;
    const over = ang > this.horizon + Math.acos(this.R / (this.R + Math.max(10, n.hi)));
    const split = !over && n.l < this.terrain.maxLevel && edge < n.size * Q.split;
    let ready = false;
    if (split) {
      n.seen = this.frame;
      if (!n.kids) n.kids = [0, 1, 2, 3].map((k) => this._node(n.f, n.l + 1, n.i * 2 + (k & 1), n.j * 2 + (k >> 1)));
      ready = n.kids.every((k) => k.mesh);
      if (!ready) {
        this.wanted.push(Object.assign(n, { kids: n.kids, pri: edge / n.size + n.l * 0.02 }));
      }
    }
    if (n.props)
      for (const p of n.props) {
        const on = !!(
          !over &&
          (World.trees || p.built || p.name === 'rock') &&
          (edge < 60 || this.sees(n.C.subtract(cam), n.rad + 20)) &&
          edge < (p.built ? Q.props * 1.6 : Q.props) &&
          (!p.built || !this.city || this.city.failed)
        ); // invented houses only stand in when the real ones cannot load
        this.show(p, on, edge > Q.lod, on ? n.C.add(this.pos).subtractInPlace(focus) : null);
      }
    if (n.solids && edge < 60 && (World.trees || !this.city)) this.propTiles.push(n);
    if (ready && n.kids) {
      n.mesh.setEnabled(false);
      for (const k of n.kids) this._walk(k, cam, up, focus);
      return;
    }
    if (n.kids) {
      if (this.frame - n.seen > 240 && !this.hold) {
        for (const k of n.kids) this._drop(k);
        n.kids = null;
      } else for (const k of n.kids) this._hide(k);
    }
    // Skip tiles outside the cone the camera sees.
    const seen = !over && (edge <= 0 || this.sees(n.C.subtract(cam), n.rad));
    n.mesh.setEnabled(seen);
    if (seen) {
      this._dress(
        n.mesh,
        edge < 90
          ? this.material
          : edge < 950
            ? this.holes
              ? this.holesMaterial
              : this.farMaterial
            : edge < 9500
              ? this.midMaterial
              : this.highMaterial,
      ); // the farther, the lighter the shader
      n.mesh.near = edge;
      put(n.mesh, n.C.add(this.pos).subtractInPlace(focus));
    }
    if (!over && edge <= 0) this.finest = Math.max(this.finest, n.l);
  }
}
