// Metro trains: they follow the real tracks through the tunnels, stop at the real stations, and you can ride them.
// The map has no timetables, so when they come is made up. Only the few trains around you exist. In Finland the trains above ground are the real ones (liveTrains.js).
import {
  Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  type StandardMaterial,
  TransformNode,
  Vector3,
} from '#core/babylon.ts';
import { Q, World } from '#core/quality.ts';
import { mat, tint } from '#world/models.ts';
import { addTo, must } from './geometry.ts';
import { type Fix, type LiveTrain, type LiveTrains, since } from './liveTrains.ts';
import { look } from './look.ts';
import type { Rails } from './rails.ts';
import type { Traffic } from './traffic.ts';
import type { Tunnels } from './tunnels.ts';
import type {
  Earth,
  Halting,
  Net,
  PlatformSpot,
  RailSquare,
  Station,
  TrackPoint,
  TrackSeg,
  Tunnel,
  TunnelSeg,
} from './types.ts';

/** One point of the way of a train, with the piece of track that leads to it. */
type Step = { v: Vector3; at: number; s: TrackSeg | null; T: Net; p: TrackPoint };
/** Where the straightest way goes on. */
type Onward = { s: TrackSeg; T: Net; p: TrackPoint };
type Carriage = {
  root: TransformNode;
  lamps: ReturnType<TransformNode['getChildMeshes']>;
  /** Closed, open on one side, open on the other. */
  body: Mesh[];
  c: Vector3;
  f: Vector3;
  u: Vector3;
  r: Vector3;
  q: Quaternion;
  shown: number;
  len: number;
  half: number;
  high: number;
  /** Above ground. */
  out?: boolean;
  near?: number;
  lit?: boolean;
};
type Shell = { key: string | number; cars: Carriage[] };
type Halt = { at: number; name: string; s: TrackSeg };
type Call = { t: number; h: Halt; side: number; shut?: boolean };
export type Train = Shell & {
  len: number;
  top: number;
  path: Step[];
  s: number;
  v: number;
  halts: Halt[];
  last: Halt | null;
  stop: Call | null;
  stuck: number;
  left: boolean;
  lost: boolean;
  outside: boolean;
  tram: boolean;
  goods: boolean;
  need: number;
  why?: string;
  /** How long it has been out of sight in a tunnel. */
  dark?: number;
  real?: LiveTrain | null;
  name?: string;
  /** Of a real train: where the last report puts it, which report that was, and how often it lay beside the path. */
  goal: number;
  seen?: Fix;
  off: number;
  asked?: Fix | null;
};
type Track = { s: TrackSeg; t: number; k: number; m: number };
type Events = { doors(train: Train, open: boolean): void; turned(train: Train): void };

const CAR = 16.6,
  CARS = 4,
  LEN = CAR * CARS,
  TOP = 19,
  ACC = 1.1,
  BRAKE = 1.15,
  WAIT = 14,
  FLOOR = 0.62,
  HALF = 1.3,
  LOCO = 18.9,
  LOCO_HALF = 1.49,
  DOORS = [-4, 4],
  COLOURS = ['#1f5fae', '#c0392b', '#1e8449', '#d9822b', '#7d3c98'];
// A freight locomotive is longer and wider than the wagons behind it (Bombardier Traxx: 18.9 m over the buffers, 2.98 m wide, 4.27 m high). Every car has its own len and half (width).
const lengthOf = (n: number, goods: boolean) => n * CAR + (goods ? LOCO - CAR : 0),
  dirOf = (lon: number, lat: number): [number, number, number] => {
    const a = (lon * Math.PI) / 180,
      b = (lat * Math.PI) / 180,
      c = Math.cos(b);
    return [c * Math.cos(a), Math.sin(b), c * Math.sin(a)];
  };
const dot = Vector3.Dot;

