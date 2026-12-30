// Turns one OpenStreetMap tile into building meshes and footprints. Runs in a worker.
import earcut from 'earcut';
import { paper } from '#core/paper.ts';
import { famous, landmarks, replaced } from '#world/landmarks.ts';
import type { Terrain } from '#world/terrain.ts';
import { cutLine, EXT, tileDir, viaducts, Z } from '#world/tile.ts';
import type { Box, TileWorld } from '#world/types.ts';
import type { GroveBuild, ShopSpot, WallPiece } from './extras.ts';
import { bends, colour, furnish, readExtra, roadFinder, roofFaces, roofPlan, shopSigns } from './extras.ts';
import { crossed, type Gate, wayFinder } from './gates.ts';
import { addTo, along, clipRing, inRing, must, signedArea, span, tangents } from './geometry.ts';
import type { Put, Slab, Tri } from './station.ts';
import { deckHeight, HIGH, lift, onPlatform, pillars, platforms, raise, shelter, stationFinder } from './station.ts';
import type {
  CityBuilt,
  CityJob,
  GroveData,
  Layers,
  MapProps,
  MeshData,
  Pair,
  PlantKind,
  Point2,
  Ring,
} from './types.ts';
import { layersOf } from './vectorTiles.ts';

type Bucket = { pos: number[]; nor: number[]; col: number[]; uv: number[]; idx: number[] };
type BucketAt = (x: number, y: number) => Bucket;
type Whole = Point2 & { r: Ring; col: number[] | null; old: boolean };
type Pass = Gate & { f: number[]; top: number };
/** A wall outline with what stands on it, to tell whether a sign would be inside a building. */
type Side = [x0: number, y0: number, x1: number, y1: number, rings: Ring[], low: number];
/** A piece of railway up on a bridge, ready to be followed to where it comes down. */
type RailPiece = { p: Point2[]; cut0: boolean; cut1: boolean; tall: number };
type Stop = { p: Point2; cut: boolean; to: [Stop, number][]; d: number; tall: number };
type Beyond = { tall: number; d: number; h: number };
/** A spot where lines of bridges meet. */
type Joint = {
  g: number;
  wet: boolean;
  links: [Joint, number][];
  cut: boolean;
  low?: number;
  real?: number;
  last?: boolean;
  tall: number;
  fixed?: boolean;
  h: number;
  d: number;
  sink?: number;
  far?: Beyond | null;
};
type Line = {
  p: Point2[];
  cut0: boolean;
  cut1: boolean;
  c: string;
  P: MapProps;
  rail: boolean;
  line: Point2[];
  fame?: boolean;
};
type Deck = {
  p: Point2[];
  cut0: boolean;
  cut1: boolean;
  line: Point2[];
  fame?: boolean;
  a: Joint;
  b: Joint;
  len: number;
  c: string;
  w: number;
  rail: boolean;
  layer: number;
  P?: MapProps;
};
type DeckPoint = { x: number; y: number; g: number; d: number; h: number; dx: number; dy: number; free?: boolean };

const CHUNKS = 4,
  BIG = 22,
  N = 2 ** Z,
  RAD = Math.PI / 180;

const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Keep the part of a ring inside this tile, so neighbouring tiles meet without overlapping. */
const clip = (r: Ring) =>
  r.every((p) => p.x >= 0 && p.y >= 0 && p.x <= EXT && p.y <= EXT) ? r : clipRing(r, [0, 0, EXT, EXT]);
const onEdge = (a: Point2, b: Point2) =>
  (a.x === b.x && (a.x === 0 || a.x === EXT)) || (a.y === b.y && (a.y === 0 || a.y === EXT));
const WALLS = [
    '#d8d0c2',
    '#c9c4ba',
    '#b9b2a6',
    '#cbb8a0',
    '#b98d72',
    '#a86f58',
    '#dcd9d2',
    '#9fa3a6',
    '#c3b59b',
    '#e3dccb',
  ],
  GLASS = ['#7f97a8', '#8ea4b0', '#6f8494', '#9aa8ae', '#5f7687'],
  ROOF = ['#8b8a86', '#77777a', '#9a958b', '#a5a29c'],
  STONE = ['#cfc3a8', '#c6b999', '#bdb4a2', '#d6ccb6'],
  OLD = /^(place_of_worship|castle|monument|fort|ruins|archaeological_site|monastery|cathedral|attraction)$/,
  TILES = ['#a0614a', '#8f5a48', '#7b5a4e'];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// The pyramids of Giza are mapped as plain buildings with a height; give them their slopes back.
const PYRAMIDS = [
  [31.1342, 29.9792],
  [31.1308, 29.9761],
  [31.1282, 29.9725],
];

/** Where enough buildings around have a mapped colour, the others get one of those: they look like their neighbours. */
function localWalls(layer: Layers[string] | undefined) {
  const n = new Map<string, { c: number[]; k: number }>();
  let sum = 0,
    all = 0;
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i),
      P: MapProps = f.properties;
    if (P.hide_3d) continue;
    const k = f.loadGeometry().length;
    all += k;
    const c = colour(P.colour);
    if (!c || !P.colour || P.colour === '#5a81a0') continue;
    const hi = Math.max(...c),
      lo = Math.min(...c);
    if (hi < 0.25 || hi - lo > 0.42 || c[1] > c[0] + 0.04) continue;
    n.set(P.colour, { c, k: (n.get(P.colour)?.k ?? 0) + k });
    sum += k;
  }
  if (sum < 40 || sum < all * 0.04) return null;
  const l = [...n.values()].filter((q) => q.k > sum * 0.03);
  if (l.length < 2) return null;
  const w = l.reduce((a, q) => a + q.k, 0);
  return (v: number) => {
    let s = v * w;
    for (const q of l) {
      s -= q.k;
      if (s <= 0) return q.c;
    }
    return l[0].c;
  };
}
/** The colour of a roof on the satellite photo (one pixel is about 6 to 10 m), brightened like the ground is. */
function roofSeen(a: Uint8Array | Uint8ClampedArray) {
  const S = 256 / EXT,
    up = (v: number, k: number) => Math.min(0.92, (((v / 255) ** 2.2 * k) / 0.85) ** (1 / 2.2));
  return (ring: Ring, cx: number, cy: number) => {
    const [x0, y0, x1, y1] = span(ring),
      c = [0, 0, 0];
    let n = 0;
    const add = (x: number, y: number) => {
      const i = (Math.min(255, Math.max(0, y)) * 256 + Math.min(255, Math.max(0, x))) * 4;
      for (let k = 0; k < 3; k++) c[k] += a[i + k];
      n++;
    };
    const step = Math.max(1, Math.ceil(((x1 - x0) * S) / 12), Math.ceil(((y1 - y0) * S) / 12));
    for (let y = Math.floor(y0 * S); y <= y1 * S; y += step)
      for (let x = Math.floor(x0 * S); x <= x1 * S; x += step)
        if (inRing(ring, (x + 0.5) / S, (y + 0.5) / S)) add(x, y);
    if (!n) add(Math.floor(cx * S), Math.floor(cy * S));
    if (c[0] + c[1] + c[2] < 12 * n) return null;
    const o = [up(c[0] / n, 1.8), up(c[1] / n, 1.5), up(c[2] / n, 1.42)],
      g = (o[0] + o[1] + o[2]) / 3;
    return o.map((v) => g + (v - g) * 0.72);
  };
}

