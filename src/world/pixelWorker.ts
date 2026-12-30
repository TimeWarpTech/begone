// Downloads and decodes map pictures away from the page, so slow computers do not stutter while flying.

import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import readJpeg from 'jpeg-js/lib/decoder.js';
import * as PBF from 'pbf';
import { paper, SAFARI } from '#core/paper.ts';
import { readPng } from '#core/png.ts';
import { DEPTH_ZOOM, measuredDepths, sampleGrid } from './depthService.ts';
import { apron, banks, bare, ROCKS, type Track } from './ground.ts';
import { seaBed } from './seabed.ts';
import { lowland } from './terrain.ts';
import { cutLine } from './tile.ts';
import type { HeightAnswer, MapSquare, PictureAnswer, PixelRequest } from './types.ts';

let g: OffscreenCanvasRenderingContext2D | null = null;
type Layers = VectorTile['layers'] | null;
const timeout = () => new Promise<null>((r) => setTimeout(r, 7000, null));
const answer = (
  message: { id: number; error?: string } | ({ id: number } & (PictureAnswer | HeightAnswer)),
  transfer: ArrayBuffer[] = [],
) => postMessage(message, { transfer });
async function pixels(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(String(r.status));
  const f = await r.arrayBuffer(),
    p = await readPng(f).catch(() => null);
  if (p?.width === 256 && p.height === 256) return p.data;
  if (SAFARI)
    try {
      const j = readJpeg(f, { useTArray: true });
      if (j.width === 256 && j.height === 256) return j.data;
    } catch {
      /* another kind of picture */
    }
  g ??= new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('No canvas');
  const b = await createImageBitmap(new Blob([f]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  g.drawImage(b, 0, 0);
  b.close();
  return g.getImageData(0, 0, 256, 256).data;
}
const raw = new Map<string, Promise<Float32Array>>();
/** Keeps a map at most `max` long by dropping what has waited longest. */
const trim = <T>(m: Map<string, T>, max: number) => {
  if (m.size > max) m.delete(m.keys().next().value as string);
};
/** Heights of one tile in metres. The last few are kept, because neighbours need each other's edges. */
function metres(tpl: string, z: number, x: number, y: number): Promise<Float32Array | null> {
  const n = 2 ** z;
  if (y < 0 || y >= n) return Promise.resolve(null);
  x = ((x % n) + n) % n;
  const k = z + '/' + x + '/' + y;
  let p = raw.get(k);
  if (p) {
    raw.delete(k);
    raw.set(k, p);
    return p;
  }
  p = pixels(tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))).then(async (d) => {
    const a = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) a[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    if (z > 11) await atSea(a, z, x, y).catch(() => {});
    return z > 10 ? mend(a, tpl, z, x, y) : a;
  });
  p.catch(() => raw.delete(k));
  raw.set(k, p);
  trim(raw, 90);
  return p;
}
/** Off some coasts the radar data has land where there is open sea: at Copacabana a bank up to 20 m high. The map knows where the ocean is. */
async function atSea(a: Float32Array, z: number, x: number, y: number) {
  let low = false;
  for (let i = 0; i < 65536 && !low; i += 5) low = a[i] < 8;
  if (!low) return;
  const l = (await square(z, x, y))?.water;
  if (!l) return;
  const on = new Uint8Array(65536);
  for (let i = 0; i < l.length; i++) {
    const f = l.feature(i);
    if (f.type === 3 && f.properties.class === 'ocean') mark(on, f.loadGeometry(), 256 / f.extent, 0, 0, true);
  }
  // the outlines of beach and ocean leave slivers between them: low ground within two pixels of the ocean is at the height of the sea
  const by = reach(on, 256, 4);
  for (let o = 0; o < 65536; o++) if (!on[o] && by[o] <= 2.3 && a[o] > 0 && a[o] < 2.5) a[o] = 0;
  // sea inside the outline; on the outline itself at most the height of the sea, so that no thin wall is left standing
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 256; i++) {
      const o = j * 256 + i;
      if (on[o] && a[o] > 0 && a[o] < 60)
        a[o] =
          (i === 0 || on[o - 1]) && (i === 255 || on[o + 1]) && (j === 0 || on[o - 256]) && (j === 255 || on[o + 256])
            ? -1
            : 0;
    }
}
/** Where the tile holds nothing (exactly 0), takes the measured depth of the sea there, if there is one. */
async function measure(a: Float32Array, z: number, x: number, y: number) {
  const f = 2 ** (z - DEPTH_ZOOM),
    X = Math.floor(x / f),
    Y = Math.floor(y / f),
    grid = await measuredDepths(X, Y);
  if (!grid) return;
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 256; i++) {
      if (a[j * 256 + i] !== 0) continue;
      const u = ((x - X * f) * 256 + i + 0.5) / f - 0.5,
        v = ((y - Y * f) * 256 + j + 0.5) / f - 0.5,
        h = sampleGrid(grid, u, v);
      if (h < -1) a[j * 256 + i] = h;
    }
}
/** In parts of the deep ocean the finest maps are broken: exactly 0 m, or deeper than any sea. There the depth comes from a coarser map, which is right. */
async function mend(a: Float32Array, tpl: string, z: number, x: number, y: number) {
  let odd = 0;
  for (let i = 0; i < 65536; i += 7) if (a[i] === 0 || a[i] < -11000) odd++;
  if (odd < 1900) return a;
  await measure(a, z, x, y);
  const f = 2 ** (z - 10),
    X = Math.floor(x / f),
    Y = Math.floor(y / f),
    b = await metres(tpl, 10, X, Y).catch(() => null);
  if (!b) return a;
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 256; i++) {
      const u = Math.min(255, Math.max(0, ((x - X * f) * 256 + i + 0.5) / f - 0.5)),
        v = Math.min(255, Math.max(0, ((y - Y * f) * 256 + j + 0.5) / f - 0.5)),
        p = Math.min(254, Math.floor(u)),
        q = Math.min(254, Math.floor(v)),
        s = u - p,
        t = v - q,
        o = q * 256 + p,
        h = (b[o] * (1 - s) + b[o + 1] * s) * (1 - t) + (b[o + 256] * (1 - s) + b[o + 257] * s) * t;
      a[j * 256 + i] = seaBed(a[j * 256 + i], h);
    }
  return a;
}
// ---------- land that falls dry at low tide ----------
const Reader = PBF.PbfReader;
let source: Promise<string> | null = null;
const shores = new Map<string, Promise<Uint8Array | null>>(),
  canvas = paper(256, 256);