/** One carriage as a single mesh, with holes for the windows. `open` is the side whose doors are open: 1, -1 or 0. */
function carriage(scene: Scene, paint: StandardMaterial, colour: string, open: number) {
  const parts: Mesh[] = [],
    box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) => {
      const m = MeshBuilder.CreateBox('train', { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      parts.push(tint(m, c));
    },
    L = 8,
    SHELL = '#d5d9dc',
    DARK = '#2a2d33',
    SEAT = colour;
  box(2.6, 0.12, L * 2, 0, FLOOR - 0.06, 0, '#6b6f75');
  box(2.3, 0.25, L * 2 - 1, 0, 0.42, 0, DARK);
  for (const z of [-5.3, 5.3]) box(1.75, 0.4, 2.6, 0, 0.32, z, '#191b1f');
  box(2.5, 0.08, L * 2, 0, 3.12, 0, SHELL);
  box(1.7, 0.12, L * 2 - 1, 0, 3.2, 0, '#9aa0a6');
  for (const s of [-1, 1]) {
    const x = s * 1.27;
    box(0.06, 0.5, L * 2, x, 2.87, 0, SHELL);
    for (const [a, b] of [
      [-L, -4.75],
      [-3.25, 3.25],
      [4.75, L],
    ]) {
      const m = (a + b) / 2,
        w = b - a;
      box(0.06, 0.62, w, x, 1.18, m, SHELL);
      box(0.07, 0.4, w, x, 0.68, m, colour);
      for (const z of w > 5 ? [a + 0.1, m, b - 0.1] : [a + 0.1, b - 0.1]) box(0.06, 1.2, 0.2, x, 2.05, z, SHELL);
      box(0.46, 0.1, w - 0.5, s * 0.98, 1.06, m, SEAT);
      box(0.36, 0.4, w - 0.6, s * 1.02, 0.82, m, DARK);
      box(0.08, 0.5, w - 0.5, s * 1.18, 1.36, m, SEAT);
    }
    for (const z of DOORS)
      for (const q of [-1, 1]) {
        // two leaves for each door
        const o = open === s ? 0.72 : 0,
          dz = z + q * (0.375 + o),
          dx = x + (o ? s * 0.06 : -s * 0.01);
        box(0.05, 0.95, 0.74, dx, 1.09, dz, colour);
        box(0.05, 0.16, 0.74, dx, 2.55, dz, colour);
        for (const e of [-0.32, 0.32]) box(0.05, 0.95, 0.1, dx, 2.02, dz + e, colour);
      }
  }
  for (const z of [-L, L]) {
    box(2.56, 0.9, 0.08, 0, 1.05, z, colour);
    box(2.56, 0.45, 0.08, 0, 2.88, z, SHELL);
    for (const x of [-1.15, 0, 1.15]) box(x ? 0.26 : 0.1, 1.2, 0.08, x, 2.08, z, SHELL);
  }
  for (const z of [-2.9, 2.9]) for (const x of [-1.12, 1.12]) box(0.05, 2.4, 0.05, x, 1.85, z, '#e8c33a'); // beside the doors, out of the way of the camera
  const m = must(Mesh.MergeMeshes(parts, true, true), 'a carriage');
  m.name = 'train';
  m.material = paint;
  m.isPickable = false;
  m.setEnabled(false);
  return m;
}

// Freight trains: one locomotive and wagons of one or several kinds, as long as the wheels and hooks of real ones roughly are.
const GOODS = ['loco', 'box', 'box2', 'box3', 'tank', 'coal', 'van'],
  KINDS: Record<string, string[]> = {
    box: ['box', 'box2', 'box3'],
    tank: ['tank'],
    coal: ['coal'],
    mixed: ['box', 'box2', 'tank', 'coal', 'van', 'van'],
  },
  FREIGHT = 21;
function wagon(scene: Scene, paint: StandardMaterial, kind: string) {
  const parts: Mesh[] = [],
    add = (m: Mesh, x: number, y: number, z: number, c: string) => {
      m.position.set(x, y, z);
      parts.push(tint(m, c));
    },
    box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) =>
      add(MeshBuilder.CreateBox('train', { width: w, height: h, depth: d }, scene), x, y, z, c),
    DARK = '#2a2d33',
    RUST = '#6b4a3a';
  const loco = kind === 'loco',
    hook = loco ? 9.05 : 7.9;
  for (const z of [-5.3, 5.3]) box(1.75, 0.55, 2.6, 0, 0.38, z, '#191b1f');
  for (const z of [-hook, hook]) {
    box(0.3, 0.25, 0.8, 0, 0.8, z, DARK);
    if (!loco) box(2.5, 0.2, 0.2, 0, 0.85, z * 0.985, DARK);
  }
  if (loco) {
    const RED = '#b03a2e',
      GREY = '#b9bec2';
    box(2.9, 0.5, 17.9, 0, 0.95, 0, DARK);
    box(2.96, 1.4, 17.4, 0, 1.9, 0, RED);
    box(2.98, 0.12, 17.5, 0, 2.2, 0, '#f0eee6');
    box(2.86, 1.3, 16.8, 0, 3.25, 0, GREY);
    box(2.5, 0.24, 16.2, 0, 4, 0, '#8d9296');
    for (const z of [-4, 0, 4]) box(1.6, 0.275, 2.1, 0, 4.2375, z, DARK);
    for (const s of [-1, 1]) {
      box(2.5, 0.85, 0.08, 0, 3.2, s * 8.42, '#1b2733');
      box(2.98, 0.35, 0.3, 0, 0.9, s * 8.9, RED);
      for (const x of [-1.45, 1.45]) {
        box(0.06, 0.72, 0.9, x, 3.2, s * 7.5, '#1b2733');
        for (const z of [1.6, 4]) box(0.05, 0.75, 1.7, x, 3.2, s * z, '#777d82');
      }
    }
  } else if (kind.startsWith('box')) {
    // two containers, 6 m and 9 m long
    const boxes: Record<string, string[]> = {
        box: ['#1f6f8b', '#b5532a'],
        box2: ['#2f7d4f', '#8c2f2f'],
        box3: ['#c9a227', '#3a5a8c'],
      },
      [a, b] = boxes[kind];
    box(2.4, 0.25, 15.4, 0, 0.98, 0, RUST);
    for (const [d, z, c] of [
      [6, -4.65, a],
      [9, 3.15, b],
    ] as const) {
      box(2.44, 2.5, d, 0, 2.36, z, c);
      for (const x of [-1.24, 1.24])
        for (let q = -d / 2 + 0.4; q < d / 2; q += 1.1) box(0.05, 2.2, 0.35, x, 2.36, z + q, c);
    }
  } else if (kind === 'tank') {
    box(2.2, 0.25, 15.4, 0, 0.98, 0, DARK);
    for (const [d, l] of [
      [2.4, 13.6],
      [1.9, 14.4],
    ]) {
      const m = MeshBuilder.CreateCylinder('train', { diameter: d, height: l, tessellation: 14 }, scene);
      m.rotation.x = Math.PI / 2;
      m.bakeCurrentTransformIntoVertices();
      add(m, 0, 2.3, 0, '#cfd2d3');
    }
    box(0.8, 0.3, 1, 0, 3.55, 0, DARK);
    box(2.44, 0.5, 0.25, 0, 1.4, -4.5, DARK);
    box(2.44, 0.5, 0.25, 0, 1.4, 4.5, DARK);
  } else if (kind === 'coal') {
    box(2.5, 0.25, 15, 0, 0.98, 0, DARK);
    for (const x of [-1.22, 1.22]) {
      box(0.1, 1.7, 14.6, x, 1.95, 0, RUST);
      for (let z = -6.6; z < 7; z += 2.2) box(0.12, 1.7, 0.14, x * 1.03, 1.95, z, '#543a2e');
    }
    for (const z of [-7.25, 7.25]) box(2.5, 1.7, 0.1, 0, 1.95, z, RUST);
    box(2.3, 1.2, 14.3, 0, 1.9, 0, '#1d1d1f');
    box(1.3, 0.35, 13, 0, 2.6, 0, '#232326');
  } else {
    box(2.6, 2.4, 14.8, 0, 2.25, 0, '#7a4a35');
    box(2.3, 0.25, 14.8, 0, 3.5, 0, '#8d9296');
    for (const x of [-1.32, 1.32]) {
      box(0.06, 2.1, 3, x, 2.2, 0, '#8f5a42');
      box(0.08, 0.08, 7, x, 3.3, 0, DARK);
    }
  }
  const m = must(Mesh.MergeMeshes(parts, true, true), 'a wagon');
  m.name = 'wagon';
  m.material = paint;
  m.isPickable = false;
  m.setEnabled(false);
  return m;
}

