// Draws street-map pictures (roads, parks, water, borders) from OpenStreetMap vector tiles for the flat map.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { errorText } from '#atmosphere/shared.ts';
import { LAND, WATER } from './canvas.ts';
import type { MapLabel, TileArt, TileRequest } from './types.ts';

type Layers = VectorTile['layers'];
type Feature = ReturnType<Layers[string]['feature']>;
type Properties = Feature['properties'];
type Spot = ReturnType<Feature['loadGeometry']>[number][number];
/** Draws one feature; `path` lays its lines on the canvas. */
type Painter = (p: Properties, f: Feature, path: () => void) => void;
type Road = [order: number, width: number, colour: string, path: () => void, tunnel: boolean];
const SOURCE = 'https://tiles.openfreemap.org/planet',
  PX = 512;
let source: Promise<string> | null = null;
const cache = new Map<string, Promise<Layers>>();
const url = (): Promise<string> =>
  (source ??= fetch(SOURCE, { signal: AbortSignal.timeout(9000) })
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((d: { tiles: string[] }) => d.tiles[0])
    .catch((e) => {
      source = null;
      throw e;
    }));
function tile(z: number, x: number, y: number) {
  const k = `${z}/${x}/${y}`;
  const cached = cache.get(k);
  if (cached) return cached;
  const t = (async (): Promise<Layers> => {
    const r = await fetch((await url()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), {
      signal: AbortSignal.timeout(15000),
    });
    if (r.status === 404 || r.status === 204) return {};
    if (!r.ok) throw new Error(String(r.status));
    return new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer()))).layers;
  })().catch((e) => {
    cache.delete(k);
    throw e;
  });
  cache.set(k, t);
  if (cache.size > 40) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return t;
}
const COVER: Record<string, string> = {
    grass: '#cfe8bd',
    wood: '#b9dca6',
    sand: '#f3e6b8',
    ice: '#ffffff',
    wetland: '#cfe6cf',
    farmland: '#f0eedb',
  },
  USE: Record<string, string> = {
    residential: '#ebe7df',
    commercial: '#f3e9e0',
    industrial: '#e8e5ea',
    hospital: '#f8dfdf',
    school: '#f5ecd2',
    university: '#f5ecd2',
    college: '#f5ecd2',
    stadium: '#d5ecc9',
    pitch: '#bfe3ac',
    cemetery: '#d3e2cb',
    military: '#efe2de',
  };
