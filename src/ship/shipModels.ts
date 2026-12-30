// The other ships of the hangar, built in code, and the switch between them. All are designs of this game. Metres, +Z is the nose, +Y up.
// Comet is the ship the game had before the Atlas, 2.1 times as large so that its feet reach the ground at the same height.
import {
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  type StandardMaterial,
  type Texture,
  TransformNode,
  Vector3,
  VertexData,
} from '../core/babylon.ts';
import { lerp } from '../flight/math.ts';
import { mat } from '../world/models.js';
import { buildEngine } from './engines.ts';
import { gridMesh, liftJets, mergeParts, panelTexture } from './mesh.ts';
import { plumeLight } from './plume.ts';
import { plumeHandle } from './shipHull.ts';
import { at, DIM, grid } from './shipLayout.ts';
import { buildShipReal } from './shipReal.ts';
import type { EngineHandle, Flame, GridData, ShipModel, Vec3 } from './types.ts';

const PI = Math.PI,
  V = (p: Vec3) => new Vector3(...p),
  G = DIM.gear;

/** Collects parts by material and joins them, so that a ship is a handful of meshes. */
class Yard {
  scene: Scene;
  root: TransformNode;
  gear: TransformNode;
  bins: Map<TransformNode, Map<StandardMaterial, Mesh[]>>;
  flames: Flame[];
  engines: EngineHandle[];
  hull: StandardMaterial;
  dark: StandardMaterial;
  trim: StandardMaterial;
  steel: StandardMaterial;
  glass: StandardMaterial;
  tyre: StandardMaterial;
  constructor(scene: Scene, name: string) {
    this.scene = scene;
    this.root = new TransformNode(name, scene);
    this.gear = new TransformNode('gear', scene);
    this.gear.parent = this.root;
    this.bins = new Map([
      [this.root, new Map()],
      [this.gear, new Map()],
    ]);
    this.flames = [];
    this.engines = [];
    const panels = (step: number, seam: number, spread: number) => panelTexture(scene, step, seam, spread);
    const skin = panels(64, 0.7, 0.1),
      M = (n: string, c: string, o: { spec?: number; power?: number }, tex?: Texture) => {
        const m = mat(scene, n, c, o);
        if (tex) m.diffuseTexture = tex;
        return m;
      };
    // The names are those the paints of the hangar look for.
    this.hull = M('hull', '#e4e2dc', { spec: 0.35 }, skin);
    this.dark = M('hullDark', '#39414d', { spec: 0.25 }, panels(32, 0.6, 0.25));
    this.trim = M('trim', '#e2622b', { spec: 0.2 });
    this.steel = M('steel', '#9aa0a8', { spec: 0.6 });
    this.glass = M('glass', '#123248', { spec: 1, power: 120 });
    this.tyre = M('tyre', '#1b1d20', { spec: 0.06 });
  }
  add(m: Mesh, material: StandardMaterial, bin = this.root) {
    const b = this.bins.get(bin),
      list = b?.get(material) ?? [];
    list.push(m);
    b?.set(material, list);
    return m;
  }
  shape(d: GridData, material: StandardMaterial, bin?: TransformNode) {
    return this.add(gridMesh(this.scene, d), material, bin);
  }
  /** A body through stations [z, half width, top, bottom]. n: 2 is an ellipse, more is boxier. */
  loft(
    stations: number[][],
    material: StandardMaterial,
    n = 2.4,
    [x, y]: number[] = [0, 0],
    from = 0,
    to = 2 * PI,
    rise = 0,
  ) {
    const z0 = stations[0][0],
      z1 = stations[stations.length - 1][0];
    const point = (i: number, j: number): Vec3 => {
      const z = lerp(z0, z1, i),
        [w, t, b] = at(stations, z),
        a = lerp(from, to, j),
        c = Math.cos(a),
        s = Math.sin(a),
        p = (v: number, r: number) => Math.sign(v) * Math.abs(v) ** (2 / n) * (r + rise);
      return [x + p(c, w), y + (t + b) / 2 + p(s, (t - b) / 2), z];
    };
    const mid = (z: number) => {
      const [, t, b] = at(stations, z);
      return (t + b) / 2 + y;
    };
    return this.shape(
      grid(point, Math.max(12, Math.round((z1 - z0) * 1.6)), 36, (p) => [p[0] - x, p[1] - mid(p[2]), 0]),
      material,
    );
  }
  /** A flat wing between a root and a tip section [x, y, z leading, z trailing, thickness], mirrored by `s`. */
  wing(root: number[], tip: number[], s: number, material: StandardMaterial) {
    for (const f of [-1, 1])
      this.shape(
        grid(
          (i, j) => {
            const [x, y, le, te, t] = root.map((v, k) => lerp(v, tip[k], i));
            return [x * s, y + f * (t * 1.9 * Math.sqrt(j) * (1 - j) + 0.02), lerp(le, te, j)];
          },
          6,
          10,
          () => [0, f, 0],
        ),
        material,
      );
    this.shape(
      grid(
        (i, j) => {
          const [x, y, le, te, t] = tip;
          return [x * s, y + (j * 2 - 1) * (t * 1.9 * Math.sqrt(i) * (1 - i) + 0.02), lerp(le, te, i)];
        },
        10,
        1,
        () => [s, 0, 0],
      ),
      material,
    );
  }
  /** An upright fin: root and tip [x, y, z leading, z trailing]. */
  fin(root: number[], tip: number[], thick: number, material: StandardMaterial) {
    for (const f of [-1, 1])
      this.shape(
        grid(
          (i, j) => {
            const [x, y, le, te] = root.map((v, k) => lerp(v, tip[k], i));
            return [x + f * (thick * 1.9 * Math.sqrt(j) * (1 - j) + 0.02), y, lerp(le, te, j)];
          },
          4,
          8,
          () => [f, 0, 0],
        ),
        material,
      );
  }
  rod(a: Vec3, b: Vec3, d0: number, material: StandardMaterial, bin?: TransformNode, d1 = d0, tess = 12) {
    const A = V(a),
      B = V(b),
      dir = B.subtract(A),
      m = MeshBuilder.CreateCylinder(
        'part',
        { height: dir.length(), diameterBottom: d0, diameterTop: d1, tessellation: tess },
        this.scene,
      );
    m.position.copyFrom(A.add(B).scale(0.5));
    m.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir.normalize(), new Quaternion());
    return this.add(m, material, bin);
  }
  box(w: number, h: number, d: number, material: StandardMaterial, p: Vec3, bin?: TransformNode) {
    const m = MeshBuilder.CreateBox('part', { width: w, height: h, depth: d }, this.scene);
    m.position.copyFrom(V(p));
    return this.add(m, material, bin);
  }
  ball(d: number, material: StandardMaterial, p: Vec3, stretch: Vec3 = [1, 1, 1]) {
    const m = MeshBuilder.CreateSphere('part', { diameter: d, segments: 20 }, this.scene);
    m.scaling.copyFrom(V(stretch));
    m.position.copyFrom(V(p));
    return this.add(m, material);
  }
  leg([x, y, z]: Vec3, wheel: number, spread = 0.35) {
    const foot: Vec3 = [x, -G + wheel, z];
    this.rod([x * 0.85, y, z - 0.4], foot, 0.3, this.steel, this.gear, 0.2);
    for (const s of [-1, 1])
      this.rod(
        [x + s * 0.12, foot[1], z],
        [x + s * (0.12 + spread), foot[1], z],
        wheel * 2,
        this.tyre,
        this.gear,
        wheel * 2,
        20,
      );
  }
  /** The ramp on the left, where everyone boards (DIM.board). */
  ramp(x: number, y: number) {
    const z = DIM.board[2],
      n = 12;
    for (let i = 0; i <= n; i++)
      this.box(0.42, 0.07, 1.24, this.dark, [lerp(x, -7.6, i / n), lerp(y, -G + 0.08, i / n), z], this.gear);
    for (const d of [-0.62, 0.62]) this.rod([x, y, z + d], [-7.6, -G + 0.08, z + d], 0.14, this.steel, this.gear);
  }
  engine(kind: string, p: Vec3, radius: number) {
    const e = buildEngine(this.scene, kind, { detail: 0.7 });
    e.root.parent = this.root;
    e.root.position.copyFrom(V(p));
    e.root.scaling.setAll(radius / e.exitRadius);
    this.engines.push(e);
    this.flames.push(plumeHandle(e));
    const c = MeshBuilder.CreateTorus('part', { diameter: radius * 1.6, thickness: 0.3, tessellation: 24 }, this.scene);
    c.rotation.x = PI / 2;
    c.position.copyFrom(V(p));
    this.add(c, this.steel);
  }
  done(): ShipModel {
    if (this.engines.length)
      plumeLight(
        this.scene,
        this.root,
        new Vector3(0, 0, DIM.tail - 9),
        this.engines.flatMap((e) => e.plumes),
      );
    let canopy: Mesh | null = null;
    for (const [parent, by] of this.bins)
      for (const [material, list] of by) {
        const m = mergeParts(list);
        m.name = material === this.glass ? 'canopy' : material.name;
        m.material = material;
        m.parent = parent;
        if (material === this.glass) canopy = m;
      }
    return {
      root: this.root,
      flames: this.flames,
      gear: this.gear,
      canopy,
      hull: this.hull,
      dark: this.dark,
      engines: this.engines,
      vtol: jets(this.scene, this.root),
      stow: () => {},
    };
  }
}

