// The real railways above ground: where the tracks run, how high they lie, and where the stations are. The trains themselves are in trains.js.

import { asker } from '#core/ask.ts';
import { Vector3 } from '#core/babylon.ts';
import { EXT, Z } from '#world/tile.ts';
import type { City } from './city.ts';
import { addTo, dirAt } from './geometry.ts';
import type { Streets } from './streets.ts';
import type { Tunnels } from './tunnels.ts';
import type {
  Earth,
  Halting,
  Pair,
  PlatformSpot,
  RailSquare,
  SquareRequest,
  Station,
  SurfaceReply,
  TrackPoint,
  TrackRoad,
  TrackSeg,
} from './types.ts';

type Place = Station<TrackSeg, RailSquare>;

const N = 2 ** Z,
  WORLD = N * EXT,
  CELL = 64,
  STEP = 14,
  cell = (x: number, y: number) => Math.floor(x / CELL) * 2e6 + Math.floor(y / CELL);

export class Rails {
  earth: Earth;
  city: City;
  tunnels: Tunnels;
  streets: Pick<Streets, 'kind'>;
  asked = new Set<number>();
  list = new Map<string, RailSquare>();
  grid = new Map<number, TrackSeg[]>();
  stops = new Map<number, Place[]>();
  halts: Halting<TrackSeg, RailSquare>[] = [];
  busy = 0;
  retry = 0;
  t = 0;
  ask = asker<SquareRequest, SurfaceReply>(
    new Worker(new URL('./tunnelWorker.ts', import.meta.url), { type: 'module' }),
  );
  /** A direction that is filled in and used again. */
  vd?: Vector3;
  constructor(earth: Earth, city: City, tunnels: Tunnels, streets: Pick<Streets, 'kind'>) {
    this.earth = earth;
    this.city = city;
    this.tunnels = tunnels;
    this.streets = streets;
  }
  async _load(x: number, y: number) {
    const k = x * N + y;
    this.asked.add(k);
    this.busy++;
    try {
      const q = await this.ask({ url: await this.city._source(), x, y, surface: true });
      if (this.asked.has(k)) this._build(q, k);
    } catch (e) {
      this.asked.delete(k);
      this.retry = performance.now() + 9000;
      if (import.meta.env.DEV) console.warn('Tracks:', (e as Error).message);
    } finally {
      this.busy--;
    }
  }
  _build({ nodes, edges, stops, spurs }: SurfaceReply, k: number) {
    const T: RailSquare = { key: `s${k}`, k, out: true, spurs, segs: [] },
      add = (x: number, y: number): TrackPoint => ({ x, y, d: dirAt(x, y), h: 0, due: 0, v: null }),
      V = nodes.map((p) => add(p[0], p[1]));
    this.list.set(T.key, T);
    if (!nodes.length) return;
    const unit = (40075017 * Math.sqrt(1 - V[0].d[1] ** 2)) / WORLD;
    T.unit = unit;
    for (const e of edges) {
      const p = e.p,
        run = [0];
      let len = 0;
      for (let i = 2; i < p.length; i += 2) {
        len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        run.push(len);
      }
      const n = Math.max(1, Math.round((len * unit) / STEP)),
        s = [V[e.a]],
        road: TrackRoad = { rail: true, metro: e.metro, tram: e.tram, slow: e.slow, bridge: e.bridge };
      let j = 1;
      for (let i = 1; i < n; i++) {
        const at = (len * i) / n;
        while (run[j] < at) j++;
        const f = (at - run[j - 1]) / (run[j] - run[j - 1] || 1);
        s.push(add(p[j * 2 - 2] + (p[j * 2] - p[j * 2 - 2]) * f, p[j * 2 - 1] + (p[j * 2 + 1] - p[j * 2 - 1]) * f));
      }
      s.push(V[e.b]);
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1],
          b = s[i],
          l = Math.hypot(b.x - a.x, b.y - a.y);
        if (!l) continue;
        const dir: Pair = [(b.x - a.x) / l, (b.y - a.y) / l];
        b.dir = dir;
        a.dir ??= dir;
        if (e.bridge) {
          a.bridge = b.bridge = true;
          a.way ??= [(b.x - a.x) / l, (b.y - a.y) / l];
          b.way ??= a.way;
        }
        const q = { a, b, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l, road, i, unit, out: true, T: T.key };
        T.segs.push(q);
        const m = Math.ceil(l / CELL);
        let last = -1;
        for (let z = 0; z <= m; z++) {
          const c = cell(a.x + ((b.x - a.x) * z) / m, a.y + ((b.y - a.y) * z) / m);
          if (c === last) continue;
          last = c;
          addTo(this.grid, c, q);
        }
      }
    }
    for (const p of V) p.node = true;
    const out: Place[] = [];
    for (const s of stops) {
      const [x, y] = s.p,
        near = new Map<TrackRoad, { m: number; q: TrackSeg; t: number }>(),
        R = Math.ceil(75 / unit / CELL);
      for (let i = -R; i <= R; i++)
        for (let j = -R; j <= R; j++)
          for (const q of this.grid.get(cell(x + i * CELL, y + j * CELL)) ?? []) {
            const { t, e } = this.tunnels._near(q, x, y),
              m = e * unit;
            if (m < 75 && m < (near.get(q.road)?.m ?? 1e9)) near.set(q.road, { m, q, t });
          }
      let l = [...near.values()].filter((o) =>
        s.tram ? o.q.road.tram && o.m < 24 : !o.q.road.tram && o.q.road.metro === s.metro,
      );
      if (!l.length && !s.metro && !s.tram) l = [...near.values()].filter((o) => !o.q.road.tram);
      if (!l.length) continue;
      l.sort((a, b) => a.m - b.m);
      if (s.tram) l.length = Math.min(l.length, 2);
      for (const { m, q, t } of l)
        if (!((q.haltM ?? Number.NaN) < m)) {
          if (!q.halt) this.halts.push({ s: q, T });
          Object.assign(q, { halt: s.name, haltM: m, haltT: t });
        }
      out.push({
        name: s.name,
        metro: s.metro,
        tram: !!s.tram,
        out: true,
        d: new Vector3(...dirAt(x, y)),
        x,
        y,
        unit,
        k,
        tracks: l.slice(0, 8),
      });
    }
    this.stops.set(k, out);
  }
  /** Radius of the track at one of its points: on the ground, on the deck of a bridge, or on the ramp down to a tunnel. */
  height(p: Pick<TrackPoint, 'd' | 'x' | 'y' | 'bridge' | 'way' | 'node' | 'dir'>) {
    this.vd ??= new Vector3();
    const d = this.vd;
    d.set(...p.d);
    const g = this.earth.ground(d).r;
    if (p.bridge) {
      const h = (p.way && this.city.deckOf(d, ...p.way)) || this.city.deck(d, g + 90); // its own bridge, not one that crosses above
      if (h > g - 1) return h + 0.02;
      if (!this._near(d)) return g + 6;
    }
    // The last point of a track may lie right in the mouth of a tunnel.
    if (p.node) {
      let best: TrackPoint | null = null,
        m = 7;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const s of this.tunnels.grid.get(cell(p.x + i * 7, p.y + j * 7)) ?? [])
            if (s.road.rail && !s.road.open)
              for (const o of [s.a, s.b]) {
                const e = Math.hypot(o.x - p.x, o.y - p.y);
                if (e < m && g - o.h < 14) {
                  m = e;
                  best = o;
                }
              }
      if (best) return best.h;
    }
    // Down a ramp only where it is its own: tracks beside a ramp or above a tunnel stay up. Where a hill is steep, the deep end of a ramp has a roof, and the track goes on under it. A track that joins one on a ramp comes down bit by bit.
    let best = 0,
      m = 3.4;
    for (const s of p.x == null ? [] : (this.tunnels.grid.get(cell(p.x, p.y)) ?? [])) {
      if (!s.road.rail || !s.road.open || (p.dir && Math.abs(p.dir[0] * s.dx + p.dir[1] * s.dy) < 0.8)) continue;
      const { t, e } = this.tunnels._near(s, p.x, p.y),
        o = e * s.unit;
      if (o < m - 0.02) {
        m = o;
        best = s.a.h + (s.b.h - s.a.h) * t;
      }
    }
    if (!best) return g;
    const k = Math.min(1, (3.4 - m) / 2.6);
    return g + (best - g) * k * k * (3 - 2 * k);
  }
  _near(d: Vector3) {
    const p = this.city._at(d);
    return !!p && this.city.tiles.get(p.x * N + p.y)?.level === 2;
  }
  /** Brings the height of a point up to date. The ground gets more exact as you come closer, so it is asked again now and then. */
  fresh(p: TrackPoint, force?: boolean) {
    if (!force && (p.due ?? 0) > this.t) return false;
    const h = this.height(p),
      same = Math.abs(h - p.h) < 0.02;
    p.h = h;
    if (p.v) p.v.set(p.d[0] * h, p.d[1] * h, p.d[2] * h);
    else p.v = new Vector3(p.d[0] * h, p.d[1] * h, p.d[2] * h);
    p.due = this.t + (same ? 12 : 2.5);
    return true;
  }
  /** Does another track lie next to this one? */
  _side(s: TrackSeg, z: number, x: number, y: number) {
    const w = (3.7 / s.unit) * z,
      u = x - s.dy * w,
      v = y + s.dx * w;
    return !(this.grid.get(cell(u, v)) ?? []).some(
      (o) => o.road !== s.road && this.tunnels._near(o, u, v).e < 2.1 / s.unit,
    );
  }
  /** A free spot beside the track where a train stops: a direction, a radius, the way of the track and whether it is up on a bridge. Null while the houses there are not loaded. */
  platform(st: Place): PlatformSpot | null {
    if (st.at !== undefined || !this._near(st.d)) return st.at ?? null;
    st.at = null;
    let first: PlatformSpot | null = null;
    for (const { q: s, t } of st.tracks)
      for (const m of st.tram ? [0] : [0, 14, -14, 28, -28])
        for (const w of st.tram ? [2.9, 4.2, 5.6, 7, 8.6] : [2.9])
          for (const z of [1, -1]) {
            const x = s.a.x + (s.b.x - s.a.x) * t + (s.dx * m) / s.unit,
              y = s.a.y + (s.b.y - s.a.y) * t + (s.dy * m) / s.unit;
            let q = s;
            if (m) {
              const found = (this.grid.get(cell(x, y)) ?? [])
                .map((o) => ({ o, e: this.tunnels._near(o, x, y).e * s.unit }))
                .filter((o) => o.e < 2.5 && Math.abs(o.o.dx * s.dx + o.o.dy * s.dy) > 0.9)
                .sort((a, b) => Number(b.o.road === s.road) - Number(a.o.road === s.road) || a.e - b.e)[0]?.o;
              if (!found) continue;
              q = found;
            }
            if (!this._side(q, z, x, y)) continue;
            const r = this.height({
                x,
                y,
                d: dirAt(x, y),
                dir: [q.dx, q.dy],
                bridge: q.road.bridge,
                way: [q.dx, q.dy],
              }),
              at = (w: number) => new Vector3(...dirAt(x - ((q.dy * w) / q.unit) * z, y + ((q.dx * w) / q.unit) * z)),
              g = this.earth.ground(at(0)).r,
              up = r - g > 2.5,
              high = up ? [2.4, 2.9].find((w) => this.city.slab(at(w), r + 1.2) > r - 0.5) : 0,
              d = at(up ? high || 2 : w),
              stand = up ? (high ? this.city.slab(d, r + 1.2) : r) : Math.max(g, this.city.slab(d, g + 2));
            if (r < g - 1 || this.city.inside(d, r + 1) || (!up && this.streets.kind(d) === 2)) continue;
            const spot: PlatformSpot = {
              q,
              t: this.tunnels._near(q, x, y).t,
              d,
              r: up || stand > g ? stand : this.earth.ground(d).r,
              up,
              sign: up ? null : at(w + 0.9),
              along: new Vector3(...q.b.d).subtractInPlace(new Vector3(...q.a.d)).normalize(),
            };
            if (stand > (up ? r : g)) {
              st.at = spot;
              return spot;
            }
            first ??= spot; // a real platform is best
          }
    st.at = first;
    return first;
  }
  *stations() {
    for (const l of this.stops.values()) yield* l;
  }
  update(d: Vector3, alt: number, dt: number, frame: number) {
    this.t += dt;
    if (frame % 20 !== 11 || alt > 4000) return;
    const p = this.tunnels._spot(d);
    if (!p) return;
    const X = p[0] / EXT,
      Y = p[1] / EXT,
      tx = Math.floor(X),
      ty = Math.floor(Y);
    const far = (k: number) => Math.max(Math.abs(Math.floor(k / N) - tx), Math.abs((k % N) - ty)) > 2;
    for (const T of [...this.list.values()]) if (far(T.k)) this._drop(T);
    for (const k of this.asked) if (far(k)) this.asked.delete(k);
    if (this.busy || performance.now() < this.retry) return;
    let best: [number, number, number] | null = null;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const x = tx + a,
          y = ty + b,
          e = Math.hypot(Math.max(0, x - X, X - x - 1), Math.max(0, y - Y, Y - y - 1));
        if (x >= 0 && y >= 0 && x < N && y < N && e < 0.8 && !this.asked.has(x * N + y) && (!best || e < best[0]))
          best = [e, x, y];
      }
    if (best) this._load(best[1], best[2]);
  }
  _drop(T: RailSquare) {
    this.list.delete(T.key);
    this.stops.delete(T.k);
    this.halts = this.halts.filter((h) => h.T !== T);
    const gone = new Set(T.segs);
    if (gone.size)
      for (const [k, l] of this.grid) {
        const n = l.filter((s) => !gone.has(s));
        if (n.length === l.length) continue;
        if (n.length) this.grid.set(k, n);
        else this.grid.delete(k);
      }
  }
}
