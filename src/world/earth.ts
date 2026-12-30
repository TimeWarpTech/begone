import { asker } from '#core/ask.ts';
import {
  Constants,
  type Engine,
  RawTexture,
  type Scene,
  type ShaderMaterial,
  Texture,
  type Vector3,
} from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { TilePool } from './planet.ts';
import { faceDir, lonLatOf, mercator, TZ_MAX, tileKey, zoomFor } from './terrain.ts';
import type { ElevationTiles, HeightAnswer, HeightRequest, PictureAnswer, PictureRequest } from './types.ts';

/** A request that waits for a free helper. */
type Shaping = { m: HeightRequest; ok(answer: HeightAnswer): void; no(error: unknown): void };
/** One square of photos. `slot`: what each place of the picture holds, `full`: whether it has arrived. */
type Layer = {
  z: number;
  t: RawTexture;
  slot: (string | null)[];
  full: boolean[];
  cx: number;
  cy: number;
  on: boolean;
  retry?: number;
};
type Photo = { l: Layer; s: number; k: string; x: number; y: number };
type Bytes = PictureAnswer['a'];
/** A country or a sea: its name, continent and outlines as longitude and latitude by turns, with their boxes. */
type Land = { n: string; c: string; p: number[][]; b?: [number, number, number, number][] };
export type City = [name: string, lon: number, lat: number, population: number];
export type PlaceData = { countries: Land[]; seas: Land[]; cities: City[] };

const ELEV = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const PHOTO = (z: number, x: number, y: number) =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
const helper = <Request extends object, Response extends object>() =>
    asker<Request, Response>(new Worker(new URL('./pixelWorker.ts', import.meta.url), { type: 'module' })),
  decode = helper<PictureRequest, PictureAnswer>();
// Photos and heights have their own helpers, so neither waits for the other.
const shapers = Array.from({ length: (navigator.hardwareConcurrency || 4) >= 6 ? 2 : 1 }, () => ({
    ask: helper<HeightRequest, HeightAnswer>(),
    n: 0,
  })),
  line: Shaping[] = [];
/** Asks for the heights of one tile. What you need right now goes to the front of the line. */
const shape = (m: HeightRequest, first?: boolean) =>
  new Promise<HeightAnswer>((ok, no) => {
    line[first ? 'unshift' : 'push']({ m, ok, no });
    next();
  });
function next() {
  while (line.length) {
    const w = shapers.reduce((a, b) => (b.n < a.n ? b : a));
    if (w.n >= 7) return;
    const q = line.shift() as Shaping;
    w.n++;
    w.ask(q.m)
      .then(q.ok, q.no)
      .finally(() => {
        w.n--;
        next();
      });
  }
}