/** The faint jets of the four lift thrusters, in the order of flight/config.js. */
const jets = (scene: Scene, root: TransformNode) =>
  liftJets(scene, root, [
    [-2.4, -1.7, 4],
    [2.4, -1.7, 4],
    [-3, -1.7, -8],
    [3, -1.7, -8],
  ]);

/** Deep-space explorer: a slim spine that carries a glowing drive core in an open cage, with two living decks at its sides and three long cooling sails. */
function meridian(scene: Scene) {
  const y = new Yard(scene, 'meridian'),
    copper = mat(scene, 'copper', '#a8663c', { spec: 0.7 }),
    core = mat(scene, 'driveCore', '#000000', { emit: '#ffb45a' }),
    sail = mat(scene, 'radiator', '#2f6f73', { spec: 0.5 });
  y.loft(
    [
      [4, 1.5, 1.3, -1.3],
      [6, 2.3, 1.7, -1.7],
      [11, 2.4, 1.8, -1.8],
      [14, 1.7, 1.3, -1.5],
      [16.6, 0.7, 0.4, -0.9],
      [17.4, 0.05, -0.2, -0.3],
    ],
    y.hull,
    2.6,
  );
  y.loft(
    [
      [11.6, 1.75, 1.75, 0.1],
      [13, 1.6, 1.95, 0.1],
      [14.9, 0.7, 1.2, 0.1],
      [15.2, 0.05, 0.7, 0.4],
    ],
    y.glass,
    2,
  );
  y.loft(
    [
      [-12.6, 1.9, 1.6, -1.6],
      [-9, 2.1, 1.8, -1.8],
      [-5, 1.5, 1.3, -1.3],
      [-3.6, 0.9, 0.8, -0.8],
    ],
    y.dark,
    2.6,
  );
  // The core and the four curved ribs that hold it.
  y.ball(3, core, [0, 0, 0.3], [1, 1, 1.35]);
  for (let k = 0; k < 4; k++) {
    const a = PI / 4 + (k * PI) / 2;
    let was: Vec3 | null = null;
    for (let i = 0; i <= 12; i++) {
      const u = i / 12,
        r = 1 + Math.sin(u * PI) * 1.45,
        p: Vec3 = [Math.cos(a) * r, Math.sin(a) * r, lerp(-4.4, 4.8, u)];
      if (was) y.rod(was, p, 0.34, copper);
      was = p;
    }
  }
  for (const z of [-2.4, 3]) {
    const m = MeshBuilder.CreateTorus('part', { diameter: 3.9, thickness: 0.22, tessellation: 32 }, scene);
    m.rotation.x = PI / 2;
    m.position.z = z;
    y.add(m, copper);
  }
  // Living decks, on two pylons each.
  for (const s of [-1, 1]) {
    y.loft(
      [
        [-6.6, 0.3, 0.2, -0.2],
        [-5.6, 1.1, 0.9, -0.9],
        [4.6, 1.1, 0.9, -0.9],
        [6.4, 0.3, 0.2, -0.2],
      ],
      y.hull,
      3,
      [s * 5.4, 0],
    );
    y.loft(
      [
        [-4.8, 1.12, 0.24, -0.1],
        [4, 1.12, 0.24, -0.1],
      ],
      y.glass,
      5,
      [s * 5.4, 0.15],
    );
    y.wing([1.2, 0, -5.2, -8.2, 0.45], [5.2, 0, -2.4, -4.8, 0.3], s, y.dark);
    y.wing([1.6, 0, 8, 5.4, 0.45], [5.2, 0, 4.4, 2.2, 0.3], s, y.dark);
    y.wing([6.3, 0, 1.6, -5, 0.16], [11.2, -0.5, -6.5, -10.5, 0.08], s, sail);
    y.wing([11.1, -0.5, -6.3, -10.6, 0.2], [11.5, -0.5, -6.8, -10.7, 0.16], s, y.trim);
  }
  y.fin([0, 1.5, -4.4, -11.8], [0, 7, -10.6, -13.6], 0.2, sail);
  y.fin([0, 6.9, -10.4, -13.7], [0, 7.4, -11, -13.8], 0.26, y.trim);
  y.rod([0, 1.7, 8.5], [0, 3.3, 7.8], 0.14, y.steel);
  y.rod([0, 3.3, 7.8], [0, 3.6, 8.1], 0.2, y.hull, undefined, 1.9, 24);
  y.engine('rl10', [0, 0.75, -12.6], 0.85);
  y.engine('rl10', [-1.05, -0.75, -12.6], 0.85);
  y.engine('rl10', [1.05, -0.75, -12.6], 0.85);
  y.leg([0, -1.5, 10.5], 0.7);
  y.leg([-3.6, -0.2, -6.5], 0.7);
  y.leg([3.6, -0.2, -6.5], 0.7);
  y.ramp(-2.2, -1.2);
  return y.done();
}

