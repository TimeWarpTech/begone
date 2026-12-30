// Paints roads, rivers, parks, railways and runways from OpenStreetMap into square pictures for the ground.

import { paper } from '#core/paper.ts';
import { lowland } from '#world/terrain.ts';
import { viaducts } from '#world/tile.ts';
import { metresPerUnit, must, span } from './geometry.ts';
import type { Bounds, Layers, MapProps, Ring, StreetName, StreetPicture, StreetReply, StreetRequest } from './types.ts';
import { layersOf, recent, tileBytes, tileSource } from './vectorTiles.ts';

/** One thing of the map, ready to be drawn. */
type Shape = { p: MapProps; area: boolean; lines: Ring[]; box: Bounds };
type Picture = { layers: Record<string, Shape[]>; town: boolean };
const Z = 14,
  EXT = 4096,
  MASK = 256;
let PX = 1024;
const url = tileSource(),
  tiles = new Map<string, Promise<Picture>>();
let g = paper(PX, PX);
/** One downloaded tile, kept for a while because sixteen close-up pictures share it. */
function tile(x: number, y: number): Promise<Picture> {
  return recent(tiles, `${x}/${y}`, 28, async () => {
    const bytes = await tileBytes(await url(), x, y);
    if (!bytes) return { layers: {}, town: false };
    const b = new Uint8Array(bytes);
    return { layers: decode(layersOf(b), y), town: b.length > 130000 };
  });
}
const KEEP = ['landcover', 'landuse', 'park', 'water', 'waterway', 'aeroway', 'transportation', 'transportation_name'];
function decode(layers: Layers, y: number) {
  const raised = viaducts(layers.transportation, metresPerUnit(y)),
    out: Picture['layers'] = {};
  for (const n of KEEP) {
    const l = layers[n];
    if (!l) continue;
    out[n] = [];
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i);
      if (f.type === 1) continue;
      const lines = f.loadGeometry();
      const P: MapProps = f.properties,
        box = span(lines.flat()),
        high =
          n === 'transportation' && RAIL.includes(P.class ?? '') && f.type === 2 && !P.brunnel
            ? lines.filter(raised)
            : [];
      if (high.length) out[n].push({ p: { ...P, brunnel: 'bridge' }, area: false, lines: high, box });
      if (high.length < lines.length)
        out[n].push({
          p: P,
          area: f.type === 3,
          lines: high.length ? lines.filter((l) => !high.includes(l)) : lines,
          box,
        });
    }
  }
  return out;
}
const GREEN: Record<string, string> = {
    grass: '#587a3a',
    wood: '#3f6130',
    forest: '#3f6130',
    wetland: '#5c7452',
    sand: '#cdb98c',
    ice: '#eef3f6',
  },
  USE: Record<string, string> = { pitch: '#5b8a45', cemetery: '#66804f', stadium: '#5b8a45', playground: '#a58e66' };
const WIDE: Record<string, number> = {
    motorway: 12,
    trunk: 11,
    primary: 11,
    secondary: 10,
    tertiary: 8.5,
    minor: 6.5,
    busway: 6.5,
    raceway: 11,
    service: 3.6,
    track: 2.6,
    path: 1.8,
  },
  ORDER = [
    'path',
    'track',
    'service',
    'minor',
    'busway',
    'raceway',
    'tertiary',
    'secondary',
    'primary',
    'trunk',
    'motorway',
  ];
const RAIL = ['rail', 'transit'],
  RIVER: Record<string, number> = { river: 16, canal: 9, stream: 2.5, drain: 2, ditch: 1.5 };