export function buildCity(
  { def, t }: TileWorld,
  { x: tx, y: ty, full, buf, beside, extra, photo }: CityJob,
): CityBuilt {
  const R = def.R,
    layers = layersOf(new Uint8Array(buf)),
    layer = layers.building,
    mid = tileDir(tx, ty, EXT / 2, EXT / 2),
    C = mid.map((q) => q * t.ground(...mid).r);
  const unit = (Math.cos(Math.asin(mid[1])) * 2 * Math.PI * R) / N / EXT,
    buckets = new Map<number, Bucket>(),
    foot: { pts: number[]; rings: number[]; items: number[] } = { pts: [], rings: [], items: [] },
    more = readExtra(extra, tx, ty),
    walls: WallPiece[] = [],
    sides = new Map<number, Side[]>(),
    through = full ? wayFinder(layers, unit) : null,
    passes: number[] = [],
    rail = stationFinder(layers, unit),
    posts: [x: number, y: number, d: number[], g: number][] = [],
    tracks: number[] = [];
  let slabs = full ? platforms(layers, unit, rail) : [];
  const bucket = (x: number, y: number) => {
    const k = full
      ? Math.min(CHUNKS - 1, Math.floor((x / EXT) * CHUNKS)) * CHUNKS +
        Math.min(CHUNKS - 1, Math.floor((y / EXT) * CHUNKS))
      : 0;
    let b = buckets.get(k);
    if (!b) {
      b = { pos: [], nor: [], col: [], uv: [], idx: [] };
      buckets.set(k, b);
    }
    return b;
  };
  const put: Put<Bucket> = (b, d, r, n, c, u, v) => {
    b.pos.push(d[0] * r - C[0], d[1] * r - C[1], d[2] * r - C[2]);
    b.nor.push(n[0], n[1], n[2]);
    b.col.push(c[0], c[1], c[2], c[3]);
    b.uv.push(u, v);
    return b.pos.length / 3 - 1;
  };
  const tri: Tri<Bucket> = (b, i, j, k) => {
    const p = b.pos,
      n = b.nor,
      a = [0, 1, 2].map((q) => p[i * 3 + q] - p[j * 3 + q]),
      c = [0, 1, 2].map((q) => p[k * 3 + q] - p[j * 3 + q]);
    const s =
      (a[1] * c[2] - a[2] * c[1]) * n[i * 3] +
      (a[2] * c[0] - a[0] * c[2]) * n[i * 3 + 1] +
      (a[0] * c[1] - a[1] * c[0]) * n[i * 3 + 2];
    if (s >= 0) b.idx.push(i, j, k);
    else b.idx.push(i, k, j);
  };
  const road = full ? roadFinder(layers, unit) : null;
  const known = famous(tx, ty),
    made = replaced(tx, ty),
    clamped = (x: number, y: number) => bucket(Math.min(EXT - 1, Math.max(0, x)), Math.min(EXT - 1, Math.max(0, y))),
    decks =
      full || known.length
        ? bridges(layers, t, tx, ty, unit, clamped, put, tri, slabs, tracks, known, R, !full, beside)
        : null;
  landmarks({ R, t, tx, ty, bucket, put, tri, foot: full ? foot : null });
  slabs = lift(slabs, tracks, unit);
  /** One pillar, from the ground up to a radius. */
  const pillar = (b: Bucket, x: number, y: number, top: number) => {
    const d = tileDir(tx, ty, x, y),
      g = t.ground(...d).r,
      w = 0.24 / unit,
      { E, F } = tangents(d),
      c = [
        [-w, w],
        [w, w],
        [w, -w],
        [-w, -w],
      ],
      N = [F.map((v) => -v), E, F, E.map((v) => -v)];
    posts.push([x, y, d, g]);
    for (let k = 0; k < 4; k++) {
      const p = c[k],
        q = c[(k + 1) % 4],
        o = (
          [
            [p, g - 1],
            [q, g - 1],
            [q, top],
            [p, top],
          ] as [number[], number][]
        ).map(([s, r]: [number[], number]) =>
          put(b, tileDir(tx, ty, x + s[0], y + s[1]), r, N[k], [0.4, 0.42, 0.44, 0.2], -1, -1),
        );
      tri(b, o[0], o[1], o[2]);
      tri(b, o[0], o[2], o[3]);
    }
  };
  // Big landmarks are drawn from many parts. The hidden outline says which parts belong together, so they get one colour.
  const whole: Whole[] = [],
    old: Point2[] = [];
  for (let i = 0, L = layers.poi; L && i < L.length; i++) {
    const f = L.feature(i);
    if (OLD.test(String(f.properties.class)) || OLD.test(String(f.properties.subclass)))
      old.push(f.loadGeometry()[0][0]);
  }
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.properties.hide_3d)
      for (const r of f.loadGeometry())
        if (signedArea(r) > 0) {
          let x = 0,
            y = 0;
          for (const p of r) {
            x += p.x / r.length;
            y += p.y / r.length;
          }
          whole.push({
            r,
            x,
            y,
            col: colour((f.properties as MapProps).colour),
            old: old.some((p) => inRing(r, p.x, p.y)),
          });
        }
  }
  /** The lowest road of a bridge that runs over this outline. */
  const beneath = (decks: Float64Array, r: Ring) => {
    const [x0, y0, x1, y1] = span(r);
    let low = 1e12;
    for (let i = 0; i < decks.length; i += 7) {
      const x = (decks[i] + decks[i + 2]) / 2,
        y = (decks[i + 1] + decks[i + 3]) / 2,
        w = decks[i + 6];
      if (x < x0 - w || x > x1 + w || y < y0 - w || y > y1 + w) continue;
      const dx = decks[i + 2] - decks[i],
        dy = decks[i + 3] - decks[i + 1],
        l = Math.hypot(dx, dy) || 1;
      for (const v of [0, 0.8, -0.8])
        if (inRing(r, x - (dy / l) * w * v, y + (dx / l) * w * v)) {
          low = Math.min(low, decks[i + 4], decks[i + 5]);
          break;
        }
    }
    return low;
  };
  const local = localWalls(layer),
    seen = photo ? roofSeen(photo) : null;
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i),
      P: MapProps = f.properties;
    if (P.hide_3d) continue;
    // One feature holds every building with the same height and colour.
    const polys: Ring[][] = [];
    for (const ring of f.loadGeometry()) {
      const q = ring.slice(0, -1);
      if (q.length < 3) continue;
      const a = signedArea(q);
      if (a > 0) polys.push([q]);
      else if (polys.length) polys[polys.length - 1].push(q);
    }
    for (const raw of polys) {
      const rings = raw.map(clip).filter((r) => r.length > 2);
      if (!rings.length || rings[0] === undefined) continue;
      const outer = rings[0],
        m2 = Math.abs(signedArea(raw[0])) * unit * unit;
      if (m2 < 12) continue;
      let cx = 0,
        cy = 0;
      for (const p of raw[0]) {
        cx += p.x;
        cy += p.y;
      }
      cx /= raw[0].length;
      cy /= raw[0].length;
      if (made(cx, cy, m2, P.render_min_height ?? 0, P.render_height ?? 5)) continue;
      const W = whole.find((w) => inRing(w.r, cx, cy)),
        kx = W?.x ?? cx,
        ky = W?.y ?? cy,
        stone = W ? W.old : old.some((p) => inRing(raw[0], p.x, p.y)),
        seed = hash(Math.round(kx / 8), Math.round(ky / 8));
      let h = P.render_height ?? 5,
        low = P.render_min_height ?? 0;
      if (known.length && decks?.length) {
        const g = t.ground(...tileDir(tx, ty, cx, cy)).r,
          top = beneath(decks, outer);
        if (top < g + h + 0.8 && top > g + low - 6) {
          h = Math.min(h, top - g - 1.6);
          if (h < 2.5 || h <= low) continue;
        }
      }
      let hall = rail.hall(outer),
        over = 0;
      const roofed = !low && h < 12 && hall <= 0 && shelter(slabs, outer, unit);
      // Tracks or platforms up on a bridge: how high are they above this building's ground?
      if (hall < 0 || (roofed && slabs.some((s) => s.high && onPlatform([s], cx, cy)))) {
        const g = t.ground(...tileDir(tx, ty, cx, cy)).r,
          H = tracks.length
            ? deckHeight(tracks, cx, cy, unit) ||
              Math.max(0, ...rail.under(outer).map((s) => deckHeight(tracks, s[0], s[1], unit)))
            : 0;
        over = H ? H - g : 7;
      }
      if (over) {
        hall = 0;
        if (roofed || h > over + 6.5 || (low && h > over)) {
          hall = over + (roofed ? 4.2 : 5.6);
          if (low < hall) {
            low = hall;
            h = Math.max(h, hall + 0.7);
          }
        } else if (!low && over > 3.7) h = Math.min(h === 5 ? 4.9 : h, over - 1.2);
      } // over the trains, or below them
      else {
        hall ||= roofed ? 3.9 : 0;
        if (hall > low) {
          low = hall;
          h = h > 6 ? Math.max(h, hall + 1) : hall + 0.7;
        }
      }
      if (h === 5 && !low) h = 4 + seed * 4;
      if (h - low < 0.5) continue;
      if (!full && h < BIG) continue;
      let min = 1e12,
        sum = 0,
        n = 0;
      const step = Math.max(1, Math.floor(outer.length / 6));
      for (let k = 0; k < outer.length; k += step) {
        const g = t.ground(...tileDir(tx, ty, outer[k].x, outer[k].y)).r;
        min = Math.min(min, g);
        sum += g;
        n++;
      }
      let base = sum / n;
      if (hall && !over && low === hall)
        for (const s of rail.under(outer)) base = Math.max(base, t.ground(...tileDir(tx, ty, s[0], s[1])).r);
      const top = base + h,
        bot = low ? base + low : min - 1.3;
      const lon = ((tx + cx / EXT) / N) * 360 - 180,
        lat = Math.asin(tileDir(tx, ty, cx, cy)[1]) / RAD,
        pyramid = !low && h > 40 && PYRAMIDS.some((p) => Math.hypot(p[0] - lon, p[1] - lat) < 0.0012);
      const glass = !stone && ((h > 55 && seed > 0.3) || (h > 28 && seed > 0.75)),
        own = colour(P.colour) ?? W?.col,
        pick = (l: string[]) => rgb(l[Math.floor(hash(kx, ky) * l.length)]),
        wall = pyramid
          ? rgb('#cdb285')
          : (own ??
            (!stone && !glass && local && hash(ky, kx) < 0.85
              ? local(hash(kx, ky))
              : pick(stone ? STONE : glass ? GLASS : WALLS))),
        shaped = pyramid ? null : more.roof(raw[0], unit),
        plan = roofPlan(shaped, raw[0], unit, h - low),
        eave = top - (plan?.rise ?? 0),
        roof = pyramid
          ? wall
          : (shaped?.col?.map((v, _i, c) => v * 0.6 + (c[0] + c[1] + c[2]) * 0.133) ??
            seen?.(outer, cx, cy) ??
            (h < 12 && m2 < 260 && seed > 0.45 ? pick(TILES) : pick(ROOF))),
        cw = [...wall, seed * 0.49 + (glass ? 0.5 : 0)],
        cr = [...roof, seed * 0.49];
      const b = bucket(Math.min(EXT - 1, Math.max(0, cx)), Math.min(EXT - 1, Math.max(0, cy))),
        up = tileDir(tx, ty, cx, cy),
        l = Math.hypot(up[0], up[2]),
        east = [-up[2] / l, 0, up[0] / l],
        north = [(-up[1] * up[0]) / l, l, (-up[1] * up[2]) / l],
        floors = Math.max(1, Math.round(h / 3.5));
      const gates: Pass[] =
        through && !pyramid && low < 3
          ? through(rings)
              .map((g) => {
                const f = g.path.map((p) => t.ground(...tileDir(tx, ty, p.x, p.y)).r);
                return { ...g, f, top: Math.min(Math.max(f[0], f[f.length - 1]) + g.tall, eave - 0.25) };
              })
              .filter((g) => g.top - Math.max(g.f[0], g.f[g.f.length - 1]) > 2.2)
          : [];
      for (const g of gates)
        for (let k = 1; k < g.path.length; k++) {
          // the passage itself: two side walls and a ceiling
          const p = g.path[k - 1],
            q = g.path[k],
            L = Math.hypot(q.x - p.x, q.y - p.y) || 1,
            sx = (-(q.y - p.y) / L) * g.half,
            sy = ((q.x - p.x) / L) * g.half,
            c = [...wall.map((v) => v * 0.8), 0.2],
            quad = (v: number[][], n: number[]) => {
              const o = v.map(([x, y, r]) => put(b, tileDir(tx, ty, x, y), r, n, c, -1, -1));
              tri(b, o[0], o[1], o[2]);
              tri(b, o[0], o[2], o[3]);
            },
            low = Math.min(g.f[k - 1], g.f[k]) - 1;
          passes.push(p.x, p.y, q.x, q.y, g.half, g.top);
          for (const [e, z, f] of [
            [p, 1, g.f[k - 1]],
            [q, -1, g.f[k]],
          ] as const)
            if (e.end)
              quad(
                [
                  [e.x + sx * 1.5, e.y + sy * 1.5, f],
                  [e.x + sx * 1.5, e.y + sy * 1.5, g.top],
                  [e.x - sx * 1.5, e.y - sy * 1.5, g.top],
                  [e.x - sx * 1.5, e.y - sy * 1.5, f],
                ],
                [0, 1, 2].map((a) => ((east[a] * (q.x - p.x) - north[a] * (q.y - p.y)) / L) * z),
              ); // the wall above a tunnel mouth
          for (const s of [1, -1]) {
            // where another passage joins, the wall stays open
            const n = [0, 1, 2].map((a) => ((east[a] * -sx + north[a] * sy) / g.half) * s),
              at = (v: number): Pair => [p.x + (q.x - p.x) * v + sx * s, p.y + (q.y - p.y) * v + sy * s],
              N = gates.length > 1 ? Math.max(1, Math.ceil((L * unit) / 0.8)) : 1;
            let from = 0;
            for (let v = 0; v <= N; v++)
              if (v === N || (N > 1 && crossed(gates, g, ...at((v + 0.5) / N)))) {
                if (v > from) {
                  const A = at(from / N),
                    B = at(v / N);
                  quad(
                    [
                      [...A, low],
                      [...A, g.top],
                      [...B, g.top],
                      [...B, low],
                    ],
                    n,
                  );
                }
                from = v + 1;
              }
          }
          quad(
            [
              [p.x + sx, p.y + sy, g.top],
              [p.x - sx, p.y - sy, g.top],
              [q.x - sx, q.y - sy, g.top],
              [q.x + sx, q.y + sy, g.top],
            ],
            up.map((v) => -v),
          );
        }
      if (pyramid) {
        const apex = up;
        for (let k = 0; k < outer.length; k++) {
          const p = outer[k],
            q = outer[(k + 1) % outer.length],
            dx = q.x - p.x,
            dy = q.y - p.y,
            L = Math.hypot(dx, dy) || 1,
            s = 0.62,
            nn = [0, 1, 2].map((a) => ((east[a] * dy) / L + (north[a] * dx) / L) * 0.785 + up[a] * s);
          const a = put(b, tileDir(tx, ty, p.x, p.y), bot, nn, cw, -1, -1),
            c = put(b, tileDir(tx, ty, q.x, q.y), bot, nn, cw, -1, -1),
            e = put(b, apex, top, nn, cw, -1, -1);
          tri(b, a, c, e);
        }
      } else {
        for (const ring of rings) {
          let u = 0;
          for (let k = 0; k < ring.length; k++) {
            const p = ring[k],
              q = ring[(k + 1) % ring.length];
            if (onEdge(p, q)) continue;
            const dx = q.x - p.x,
              dy = q.y - p.y,
              L = Math.hypot(dx, dy);
            if (L < 0.05) continue;
            const len = L * unit;
            if (len > 6) u = Math.ceil(u);
            const u1 = u + (len > 6 ? Math.max(1, Math.round(len / 3.2)) : len / 3.2),
              nn = [0, 1, 2].map((a) => (east[a] * dy) / L + (north[a] * dx) / L);
            // One stretch of this wall, from share `ka` to `kb` of its length, starting at radius `from`.
            const piece = (ka: number, kb: number, from: number) => {
              const w = [
                  ka,
                  ...(plan
                    ? bends(p, q, plan.cuts)
                        .map((s) => s.k)
                        .filter((k) => k > ka + 1e-4 && k < kb - 1e-4)
                    : []),
                  kb,
                ].map((k) => ({ k, x: p.x + dx * k, y: p.y + dy * k })),
                at = (s: Point2 & { k: number }, r: number) =>
                  put(
                    b,
                    tileDir(tx, ty, s.x, s.y),
                    r,
                    nn,
                    cw,
                    u + (u1 - u) * s.k,
                    stone ? -1 : ((r - base) / h) * floors,
                  ),
                tall = (s: Point2) => (plan ? eave + plan.rise * plan.f(s.x, s.y) : top);
              for (let m = 1; m < w.length; m++) {
                const a = at(w[m - 1], from),
                  c = at(w[m], from),
                  e = at(w[m], tall(w[m])),
                  g = at(w[m - 1], tall(w[m - 1]));
                tri(b, a, c, e);
                tri(b, a, e, g);
              }
            };
            const holes = gates
              .flatMap((g) => g.cuts.filter((c) => rings[c[0]] === ring && c[1] === k).map((c) => [c[2], c[3], g.top]))
              .sort((a, b) => a[0] - b[0]);
            let done = 0;
            for (const [ka, kb, r] of holes) {
              if (kb <= done) continue;
              if (ka > done) piece(done, ka, bot);
              piece(Math.max(ka, done), kb, r);
              done = kb;
            }
            if (done < 1) piece(done, 1, bot);
            if (full && low < 1 && len > 2.4 && ring === rings[0]) walls.push([p.x, p.y, q.x, q.y, base, eave]);
            u = u1;
          }
        }
        const flat = rings.flat(),
          holes: number[] = [];
        let at = 0;
        for (const r of rings) {
          if (at) holes.push(at);
          at += r.length;
        }
        const T = earcut(
          flat.flatMap((p) => [p.x, p.y]),
          holes,
        );
        for (const [r, nn, on] of [
          [top, up, true],
          [bot, up.map((q) => -q), low > 2],
        ] as const) {
          if (!on || (plan && r === top)) continue;
          const o = b.pos.length / 3;
          for (const p of flat) put(b, tileDir(tx, ty, p.x, p.y), r, nn, cr, -1, -1);
          for (let k = 0; k < T.length; k += 3) tri(b, o + T[k], o + T[k + 1], o + T[k + 2]);
        }
      }
      if (full && hall > 0 && low === hall)
        for (const [x, y] of pillars(outer, unit, rail)) {
          const near = over ? road?.(x, y) : null;
          if (!near || near.d > near.half + 1) pillar(b, x, y, base + low);
        }
      if (plan)
        for (const f of roofFaces(plan, rings)) {
          // [east, north, up] in metres
          const m = f.map(([x, y, z]) => [x * unit, -y * unit, z * plan.rise]),
            A = m[1].map((v, i) => v - m[0][i]),
            B = m[2].map((v, i) => v - m[0][i]);
          let q = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]];
          const L = Math.hypot(...q);
          if (L < 1e-5) continue;
          const out = plan.profile
              ? [(m[0][0] - plan.cx * unit) * 0.3, (m[0][1] + plan.cy * unit) * 0.3, 0.2]
              : [0, 0, 1],
            s = (q[0] * out[0] + q[1] * out[1] + q[2] * out[2] < 0 ? -1 : 1) / L;
          q = q.map((v) => v * s);
          const nn = [0, 1, 2].map((a) => east[a] * q[0] + north[a] * q[1] + up[a] * q[2]),
            v = f.map(([x, y, z]) => put(b, tileDir(tx, ty, x, y), eave + z * plan.rise, nn, cr, -1, -1));
          tri(b, v[0], v[1], v[2]);
        }
      // The last number says where a sloped top begins; pyramids can be climbed from the ground, so theirs is negative.
      if (full) {
        const [x0, y0, x1, y1] = span(rings[0]);
        for (let i = Math.floor(x0 / 128); i <= Math.floor(x1 / 128); i++)
          for (let j = Math.floor(y0 / 128); j <= Math.floor(y1 / 128); j++) {
            const k = i * 100 + j,
              v: Side = [x0, y0, x1, y1, rings, low];
            addTo(sides, k, v);
          }
        foot.items.push(foot.rings.length / 2, rings.length, bot, top, pyramid ? -base : plan ? eave : 0);
        for (const r of rings) {
          foot.rings.push(foot.pts.length / 2, r.length);
          for (const p of r) foot.pts.push(p.x, p.y);
        }
      }
    }
  }
  const woods = full ? trees(layers, t, tx, ty, unit, more.trees > 40) : null;
  for (const l of slabs)
    if (l.high)
      for (const [x, y] of pillars(l.ring, unit, rail)) {
        const r = road?.(x, y),
          h = deckHeight(must(l.S, 'tracks of a high platform'), x, y, unit) - 0.6;
        if ((!r || r.d > r.half + 1) && h - t.ground(...tileDir(tx, ty, x, y)).r > 2.5) pillar(bucket(x, y), x, y, h);
      }
  raise(slabs, t, tx, ty, unit, clamped, put, tri);
  {
    const M = new Map<number, GroveData>();
    for (const [x, y, d, g] of posts) {
      const k = Math.floor(x / 512) * 8 + Math.floor(y / 512),
        P = d.map((v) => v * g);
      let q = M.get(k);
      if (!q) {
        q = { C: P, kinds: {}, solids: [], mid: [0, 0, 0], rad: 6, reach: 320 };
        M.set(k, q);
      }
      const X = P.map((v, i) => v - q.C[i]);
      q.solids.push(...X, 0.34);
      q.rad = Math.max(q.rad, Math.hypot(...X) + 6);
    }
    if (woods) woods.groves.push(...M.values());
  } // you cannot walk through pillars
  const within = (x: number, y: number) =>
    (sides.get(Math.floor(x / 128) * 100 + Math.floor(y / 128)) ?? []).some(([a, b, c, d, rings, low]) => {
      if (low > 3 || x < a || y < b || x > c || y > d) return false;
      let hit = false;
      for (const r of rings) if (inRing(r, x, y)) hit = !hit;
      return hit;
    });
  let lights: CityBuilt['lights'] = null,
    shops: CityBuilt['shops'] = null;
  if (full && extra) {
    const q = furnish(more, t, tx, ty, unit, must(road, 'roads'), (x, y, g) => {
      const l = slabs.find((l) => onPlatform([l], x, y));
      return l ? (l.high ? deckHeight(must(l.S, 'tracks of a high platform'), x, y, unit) : g) + HIGH : 0;
    });
    must(woods, 'woods').groves.push(...q.groves);
    lights = q.lights;
  }
  if (full) {
    shops = shopSigns(layers, walls, within, tx, ty, unit, must(road, 'roads')).map(
      ([name, kind, x, y, nx, ny, r, w]: ShopSpot) => {
        const d = tileDir(tx, ty, x, y),
          { E, F } = tangents(d);
        return [name, kind, d, r, [0, 1, 2].map((i) => E[i] * nx - F[i] * ny), w];
      },
    );
  }
  const transfer: ArrayBuffer[] = [],
    meshes: MeshData[] = [...buckets.values()].map((b) => {
      const m = {
        pos: new Float32Array(b.pos),
        nor: new Float32Array(b.nor),
        col: new Float32Array(b.col),
        uv: new Float32Array(b.uv),
        idx: new Uint32Array(b.idx),
      };
      const P = m.pos,
        B: Box = [1e12, 1e12, 1e12, -1e12, -1e12, -1e12];
      for (let i = 0; i < P.length; i++) {
        const j = i % 3,
          v = P[i];
        if (v < B[j]) B[j] = v;
        if (v > B[j + 3]) B[j + 3] = v;
      }
      for (const a of Object.values(m)) transfer.push(a.buffer as ArrayBuffer);
      return { ...m, box: B };
    });
  const F = full
    ? { pts: new Float32Array(foot.pts), rings: new Uint32Array(foot.rings), items: new Float64Array(foot.items), unit }
    : null;
  if (F) transfer.push(F.pts.buffer, F.rings.buffer, F.items.buffer);
  if (woods) for (const g of woods.groves) for (const a of Object.values(g.kinds)) transfer.push(a.buffer);
  return {
    meshes,
    C,
    foot: F,
    decks,
    slabs: slabs.map(({ ring, box, high, S }) => ({ ring, box, high, S })),
    woods,
    shops,
    lights,
    gates: full ? new Float64Array(passes) : null,
    transfer,
  };
}

