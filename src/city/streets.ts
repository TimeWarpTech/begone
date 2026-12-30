// Real roads, rivers, parks, railways and runways: pictures laid on the ground in two sizes around the viewer.
import {
  Constants,
  type Engine,
  RawTexture,
  type Scene,
  type ShaderMaterial,
  Texture,
  Vector3,
} from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { lonLatOf, mercator } from '#world/terrain.ts';
import { along, must } from './geometry.ts';
import type { StreetName, StreetReply, StreetRequest } from './types.ts';

/** A place for a street sign. */
export type SignSpot = { name: string; dir: Vector3; along: Vector3; ok?: boolean; e?: number };
/** One picture of the ground, asked for or arrived. `s` is its slot. */
type Job = {
  l: Level;
  s: number;
  x: number;
  y: number;
  ready: boolean;
  mask?: Uint8Array | null;
  names?: StreetName[];
  signs?: SignSpot[] | null;
};
type Level = {
  z: number;
  t: RawTexture;
  slot: (Job | null)[];
  full: boolean[];
  cx: number;
  cy: number;
  retry: number;
  on?: boolean;
};
type Painted = Pick<ShaderMaterial, 'setTexture' | 'setVector4'>;

const LEVELS = [16, 14],
  TOP = [2600, 13000],
  SIDE = 4,
  MASK = 256;