/** Racer: a needle round one large engine, with wings that sweep forward. */
function wasp(scene: Scene) {
  const y = new Yard(scene, 'wasp');
  y.loft(
    [
      [-11, 1.7, 1.5, -1.5],
      [-7, 1.9, 1.7, -1.6],
      [-1, 1.5, 1.4, -1.35],
      [6, 0.95, 0.85, -0.95],
      [13, 0.42, 0.25, -0.5],
      [17.6, 0.04, -0.12, -0.2],
    ],
    y.hull,
    2.2,
  );
  y.loft(
    [
      [0.4, 0.3, 1.5, 0.6],
      [2, 0.8, 1.95, 0.6],
      [4.2, 0.78, 1.85, 0.5],
      [7.4, 0.12, 0.8, 0.4],
    ],
    y.glass,
    2,
  );
  y.loft(
    [
      [-10.4, 0.3, 1.9, 1],
      [-7, 0.55, 2.3, 1],
      [0.6, 0.45, 1.7, 0.8],
    ],
    y.dark,
    2.2,
  );
  for (const s of [-1, 1]) {
    y.wing([1.4, -0.3, -4, -10.4, 0.5], [8.6, 0.5, 1.6, -1.4, 0.14], s, y.hull);
    y.wing([8.5, 0.5, 2.6, -2.2, 0.22], [8.9, 0.55, 1.8, -2, 0.18], s, y.trim);
    y.wing([0.6, -0.1, 11.4, 9.4, 0.16], [3, 0.1, 9.6, 8.8, 0.06], s, y.trim);
    y.loft(
      [
        [-8.4, 0.35, 0.4, -0.4],
        [-6, 0.75, 0.7, -0.7],
        [0.6, 0.7, 0.65, -0.65],
      ],
      y.dark,
      3,
      [s * 2, -0.35],
    );
    y.fin([s * 1.5, 1.1, -6.4, -10.8], [s * 3.3, 4.2, -10.6, -12.8], 0.18, y.trim);
    y.engine('rl10', [s * 2, -0.35, -8.6], 0.42);
    y.leg([s * 2.6, -0.8, -5.5], 0.6);
  }
  y.engine('rs25', [0, 0, -11], 1.35);
  y.leg([0, -0.7, 8], 0.6);
  y.ramp(-0.8, -0.7);
  return y.done();
}

