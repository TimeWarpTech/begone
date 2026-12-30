// Real broadleaf trees in towns, in place of the simple round ones. The simple ones say where they stand (planet.ts), this draws them.
import { AssetCache } from '#core/assets.ts';
import { type Mesh, type Scene, type Texture, Vector3 } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import type { Triple } from '#core/types.ts';
import { Crowd, loadParts } from './gltf.ts';
import type { Impostors } from './impostor.ts';
import { fadeMaterial } from './impostor.ts';
import { detail, joined, type ModelData, shaded } from './modelData.ts';
import { mat } from './models.ts';
import { greenOf, placeTree } from './treePlace.ts';

type TreeModel = { bark: Crowd; leaf: Crowd; picture: ModelData; textures: Texture[] };

const MOST = 3000,
  CUT = 0.38,
  /** The bark in the pictures of far trees: the mean colour of its texture. */
  BARK: Triple = [0.36, 0.31, 0.26],
  ASK = 130;

export class RealTrees {
  /** Only in towns. Set by the game. */
  town = false;
  pictures?: Impostors;
  private readonly scene: Scene;
  private readonly models: AssetCache<TreeModel>;
  private readonly here = new Set<TreeModel>();
  /** The groups of simple trees to be seen in this frame and where they are, counted from the focus. */
  private readonly now = new Map<Mesh, Vector3>();
  /** The groups drawn here, and those that stay simple because they are too far or too many. */
  private drawn = new Set<Mesh>();
  private refused = new Set<Mesh>();
  private on = false;
  private flat?: Mesh;
  private flatAt = new Float32Array(MOST * 16);
  private flatTint = new Float32Array(MOST * 4);
  private picture?: ModelData;
  /** Where the camera and the focus were when the places were given out, from the centre of the Earth. */
  private eye = new Vector3(1e12, 0, 0);
  private base = new Vector3();
  private age = 0;
  /** The models in use, and whether you are close enough for the full one. */
  private plain?: TreeModel;
  private full?: TreeModel;
  private close = false;
  private frame = 0;
  constructor(scene: Scene) {
    this.scene = scene;
    this.models = new AssetCache<TreeModel>({
      load: (name) => this.make(name),
      free: (m) => {
        for (const c of [m.bark, m.leaf]) {
          c.mesh.material?.dispose(false, true);
          c.dispose();
        }
        this.here.delete(m);
        if (this.pictures?.forget('tree')) {
          this.flat?.dispose();
          this.flat = undefined;
        }
      },
    });
  }
  private async make(name: string): Promise<TreeModel> {
    const parts = await loadParts(this.scene, `/models/${name}.glb`),
      full = name === 'tree',
      crowd = (leaf: boolean) => {
        const p = parts.find((q) => q.material.includes('leaves') === leaf);
        if (!p?.texture) throw new Error(`${name} has no ${leaf ? 'leaves' : 'bark'}`);
        // Bark and leaves have the same settings, so one shader program does for all.
        const m = mat(this.scene, leaf ? 'leaf' : 'bark', '#ffffff', { spec: 0.03 });
        fadeMaterial(m);
        p.texture.hasAlpha = true; // switches the cut-out on. A transparencyMode must not be set: it would test the alpha of the material instead
        m.diffuseTexture = p.texture;
        m.alphaCutOff = CUT;
        m.backFaceCulling = !leaf;
        const c = new Crowd(this.scene, 'tree', p.data, m, full ? 32 : 400);
        c.mesh.receiveShadows = true;
        return { c, data: p.data, texture: p.texture };
      },
      bark = crowd(false),
      leaf = crowd(true),
      tree = {
        bark: bark.c,
        leaf: leaf.c,
        textures: [bark.texture, leaf.texture],
        // In the picture an alpha of 0 says: no texture here.
        picture: joined([shaded(bark.data, BARK, 0), leaf.data]),
      };
    this.here.add(tree);
    return tree;
  }
  /** A group of simple trees is about to be shown at `at`. True if it is drawn here instead. */
  take(p: Mesh, at: Vector3) {
    if (!this.town || !this.pictures) return false;
    this.now.set(p, at.clone());
    return this.on && !this.refused.has(p);
  }
  private hide() {
    for (const m of this.here) for (const c of [m.bark, m.leaf]) c.hide();
    this.flat?.setEnabled(false);
    this.drawn.clear();
    this.refused.clear();
    this.on = false;
  }
  /** Call it when all groups of this frame are known. `centre` is the centre of the Earth, counted from the focus. */
  update(dt: number, centre: Vector3) {
    if (++this.frame % 120 === 0) this.models.sweep();
    if (!this.now.size) {
      if (this.on) this.hide();
      return;
    }
    this.age += dt;
    const eye = (this.scene.activeCamera?.position ?? Vector3.Zero()).subtract(centre),
      moved = Vector3.Distance(eye, this.eye);
    let fresh = this.on ? moved > 4 || this.age > 3 || (this.age > 0.5 && moved > 0.5) : this.frame % 6 === 0;
    if (this.on && !fresh) for (const p of this.now.keys()) fresh ||= !this.drawn.has(p) && !this.refused.has(p);
    // Asking for them every frame keeps them here, and tells when one has just arrived.
    if (this.on && this.models.use('tree-mid') !== this.plain) fresh = true;
    if (this.on && this.close && this.models.use('tree') !== this.full) fresh = true;
    if (fresh) {
      this.eye = eye;
      this.age = 0;
      this.base = centre.clone();
      this.share();
    }
    const move = centre.subtract(this.base);
    for (const m of this.here) m.bark.mesh.position = m.leaf.mesh.position = move;
    if (this.flat) this.flat.position = move;
    this.now.clear();
  }
  /** Gives every tree its shape: full, simple or a picture. */
  private share() {
    const e = this.scene.activeCamera?.position ?? Vector3.Zero(),
      to = new Array<number>(16).fill(0),
      far = Q.lite ? 150 : Q.big ? 420 : 280,
      groups = [...this.now].map(([p, at]) => {
        const m = p.mats ?? new Float32Array(),
          list: number[] = [],
          d: number[] = [];
        let first = 1e9;
        for (let i = 0; i < m.length; i += 16)
          if (placeTree(m, i, at, to)) {
            list.push(...to);
            const l = Math.hypot(to[12] - e.x, to[13] - e.y, to[14] - e.z);
            d.push(l);
            first = Math.min(first, l);
          }
        return { p, list, d, first, m };
      });
    groups.sort((a, b) => a.first - b.first);
    this.drawn = new Set();
    this.refused = new Set();
    let n = 0;
    const mine = groups.filter((g) => {
      const ok = g.first < far && n + g.d.length <= MOST;
      if (ok) n += g.d.length;
      (ok ? this.drawn : this.refused).add(g.p);
      return ok;
    });
    const first = groups[0]?.first ?? 1e9,
      plain = first < (this.on ? far : ASK) ? this.models.use('tree-mid') : undefined,
      reach = {
        near: Q.lite ? 12 : 26,
        full: Q.lite ? 2 : Q.big ? 12 : 7,
        far: Q.lite ? 36 : Q.big ? 90 : 65,
        plain: Q.lite ? 30 : Q.big ? 220 : 120,
      };
    this.close = !!plain && first < reach.near + 20;
    const full = this.close ? this.models.use('tree') : undefined;
    this.plain = plain;
    this.full = full;
    for (const m of this.here)
      for (const c of [m.bark, m.leaf]) {
        c.clear();
        if (m !== plain && m !== full) c.hide();
      }
    const P = this.pictures;
    if (!plain || !P) {
      this.hide();
      return;
    }
    this.picture ??= plain.picture;
    if (!P.templates.has('tree'))
      P.template('tree', this.picture, { cell: 96, cloth: { texture: plain.textures[1], cut: CUT } });
    this.flat ??= P.layer('tree', { matrices: this.flatAt, tints: this.flatTint, near: reach.far });
    const d = mine.flatMap((g) => g.d),
      M = new Float32Array(d.length * 16),
      tints: Triple[] = [];
    let k = 0;
    for (const g of mine) {
      M.set(g.list, k);
      k += g.list.length;
      for (let i = 0; i < g.m.length; i += 16)
        if (g.m[i] || g.m[i + 1] || g.m[i + 2]) tints.push(greenOf(g.m[i + 12], g.m[i + 14]));
    }
    // The full tree joins in once its textures are here; its shader is the same as the simple one's.
    const l = detail(d, full?.textures.every((t) => t.isReady()) ? reach : { ...reach, full: 0 }),
      add = (m: TreeModel, i: number) => {
        m.bark.add(M, i);
        m.leaf.add(M, i, tints[i]);
      };
    if (full) for (const i of l.full) add(full, i);
    for (const i of l.plain) add(plain, i);
    l.flat.forEach((i, j) => {
      this.flatAt.set(M.subarray(i * 16, i * 16 + 16), j * 16);
      this.flatTint.set([...tints[i], 1], j * 4);
    });
    plain.bark.mesh.impostorNear = plain.leaf.mesh.impostorNear = this.flat.impostorNear = l.swap;
    if (!this.on) {
      for (const c of [plain.bark, plain.leaf]) c.commit(false);
      this.on = P.ready('tree') && (!l.plain.length || (plain.bark.ready && plain.leaf.ready));
    }
    for (const m of full ? [full, plain] : [plain]) for (const c of [m.bark, m.leaf]) c.commit(this.on);
    P.commit(this.flat, this.on ? l.flat.length : 0);
  }
  /** What throws a shadow. */
  get casters() {
    return [...this.here].flatMap((m) => [m.bark.mesh, m.leaf.mesh]).filter((m) => m.isEnabled());
  }
}