if (!canvas) throw new Error('No canvas');
const sg = canvas;
const link = () =>
  (source ??= fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout(9000) })
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((d): string => d.tiles[0])
    .catch((e) => {
      source = null;
      throw e;
    }));
/** The layers of one map square. Several steps need the same square, so the last ones are kept. */
const squares = new Map<string, Promise<Layers>>();
function square(z: number, x: number, y: number) {
  const k = z + '/' + x + '/' + y;
  let p = squares.get(k);
  if (p) {
    squares.delete(k);
    squares.set(k, p);
    return p;
  }
  p = (async () => {
    const r = await fetch(
      (await link()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)),
      { signal: AbortSignal.timeout(12000) },
    );
    if (r.status === 404 || r.status === 204) return null;
    if (!r.ok) throw new Error(String(r.status));
    return new VectorTile(new Reader(new Uint8Array(await r.arrayBuffer()))).layers;
  })();
  p.catch(() => squares.delete(k));
  squares.set(k, p);
  trim(squares, 24);
  return p;
}
/** Where OpenStreetMap has mud flats, salt marsh (red) and beaches (green) in one tile. */
function shore(z: number, x: number, y: number) {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  const k = z + '/' + x + '/' + y;
  let p = shores.get(k);
  if (p) return p;
  p = (async () => {
    const l = (await square(z, x, y))?.landcover;
    if (!l) return null;
    if ('globalCompositeOperation' in sg) sg.globalCompositeOperation = 'source-over';
    sg.clearRect(0, 0, 256, 256);
    let any = false;
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i),
        c = f.properties.class,
        beach = f.properties.subclass === 'beach';
      if (c !== 'wetland' && !beach) continue;
      any = true;
      sg.fillStyle = beach ? '#0f0' : '#f00';
      const s = 256 / f.extent;
      sg.beginPath();
      for (const q of f.loadGeometry()) {
        q.forEach((v, j) => {
          if (j) sg.lineTo(v.x * s, v.y * s);
          else sg.moveTo(v.x * s, v.y * s);
        });
        sg.closePath();
      }
      sg.fill('evenodd');
    }
    if (!any) return null;
    const d = sg.getImageData(0, 0, 256, 256).data,
      o = new Uint8Array(65536);
    for (let i = 0; i < 65536; i++) o[i] = d[i * 4 + 3] < 128 ? 0 : d[i * 4] > 127 ? 1 : 2;
    return o;
  })();
  p.catch(() => shores.delete(k));
  shores.set(k, p);
  trim(shores, 60);
  return p;
}
/** Marks the pixels of one shape in a square of 256: its lines, and its inside if it is an area. */
function mark(
  on: Uint8Array,
  rings: ReturnType<VectorTileFeature['loadGeometry']>,
  s: number,
  X: number,
  Y: number,
  area: boolean,
) {
  const cuts = new Map<number, number[]>();
  for (const g of rings)
    for (let i = 1; i < g.length; i++) {
      const x = X + g[i - 1].x * s,
        y = Y + g[i - 1].y * s,
        u = X + g[i].x * s - x,
        v = Y + g[i].y * s - y,
        n = Math.ceil(Math.max(Math.abs(u), Math.abs(v))) || 1;
      for (let k = 0; k <= n; k++) {
        const p = Math.floor(x + (u * k) / n),
          q = Math.floor(y + (v * k) / n);
        if (p >= 0 && q >= 0 && p < 256 && q < 256) on[q * 256 + p] = 1;
      }
      if (area && v)
        for (
          let r = Math.max(0, Math.ceil(Math.min(y, y + v) - 0.5)),
            e = Math.min(256, Math.ceil(Math.max(y, y + v) - 0.5));
          r < e;
          r++
        ) {
          const c = x + (u * (r + 0.5 - y)) / v,
            l = cuts.get(r);
          if (l) l.push(c);
          else cuts.set(r, [c]);
        }
    }
  for (const [r, l] of cuts) {
    l.sort((a, b) => a - b);
    for (let i = 1; i < l.length; i += 2) {
      const a = Math.max(0, Math.ceil(l[i - 1] - 0.5)),
        b = Math.min(256, Math.ceil(l[i] - 0.5));
      if (b > a) on.fill(1, r * 256 + a, r * 256 + b);
    }
  }
}
/** Buildings and piers in one tile, a little wider than they are because the radar saw them blurred. The map has them from zoom 13. */
const towns = new Map<string, Promise<Uint8Array>>();
function town(z: number, x: number, y: number) {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  const k = z + '/' + x + '/' + y;
  let p = towns.get(k);
  if (p) return p;
  const Z = Math.max(13, z),
    f = 2 ** (Z - z),
    S = 256 / f;
  p = (async () => {
    const all = await Promise.all(
      Array.from({ length: f * f }, (_, i) => square(Z, x * f + (i % f), y * f + Math.floor(i / f))),
    );
    const on = new Uint8Array(65536);
    all.forEach((l, i) => {
      for (const b of [l?.building, l?.transportation])
        if (b)
          for (let j = 0; j < b.length; j++) {
            const q = b.feature(j);
            if (b === l?.transportation && q.properties.class !== 'pier') continue;
            mark(on, q.loadGeometry(), S / q.extent, (i % f) * S, Math.floor(i / f) * S, q.type === 3);
          }
    });
    const d = reach(on, 256, 9),
      w = z > 12 ? 2.5 : 1.5,
      o = new Uint8Array(65536);
    for (let i = 0; i < 65536; i++) o[i] = d[i] <= w ? 1 : 0;
    return o;
  })();
  p.catch(() => towns.delete(k));
  towns.set(k, p);
  trim(towns, 40);
  return p;
}
/** Which of the tall pixels around a tile are made by people; only the tiles that hold some are asked for. */
async function built(tall: Uint8Array, W: number, A: number, z: number, x: number, y: number) {
  const need = new Map<string, [number, number]>(),
    found = new Map<string, Uint8Array | null>(),
    at = (o: number): [number, number, number] => {
      const X = (o % W) - A,
        Y = Math.floor(o / W) - A;
      return [Math.floor(X / 256), Math.floor(Y / 256), (Y & 255) * 256 + (X & 255)];
    };
  for (let o = 0; o < tall.length; o++)
    if (tall[o]) {
      const [i, j] = at(o);
      need.set(i + ',' + j, [i, j]);
    }
  await Promise.all([...need].map(async ([k, [i, j]]) => found.set(k, await town(z, x + i, y + j).catch(() => null))));
  const out = new Uint8Array(W * W);
  for (let o = 0; o < tall.length; o++)
    if (tall[o]) {
      const [i, j, q] = at(o);
      out[o] = found.get(i + ',' + j)?.[q] ?? 0;
    }
  const seen = new Uint8Array(W * W);
  for (let o = 0; o < tall.length; o++) {
    // the radar often saw a tower a little beside its place, so each lump is judged as a whole
    if (!tall[o] || seen[o]) continue;
    const lump = [o];
    seen[o] = 1;
    let made = 0;
    for (let k = 0; k < lump.length; k++) {
      const q = lump[k],
        X = q % W;
      made += out[q];
      for (let j = -W; j <= W; j += W)
        for (let i = -1; i < 2; i++) {
          const t = q + j + i;
          if (t >= 0 && t < tall.length && X + i >= 0 && X + i < W && tall[t] && !seen[t]) {
            seen[t] = 1;
            lump.push(t);
          }
        }
    }
    if (made > lump.length * 0.35) for (const q of lump) out[q] = 1;
  }
  return out;
}
/** Steps to the nearest marked pixel, up to `max`. */
function reach(on: Uint8Array, W: number, max: number) {
  const d = new Float32Array(W * W);
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? 0 : max;
  const D = Math.SQRT2;
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++) {
      const o = j * W + i;
      let v = d[o];
      if (i) v = Math.min(v, d[o - 1] + 1);
      if (j) {
        v = Math.min(v, d[o - W] + 1);
        if (i) v = Math.min(v, d[o - W - 1] + D);
        if (i < W - 1) v = Math.min(v, d[o - W + 1] + D);
      }
      d[o] = v;
    }
  for (let j = W - 1; j >= 0; j--)
    for (let i = W - 1; i >= 0; i--) {
      const o = j * W + i;
      let v = d[o];
      if (i < W - 1) v = Math.min(v, d[o + 1] + 1);
      if (j < W - 1) {
        v = Math.min(v, d[o + W] + 1);
        if (i < W - 1) v = Math.min(v, d[o + W + 1] + D);
        if (i) v = Math.min(v, d[o + W - 1] + D);
      }
      d[o] = v;
    }
  return d;
}
/** For every pixel 0, or how high it lies between the lowest (1) and the highest tide (255). The maps have no real heights there, so it rises evenly from the open sea to the land. */
async function flats(tpl: string, z: number, x: number, y: number) {
  if (z < 11) return null;
  const a = (await metres(tpl, z, x, y)) as Float32Array;
  let some = false;
  for (let i = 0; i < 65536 && !some; i += 3) some = a[i] > -12 && a[i] <= 0.3;
  if (!some) return null;
  const mid = await shore(z, x, y).catch(() => null);
  if (!mid) return null;
  const A = 64 >> (13 - z),
    W = 256 + A * 2,
    sea = new Uint8Array(W * W),
    land = new Uint8Array(W * W),
    flat = new Uint8Array(W * W);
  const near = await Promise.all(
    [-1, 0, 1].flatMap((j) =>
      [-1, 0, 1].map((i) =>
        Promise.all([
          metres(tpl, z, x + i, y + j).catch(() => null),
          i || j ? shore(z, x + i, y + j).catch(() => null) : mid,
        ]),
      ),
    ),
  );
  const n = 2 ** z,
    todo: number[] = [];
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++) {
      const X = i - A,
        Y = j - A,
        [h, s] = near[(Y < 0 ? 0 : Y > 255 ? 2 : 1) * 3 + (X < 0 ? 0 : X > 255 ? 2 : 1)],
        k = (Y & 255) * 256 + (X & 255),
        v = h ? h[k] : 0,
        c = s ? s[k] : 0,
        o = j * W + i;
      if (c && v <= 0.3) {
        flat[o] = 1;
        todo.push(o);
      } else if (v <= 0.3) {
        sea[o] = 1;
        if (h) todo.push(o);
      } else land[o] = c === 1 && v < 1.2 ? 2 : 1;
    }
  while (todo.length) {
    const o = todo.pop() as number,
      i = o % W;
    for (const q of [i ? o - 1 : -1, i < W - 1 ? o + 1 : -1, o - W, o + W])
      if (q >= 0 && q < W * W && land[q] === 2) {
        land[q] = 0;
        flat[q] = 1;
        todo.push(q);
      }
  } // low marsh joined to the sea
  const ds = reach(sea, W, A),
    dl = reach(land, W, A),
    out = new Uint8Array(65536),
    f = 2 ** (13 - z);
  let any = false;
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 256; i++) {
      const o = (j + A) * W + i + A;
      if (!flat[o]) continue;
      if (
        !(i & 7) &&
        lowland(
          ((x + i / 256) / n - 0.5) * 360,
          (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + j / 256)) / n))) * 180) / Math.PI,
        )
      ) {
        i += 7;
        continue;
      }
      const X = (x * 256 + i) * f,
        Y = (y * 256 + j) * f,
        w = Math.sin(X / 23 + 2 * Math.sin(Y / 41)) * Math.sin(Y / 19 + 2 * Math.sin(X / 37)); // shallow channels and banks
      any = true;
      out[j * 256 + i] =
        1 + Math.round(254 * Math.min(1, Math.max(0, 0.04 + (0.84 * ds[o]) / (ds[o] + dl[o]) + 0.1 * w)));
    }
  return any ? out : null;
}
/** The railways that lie on the ground in one tile, in its pixels. Trams follow their street, and funiculars and rack railways really are steep. */
const rails = new Map<string, Promise<Track[]>>();
function tracks(z: number, x: number, y: number): Promise<Track[]> {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return Promise.resolve([]);
  const k = z + '/' + x + '/' + y;
  let p = rails.get(k);
  if (p) return p;
  p = (async () => {
    const l = (await square(z, x, y))?.transportation,
      out: Track[] = [];
    for (let i = 0; l && i < l.length; i++) {
      const f = l.feature(i),
        P = f.properties;
      if (
        f.type !== 2 ||
        (P.class !== 'rail' && P.class !== 'transit') ||
        P.brunnel === 'tunnel' ||
        ['tram', 'funicular'].includes(String(P.subclass))
      )
        continue;
      for (const g of f.loadGeometry())
        for (const q of cutLine(g))
          out.push(
            Object.assign(
              q.p.map((v): [number, number] => [v.x / 16 - 0.5, v.y / 16 - 0.5]),
              { bridge: P.brunnel === 'bridge' || (P.layer as number) > 0 },
            ),
          );
    }
    return out;
  })();
  p.catch(() => rails.delete(k));
  rails.set(k, p);
  trim(rails, 60);
  return p;
}
const move = (l: Track, x: number, y: number): Track =>
  Object.assign(
    l.map(([u, v]): [number, number] => [u + x, v + y]),
    { bridge: l.bridge },
  );