/** Hauler: a cab, a flat back with containers, and an engine on each corner. */
function mule(scene: Scene) {
  const y = new Yard(scene, 'mule'),
    crate = [mat(scene, 'crateA', '#3d7f8c', { spec: 0.2 }), mat(scene, 'crateB', '#c59a3a', { spec: 0.2 })];
  y.loft(
    [
      [7.6, 3, 2.5, -1.9],
      [11, 3, 2.7, -1.9],
      [13.4, 2.6, 2, -1.7],
      [15.4, 1.9, 0.5, -1.4],
      [15.9, 1.4, 0, -1.1],
    ],
    y.hull,
    5,
  );
  y.loft(
    [
      [11.3, 2.62, 3.1, 1.2],
      [12.6, 2.5, 2.95, 1.1],
      [14.9, 1.75, 1.2, 0.6],
    ],
    y.glass,
    5,
  );
  y.box(5.4, 1.3, 20, y.dark, [0, -1.25, -2]);
  y.box(5.9, 0.3, 19.6, y.steel, [0, -0.55, -2]);
  y.box(5.6, 3.6, 0.5, y.dark, [0, 0.6, 7.5]);
  y.box(5.6, 3.4, 1.1, y.dark, [0, 0.5, -11.6]);
  for (let k = 0; k < 4; k++)
    for (const s of [-1, 1]) {
      const z = 4.9 - k * 4.1,
        m = crate[(k + (s > 0 ? 1 : 0)) % 2];
      y.box(2.55, 2.5, 3.7, m, [s * 1.38, 0.87, z]);
      for (let r = -3; r <= 3; r++) y.box(2.65, 2.3, 0.14, m, [s * 1.38, 0.87, z + r * 0.5]);
      y.box(0.12, 0.12, 3.8, y.steel, [s * 2.68, 2.16, z]);
    }
  for (const s of [-1, 1]) {
    y.box(0.3, 0.5, 19.4, y.trim, [s * 2.95, -0.95, -2]);
    for (const [z, h] of [
      [5.6, -0.9],
      [-9.4, 0.6],
    ]) {
      y.wing([2.6, h, z + 1.9, z - 1.9, 0.7], [5.2, h, z + 1.4, z - 1.4, 0.6], s, y.dark);
      y.loft(
        [
          [z - 3, 1.05, 1.05, -1.05],
          [z, 1.35, 1.35, -1.35],
          [z + 2, 1.1, 1.1, -1.1],
          [z + 2.9, 0.3, 0.3, -0.3],
        ],
        y.hull,
        2.4,
        [s * 6.2, h],
      );
      y.loft(
        [
          [z - 0.6, 1.38, 1.38, -1.38],
          [z + 0.3, 1.38, 1.38, -1.38],
        ],
        y.trim,
        2.4,
        [s * 6.2, h],
      );
      y.engine('rs25', [s * 6.2, h, z - 3], 0.8);
    }
    y.leg([s * 2.6, -1.8, 8.5], 0.8, 0.6);
    y.leg([s * 3.4, -1.8, -7], 0.8, 0.6);
    y.fin([s * 6.2, 1.7, -8, -12], [s * 6.9, 4.8, -10.8, -13], 0.2, y.trim);
  }
  y.ramp(-2.8, -1.3);
  return y.done();
}