export class Trains {
  scene: Scene;
  earth: Earth;
  tunnels: Tunnels;
  rails: Rails;
  on: Events;
  list: Train[] = [];
  /** Carriages of trains that are gone, to use again. */
  pool = new Map<string | number, Shell[]>();
  t = 0;
  wait = 0;
  /** The carriages of each colour: closed and with the doors open. */
  models: Mesh[][] = [];
  _up = new Vector3();
  goods?: Map<string, Mesh>;
  paint?: StandardMaterial;
  white?: StandardMaterial;
  red?: StandardMaterial;
  made?: number;
  /** How many models are made. */
  ready?: number;
  /** Time until the trains around are looked at again. */
  ask?: number;
  me?: Vector3;
  below?: boolean;
  rider?: Train;
  real?: boolean;
  /** The end of the piece of path that was looked at last. */
  private _hit?: Step;
  log?: string[];
  // set by the game
  left: (q: TrackSeg) => boolean = () => false;
  share?: number;
  live?: LiveTrains;
  traffic?: Traffic;
  constructor(scene: Scene, earth: Earth, tunnels: Tunnels, rails: Rails, on: Events) {
    this.scene = scene;
    this.earth = earth;
    this.tunnels = tunnels;
    this.rails = rails;
    this.on = on;
  }
  // ---------- the tracks ----------
  _net(T: Net) {
    if (T.adj) return T.adj;
    const adj = new Map<TrackPoint, TrackSeg[]>();
    T.adj = adj;
    for (const s of T.segs) if (!s.road.open) for (const p of [s.a, s.b]) addTo(adj, p, s);
    T.ends = [...adj].filter(([, l]) => l.length === 1).map(([p]) => p);
    return adj;
  }
  *_nets(): Generator<Net> {
    yield* this.tunnels.list.values();
    yield* this.rails.list.values();
  }
  /** The straightest way on from the last point of a path, also into the next square of the map. */
  _next(e: Pick<Step, 's' | 'p' | 'T'>): Onward | null {
    const s0 = must(e.s, 'the track behind'),
      k0 = s0.b === e.p ? 1 : -1,
      dx = s0.dx * k0,
      dy = s0.dy * k0;
    let best = null as (Onward & { q?: number; m?: number }) | null;
    const look1 = (T: Net, p: TrackPoint, far = 0) => {
      for (const s of this._net(T).get(p) ?? []) {
        if (s === s0 || !!s.road.tram !== !!s0.road.tram) continue;
        const k = s.a === p ? 1 : -1,
          q = (s.dx * dx + s.dy * dy) * k - far * 0.03;
        if (q > 0.75 && (!best || q > (best.q ?? Number.NaN))) best = { q, s, T, p: k > 0 ? s.b : s.a };
      }
    };
    look1(e.T, e.p);
    if (!best)
      for (const T of this._nets()) {
        if (T === e.T || !T.segs[0]?.road.rail) continue;
        this._net(T);
        for (const p of must(T.ends, 'the ends of the tracks')) {
          const x = Math.abs(p.x - e.p.x),
            y = Math.abs(p.y - e.p.y);
          if (x < 6 && y < 6 && (T.out || e.T.out || Math.abs(p.h - e.p.h) < 2.5)) look1(T, p, x + y);
        }
      }
    // A side track that joins the main line somewhere in the middle of a piece.
    if (!best && e.T.out)
      for (const s of this.rails.grid.get(Math.floor(e.p.x / 64) * 2e6 + Math.floor(e.p.y / 64)) ?? []) {
        if (s.road === s0.road || !!s.road.tram !== !!s0.road.tram) continue;
        const c = s.dx * dx + s.dy * dy,
          { t, e: m } = this.tunnels._near(s, e.p.x, e.p.y),
          p = c > 0 ? s.b : s.a,
          T = this.rails.list.get(s.T ?? '');
        if (
          Math.abs(c) > 0.93 &&
          m * s.unit < 2.5 &&
          T &&
          (!best || m < (best.m ?? Number.NaN)) &&
          (c > 0 ? t < 0.98 : t > 0.02)
        )
          best = { m, s, T, p };
      }
    return best;
  }
  _push(path: Step[], s: TrackSeg, T: Net, p: TrackPoint) {
    const e = path[path.length - 1];
    if (!p.v) {
      if (!p.h) p.h = e?.p.h || must(this.me, 'the player').length();
      p.v = new Vector3(...p.d).scaleInPlace(p.h);
    } // the exact height of an outside track is worked out when a train comes near
    path.push({
      v: p.v,
      at: e ? e.at + (T.out ? Math.hypot(p.x - e.p.x, p.y - e.p.y) * s.unit : Vector3.Distance(e.v, p.v)) : 0,
      s,
      T,
      p,
    });
  }
  /** Makes a path at least `far` metres longer, as long as there is track. */
  _extend(path: Step[], far: number) {
    const to = path[path.length - 1].at + far;
    for (let i = 0; i < 400 && path[path.length - 1].at < to; i++) {
      const n = this._next(path[path.length - 1]);
      if (!n) return false;
      this._push(path, n.s, n.T, n.p);
    }
    return true;
  }
  _turn(path: Step[]): Step[] {
    const n = path.length,
      end = path[n - 1].at;
    return path.map((_, i) => {
      const e = path[n - 1 - i];
      return { ...e, at: end - e.at, s: i ? path[n - i].s : null, T: i ? path[n - i].T : e.T };
    });
  }
  /** Where on its path a train has to stop: with its middle at the station. One station can be marked on several pieces of track; the closest counts. */
  _halts(t: Train, from = -0.6) {
    if (t.goods) {
      t.halts = [];
      return;
    } // freight trains run through
    const all: Halt[] = [],
      P = t.path;
    for (let i = 1; i < P.length; i++) {
      const s = P[i].s;
      if (!s?.halt) continue;
      const at =
          P[i - 1].at +
          (P[i].at - P[i - 1].at) * (s.b === P[i].p ? must(s.haltT, 'the stop') : 1 - must(s.haltT, 'the stop')),
        l = all.at(-1);
      if (l && ((l.name === s.halt && at - l.at < 280) || at - l.at < 90)) {
        if (must(s.haltM, 'the stop') < must(l.s.haltM, 'the stop')) Object.assign(l, { at, name: s.halt, s });
      } else all.push({ at, name: s.halt, s });
    }
    // At a station you have been to, the train stops right where the platform spot is.
    for (const net of [this.tunnels, this.rails])
      for (const st of net.stations()) {
        const spot = st.at;
        if (!spot) continue;
        const i = P.findIndex((e, k) => k > 0 && e.s === spot.q);
        if (i < 0) continue;
        const at = P[i - 1].at + (P[i].at - P[i - 1].at) * (spot.q.b === P[i].p ? spot.t : 1 - spot.t),
          old = all.find((h) => h.name === st.name && Math.abs(h.at - at) < 300);
        if (old) Object.assign(old, { at, s: spot.q });
        else {
          all.push({ at, name: st.name, s: spot.q });
          all.sort((a, b) => a.at - b.at);
        }
      }
    const gone = t.last;
    t.halts = all.filter(
      (h) => h.at + t.len / 2 > t.s + from && !(gone && h.name === gone.name && Math.abs(h.at - gone.at) < 280),
    );
  }
  /** Trains keep to the side of their country where two tracks lie side by side. */
  _way(q: TrackSeg): number {
    if (q.road.way) return q.road.way;
    const g = q.out ? this.rails.grid : this.tunnels.grid,
      find = (z: number) =>
        [2.8, 3.8, 5, 6.5].some((m) => {
          const x = q.a.x - ((q.dy * m) / q.unit) * z,
            y = q.a.y + ((q.dx * m) / q.unit) * z;
          return (g.get(Math.floor(x / 64) * 2e6 + Math.floor(y / 64)) ?? []).some(
            (o) =>
              o.road !== q.road &&
              o.road.rail &&
              Math.abs(o.dx * q.dx + o.dy * q.dy) > 0.9 &&
              (q.out || Math.abs(o.a.h - q.a.h) < 2) &&
              this.tunnels._near(o, x, y).e < 0.9 / q.unit,
          );
        });
    const right = find(1),
      left = find(-1),
      k = left && !right ? 1 : right && !left ? -1 : 0;
    let way: number;
    if (!k) way = Math.random() < 0.5 ? 1 : -1;
    else way = this.left(q) ? -k : k; // map y points south, so +1 is the right-hand side
    q.road.way = way;
    return way;
  }
  /** True if a train on this path would meet another one head-on. */
  _meets(path: Step[]) {
    const on = new Map<TrackSeg, boolean>();
    for (const e of path) if (e.s) on.set(e.s, e.s.b === e.p);
    return this.list.some((t) =>
      t.path.some((e) => e.s && e.at > t.s - t.len && on.has(e.s) && on.get(e.s) !== (e.s.b === e.p)),
    );
  }
  // ---------- coming and going ----------
  _paint() {
    if (!this.paint) {
      this.paint = mat(this.scene, 'trainPaint', '#ffffff', { spec: 0.25 });
      this.paint.emissiveColor.set(0.34, 0.33, 0.3);
      this.paint.backFaceCulling = false;
      this.white = mat(this.scene, 'trainLamp', '#000000', { emit: '#fff4d6' });
      this.red = mat(this.scene, 'trainTail', '#000000', { emit: '#e0312a' });
    }
  }
  _make(n: number, goods = false, colour = -1): Shell {
    const key = goods ? `g${n}` : colour < 0 ? n : `${n}c${colour}`,
      old = this.pool.get(key)?.pop();
    if (old) return old;
    if (goods) return this._makeGoods(n);
    if (colour < 0) this.made = (this.made ?? -1) + 1;
    const c = colour < 0 ? must(this.made, 'the number of trains') : colour,
      M = this.models[c % COLOURS.length];
    return {
      key,
      cars: Array.from({ length: n }, (_, i): Carriage => {
        const root = new TransformNode('trainCar', this.scene),
          put = (m: Mesh) => {
            m.parent = root;
            m.isPickable = false;
            return m;
          },
          turn = new Quaternion();
        root.rotationQuaternion = turn;
        const lamp = (
          w: number,
          h: number,
          d: number,
          x: number,
          y: number,
          z: number,
          material: StandardMaterial | undefined,
        ) => {
          const m = put(MeshBuilder.CreateBox('trainLight', { width: w, height: h, depth: d }, this.scene));
          m.position.set(x, y, z);
          m.material = must(material, 'the paint of the lamps');
        };
        lamp(0.3, 0.03, 14, 0, 3.05, 0, this.white);
        if (!i || i === n - 1)
          for (const x of [-0.85, 0.85]) lamp(0.32, 0.16, 0.05, x, 0.95, i ? -8.05 : 8.05, i ? this.red : this.white);
        return {
          root,
          lamps: root.getChildMeshes(),
          body: M.map((m) => {
            const q = put(m.clone('train'));
            q.setEnabled(false);
            return q;
          }),
          c: new Vector3(),
          f: new Vector3(),
          u: new Vector3(),
          r: new Vector3(),
          q: turn,
          shown: -1,
          len: CAR,
          half: HALF,
          high: 3,
        };
      }),
    };
  }
  _makeGoods(n: number): Shell {
    const names = Object.keys(KINDS),
      kinds = KINDS[names[(Math.random() * names.length) | 0]],
      wagons = must(this.goods, 'the wagons');
    return {
      key: `g${n}`,
      cars: Array.from({ length: n }, (_, i): Carriage => {
        const root = new TransformNode('trainCar', this.scene),
          body = must(wagons.get(i ? kinds[(Math.random() * kinds.length) | 0] : 'loco'), 'a wagon').clone('wagon'),
          lamps: Mesh[] = [],
          turn = new Quaternion();
        root.rotationQuaternion = turn;
        body.parent = root;
        body.isPickable = false;
        body.setEnabled(true);
        if (!i || i === n - 1)
          for (const x of [-0.85, 0.85]) {
            const m = MeshBuilder.CreateBox('trainLight', { width: 0.3, height: 0.2, depth: 0.05 }, this.scene);
            m.parent = root;
            m.isPickable = false;
            m.position.set(x, i ? 1.15 : 1.4, i ? -8 : 8.76);
            m.material = must(i ? this.red : this.white, 'the paint of the lamps');
            lamps.push(m);
          }
        return {
          root,
          lamps,
          body: [body],
          c: new Vector3(),
          f: new Vector3(),
          u: new Vector3(),
          r: new Vector3(),
          q: turn,
          shown: 0,
          len: i ? CAR : LOCO,
          half: i ? HALF : LOCO_HALF,
          high: i ? 3 : 4.3,
        };
      }),
    };
  }
  /** Sends a train towards a station, from far enough away that you do not see it appear. */
  _send(h: Halting<TrackSeg, Net>, me: Vector3) {
    for (const w of [this._way(h.s), -this._way(h.s)]) {
      const back: Step[] = [];
      this._push(back, h.s, h.T, w > 0 ? h.s.b : h.s.a);
      this._push(back, h.s, h.T, w > 0 ? h.s.a : h.s.b);
      this._extend(back, 300);
      const path = this._turn(back),
        end = path[path.length - 1].at;
      if (end < LEN * 1.5 + 8) continue;
      const at = (s: number) => this._at(path, s),
        from = at(LEN + 2);
      if (Vector3.Distance(from, me) < 100 || Vector3.Distance(at(LEN / 2), me) < 100) continue;
      if (
        this.list.some((t) =>
          t.cars.some((c) => Math.min(Vector3.Distance(c.c, from), Vector3.Distance(c.c, at(1))) < 90),
        )
      )
        continue;
      const t: Train = Object.assign(this._make(CARS), {
        len: LEN,
        top: TOP,
        path,
        s: LEN + 2,
        v: TOP * 0.8,
        halts: [],
        last: null,
        stop: null,
        stuck: 0,
        left: false,
        lost: false,
        outside: false,
        tram: false,
        goods: false,
        need: 0,
        goal: 0,
        off: 0,
      });
      this._extend(path, 1200);
      if (this._meets(path)) {
        this._gone(t);
        continue;
      }
      this._halts(t);
      this._place(t);
      this.list.push(t);
      return true;
    }
    return false;
  }
  /** The platform you stand on, if no train is on its way to it. */
  _mine(me: Vector3): Halting<TrackSeg, Tunnel> | null {
    let at = null as PlatformSpot | null,
      near = 45;
    for (const st of this.tunnels.stations()) {
      if (!st.at?.q || (this.real && !st.metro)) continue;
      const e = Vector3.Distance(st.at.d.scale(st.at.r), me);
      if (e < near) {
        near = e;
        at = st.at;
      }
    }
    if (!at || (at.q.next ?? 0) > this.t) return null;
    const spot = at;
    if (this.list.some((t) => t.stop?.h.s === spot.q || t.halts.some((h) => h.s === spot.q && h.at - t.s < 500)))
      return null;
    if (!this.tunnels.list.has(spot.T?.key ?? '')) spot.T = this._tunnelOf(spot.q);
    return spot.T ? { s: spot.q, T: spot.T } : null;
  }
  _tunnelOf(q: TrackSeg) {
    return [...this.tunnels.list.values()].find((T) => T.segs.includes(q as TunnelSeg));
  }
  /** Sends a train along the tracks above ground, starting far away or in a tunnel. */
  _sendOut(me: Vector3, full: boolean, tram = false) {
    const p = this.tunnels._spot(me.normalizeToNew());
    if (!p) return;
    const l: TrackSeg[] = [],
      R = Math.ceil(320 / p[2] / 64),
      cx = Math.floor(p[0] / 64),
      cy = Math.floor(p[1] / 64);
    for (let i = -R; i <= R; i++)
      for (let j = -R; j <= R; j++) {
        const g = this.rails.grid
          .get((cx + i) * 2e6 + cy + j)
          ?.filter((s) => !!s.road.tram === tram && (!this.real || tram || s.road.metro));
        if (g?.length) l.push(g[(Math.random() * g.length) | 0]);
      }
    if (!l.length) return;
    // A quiet line gets one train, a busy one more. The station you stand at comes first.
    const roads = new Set(l.map((s) => s.road)).size,
      most = tram || roads > 8 ? 9 : roads < 4 ? 1 : 2;
    if (this.list.filter((t) => t.outside && t.tram === tram && !t.real).length >= most) full = true;
    let st: ReturnType<Rails['platform']> | Station<TrackSeg, RailSquare> | null = null,
      near = 260;
    for (const q of this.rails.stations()) {
      if (!q.at || q.tram !== tram || (this.real && !tram && !q.metro)) continue;
      const e = Vector3.Distance(q.at.d.scale(q.at.r), me);
      if (e < near) {
        near = e;
        st = q;
      }
    }
    const first = st?.at?.q;
    if (
      first &&
      ((first.next ?? 0) > this.t ||
        this.list.some(
          (t) =>
            t.stop?.h.s === first ||
            t.halts.some((h) => h.s.road === first.road || (h.name === first.halt && h.s === first)),
        ))
    )
      st = null;
    if (full && (!st || this.list.length > (tram ? 11 : 7))) return;
    for (let k = 0; k < (full ? 2 : 4); k++) {
      const s: TrackSeg = k < 2 && st ? must(first, 'the track of the station') : l[(Math.random() * l.length) | 0],
        T: RailSquare | undefined = this.rails.list.get(s.T ?? '');
      if (!T) continue;
      const goods =
          !tram &&
          !s.road.metro &&
          !s.road.slow &&
          !(k < 2 && st) &&
          !this.list.some((t) => t.goods) &&
          Math.random() < (this.share ?? (T.spurs ? 0.5 : 0.2)),
        n = tram
          ? 2
          : s.road.metro
            ? CARS
            : s.road.slow
              ? 3
              : goods
                ? Q.lite
                  ? 9
                  : 13 + ((Math.random() * 3) | 0) * 3
                : 6,
        away = tram ? 230 : goods ? 650 : 480,
        len = lengthOf(n, goods),
        w = this._way(s) * (k === 1 && st ? -1 : 1),
        back: Step[] = [];
      this._push(back, s, T, w > 0 ? s.b : s.a);
      this._push(back, s, T, w > 0 ? s.a : s.b);
      this._extend(back, (tram ? 300 + Math.random() * 260 : (goods ? 1000 : 900) + Math.random() * 300) + len);
      const hid = back.findIndex((e, i) => i && !e.T.out && e.at > 60);
      if (hid > 0) {
        const to = back[hid].at + len + 20;
        let i = hid;
        while (i < back.length - 1 && back[i].at < to) i++;
        if (back[i].at >= to - 25) back.length = i + 1;
      } // it can wait inside a tunnel, where nobody sees it
      const path = this._turn(back),
        end = path[path.length - 1].at;
      if (end < len + 40) continue;
      const from = this._at(path, len + 2),
        e = must(
          path.find((q) => q.at > len + 2),
          'the track under the front',
        );
      if (
        Vector3.Distance(from, me) < (e.T.out ? away : 90) ||
        Vector3.Distance(this._at(path, 1), me) < (e.T.out ? away : 60)
      )
        continue;
      const mid = this._at(path, len / 2);
      if (
        this.list.some((t) =>
          t.cars.some(
            (c) =>
              Vector3.DistanceSquared(c.c, mid) < (tram ? 130 : 260) ** 2 &&
              this._ahead({ path, s: 0 }, c.c, 2.2) < 400,
          ),
        )
      )
        continue;
      const top = goods ? FREIGHT : tram ? 12 : s.road.metro ? TOP : s.road.slow ? 13 : 31,
        t: Train = Object.assign(this._make(n, goods), {
          len,
          top,
          path,
          s: len + 2,
          v: top * 0.8,
          halts: [],
          last: null,
          stop: null,
          stuck: 0,
          left: false,
          lost: false,
          outside: true,
          tram,
          goods,
          need: 0,
          goal: 0,
          off: 0,
        }),
        far = this._extend(path, goods ? 1500 : 900);
      if ((goods && !far && !this.rails.busy) || this._meets(path)) {
        this._gone(t);
        continue;
      }
      this._halts(t);
      this._place(t);
      this.list.push(t);
      return true;
    }
  }
  _gone(t: Shell) {
    for (const c of t.cars) c.root.setEnabled(false);
    const l = this.pool.get(t.key),
      old = { key: t.key, cars: t.cars };
    if (l) l.push(old);
    else this.pool.set(t.key, [old]);
  }
  /** Takes away the kinds that were switched off. */
  only() {
    this.list = this.list.filter((t) => {
      if (t.tram ? World.trams : World.trains) return true;
      this._gone(t);
      return false;
    });
  }
  clear() {
    if (!this.list.length) return;
    for (const t of this.list) this._gone(t);
    this.list = [];
  }
  // ---------- moving ----------
  _at(path: Step[], s: number) {
    let a = 0,
      b = path.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (path[m].at <= s) a = m;
      else b = m;
    }
    const p = path[a],
      q = path[b];
    this._hit = q;
    return Vector3.Lerp(p.v, q.v, Math.min(1, Math.max(0, (s - p.at) / (q.at - p.at || 1))));
  }
  _place(t: Train) {
    let end = t.s;
    for (const c of t.cars) {
      const m = end - c.len / 2,
        a = this._at(t.path, m + 5.3);
      end -= c.len;
      c.out = this._hit?.T.out === true;
      const b = this._at(t.path, m - 5.3);
      c.c = a.add(b).scaleInPlace(0.5);
      c.f = a.subtractInPlace(b).normalize();
      c.u = c.c.normalizeToNew();
      c.r = Vector3.Cross(c.u, c.f).normalize();
      c.q.copyFrom(look(c.f, c.u));
    }
  }
  /** A point in the space of one carriage: to the right, up and forward. */
  local(c: Carriage, p: Vector3) {
    const v = p.subtract(c.c);
    return new Vector3(dot(v, c.r), dot(v, c.u), dot(v, c.f));
  }
  world(c: Carriage, x: number, y: number, z: number) {
    return c.c.add(c.r.scale(x)).addInPlace(c.u.scale(y)).addInPlace(c.f.scale(z));
  }
  /** How far along the track ahead of a train something is, or 1e9 if it is not on that track. */
  _ahead(t: Pick<Train, 'path' | 's'>, p: Vector3, w: number) {
    const P = t.path;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1],
        b = P[i];
      if (b.at < t.s) continue;
      if (a.at > t.s + 230) break;
      const L = b.at - a.at || 1,
        d = b.v.subtract(a.v).scaleInPlace(1 / L),
        v = p.subtract(a.v),
        z = dot(v, d);
      if (z < -1 || z > L + 1 || a.at + z < t.s - 1) continue;
      const u = this._up.copyFrom(a.v).normalize(),
        y = dot(v, u);
      if (Math.abs(y) < 3 && v.lengthSquared() - z * z - y * y < w * w) return a.at + z - t.s;
    }
    return 1e9;
  }
  _drive(t: Train, dt: number, things: Vector3[]) {
    if (t.real) {
      this._follow(t, dt, things);
      return;
    }
    if (t.stop) {
      t.stop.t -= dt;
      if (t.stop.t < 1.2 && !t.stop.shut) {
        t.stop.shut = true;
        this.on.doors(t, false);
      }
      if (t.stop.t > 0) return;
      const last = t.stop.h;
      t.last = last;
      t.halts = t.halts.filter((h) => h !== last);
      last.s.next = this.t + 32;
      t.stop = null;
      t.left = false;
    }
    const end = () => t.path[t.path.length - 1].at;
    if (end() - t.s < 900 && this.t > t.need) {
      if (!this._extend(t.path, 500)) t.need = this.t + 1;
      this._halts(t);
    }
    const h = t.halts.find((q) => q.at + t.len / 2 > t.s - 0.5);
    let room = end() - 1 - t.s,
      why = 'end',
      foe = null as Train | null;
    if (h && (h.at + t.len / 2 - t.s < room || (t.need > this.t && h.at < end()))) {
      room = Math.min(room, h.at + t.len / 2 - t.s);
      why = 'halt';
    } // where the track ends just after a station, it stops a little early
    // It brakes for whatever is on the track ahead.
    for (const p of things) {
      const a = this._ahead(t, p, t.cars[0].half + 0.1);
      if (a < 215 && a - 4 < room) {
        room = Math.max(0, a - 4);
        why = 'way';
      }
    }
    for (const o of this.list)
      if (o !== t)
        for (const c of [o.cars[0], o.cars[o.cars.length - 1]]) {
          if (Vector3.DistanceSquared(c.c, t.cars[0].c) > 57600) continue;
          const a = this._ahead(t, c.c, 1.9) - c.len / 2;
          if (a < 215 && a - 8 < room) {
            room = Math.max(0, a - 8);
            why = 'way';
            foe = o;
          }
        }
    let top = t.top;
    if (t.tram) {
      const f = t.cars[0].f,
        p = t.cars[0].c;
      for (const c of this.traffic?.list ?? []) {
        if (Vector3.DistanceSquared(c.c, p) > 3600) continue;
        const same = dot(c.f, f),
          a = this._ahead(t, c.c, same < -0.5 ? 0.9 : 1.9) - (Math.abs(same) > 0.6 ? c.len / 2 : 1.2);
        if (a > -1 && a < 60 && a - 2.5 < room) {
          room = Math.max(0, a - 2.5);
          why = 'car';
        }
      }
      for (const m of [2, 14]) {
        const a = this._at(t.path, t.s + m),
          b = this._at(t.path, t.s + m + 9),
          k = dot(b.subtractInPlace(a).normalize(), f);
        if (k < 0.97) top = Math.min(top, k < 0.85 ? 4 : 6.5);
      } // slowly around the corner
    }
    t.why = why;
    t.v = Math.min(
      Math.max(top, t.v - 1.6 * dt),
      t.v + (t.goods ? 0.3 : ACC) * dt,
      Math.sqrt(2 * (why === 'way' || why === 'car' ? 3 : BRAKE) * Math.max(0, room)),
    );
    t.s += Math.min(t.v * dt, Math.max(0, room));
    if (h && why === 'halt' && room < 0.25) {
      t.v = 0;
      t.stuck = 0;
      t.stop = { t: WAIT, h, side: this._door(t, h) };
      this.on.doors(t, true);
    } else if (why !== 'halt' && room < 1.5 && t.v < 1.8) {
      t.v = 0;
      t.stuck += dt;
      const shy =
        foe &&
        t.stuck > 3 &&
        foe.stuck > 2 &&
        !foe.stop &&
        t !== this.rider &&
        (foe === this.rider || this.list.indexOf(t) > this.list.indexOf(foe)) &&
        dot(t.cars[0].f, foe.cars[0].f) < -0.5; // two trains nose to nose: one of them makes room
      if (shy && Math.min(...t.cars.map((c) => c.near ?? 0)) > 130) t.lost = true;
      else if (why === 'car') {
        if (t.stuck > 40 && t !== this.rider && Math.min(...t.cars.map((c) => c.near ?? 0)) > 110) t.lost = true;
      } else if (
        shy ||
        (t.stuck > (why === 'end' ? 9 : 25) && !(why === 'end' && (this.tunnels.busy || this.rails.busy)))
      )
        if (t.cars[0].out && t !== this.rider && Math.min(...t.cars.map((c) => c.near ?? 0)) > (t.tram ? 130 : 420))
          t.lost = true;
        else this._back(t);
    } else t.stuck = 0;
    while (t.path.length > 4 && t.path[2].at < t.s - t.len - 60) t.path.shift();
  }
  /** Goes back the way it came. */
  _back(t: Train) {
    const old = t.path[t.path.length - 1].at;
    t.path = this._turn(t.path);
    t.s = old - t.s + t.len;
    t.stuck = 0;
    t.need = 0;
    t.last = null;
    this._halts(t, 3);
    this.on.turned(t);
  }
  /** Which side of the train the platform is on, seen in driving direction. */
  _door(t: Train, h: Halt) {
    const T = this.tunnels,
      q = h.s as TunnelSeg;
    if (q.out) return this.local(t.cars[1] ?? t.cars[0], this.me ?? (t.cars[1] ?? t.cars[0]).c).x >= 0 ? 1 : -1;
    const a = T._side(q, 1),
      b = T._side(q, -1),
      m = this.local(t.cars[1] ?? t.cars[0], this.me ?? (t.cars[1] ?? t.cars[0]).c).x,
      k = dot(new Vector3(...q.b.d).subtractInPlace(new Vector3(...q.a.d)), t.cars[1].f) > 0 ? 1 : -1;
    return a && b ? (m >= 0 ? 1 : -1) : a ? k : b ? -k : m >= 0 ? 1 : -1;
  }
  // ---------- real trains ----------
  /** The tracks around a real train's place, best first. GPS cannot tell two tracks side by side apart, so the side of the country decides. */
  _spots(q: LiveTrain, way: [number, number]) {
    const p = must(this.tunnels._spot(new Vector3(...dirOf(q.fix.lon, q.fix.lat))), 'the place of a train'),
      l: Track[] = [],
      cx = Math.floor(p[0] / 64),
      cy = Math.floor(p[1] / 64),
      R = Math.ceil(26 / p[2] / 64);
    for (const g of [this.rails.grid, this.tunnels.grid])
      for (let i = -R; i <= R; i++)
        for (let j = -R; j <= R; j++)
          for (const s of g.get((cx + i) * 2e6 + cy + j) ?? []) {
            if (!s.road.rail || s.road.open || s.road.tram || s.road.metro || l.some((o) => o.s === s)) continue;
            const c = s.dx * way[0] - s.dy * way[1],
              { t, e } = this.tunnels._near(s, p[0], p[1]),
              m = e * s.unit;
            if (m > 25 || Math.abs(c) < 0.55) continue;
            const k = c > 0 ? 1 : -1;
            l.push({ s, t, k, m: m + (s.road.way ?? this._way(s)) * -k * 1.5 });
          }
    return l.sort((a, b) => a.m - b.m).slice(0, 6);
  }
  _netOf(s: TrackSeg): Net | undefined {
    return s.out ? this.rails.list.get(s.T ?? '') : this._tunnelOf(s);
  }
  /** How far along its path the last report puts a train, or null if the report lies beside the path. */
  _along(t: Train, p: [number, number, number]) {
    let best: { m: number; at: number } | null = null;
    for (let i = 1; i < t.path.length; i++) {
      const a = t.path[i - 1],
        b = t.path[i],
        s = b.s;
      if (!s || b.at < t.s - 500 || a.at > t.s + 1500) continue;
      const { t: f, e } = this.tunnels._near(s, p[0], p[1]),
        m = e * s.unit;
      if (!best || m < best.m) best = { m, at: a.at + (b.at - a.at) * (s.b === b.p ? f : 1 - f) };
    }
    return best;
  }
  /** Leads the path of a train over the switches to another track. If the right switch is already behind its head, it takes that one after all: a small step to the side. */
  _route(t: Train, to: Track) {
    for (const back of [-1, 40, 90, 160, 260, 400]) if (this._reroute(t, to, t.s - back)) return true;
    return false;
  }
  _reroute(t: Train, to: Track, from: number) {
    const i = t.path.findIndex((e) => e.at > from);
    if (i < 1) return false;
    type Way = { e: Onward; cost: number; back: Way | null };
    const first: Onward = { ...t.path[i], s: must(t.path[i].s, 'the track of the path') },
      open: Way[] = [{ e: first, cost: 0, back: null }],
      seen = new Set<TrackSeg>();
    for (let n = 0; open.length && n < 1500; n++) {
      open.sort((a, b) => a.cost - b.cost);
      const o = must(open.shift(), 'a way to try'),
        { s: s0, p, T } = o.e,
        key = s0;
      if (seen.has(key)) continue;
      seen.add(key);
      if (s0 === to.s && (s0.b === p) === to.k > 0) {
        const way: Onward[] = [];
        for (let q = o; q.back; q = q.back) way.unshift(q.e);
        t.path.length = i + 1;
        for (const e of way) this._push(t.path, e.s, e.T, e.p);
        this._extend(t.path, 700);
        return true;
      }
      if (o.cost > 1400) continue;
      const k0 = s0.b === p ? 1 : -1,
        go = (s: TrackSeg, N: Net, q: TrackPoint) => {
          const c = (s.dx * s0.dx + s.dy * s0.dy) * k0 * (s.b === q ? 1 : -1);
          if (c > 0.75)
            open.push({
              e: { s, T: N, p: q },
              cost: o.cost + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) * s.unit + (1 - c) * 20,
              back: o,
            });
        };
      const l = (this._net(T).get(p) ?? []).filter((s) => s !== s0 && !s.road.tram);
      for (const s of l) go(s, T, s.a === p ? s.b : s.a);
      if (!l.length) {
        const n = this._next(o.e);
        if (n) go(n.s, n.T, n.p);
      }
    }
    return false;
  }
  /** Puts the real trains around you on their tracks and tells the ones that run already where they should be. */
  _real(me: Vector3) {
    const live = must(this.live, 'the live trains'),
      now = Date.now(),
      run = new Map(this.list.flatMap((t): [string, Train][] => (t.real ? [[t.real.id, t]] : [])));
    for (const [id, t] of run)
      if (live.list.get(id) !== t.real) {
        if (t === this.rider) this._free(t);
        else t.lost = true;
      }
    const room = (Q.lite ? 4 : 9) - run.size,
      wait: [number, LiveTrain][] = [];
    for (const q of live.list.values()) {
      if (!q.ready || q.free) continue;
      const t = run.get(q.id);
      if (!t) {
        const d = new Vector3(...dirOf(q.fix.lon, q.fix.lat)).scaleInPlace(me.length()),
          e = Vector3.Distance(d, me);
        if (e < 1500) wait.push([e, q]);
        continue;
      }
      if (t.seen === q.fix) continue;
      const p = must(this.tunnels._spot(new Vector3(...dirOf(q.fix.lon, q.fix.lat))), 'the place of a train'),
        a = this._along(t, p);
      if (a && a.m < 9) {
        t.seen = q.fix;
        t.goal = a.at;
        t.off = 0;
        continue;
      }
      // Beside its path twice: it took another track.
      if (t.asked === q.fix) continue;
      t.asked = q.fix;
      if (++t.off < 2 && (!a || a.m < 30)) {
        if (a) t.goal = a.at;
        t.seen = q.fix;
        continue;
      }
      const way = live.way(q),
        l = way ? this._spots(q, way) : [];
      let done = false;
      for (const o of l.slice(0, 3))
        if (this._route(t, o)) {
          const b = this._along(t, p);
          if (b && b.m < 12) {
            t.seen = q.fix;
            t.goal = b.at;
            t.off = 0;
            done = true;
          }
          break;
        }
      if (import.meta.env.DEV) {
        this.log ??= [];
        this.log.push(
          `${q.n} beside by ${a?.m.toFixed(0)} m, ${l.length} tracks there, ${done ? 'led over' : 'no way'}`,
        );
      }
      if (done) continue;
      if (t === this.rider) {
        if (t.off > 5) this._free(t);
      } else if ((t.off > 1 && Math.min(...t.cars.map((c) => c.near ?? 0)) > 60) || t.off > 5) t.lost = true; // it comes back on the right track
    }
    wait.sort((a, b) => a[0] - b[0]);
    for (const [, q] of wait.slice(0, Math.max(0, room))) if (this._enter(q, now)) break; // one new train at a time
  }
  _enter(q: LiveTrain, now: number) {
    const way = must(this.live, 'the live trains').way(q);
    if (!way) return false;
    const light = q.cat === 'Locomotive' || q.cat === 'On-track machines',
      goods = light || q.cat === 'Cargo',
      n = light ? 1 : goods ? (Q.lite ? 9 : 19) : Math.min(16, Math.max(2, Math.round((q.size ?? 80) / CAR))),
      len = lengthOf(n, goods);
    for (const { s, k, t: f } of this._spots(q, way)) {
      const T = this._netOf(s);
      if (!T) continue;
      const back: Step[] = [];
      this._push(back, s, T, k > 0 ? s.b : s.a);
      this._push(back, s, T, k > 0 ? s.a : s.b);
      this._extend(back, len + 120);
      const path = this._turn(back),
        i = path.length - 1,
        head = path[i - 1].at + (path[i].at - path[i - 1].at) * (k > 0 ? f : 1 - f);
      if (head < len + 1 || this._meets(path)) continue;
      const mid = this._at(path, head - len / 2),
        tail = this._at(path, head - len);
      if (
        this.list.some((t) =>
          t.cars.some(
            (c) =>
              Math.min(
                Vector3.Distance(c.c, mid),
                Vector3.Distance(c.c, tail),
                Vector3.Distance(c.c, this._at(path, head)),
              ) < 9,
          ),
        )
      )
        continue;
      const t: Train = Object.assign(this._make(n, goods, goods ? -1 : q.line ? 4 : 2), {
        real: q,
        name: q.name,
        len,
        top: 62,
        path,
        s: head,
        v: q.fix.v,
        goal: head,
        seen: q.fix,
        off: 0,
        asked: null,
        halts: [],
        last: null,
        stop: null,
        stuck: 0,
        left: false,
        lost: false,
        outside: true,
        tram: false,
        goods,
        need: 0,
      });
      this._extend(path, 900);
      t.s = Math.min(path[path.length - 1].at - 1, head + since(q.fix, now).m);
      this._place(t);
      this.list.push(t);
      return true;
    }
    return false;
  }
  /** The train you ride drives on by itself when its reports stop. */
  _free(t: Train) {
    must(t.real, 'the real train').free = true;
    t.real = null;
    t.top = t.goods ? FREIGHT : 31;
    if (t.stop) t.stop.t = Math.min(t.stop.t, WAIT);
    t.need = 0;
    this._halts(t);
  }
  /** Drives a real train: it follows its reports, smoothly, and opens its doors where it stands at a station. */
  _follow(t: Train, dt: number, things: Vector3[]) {
    const q = must(t.real, 'the real train'),
      f = must(t.seen, 'the last report'),
      live = must(this.live, 'the live trains'),
      P = t.path,
      now = Date.now();
    if (P[P.length - 1].at - t.s < 900 && this.t > t.need) {
      if (!this._extend(P, 500)) t.need = this.t + 1;
    }
    if (t.stop) {
      if (q.fix.v > 0.8) t.stop.t = Math.min(t.stop.t, 1.5);
      t.stop.t -= dt;
      if (t.stop.t < 1.2 && !t.stop.shut) {
        t.stop.shut = true;
        this.on.doors(t, false);
      }
      if (t.stop.t > 0) return;
      t.last = t.stop.h;
      t.stop = null;
      t.left = false;
    }
    const run = since(f, now),
      goal = t.goal + run.m,
      err = goal - t.s;
    let want = Math.max(0, Math.min(t.top, run.v + err / 7)),
      room = P[P.length - 1].at - 1 - t.s;
    if (f.v < 0.5 && err < 1.5) want = 0;
    else if (f.v < 0.5) want = Math.min(want, Math.sqrt(2 * 0.9 * err));
    if (err > 350 && t !== this.rider && Math.min(...t.cars.map((c) => c.near ?? 0)) > 200 && room > err) {
      t.s = goal;
      t.v = f.v;
      return;
    } // after a pause
    for (const p of things) {
      const a = this._ahead(t, p, t.cars[0].half + 0.1);
      if (a < 215 && a - 4 < room) room = Math.max(0, a - 4);
    }
    t.v = Math.min(Math.max(want, t.v - 1.6 * dt), t.v + 1.3 * dt, Math.sqrt(2 * 3 * Math.max(0, room)));
    if (want === 0 && t.v < 0.4) t.v = 0;
    t.s += Math.min(t.v * dt, Math.max(0, room));
    if (t.v === 0 && f.v < 0.5 && q.people && err < 6 && err > -130) {
      const s = live.stop(q);
      if (s?.here && !(t.last && now - f.at > 6e4 && t.last.name === s.name)) {
        this._at(P, t.s - t.len / 2);
        const h = { at: t.s - t.len / 2, name: s.name, s: must(this._hit?.s, 'the track at the station') };
        t.stop = { t: 1e9, h, side: this._door(t, h) };
        this.on.doors(t, true);
      }
    }
    while (P.length > 4 && P[2].at < t.s - t.len - 60) P.shift();
  }
  /** `me` is the player and `things` everything a train brakes for, both counted from the Earth's centre. `below` says if the player is underground. */
  update(dt: number, me: Vector3, below: boolean, things: Vector3[], ride: { t: Train } | null = null) {
    this.t += dt;
    this.me = me;
    this.below = below;
    this.rider = ride?.t;
    const real = this.real;
    this.real = World.trains && !!this.live?.update(me.normalizeToNew(), dt);
    if (this.real && !real) {
      const old = this.list.filter(
        (t) => !t.real && !t.tram && t !== ride?.t && t.outside && !t.path.some((e) => e.s?.road.metro),
      );
      for (const t of old) this._gone(t);
      this.list = this.list.filter((t) => !old.includes(t));
    }
    if (!this.list.length && !below && !ride && !this.rails.grid.size) return;
    const n = this.ready ?? 0;
    if (n < COLOURS.length * 3) {
      this._paint();
      this.models[(n / 3) | 0] ??= [];
      this.models[(n / 3) | 0].push(
        carriage(this.scene, must(this.paint, 'the paint of the trains'), COLOURS[(n / 3) | 0], [0, 1, -1][n % 3]),
      );
      this.ready = n + 1;
      return true;
    }
    if (n < COLOURS.length * 3 + GOODS.length) {
      const k = GOODS[n - COLOURS.length * 3];
      this.goods ??= new Map();
      this.goods.set(k, wagon(this.scene, must(this.paint, 'the paint of the trains'), k));
      this.ready = n + 1;
      return true;
    } // one model per picture, so the game does not stop for it
    this.ask = (this.ask ?? 0) - dt;
    if (this.ask < 0) {
      this.ask = 1.2;
      this.list = this.list.filter((t) => {
        const out = t.cars.some((c) => c.out),
          e = Vector3.Distance(
            (t.real ? t.cars.reduce((a, c) => ((c.near ?? 1e9) < (a.near ?? 1e9) ? c : a)) : t.cars[1]).c,
            me,
          );
        let stays = t === ride?.t;
        if (!stays && !t.lost && e < (t.tram ? 850 : out ? 1700 : 750)) {
          // one that has been out of sight in a tunnel for long goes too
          if (!below && !out) t.dark = (t.dark ?? 0) + 1.2;
          stays = below || out || (t.dark ?? 0) < 25;
        }
        if (stays) {
          if (out || below) t.dark = 0;
          return true;
        }
        this._gone(t);
        return false;
      });
      if (this.real) this._real(me);
      const trams = this.list.filter((t) => t.tram).length,
        few = Q.lite ? 2 : Q.big ? 5 : 3;
      if (!below && World.trams && trams <= few) this._sendOut(me, trams === few, true);
      const outside = this.list.filter((t) => t.outside && !t.tram && !t.real).length;
      const lim = Q.lite ? 2 : Q.big ? 5 : 3;
      if (!below && World.trains && outside <= lim) this._sendOut(me, outside === lim);
      const most = Q.lite ? 3 : Q.big ? 6 : 4,
        inside = this.list.filter((t) => !t.outside).length,
        mine = below && World.trains ? this._mine(me) : null;
      if (mine && inside > most) {
        const far = (t: Train) => Math.min(...t.cars.map((c) => c.near ?? 0)),
          t = this.list.filter((t) => !t.outside && t !== ride?.t && far(t) > 280).sort((a, b) => far(b) - far(a))[0];
        if (t) {
          this._gone(t);
          this.list = this.list.filter((o) => o !== t);
        }
      } // a train in another tunnel makes room for yours
      if (!(mine && inside <= most && this._send(mine, me)) && below && World.trains && inside < most) {
        const l = this.tunnels.halts
          .filter((h) => {
            const s = h.s;
            if (
              (this.real &&
                ![...this.tunnels.stations()].some((q) => q.metro && q.tracks.some((v) => v.q.road === s.road))) ||
              (s.next ?? 0) > this.t ||
              !this.tunnels.list.has(h.T.key)
            )
              return false;
            h.v ??= new Vector3(...s.a.d).scaleInPlace(s.a.h);
            h.e = Vector3.Distance(h.v, me);
            return h.e < 420 && !this.list.some((t) => t.stop?.h.s === s || t.halts.some((q) => q.s === s));
          })
          .sort((a, b) => must(a.e, 'the distance') - must(b.e, 'the distance'));
        for (const h of l.slice(0, 4))
          if (this._send(h, me)) break;
          else h.s.next = this.t + 8;
      }
    }
    let left = 8;
    for (const t of this.list)
      for (const e of t.path) {
        if (!left) break;
        if (e.T.out && e.at > t.s - t.len - 20 && e.at < t.s + 260 && this.rails.fresh(e.p)) left--;
      }
    for (const t of this.list) {
      this._drive(t, dt, t === ride?.t ? things.slice(1) : things);
      this._place(t);
    }
    for (const t of this.list) for (const c of t.cars) c.near = Vector3.Distance(c.c, me);
    return true;
  }
  /** Puts the carriages in their places on the screen, after the player has moved. */
  draw(focus: Vector3) {
    const o = this.earth.pos.subtract(focus);
    for (const t of this.list)
      for (const c of t.cars) {
        const near = c.near ?? Number.NaN,
          show = near < (c.out === !this.below ? (c.out ? (Q.lite ? 900 : 1500) : 480) : 300);
        if (c.root.isEnabled(false) !== show) c.root.setEnabled(show);
        if (!show) continue;
        c.root.position.copyFrom(c.c).addInPlace(o);
        const lit = near < (Q.lite ? 60 : 180);
        if (lit !== c.lit) {
          c.lit = lit;
          for (const m of c.lamps) m.setEnabled(lit);
        }
        const k = t.stop && !t.stop.shut ? (t.stop.side > 0 ? 1 : 2) : 0;
        if (k !== c.shown) {
          for (const [i, m] of c.body.entries()) m.setEnabled(i === k);
          c.shown = k;
        }
      }
  }
  /** A stopped train with open doors within reach. */
  door(me: Vector3) {
    for (const t of this.list) {
      if (!t.stop || t.stop.shut || t.left) continue;
      for (let i = 0; i < t.cars.length; i++) {
        const q = this.local(t.cars[i], me);
        if (Math.abs(q.z) < CAR / 2 + 1 && Math.abs(q.x) < 4.3 && Math.abs(q.y) < 2.5)
          return { t, i, z: DOORS.reduce((a, b) => (Math.abs(b - q.z) < Math.abs(a - q.z) ? b : a)) };
      }
    }
    return null;
  }
  /** The push that keeps something `w` metres wide out of the trains, or null. */
  push(p: Vector3, w: number) {
    for (const t of this.list)
      for (const c of t.cars) {
        if (Vector3.DistanceSquared(p, c.c) > 190) continue;
        const q = this.local(c, p),
          m = c.half + 0.05 + w - Math.abs(q.x);
        if (m > 0 && Math.abs(q.z) < c.len / 2 + w && q.y > -1.5 && q.y < c.high) return c.r.scale(q.x < 0 ? -m : m);
      }
    return null;
  }
  /** The name of the next station on the way, if the track there is known. */
  coming(t: Train) {
    if (t.real) {
      const live = must(this.live, 'the live trains'),
        s = live.stop(t.real),
        n = live.next(t.real);
      return s && !s.here ? s.name : n?.name;
    }
    const stop = t.stop;
    return (stop ? t.halts.find((h) => h !== stop.h && h.at > stop.h.at) : t.halts.find((h) => h.at + t.len / 2 > t.s))
      ?.name;
  }
}
export const RIDE = {
  floor: FLOOR,
  x: 0.72,
  z: 7.5,
  inside: (q: Vector3) => Math.abs(q.x) < 1.05 && q.y > FLOOR + 0.25 && q.y < 2.92 && Math.abs(q.z) < 7.7,
};