/** The tracks in and around a tile, or null if none come near it. */
async function railways(z: number, x: number, y: number, M: number) {
  const near = await Promise.all(
      [-1, 0, 1].flatMap((j) => [-1, 0, 1].map(async (i) => (i || j ? [] : tracks(z, x, y)))),
    ),
    own = near[4];
  if (!own.length) return null;
  const side = new Set<string>(); // squares beside it only where a track leads there
  for (const l of own)
    for (const [u, v] of l)
      for (const i of [-1, 0, 1])
        for (const j of [-1, 0, 1])
          if ((i || j) && (!i || (i < 0 ? u < 3 : u > 252)) && (!j || (j < 0 ? v < 3 : v > 252))) side.add(i + ',' + j);
  const more = await Promise.all(
    [...side].map(async (k) => {
      const [i, j] = k.split(',').map(Number);
      return (await tracks(z, x + i, y + j)).map((l) => move(l, i * 256, j * 256));
    }),
  );
  return [...own, ...more.flat()].map((l) => move(l, M, M));
}
async function ground({ tpl, z, x, y }: MapSquare): Promise<{ h: Float32Array; calm?: Float32Array | null }> {
  const a = (await metres(tpl, z, x, y)) as Float32Array;
  if (z < 12) return { h: a };
  const m = (156543.034 / 2 ** z) * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)))),
    M0 = Math.min(56, Math.ceil(500 / m)),
    lines = z === 13 ? await Promise.race([railways(z, x, y, M0).catch(() => null), timeout()]) : null,
    M = lines ? M0 : 0,
    A = apron(m).A + M,
    W = 256 + A * 2,
    h = new Float32Array(W * W);
  const near = await Promise.all(
    [-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => (i || j ? metres(tpl, z, x + i, y + j).catch(() => null) : a))),
  );
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++) {
      const X = i - A,
        Y = j - A,
        u = X < 0 ? 0 : X > 255 ? 2 : 1,
        v = Y < 0 ? 0 : Y > 255 ? 2 : 1,
        t = near[v * 3 + u];
      h[j * W + i] = t
        ? t[(Y & 255) * 256 + (X & 255)]
        : a[Math.min(255, Math.max(0, Y)) * 256 + Math.min(255, Math.max(0, X))];
    }
  const n = 2 ** z * 256,
    S = 256 + M * 2,
    all = await bare(
      h,
      W,
      m,
      ROCKS.map(([lon, lat, r]): [number, number, number] => {
        const s = Math.sin((lat * Math.PI) / 180);
        return [(lon / 360 + 0.5) * n - x * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - y * 256, r];
      }).filter((q) => Math.abs(q[0]) < 400 && Math.abs(q[1]) < 400),
      (tall) => Promise.race([built(tall, W, A, z, x, y), timeout()]),
      M,
    );
  if (!M) {
    await atSea(all, z, x, y).catch(() => {});
    return { h: all };
  }
  const calm = banks(all, S, m, lines as Track[]),
    mid = (q: Float32Array) => {
      const o = new Float32Array(65536);
      for (let j = 0; j < 256; j++) o.set(q.subarray((j + M) * S + M, (j + M) * S + M + 256), j * 256);
      return o;
    };
  const top = mid(all);
  await atSea(top, z, x, y).catch(() => {});
  return { h: top, calm: calm && mid(calm) };
}
self.onmessage = async ({ data }: MessageEvent<PixelRequest>) => {
  const { id } = data;
  try {
    if (data.url !== undefined) {
      const a = new Uint8Array((await pixels(data.url)).buffer as ArrayBuffer);
      answer({ id, a }, [a.buffer]);
      return;
    }
    const { tile } = data;
    const [{ h, calm }, flat] = await Promise.all([
        ground(tile),
        Promise.race([flats(tile.tpl, tile.z, tile.x, tile.y).catch(() => null), timeout()]),
      ]),
      shared = self.crossOriginIsolated,
      size = calm ? 196608 : 131072,
      a = new Int16Array(shared ? new SharedArrayBuffer(size) : new ArrayBuffer(size));
    if (calm) {
      const c = new Uint8Array(a.buffer, 131072);
      for (let i = 0; i < 65536; i++) c[i] = Math.round(calm[i] * 255);
    } // behind the heights: where the ground was made for a railway
    for (let i = 0; i < 65536; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round(h[i] * 3.5)));
    answer({ id, a, flat }, shared ? [] : [a.buffer as ArrayBuffer]);
  } catch (e) {
    answer({ id, error: String((e as Error).message) });
  }
};