/** The small ship the game began with. */
function comet(scene: Scene): ShipModel {
  const K = 2.1,
    root = new TransformNode('comet', scene),
    hull = mat(scene, 'hull', '#e4e2dc', { spec: 0.35 }),
    dark = mat(scene, 'hullDark', '#39414d', { spec: 0.25 });
  const trim = mat(scene, 'trim', '#e2622b', { spec: 0.2 }),
    glass = mat(scene, 'glass', '#123248', { spec: 1, power: 120 }),
    fire = mat(scene, 'fire', '#000000', { emit: '#7fd4ff', alpha: 0.85 }),
    core = mat(scene, 'core', '#000000', { emit: '#e8faff' });
  const add = (m: Mesh, material: StandardMaterial, x: number, y: number, z: number) => {
      m.material = material;
      m.parent = root;
      m.position.set(x, y, z);
      return m;
    },
    flat = (m: Mesh) => {
      m.convertToFlatShadedMesh();
      return m;
    };
  const prof = [
    [0, -4],
    [0.95, -3.9],
    [1.25, -2.5],
    [1.35, -0.5],
    [1.15, 1.6],
    [0.7, 3.6],
    [0.28, 5],
    [0, 5.3],
  ].map(([r, y]) => new Vector3(r, y, 0));
  const body = add(
    flat(MeshBuilder.CreateLathe('body', { shape: prof, tessellation: 12, sideOrientation: Mesh.DOUBLESIDE }, scene)),
    hull,
    0,
    0,
    0,
  );
  body.rotation.x = PI / 2;
  body.scaling.z = 0.78;
  const canopy = add(MeshBuilder.CreateSphere('canopy', { diameter: 1, segments: 12 }, scene), glass, 0, 0.72, 1.5);
  canopy.scaling.set(1.35, 1.25, 3.2);
  canopy.rotation.x = 0.14;
  add(MeshBuilder.CreateBox('spine', { width: 0.5, height: 0.4, depth: 3.2 }, scene), dark, 0, 1, -1.9);
  add(MeshBuilder.CreateBox('belly', { width: 1.5, height: 0.35, depth: 4.6 }, scene), dark, 0, -0.95, -0.8);
  const flames: Mesh[] = [],
    wingMat = mat(scene, 'wingMat', '#e4e2dc', { spec: 0.35 });
  wingMat.backFaceCulling = false;
  wingMat.twoSidedLighting = true;
  for (const s of [-1, 1]) {
    const top: Vec3[] = [
        [1, 0.1, 1],
        [5.2, -0.25, -2],
        [5.2, -0.25, -3.2],
        [1, 0.1, -3.2],
      ],
      bot = top.map(([x, y, z]): Vec3 => [x, y - (x < 2 ? 0.3 : 0.1), z]),
      idx = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3];
    const v = new VertexData();
    v.positions = [...top, ...bot].flatMap(([x, y, z]) => [x * s, y, z]);
    v.indices = s > 0 ? idx : idx.slice().reverse();
    v.normals = [];
    VertexData.ComputeNormals(v.positions, v.indices, v.normals);
    const wing = new Mesh('wing', scene);
    v.applyToMesh(wing);
    add(flat(wing), wingMat, 0, 0, 0);
    add(
      MeshBuilder.CreateBox('stripe', { width: 0.5, height: 0.14, depth: 1.7 }, scene),
      trim,
      s * 4.6,
      -0.24,
      -2.5,
    ).rotation.z = -s * 0.085;
    add(
      MeshBuilder.CreateBox('fin', { width: 0.12, height: 1.5, depth: 1.3 }, scene),
      trim,
      s * 5.2,
      0.25,
      -2.8,
    ).rotation.x = -0.35;
    add(
      flat(
        MeshBuilder.CreateCylinder(
          'eng',
          { height: 3.4, diameterTop: 1.15, diameterBottom: 1.4, tessellation: 12 },
          scene,
        ),
      ),
      dark,
      s * 1.75,
      0,
      -2.5,
    ).rotation.x = PI / 2;
    add(
      MeshBuilder.CreateTorus('ring', { diameter: 1.25, thickness: 0.22, tessellation: 16 }, scene),
      trim,
      s * 1.75,
      0,
      -0.85,
    ).rotation.x = PI / 2;
    add(
      MeshBuilder.CreateCylinder('noz', { height: 0.1, diameter: 1, tessellation: 16 }, scene),
      core,
      s * 1.75,
      0,
      -4.22,
    ).rotation.x = PI / 2;
    const f = add(
      MeshBuilder.CreateCylinder('flame', { height: 1, diameterTop: 0.95, diameterBottom: 0, tessellation: 12 }, scene),
      fire,
      s * 1.75,
      0,
      -4.2,
    );
    f.rotation.x = PI / 2;
    f.setPivotPoint(new Vector3(0, 0.5, 0));
    f.position.z = -4.7;
    flames.push(f);
  }
  const gear = new TransformNode('gear', scene);
  gear.parent = root;
  const parts: [string, { height: number; diameter: number; tessellation?: number }, number][] = [
    ['leg', { height: 1.5, diameter: 0.18 }, -1.2],
    ['pad', { height: 0.14, diameter: 0.8, tessellation: 10 }, -1.93],
  ];
  for (const [x, z] of [
    [0, 2.6],
    [-1.9, -2],
    [1.9, -2],
  ])
    for (const [n, o, y] of parts) {
      const m = MeshBuilder.CreateCylinder(n, o, scene);
      m.material = dark;
      m.parent = gear;
      m.position.set(x, y, z);
    }
  // The size goes into the points themselves, because the glow of an entry is laid over them. The flames keep theirs: they are stretched while flying.
  const big = Matrix.Scaling(K, K, K);
  for (const m of [...root.getChildMeshes()])
    if (m instanceof Mesh && m.name !== 'flame') {
      m.bakeCurrentTransformIntoVertices();
      m.bakeTransformIntoVertices(big);
    }
  const burn = new TransformNode('burn', scene);
  burn.parent = root;
  burn.scaling.setAll(K);
  for (const f of flames) f.parent = burn;
  return { root, flames, gear, canopy, hull, dark, engines: [], vtol: jets(scene, root), stow: () => {} };
}

