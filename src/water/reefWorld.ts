// The sea floor near you as real things in the world: sand, rock, corals and weed on the real depth, in the same scene as the coast, the cars and you.
// From above it shows through the water of nearSea.ts, under water it is what is around you. Pieces are made by reefWorker.ts and let go when you leave.
import { asker } from '#core/ask.ts';
import {
  BoundingInfo,
  type Mesh,
  Quaternion,
  type Scene,
  type ShaderMaterial,
  TransformNode,
  Vector3,
} from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { toTriple } from '#core/triple.ts';
import { makeReef } from '#underwater/reef.ts';
import type { FloorHeight, Reef } from '#underwater/types.ts';
import { shader } from '#world/shaders.ts';
import { packShakes } from './bentView.ts';
import { packRipples } from './causticNet.ts';
import { tangentFrame } from './meshes.ts';
import type { NearSea } from './nearSea.ts';
import {
  bilinear,
  COARSE,
  DEEPEST,
  FINE,
  footing,
  GRID,
  gridOf,
  type MadePiece,
  type Patch,
  partsOf,
  patchOf,
  piecesNear,
  reachFor,
  reachOf,
  sunkBeach,
} from './reefPlan.ts';
import { ReefPlants } from './reefPlants.ts';
import './reefShaders.ts';
import type { ReefAnswer, ReefQuestion } from './reefWorker.ts';
import { copiesOf, deepSheet, seaMesh } from './seaMesh.ts';
import type { Frame, SeaWorld } from './types.ts';
import { VIEW_UNIFORMS, type WaterView } from './waterView.ts';

/** mesh: null where there is nothing to see (land, or too deep). heights: what it was made from, to notice a better map. */
type Held = { mesh: Mesh | null; made: MadePiece | null; heights: Float32Array; x: number; z: number; size: number };
type Spot = { key: string; x: number; z: number; size: number };
type PatchFrame = Frame & { patch: Patch };
const DEG = 180 / Math.PI,
  /** Half and whole width of the deep sheet, m. */
  SHEET = 640,
  xyz = (v: Vector3) => toTriple(v.asArray());

/** The material of what is drawn in many copies: plants, or with a define other things. */
export const reefMaterial = (scene: Scene, kind?: 'FISH' | 'JELLY') =>
  shader(scene, 'reef', VIEW_UNIFORMS, [], {
    attributes: ['position', 'normal', 'flex', 'along', 'idata'],
    defines: ['#define COPY', ...(kind ? [`#define ${kind}`] : [])],
    ...(kind === 'JELLY' ? { blend: 'pre' as const } : {}),
  });

