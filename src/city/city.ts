// Real buildings from OpenStreetMap, loaded around you while you are low over the Earth.
import { type Mesh, type Scene, type ShaderMaterial, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { Q, World } from '#core/quality.ts';
import type { Elevation } from '#world/earth.ts';
import { CLEAR } from '#world/landmarks.ts';
import type { TilePool } from '#world/planet.ts';
import { put } from '#world/planet.ts';
import { cityMaterial } from '#world/shaders.ts';
import { breath, solid } from '#world/solid.ts';
import { lonLatOf, mercator } from '#world/terrain.ts';
import { EXT, tileDir, Z } from '#world/tile.ts';
import { Detail } from './detail.ts';
import { gateAt, gateGrid } from './gates.ts';
import { addTo, along, must } from './geometry.ts';
import { deckHeight, HIGH, onPlatform } from './station.ts';
import type { Streets } from './streets.ts';
import type { CityBuilt, CityJob, Earth, Foot, GroveData, PlantKind, Shop, SlabData } from './types.ts';
import { recent, tileBytes, tileSource } from './vectorTiles.ts';

type Grove = {
  C: Vector3;
  reach: number;
  mid: Vector3;
  rad: number;
  solids: Float32Array;
  props: Mesh[];
  on?: boolean;
};
/** One square of the map that has been asked for. */
export type CityTile = {
  x: number;
  y: number;
  k: number;
  meshes: Mesh[];
  /** What it has: 0 nothing, 1 the tall buildings, 2 all of them. */
  level: number;
  want: number;
  retry: number;
  job?: Promise<void>;
  extra?: string | null;
  again?: boolean;
  asking?: boolean;
  groves?: Grove[] | null;
  C?: Vector3;
  lights?: Float64Array | null;
  foot?: Foot;
  shops?: Shop[];
  slabs?: SlabData[];
  gates?: Float64Array;
  gateGrid?: Map<number, number[]>;
  decks?: Float64Array;
  deckGrid?: Map<number, number[]>;
  wooded?: boolean;
  /** The buildings by cell, and the box around each. */
  grid?: Map<number, number[]>;
  box?: Float32Array;
};
/** The way out of a wall: distance in metres (negative inside) and direction on the map. */
type Edge = { d: number; x: number; y: number };
/** A tree field of the ground that can be thinned out where buildings really stand. */
type Field = { C: Vector3; props?: Mesh[] | null; solids?: number[] | null; pruned?: number };

const N = 2 ** Z,
  CELL = 128,
  CELLS = EXT / CELL,
  NEAR = 1,
  TOWN = 40, // houses on one square
  WIDE = 2;
export class City {
  scene: Scene;
  earth: Earth;
  pool: TilePool;
  elevation: Elevation;
  tiles = new Map<number, CityTile>();
  /** Goes up when buildings come or go. */
  version = 0;
  failed = false;
  /** Are you in a town, that is on a square with many houses? */
  town = false;
  busy = 0;
  detail = new Detail();
  near: ShaderMaterial;
  far: ShaderMaterial;
  materials: ShaderMaterial[];
  /** The map data of the last squares. */
  bytes = new Map<number, Promise<ArrayBuffer>>();
  _source = tileSource();
  casters: Mesh[] = [];
  groves: Grove[] = [];
  /** Places that are kept clear of trees. */
  open?: { d: Vector3; r: number }[];
  // set by the game
  photo?: (x: number, y: number) => Promise<Uint8Array | Uint8ClampedArray | null>;
  streets?: Streets;
  constructor(scene: Scene, earth: Earth, pool: TilePool, elevation: Elevation) {
    this.scene = scene;
    this.earth = earth;
    this.pool = pool;
    this.elevation = elevation;
    this.near = cityMaterial(scene, earth.def, false);
    this.far = cityMaterial(scene, earth.def, true);
    this.materials = [this.near, this.far];
    earth.city = this;
    earth.blocked = (d) => this.inside(d);
  }

  /** The map data of one square. The squares beside it need it too, so the last ones are kept. */
  _bytes(url: string, x: number, y: number) {
    return recent(this.bytes, x * N + y, 40, async () => (await tileBytes(url, x, y)) ?? new ArrayBuffer(0));
  }
  /** Loads one tile: only tall buildings when it is far, everything with footprints when it is near. */
  _load(x: number, y: number, full: boolean) {
    const k = x * N + y;
    let t = this.tiles.get(k);
    if (!t) {
      t = { x, y, k, meshes: [], level: 0, want: 0, retry: 0 };
      this.tiles.set(k, t);
    }
    const level = full ? 2 : 1;
    if (t.want >= level || performance.now() < t.retry) return t.job ?? null;
    t.want = level;
    this.busy++;
    const job = (async () => {
      const dir = new Vector3(...tileDir(x, y, EXT / 2, EXT / 2)),
        [url] = await Promise.all([this._source(), this.elevation.region(dir)]);
      const own = this._bytes(url, x, y),
        beside = full
          ? Promise.all(
              [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
              ].map(([a, b]) =>
                y + b < 0 || y + b >= N ? null : this._bytes(url, (x + a + N) % N, y + b).catch(() => null),
              ),
            )
          : null,
        buf = await own;
      if (full) t.extra ??= await this.detail.saved(x, y);
      const photo =
        full && this.photo
          ? await Promise.race([this.photo(x, y), new Promise<null>((r) => setTimeout(r, 3000, null))])
          : null;
      const sides = await beside,
        job: CityJob = { x, y, full, buf, beside: sides, extra: t.extra, photo },
        d = await new Promise<CityBuilt | { error: string }>((done) =>
          this.pool.run({ body: 'Earth', city: job }, done),
        );
      this.failed = false;
      if (this.tiles.get(k) !== t || t.level > level || (t.level === level && !t.again)) return;
      t.again = false;
      if ('error' in d) throw new Error(d.error);
      // A few milliseconds of work in each frame. The old houses stay until all new ones are there.
      const fresh: Mesh[] = [];
      let t0 = performance.now();
      for (const q of d.meshes) {
        if (fresh.length && performance.now() - t0 > 3) {
          await breath();
          t0 = performance.now();
          if (this.tiles.get(k) !== t || t.level > level) {
            for (const m of fresh) m.dispose();
            return;
          }
        }
        const m = solid('city', this.scene, q);
        m.hasVertexAlpha = false;
        m.isPickable = false;
        m.material = this.far;
        m.flock = true;
        m.box = q.box;
        m.setEnabled(false);
        fresh.push(m);
      }
      if (d.foot && performance.now() - t0 > 2) {
        await breath();
        if (this.tiles.get(k) !== t || t.level > level) {
          for (const m of fresh) m.dispose();
          return;
        }
      }
      this._drop(t);
      t.groves = null;
      t.C = new Vector3(...d.C);
      t.level = level;
      t.meshes = fresh;
      t.lights = d.lights;
      if (d.foot) {
        t.foot = d.foot;
        this._index(t);
        this._grow(t, d);
        t.shops = must(d.shops, 'the shops').map(([name, kind, a, r, n, w]) => ({
          name,
          kind,
          d: new Vector3(...a),
          r,
          n: new Vector3(...n),
          w,
        }));
        this.version++;
      }
    })()
      .catch((e: Error) => {
        if (![...this.tiles.values()].some((q) => q.level)) this.failed = true;
        t.want = t.level;
        t.retry = performance.now() + 8000;
        if (d3) console.warn('Buildings:', e.message);
      })
      .finally(() => {
        this.busy--;
      });
    t.job = job;
    return job;
  }
  /** Bridges to stand on, and the forests and parks of this tile. */
  _grow(t: CityTile, d: CityBuilt) {
    const gates = must(d.gates, 'the passages'),
      decks = must(d.decks, 'the bridge decks'),
      woods = must(d.woods, 'the woods');
    t.slabs = d.slabs;
    t.gates = gates;
    t.gateGrid = gateGrid(gates);
    t.decks = decks;
    const deckGrid = new Map<number, number[]>();
    t.deckGrid = deckGrid;
    for (let i = 0; i < decks.length; i += 7) {
      const [ax, ay, bx, by, , , w] = decks.subarray(i, i + 7);
      for (let a = Math.floor((Math.min(ax, bx) - w) / CELL); a <= Math.floor((Math.max(ax, bx) + w) / CELL); a++)
        for (let c = Math.floor((Math.min(ay, by) - w) / CELL); c <= Math.floor((Math.max(ay, by) + w) / CELL); c++) {
          addTo(deckGrid, a * CELLS + c, i);
        }
    }
    t.wooded = woods.any;
    t.groves = woods.groves.map((g: GroveData) => {
      const C = new Vector3(g.C[0], g.C[1], g.C[2]);
      return {
        C,
        reach: g.reach || 0,
        mid: new Vector3(g.mid[0], g.mid[1], g.mid[2]),
        rad: g.rad,
        solids: new Float32Array(g.solids),
        props: Object.entries(g.kinds).map(([k, b]) => this.earth.plant(k as PlantKind, b)),
      };
    });
  }
  /** Asks for the small things of the piece of city you are in, then builds that piece again with them. */
  _details(p: { x: number; y: number; px: number; py: number }) {
    if (!this.detail.ready) return;
    let best: CityTile | null = null,
      near = 0.35;
    for (const t of this.tiles.values()) {
      if (t.level < 2 || typeof t.extra === 'string' || t.asking) continue;
      const x = ((p.x + p.px / EXT - t.x + N * 1.5) % N) - N / 2,
        y = p.y + p.py / EXT - t.y,
        e = Math.hypot(Math.max(0, -x, x - 1), Math.max(0, -y, y - 1));
      if (e < near) {
        near = e;
        best = t;
      }
    }
    if (!best) return;
    const t: CityTile = best;
    t.asking = true;
    this.detail.ask(t.x, t.y).then((text) => {
      t.asking = false;
      if (text === null || this.tiles.get(t.k) !== t) return;
      t.extra = text;
      if (text.length > 20) {
        t.again = true;
        t.want = 1;
        this._load(t.x, t.y, true);
      }
    });
  }
  _drop(t: CityTile) {
    for (const m of t.meshes) m.dispose();
    for (const g of t.groves ?? []) for (const p of g.props) this.earth.discard(p);
  }
  /** Radius of the deck of one bridge: the one whose middle runs through this spot in this direction. 0 if there is none. */
  deckOf(d: Vector3, dx: number, dy: number) {
    const p = this._at(d);
    if (!p) return 0;
    const t = this.tiles.get(p.x * N + p.y);
    let best = 0,
      m = 3;
    for (const i of t?.deckGrid?.get(Math.floor(p.px / CELL) * CELLS + Math.floor(p.py / CELL)) ?? []) {
      const D = must(t?.decks, 'the bridge decks'),
        ax = D[i],
        ay = D[i + 1],
        ex = D[i + 2] - ax,
        ey = D[i + 3] - ay,
        l = Math.hypot(ex, ey) || 1,
        k = clamp(((p.px - ax) * ex + (p.py - ay) * ey) / (l * l)),
        e = Math.hypot(ax + ex * k - p.px, ay + ey * k - p.py);
      if (e < m && Math.abs(ex * dx + ey * dy) / l > 0.8) {
        m = e;
        best = D[i + 4] + (D[i + 5] - D[i + 4]) * k;
      }
    }
    return best;
  }
  /** Radius of the highest bridge deck at or below `r` here, or 0. */
  deck(d: Vector3, r: number) {
    const p = this._at(d);
    if (!p) return 0;
    const t = this.tiles.get(p.x * N + p.y);
    let best = 0;
    for (const i of t?.deckGrid?.get(Math.floor(p.px / CELL) * CELLS + Math.floor(p.py / CELL)) ?? []) {
      const D = must(t?.decks, 'the bridge decks'),
        ax = D[i],
        ay = D[i + 1],
        dx = D[i + 2] - ax,
        dy = D[i + 3] - ay,
        k = along(ax, ay, dx, dy, p.px, p.py),
        h = D[i + 4] + (D[i + 5] - D[i + 4]) * k;
      if (h <= r && h > best && Math.hypot(ax + dx * k - p.px, ay + dy * k - p.py) <= D[i + 6]) best = h;
    }
    return best;
  }
  /** Radius of the station platform here, if it is at or below `r`, or 0. */
  slab(d: Vector3, r: number) {
    const p = this._at(d);
    if (!p) return 0;
    const t = this.tiles.get(p.x * N + p.y);
    let best = 0;
    for (const l of t?.slabs ?? []) {
      if (!onPlatform([l], p.px, p.py)) continue;
      const h =
        (l.high
          ? deckHeight(must(l.S, 'tracks of a high platform'), p.px, p.py, must(t?.foot, 'the footprints').unit)
          : this.earth.ground(d).r) + HIGH;
      if (h <= r && h > best) best = h;
    }
    return best;
  }
  _index(t: CityTile) {
    const { items, rings, pts } = must(t.foot, 'the footprints'),
      grid = new Map<number, number[]>(),
      box = new Float32Array((items.length / 5) * 4);
    t.grid = grid;
    t.box = box;
    for (let b = 0; b < items.length / 5; b++) {
      const s = rings[items[b * 5] * 2],
        n = rings[items[b * 5] * 2 + 1];
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      for (let i = s; i < s + n; i++) {
        x0 = Math.min(x0, pts[i * 2]);
        x1 = Math.max(x1, pts[i * 2]);
        y0 = Math.min(y0, pts[i * 2 + 1]);
        y1 = Math.max(y1, pts[i * 2 + 1]);
      }
      box.set([x0, y0, x1, y1], b * 4);
      for (let i = Math.floor(x0 / CELL); i <= Math.min(CELLS - 1, Math.floor(x1 / CELL)); i++)
        for (let j = Math.floor(y0 / CELL); j <= Math.min(CELLS - 1, Math.floor(y1 / CELL)); j++) {
          addTo(grid, i * CELLS + j, b);
        }
    }
  }
  _at(d: { x: number; y: number; z: number }) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z);
    if (Math.abs(lat) > 84) return null;
    const [u, v] = mercator(lon, lat),
      x = Math.floor(u * N) % N,
      y = Math.floor(v * N);
    return { x, y, px: (u * N - Math.floor(u * N)) * EXT, py: (v * N - y) * EXT };
  }
  /** Distance in metres from a point to a building's outline (negative inside), and the way out. */
  _edge(t: CityTile, b: number, x: number, y: number): Edge {
    const { items, rings, pts, unit } = must(t.foot, 'the footprints');
    let inside = false,
      best = 1e18,
      ox = 0,
      oy = 0;
    for (let r = items[b * 5]; r < items[b * 5] + items[b * 5 + 1]; r++) {
      const s = rings[r * 2],
        n = rings[r * 2 + 1];
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = pts[(s + j) * 2],
          ay = pts[(s + j) * 2 + 1],
          bx = pts[(s + i) * 2],
          by = pts[(s + i) * 2 + 1];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
        const dx = bx - ax,
          dy = by - ay,
          k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))),
          qx = ax + dx * k - x,
          qy = ay + dy * k - y,
          l = qx * qx + qy * qy;
        if (l < best) {
          best = l;
          ox = qx;
          oy = qy;
        }
      }
    }
    const l = Math.sqrt(best) || 1e-6,
      s = inside ? 1 : -1;
    return { d: l * unit * -s, x: (ox / l) * s, y: (oy / l) * s };
  }
  /** Visits every building within `m` metres of a direction. */
  _each(d: Vector3, m: number, fn: (q: Edge, bot: number, top: number, slope: boolean) => void) {
    const p = this._at(d);
    if (!p) return;
    for (let a = -1; a <= 1; a++)
      for (let c = -1; c <= 1; c++) {
        const t = this.tiles.get(((((p.x + a) % N) + N) % N) * N + p.y + c);
        if (!t?.foot) continue;
        const x = p.px - a * EXT,
          y = p.py - c * EXT,
          e = m / t.foot.unit;
        if (x < -e || y < -e || x > EXT + e || y > EXT + e) continue;
        const seen = new Set<number>(),
          grid = must(t.grid, 'the grid of buildings'),
          B = must(t.box, 'the boxes of buildings');
        for (let i = Math.max(0, Math.floor((x - e) / CELL)); i <= Math.min(CELLS - 1, Math.floor((x + e) / CELL)); i++)
          for (
            let j = Math.max(0, Math.floor((y - e) / CELL));
            j <= Math.min(CELLS - 1, Math.floor((y + e) / CELL));
            j++
          )
            for (const b of grid.get(i * CELLS + j) ?? []) {
              if (seen.has(b)) continue;
              seen.add(b);
              const o = b * 4;
              if (x < B[o] - e || y < B[o + 1] - e || x > B[o + 2] + e || y > B[o + 3] + e) continue;
              const q = this._edge(t, b, x, y);
              if (q.d > m) continue;
              const { items: I, unit } = must(t.foot, 'the footprints');
              let top = I[b * 5 + 3];
              const s = I[b * 5 + 4],
                g = Math.abs(s);
              if (g)
                top =
                  g +
                  (top - g) *
                    Math.min(1, Math.max(0, -q.d) / ((Math.min(B[o + 2] - B[o], B[o + 3] - B[o + 1]) * unit) / 2));
              fn(q, I[b * 5 + 2], top, s < 0);
            }
      }
  }
  /** Radius of the highest roof at or below `r` under this spot, or 0. */
  roof(d: Vector3, r: number) {
    let best = Math.max(this.deck(d, r), this.slab(d, r));
    this._each(d, 0, (_q, _bot, top) => {
      if (top <= r && top > best) best = top;
    });
    return best;
  }
  /** The street through a building at this spot, if any. */
  _gate(d: Vector3) {
    const p = this._at(d),
      t = p && this.tiles.get(p.x * N + p.y);
    return p && t?.gates?.length ? gateAt(t.gates, must(t.gateGrid, 'the grid of passages'), p.px, p.py) : null;
  }
  /** Is this point (radius r) inside a building? Without r: is the ground here built over? */
  inside(d: Vector3, r?: number) {
    let hit = false;
    this._each(d, 0, (_q, bot, top) => {
      if (r === undefined || (r > bot && r < top)) hit = true;
    });
    if (hit && r !== undefined) {
      const g = this._gate(d);
      if (g && g.over < 0 && r < g.top) return false;
    }
    return hit;
  }
  _unit(d: Vector3) {
    return (40075017 * Math.sqrt(1 - d.y * d.y)) / N / EXT;
  }
  /** Metres to the nearest building, at most `max`. */
  room(d: Vector3, max: number) {
    let best = max;
    this._each(d, max, (q) => {
      best = Math.min(best, q.d);
    });
    return best;
  }
  /** The push needed to keep something `w` metres wide out of walls between radii lo and hi, or null. */
  push(d: Vector3, lo: number, hi: number, w: number) {
    let best: Edge | null = null as Edge | null;
    this._each(d, w, (q, bot, top, slope) => {
      if (slope || top <= lo || bot >= hi) return;
      if (!best || q.d < best.d) best = q;
    });
    if (!best) return null;
    const l = Math.hypot(d.x, d.z),
      gate = this._gate(d);
    if (gate && lo - 0.9 < gate.top - 1.5) {
      const u = this._unit(d),
        over = gate.over * u + w;
      if (over <= 0) return null;
      if (best.d < 0 && over < w + 3) {
        const e = Math.hypot(gate.x, gate.y) || 1,
          m = (over + 0.02) / e;
        return new Vector3(-d.z / l, 0, d.x / l)
          .scale(gate.x * m)
          .add(new Vector3((-d.y * d.x) / l, l, (-d.y * d.z) / l).scale(-gate.y * m));
      }
    }
    const k = w - best.d;
    return new Vector3(-d.z / l, 0, d.x / l)
      .scale(best.x * k)
      .add(new Vector3((-d.y * d.x) / l, l, (-d.y * d.z) / l).scale(-best.y * k));
  }

  /** Loads everything within reach of one spot, for starting there. */
  around(d: Vector3) {
    const p = this._at(d);
    if (!p) return null;
    const all: (Promise<void> | null)[] = [];
    for (let a = -1; a <= 1; a++)
      for (let c = -1; c <= 1; c++)
        if (
          p.px + a * -EXT < EXT + 600 &&
          p.px + a * -EXT > -600 &&
          p.py + c * -EXT < EXT + 600 &&
          p.py + c * -EXT > -600
        )
          all.push(this._load((p.x + a + N) % N, p.y + c, true));
    return Promise.all(all);
  }

  update(d: Vector3, alt: number, speed: number, focus: Vector3, cam: Vector3, frame: number) {
    const p = this._at(d);
    if (p && frame % 10 === 0 && alt < 9000 && speed < 1500) {
      const want: [x: number, y: number, ring: number, far: number][] = [],
        W = Q.ring;
      for (let a = -W; a <= W; a++)
        for (let c = -W; c <= W; c++)
          want.push([
            (p.x + a + N) % N,
            p.y + c,
            Math.max(Math.abs(a), Math.abs(c)),
            Math.hypot(a + 0.5 - p.px / EXT, c + 0.5 - p.py / EXT),
          ]);
      want.sort((a, b) => a[3] - b[3]);
      for (const [x, y, ring] of want) {
        if (this.busy >= 3) break;
        if (y >= 0 && y < N) this._load(x, y, ring <= NEAR && alt < 3500);
      }
    }
    if (p && frame % 30 === 7 && alt < 700 && speed < 150) this._details(p);
    const mine = p && this.tiles.get(p.x * N + p.y);
    this.town = (mine?.foot?.items.length || 0) / 5 >= TOWN;
    this.casters = [];
    this.groves = [];
    for (const t of this.tiles.values()) {
      const dx = p ? Math.abs(((t.x - p.x + N * 1.5) % N) - N / 2) : 99,
        away = p ? Math.max(dx, Math.abs(t.y - p.y)) : 99;
      if (away > WIDE + 1 || alt > 14000) {
        this._drop(t);
        this.tiles.delete(t.k);
        if (t.foot) this.version++;
        continue;
      }
      if (!t.level || !t.C) continue;
      const at = t.C.add(this.earth.pos).subtractInPlace(focus);
      for (const m of t.meshes) {
        m.setEnabled(true);
        put(m, at);
        const { center, radius } = m.getBoundingInfo().boundingSphere,
          e = Vector3.Distance(center.add(at), cam) - radius;
        m.near = Math.max(0, e);
        m.material = e < 90 ? this.near : this.far;
        if (e < Q.casters) this.casters.push(m);
      }
      for (const g of t.groves ?? []) {
        const c = g.C.add(this.earth.pos).subtractInPlace(focus),
          v = c.add(g.mid).subtractInPlace(cam),
          e = v.length() - g.rad,
          on = World.trees && e < (g.reach ? Q.small : Q.grove) && (e < 60 || this.earth.sees(v, g.rad));
        if (!on && !g.on) continue;
        g.on = on;
        for (const p of g.props) {
          const m = this.earth.show(p, on, e > Q.lod, c);
          if (e < Q.casters) this.casters.push(m);
        }
        if (on && e < 60) this.groves.push(g);
      }
    }
    // Take away trees that grew where a building, a road or a river really is.
    let left = frame % 3 ? 0 : 3;
    if (left)
      for (const n of this.earth.live) {
        if (!left) break;
        const streets = must(this.streets, 'the streets');
        if (!n.props || n.pruned === this.version + streets.version * 1e5 || !n.props.some((q) => q.isEnabled()))
          continue;
        n.pruned = this.version + streets.version * 1e5;
        left--;
        this._prune(n as Field);
      }
  }
  hide() {
    this.town = false;
    this.groves = [];
    for (const t of this.tiles.values()) {
      for (const m of t.meshes) m.setEnabled(false);
      for (const g of t.groves ?? []) for (const m of g.props) this.earth.show(m, false);
    }
    this.casters = [];
  }
  _prune(n: Field) {
    this.open ??= CLEAR.map(([a, b, r]) => {
      const u = (a * Math.PI) / 180,
        v = (b * Math.PI) / 180;
      return { d: new Vector3(Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)), r: r / 6371000 };
    });
    const d = new Vector3(),
      open = this.open.filter((q) => Vector3.Distance(q.d, n.C.normalizeToNew()) < 0.0005),
      test = (x: number, y: number, z: number) => {
        d.set(n.C.x + x, n.C.y + y, n.C.z + z).normalize();
        return open.some((q) => Vector3.Distance(q.d, d) < q.r) || this.streets?.paved(d) || this.room(d, 1.6) < 1.5;
      };
    const mapped = (x: number, y: number, z: number) => {
      d.set(n.C.x + x, n.C.y + y, n.C.z + z).normalize();
      const p = this._at(d);
      return p && this.tiles.get(p.x * N + p.y)?.wooded;
    };
    for (const p of n.props ?? []) {
      if (p.built) continue;
      const tree = p.name !== 'rock';
      const m = must(p.mats, 'the places of the scenery');
      let any = false;
      for (let i = 0; i < m.length; i += 16)
        if (
          (m[i] || m[i + 1] || m[i + 2]) &&
          ((tree && mapped(m[i + 12], m[i + 13], m[i + 14])) || test(m[i + 12], m[i + 13], m[i + 14]))
        ) {
          m.fill(0, i, i + 12);
          any = true;
        }
      if (any) {
        p.thinInstanceSetBuffer('matrix', m, 16, true);
        p.low?.dispose();
        p.low = undefined;
        p.flat?.dispose();
        p.flat = undefined;
      }
    }
    const s = must(n.solids, 'what stands on this ground');
    for (let i = 0; i < s.length; i += 4)
      if (s[i + 3] > 0 && (mapped(s[i], s[i + 1], s[i + 2]) || test(s[i], s[i + 1], s[i + 2]))) s[i + 3] = -50;
  }
}
const d3 = import.meta.env.DEV;