export class Streets {
  px: number;
  engine: Engine;
  materials: Painted[];
  jobs = new Map<number, Job>();
  n = 0;
  uploads: [Job, StreetReply][] = [];
  wipe: Job[] = [];
  version = 0;
  blank: Uint8Array<ArrayBuffer>;
  layers: Level[];
  worker: Worker;
  constructor(scene: Scene, materials: Painted[]) {
    const PX = Q.street;
    this.px = PX;
    this.engine = scene.getEngine() as Engine;
    this.materials = materials;
    this.blank = new Uint8Array(PX * PX * 4);
    this.layers = LEVELS.map((z, i): Level => {
      const t = new RawTexture(
        null,
        SIDE * PX,
        SIDE * PX,
        Constants.TEXTUREFORMAT_RGBA,
        scene,
        false,
        false,
        Texture.BILINEAR_SAMPLINGMODE,
      );
      t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
      for (const m of materials) m.setTexture(`uT${i}`, t);
      return { z, t, slot: new Array(SIDE * SIDE).fill(null), full: [], cx: -1, cy: -1, retry: 0 };
    });
    this.worker = new Worker(new URL('./streetWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: d }: MessageEvent<StreetReply>) => {
      const q = this.jobs.get(d.id);
      this.jobs.delete(d.id);
      if (!q || q.l.slot[q.s] !== q) return;
      if (d.error) {
        q.l.slot[q.s] = null;
        q.l.retry = performance.now() + 8000;
        if (import.meta.env.DEV) console.warn('Streets:', d.error);
        return;
      }
      this.uploads.push([q, d]);
    };
  }
  _put(l: Level, x: number, y: number, data: Uint8Array) {
    const PX = this.px;
    l.full[(y % SIDE) * SIDE + (x % SIDE)] = data !== this.blank;
    this.engine.updateTextureData(
      must(l.t.getInternalTexture(), 'the texture of the streets'),
      data,
      (x % SIDE) * PX,
      (y % SIDE) * PX,
      PX,
      PX,
    );
  }
  /** How much of what is wanted here has arrived, 0 to 1. */
  get progress() {
    let a = 0,
      n = 0;
    for (const l of this.layers)
      if (l.on)
        for (const s of l.slot) {
          n++;
          if (s?.ready) a++;
        }
    return n ? a / n : 1;
  }
  update(d: Vector3, h: number, speed: number) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z),
      off = Math.abs(lat) > 84,
      [u, v] = mercator(lon, Math.max(-84, Math.min(84, lat))),
      K: number[] = [];
    this.layers.forEach((l, i) => {
      l.on = !off && h < TOP[i];
      const n = 2 ** l.z,
        U = u * n,
        V = v * n;
      if (l.on && speed < 1500) {
        const cx = Math.round(U),
          cy = Math.round(V);
        if (cx !== l.cx || cy !== l.cy || (l.retry && performance.now() > l.retry)) {
          l.cx = cx;
          l.cy = cy;
          l.retry = 0;
          const want: [number, number, number][] = [];
          for (let a = -SIDE / 2; a < SIDE / 2; a++)
            for (let b = -SIDE / 2; b < SIDE / 2; b++) {
              const y = cy + b;
              if (y >= 0 && y < n) want.push([(((cx + a) % n) + n) % n, y, Math.hypot(cx + a + 0.5 - U, y + 0.5 - V)]);
            }
          for (const [x, y] of want.sort((p, q) => p[2] - q[2])) {
            const s = (y % SIDE) * SIDE + (x % SIDE);
            if (l.slot[s]?.x === x && l.slot[s].y === y) continue;
            const q: Job = { l, s, x, y, ready: false };
            l.slot[s] = q;
            if (l.full[s]) this.wipe.push(q);
            this.jobs.set(++this.n, q);
            this.worker.postMessage({ id: this.n, z: l.z, x, y, px: this.px } satisfies StreetRequest);
          }
        }
      }
      const near = Math.abs(U - l.cx) < SIDE / 2 && Math.abs(V - l.cy) < SIDE / 2,
        mod = (q: number) => ((q % SIDE) + SIDE) % SIDE;
      for (const m of this.materials)
        m.setVector4(`uJ${i}`, { x: U - l.cx, y: V - l.cy, z: n, w: l.on && near ? 1 : 0 });
      K.push(mod(l.cx), mod(l.cy));
    });
    for (const m of this.materials) m.setVector4('uK', { x: K[0], y: K[1], z: K[2], w: K[3] });
    // One picture per frame: first the old ones are wiped, then the new ones come.
    let old: Job | undefined;
    do old = this.wipe.shift();
    while (old && (old.ready || old.l.slot[old.s] !== old));
    if (old) {
      this._put(old.l, old.x, old.y, this.blank);
      return;
    }
    const up = this.uploads.shift();
    if (up) {
      const [q, r] = up;
      if (q.l.slot[q.s] === q) {
        this._put(q.l, q.x, q.y, r.data);
        q.ready = true;
        q.mask = r.mask;
        q.names = r.names;
        q.signs = null;
        if (r.mask) this.version++;
      }
    }
  }
  /** Is there a road, a railway or water at this spot? */
  paved(d: Vector3) {
    return this.kind(d) > 0;
  }
  /** Has the map of this spot arrived? Near the poles there is none to wait for. */
  known(d: Vector3) {
    const l = this.layers[0],
      [lon, lat] = lonLatOf(d.x, d.y, d.z);
    if (Math.abs(lat) > 84) return true;
    const [u, v] = mercator(lon, lat),
      n = 2 ** l.z,
      x = Math.floor(u * n) % n,
      y = Math.floor(v * n),
      q = l.slot[(y % SIDE) * SIDE + (x % SIDE)];
    return !!q?.mask && q.x === x && q.y === y;
  }
  /** 1 on a road or railway, 2 on a river or lake, otherwise 0. */
  kind(d: Vector3) {
    const l = this.layers[0],
      [lon, lat] = lonLatOf(d.x, d.y, d.z);
    if (!l.on || Math.abs(lat) > 84) return 0;
    const [u, v] = mercator(lon, lat),
      n = 2 ** l.z,
      U = u * n,
      V = v * n,
      x = Math.floor(U) % n,
      y = Math.floor(V),
      q = l.slot[(y % SIDE) * SIDE + (x % SIDE)];
    return q?.mask && q.x === x && q.y === y
      ? q.mask[Math.floor((V - y) * MASK) * MASK + Math.floor((U - Math.floor(U)) * MASK)]
      : 0;
  }
  /** The name of the street under or beside this spot. */
  street(d: Vector3, max = 14) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z);
    if (Math.abs(lat) > 84) return '';
    const [u, v] = mercator(lon, lat),
      U = u * 16384,
      V = v * 16384,
      m = (40075017 * Math.cos((lat * Math.PI) / 180)) / 16384;
    let best = max / m,
      name = '';
    for (const q of this.layers[0].slot)
      for (const [n, p] of q?.names ?? [])
        for (let i = 2; i < p.length; i += 2) {
          const ax = p[i - 2],
            ay = p[i - 1],
            dx = p[i] - ax,
            dy = p[i + 1] - ay,
            t = along(ax, ay, dx, dy, U, V),
            e = Math.hypot(ax + dx * t - U, ay + dy * t - V);
          if (e < best) {
            best = e;
            name = n;
          }
        }
    return name;
  }
  /** Places for street signs within `far` metres, nearest first. */
  signs(d: Vector3, far: number) {
    const list: (SignSpot & { e: number })[] = [],
      at = (U: number, V: number) => {
        const a = ((U / 16384) * 2 - 1) * Math.PI,
          b = Math.atan(Math.sinh(Math.PI * (1 - V / 8192))),
          c = Math.cos(b);
        return new Vector3(c * Math.cos(a), Math.sin(b), c * Math.sin(a));
      };
    for (const q of this.layers[0].slot) {
      if (!q?.names) continue;
      if (!q.signs) {
        const signs: SignSpot[] = [],
          seen = new Set<string>(),
          n = 2 ** this.layers[0].z / 16384;
        q.signs = signs;
        for (const [name, p] of q.names) {
          let run = 60;
          for (let i = 2; i < p.length; i += 2) {
            const dx = p[i] - p[i - 2],
              dy = p[i + 1] - p[i - 1],
              l = Math.hypot(dx, dy);
            if (l < 1e-9) continue;
            const m = 40075017 / Math.cosh(Math.PI * (1 - p[i + 1] / 8192)) / 16384;
            run += l * m;
            if (run < 70) continue;
            run = 0;
            const s = 6.5 / m,
              U = p[i - 2] + dx * 0.5 - (dy / l) * s,
              V = p[i - 1] + dy * 0.5 + (dx / l) * s;
            if (Math.floor(U * n) !== q.x || Math.floor(V * n) !== q.y) continue;
            const k = `${name}${Math.round(U * 3e4)}/${Math.round(V * 3e4)}`;
            if (seen.has(k)) continue;
            seen.add(k);
            const dir = at(U, V);
            signs.push({
              name,
              dir,
              along: at(U + (dx / l) * 1e-3, V + (dy / l) * 1e-3)
                .subtract(dir)
                .normalize(),
            });
          }
        }
      }
      for (const s of q.signs) {
        const e = Vector3.Distance(s.dir, d) * 6371000;
        if (e < far) list.push(Object.assign(s, { e }));
      }
    }
    return list.sort((a, b) => a.e - b.e);
  }
}