const ROADS: Record<string, [zoom: number, width: number, colour: string]> = {
  path: [15, 0.9, '#d9cdb8'],
  track: [14, 1, '#e2d8c4'],
  service: [15, 1.6, '#ffffff'],
  minor: [13, 2.4, '#ffffff'],
  tertiary: [11, 3, '#ffffff'],
  secondary: [9, 3.6, '#fdf1bd'],
  primary: [7, 4.2, '#fde08a'],
  trunk: [5, 4.6, '#fbc96b'],
  motorway: [4, 5, '#f7a55c'],
};
/** Which name of a place goes first. */
const PLACE_RANK: Record<string, number> = { continent: 0, country: 1, state: 4, city: 2, town: 5 };
async function draw({ z, x, y, lang = 'en' }: TileRequest): Promise<TileArt> {
  const Z = Math.min(14, z),
    k = 2 ** (z - Z),
    L = await tile(Z, Math.floor(x / k), Math.floor(y / k)),
    E = 4096 / k,
    ox = (x % k) * E,
    oy = (y % k) * E,
    c = new OffscreenCanvas(PX, PX),
    g = c.getContext('2d'),
    s = PX / E;
  if (!g) throw new Error('No 2D canvas');
  g.fillStyle = LAND;
  g.fillRect(0, 0, PX, PX);
  g.setTransform(s, 0, 0, s, -ox * s, -oy * s);
  g.lineJoin = g.lineCap = 'round';
  const each = (n: string, fn: Painter) => {
      const l = L[n];
      for (let i = 0; l && i < l.length; i++) {
        const f = l.feature(i);
        fn(f.properties, f, () => {
          g.beginPath();
          for (const r of f.loadGeometry())
            r.forEach((p, j) => {
              if (j) g.lineTo(p.x, p.y);
              else g.moveTo(p.x, p.y);
            });
        });
      }
    },
    area = (n: string, col: (p: Properties) => string | undefined) =>
      each(n, (p, f, path) => {
        const q = f.type === 3 && col(p);
        if (q) {
          g.fillStyle = q;
          path();
          g.fill('evenodd');
        }
      }),
    px = 1 / s,
    grow = Math.max(0.55, Math.min(5, 1.32 ** (z - 12)));
  area('landuse', (p) => USE[String(p.class)]);
  area('landcover', (p) => COVER[String(p.class)]);
  area('park', () => '#c6e6b4');
  area('water', () => WATER);
  g.strokeStyle = WATER;
  each('waterway', (p, f, path) => {
    if (f.type !== 2) return;
    g.lineWidth = px * (p.class === 'river' ? 3 : 1.4) * grow;
    path();
    g.stroke();
  });
  each('aeroway', (p, f, path) => {
    path();
    if (f.type === 3) {
      g.fillStyle = '#e3e1ea';
      g.fill();
    } else {
      g.strokeStyle = '#c9c6d6';
      g.lineWidth = px * (p.class === 'runway' ? 7 : 2.5) * grow;
      g.stroke();
    }
  });
  if (z >= 14) {
    g.strokeStyle = '#d3cdc2';
    g.lineWidth = px;
    each('building', (_p, _f, path) => {
      g.fillStyle = '#e4dfd5';
      path();
      g.fill('evenodd');
      if (z > 14) g.stroke();
    });
  }
  const roads: Road[] = [];
  each('transportation', (p, f, path) => {
    if (f.type !== 2) return;
    const c2 = String(p.class ?? '').replace('_construction', ''),
      r = ROADS[c2];
    if (r && z >= r[0])
      roads.push([
        Object.keys(ROADS).indexOf(c2),
        r[1] * grow * (p.ramp ? 0.65 : 1) * px,
        r[2],
        path,
        p.brunnel === 'tunnel',
      ]);
    else if (c2 === 'rail' && z >= 10) {
      g.strokeStyle = '#b9b4ba';
      g.lineWidth = 1.4 * px * Math.min(2, grow);
      path();
      g.stroke();
    } else if (c2 === 'ferry' && z >= 9) {
      g.strokeStyle = '#7fb4d6';
      g.lineWidth = px * 1.4;
      g.setLineDash([6 * px, 6 * px]);
      path();
      g.stroke();
      g.setLineDash([]);
    }
  });
  roads.sort((a, b) => a[0] - b[0]);
  for (const [i, w, , path] of roads)
    if (i > 1) {
      g.strokeStyle = i > 5 ? '#d8a95a' : '#cfc8ba';
      g.lineWidth = w + 1.8 * px;
      path();
      g.stroke();
    }
  for (const [, w, col, path, tun] of roads) {
    g.globalAlpha = tun ? 0.45 : 1;
    g.strokeStyle = col;
    g.lineWidth = w;
    path();
    g.stroke();
  }
  g.globalAlpha = 1;
  each('boundary', (p, _f, path) => {
    const level = Number(p.admin_level);
    if (p.maritime || level > 4 || (level > 2 && z < 5)) return;
    g.strokeStyle = level <= 2 ? '#8d7fa0' : '#b9adc4';
    g.lineWidth = px * (level <= 2 ? 2 : 1.2);
    g.setLineDash(level <= 2 ? [] : [7 * px, 5 * px]);
    path();
    g.stroke();
    g.setLineDash([]);
  });
  // Names go back as points; the map writes them so they never overlap across tiles.
  const names: MapLabel[] = [],
    n = 2 ** Z,
    X = Math.floor(x / k),
    Y = Math.floor(y / k),
    into = (p: { x: number; y: number }) => p.x >= ox && p.x < ox + E && p.y >= oy && p.y < oy + E,
    add = (t: string, p: { x: number; y: number }, kind: MapLabel[3], rank: number, turn = 0) =>
      names.push([t, (X + p.x / 4096) / n, (Y + p.y / 4096) / n, kind, rank, turn]),
    nm = (p: Properties) =>
      String((lang !== 'en' && p[`name:${lang}`]) || p.name_en || p['name:latin'] || p.name || '');
  each('place', (p, f) => {
    const q = f.loadGeometry()[0]?.[0];
    if (q && nm(p) && into(q))
      add(
        nm(p),
        q,
        p.class === 'country'
          ? 'country'
          : ['city', 'town'].includes(String(p.class))
            ? 'city'
            : p.class === 'state'
              ? 'state'
              : 'spot',
        PLACE_RANK[String(p.class)] ?? 8 + Number(p.rank ?? 9) / 10,
      );
  });
  if (z >= 13)
    each('transportation_name', (p, f) => {
      if (!p.name || f.type !== 2) return;
      for (const r of f.loadGeometry()) {
        let best = 0,
          a: Spot | undefined,
          b: Spot | undefined;
        for (let i = 1; i < r.length; i++) {
          const l = Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y);
          if (l > best) {
            best = l;
            a = r[i - 1];
            b = r[i];
          }
        }
        if (!a || !b || best * s < 60) continue;
        const q = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        let t = Math.atan2(b.y - a.y, b.x - a.x);
        if (t > Math.PI / 2) t -= Math.PI;
        if (t < -Math.PI / 2) t += Math.PI;
        if (into(q)) add(String(p.name), q, 'road', 20 - best / 1000, t);
      }
    });
  if (z >= 15)
    each('poi', (p, f) => {
      const q = f.loadGeometry()[0]?.[0];
      if (q && nm(p) && into(q) && Number(p.rank ?? 99) < (z > 15 ? 60 : 14))
        add(nm(p), q, 'poi', 30 + Number(p.rank ?? 99));
    });
  each('water_name', (p, f) => {
    const q = f.type === 1 && f.loadGeometry()[0]?.[0];
    if (q && nm(p) && into(q)) add(nm(p), q, 'water', 6);
  });
  return { image: c.transferToImageBitmap(), names };
}
self.onmessage = async ({ data: q }: MessageEvent<TileRequest>) => {
  try {
    const r = await draw(q);
    postMessage({ k: q.k, ...r }, { transfer: [r.image] });
  } catch (e) {
    postMessage({ k: q.k, error: errorText(e) });
  }
};
