// Road traffic: cars, vans, lorries and buses on the real streets. One-way streets, the side of the road and rush hours are real,
// but each single car is made up: nobody gives away live traffic of the whole Earth.

import { asker } from '#core/ask.ts';
import { Mesh, MeshBuilder, type Scene, type StandardMaterial, Vector3, VertexData } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { Q, World } from '#core/quality.ts';
import type { Triple } from '#core/types.ts';
import type { Impostors } from '#world/impostor.ts';
import { fadeMaterial } from '#world/impostor.ts';
import { mat, tint } from '#world/models.ts';
import { EXT, tileDir, Z } from '#world/tile.ts';
import type { City } from './city.ts';
import { addTo, metresPerUnit, must } from './geometry.ts';
import { type Crossing, Lights } from './lights.ts';
import type { Rails } from './rails.ts';
import { SHARE } from './realCars.ts';
import type { Trains } from './trains.ts';
import type { Tunnels } from './tunnels.ts';
import type { CarEdge, CarsReply, Earth, SquareRequest } from './types.ts';

/** A square of streets. */
type Square = {
  k: number;
  town?: boolean;
  edges: Street[];
  cells: Set<number>;
  cuts: StreetNode[];
  unit?: number;
  /** Do cars keep to the left here? */
  left?: boolean;
};
/** What a car in a junction means to do. */
type Claim = { e: Street; dx: number; dy: number; straight?: boolean };
type StreetNode = {
  x: number;
  y: number;
  cut: boolean;
  e: Street[];
  T: Square;
  /** The cars that are in this junction. */
  hold: Map<Car, Claim>;
  d(): Triple;
  cross?: boolean;
  wide: number;
  /** The version of the lights that `lit` comes from. */
  seen?: number;
  lit?: Crossing | null;
};
export type Street = Omit<CarEdge, 'a' | 'b'> & {
  a: StreetNode;
  b: StreetNode;
  T: Square;
  unit: number;
  len: number;
  pts: RoadPoint[] | null;
};
type RoadPoint = {
  e: Street;
  x: number;
  y: number;
  dx: number;
  dy: number;
  d: Vector3;
  h: number;
  v: Vector3;
  due: number;
};
/** A railway across the street: how far along the way, and where. */
type Level = { at: number; v: Vector3 };
type PathPoint = {
  p: RoadPoint;
  v: Vector3;
  e: Street;
  k: number;
  at: number;
  lane: number;
  top: number;
  lim: number;
  dx: number;
  dy: number;
  node: StreetNode | null;
  x: Level[] | null;
};
export type Car = {
  /** Drawn as the real sedan (realCars.ts) where that is there. */
  real: boolean;
  kind: number;
  len: number;
  half: number;
  big: boolean;
  col: number[];
  lane: number;
  mood: number;
  path: PathPoint[];
  s: number;
  v: number;
  o: number;
  idle: number;
  end: boolean;
  need: number;
  held: Set<StreetNode>;
  near: number;
  honk: number;
  /** Front and back axle, middle, and the ways forward, up and right. */
  a: Vector3;
  b: Vector3;
  c: Vector3;
  f: Vector3;
  u: Vector3;
  r: Vector3;
  lead?: Car;
  gap?: number;
  why?: string;
};
type CarMeshes = [body: Mesh, lamp: Mesh];
type CarModel = {
  m: CarMeshes;
  at: Float32Array;
  col: Float32Array;
  n: number;
  key?: string;
  flat?: Mesh;
};
type Camera = { p: Vector3; f: Vector3 };
type Events = { left(n: Pick<StreetNode, 'd'>): boolean; honk(car: Car): void };
type Box = (w: number, h: number, d: number, x: number, y: number, z: number, c?: string) => void;
type Cabin = (w0: number, w1: number, d0: number, d1: number, h: number, y: number, z: number, c: string) => void;
export type CarKind = {
  len: number;
  half: number;
  fixed?: string;
  body: (box: Box, cab: Cabin) => void;
  axle: number;
  r: number;
};

const N = 2 ** Z,
  CELL = 128,
  STEP = 14,
  KEY = 2e6,
  dot = Vector3.Dot;
export const cell = (x: number, y: number) => Math.floor(x / CELL) * KEY + Math.floor(y / CELL);
// For motorway, trunk, primary, secondary, tertiary and small streets: speed in town and outside (m/s), and cars per kilometre at rush hour.
const TOWN = [25, 19, 13.9, 13.9, 11, 8.3],
  LAND = [31, 25, 22, 20, 17, 11],
  DENS = [26, 22, 20, 14, 7, 2];
// How busy the roads are in each hour of the day.
const WORK = [
    0.15, 0.08, 0.05, 0.05, 0.1, 0.3, 0.65, 1, 0.95, 0.75, 0.7, 0.75, 0.8, 0.8, 0.85, 0.95, 1, 1, 0.85, 0.65, 0.5, 0.4,
    0.3, 0.2,
  ],
  WEEKEND = [
    0.3, 0.2, 0.15, 0.1, 0.08, 0.1, 0.2, 0.3, 0.45, 0.65, 0.8, 0.9, 0.9, 0.85, 0.85, 0.85, 0.85, 0.8, 0.75, 0.6, 0.5,
    0.45, 0.4, 0.35,
  ];
export const busy = (hour: number, weekend: boolean) => {
  const l = weekend ? WEEKEND : WORK,
    i = Math.floor(hour) % 24,
    f = hour - Math.floor(hour);
  return l[i] + (l[(i + 1) % 24] - l[i]) * f;
};
// The paint of real cars: mostly white, black, grey and silver.
const PAINTS: [colour: string, share: number][] = [
  ['#f2f2ef', 35],
  ['#26282c', 21],
  ['#74787d', 18],
  ['#c3c7ca', 10],
  ['#2c5a9c', 8],
  ['#b3261e', 5],
  ['#8a6a48', 2],
  ['#2f6b46', 1],
];
export const PAINT = PAINTS.flatMap(([c, n]) =>
  Array<number[]>(n).fill([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)),
);
const GLASS = '#1b2a33',
  DARK = '#1d1f23',
  WHITE = '#ffffff';