// ---------- bridges ----------
const LANE: Record<string, number> = {
    motorway: 13,
    trunk: 12,
    primary: 12,
    secondary: 11,
    tertiary: 9.5,
    minor: 7.5,
    busway: 7.5,
    raceway: 11,
    service: 4.6,
    track: 3.6,
    path: 3,
    rail: 5,
    transit: 5,
  },
  SOLID = rgb('#8f8d88'),
  ROAD = rgb('#4b4c50'),
  WALK = rgb('#a39d92'),
  LINE = rgb('#e8e6dc');
/** Raised decks. Loose ends sit on the ground, everything between is spread evenly and climbs to the height of its level: 6.5 m, and 5 m more for each bridge below it. At the border of a square both sides use that same height. */
/** All pieces of raised railway in one square, moved by whole squares. */
function railPieces(L: Layers[string] | undefined, unit: number, sx = 0, sy = 0) {
  const raised = viaducts(L, unit),
    out: RailPiece[] = [],
    to = (p: Point2) => ({ x: p.x + sx * EXT, y: p.y + sy * EXT });
  for (let i = 0; L && i < L.length; i++) {
    const f = L.feature(i),
      P: MapProps = f.properties,
      c = (P.class ?? '').replace('_construction', '');
    if (f.type !== 2 || (c !== 'rail' && c !== 'transit') || (P.brunnel && P.brunnel !== 'bridge')) continue;
    for (const l of f.loadGeometry())
      if (P.brunnel || raised(l))
        for (const q of cutLine(l))
          out.push({
            p: q.p.map(to),
            cut0: q.cut0,
            cut1: q.cut1,
            tall: 6.5 + (Math.max(1, Math.min(4, P.layer ?? 1)) - 1) * 5,
          });
  }
  return out;
}
/** From a spot on the border along the raised tracks of one square: where they come down first, how many metres away that is, and how high the bridge has to be at the border to reach the levels behind it. */
function comesDown(pieces: RailPiece[], p: Point2, unit: number) {
  const id = (v: Point2) => `${Math.round(v.x)},${Math.round(v.y)}`,
    at = new Map<string, Stop>(),
    add = (v: Point2, cut: boolean) => {
      const k = id(v);
      let n = at.get(k);
      if (!n) {
        n = { p: v, cut: false, to: [], d: 1e9, tall: 0 };
        at.set(k, n);
      }
      n.cut ||= cut;
      return n;
    };
  for (const q of pieces) {
    let l = 0;
    for (let k = 1; k < q.p.length; k++) l += Math.hypot(q.p[k].x - q.p[k - 1].x, q.p[k].y - q.p[k - 1].y) * unit;
    const a = add(q.p[0], q.cut0),
      b = add(q.p[q.p.length - 1], q.cut1);
    for (const n of [a, b]) n.tall = Math.max(n.tall, q.tall);
    a.to.push([b, l]);
    b.to.push([a, l]);
  }
  let from: Stop | null = null,
    m = 5;
  for (const n of at.values()) {
    const e = Math.hypot(n.p.x - p.x, n.p.y - p.y);
    if (n.cut && e < m) {
      m = e;
      from = n;
    }
  }
  if (!from) return null;
  from.d = 0;
  const open = new Set([from]);
  let end: Stop | null = null,
    tall = 0;
  while (open.size) {
    let n: Stop | null = null;
    for (const o of open) if (!n || o.d < n.d) n = o;
    if (!n) break;
    open.delete(n);
    if (n.d > 900) break;
    tall = Math.max(tall, n.tall - n.d * 0.05);
    if (n !== from && !n.cut && n.to.length < 2) {
      end ??= n;
      continue;
    }
    if (n !== from && n.cut) continue;
    for (const [o, l] of n.to)
      if (n.d + l < o.d) {
        o.d = n.d + l;
        open.add(o);
      }
  }
  return { end, tall };
}
function bridges(
  layers: Layers,
  t: Terrain,
  tx: number,
  ty: number,
  unit: number,
  bucket: BucketAt,
  put: Put<Bucket>,
  tri: Tri<Bucket>,
  slabs: Slab[],
  tracks: number[],
  known: ReturnType<typeof famous>,
  R: number,
  only: boolean,
  beside: CityJob['beside'],
) {
  const L = layers.transportation,
    raised = viaducts(L, unit),
    lines: Line[] = [],
    raw: { line: Point2[]; rail: boolean }[] = [],
    parts: Deck[] = [],
    nodes = new Map<string, Joint>(),
    out: number[] = [];
  if (!L) return new Float64Array(0);
  const ground = (x: number, y: number) => t.ground(...tileDir(tx, ty, x, y));
  const node = (p: Point2, cut: boolean) => {
    const k = `${Math.round(p.x)},${Math.round(p.y)}`;
    let n = nodes.get(k);
    if (!n) {
      const g = ground(p.x, p.y);
      n = { g: g.r, wet: g.liquid, links: [], cut: false, tall: 0, h: 0, d: 0 };
      nodes.set(k, n);
    }
    n.cut ||= cut;
    return n;
  };
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i),
      P: MapProps = f.properties,
      c = (P.class ?? '').replace('_construction', '');
    if (f.type !== 2 || !LANE[c] || (P.brunnel !== 'bridge' && (P.brunnel || (c !== 'rail' && c !== 'transit'))))
      continue;
    for (const line of f.loadGeometry())
      if (P.brunnel || raised(line)) {
        const rail = c === 'rail' || c === 'transit';
        raw.push({ line, rail });
        for (const q of cutLine(line)) lines.push({ ...q, c, P, rail, line });
      }
  }
  // A bridge that ends just past the border is already low there. Both squares see that far, so they agree.
  const SEEN = 62,
    short = (p: Point2, { line, rail }: Deck) => {
      let m = 1e9;
      for (const e of [line[0], line[line.length - 1]]) {
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (
          d < Math.min(m, SEEN) &&
          !raw.some(
            (o) => o.line !== line && o.rail === rail && o.line.some((v) => Math.hypot(v.x - e.x, v.y - e.y) < 2),
          )
        )
          m = d;
      }
      return m * unit * 0.1 + 0.1;
    };
  // The famous bridges have their real height. Where a line runs onto one of them, it is cut in two.
  const dir = (q: { p: Point2[] }, x: number, y: number) => {
    let best = [0, 0],
      m = 1e9;
    for (let k = 1; k < q.p.length; k++) {
      const a = q.p[k - 1],
        b = q.p[k],
        dx = b.x - a.x,
        dy = b.y - a.y,
        l = Math.hypot(dx, dy) || 1,
        s = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / l / l)),
        d = Math.hypot(a.x + dx * s - x, a.y + dy * s - y);
      if (d < m) {
        m = d;
        best = [dx / l, dy / l];
      }
    }
    return best;
  };
  const real = (q: { p: Point2[]; P?: MapProps }, x: number, y: number) => {
    if (!known.length) return null;
    const [dx, dy] = dir(q, x, y);
    for (const b of known) {
      const r = b.road(x, y, dx, dy, q.P?.layer);
      if (r) return r;
    }
    return null;
  };
  if (known.length)
    for (let i = lines.length - 1; i >= 0; i--) {
      const q = lines[i],
        pts: (Point2 & { new?: boolean })[] = [q.p[0]];
      for (let k = 1; k < q.p.length; k++) {
        const a = q.p[k - 1],
          b = q.p[k],
          n = Math.max(1, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) * unit) / 6));
        for (let j = 1; j <= n; j++)
          pts.push(j === n ? b : { x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, new: true });
      }
      const on = pts.map((p) => !!real(q, p.x, p.y)),
        fame = (k: number) => on[k - 1] && on[k],
        out: Line[] = [],
        last = pts.length - 1;
      if (!on.includes(true)) continue;
      for (let k = 1, from = 0; k <= last; k++)
        if (k === last || fame(k + 1) !== fame(k)) {
          out.push({
            ...q,
            p: pts.slice(from, k + 1).filter((p, m) => !p.new || !m || m === k - from),
            cut0: !from && q.cut0,
            cut1: k === last && q.cut1,
            fame: fame(k),
          });
          from = k;
        }
      lines.splice(i, 1, ...out);
    }
  if (only) for (let i = lines.length - 1; i >= 0; i--) if (!lines[i].fame) lines.splice(i, 1);
  // A bridge over the border: both squares look on both sides for the place where it comes down, so they give it the same height there.
  const squares: (RailPiece[] | null)[] = [],
    look = (k: number): RailPiece[] | null => {
      if (squares[k] !== undefined) return squares[k];
      if (!k) {
        squares[0] = railPieces(L, unit);
        return squares[0];
      }
      const b = beside?.[k - 1],
        [sx, sy] = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ][k - 1];
      squares[k] = b?.byteLength ? railPieces(layersOf(new Uint8Array(b)).transportation, unit, sx, sy) : null;
      return squares[k];
    };
  const over = (p: Point2): Beyond | null => {
    const k =
        Math.abs(p.x) < 0.01
          ? 1
          : Math.abs(p.x - EXT) < 0.01
            ? 2
            : Math.abs(p.y) < 0.01
              ? 3
              : Math.abs(p.y - EXT) < 0.01
                ? 4
                : 0,
      other = k && beside ? look(k) : null;
    if (!other) return null;
    const both = [comesDown(must(look(0), 'own tracks'), p, unit), comesDown(other, p, unit)].filter((n) => n !== null),
      tall = Math.max(0, ...both.map((n) => n.tall)),
      l = both.flatMap(({ end: n }) => (n ? [{ d: Math.max(1, n.d), g: ground(n.p.x, n.p.y).r }] : []));
    return {
      tall,
      d: Math.min(1e9, ...l.map((n) => n.d)),
      h: l.length > 1 ? (l[0].g * l[1].d + l[1].g * l[0].d) / (l[0].d + l[1].d) : 0,
    };
  };
  // A track that leaves a bridge at a switch may end just beside it on the map. It is tied to that bridge.
  const ties: [Point2, Point2][] = [],
    flat = new Set<string>();
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i),
      P: MapProps = f.properties;
    if (f.type === 2 && (P.class === 'rail' || P.class === 'transit') && P.brunnel !== 'bridge')
      for (const l of f.loadGeometry())
        if (!raised(l)) for (const p of l) flat.add(`${Math.round(p.x)},${Math.round(p.y)}`);
  }
  const touch = new Map<string, number>();
  for (const q of lines)
    if (q.rail)
      for (const p of [q.p[0], q.p[q.p.length - 1]]) {
        const k = `${Math.round(p.x)},${Math.round(p.y)}`;
        touch.set(k, (touch.get(k) ?? 0) + 1);
      }
  for (const q of lines)
    if (q.rail && !q.fame)
      for (const [p, o, cut] of [
        [q.p[0], q.p[1], q.cut0],
        [q.p[q.p.length - 1], q.p[q.p.length - 2], q.cut1],
      ] as const) {
        if (cut || (touch.get(`${Math.round(p.x)},${Math.round(p.y)}`) ?? 0) > 1) continue;
        let near = false;
        for (let a = -2; a <= 2; a++)
          for (let b = -2; b <= 2; b++) near ||= flat.has(`${Math.round(p.x) + a},${Math.round(p.y) + b}`);
        if (near) continue;
        let best: Point2 | null = null,
          m = 8 / unit;
        const l0 = Math.hypot(p.x - o.x, p.y - o.y) || 1;
        for (const w of lines)
          if (w !== q && w.rail && !w.fame)
            for (let k = 1; k < w.p.length; k++) {
              const a = w.p[k - 1],
                b = w.p[k],
                dx = b.x - a.x,
                dy = b.y - a.y,
                l = Math.hypot(dx, dy) || 1;
              if (Math.abs(dx * (p.x - o.x) + dy * (p.y - o.y)) / l / l0 < 0.8) continue;
              const s = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l / l)),
                v = { x: a.x + dx * s, y: a.y + dy * s },
                e = Math.hypot(v.x - p.x, v.y - p.y);
              if (e < m) {
                m = e;
                best = [w.p[0], w.p[w.p.length - 1]].find((z) => Math.hypot(z.x - v.x, z.y - v.y) < 2) ?? v;
              }
            }
        if (best && m > 0.8) ties.push([p, best]);
      }
  // A line may end in the middle of another bridge: that one is split there, so both have the same height.
  const ends = lines.flatMap((q) => [q.p[0], q.p[q.p.length - 1]].map((p) => ({ p, rail: q.rail })));
  for (const [, v] of ties) ends.push({ p: v, rail: true });
  // Switches on a bridge: two tracks share a spot there and leave it in nearly the same direction.
  const shared = new Map<string, { v: number[]; q: Line; done?: boolean }>();
  for (const q of lines)
    if (q.rail)
      q.p.forEach((p, i) => {
        const a = q.p[Math.max(0, i - 1)],
          b = q.p[Math.min(q.p.length - 1, i + 1)],
          l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
          v = [(b.x - a.x) / l, (b.y - a.y) / l],
          k = `${Math.round(p.x)},${Math.round(p.y)}`,
          o = shared.get(k);
        if (!o) shared.set(k, { v, q });
        else if (o.q !== q && !o.done && Math.abs(v[0] * o.v[0] + v[1] * o.v[1]) > 0.8) {
          o.done = true;
          ends.push({ p, rail: true });
        }
      });
  for (let i = 0; i < lines.length; i++) {
    const q = lines[i],
      p = q.p;
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (const v of p) {
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    for (const { p: e, rail } of ends) {
      if (
        rail !== q.rail ||
        e.x < x0 - 1 ||
        e.x > x1 + 1 ||
        e.y < y0 - 1 ||
        e.y > y1 + 1 ||
        [p[0], p[p.length - 1]].some((v) => Math.hypot(v.x - e.x, v.y - e.y) < 2)
      )
        continue;
      let at = 0;
      for (let k = 1; k < p.length && !at; k++) {
        const a = p[k - 1],
          b = p[k],
          dx = b.x - a.x,
          dy = b.y - a.y,
          t = along(a.x, a.y, dx, dy, e.x, e.y);
        if (Math.hypot(a.x + dx * t - e.x, a.y + dy * t - e.y) < 0.8) at = k;
      }
      if (at) {
        lines.push({ ...q, p: [e, ...p.slice(at)], cut0: false });
        lines[i] = { ...q, p: [...p.slice(0, at), e], cut1: false };
        i--;
        break;
      }
    }
  }
  for (const { c, P, rail, ...q } of lines) {
    let len = 0;
    for (let k = 1; k < q.p.length; k++) len += Math.hypot(q.p[k].x - q.p[k - 1].x, q.p[k].y - q.p[k - 1].y) * unit;
    if (len < 0.3) continue;
    const a = node(q.p[0], q.cut0),
      b = node(q.p[q.p.length - 1], q.cut1),
      e = {
        ...q,
        a,
        b,
        len,
        c,
        w: LANE[c] * (P.ramp ? 0.65 : 1),
        rail,
        layer: Math.max(1, Math.min(4, P.layer ?? 1)),
        P,
      } as Deck;
    if (q.cut0) a.low = Math.min(a.low ?? 1e9, short(q.p[0], e));
    if (q.cut1) b.low = Math.min(b.low ?? 1e9, short(q.p[q.p.length - 1], e));
    if (e.fame)
      for (const [n, p] of [
        [a, q.p[0]],
        [b, q.p[q.p.length - 1]],
      ] as const) {
        const r = real(e, p.x, p.y);
        if (r) {
          n.real = Math.max(R + r.h, n.g + 0.3);
          n.last = r.rest < 90;
        }
      }
    a.links.push([b, len]);
    b.links.push([a, len]);
    for (const n of [a, b]) n.tall = Math.max(n.tall, 6.5 + (e.layer - 1) * 5);
    parts.push(e);
  }
  for (const [p, v] of ties) {
    const a = nodes.get(`${Math.round(p.x)},${Math.round(p.y)}`),
      b = nodes.get(`${Math.round(v.x)},${Math.round(v.y)}`);
    if (!a || !b || a === b || !b.links.length) continue;
    a.links.push([b, 2]);
    b.links.push([a, 2]);
  }
  for (const e of parts)
    if (e.rail && !e.fame && beside)
      for (const [n, p, cut] of [
        [e.a, e.p[0], e.cut0],
        [e.b, e.p[e.p.length - 1], e.cut1],
      ] as const)
        if (cut && !n.far) {
          n.far = over(p) ?? { d: 1e9, h: 0, tall: 0 };
          n.tall = Math.max(n.tall, n.far.tall);
        }
  // Where a bridge climbs to a higher level, the bridge before it already begins to climb.
  for (let i = 0; i < 12; i++)
    for (const n of nodes.values())
      if (!n.cut) for (const [o, l] of n.links) n.tall = Math.max(n.tall, o.tall - l * 0.05);
  for (const n of nodes.values()) {
    n.fixed = n.cut || n.links.length < 2;
    n.h = n.g + (n.cut ? Math.min(n.tall, n.low ?? 1e9) : 0);
    n.d = n.fixed ? 0 : 1e9;
    if (n.real) {
      n.fixed = true;
      n.h = n.real;
      n.d = 0;
      n.sink = n.last && !n.cut && n.links.length < 2 && n.h - n.g < 25 ? Math.max(0, n.h - n.g - 0.3) : 0;
    }
  } // where a famous bridge ends, its road comes down to the ground
  for (const n of nodes.values())
    if (n.far) {
      if (n.real) {
        n.far = null;
        continue;
      }
      const up = Math.min(n.tall, n.low ?? 1e9);
      n.h = n.far.h || n.g;
      n.d = n.far.d < 1e8 ? n.far.d : up < n.tall ? up * 20 : 1e9;
    }
  for (let i = 0; i < 80; i++)
    for (const n of nodes.values()) {
      if (n.far) continue;
      for (const [o, l] of n.links) n.d = Math.min(n.d, o.d + l);
      if (n.fixed) continue;
      let s = 0,
        w = 0;
      for (const [o, l] of n.links) {
        s += o.h / l;
        w += 1 / l;
      }
      n.h = s / w;
    }
  for (const e of parts) {
    const n = Math.max(2, Math.ceil(e.len / 8)),
      pts: DeckPoint[] = [];
    let k = 1,
      run = 0;
    for (let i = 0; i <= n; i++) {
      const s = (e.len * i) / n;
      while (k < e.p.length - 1) {
        const stretch = Math.hypot(e.p[k].x - e.p[k - 1].x, e.p[k].y - e.p[k - 1].y) * unit;
        if (!(run + stretch < s)) break;
        run += stretch;
        k++;
      }
      const a = e.p[k - 1],
        b = e.p[k];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const f = Math.min(1, Math.max(0, (s - run) / (l * unit))),
        x = a.x + (b.x - a.x) * f,
        y = a.y + (b.y - a.y) * f,
        g = ground(x, y).r;
      const d = Math.min(e.a.d + s, e.b.d + e.len - s),
        mix = (v: number, w: number) => v + ((w - v) * s) / e.len;
      pts.push({
        x,
        y,
        g,
        d,
        h:
          Math.max(
            mix(e.a.h, e.b.h) +
              Math.max(0, Math.min(mix(e.a.tall - e.a.h + e.a.g, e.b.tall - e.b.h + e.b.g), d * 0.05)),
            g + Math.min(0.35, d * 0.1),
          ) + 0.06,
        dx: (b.x - a.x) / l,
        dy: (b.y - a.y) / l,
      });
      if (e.fame) {
        const r = real(e, x, y),
          q = pts[i];
        const sink = (n: Joint, v: number) =>
          n.sink !== undefined && n.sink > 0.3
            ? n.sink * Math.max(0, 1 - v / Math.min(e.len, Math.max(40, n.sink * 8)))
            : 0;
        if (r) {
          q.h = Math.max(R + r.h - sink(e.a, s) - sink(e.b, e.len - s), g + 0.3) + 0.06;
          q.free = r.free;
        }
      }
    }
    const half = e.w / 2 / unit,
      road = e.c === 'path' ? WALK : e.c === 'rail' || e.c === 'transit' ? SOLID : ROAD,
      col = (c: number[]) => [...c, 0.2],
      at = (p: DeckPoint | (Point2 & { dx: number; dy: number }), side: number, w = half) =>
        tileDir(tx, ty, p.x - p.dy * side * w, p.y + p.dx * side * w),
      quad = (B: Bucket, A: [number[], number][], nn: number[], c: number[]) => {
        const v = A.map(([d, r]) => put(B, d, r, nn, c, -1, -1));
        tri(B, v[0], v[1], v[2]);
        tri(B, v[0], v[2], v[3]);
      };
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1],
        q = pts[i],
        B = bucket(p.x, p.y),
        up = tileDir(tx, ty, p.x, p.y),
        m = Math.hypot(up[0], up[2]),
        E = [-up[2] / m, 0, up[0] / m],
        N2 = [(-up[1] * up[0]) / m, m, (-up[1] * up[2]) / m],
        side = (s: number) => [0, 1, 2].map((j) => (E[j] * -p.dy - N2[j] * p.dx) * s);
      quad(
        B,
        [
          [at(p, 1), p.h],
          [at(p, -1), p.h],
          [at(q, -1), q.h],
          [at(q, 1), q.h],
        ],
        up,
        col(road),
      );
      const thick = 1.1;
      if (p.h - p.g > 1 || q.h - q.g > 1)
        quad(
          B,
          [
            [at(p, 1), p.h - thick],
            [at(p, -1), p.h - thick],
            [at(q, -1), q.h - thick],
            [at(q, 1), q.h - thick],
          ],
          up.map((v) => -v),
          col(SOLID),
        );
      const track = e.c === 'rail' || e.c === 'transit',
        open = (s: number) =>
          track &&
          [1.8, 2.6, 3.4].some((w) =>
            [p, q].some((v) => onPlatform(slabs, v.x - (v.dy * s * w) / unit, v.y + (v.dx * s * w) / unit)),
          );
      if (track) tracks.push(p.x, p.y, q.x, q.y, p.h, q.h); // no side wall where a platform is
      for (const s of [1, -1]) {
        if (open(s)) {
          quad(
            B,
            [
              [at(p, s), p.h - thick],
              [at(p, s), p.h],
              [at(q, s), q.h],
              [at(q, s), q.h - thick],
            ],
            side(s),
            col(SOLID),
          );
          continue;
        }
        quad(
          B,
          [
            [at(p, s), p.h - thick],
            [at(p, s), p.h + 0.9],
            [at(q, s), q.h + 0.9],
            [at(q, s), q.h - thick],
          ],
          side(s),
          col(SOLID),
        );
        quad(
          B,
          [
            [at(p, s, half - 0.25 / unit), p.h],
            [at(p, s, half - 0.25 / unit), p.h + 0.9],
            [at(q, s, half - 0.25 / unit), q.h + 0.9],
            [at(q, s, half - 0.25 / unit), q.h],
          ],
          side(-s),
          col(SOLID),
        );
      }
      if (e.w >= 9 && road === ROAD) {
        const f = {
            x: p.x + (q.x - p.x) * 0.4,
            y: p.y + (q.y - p.y) * 0.4,
            dx: p.dx,
            dy: p.dy,
            h: p.h + (q.h - p.h) * 0.4,
          },
          w = 0.11 / unit;
        quad(
          B,
          [
            [at(p, 1, w), p.h + 0.05],
            [at(p, -1, w), p.h + 0.05],
            [at(f, -1, w), f.h + 0.05],
            [at(f, 1, w), f.h + 0.05],
          ],
          up,
          col(LINE),
        );
      }
      if (e.c === 'rail' || e.c === 'transit') {
        // tracks: the shader draws the sleepers
        const n = Math.max(1, Math.round((Math.hypot(q.x - p.x, q.y - p.y) * unit) / 0.65)),
          c = 1.25 / unit,
          corners: [number[], number, number][] = [
            [at(p, 1, c), p.h, 0],
            [at(p, -1, c), p.h, 0],
            [at(q, -1, c), q.h, n],
            [at(q, 1, c), q.h, n],
          ],
          v = corners.map(([d, r, k]) => put(B, d, r + 0.04, up, [0.3, 0.28, 0.26, 0.2], -2, k));
        tri(B, v[0], v[1], v[2]);
        tri(B, v[0], v[2], v[3]);
        for (const z of [-0.75, 0.75])
          quad(
            B,
            [
              [at(p, 1, (z + 0.05) / unit), p.h + 0.16],
              [at(p, 1, (z - 0.05) / unit), p.h + 0.16],
              [at(q, 1, (z - 0.05) / unit), q.h + 0.16],
              [at(q, 1, (z + 0.05) / unit), q.h + 0.16],
            ],
            up,
            col([0.66, 0.64, 0.61]),
          );
      }
      if (i % 5 === 0 && !p.free && p.h - p.g > 3.5 && e.w > 4) {
        const w = 0.8 / unit,
          c = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ].map(([a, b]) => tileDir(tx, ty, p.x + a * w, p.y + b * w));
        for (let j = 0; j < 4; j++) {
          const a = c[j],
            b = c[(j + 1) % 4];
          quad(
            B,
            [
              [a, p.g - 2],
              [b, p.g - 2],
              [b, p.h - 1],
              [a, p.h - 1],
            ],
            [E.map((v) => v * -1), N2, E, N2.map((v) => -v)][(j + 1) % 4],
            col(SOLID),
          );
        }
      }
      out.push(p.x, p.y, q.x, q.y, p.h, q.h, half);
    }
  }
  return new Float64Array(out);
}