const BUILD: Record<string, (scene: Scene) => ShipModel> = { atlas: buildShipReal, comet, meridian, wasp, mule };
/**
 * All ships under one node, which the game moves. A ship is built the first time it is chosen. `fresh(ship)` hears of each new one.
 * What the game reads (flames, gear, canopy, hull, dark, vtol, stow) is always that of the chosen ship.
 */
export function buildFleet(scene: Scene, id: string, fresh: (ship: ShipModel) => void = () => {}) {
  const root = new TransformNode('fleet', scene),
    built = new Map<string, ShipModel>();
  let now: ShipModel | null = null;
  const chosen = () => {
    if (!now) throw new Error('no ship chosen');
    return now;
  };
  const fleet = {
    root,
    get id() {
      return chosen().id;
    },
    get model() {
      return chosen();
    },
    get flames() {
      return chosen().flames;
    },
    get gear() {
      return chosen().gear;
    },
    get canopy() {
      return chosen().canopy;
    },
    get hull() {
      return chosen().hull;
    },
    get dark() {
      return chosen().dark;
    },
    get vtol() {
      return chosen().vtol;
    },
    get engines() {
      return chosen().engines;
    },
    get stow() {
      return chosen().stow;
    },
    use(k: string) {
      if (!Object.hasOwn(BUILD, k)) k = 'atlas';
      if (now?.id === k) return now;
      let s = built.get(k);
      const first = !s;
      if (!s) {
        s = BUILD[k](scene);
        s.id = k;
        s.root.parent = root;
        built.set(k, s);
      }
      now?.root.setEnabled(false);
      s.root.setEnabled(true);
      now = s;
      if (first) fresh(s);
      return s;
    },
  };
  fleet.use(id);
  return fleet;
}
