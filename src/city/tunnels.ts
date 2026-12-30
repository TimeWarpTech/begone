// Real road, train and metro tunnels you can walk and drive through: ramps cut into the ground, walls, a roof, lamps, tracks and stations.

import { asker } from '#core/ask.ts';
import {
  Constants,
  Mesh,
  RawTexture,
  type Scene,
  type ShaderMaterial,
  Texture,
  Vector3,
  VertexData,
} from '#core/babylon.ts';
import { paper } from '#core/paper.ts';
import type { Elevation } from '#world/earth.ts';
import { breath } from '#world/solid.ts';
import { lonLatOf, mercator, TZ_MAX } from '#world/terrain.ts';
import { EXT, Z } from '#world/tile.ts';
import type { City } from './city.ts';
import { addTo, along, dirAt, must, tangents } from './geometry.ts';
import type {
  Earth,
  Halting,
  MapStop,
  Pair,
  SquareRequest,
  TrackSeg,
  Tunnel,
  TunnelData,
  TunnelEdge,
  TunnelMesh,
  TunnelPoint,
  TunnelReply,
  TunnelRoad,
  TunnelSeg,
  TunnelStation,
  WideSeg,
} from './types.ts';

type Spot = [x: number, y: number, unit: number];
type Material = Pick<ShaderMaterial, 'setTexture' | 'setVector3'>;
/** The tunnel at a spot: floor and ceiling, and the ground above. `n` is the way up its floor. */
export type Inside = { e: number; r: number; top: number; open: boolean; g: number; seg: WideSeg; n?: Vector3 };
/** Corners of a mesh being built, counted from `C`. */
type Part = {
  x: number;
  y: number;
  C: number[];
  pos: number[];
  nor: number[];
  col: number[];
  uv: number[];
  idx: number[];
  open?: boolean;
  seen?: boolean;
};
type Corners = [d: number[], r: number][];
type Quad = (v: Corners, n: number[], c: number[], k: number[], l: number[], y?: number[]) => void;
const isWide = (s: TunnelSeg): s is WideSeg => s.wa !== undefined && s.wb !== undefined;

const N = 2 ** Z,
  WORLD = N * EXT,
  HIGH = 4.8,
  COVER = 5.6,
  STEP = 8,
  CELL = 64,
  SLOPE = 0.085,
  PX = 1024,
  VIEW = 640;
const FLOOR = [0.29, 0.3, 0.31],
  WALL = [0.72, 0.7, 0.64],
  ROOF = [0.42, 0.41, 0.39],
  RIM = [0.56, 0.55, 0.52],
  LINE = [0.9, 0.89, 0.85],
  LAMP = [1, 0.86, 0.6],
  BED = [0.3, 0.28, 0.26],
  STEEL = [0.66, 0.64, 0.61],
  TILE = [0.9, 0.9, 0.87],
  PAVE = [0.56, 0.55, 0.54],
  EDGE = [0.95, 0.76, 0.12];