/** Real elevation, fetched as it is needed and shared with the terrain workers. */
export class Elevation {
  pool: TilePool;
  store: ElevationTiles;
  /** Tiles on their way, when each was last used, and those that did not come. */
  wait: Map<number, Promise<void>>;
  used: Map<number, number>;
  failed: Set<number>;
  n: number;
  constructor(pool: TilePool, store: ElevationTiles) {
    this.pool = pool;
    this.store = store;
    this.wait = new Map();
    this.used = new Map();
    this.failed = new Set();
    this.n = 0;
  }
  _get(z: number, x: number, y: number, first?: boolean) {
    const k = tileKey(z, x, y);
    this.used.set(k, ++this.n);
    if (this.store.has(k) || this.failed.has(k)) return null;
    if (this.wait.has(k)) {
      if (first) {
        const i = line.findIndex((q) => q.m.key === k);
        if (i > 0) line.unshift(line.splice(i, 1)[0]);
      }
      return this.wait.get(k);
    }
    const p = shape({ key: k, tile: { tpl: ELEV, z, x, y } }, first)
      .then(({ a, flat }) => {
        if (flat) a.flat = flat;
        this.store.set(k, a);
        this.pool.tile('earth', k, a, flat);
        this._trim();
      })
      .catch(() => {
        this.failed.add(k);
        setTimeout(() => this.failed.delete(k), 20000);
      })
      .finally(() => this.wait.delete(k));
    this.wait.set(k, p);
    return p;
  }
  _trim() {
    if (this.store.size < 650) return;
    const old = [...this.store.keys()].sort((a, b) => (this.used.get(a) ?? 0) - (this.used.get(b) ?? 0)).slice(0, 120);
    for (const k of old) {
      this.store.delete(k);
      this.used.delete(k);
      this.pool.tile('earth', k, null);
    }
  }
  _around(dirs: Triple[], z: number) {
    const n = 2 ** z,
      keys = new Map<number, [number, number]>(),
      m = 3 / 256;
    for (const d of dirs) {
      const [lon, lat] = lonLatOf(d[0], d[1], d[2]);
      if (Math.abs(lat) > 84.5) continue;
      const [u, v] = mercator(lon, lat);
      for (const a of [-m, m])
        for (const b of [-m, m]) {
          const x = ((Math.floor(u * n + a) % n) + n) % n,
            y = Math.min(n - 1, Math.max(0, Math.floor(v * n + b)));
          keys.set(x * n + y, [x, y]);
        }
    }
    return [...keys.values()].map(([x, y]) => this._get(z, x, y)).filter(Boolean);
  }
  /** Resolves once the elevation needed to build a terrain tile has arrived (or failed). */
  forNode(f: number, l: number, i: number, j: number, cell: number, props: boolean) {
    const z = zoomFor(l, cell);
    if (!z && !props) return null;
    const S = 2 ** l,
      dirs: Triple[] = [];
    for (let a = 0; a <= 2; a++)
      for (let b = 0; b <= 2; b++) dirs.push(faceDir(f, ((i + a / 2) / S) * 2 - 1, ((j + b / 2) / S) * 2 - 1));
    const p = [...(z ? this._around(dirs, z) : []), ...(props ? this._around(dirs, TZ_MAX) : [])];
    return p.length ? Promise.all(p) : null;
  }
  /** Asks for every coarser level around one spot at once. Otherwise the ground would ask for them one after another while it gets sharper. */
  ahead(d: Vector3) {
    for (let z = 6; z < TZ_MAX; z++) {
      const n = 2 ** z,
        [lon, lat] = lonLatOf(d.x, d.y, d.z);
      if (Math.abs(lat) > 84) return;
      const [u, v] = mercator(lon, lat),
        x = Math.round(u * n),
        y = Math.round(v * n);
      for (const a of [-1, 0])
        for (const b of [-1, 0]) if (y + b >= 0 && y + b < n) this._get(z, (((x + a) % n) + n) % n, y + b, true);
    }
  }
  /** Loads the full detail within `m` metres of a spot, before anything else. */
  spot(d: Vector3, m: number) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z);
    if (Math.abs(lat) > 84.5) return null;
    const [u, v] = mercator(lon, lat),
      n = 2 ** TZ_MAX,
      U = u * n,
      V = v * n,
      r = m / ((40075017 * Math.cos((lat * Math.PI) / 180)) / n),
      p: (Promise<void> | null | undefined)[] = [];
    for (let x = Math.floor(U - r); x <= Math.floor(U + r); x++)
      for (let y = Math.max(0, Math.floor(V - r)); y <= Math.min(n - 1, Math.floor(V + r)); y++)
        p.push(this._get(TZ_MAX, ((x % n) + n) % n, y, true));
    return Promise.all(p);
  }
  /** Loads the full detail around one direction, for choosing a landing spot. */
  region(d: Vector3, tiles = 1) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z),
      [u, v] = mercator(lon, Math.max(-84, Math.min(84, lat))),
      n = 2 ** TZ_MAX,
      p: (Promise<void> | null | undefined)[] = [];
    for (let a = -tiles; a <= tiles; a++)
      for (let b = -tiles; b <= tiles; b++)
        p.push(
          this._get(
            TZ_MAX,
            (((Math.floor(u * n) + a) % n) + n) % n,
            Math.min(n - 1, Math.max(0, Math.floor(v * n) + b)),
          ),
        );
    return Promise.all(p);
  }
}

