// The sea floor near you as real things in the world: sand, rock, corals and weed on the real depth, in the same scene as the coast, the cars and you.
// From above it shows through the water of nearSea.ts, under water it is what is around you. Pieces are made by reefWorker.ts and let go when you leave.
import { asker } from '#core/ask.ts';
import {
  BoundingInfo,
  Mesh,
  Quaternion,
  type Scene,
  type ShaderMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { makeReef } from '#underwater/reef.ts';
import type { Array4Sink, FloorHeight, Reef, ShapeGeometry } from '#underwater/types.ts';
import { shader } from '#world/shaders.ts';
import { tangentFrame } from './meshes.ts';
import type { NearSea } from './nearSea.ts';
import { BOTH } from './ocean.ts';
import {
  bilinear,
  COARSE,
  DEEPEST,
  FAR,
  FINE,
  footing,
  GRID,
  gridOf,
  kindOf,
  type MadePiece,
  NEAR,
  type Patch,
  packShakes,
  partsOf,
  patchOf,
  piecesNear,
  reachOf,
  SHAKES,
  shrink,
  sunkBeach,
} from './reefPlan.ts';
import './reefShaders.ts';
import type { ReefAnswer, ReefQuestion } from './reefWorker.ts';
import type { Frame, SeaWorld } from './types.ts';
import { waterOptics } from './water.ts';

/** mesh: null where there is nothing to see (land, or too deep). heights: what it was made from, to notice a better map. */
type Held = { mesh: Mesh | null; made: MadePiece | null; heights: Float32Array; x: number; z: number; size: number };
type Spot = { key: string; x: number; z: number; size: number };
type PatchFrame = Frame & { patch: Patch };
/** sun: towards it. sunlight, sky: light that falls on the sea, as the ground is lit. */
export type ReefEnv = { sun: Vector3; sunlight: Vector3; sky: Vector3 };

const UNIFORMS = [
    'uUp uTop uPx uPz uWet uShake uShift uSunC uSkyC uK uVeil uVeilDeep',
    'uSunL uLampP uLampD uDeep uLampOn uSunD',
  ].flatMap((l) => l.split(' ')),
  DEG = 180 / Math.PI;

export class ReefWorld {
  /** Switched off by hand. */
  off = false;
  /** The floor is drawn. */
  on = false;
  /** Radius round the eye in which the floor is complete, m. */
  reach = 0;
  readonly materials: ShaderMaterial[];
  private readonly scene: Scene;
  private readonly home: SeaWorld;
  private readonly near: NearSea;
  private readonly root: TransformNode;
  private ask: ((q: ReefQuestion) => Promise<ReefAnswer>)[] = [];
  private busy = 0;
  private turn = 0;
  private at: PatchFrame | null = null;
  private held = new Map<string, Held>();
  private stale = new Set<string>();
  private asked = new Set<string>();
  private plants = new Map<string, Mesh>();
  private heights = new Map<number, number | null>();
  private bed: Frame | null = null;
  private reef: Reef | null = null;
  private built = false;
  private shown = '';
  private waiting = new Set<string>();
  private shakes = new Float32Array(SHAKES * 4);
  constructor(scene: Scene, home: SeaWorld, near: NearSea) {
    this.scene = scene;
    this.home = home;
    this.near = near;
    this.root = new TransformNode('reef', scene);
    const make = (attributes: string[], defines: string[]) => {
      const m = shader(scene, 'reef', UNIFORMS, [], { attributes, defines }),
        o = waterOptics(0.2); // clear coastal water: on a white floor the eye loses the last of it at about 25 m
      m.setVector3('uK', Vector3.FromArray(o.K));
      m.setVector3('uVeil', new Vector3(0.014, 0.085, 0.112));
      m.setVector3('uVeilDeep', new Vector3(0.006, 0.045, 0.082));
      m.setFloat('uLampOn', 0);
      for (const n of ['uSunL', 'uLampP', 'uLampD']) m.setVector3(n, Vector3.Zero());
      m.setFloat('uDeep', 0);
      return m;
    };
    this.materials = [
      make(['position', 'normal', 'color'], []),
      make(['position', 'normal', 'flex', 'along', 'idata'], ['#define PLANT']),
    ];
  }

  // ---------- the floor by numbers ----------
  /** Height over the middle sea level at a grid place of the patch, or null where the bed is not known. */
  private height(i: number, j: number) {
    const k = i * 100000 + j;
    let h = this.heights.get(k);
    if (h === undefined) {
      const F = this.at;
      h = F
        ? this.near.heightAt(
            F.d
              .scale(this.home.R)
              .addInPlace(F.e.scale(i * GRID))
              .addInPlace(F.n.scale(j * GRID))
              .normalize(),
          )
        : null;
      this.heights.set(k, h);
    }
    return h;
  }
  private readonly floor: FloorHeight = bilinear((i, j) => sunkBeach(this.height(i, j) ?? 0));
  private place(d: Vector3) {
    const F = this.at;
    if (!F) return null;
    const l = this.home.R / Vector3.Dot(d, F.d),
      x = Vector3.Dot(d, F.e) * l,
      z = Vector3.Dot(d, F.n) * l;
    if (l < 0 || this.height(Math.floor(x / GRID), Math.floor(z / GRID)) === null) return null;
    return { x, z };
  }
  private solid() {
    this.reef ??= makeReef(this.at?.patch.seed, { floor: this.floor });
    return this.reef;
  }
  /** Height of the sand below a direction, m over the middle sea level, or null where the reef is not drawn. */
  sandAt(d: Vector3) {
    const p = this.on ? this.place(d) : null;
    return p && this.solid().sandY(p.x, p.z);
  }
  /** What someone with the feet `from` metres over the middle sea level stands on in the water: sand or the top of a rock. */
  standAt(d: Vector3, from: number) {
    const p = this.on ? this.place(d) : null;
    return p && footing(this.solid().column(p.x, p.z), from, -DEEPEST - 20);
  }

  // ---------- pieces ----------
  private drop(k: string) {
    this.held.get(k)?.mesh?.dispose();
    this.held.delete(k);
    this.stale.delete(k);
  }
  private clear() {
    for (const k of [...this.held.keys()]) this.drop(k);
    for (const m of this.plants.values()) m.setEnabled(false);
    this.waiting.clear();
    this.asked.clear();
    this.heights.clear();
    this.reef = null;
    this.shown = '';
    this.at = null;
    this.on = false;
    this.reach = 0;
  }
  private enter(patch: Patch) {
    this.clear();
    const a = patch.lon / DEG,
      b = patch.lat / DEG,
      d = new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)),
      { e, n } = tangentFrame(d);
    this.at = { d, e, n, patch };
    this.root.rotationQuaternion ??= new Quaternion();
    Quaternion.RotationQuaternionFromAxisToRef(e, d, n, this.root.rotationQuaternion);
  }
  private sample(s: Spot) {
    const g = gridOf(s.x, s.z, s.size),
      heights = new Float32Array(g.n * g.n);
    for (let j = 0; j < g.n; j++)
      for (let i = 0; i < g.n; i++) {
        const h = this.height(g.i0 + i, g.j0 + j);
        if (h === null) return null;
        heights[j * g.n + i] = h;
      }
    return { ...g, heights };
  }
  private start() {
    const n = (navigator.hardwareConcurrency || 4) >= 6 ? 2 : 1;
    this.ask = Array.from({ length: n }, () =>
      asker<ReefQuestion, ReefAnswer>(new Worker(new URL('./reefWorker.ts', import.meta.url), { type: 'module' })),
    );
    this.ask[0]({}).then(({ shapes }) => {
      for (const [k, g] of Object.entries(shapes ?? {})) this.plants.set(k, this.plant(k, g));
      this.shown = '';
    }, console.error);
  }
  private plant(name: string, g: ShapeGeometry) {
    const m = this.mesh(`reef ${name}`, g, this.materials[1]);
    m.setVerticesData('flex', g.flex, false, 1);
    m.setVerticesData('along', g.along, false, 1);
    m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
    m.setEnabled(false);
    return m;
  }
  private mesh(
    name: string,
    g: { positions: Float32Array; normals: Float32Array; indices: Uint32Array; colors?: Float32Array },
    material: ShaderMaterial,
  ) {
    const m = new Mesh(name, this.scene),
      v = new VertexData();
    v.positions = g.positions;
    v.normals = g.normals;
    v.indices = g.indices;
    if (g.colors) v.colors = g.colors;
    v.applyToMesh(m);
    m.material = material;
    m.parent = this.root;
    m.isPickable = false;
    m.layerMask = BOTH;
    return m;
  }
  /** Orders one piece. True if that was possible. */
  private order(s: Spot) {
    const F = this.at,
      g = this.sample(s);
    if (!F || !g) return false;
    let top = -1e9,
      low = 1e9;
    for (const h of g.heights) {
      top = Math.max(top, h);
      low = Math.min(low, h);
    }
    const { x, z, size } = s;
    if (top < -DEEPEST || low > -0.3) {
      this.drop(s.key);
      this.held.set(s.key, { mesh: null, made: null, heights: g.heights, x, z, size });
      return true;
    }
    this.busy++;
    this.asked.add(s.key);
    const piece = { ...g, ...s, R: this.home.R, seed: F.patch.seed, heights: g.heights.slice() };
    this.ask[this.turn++ % this.ask.length]({ piece }).then(
      ({ made }) => {
        this.busy--;
        if (this.at !== F || !made) return;
        this.asked.delete(s.key);
        this.drop(s.key);
        let mesh: Mesh | null = null;
        if (made.indices.length) {
          mesh = this.mesh('reef', made, this.materials[0]);
          // The bent view lifts things: room for that, or they would vanish at the edge of the picture.
          const b = mesh.getBoundingInfo();
          mesh.setBoundingInfo(new BoundingInfo(b.minimum, b.maximum.add(new Vector3(0, 12, 0))));
          mesh.doNotSyncBoundingInfo = false;
        }
        this.held.set(s.key, { mesh, made, heights: g.heights, x, z, size });
        this.shown = '';
      },
      (e) => {
        this.busy--;
        console.error('reef', e);
      },
    );
    return true;
  }
  /** Better heights came, or the tide moved the invented beach: pieces that no longer fit are made again, the old ones stay until then. */
  private recheck() {
    this.heights.clear();
    this.reef = null;
    for (const [k, p] of this.held) {
      const g = this.sample({ key: k, ...p });
      if (g?.heights.some((h, i) => Math.abs(h - p.heights[i]) > 0.4 && h > -DEEPEST - 5)) this.stale.add(k);
    }
  }
  private stream(ex: number, ez: number) {
    const coarse = piecesNear(ex, ez, COARSE, FAR),
      split = coarse.filter((p) => p.d < NEAR),
      fine = piecesNear(ex, ez, FINE, NEAR + FINE).filter((p) =>
        split.some((c) => c.x === Math.floor(p.x / 2) && c.z === Math.floor(p.z / 2)),
      );
    // Wide pieces first where nothing is, then the fine ones near you.
    const wish = [...coarse.filter((p) => p.d < 1), ...fine.slice(0, 4), ...coarse, ...fine],
      most = this.ask.length * 2;
    for (const p of wish) {
      if (this.busy >= most) break;
      if ((!this.held.has(p.key) || this.stale.has(p.key)) && !this.asked.has(p.key) && !this.order(p)) break;
    }
    for (const [k, p] of this.held)
      if (Math.hypot((p.x + 0.5) * p.size - ex, (p.z + 0.5) * p.size - ez) > FAR + COARSE * 1.5) this.drop(k);
    // A wide piece gives way when its four fine ones are there.
    const shown = new Set<string>();
    for (const c of coarse) {
      const parts = partsOf(c.x, c.z);
      if (c.d < NEAR + 8 && parts.every((q) => this.held.has(q.key))) for (const q of parts) shown.add(q.key);
      else shown.add(c.key);
    }
    for (const [k, p] of this.held) p.mesh?.setEnabled(shown.has(k));
    const first = this.materials[0],
      any = [...this.held.values()].find((p) => p.mesh)?.mesh;
    this.built ||= !!any && first.isReady(any, false);
    const reach = this.built || !any ? reachOf(coarse, (k) => this.held.has(k)) : 0;
    this.grow([...shown], ex, ez);
    return reach;
  }
  /** Puts the plants of the pieces in sight in their places, a few kinds each frame. */
  private grow(keys: string[], ex: number, ez: number) {
    const state = `${keys.join()}|${Math.round(ex / 2)},${Math.round(ez / 2)}|${Q.name}`;
    if (state !== this.shown && this.plants.size) {
      this.shown = state;
      for (const name of this.plants.keys()) this.waiting.add(name);
    }
    let room = 4;
    const more = Q.name === 'ultra' ? 1.25 : Q.big ? 1 : 0.8;
    for (const name of this.waiting) {
      if (!room--) break;
      this.waiting.delete(name);
      const mesh = this.plants.get(name),
        lists = keys.flatMap((k) => this.held.get(k)?.made?.plants[name] ?? []),
        most = lists.reduce((n, p) => n + p.m.length / 16, 0),
        far = kindOf(name).far * more,
        M = new Float32Array(most * 16),
        D = new Float32Array(most * 4);
      let n = 0;
      for (const p of lists)
        for (let i = 0; i < p.m.length; i += 16) {
          const s = shrink(Math.hypot(p.m[i + 12] - ex, p.m[i + 14] - ez), far);
          if (s <= 0) continue;
          for (let q = 0; q < 16; q++) M[n * 16 + q] = q < 12 ? p.m[i + q] * s : p.m[i + q];
          for (let q = 0; q < 4; q++) D[n * 4 + q] = p.d[i / 4 + q];
          n++;
        }
      mesh?.setEnabled(n > 0);
      if (!n) continue;
      mesh?.thinInstanceSetBuffer('matrix', M.slice(0, n * 16), 16, false);
      mesh?.thinInstanceSetBuffer('idata', D.slice(0, n * 4), 4, false);
    }
  }

  /** Once a frame, after nearSea. cam, focus: in the game's space. under: the eye is in the water. */
  update(dt: number, cam: Vector3, focus: Vector3, under: boolean, env: ReefEnv) {
    const R = this.home.R,
      v = cam.subtract(this.home.pos),
      l = v.length(),
      d = v.scale(1 / l),
      bed = this.near.frame;
    if (this.off || Q.lite || !this.near.bed || !bed) {
      if (this.at && (Q.lite || l - R > 600)) this.clear();
      this.on = false;
      this.root.setEnabled(false);
      this.near.see(0);
      return;
    }
    if (!this.ask.length) this.start();
    const patch = patchOf(Math.atan2(d.z, d.x) * DEG, Math.asin(d.y) * DEG);
    if (this.at?.patch.key !== patch.key) this.enter(patch);
    const F = this.at;
    if (!F) return;
    if (this.bed !== bed) {
      this.bed = bed;
      this.recheck();
    }
    const s = R / Vector3.Dot(d, F.d),
      ex = Vector3.Dot(d, F.e) * s,
      ez = Vector3.Dot(d, F.n) * s,
      reach = this.stream(ex, ez);
    this.reach = Math.min(reach, this.reach + dt * 60);
    this.on = true;
    this.root.setEnabled(true);
    this.near.see(under ? 0 : this.reach);
    const base = F.d.scale(R).addInPlace(this.home.pos).subtractInPlace(focus);
    this.root.position.copyFrom(base);
    // the waves that shake the view, from the frame of the near sea into that of the patch
    const N = bed,
      o = N.d.subtract(F.d).scaleInPlace(R),
      sea = this.near.waves;
    packShakes(
      sea.waves,
      this.near.time,
      (x, z) => [
        x * Vector3.Dot(N.e, F.e) + z * Vector3.Dot(N.n, F.e),
        x * Vector3.Dot(N.e, F.n) + z * Vector3.Dot(N.n, F.n),
      ],
      Vector3.Dot(o, F.e) - sea.origin[0],
      Vector3.Dot(o, F.n) - sea.origin[1],
      this.shakes,
    );
    const top = d
        .scale(R + this.home.terrain.tide.now)
        .addInPlace(this.home.pos)
        .subtractInPlace(focus),
      shift = new Vector3(-Vector3.Dot(base, F.e), 0, -Vector3.Dot(base, F.n));
    for (const m of this.materials) {
      const arrays: Array4Sink = m;
      arrays.setArray4('uShake', this.shakes);
      m.setVector3('uUp', d);
      m.setVector3('uTop', top);
      m.setVector3('uPx', F.e);
      m.setVector3('uPz', F.n);
      m.setVector3('uShift', shift);
      m.setVector3('uSunD', env.sun);
      m.setVector3('uSunC', env.sunlight);
      m.setVector3('uSkyC', env.sky);
      m.setFloat('uWet', under ? 1 : 0);
    }
  }
}