export class ReefWorld {
  /** Switched off by hand. */
  off = false;
  /** The floor is drawn. */
  on = false;
  /** Radius round the eye in which the floor is complete, m. */
  reach = 0;
  /** The eye: its place in the patch, and its height over the middle sea level, m. */
  eye = { x: 0, y: 0, z: 0 };
  /** Everything in the water hangs here: x east, y up from the middle sea level, z north. */
  readonly root: TransformNode;
  /** For the floor, and for what is drawn in many copies. */
  readonly rock: ShaderMaterial;
  readonly copies: ShaderMaterial;
  private readonly scene: Scene;
  private readonly home: SeaWorld;
  private readonly near: NearSea;
  private readonly view: WaterView;
  private readonly sheet: Mesh;
  private readonly plants = new ReefPlants();
  private ask: ((q: ReefQuestion) => Promise<ReefAnswer>)[] = [];
  private busy = 0;
  private turn = 0;
  private at: PatchFrame | null = null;
  private held = new Map<string, Held>();
  private stale = new Set<string>();
  private asked = new Set<string>();
  private heights = new Map<number, number | null>();
  private bed: Frame | null = null;
  private reef: Reef | null = null;
  private built = false;
  /** Goes up with every piece that comes. */
  private version = 0;
  constructor(scene: Scene, home: SeaWorld, near: NearSea, view: WaterView) {
    this.scene = scene;
    this.home = home;
    this.near = near;
    this.view = view;
    this.root = new TransformNode('reef', scene);
    this.rock = shader(scene, 'reef', VIEW_UNIFORMS, [], { attributes: ['position', 'normal', 'color'] });
    this.copies = reefMaterial(scene);
    this.sheet = seaMesh(scene, 'deep', deepSheet(SHEET, 48), this.rock, this.root);
    this.sheet.alwaysSelectAsActiveMesh = true;
    this.root.setEnabled(false);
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
  /** The rock and the sand by numbers. */
  solid() {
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
    this.plants.clear();
    this.asked.clear();
    this.heights.clear();
    this.reef = null;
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
      this.plants.add(shapes ?? {}, (name, g) => copiesOf(this.scene, `reef ${name}`, g, this.copies, this.root));
    }, console.error);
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
          mesh = seaMesh(this.scene, 'reef', made, this.rock, this.root);
          // The bent view lifts things: room for that, or they would vanish at the edge of the picture.
          const b = mesh.getBoundingInfo();
          mesh.setBoundingInfo(new BoundingInfo(b.minimum, b.maximum.add(new Vector3(0, 12, 0))));
          mesh.doNotSyncBoundingInfo = false;
        }
        this.held.set(s.key, { mesh, made, heights: g.heights, x, z, size });
        this.version++;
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
  private stream(ex: number, ez: number, height: number) {
    const { far, fine: close } = reachFor(height, Q.big),
      coarse = piecesNear(ex, ez, COARSE, far),
      split = coarse.filter((p) => p.d < close),
      fine = piecesNear(ex, ez, FINE, close + FINE).filter((p) =>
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
      if (Math.hypot((p.x + 0.5) * p.size - ex, (p.z + 0.5) * p.size - ez) > far + COARSE * 1.5) this.drop(k);
    // A wide piece gives way when its four fine ones are there.
    const shown = new Set<string>();
    for (const c of coarse) {
      const parts = partsOf(c.x, c.z);
      if (c.d < close + 8 && parts.every((q) => this.held.has(q.key))) for (const q of parts) shown.add(q.key);
      else shown.add(c.key);
    }
    for (const [k, p] of this.held) p.mesh?.setEnabled(shown.has(k));
    this.built ||= this.rock.isReady(this.sheet, false);
    const pieces = [...shown].map((k) => this.held.get(k)?.made?.plants ?? {});
    this.plants.update(`${this.version}|${[...shown].join()}`, pieces, ex, ez);
    return this.built ? reachOf(coarse, (k) => this.held.has(k), far) : 0;
  }

  /** Once a frame, after nearSea. cam, focus: in the game's space. The light and the liquid are already in the view. */
  update(dt: number, cam: Vector3, focus: Vector3) {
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
      tide = this.home.terrain.tide.now,
      reach = this.stream(ex, ez, l - R - tide),
      view = this.view;
    this.eye = { x: ex, y: l - R, z: ez };
    this.reach = Math.min(reach, this.reach + dt * 60);
    this.on = true;
    this.root.setEnabled(true);
    this.near.see(view.under ? 0 : this.reach);
    const base = F.d.scale(R).addInPlace(this.home.pos).subtractInPlace(focus);
    this.root.position.copyFrom(base);
    this.sheet.position.set(
      Math.round(ex / 16) * 16,
      -DEEPEST - 3 - (ex * ex + ez * ez) / (2 * R),
      Math.round(ez / 16) * 16,
    );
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
      view.shakes,
    );
    packRipples(this.near.time, 1, view.ripples);
    view.swell = this.near.state.height;
    view.up = xyz(d);
    view.top = xyz(
      d
        .scale(R + tide)
        .addInPlace(this.home.pos)
        .subtractInPlace(focus),
    );
    view.east = xyz(F.e);
    view.north = xyz(F.n);
    view.shift = [-Vector3.Dot(base, F.e), 0, -Vector3.Dot(base, F.n)];
    view.bind(this.rock);
    view.bind(this.copies);
  }
}