// ---------- trees ----------
const CELL2 = 512;
let sheet: ReturnType<typeof paper> | undefined;
/** Trees where the map says there is a forest or a city park, kept off roads, buildings and water. The map's own layer of parks is not used: it holds whole protected areas, and those can be bare. */
function trees(layers: Layers, t: Terrain, tx: number, ty: number, unit: number, mapped: boolean) {
  sheet ??= paper(CELL2, CELL2);
  const g = must(sheet, 'a canvas'),
    s = CELL2 / EXT;
  g.setTransform(1, 0, 0, 1, 0, 0);
  Object.assign(g, { globalCompositeOperation: 'source-over' });
  g.fillStyle = '#000';
  g.fillRect(0, 0, CELL2, CELL2);
  g.setTransform(s, 0, 0, s, 0, 0);
  const each = (n: string, fn: (p: MapProps, type: number) => unknown) => {
    const l = layers[n];
    for (let i = 0; l && i < l.length; i++) {
      const f = l.feature(i);
      if (f.type > 1 && fn(f.properties, f.type) !== false) {
        g.beginPath();
        for (const r of f.loadGeometry())
          for (const [k, p] of r.entries()) {
            if (k) g.lineTo(p.x, p.y);
            else g.moveTo(p.x, p.y);
          }
        if (f.type === 3) g.fill('evenodd');
        else g.stroke();
      }
    }
  };
  each('landcover', (p, k) => {
    if (k !== 3) return false;
    if (p.class === 'wood') g.fillStyle = '#f00';
    else if (p.class === 'grass' && /park|garden|village_green/.test(String(p.subclass))) g.fillStyle = '#080';
    else if (['sand', 'ice', 'rock', 'farmland'].includes(String(p.class))) g.fillStyle = '#000';
    else return false;
  });
  g.fillStyle = g.strokeStyle = '#000';
  each('water', (_p, k) => k === 3);
  each('building', () => true);
  g.lineCap = 'round';
  each('transportation', (p, k) => {
    if (p.brunnel === 'tunnel') return false;
    if (k === 2) g.lineWidth = ((LANE[p.class ?? ''] ?? 4) + 3) / unit;
  });
  const px = g.getImageData(0, 0, CELL2, CELL2).data,
    cell = EXT / CELL2,
    m2 = (cell * unit) ** 2;
  let wish = 0,
    any = false;
  for (let i = 0; i < px.length; i += 4) wish += px[i] > 128 ? m2 / 110 : px[i + 1] > 60 ? m2 / 620 : 0;
  const k = Math.min(1, 9000 / Math.max(1, wish)),
    groves = new Map<number, GroveBuild>(),
    lat = Math.abs(Math.asin(tileDir(tx, ty, EXT / 2, EXT / 2)[1])) / RAD;
  for (let j = 0; j < CELL2; j++)
    for (let i = 0; i < CELL2; i++) {
      const o = (j * CELL2 + i) * 4,
        wood = px[o] > 128;
      if (!wood && px[o + 1] <= 60) continue;
      any = true;
      if (!wood && mapped) continue; // parks here have their real trees
      const a = tx * 512 + i,
        b = ty * 512 + j;
      if (hash(a, b) > (m2 / (wood ? 110 : 620)) * k) continue;
      const x = (i + hash(a, b + 0.5)) * cell,
        y = (j + hash(a + 0.5, b)) * cell,
        d = tileDir(tx, ty, x, y),
        q = t.ground(...d),
        h = q.r - 6371000;
      if (q.liquid || h > 4300 - lat * 32) continue;
      const u = hash(a + 0.3, b + 0.7),
        kind =
          lat < 26 && h < 700 && u < 0.35 ? 'palm' : lat > 54 || h > 1500 || (lat > 34 && u < 0.28) ? 'pine' : 'round',
        c = Math.floor(i / 64) * 8 + Math.floor(j / 64);
      let G = groves.get(c);
      if (!G) {
        G = { C: d.map((v) => v * q.r), kinds: {}, solids: [] };
        groves.set(c, G);
      }
      const z = 1 + hash(a + 0.9, b + 0.1) * 1.4,
        z2 = z * (0.85 + u * 0.4),
        yaw = u * 40,
        { E, F } = tangents(d),
        cs = Math.cos(yaw),
        sn = Math.sin(yaw),
        C = G.C,
        X = d.map((v, n) => v * q.r - C[n]);
      G.kinds[kind] ??= [];
      G.kinds[kind].push(
        ...E.map((v, n) => (v * cs + F[n] * sn) * z),
        0,
        ...d.map((v) => v * z2),
        0,
        ...F.map((v, n) => (v * cs - E[n] * sn) * z),
        0,
        ...X,
        1,
      );
      G.solids.push(...X, z * 0.45);
    }
  return {
    any,
    groves: [...groves.values()].map((G): GroveData => {
      const kinds: GroveData['kinds'] = {};
      for (const n of Object.keys(G.kinds) as PlantKind[]) kinds[n] = new Float32Array(G.kinds[n] ?? []);
      const a = [0, 0, 0];
      let r = 0;
      const S = G.solids,
        m = S.length / 4;
      for (let i = 0; i < S.length; i += 4) for (let j = 0; j < 3; j++) a[j] += S[i + j] / m;
      for (let i = 0; i < S.length; i += 4) r = Math.max(r, Math.hypot(S[i] - a[0], S[i + 1] - a[1], S[i + 2] - a[2]));
      return Object.assign(G, { kinds, mid: a, rad: r + 6 });
    }),
  };
}