// Satellite photos as nested squares around the viewer: each level covers 4 times the width of the one before.
const LEVELS = [14, 12, 10, 8, 6],
  TOP = [16e3, 70e3, 280e3, 1.1e6, 4.5e6],
  SIDE = 8;
export class Photos {
  engine: Engine;
  blank: Uint8Array<ArrayBuffer>;
  busy: number;
  queue: Photo[];
  cache: Map<string, Bytes>;
  uploads: [Photo, Bytes][];
  wipe: Photo[];
  layers: Layer[];
  asked?: Map<string, Promise<Bytes | null>>;
  constructor(scene: Scene) {
    this.engine = scene.getEngine() as Engine;
    this.blank = new Uint8Array(256 * 256 * 4);
    this.busy = 0;
    this.queue = [];
    this.cache = new Map();
    this.uploads = [];
    this.wipe = [];
    this.layers = LEVELS.map((z): Layer => {
      const t = new RawTexture(
        null,
        SIDE * 256,
        SIDE * 256,
        Constants.TEXTUREFORMAT_RGBA,
        scene,
        false,
        false,
        Texture.BILINEAR_SAMPLINGMODE,
      );
      t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
      return { z, t, slot: new Array(SIDE * SIDE).fill(null), full: [], cx: -1, cy: -1, on: false };
    });
    for (const l of this.layers) l.t.update(new Uint8Array(SIDE * SIDE * 256 * 256 * 4));
  }
  /** The pixels of one close-up photo, usually already here for the ground. */
  pixels(x: number, y: number) {
    const k = `${LEVELS[0]}/${x}/${y}`,
      c = this.cache.get(k);
    if (c) return Promise.resolve(c);
    this.asked ??= new Map();
    return this.asked.get(k) ?? this._ask(k, x, y);
  }
  _ask(k: string, x: number, y: number) {
    const p: Promise<Bytes | null> = decode({ url: PHOTO(LEVELS[0], x, y) })
      .then(({ a }) => {
        this.cache.set(k, a);
        return a;
      })
      .catch(() => null)
      .finally(() => this.asked?.delete(k));
    this.asked?.set(k, p);
    return p;
  }
  _put(l: Layer, x: number, y: number, data: Bytes) {
    l.full[(y % SIDE) * SIDE + (x % SIDE)] = data !== this.blank;
    const texture = l.t.getInternalTexture();
    if (texture) this.engine.updateTextureData(texture, data, (x % SIDE) * 256, (y % SIDE) * 256, 256, 256);
  }
  _load() {
    while (this.busy < 10 && this.queue.length) {
      const q = this.queue.shift() as Photo;
      if (!q.l.on || q.l.slot[q.s] !== q.k) continue;
      this.busy++;
      decode({ url: PHOTO(q.l.z, q.x, q.y) })
        .then(({ a }) => {
          this.cache.set(q.k, a);
          if (this.cache.size > 160) this.cache.delete(this.cache.keys().next().value as string);
          this.uploads.push([q, a]);
        })
        .catch(() => {
          q.l.slot[q.s] = null;
          q.l.retry = performance.now() + 5000;
        })
        .finally(() => {
          this.busy--;
        });
    }
  }
  update(dir: Vector3, h: number, materials: ShaderMaterial[]) {
    const [lon, lat] = lonLatOf(dir.x, dir.y, dir.z),
      [u, v] = mercator(lon, Math.max(-84.9, Math.min(84.9, lat)));
    this.layers.forEach((l, i) => {
      l.on = h < TOP[i];
      const n = 2 ** l.z;
      if (l.on) {
        const cx = Math.round(u * n),
          cy = Math.round(v * n);
        if (cx !== l.cx || cy !== l.cy || (l.retry && performance.now() > l.retry)) {
          l.cx = cx;
          l.cy = cy;
          l.retry = 0;
          const want: Triple[] = [];
          for (let a = -SIDE / 2; a < SIDE / 2; a++)
            for (let b = -SIDE / 2; b < SIDE / 2; b++) {
              const y = cy + b;
              if (y >= 0 && y < n) want.push([(((cx + a) % n) + n) % n, y, Math.hypot(a + 0.5, b + 0.5)]);
            }
          for (const [x, y] of want.sort((p, q) => p[2] - q[2])) {
            const s = (y % SIDE) * SIDE + (x % SIDE),
              k = `${l.z}/${x}/${y}`;
            if (l.slot[s] === k) continue;
            l.slot[s] = k;
            const c = this.cache.get(k),
              q = { l, s, k, x, y };
            if (c) this.uploads.unshift([q, c]);
            else {
              if (l.full[s]) this.wipe.push(q);
              this.queue.push(q);
            }
          }
        }
      }
      for (const m of materials) m.setVector4('uI' + i, { x: n, y: l.cx, z: l.cy, w: l.on ? 1 : 0 });
    });
    // Two pictures per frame at most: first the old ones are wiped, then the new ones come.
    for (let n = 0; n < 2 && this.wipe.length + this.uploads.length; ) {
      const [q, a] = this.wipe.length
        ? [this.wipe.shift() as Photo, this.blank]
        : (this.uploads.shift() as [Photo, Bytes]);
      if (q.l.slot[q.s] === q.k) {
        this._put(q.l, q.x, q.y, a);
        n++;
      }
    }
    this._load();
  }
}