function paint({ layers, town }: Picture, x: number, y: number, zoom: number): StreetPicture {
  // `u` is metres per map unit; everything below is drawn in map units.
  const k = 2 ** (zoom - Z),
    px = x % k,
    py = y % k,
    size = EXT / k,
    ox = px * size,
    oy = py * size,
    lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** zoom))),
    u = (40075017 * Math.cos(lat)) / 2 ** Z / EXT,
    m = (w: number) => w / u,
    close = zoom > Z,
    dot = size / PX;
  const pen = must(g, 'a canvas');
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, PX, PX);
  pen.setTransform(PX / size, 0, 0, PX / size, (-ox * PX) / size, (-oy * PX) / size);
  Object.assign(pen, { lineJoin: 'round' });
  const pad = m(20),
    seen = (n: string) =>
      (layers[n] ?? []).filter(
        (f) => f.box[0] < ox + size + pad && f.box[2] > ox - pad && f.box[1] < oy + size + pad && f.box[3] > oy - pad,
      );
  const trace = (f: Shape) => {
    pen.beginPath();
    for (const r of f.lines) {
      for (const [i, p] of r.entries()) {
        if (i) pen.lineTo(p.x, p.y);
        else pen.moveTo(p.x, p.y);
      }
      if (f.area) pen.closePath();
    }
  };
  const fill = (f: Shape, c: string, a = 1) => {
    pen.globalAlpha = a;
    pen.fillStyle = c;
    trace(f);
    pen.fill('evenodd');
    pen.globalAlpha = 1;
  };
  const line = (f: Shape, c: string, w: number, dash?: number[] | null, cap: CanvasLineCap = 'round') => {
    pen.strokeStyle = c;
    pen.lineWidth = Math.max(w, dot * 0.9);
    pen.lineCap = cap;
    pen.setLineDash(dash ?? []);
    trace(f);
    pen.stroke();
  };
  // Soft greens first; the satellite photo still shows through them.
  for (const f of seen('landcover')) if (f.area && GREEN[f.p.class ?? '']) fill(f, GREEN[f.p.class ?? ''], 0.5);
  for (const f of seen('park')) if (f.area && town) fill(f, GREEN.grass, 0.35);
  for (const f of seen('landuse')) if (f.area && USE[f.p.class ?? '']) fill(f, USE[f.p.class ?? ''], 0.6);
  const low = lowland(((x + 0.5) / 2 ** zoom) * 360 - 180, (lat * 180) / Math.PI) === 1; // where land lies below the sea, the height alone does not show what is water
  for (const f of seen('water'))
    if (f.area && (low || f.p.class !== 'ocean') && f.p.brunnel !== 'tunnel') fill(f, '#1f4a5c');
  for (const f of seen('waterway'))
    if (!f.area && f.p.brunnel !== 'tunnel') line(f, '#1f4a5c', m(RIVER[f.p.class ?? ''] ?? 2));
  const air = seen('aeroway');
  for (const f of air) if (f.area && f.p.class !== 'aerodrome') fill(f, f.p.class === 'runway' ? '#45464a' : '#77777a');
  for (const f of air)
    if (!f.area) {
      const run = f.p.class === 'runway';
      line(f, run ? '#45464a' : '#5d5e62', m(run ? 45 : 18), null, 'butt');
      line(f, run ? '#eeeeea' : '#d9b53a', m(run ? 0.9 : 0.35), run ? [m(30), m(20)] : null, 'butt');
    }
  // Close up, bridges are real decks above the ground (see cityBuild.js), so they are only painted for the view from afar.
  // Short tunnels without a depth are streets passing through a buildinpen.
  const passes = (f: Shape) =>
    !f.area &&
    !((f.p.layer ?? 0) < 0) &&
    f.p.level === undefined &&
    !f.p.indoor &&
    Math.hypot(f.box[2] - f.box[0], f.box[3] - f.box[1]) * u < 90;
  const all = seen('transportation').filter(
      (f) => (f.p.brunnel !== 'tunnel' || passes(f)) && !(close && f.p.brunnel === 'bridge'),
    ),
    kind = (f: Shape) => (f.p.class ?? '').replace('_construction', ''),
    roads = all
      .filter((f) => !f.area && WIDE[kind(f)])
      .sort((a, b) => (a.p.layer ?? 0) - (b.p.layer ?? 0) || ORDER.indexOf(kind(a)) - ORDER.indexOf(kind(b))),
    width = (f: Shape) => m(WIDE[kind(f)] * (f.p.ramp ? 0.6 : 1));
  for (const f of all) if (f.area) fill(f, f.p.class === 'pier' ? '#8a7a62' : '#a39d92');
  const rank = (f: Shape) => ORDER.indexOf(kind(f));
  if (town) for (const f of roads) if (rank(f) >= 3 && kind(f) !== 'motorway') line(f, '#969189', width(f) + m(5));
  // A slightly see-through road means countryside: the ground shader only puts street lamps in towns.
  pen.globalAlpha = town ? 1 : 0.88;
  for (const f of roads) {
    const c = kind(f),
      dirt = f.p.surface === 'unpaved';
    line(
      f,
      c === 'path'
        ? town
          ? '#a59f94'
          : '#9a8765'
        : c === 'track' || dirt
          ? '#94805e'
          : rank(f) >= 7
            ? '#4b4c50'
            : '#57585b',
      width(f),
      null,
      f.p.brunnel === 'bridge' ? 'butt' : 'round',
    );
  }
  pen.globalAlpha = 1;
  if (close)
    for (const f of roads)
      if (rank(f) >= 6 && !f.p.ramp && f.p.surface !== 'unpaved') {
        line(f, '#e8e6dc', m(0.22), [m(3), m(5)], 'butt');
      }
  for (const f of all)
    if (!f.area && RAIL.includes(f.p.class ?? '')) {
      if (f.p.subclass === 'tram') {
        line(f, '#5d5e60', m(2.5), null, 'butt');
        if (close) {
          line(f, '#c3c6ca', m(1.72), null, 'butt');
          line(f, '#5d5e60', m(1.4), null, 'butt');
        }
        continue;
      } // trams have their rails in the road itself, without gravel
      line(f, '#6f675d', m(3.6), null, 'butt');
      if (close) {
        line(f, '#4a4038', m(2.5), [m(0.4), m(0.8)], 'butt');
        line(f, '#b9bcc0', m(1.75), null, 'butt');
        line(f, '#5e554b', m(1.35), null, 'butt');
      }
    }
  const d = pen.getImageData(0, 0, PX, PX).data,
    out = new Uint8Array(d.buffer);
  let mask: Uint8Array<ArrayBuffer> | null = null;
  if (close) {
    mask = new Uint8Array(MASK * MASK);
    const s = PX / MASK;
    for (let j = 0; j < MASK; j++)
      for (let i = 0; i < MASK; i++) {
        const o = ((j * s + s / 2) * PX + i * s + s / 2) * 4;
        mask[j * MASK + i] = d[o + 3] > 200 ? (d[o + 2] - d[o] > 40 ? 2 : 1) : 0;
      }
  }
  // Street names, as lines in whole-map units.
  const names: StreetName[] = [];
  if (close)
    for (const f of seen('transportation_name'))
      if (f.p.name && !f.area)
        for (const r of f.lines)
          names.push([f.p.name, r.flatMap((p) => [Math.floor(x / k) + p.x / EXT, Math.floor(y / k) + p.y / EXT])]);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a && a < 255) {
      d[i] = (d[i] * a) / 255;
      d[i + 1] = (d[i + 1] * a) / 255;
      d[i + 2] = (d[i + 2] * a) / 255;
    }
  }
  return { data: out, mask, names };
}
self.onmessage = async ({ data: q }: MessageEvent<StreetRequest>) => {
  if (q.px !== PX) {
    PX = q.px;
    g = paper(PX, PX);
  }
  const k = 2 ** (q.z - Z);
  try {
    const r = paint(await tile(Math.floor(q.x / k), Math.floor(q.y / k)), q.x, q.y, q.z);
    const answer: StreetReply = { id: q.id, ...r };
    postMessage(answer, { transfer: [r.data.buffer, ...(r.mask ? [r.mask.buffer] : [])] });
  } catch (e) {
    postMessage({ id: q.id, error: (e as Error).message });
  }
};