/** Each kind: length, half width, how it is built. White parts take the colour of the car. */
export const KINDS: CarKind[] = [
  {
    len: 4.3,
    half: 0.9,
    body: (box, cab) => {
      box(1.8, 0.5, 4.3, 0, 0.62, 0);
      box(1.74, 0.16, 3.9, 0, 0.93, 0);
      cab(1.62, 1.26, 2.5, 1.7, 0.5, 1.26, -0.25, GLASS);
      box(1.27, 0.05, 1.72, 0, 1.53, -0.25);
    },
    axle: 1.35,
    r: 0.33,
  },
  {
    len: 3.9,
    half: 0.87,
    body: (box, cab) => {
      box(1.74, 0.55, 3.9, 0, 0.66, 0);
      box(1.7, 0.18, 3.7, 0, 1, -0.05);
      cab(1.6, 1.3, 2.7, 2.1, 0.5, 1.33, -0.5, GLASS);
      box(1.31, 0.05, 2.12, 0, 1.6, -0.5);
    },
    axle: 1.25,
    r: 0.32,
  },
  {
    len: 4.7,
    half: 0.95,
    body: (box, cab) => {
      box(1.9, 0.7, 4.7, 0, 0.8, 0);
      box(1.86, 0.16, 4.4, 0, 1.2, 0);
      cab(1.74, 1.5, 3.3, 2.7, 0.52, 1.52, -0.45, GLASS);
      box(1.52, 0.06, 2.75, 0, 1.8, -0.45);
    },
    axle: 1.45,
    r: 0.38,
  },
  {
    len: 5.4,
    half: 1,
    body: (box, cab) => {
      box(2, 1.75, 3.9, 0, 1.4, -0.75);
      box(2, 0.65, 1.6, 0, 0.85, 1.9);
      cab(1.94, 1.8, 1.3, 0.5, 0.85, 1.58, 1.55, GLASS);
    },
    axle: 1.75,
    r: 0.35,
  },
  {
    len: 9.6,
    half: 1.22,
    fixed: '#dfe2e4',
    body: (box) => {
      box(2.4, 2.7, 6.9, 0, 2.35, -1.3, '#e6e4dc');
      box(2.2, 0.3, 9.2, 0, 0.8, 0, DARK);
      box(2.3, 1.9, 1.9, 0, 1.75, 3.75);
      box(2.2, 0.8, 0.06, 0, 2.2, 4.72, GLASS);
      box(2.34, 0.7, 0.9, 0, 2.2, 4, GLASS);
    },
    axle: 3.2,
    r: 0.48,
  },
  {
    len: 11.6,
    half: 1.27,
    body: (box) => {
      box(2.54, 0.95, 11.6, 0, 0.9, 0);
      box(2.48, 1.05, 11.5, 0, 1.9, 0, GLASS);
      box(2.54, 0.5, 11.6, 0, 2.65, 0);
      for (const z of [-4.2, -2.1, 0, 2.1, 4.2]) box(2.52, 1.06, 0.16, 0, 1.9, z);
    },
    axle: 3.4,
    r: 0.48,
  },
];
export function model(scene: Scene, k: CarKind, paint: StandardMaterial, glow: StandardMaterial): CarMeshes {
  const parts: Mesh[] = [],
    add = (m: Mesh, x: number, y: number, z: number, c: string) => {
      m.position.set(x, y, z);
      parts.push(tint(m, c));
    },
    box: Box = (w, h, d, x, y, z, c = WHITE) =>
      add(MeshBuilder.CreateBox('car', { width: w, height: h, depth: d }, scene), x, y, z, c);
  // A cabin that gets smaller towards the roof.
  const cab: Cabin = (w0, w1, d0, d1, h, y, z, c) => {
    const m = MeshBuilder.CreateBox('car', { width: 1, height: h, depth: 1 }, scene),
      p = must(m.getVerticesData('position'), 'the corners of a cabin');
    for (let i = 0; i < p.length; i += 3) {
      const up = p[i + 1] > 0;
      p[i] *= up ? w1 : w0;
      p[i + 2] *= up ? d1 : d0;
    }
    const n: number[] = [];
    VertexData.ComputeNormals(p, m.getIndices(), n);
    m.setVerticesData('position', p);
    m.setVerticesData('normal', n);
    add(m, 0, y, z, c);
  };
  k.body(box, cab);
  for (const x of [-1, 1])
    for (const z of [-k.axle, k.axle]) {
      const w = MeshBuilder.CreateCylinder('car', { height: 0.24, diameter: k.r * 2, tessellation: 12 }, scene);
      w.rotation.z = Math.PI / 2;
      add(w, x * (k.half - 0.1), k.r, z, DARK);
    }
  const body = must(Mesh.MergeMeshes(parts, true, true), 'the body of a car');
  body.material = paint;
  const lamps: Mesh[] = [];
  for (const x of [-1, 1])
    for (const f of [1, -1]) {
      const m = MeshBuilder.CreateBox('car', { width: 0.36, height: 0.14, depth: 0.06 }, scene);
      m.position.set(x * (k.half - 0.28), 0.74, f * (k.len / 2 + 0.01));
      lamps.push(tint(m, f > 0 ? '#fff3cf' : '#d8261f'));
    }
  const lamp = must(Mesh.MergeMeshes(lamps, true, true), 'the lamps of a car');
  lamp.material = glow;
  const done = (m: Mesh) => {
    m.name = 'traffic';
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
    m.receiveShadows = m === body;
    m.setEnabled(false);
    return m;
  };
  return [done(body), done(lamp)];
}