/** Country, sea and city names. */
export class Places {
  countries!: Land[];
  seas!: Land[];
  cities!: City[];
  constructor(d: PlaceData) {
    Object.assign(this, d);
    const box = (p: number[]): [number, number, number, number] => {
      let a = 999,
        b = 999,
        c = -999,
        e = -999;
      for (let i = 0; i < p.length; i += 2) {
        a = Math.min(a, p[i]);
        c = Math.max(c, p[i]);
        b = Math.min(b, p[i + 1]);
        e = Math.max(e, p[i + 1]);
      }
      return [a, b, c, e];
    };
    for (const q of [...this.countries, ...this.seas]) q.b = q.p.map(box);
  }
  _in(list: Land[], lon: number, lat: number) {
    for (const q of list)
      for (let k = 0; k < q.p.length; k++) {
        const b = q.b?.[k];
        if (!b) continue;
        if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
        const p = q.p[k];
        let c = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
          if (
            p[i + 1] > lat !== p[j + 1] > lat &&
            lon < ((p[j] - p[i]) * (lat - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]
          )
            c = !c;
        if (c) return q;
      }
    return null;
  }
  at(lon: number, lat: number) {
    const c = this._in(this.countries, lon, lat);
    if (c) return { name: c.n, area: c.c === c.n ? '' : c.c.replace(' (open ocean)', ''), continent: c.c, land: true };
    const s = this._in(this.seas, lon, lat),
      title = (t: string) => t.toLowerCase().replace(/(^|\s)\S/g, (q) => q.toUpperCase());
    return { name: s ? title(s.n) : lat < -60 ? 'Southern Ocean' : 'Open sea', area: '', continent: null, land: false };
  }
  near(lon: number, lat: number, km = 400, n = 3) {
    const c = Math.cos((lat * Math.PI) / 180);
    return this.cities
      .map((q) => ({
        name: q[0],
        lon: q[1],
        lat: q[2],
        pop: q[3],
        d: Math.hypot((((((q[1] - lon) % 360) + 540) % 360) - 180) * c, q[2] - lat) * 111.2,
      }))
      .filter((q) => q.d < km)
      .sort((a, b) => a.d - b.d)
      .slice(0, n);
  }
}