export class Tunnels {
  scene: Scene;
  earth: Earth;
  city: City;
  elevation: Elevation;
  materials: Material[];
  asked = new Map<number, [number, number]>();
  any = false;
  list = new Map<string, Tunnel>();
  grid = new Map<number, WideSeg[]>();
  busy = 0;
  /** When this turn of building began. */
  from = 0;
  holeAt: Spot | null = null;
  dirty = false;
  stops = new Map<number, TunnelStation[]>();
  halts: Halting<TunnelSeg, Tunnel>[] = [];
  tmp = new Vector3();
  ask = asker<SquareRequest, TunnelReply>(
    new Worker(new URL('./tunnelWorker.ts', import.meta.url), { type: 'module' }),
  );
  canvas: NonNullable<ReturnType<typeof paper>>;
  holes: RawTexture;
  /** Above 0 while the loading screen waits for the tunnels. */
  hurry?: number;
  /** An opening is close by. */
  close?: boolean;
  constructor(scene: Scene, earth: Earth, city: City, elevation: Elevation, materials: Material[]) {
    this.scene = scene;
    this.earth = earth;
    this.city = city;
    this.elevation = elevation;
    this.materials = materials;
    const built = must(earth.blocked, 'the buildings');
    earth.blocked = (d) => built(d) || !!this.at(d, 1e9)?.open;
    this.canvas = must(paper(PX, PX), 'a canvas');
    this.holes = new RawTexture(
      new Uint8Array(PX * PX * 4),
      PX,
      PX,
      Constants.TEXTUREFORMAT_RGBA,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
    );
    this.holes.wrapU = this.holes.wrapV = Texture.CLAMP_ADDRESSMODE;
    for (const m of materials) {
      m.setTexture('uHoles', this.holes);
      m.setVector3('uHoleP', new Vector3(0, 0, 0));
    }
  }
  _spot(d: { x: number; y: number; z: number }): Spot | null {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z);
    if (Math.abs(lat) > 84) return null;
    const [u, v] = mercator(lon, lat);
    return [u * WORLD, v * WORLD, (40075017 * Math.cos((lat * Math.PI) / 180)) / WORLD];
  }

  /** Has the building of tunnels used up its part of this frame? Then `await this._rest()`. Behind the loading screen it goes on much longer. */
  _late() {
    return performance.now() - this.from > (this.hurry ? 40 : 2);
  }
  async _rest() {
    await breath();
    this.from = performance.now();
  }
  async _find(x: number, y: number) {
    const k = x * N + y;
    this.asked.set(k, [x, y]);
    this.busy++;
    try {
      const url = await this.city._source(),
        { list } = await this.ask({ url, x, y });
      await this._add(list);
    } catch (e) {
      setTimeout(() => this.asked.delete(k), 9000);
      if (import.meta.env.DEV) console.warn('Tunnels:', (e as Error).message);
    } finally {
      this.busy--;
    }
    this._rails(x, y, k);
  }
  /** Trains and metro come after the roads, because they take longer. */
  async _rails(x: number, y: number, k: number) {
    this.busy++;
    try {
      const { list, stops } = await this.ask({ url: await this.city._source(), x, y, rail: true });
      await this._add(list, stops, k);
    } catch (e) {
      setTimeout(() => this.asked.delete(k), 9000);
      if (import.meta.env.DEV) console.warn('Railways:', (e as Error).message);
    } finally {
      this.busy--;
    }
  }
  async _add(list: TunnelData[], stops?: MapStop[], k?: number) {
    const fresh: Tunnel[] = [];
    for (const q of list)
      if (!this.list.has(q.key)) {
        const T: Tunnel = { key: q.key, meshes: [], segs: [], tiles: new Set(), unit: 0 };
        this.list.set(q.key, T);
        try {
          await this._build(T, q);
          fresh.push(T);
        } catch (e) {
          this.list.delete(q.key);
          throw e;
        }
      }
    if (stops) await this._stops(stops, must(k, 'the square of the stops'));
    for (const T of fresh) if (T.segs.length && this.list.has(T.key)) await this._widths(T);
    for (const T of fresh)
      if (T.wide && this.list.has(T.key)) {
        await this._mesh(T);
        if (!this.list.has(T.key)) continue;
        T.open = T.segs.filter(isWide).filter((s) => s.open);
        if (T.open.length) this.dirty = true;
      }
  }
  /** Loads the tunnels around one spot, for starting there. */
  around(d: Vector3) {
    const p = this._spot(d);
    if (!p) return null;
    const x = Math.floor(p[0] / EXT),
      y = Math.floor(p[1] / EXT);
    if (this.asked.has(x * N + y)) return null;
    this.hurry = (this.hurry ?? 0) + 1;
    return this._find(x, y).finally(() => {
      this.hurry = must(this.hurry, 'the count of waiters') - 1;
    });
  }
  /** Works out how deep the road lies everywhere, then builds it. */
  async _build(T: Tunnel, q: TunnelData) {
    const unit = (40075017 * Math.sqrt(1 - dirAt(...q.nodes[0].p)[1] ** 2)) / WORLD,
      S: TunnelPoint[] = [],
      links: [number, number, number][] = [],
      step = !q.rail ? STEP : q.local ? 10 : 16,
      SL = q.rail ? 0.045 : SLOPE,
      UP = q.rail ? 0.07 : 0.11,
      add = (x: number, y: number, mouth = false) => {
        S.push({ x, y, mouth, d: [0, 0, 0], g: 0, h: 0, far: 0, deep: 1, line: 0, up: 0 });
        return S.length - 1;
      },
      ends = q.nodes.map((n) => add(n.p[0], n.p[1], n.mouth)),
      roads: TunnelRoad[] = [];
    for (const e of q.edges) {
      // points every few metres
      const p: Pair[] = [];
      for (let i = 0; i < e.p.length; i += 2) p.push([e.p[i], e.p[i + 1]]);
      let len = 0;
      const run = [0];
      for (let i = 1; i < p.length; i++) {
        len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        run.push(len);
      }
      const n = Math.max(1, Math.round((len * unit) / step)),
        s = [ends[e.a]];
      let k = 1;
      for (let i = 1; i < n; i++) {
        const at = (len * i) / n;
        while (run[k] < at) k++;
        const f = (at - run[k - 1]) / (run[k] - run[k - 1] || 1);
        s.push(add(p[k - 1][0] + (p[k][0] - p[k - 1][0]) * f, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * f));
      }
      s.push(ends[e.b]);
      for (let i = 1; i < s.length; i++) links.push([s[i - 1], s[i], (len * unit) / n]);
      e.len = len * unit;
      roads.push({
        s,
        w: e.w,
        open: e.open,
        own: e.own,
        rail: q.rail,
        layer: Math.min(q.rail ? 8 : 3, Math.max(1, -e.layer)),
      });
    }
    if (S.length > (q.rail ? 24000 : 9000)) return;
    const need = new Set<string>(),
      f = 2 ** TZ_MAX / WORLD;
    for (const p of S) {
      need.add(`${Math.floor(p.x * f)},${Math.floor(p.y * f)}`);
      if (!q.local) T.tiles.add(Math.floor(p.x / EXT) * N + Math.floor(p.y / EXT));
    }
    if (q.local) {
      const [x, y] = q.key.slice(1).split(',').map(Number);
      T.tiles.add(x * N + y);
    }
    await Promise.all(
      [...need].map((k) => {
        const [x, y] = k.split(',').map(Number);
        return this.elevation._get(TZ_MAX, x, y);
      }),
    );
    for (const p of S) {
      if (this._late()) await this._rest();
      p.d = dirAt(p.x, p.y);
      p.g = this.earth.ground(new Vector3(...p.d)).r;
      p.far = p.mouth ? 0 : 1e9;
      p.deep = 1;
    }
    if (!this.list.has(T.key)) return;
    for (const r of roads) for (const i of r.s) S[i].deep = Math.max(S[i].deep, r.layer);
    // Without a "below ground" mark on the map this is either a hill or just a passage through a building.
    type Step = (a: TunnelPoint, b: TunnelPoint, l: number) => boolean;
    const relax = async (fn: Step) => {
      for (let k = 0; k < 400; k++) {
        if (this._late()) await this._rest();
        let moved = false;
        for (const [a, b, l] of links) moved = fn(S[a], S[b], l) || moved;
        for (let i = links.length - 1; i >= 0; i--) {
          const [a, b, l] = links[i];
          moved = fn(S[a], S[b], l) || moved;
        }
        if (!moved) break;
      }
    };
    await relax((a, b, l) => {
      let m = false;
      if (a.far > b.far + l + 1e-6) {
        a.far = b.far + l;
        m = true;
      }
      if (b.far > a.far + l + 1e-6) {
        b.far = a.far + l;
        m = true;
      }
      return m;
    });
    // Straight line between the mouths first.
    type Knot = { s: TunnelPoint; n: [Knot, number][]; h: number };
    const V = ends.map((i): Knot => ({ s: S[i], n: [], h: S[i].g }));
    const lengthOfEdge = (e: TunnelEdge) => must(e.len, 'the length of a tunnel');
    for (const e of q.edges) {
      V[e.a].n.push([V[e.b], lengthOfEdge(e)]);
      V[e.b].n.push([V[e.a], lengthOfEdge(e)]);
    }
    for (let k = 0; k < 300; k++) {
      if (this._late()) await this._rest();
      for (const v of V) {
        if (v.s.mouth) continue;
        let a = 0,
          w = 0;
        for (const [o, l] of v.n) {
          a += o.h / Math.max(1, l);
          w += 1 / Math.max(1, l);
        }
        if (w) v.h = a / w;
      }
    }
    for (const [j, e] of q.edges.entries()) {
      const s = roads[j].s;
      for (const [k, i] of s.entries()) S[i].line = V[e.a].h + ((V[e.b].h - V[e.a].h) * k) / (s.length - 1);
    }
    if (q.local) for (const p of S) p.line = p.g; // a metro follows the streets above it
    if (!q.deep && Math.max(...S.map((p) => p.g - p.line)) < COVER) return;
    for (const p of S)
      p.h = p.mouth ? p.g : Math.min(p.line, Math.max(p.g - (COVER + 0.7) * p.deep, p.line - p.far * SL));
    const drop: Step = (a, b, l) => {
      let m = false;
      if (a.h > b.h + l * SL + 1e-4) {
        a.h = b.h + l * SL;
        m = true;
      }
      if (b.h > a.h + l * SL + 1e-4) {
        b.h = a.h + l * SL;
        m = true;
      }
      return m;
    };
    await relax(drop);
    // Roads side by side in one tunnel go down and up together.
    type Beside = { p: TunnelPoint; r: TunnelRoad; dx: number; dy: number };
    const pairs: [TunnelPoint, TunnelPoint, number][] = [],
      near = new Map<number, Beside[]>(),
      cell = (x: number, y: number) => Math.floor(x / CELL) * 2e6 + Math.floor(y / CELL);
    for (const r of roads)
      for (const [k, i] of r.s.entries()) {
        const p = S[i],
          a = S[r.s[Math.max(0, k - 1)]],
          b = S[r.s[Math.min(r.s.length - 1, k + 1)]],
          l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
          o = { p, r, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l },
          c = cell(p.x, p.y);
        addTo(near, c, o);
      }
    for (const l of near.values())
      for (const a of l) {
        if (this._late()) await this._rest();
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++)
            for (const b of near.get(cell(a.p.x + i * CELL, a.p.y + j * CELL)) ?? []) {
              if (a.r === b.r || a.p === b.p || a.p.mouth || b.p.mouth || Math.abs(a.dx * b.dx + a.dy * b.dy) < 0.85)
                continue;
              const e = Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) * unit;
              if (e < (a.r.w + b.r.w) / 2 && Math.abs(a.p.h - b.p.h) < 4.5) pairs.push([a.p, b.p, e]);
            }
      }
    for (let k = 0; pairs.length && k < 12; k++) {
      let m = false;
      for (const [a, b, e] of pairs) m = drop(a, b, e) || m;
      if (!m) break;
      await relax(drop);
    }
    const mouths = S.filter((p) => p.mouth);
    for (const p of mouths) p.lift = p.g;
    for (const p of S) p.up = p.mouth ? p.g : -1e9;
    await relax((a, b, l) => {
      let m = false;
      if (a.up < b.up - l * UP - 1e-4) {
        a.up = b.up - l * UP;
        m = true;
      }
      if (b.up < a.up - l * UP - 1e-4) {
        b.up = a.up - l * UP;
        m = true;
      }
      return m;
    });
    for (const p of S) p.h = Math.max(p.h, Math.min(p.up, p.g)) - (p.mouth ? 0 : 0.02);
    for (const r of roads)
      if (r.own)
        for (let i = 1; i < r.s.length; i++) {
          const a = S[r.s[i - 1]],
            b = S[r.s[i]],
            l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          T.segs.push({
            a,
            b,
            dx: (b.x - a.x) / l,
            dy: (b.y - a.y) / l,
            half: r.w / 2 / unit,
            open: Math.min(a.g - a.h, b.g - b.h) < COVER,
            road: r,
            i,
            unit,
          });
        }
    T.unit = unit;
  }
  /** Real stations: every track close to one gets a platform, and the closest is where the stairs lead. */
  async _stops(stops: MapStop[], k: number) {
    const all = [...this.list.values()].filter((T) => T.segs[0]?.road.rail),
      out: TunnelStation[] = [];
    for (const s of stops) {
      if (this._late()) await this._rest();
      const [x, y] = s.p,
        unit = (40075017 * Math.sqrt(1 - dirAt(x, y)[1] ** 2)) / WORLD,
        near = new Map<TrackSeg['road'], { m: number; q: TunnelSeg; T: Tunnel; t: number }>();
      for (const T of all)
        for (const q of T.segs) {
          if (q.open || Math.abs(q.a.x - x) * unit > 130 || Math.abs(q.a.y - y) * unit > 130) continue;
          const { e, t } = this._near(q, x, y),
            m = e * unit;
          if (m < 110 && m < (near.get(q.road)?.m ?? 1e9)) near.set(q.road, { m, q, T, t });
        }
      if (!near.size) continue;
      for (const { q, T } of near.values())
        if (!T.meshes.length)
          for (const o of T.segs)
            if (o.road === q.road && !o.open && Math.hypot(o.a.x - q.a.x, o.a.y - q.a.y) * unit < 70) {
              o.st = true;
              o.half = 5.6 / unit;
            }
      for (const { m, q, T, t } of near.values())
        if (q.st && !((q.haltM ?? Number.NaN) < m)) {
          if (!q.halt) this.halts.push({ s: q, T });
          q.halt = s.name;
          q.haltM = m;
          q.haltT = t;
        } // trains stop here
      const to = [...near.values()].filter((v) => v.q.st).sort((a, b) => a.m - b.m);
      if (to.length)
        out.push({ name: s.name, metro: s.metro, d: new Vector3(...dirAt(x, y)), q: to[0].q, tracks: to, unit, x, y });
    }
    this.stops.set(k, out);
  }
  /** Is there room for a platform on this side of the track, or does another track lie there? */
  _side(s: TunnelSeg, z: number) {
    const x = (s.a.x + s.b.x) / 2,
      y = (s.a.y + s.b.y) / 2,
      w = (3.7 / s.unit) * z,
      h = (s.a.h + s.b.h) / 2,
      u = x - s.dy * w,
      v = y + s.dx * w;
    return !(this.grid.get(Math.floor(u / CELL) * 2e6 + Math.floor(v / CELL)) ?? []).some((o) => {
      if (o.road === s.road) return false;
      const { t, e } = this._near(o, u, v);
      return e < 2.3 / s.unit && Math.abs(o.a.h + (o.b.h - o.a.h) * t - h) < 3;
    });
  }
  /** From the spot of one track closest to where a train stops to that of another. */
  _gap(o: TunnelSeg, s: TunnelSeg, st: { x: number; y: number }) {
    const [p, q] = [o, s].map((k): Pair => {
      const { t } = this._near(k, st.x, st.y);
      return [k.a.x + (k.b.x - k.a.x) * t, k.a.y + (k.b.y - k.a.y) * t];
    });
    return [p[0] - q[0], p[1] - q[1]];
  }
  /** The platform of a station: a direction, a radius and the way the track runs. */
  platform(st: TunnelStation) {
    // The first track with a real platform; where none has room, the widest side of the closest one.
    let q = must(st.q, 'the track of a station'),
      z = 0;
    const near = this.halts
        .filter(
          (h) =>
            h.s.halt === st.name &&
            Math.hypot(h.s.a.x - st.x, h.s.a.y - st.y) * st.unit < 300 &&
            this.list.has(h.T.key),
        )
        .sort((a, b) => must(a.s.haltM, 'the stop') - must(b.s.haltM, 'the stop')),
      seen = new Set<TrackSeg['road']>(),
      home = st;
    for (const { s, T } of near.length
      ? near
      : st.tracks.map((t) => ({ s: t.q, T: must(t.T, 'the tunnel of a track') }))) {
      if (seen.has(s.road)) continue;
      seen.add(s.road);
      st = {
        ...home,
        ...(s.haltT == null ? {} : { x: s.a.x + (s.b.x - s.a.x) * s.haltT, y: s.a.y + (s.b.y - s.a.y) * s.haltT }),
      };
      q = s;
      const l = T.segs
        .filter(
          (o) =>
            o.road === s.road &&
            o.st &&
            (o === s ||
              (this._near(o, st.x, st.y).e * st.unit < 112 && Math.hypot(...this._gap(o, s, st)) * st.unit < 24)) &&
            Math.min(o.wa ?? Number.NaN, o.wb ?? Number.NaN) * st.unit > 3,
        )
        .sort((a, b) => Math.abs(a.i - s.i) - Math.abs(b.i - s.i));
      for (const o of l) {
        z = this._side(o, 1) ? 1 : this._side(o, -1) ? -1 : 0;
        if (z) {
          q = o;
          break;
        }
      }
      if (z) break;
    }
    if (!z) {
      z = 1;
      st = home;
      q = near[0]?.s ?? must(st.q, 'the track of a station');
    }
    const w = Math.min((q.wa ?? q.half) - 0.8 / st.unit, 3.4 / st.unit) * z,
      { t } = this._near(q, st.x, st.y),
      d = new Vector3(...dirAt(q.a.x + (q.b.x - q.a.x) * t - q.dy * w, q.a.y + (q.b.y - q.a.y) * t + q.dx * w));
    return {
      q,
      t,
      d,
      r: q.a.h + (q.b.h - q.a.h) * t,
      along: new Vector3(...q.b.d).subtract(new Vector3(...q.a.d)).normalize(),
    };
  }
  *stations() {
    for (const l of this.stops.values()) yield* l;
  }
  async _widths(T: Tunnel) {
    const { unit } = T,
      S = [T.segs[0].a],
      roads = new Set(T.segs.map((s) => s.road));
    T.roads = roads;
    // Tubes side by side share the space between them, with a wall in the middle. Very close ones are lanes that join.
    const cells = new Map<number, TunnelSeg[]>(),
      key = (x: number, y: number) => Math.floor(x / CELL) * 2e6 + Math.floor(y / CELL);
    for (const q of T.segs.concat(
      [...this.list.values()].flatMap((o) =>
        o === T ? [] : o.segs.filter((s) => Math.abs(s.a.x - S[0].x) + Math.abs(s.a.y - S[0].y) < 9e3),
      ),
    )) {
      addTo(cells, key(q.a.x, q.a.y), q);
    }
    for (const s of T.segs)
      for (const [p, n] of [
        [s.a, 'wa'],
        [s.b, 'wb'],
      ] as const) {
        if (this._late()) await this._rest();
        let w = s.half;
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++)
            for (const o of cells.get(key(p.x + i * CELL, p.y + j * CELL)) ?? []) {
              if (o.road === s.road || Math.abs(o.dx * s.dx + o.dy * s.dy) < 0.85) continue;
              const { t, e } = this._near(o, p.x, p.y);
              if (e * unit > (roads.has(o.road) ? 7.5 : 4.6) && Math.abs(o.a.h + (o.b.h - o.a.h) * t - p.h) < HIGH + 1)
                w = Math.min(w, e / 2 - 0.12 / unit);
            }
        s[n] = w;
      }
    if (!this.list.has(T.key)) return;
    T.wide = true; // from here on in one go: nothing may meet half a tunnel
    for (const [i, s] of T.segs.entries()) {
      const o = T.segs[i + 1];
      s.bend = o?.road === s.road && o.open && Math.abs(o.dx * s.dy - o.dy * s.dx) > 0.02;
    }
    for (const s of T.segs.filter(isWide)) {
      const e = s.half + 2 / unit;
      for (
        let i = Math.floor((Math.min(s.a.x, s.b.x) - e) / CELL);
        i <= Math.floor((Math.max(s.a.x, s.b.x) + e) / CELL);
        i++
      )
        for (
          let j = Math.floor((Math.min(s.a.y, s.b.y) - e) / CELL);
          j <= Math.floor((Math.max(s.a.y, s.b.y) + e) / CELL);
          j++
        ) {
          addTo(this.grid, i * 2e6 + j, s);
        }
    }
  }
  async _mesh(T: Tunnel) {
    const { unit } = T,
      parts: Part[] = [],
      segs = T.segs.filter(isWide);
    let G = null as Part | null;
    const start = (p: TunnelPoint) => {
      G = { x: p.x, y: p.y, C: p.d.map((v) => v * p.h), pos: [], nor: [], col: [], uv: [], idx: [] };
      parts.push(G);
    };
    const quad: Quad = (v, n, c, k, l, y) => {
      const P0 = must(G, 'a part of the mesh'),
        o = P0.pos.length / 3;
      for (const [i, [d, r]] of v.entries()) {
        P0.pos.push(d[0] * r - P0.C[0], d[1] * r - P0.C[1], d[2] * r - P0.C[2]);
        P0.nor.push(...n);
        P0.col.push(...c, l[i]);
        P0.uv.push(-2 - k[i], y ? y[i] : -1);
      }
      const P = (i: number, j: number) => P0.pos[(o + i) * 3 + j],
        A = [0, 1, 2].map((j) => P(0, j) - P(1, j)),
        B = [0, 1, 2].map((j) => P(2, j) - P(1, j)),
        s =
          (A[1] * B[2] - A[2] * B[1]) * n[0] + (A[2] * B[0] - A[0] * B[2]) * n[1] + (A[0] * B[1] - A[1] * B[0]) * n[2];
      if (s >= 0) P0.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      else P0.idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
    };
    const inOther = (x: number, y: number, lo: number, hi: number, me: TunnelSeg) =>
      (this.grid.get(Math.floor(x / CELL) * 2e6 + Math.floor(y / CELL)) ?? []).some((s) => {
        if (s.road === me.road && Math.abs(s.i - me.i) < 4) return false;
        const { t, e } = this._near(s, x, y);
        return e < this._half(s, t) - 0.35 / unit && this._crosses(s, t, lo, hi);
      });
    // Can this piece be seen from the street, through an entrance close by?
    const lit = (q: number) => {
      for (const z of [-1, 1])
        for (let i = 1; i <= 20; i++) {
          const o = segs[q + i * z];
          if (o?.road !== segs[q].road) break;
          if (o.open) return true;
        }
      return false;
    };
    let count = 0;
    for (let q = 0; q < segs.length; q++) {
      const s = segs[q];
      if (this._late()) {
        await this._rest();
        if (!this.list.has(T.key)) return;
      }
      if (!G || ++count > 60 || Math.hypot(s.a.x - G.x, s.a.y - G.y) * unit > 450) {
        start(s.a);
        count = 0;
      }
      const part = must(G, 'a part of the mesh');
      if (s.open) part.open = true;
      if (s.open || lit(q)) part.seen = true;
      const { a, b, open } = s,
        prev = s.i > 1 ? segs[q - 1] : null,
        next = s.i < s.road.s.length - 1 ? segs[q + 1] : null;
      // At every point the road is cut square to its average direction, so curves have no gaps.
      const cross = (o: TunnelSeg | null) => {
          let x = s.dx,
            y = s.dy;
          if (o) {
            x += o.dx;
            y += o.dy;
            const l = Math.hypot(x, y) || 1;
            x /= l;
            y /= l;
          }
          return [-y, x];
        },
        ca = cross(prev),
        cb = cross(next),
        at = (p: { x: number; y: number }, c: number[], w: number) => dirAt(p.x + c[0] * w, p.y + c[1] * w),
        up = a.d,
        { E, F } = tangents(up),
        vec = (x: number, y: number, k = 1) => [0, 1, 2].map((j) => (E[j] * x - F[j] * y) * k);
      const inA = open ? 0 : prev?.open ? 0.45 : 1,
        inB = open ? 0 : next?.open ? 0.45 : 1,
        k = [inA, inA, inB, inB],
        la = s.i % 2 ? 0.95 : 0.5,
        lb = s.i % 2 ? 0.5 : 0.95,
        l = [la, la, lb, lb],
        wa = s.wa,
        wb = s.wb,
        rim = 0.4 / unit,
        dn = up.map((v) => -v);
      quad(
        [
          [at(a, ca, wa), a.h],
          [at(a, ca, -wa), a.h],
          [at(b, cb, -wb), b.h],
          [at(b, cb, wb), b.h],
        ],
        up,
        s.road.rail ? BED : FLOOR,
        k,
        l,
      );
      if (s.road.rail) this._track(s, quad, (p, w) => at(p, p === a ? ca : cb, w / unit), up, vec, k, l);
      if (s.road.w > 8) {
        const z = 0.09 / unit,
          e = { x: a.x + (b.x - a.x) * 0.4, y: a.y + (b.y - a.y) * 0.4, h: a.h + (b.h - a.h) * 0.4 };
        quad(
          [
            [at(a, ca, z), a.h + 0.03],
            [at(a, ca, -z), a.h + 0.03],
            [at(e, ca, -z), e.h + 0.03],
            [at(e, ca, z), e.h + 0.03],
          ],
          up,
          LINE,
          k,
          l,
        );
      }
      if (!open) {
        const mid = (a.h + b.h) / 2 + HIGH;
        if (
          ![-0.6, 0, 0.6].every((o) =>
            inOther((a.x + b.x) / 2 - s.dy * wa * o, (a.y + b.y) / 2 + s.dx * wa * o, mid, mid, s),
          )
        )
          quad(
            [
              [at(a, ca, wa), a.h + HIGH],
              [at(a, ca, -wa), a.h + HIGH],
              [at(b, cb, -wb), b.h + HIGH],
              [at(b, cb, wb), b.h + HIGH],
            ],
            dn,
            ROOF,
            k,
            l.map((v) => v * 0.6),
          );
        if (s.i % 2)
          for (const o of [-0.45, 0.45]) {
            const z = 0.16 / unit,
              e = { x: a.x + (b.x - a.x) * 0.22, y: a.y + (b.y - a.y) * 0.22, h: a.h + (b.h - a.h) * 0.22 };
            quad(
              [
                [at(a, ca, wa * o + z), a.h + HIGH - 0.06],
                [at(a, ca, wa * o - z), a.h + HIGH - 0.06],
                [at(e, ca, wa * o - z), e.h + HIGH - 0.06],
                [at(e, ca, wa * o + z), e.h + HIGH - 0.06],
              ],
              dn,
              LAMP,
              [1, 1, 1, 1],
              [6, 6, 6, 6],
            );
          }
      }
      for (const z of [1, -1]) {
        const mx = (a.x + b.x) / 2 - ((s.dy * (wa + wb)) / 2) * z,
          my = (a.y + b.y) / 2 + ((s.dx * (wa + wb)) / 2) * z;
        if (inOther(mx, my, (a.h + b.h) / 2, open ? (a.g + b.g) / 2 : (a.h + b.h) / 2 + HIGH, s)) continue;
        const A = at(a, ca, wa * z),
          B = at(b, cb, wb * z),
          n = vec(-s.dy, s.dx, -z);
        if (!open) {
          quad(
            [
              [A, a.h - 0.1],
              [A, a.h + HIGH],
              [B, b.h + HIGH],
              [B, b.h - 0.1],
            ],
            n,
            s.st ? TILE : WALL,
            k,
            l,
          );
          continue;
        }
        const A2 = at(a, ca, (wa + rim) * z),
          B2 = at(b, cb, (wb + rim) * z),
          top = (p: TunnelPoint, c: number[], w: number) => {
            const g = this.earth.ground(new Vector3(...at(p, c, (w + rim) * z))).r;
            return [g, Math.max(p.h + 0.05, g + (p.g - p.h > 1.3 ? 0.85 : 0.04))];
          },
          [ga, ta] = top(a, ca, wa),
          [gb, tb] = top(b, cb, wb);
        quad(
          [
            [A, a.h - 0.1],
            [A, ta],
            [B, tb],
            [B, b.h - 0.1],
          ],
          n,
          WALL,
          k,
          l,
        );
        quad(
          [
            [A, ta],
            [A2, ta],
            [B2, tb],
            [B, tb],
          ],
          up,
          RIM,
          k,
          l,
        );
        quad(
          [
            [A2, ga - 1.5],
            [A2, ta],
            [B2, tb],
            [B2, gb - 1.5],
          ],
          n.map((v) => -v),
          RIM,
          k,
          l,
        );
      }
      // The face above each entrance.
      for (const [p, c, o, z, w] of [
        [a, ca, prev, -1, wa],
        [b, cb, next, 1, wb],
      ] as const)
        if (!open && o?.open) {
          const t = p.g + 0.9,
            n = 8;
          for (let i = 0; i < n; i++) {
            // in strips, leaving out what would hang in another lane
            const u = -w - rim + ((w + rim) * 2 * i) / n,
              v = u + ((w + rim) * 2) / n,
              m = (u + v) / 2;
            if (inOther(p.x + c[0] * m, p.y + c[1] * m, p.h + HIGH, t, s)) continue;
            const A = at(p, c, u),
              B = at(p, c, v);
            quad(
              [
                [A, p.h + HIGH - 0.02],
                [A, t],
                [B, t],
                [B, p.h + HIGH - 0.02],
              ],
              vec(s.dx, s.dy, z),
              RIM,
              [0, 0, 0, 0],
              [1, 1, 1, 1],
            );
            quad(
              [
                [A, p.g - 1],
                [A, t],
                [B, t],
                [B, p.g - 1],
              ],
              vec(s.dx, s.dy, -z),
              RIM,
              [0, 0, 0, 0],
              [1, 1, 1, 1],
            );
          }
        }
    }
    const made: TunnelMesh[] = [];
    for (const q of parts) {
      if (this._late()) {
        await this._rest();
        if (!this.list.has(T.key)) {
          for (const m of made) m.dispose();
          return;
        }
      }
      const m: TunnelMesh = Object.assign(new Mesh('tunnel', this.scene), {
          C: new Vector3(q.C[0], q.C[1], q.C[2]),
          open: false,
          seen: false,
        }),
        v = new VertexData();
      v.positions = new Float32Array(q.pos);
      v.normals = new Float32Array(q.nor);
      v.colors = new Float32Array(q.col);
      v.uvs = new Float32Array(q.uv);
      v.indices = new Uint32Array(q.idx);
      v.applyToMesh(m);
      m.geometry?.clearCachedData();
      m.hasVertexAlpha = false;
      m.isPickable = false;
      m.material = this.city.near;
      m.open = !!q.open;
      m.seen = !!q.seen;
      m.flock = true;
      m.count = q.idx.length;
      const B = m.getBoundingInfo();
      const lo = B.minimum,
        hi = B.maximum;
      m.box = [lo.x, lo.y, lo.z, hi.x, hi.y, hi.z];
      m.setEnabled(false);
      made.push(m);
    }
    T.meshes = made;
    T.shown = true; // the next frame puts them in place or away
  }
  _track(
    s: WideSeg,
    quad: Quad,
    at: (p: TunnelPoint, w: number) => number[],
    up: number[],
    vec: (x: number, y: number, k?: number) => number[],
    k: number[],
    l: number[],
  ) {
    const { a, b } = s,
      n = Math.max(1, Math.round((Math.hypot(b.x - a.x, b.y - a.y) * s.unit) / 0.65)),
      flat = (u: number, v: number, h: number, c: number[], y?: number[]) =>
        quad(
          [
            [at(a, v), a.h + h],
            [at(a, u), a.h + h],
            [at(b, u), b.h + h],
            [at(b, v), b.h + h],
          ],
          up,
          c,
          k,
          l,
          y,
        );
    flat(-1.25, 1.25, 0.04, BED, [0, 0, n, n]); // the shader draws the sleepers
    for (const z of [-0.75, 0.75]) {
      flat(z - 0.04, z + 0.04, 0.2, STEEL);
      for (const q of [-1, 1])
        quad(
          [
            [at(a, z + 0.04 * q), a.h],
            [at(a, z + 0.04 * q), a.h + 0.2],
            [at(b, z + 0.04 * q), b.h + 0.2],
            [at(b, z + 0.04 * q), b.h],
          ],
          vec(-s.dy, s.dx, q),
          STEEL,
          k,
          l,
        );
    }
    if (s.st)
      for (const z of [-1, 1]) {
        const w = Math.min(s.wa, s.wb) * s.unit;
        if (w < 2.6 || !this._side(s, z)) continue;
        flat(Math.min(1.9 * z, w * z), Math.max(1.9 * z, w * z), 0.07, PAVE);
        flat(Math.min(1.9 * z, 2.1 * z), Math.max(1.9 * z, 2.1 * z), 0.09, EDGE);
      }
  }
  _crosses(s: WideSeg, t: number, lo: number, hi: number) {
    const f = s.a.h + (s.b.h - s.a.h) * t;
    return hi > f + 0.25 && lo < f + HIGH - 0.15;
  }
  _half(s: WideSeg, t: number) {
    return s.wa + (s.wb - s.wa) * t;
  }
  _near(s: TrackSeg, x: number, y: number) {
    const dx = s.b.x - s.a.x,
      dy = s.b.y - s.a.y,
      t = along(s.a.x, s.a.y, dx, dy, x, y);
    return { t, e: Math.hypot(s.a.x + dx * t - x, s.a.y + dy * t - y) };
  }
  /** The tunnel or open ramp at a spot, for something whose feet are at radius `r` and that is `w` metres wide: its floor and ceiling, or null. */
  at(d: Vector3, r: number, w = 0) {
    if (!this.grid.size) return null;
    const p = this._spot(d);
    if (!p) return null;
    let best = null as Inside | null;
    for (const s of this.grid.get(Math.floor(p[0] / CELL) * 2e6 + Math.floor(p[1] / CELL)) ?? []) {
      const { t, e } = this._near(s, p[0], p[1]);
      if (e > this._half(s, t) - w / p[2]) continue;
      const f = s.a.h + (s.b.h - s.a.h) * t,
        g = s.a.g + (s.b.g - s.a.g) * t;
      if (
        f > r + 0.4 ||
        (!s.open && r > f + HIGH + 0.3) ||
        (best && (Math.abs(best.r - f) < 3 ? e >= best.e : best.r > f))
      )
        continue;
      best = {
        e,
        r: f, // the nearest piece of the same road, so the floor has no steps
        top: s.open ? 1e12 : f + HIGH,
        open: s.open,
        g,
        seg: s,
      };
    }
    if (best) {
      const { a, b } = best.seg,
        v = new Vector3(
          b.d[0] * b.h - a.d[0] * a.h,
          b.d[1] * b.h - a.d[1] * a.h,
          b.d[2] * b.h - a.d[2] * a.h,
        ).normalize();
      best.n = d.subtract(v.scale(Vector3.Dot(d, v))).normalize();
    }
    return best;
  }
  /** The push that keeps something below ground between the walls, or null. */
  hold(local: Vector3, r: number, w: number) {
    if (!this.grid.size) return null;
    const l = local.length(),
      d = local.scale(1 / l);
    if (this.at(d, r, w)) return null;
    const p = this._spot(d);
    if (!p) return null;
    if (r > this.earth.ground(d).r - 0.9) return null;
    let best = null as { over: number; s: WideSeg; t: number; e: number } | null;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const s of this.grid.get((Math.floor(p[0] / CELL) + i) * 2e6 + Math.floor(p[1] / CELL) + j) ?? []) {
          const { t, e } = this._near(s, p[0], p[1]),
            f = s.a.h + (s.b.h - s.a.h) * t,
            over = e - (this._half(s, t) - w / p[2]);
          if (Math.abs(f - r) > 3 && !(s.open && r > f)) continue;
          if (!best || over < best.over) best = { over, s, t, e };
        }
    if (!best || best.over * p[2] > 9) return null;
    const { s, t, e } = best,
      x = s.a.x + (s.b.x - s.a.x) * t,
      y = s.a.y + (s.b.y - s.a.y) * t,
      k = Math.max(0, this._half(s, t) - w / p[2] - 0.02 / p[2]) / (e || 1);
    return new Vector3(...dirAt(x + (p[0] - x) * k, y + (p[1] - y) * k)).scale(l).subtractInPlace(local);
  }
  /** Draws the openings near the viewer into a small picture; the ground is not drawn there. */
  _cut(p: Spot) {
    const g = this.canvas,
      s = PX / (VIEW / p[2]);
    this.holeAt = p;
    this.dirty = false;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, PX, PX);
    g.setTransform(s, 0, 0, s, PX / 2 - p[0] * s, PX / 2 - p[1] * s);
    g.fillStyle = '#fff';
    let any = false;
    this.close = false;
    const cx = Math.floor(p[0] / CELL),
      cy = Math.floor(p[1] / CELL);
    for (let i = -9; i <= 9 && !this.close; i++)
      for (let j = -9; j <= 9; j++)
        if (this.grid.has((cx + i) * 2e6 + cy + j)) {
          this.close = true;
          break;
        }
    for (const T of this.list.values()) {
      T.near = false;
      for (const q of T.open ?? []) {
        if (Math.abs(q.a.x - p[0]) * p[2] > VIEW * 0.55 || Math.abs(q.a.y - p[1]) * p[2] > VIEW * 0.55) continue;
        T.near = true;
        const da = q.a.g - q.a.h,
          db = q.b.g - q.b.h;
        if (Math.max(da, db) < 0.08) continue;
        any = true;
        const o = 0.15 / p[2];
        const x0 = q.a.x - q.dx * (da > 0.05 ? o : 0),
          y0 = q.a.y - q.dy * (da > 0.05 ? o : 0),
          x1 = q.b.x + q.dx * (db > 0.05 ? o : 0),
          y1 = q.b.y + q.dy * (db > 0.05 ? o : 0),
          u = q.wa + o,
          v = q.wb + o;
        g.beginPath();
        g.moveTo(x0 - q.dy * u, y0 + q.dx * u);
        g.lineTo(x1 - q.dy * v, y1 + q.dx * v);
        g.lineTo(x1 + q.dy * v, y1 - q.dx * v);
        g.lineTo(x0 + q.dy * u, y0 - q.dx * u);
        g.fill();
        if (db > 0.05 && q.bend) {
          g.beginPath();
          g.arc(q.b.x, q.b.y, q.wb, 0, 7);
          g.fill();
        }
      }
    }
    if (any || this.any) this.holes.update(new Uint8Array(g.getImageData(0, 0, PX, PX).data.buffer as ArrayBuffer));
    this.any = any;
  }
  update(d: Vector3, alt: number, speed: number, focus: Vector3, frame: number, cam: Vector3) {
    const p = alt < 9000 ? this._spot(d) : null;
    if (p && frame % 20 === 3 && alt < 1500 && speed < 400) {
      const X = p[0] / EXT,
        Y = p[1] / EXT,
        tx = Math.floor(X),
        ty = Math.floor(Y),
        want: [number, number, number][] = [];
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const x = tx + a,
            y = ty + b,
            e = Math.hypot(Math.max(0, x - X, X - x - 1), Math.max(0, y - Y, Y - y - 1));
          if (x >= 0 && y >= 0 && x < N && y < N && e < 0.45 && !this.asked.has(x * N + y)) want.push([e, x, y]);
        }
      if (want.length && !this.busy) {
        want.sort((a, b) => a[0] - b[0]);
        this._find(want[0][1], want[0][2]);
      }
      const far = (k: number) => Math.max(Math.abs(Math.floor(k / N) - tx), Math.abs((k % N) - ty)) > 3;
      for (const k of this.asked.keys()) if (far(k)) this.asked.delete(k);
      for (const T of this.list.values()) if (T.tiles.size && [...T.tiles].every(far)) this._drop(T);
      for (const k of this.stops.keys()) if (far(k)) this.stops.delete(k);
    }
    const c = this._spot(cam),
      on = p && c;
    if (
      p &&
      ((this.dirty && (!this.busy || frame % 40 === 0)) ||
        (this.holeAt && Math.hypot(p[0] - this.holeAt[0], p[1] - this.holeAt[1]) * p[2] > 90))
    )
      this._cut(p);
    const cr = cam.length(),
      sunk = on && this.close && cr < this.earth.ground(cam.scale(1 / cr)).r - 0.5 ? -1 : 1; // negative: the viewer is underground
    this.earth.holes = !!(on && this.close);
    for (const m of this.materials)
      if (c && on && this.close) {
        const h = must(this.holeAt, 'the middle of the openings');
        m.setVector3(
          'uHoleP',
          new Vector3(
            ((c[0] - h[0]) * h[2]) / VIEW + 0.5,
            ((c[1] - h[1]) * h[2]) / VIEW + 0.5,
            (sunk * WORLD * h[2]) / VIEW,
          ),
        );
      } else m.setVector3('uHoleP', new Vector3(0, 0, 0));
    // From the street only the ramps close by can be seen: further away the ground has no opening.
    for (const T of this.list.values()) {
      if (!p || (sunk > 0 && !T.near)) {
        if (T.shown) {
          T.shown = false;
          for (const m of T.meshes) m.setEnabled(false);
        }
        continue;
      }
      T.shown = true;
      for (const m of T.meshes) {
        const q = this.tmp.copyFrom(m.C).addInPlace(this.earth.pos).subtractInPlace(focus),
          l = q.length(),
          show = (sunk < 0 || m.seen) && l < (sunk < 0 ? 1000 : m.open ? 620 : 420);
        m.near = l;
        if (m.isEnabled(false) !== show) m.setEnabled(show);
        if (show && !m.position.equals(q)) m.position.copyFrom(q);
      }
    }
  }
  hide() {
    for (const T of this.list.values()) if (T.shown) for (const m of T.meshes) m.setEnabled(false);
    for (const T of this.list.values()) T.shown = false;
  }
  _drop(T: Tunnel) {
    this.halts = this.halts.filter((h) => h.T !== T);
    for (const m of T.meshes) m.dispose();
    this.list.delete(T.key);
    const gone = new Set(T.segs);
    if (!gone.size) return;
    for (const [k, l] of this.grid) {
      const n = l.filter((s) => !gone.has(s));
      if (n.length) this.grid.set(k, n);
      else this.grid.delete(k);
    }
    this.dirty = true;
  }
}