/** From this far on a car is one square with a picture of it, in metres. */
export const FLAT = 90;
/** The pictures of one kind of car, taken once; both the driving and the parked ones use them. */
export function carPicture(pictures: Impostors, k: number, mesh: Mesh) {
  const key = `car${k}`;
  if (!pictures.templates.has(key)) {
    const { positions, normals, colors, indices } = VertexData.ExtractFromMesh(mesh);
    pictures.template(key, {
      positions: must(positions, 'corners'),
      normals: must(normals, 'normals'),
      colors,
      indices: must(indices, 'triangles'),
    });
  }
  return key;
}

export class Traffic {
  scene: Scene;
  earth: Earth;
  city: City;
  tunnels: Tunnels;
  rails: Rails;
  trains: Trains;
  on: Events;
  asked = new Set<number>();
  tiles = new Map<number, Square>();
  grid = new Map<number, { e: Street; m: number }[]>();
  cuts = new Map<number, StreetNode[]>();
  list: Car[] = [];
  models: CarModel[] = [];
  busy = 0;
  retry = 0;
  t = 0;
  want = 0;
  wait = 0;
  fill = 0;
  lights: Lights;
  ask = asker<SquareRequest, CarsReply>(new Worker(new URL('./tunnelWorker.ts', import.meta.url), { type: 'module' }));
  /** Where you are on the map: x, y and metres in one unit. */
  spot?: [number, number, number] | null;
  paint?: StandardMaterial;
  glow?: StandardMaterial;
  trams: [Vector3, Vector3][] = [];
  private _tmp?: Vector3[];
  // set by the game
  pictures?: Impostors;
  /** Draws some of the cars itself while it is `on`. */
  real?: { on: boolean };
  constructor(scene: Scene, earth: Earth, city: City, tunnels: Tunnels, rails: Rails, trains: Trains, on: Events) {
    this.scene = scene;
    this.earth = earth;
    this.city = city;
    this.tunnels = tunnels;
    this.rails = rails;
    this.trains = trains;
    this.on = on;
    this.lights = new Lights(scene, earth, city);
  }
  // ---------- the streets ----------
  async _load(x: number, y: number) {
    const k = x * N + y;
    this.asked.add(k);
    this.busy++;
    try {
      const q = await this.ask({ url: await this.city._source(), x, y, cars: true });
      if (this.asked.has(k)) this._build(q, k);
    } catch (e) {
      this.asked.delete(k);
      this.retry = performance.now() + 9000;
      if (import.meta.env.DEV) console.warn('Streets for cars:', (e as Error).message);
    } finally {
      this.busy--;
    }
  }
  _build({ nodes, edges, town }: CarsReply, k: number) {
    const T: Square = { k, town, edges: [], cells: new Set(), cuts: [] };
    this.tiles.set(k, T);
    if (!nodes.length) return;
    const unit = metresPerUnit(k % N);
    T.unit = unit;
    const V = nodes.map(
      ([x, y, cut]): StreetNode => ({ x, y, cut, e: [], T, hold: new Map(), d: () => tileDir(0, 0, x, y), wide: 0 }),
    );
    for (const n of V)
      if (n.cut) {
        addTo(this.cuts, cell(n.x, n.y), n);
        T.cuts.push(n);
      }
    for (const q of edges) {
      const e: Street = { ...q, a: V[q.a], b: V[q.b], T, unit, len: 0, pts: null },
        p = q.p;
      e.a.e.push(e);
      if (e.a !== e.b) e.b.e.push(e);
      T.edges.push(e);
      for (let i = 2; i < p.length; i += 2) {
        const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]),
          m = Math.ceil((l / CELL) * 2) || 1;
        e.len += l * unit;
        for (let z = 0; z < m; z++) {
          const c = cell(
            p[i - 2] + ((p[i] - p[i - 2]) * (z + 0.5)) / m,
            p[i - 1] + ((p[i + 1] - p[i - 1]) * (z + 0.5)) / m,
          );
          T.cells.add(c);
          let g = this.grid.get(c);
          if (!g) {
            g = [];
            this.grid.set(c, g);
          }
          const o = g.find((v) => v.e === e);
          if (o) o.m += (l * unit) / m;
          else g.push({ e, m: (l * unit) / m });
        }
      }
    }
    for (const n of V) {
      const ways = n.e.filter((e) => !e.one || e.one > 0 === (e.b === n)).length;
      n.cross = n.e.length > 2 && ways > 1;
      n.wide = Math.max(...n.e.map((e) => e.w), 0) / 2;
    }
  }
  _drop(T: Square) {
    this.tiles.delete(T.k);
    for (const c of T.cells) {
      const g = this.grid.get(c)?.filter((o) => o.e.T !== T);
      if (g?.length) this.grid.set(c, g);
      else this.grid.delete(c);
    }
    for (const n of T.cuts) {
      const c = cell(n.x, n.y),
        g = this.cuts.get(c)?.filter((o) => o !== n);
      if (g?.length) this.cuts.set(c, g);
      else this.cuts.delete(c);
    }
    this.list = this.list.filter((c) => {
      if (!c.path.some((q) => q.e.T === T)) return true;
      this._free(c);
      return false;
    });
  }
  /** The points of a street, one every few metres. They are made when the first car comes. */
  _points(e: Street) {
    if (e.pts) return e.pts;
    const p = e.p,
      out: RoadPoint[] = [];
    e.pts = out;
    for (let i = 0; i < p.length; i += 2) {
      if (i) {
        const dx = p[i] - p[i - 2],
          dy = p[i + 1] - p[i - 1],
          l = Math.hypot(dx, dy);
        if (l * e.unit < 0.3 && i < p.length - 2) continue;
        const n = Math.max(1, Math.round((l * e.unit) / STEP));
        for (let j = 1; j < n; j++)
          out.push(this._point(e, p[i - 2] + (dx * j) / n, p[i - 1] + (dy * j) / n, dx / l, dy / l));
        out.push(this._point(e, p[i], p[i + 1], dx / (l || 1), dy / (l || 1)));
      } else {
        const dx = p[2] - p[0],
          dy = p[3] - p[1],
          l = Math.hypot(dx, dy) || 1;
        out.push(this._point(e, p[0], p[1], dx / l, dy / l));
      }
    }
    return out;
  }
  _point(e: Street, x: number, y: number, dx: number, dy: number): RoadPoint {
    return { e, x, y, dx, dy, d: new Vector3(...tileDir(0, 0, x, y)), h: 0, v: new Vector3(), due: 0 };
  }
  /** Radius of the road here: on the ground, on its bridge, or in its tunnel. 0 if that is not known yet. */
  _height(p: RoadPoint) {
    const g = this.earth.ground(p.d).r,
      kind = p.e.kind;
    if (kind === 'bridge') return this.city.deckOf(p.d, p.dx, p.dy) || g;
    const near = (open: boolean) => {
      let best = 0,
        m = 4;
      for (const s of this.tunnels.grid.get(Math.floor(p.x / 64) * KEY + Math.floor(p.y / 64)) ?? []) {
        if (s.road.rail || !!s.road.open !== open || Math.abs(s.dx * p.dx + s.dy * p.dy) < 0.8) continue;
        const { t, e } = this.tunnels._near(s, p.x, p.y);
        if (e < m) {
          m = e;
          best = s.a.h + (s.b.h - s.a.h) * t;
        }
      }
      return best;
    };
    return kind === 'tunnel' ? near(false) || (p.e.len < 90 && p.e.layer >= 0 ? g : 0) : near(true) || g; // a short one without a depth passes through a building
  }
  _fresh(p: RoadPoint) {
    const h = this._height(p);
    if (!h) return p.h > 0;
    const same = Math.abs(h - p.h) < 0.02;
    p.h = h;
    p.d.scaleToRef(h, p.v);
    p.due = this.t + (same ? 12 : 2.5);
    return true;
  }
  // ---------- the way of one car ----------
  /** Where on the road a car drives, in metres to the right of the middle. */
  _lane(e: Street, c: Pick<Car, 'lane' | 'big'>) {
    e.T.left ??= this.on.left(e.a);
    const left = e.T.left;
    if (e.one) {
      const n = e.w > 11 && !e.ramp ? 3 : e.w > 9 ? 2 : 1;
      return n === 1 ? 0 : (((Math.floor(c.lane * n) - (n - 1) / 2) * e.w) / n) * 0.92;
    }
    const o = e.w > 9.5 && c.lane > 0.5 && !c.big ? e.w * 0.17 : e.w > 9.5 ? e.w * 0.33 : e.w * 0.25;
    return left ? -o : o;
  }
  /** Adds a street to the end of a path. False while its height is not known. */
  _add(c: Car, e: Street, k: number) {
    const P = c.path,
      pts = this._points(e);
    if (pts.some((p) => !p.h && !this._fresh(p))) return false;
    const n = pts.length,
      lane = this._lane(e, c),
      top = Math.min(e.ramp ? 14 : 99, (e.T.town ? TOWN : LAND)[e.c]);
    for (let i = 0; i < n; i++) {
      const p = pts[k > 0 ? i : n - 1 - i],
        q = P[P.length - 1],
        l = q ? Math.hypot(p.x - q.p.x, p.y - q.p.y) * e.unit : 0;
      if (q && l < 0.4) {
        if (!i) {
          q.node ??= k > 0 ? e.a : e.b;
        }
        continue;
      }
      const o: PathPoint = {
        p,
        v: p.v,
        e,
        k,
        at: q ? q.at + l : 0,
        lane,
        top,
        lim: 99,
        dx: 0,
        dy: 0,
        node: i === n - 1 ? (k > 0 ? e.b : e.a) : null,
        x: null,
      };
      P.push(o);
      if (!q) continue;
      o.dx = ((p.x - q.p.x) * e.unit) / l;
      o.dy = ((p.y - q.p.y) * e.unit) / l;
      if (q.dx || q.dy) {
        const a = Math.acos(clamp(o.dx * q.dx + o.dy * q.dy, -1, 1));
        if (a > 0.06)
          q.lim = Math.max(3.2, Math.sqrt((2.6 * (Math.min(l, q.at - (P[P.length - 3]?.at ?? 0), 9) + 5)) / a));
      }
      // A railway across the street.
      if (!e.kind)
        for (const s of this.rails.grid.get(Math.floor((p.x + q.p.x) / 128) * KEY + Math.floor((p.y + q.p.y) / 128)) ??
          []) {
          if (s.road.bridge) continue;
          const ax = q.p.x,
            ay = q.p.y,
            bx = p.x - ax,
            by = p.y - ay,
            cx = s.b.x - s.a.x,
            cy = s.b.y - s.a.y,
            D = bx * cy - by * cx;
          if (Math.abs(D) < 1e-6 || (s.road.tram && Math.abs(D) < 0.55 * Math.hypot(bx, by) * Math.hypot(cx, cy)))
            continue;
          const t = ((s.a.x - ax) * cy - (s.a.y - ay) * cx) / D,
            u = ((s.a.x - ax) * by - (s.a.y - ay) * bx) / D;
          if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            o.x ??= [];
            o.x.push({ at: q.at + l * t, v: Vector3.Lerp(q.v, p.v, t) });
          }
        }
    }
    return true;
  }
  _twins(n: StreetNode): StreetNode[] {
    return [
      n,
      ...(n.cut
        ? [-1, 0, 1].flatMap((i) =>
            [-1, 0, 1].flatMap((j) =>
              (this.cuts.get(cell(n.x, n.y) + i * KEY + j) ?? []).filter(
                (o) => o.T !== n.T && Math.abs(o.x - n.x) < 4 && Math.abs(o.y - n.y) < 4,
              ),
            ),
          )
        : []),
    ];
  }
  /** Chooses the next street at the end of a path. */
  _extend(c: Car, far: number) {
    const P = c.path;
    for (let i = 0; i < 30; i++) {
      const q = P[P.length - 1];
      if (q.at > c.s + far) return true;
      const n = q.k > 0 ? q.e.b : q.e.a,
        l: [Street, number, number][] = [];
      let sum = 0;
      for (const m of this._twins(n))
        for (const e of m.e) {
          if (e === q.e || (c.big && e.c > 4)) continue;
          const k = e.a === m ? 1 : -1;
          if (e.one && e.one !== k) continue;
          const p = e.p,
            z = p.length,
            dx = k > 0 ? p[2] - p[0] : p[z - 4] - p[z - 2],
            dy = k > 0 ? p[3] - p[1] : p[z - 3] - p[z - 1],
            a = (dx * q.dx + dy * q.dy) / (Math.hypot(dx, dy) || 1),
            to = k > 0 ? e.b : e.a;
          if (a < -0.8) continue;
          const w =
            (a > 0.7 ? 5 : 1.4) * Math.sqrt(DENS[e.c]) * (e.ramp ? 0.4 : 1) * (to.e.length < 2 && !to.cut ? 0.01 : 1);
          l.push([e, k, w]);
          sum += w;
        }
      if (!l.length) {
        c.end = !n.cut || !this.busy;
        return false;
      }
      let r = Math.random() * sum;
      const [e, k] =
        l.find((v) => {
          r -= v[2];
          return r <= 0;
        }) ?? l[0];
      if (!this._add(c, e, k)) return false;
      c.end = false;
    }
    return true;
  }
  _find(P: PathPoint[], s: number) {
    let a = 0,
      b = P.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (P[m].at <= s) a = m;
      else b = m;
    }
    return a;
  }
  _at(P: PathPoint[], s: number, out: Vector3) {
    const i = this._find(P, s),
      p = P[i],
      q = P[i + 1];
    return Vector3.LerpToRef(p.v, q.v, clamp((s - p.at) / (q.at - p.at || 1), 0, 1), out);
  }
  /** Puts a car on the road, with rounded corners. */
  _place(c: Car) {
    this._tmp ??= [0, 0, 0].map(() => new Vector3());
    const [A, B, C] = this._tmp;
    const P = c.path,
      h = KINDS[c.kind].axle,
      axle = (s: number, out: Vector3) => {
        const r = Math.min(3.5, 1 + c.v * 0.5 + 1);
        this._at(P, s - r, A);
        this._at(P, s + r, B);
        this._at(P, s, C);
        out
          .copyFrom(A)
          .addInPlace(B)
          .addInPlace(C)
          .scaleInPlace(1 / 3);
        B.subtractInPlace(A).normalize();
        C.copyFrom(out).normalize();
        Vector3.CrossToRef(C, B, A);
        A.normalize().scaleInPlace(c.o);
        out.addInPlace(A);
      };
    axle(c.s - c.len / 2 + h, c.a);
    axle(c.s - c.len / 2 - h, c.b);
    c.c.copyFrom(c.a).addInPlace(c.b).scaleInPlace(0.5);
    c.a.subtractToRef(c.b, c.f);
    c.f.normalize();
    c.u.copyFrom(c.c).normalize();
    Vector3.CrossToRef(c.u, c.f, c.r);
    c.r.normalize();
    Vector3.CrossToRef(c.f, c.r, c.u);
  }
  // ---------- coming and going ----------
  _free(c: Car) {
    for (const n of c.held) n.hold.delete(c);
    c.held.clear();
  }
  clear() {
    if (!this.list.length) return;
    for (const c of this.list) this._free(c);
    this.list = [];
    this.fill = 0;
    this.draw(null);
  }
  _far(alt: number) {
    return (Q.lite ? 220 : Q.big ? 430 : 320) + clamp(alt, 0, 400) * 0.6;
  }
  /** Puts one new car somewhere around the player, out of sight if it can. */
  _send(me: Vector3, R: number, first: boolean, cam?: Camera | null) {
    const [X, Y, unit] = must(this.spot, 'the place of the player'),
      r = first ? 25 + Math.sqrt(Math.random()) * (R - 25) : R * (0.35 + Math.random() * 0.65),
      w = Math.random() * Math.PI * 2,
      g = this.grid.get(cell(X + (Math.cos(w) * r) / unit, Y + (Math.sin(w) * r) / unit));
    if (!g) return;
    let sum = 0;
    for (const o of g) sum += o.m * DENS[o.e.c];
    let z = Math.random() * sum;
    const { e } =
      g.find((o) => {
        z -= o.m * DENS[o.e.c];
        return z <= 0;
      }) ?? g[0];
    if (e.len < 14 || Math.random() * 1500 > sum) return;
    const k = e.one || (Math.random() < 0.5 ? 1 : -1),
      q = Math.random(),
      heavy = e.c < 2 ? 0.16 : e.c < 4 ? 0.07 : 0,
      bus = e.T.town && e.c > 1 && e.c < 5 ? 0.05 : 0;
    const kind = q < heavy ? 4 : q < heavy + bus ? 5 : [0, 0, 0, 1, 1, 1, 2, 2, 3][(Math.random() * 9) | 0],
      K = KINDS[kind],
      c: Car = {
        real: kind === 0 && Math.random() < SHARE,
        kind,
        len: K.len,
        half: K.half,
        big: kind > 3,
        col: K.fixed
          ? [1, 1, 1]
          : kind === 5
            ? [
                [0.75, 0.16, 0.13],
                [0.16, 0.36, 0.62],
                [0.93, 0.92, 0.88],
                [0.2, 0.5, 0.32],
              ][(Math.random() * 4) | 0]
            : PAINT[(Math.random() * PAINT.length) | 0],
        lane: Math.random(),
        mood: 0.86 + Math.random() * 0.24,
        path: [],
        s: 0,
        v: 0,
        o: 0,
        idle: 0,
        end: false,
        need: 0,
        held: new Set<StreetNode>(),
        near: 0,
        honk: 0,
        a: new Vector3(),
        b: new Vector3(),
        c: new Vector3(),
        f: new Vector3(),
        u: new Vector3(),
        r: new Vector3(),
      };
    if (!this._add(c, e, k)) return;
    const L = c.path[c.path.length - 1].at;
    if (L < K.len + 6) return;
    c.s = K.len + 3 + Math.random() * (L - K.len - 5);
    if (!this._extend(c, 60) && c.end) return;
    const i = this._find(c.path, c.s);
    c.o = c.path[i + 1].lane;
    c.v = c.path[i + 1].top * 0.7;
    this._place(c);
    const d = Vector3.Distance(c.c, me);
    if (
      d < (first ? 14 : 45) ||
      (!first && d < R * 0.7 && cam && dot(c.c.subtract(cam.p), cam.f) > 0.45 * Vector3.Distance(c.c, cam.p))
    )
      return;
    for (const o of this.list) if (Vector3.DistanceSquared(o.c, c.c) < (o.len / 2 + c.len / 2 + 5) ** 2) return;
    if (this.trains.push(c.c, 4)) return;
    for (const p of c.path)
      if (p.node?.cross && p.at < c.s && p.at > c.s - c.len) {
        p.node.hold.set(c, p);
        c.held.add(p.node);
      }
    this.list.push(c);
    return true;
  }
  // ---------- driving ----------
  /** How far ahead of a car something is, or 1e9 if it is not in its way. */
  _ahead(c: Car, p: Vector3, w: number, far: number, back = 0.5) {
    const P = c.path;
    for (let i = this._find(P, c.s - back) + 1; i < P.length; i++) {
      const a = P[i - 1],
        b = P[i];
      if (a.at > c.s + far) break;
      const L = b.at - a.at,
        ax = a.v.x,
        ay = a.v.y,
        az = a.v.z,
        dx = (b.v.x - ax) / L,
        dy = (b.v.y - ay) / L,
        dz = (b.v.z - az) / L,
        x = p.x - ax,
        y = p.y - ay,
        q = p.z - az,
        z = x * dx + y * dy + q * dz;
      if (z < -1.5 || z > L + 1.5 || a.at + z < c.s - back) continue;
      const h = x * c.u.x + y * c.u.y + q * c.u.z - z * (dx * c.u.x + dy * c.u.y + dz * c.u.z);
      if (h > 3 || h < -2.5) continue;
      const rx = c.u.y * dz - c.u.z * dy,
        ry = c.u.z * dx - c.u.x * dz,
        rz = c.u.x * dy - c.u.y * dx,
        side = x * rx + y * ry + q * rz,
        o = b.e === P[this._find(P, c.s) + 1]?.e ? c.o : b.lane;
      if (Math.abs(side - o) < w) return a.at + z - c.s;
    }
    return 1e9;
  }
  /** May this car drive into the junction? Only together with cars whose ways do not cross its own. */
  _enter(c: Car, q: PathPoint, i: number) {
    const n = must(q.node, 'the junction');
    if (n.hold.has(c)) return true;
    const to = c.path[i + 1];
    if (!to) return false;
    const bend = q.dx * to.dy - q.dy * to.dx,
      me = { e: q.e, dx: q.dx, dy: q.dy, straight: Math.abs(bend) < 0.5 };
    if (c.idle < 9)
      for (const [o, h] of n.hold) {
        if (o === c || h.e === q.e) continue;
        if (me.straight && h.straight && h.dx * q.dx + h.dy * q.dy < -0.8) continue;
        return false;
      }
    n.hold.set(c, me);
    c.held.add(n);
    return true;
  }
  _drive(c: Car, dt: number, things: Vector3[]) {
    const P = c.path;
    if (P[P.length - 1].at - c.s < 110 && this.t > c.need) {
      if (!this._extend(c, 150)) c.need = this.t + 1;
    }
    const i0 = this._find(P, c.s),
      now = P[i0 + 1],
      brake = 2.6,
      see = 14 + (c.v * c.v) / (2 * brake) + c.v;
    let top = now.top * c.mood,
      room = P[P.length - 1].at - c.s - 4,
      why = 'end';
    for (const o of this.list) {
      if (o === c || Vector3.DistanceSquared(o.c, c.c) > (see + o.len) ** 2 || (dot(o.f, c.f) < -0.35 && !o.held.size))
        continue;
      const v = dot(o.c.subtract(c.c), c.f);
      if (v < 0) continue;
      const a =
        this._ahead(c, o.c, 1.7 + (dot(o.f, c.f) < 0.7 ? 1 : 0), see + 8, dot(o.f, c.f) > 0.7 ? c.len / 2 + 1 : 0.5) -
        (dot(o.f, c.f) > 0.7 ? o.len / 2 : 1.4 + o.len * 0.2);
      if (a > see) continue;
      const free = a - 2 - c.v * 0.55 + (Math.max(0, dot(o.f, c.f)) * o.v * o.v) / (2 * brake);
      if (free < room) {
        room = free;
        why = 'car';
        c.lead = o;
        c.gap = a;
      }
    }
    let man = false;
    for (const p of things) {
      const a = this._ahead(c, p, c.half + 0.75, see + 6) - 3;
      if (a < room) {
        room = a;
        why = 'way';
        man = true;
      }
    }
    let aside = 0;
    for (const [p, f] of this.trams) {
      const far = Vector3.DistanceSquared(p, c.c);
      if (far > (see + 10) ** 2) continue;
      if (far < 3600 && dot(f, c.f) < -0.8) {
        const x = dot(p.subtract(c.c), c.r),
          w = c.half + 1.6;
        if (Math.abs(x) < w) aside = x > 0 ? x - w : x + w;
      }
      const a = this._ahead(c, p, c.half + (dot(f, c.f) < -0.3 ? 0.5 : 1.2), see + 6) - 5;
      if (a < room) {
        room = a;
        why = 'tram';
      }
    }
    for (let i = i0 + 1; i < P.length - 1; i++) {
      const q = P[i],
        m = q.at - c.s;
      if (m > see) break;
      top = Math.min(top, Math.sqrt(q.lim * q.lim + 2 * brake * Math.max(0, m)));
      top = Math.min(top, Math.sqrt(P[i + 1].top ** 2 + 2 * brake * Math.max(0, m)));
      for (const x of q.x ?? []) {
        const a = x.at - c.s - 5;
        if (a > -3 && a < room && this._train(x.v)) {
          room = Math.max(0, a);
          why = 'train';
        }
      }
      const node = q.node,
        g = node && m > 0 ? this._lit(node) : null;
      if (node && g && !this._inside(P, i, g)) {
        const line = m - Math.min(node.wide, 7) - 2,
          s = this.lights.state(g, this.lights.side(g, q.dx, q.dy));
        if (line > -2 && line < room && (s === 'red' || (s === 'yellow' && line > (c.v * c.v) / (2 * brake)))) {
          room = Math.max(0, line);
          why = 'light';
        }
      }
      if (q.node?.cross && m > 0) {
        const line = m - Math.min(q.node.wide, 7) - 1.5,
          full = why === 'car' && must(c.lead, 'the car ahead').v < 1 && must(c.gap, 'the gap') < m + c.len + 4;
        if (line < room && line > -2 && !q.node.hold.has(c)) {
          const ask = 5 + ((c.v * c.v) / (2 * brake)) * (q.e.c < 5 ? 1.25 : 1) + (5 - q.e.c) * 2;
          if ((full && c.idle < 25) || line > ask || !this._enter(c, q, i)) {
            room = Math.max(0, line);
            why = 'cross';
          }
        }
      }
    }
    const want = Math.min(top, Math.sqrt(2 * (why === 'way' || why === 'car' ? 3.2 : brake) * Math.max(0, room)));
    c.v = want > c.v ? Math.min(want, c.v + (c.big ? 1.1 : 2.2) * dt) : Math.max(want, c.v - 9 * dt, 0);
    if (room < 0.15 && c.v < 1) c.v = 0;
    const ds = Math.min(c.v * dt, Math.max(0, P[P.length - 1].at - c.s - 3.6));
    c.s += ds;
    c.o +=
      ((aside ? clamp(c.o + aside, -now.e.w / 2 - 1.2, now.e.w / 2 + 1.2) : now.lane) - c.o) *
      (1 - Math.exp(-(aside ? ds * 1.5 + dt * 3 : ds) / 7));
    c.why = why;
    if (c.v < 0.4) {
      c.idle += dt;
      if (man && c.near < 25 && c.idle > 2.5 && this.t > c.honk) {
        c.honk = this.t + 5 + Math.random() * 6;
        this.on.honk(c);
      }
    } else c.idle = 0;
    for (const n of c.held) {
      const q = P.find((v) => v.node === n);
      if (!q || q.at + Math.min(n.wide, 7) < c.s - c.len || q.at - c.s > see + 30) {
        n.hold.delete(c);
        c.held.delete(n);
      }
    }
    while (P.length > 4 && P[2].at < c.s - c.len - 12) P.shift();
  }
  /** The traffic lights of a junction, if it has any. */
  _lit(n: StreetNode) {
    if (n.seen !== this.lights.version) {
      n.seen = this.lights.version;
      n.lit = this.lights.of(n.x, n.y);
    }
    return n.lit;
  }
  /** Big crossings have several junctions; only the first one has a stop line. */
  _inside(P: PathPoint[], i: number, g: Crossing) {
    for (let j = i - 1; j >= 0 && P[i].at - P[j].at < 45; j--) {
      const node = P[j].node;
      if (node) return this._lit(node) === g;
    }
    return false;
  }
  /** Is a train on this crossing, or about to be? */
  _train(v: Vector3) {
    for (const t of this.trains.list) {
      if (!t.outside && !t.cars[0].out) continue;
      for (const k of t.cars) {
        const x = v.subtract(k.c),
          l = x.length();
        if (l < 14 || (dot(x, k.f) > l * 0.6 && l < Math.max(14, t.v * 7 + 12))) return true;
      }
    }
    return false;
  }
  /** `me` is the player, counted from the Earth's centre, `things` what the cars brake for, `cam` where the camera is and looks. */
  update(
    dt: number,
    me: Vector3,
    alt: number,
    below: boolean,
    hour: number,
    weekend: boolean,
    things: (Vector3 | null | undefined)[],
    cam: Camera | null | undefined,
    frame: number,
  ) {
    this.t += dt;
    const d = me.normalizeToNew(),
      p = this.tunnels._spot(d);
    this.spot = p;
    this.lights.update(dt, me, !!p && alt < 300 && !below);
    if (!p || alt > 900 || below) {
      this.clear();
      return;
    }
    const R = this._far(alt);
    if (frame % 20 === 7) {
      const X = p[0] / EXT,
        Y = p[1] / EXT,
        tx = Math.floor(X),
        ty = Math.floor(Y),
        far = (k: number) => Math.max(Math.abs(Math.floor(k / N) - tx), Math.abs((k % N) - ty)) > 1;
      for (const T of [...this.tiles.values()]) if (far(T.k)) this._drop(T);
      for (const k of this.asked) if (far(k)) this.asked.delete(k);
      if (!this.busy && performance.now() > this.retry) {
        let best: [number, number, number] | null = null;
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++) {
            const x = tx + a,
              y = ty + b,
              e = Math.hypot(Math.max(0, x - X, X - x - 1), Math.max(0, y - Y, Y - y - 1));
            if (x >= 0 && y >= 0 && x < N && y < N && e < 0.35 && !this.asked.has(x * N + y) && (!best || e < best[0]))
              best = [e, x, y];
          }
        if (best) this._load(best[1], best[2]);
      }
    }
    if (!this.grid.size && !this.list.length) return;
    if (this.models.length < KINDS.length) {
      if (!this.paint) {
        this.paint = mat(this.scene, 'carPaint', '#ffffff', { spec: 0.45, power: 70 });
        if (this.pictures) fadeMaterial(this.paint);
      }
      this.glow ??= mat(this.scene, 'carLamp', '#000000', { emit: '#ffffff' });
      const m = model(this.scene, KINDS[this.models.length], this.paint, this.glow);
      const M: CarModel = { m, at: new Float32Array(64 * 16), col: new Float32Array(64 * 4), n: -1 };
      if (this.pictures) {
        M.key = carPicture(this.pictures, this.models.length, m[0]);
        M.flat = this.pictures.layer(M.key, { matrices: M.at, tints: M.col, near: FLAT });
      }
      this.models.push(M);
      return;
    } // one model per picture
    this.wait -= dt;
    if (this.wait < 0) {
      this.wait = 1.5;
      let n = 0;
      const r = Math.ceil(R / p[2] / CELL),
        cx = Math.floor(p[0] / CELL),
        cy = Math.floor(p[1] / CELL),
        b = busy(hour, weekend);
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++)
          if (i * i + j * j <= r * r)
            for (const o of this.grid.get((cx + i) * KEY + cy + j) ?? [])
              n += (o.m / 1000) * DENS[o.e.c] * (o.e.T.town ? 1 : 0.3) * (o.e.one ? 0.6 : 1);
      this.want = Math.min(Q.cars * Math.max(1, World.cars), n * b * World.cars, 63);
    }
    this.list = this.list.filter((c) => {
      c.near = Vector3.Distance(c.c, me);
      const unseen = c.near > 60 && (!cam || dot(c.c.subtract(cam.p), cam.f) < 0 || c.near > R * 0.8);
      if (c.near < R * 1.15 + 20 && !(unseen && (c.idle > (c.why === 'light' ? 70 : 40) || (c.end && c.idle > 4))))
        return true;
      this._free(c);
      return false;
    });
    const first = this.fill < 4;
    if (first && this.grid.size) this.fill += dt;
    if (this.list.length < this.want)
      for (let i = 0; i < (first ? 4 : 2); i++) if (this._send(me, R, first, cam)) break;
    let left = 14;
    for (const c of this.list) {
      if (!left) break;
      for (const q of c.path)
        if (q.p.due < this.t && q.at > c.s - 14 && q.at < c.s + 40 && left) {
          left--;
          this._fresh(q.p);
        }
    }
    this.trams = this.trains.list.flatMap((t) =>
      t.tram && (t.cars[0].near ?? Number.NaN) < R + 60
        ? t.cars.flatMap((k) => [-7, 0, 7].map((z) => [k.c.add(k.f.scale(z)), k.f]))
        : [],
    );
    const near = things.filter((v): v is Vector3 => !!v);
    for (const c of this.list) {
      this._drive(c, dt, near);
      this._place(c);
    }
  }
  /** Hands the places of all cars to the graphics card, after the player has moved. */
  draw(focus: Vector3 | null) {
    if (focus) this.lights.draw(focus);
    else this.lights.m?.setEnabled(false);
    const n = this.models.map(() => 0);
    if (focus) {
      const o = this.earth.pos.subtract(focus);
      for (const c of this.list) {
        if (c.real && this.real?.on) continue;
        const M = this.models[c.kind],
          i = n[c.kind]++;
        if (i > 63) continue;
        M.at.set(
          [
            c.r.x,
            c.r.y,
            c.r.z,
            0,
            c.u.x,
            c.u.y,
            c.u.z,
            0,
            c.f.x,
            c.f.y,
            c.f.z,
            0,
            c.c.x + o.x,
            c.c.y + o.y,
            c.c.z + o.z,
            1,
          ],
          i * 16,
        );
        M.col.set([...c.col, 1], i * 4);
      }
    }
    for (const [k, M] of this.models.entries()) {
      const [body, lamp] = M.m,
        on = n[k] > 0;
      if (M.flat) {
        const pictures = must(this.pictures, 'the pictures');
        pictures.commit(M.flat, Math.min(64, n[k]));
        body.impostorNear = pictures.ready(must(M.key, 'the picture of a car')) ? FLAT : 0;
      }
      if (body.isEnabled() !== on) {
        body.setEnabled(on);
        lamp.setEnabled(on);
      }
      if (!on) continue;
      if (M.n < 0) {
        body.thinInstanceSetBuffer('matrix', M.at, 16, false);
        body.thinInstanceSetBuffer('color', M.col, 4, false);
        lamp.thinInstanceSetBuffer('matrix', M.at, 16, false);
        M.n = 0;
      } else {
        body.thinInstanceBufferUpdated('matrix');
        body.thinInstanceBufferUpdated('color');
        lamp.thinInstanceBufferUpdated('matrix');
      }
      body.thinInstanceCount = lamp.thinInstanceCount = Math.min(64, n[k]);
    }
  }
  get meshes() {
    return this.models.filter((M) => M.m[0].isEnabled()).map((M) => M.m[0]);
  }
  /** The push that keeps something `w` metres wide out of the cars, or null. */
  push(p: Vector3, w: number) {
    for (const c of this.list) {
      if (c.near > 60 || Vector3.DistanceSquared(p, c.c) > 90) continue;
      const v = p.subtract(c.c),
        x = dot(v, c.r),
        y = dot(v, c.u),
        z = dot(v, c.f),
        a = c.half + w - Math.abs(x),
        b = c.len / 2 + w - Math.abs(z);
      if (a > 0 && b > 0 && y > -1.5 && y < (c.big ? 3 : 1.5))
        return a < b ? c.r.scale(x < 0 ? -a : a) : c.f.scale(z < 0 ? -b : b);
    }
    return null;
  }
}
