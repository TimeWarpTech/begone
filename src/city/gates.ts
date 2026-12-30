// Streets that pass through buildings: where the walls need an opening, and the passage between them. Runs in a worker.
import { viaducts } from '#world/tile.ts';
import { addTo, along, inRing, span } from './geometry.ts';
import type { Layers, MapProps, Point2, Ring } from './types.ts';

type Way = {
  p: Point2[];
  half: number;
  tall: number;
  under: boolean;
  deep: boolean;
  rail: boolean;
  ends?: boolean[];
  near?: Point2[];
};
type Hit = Point2 & { at: number; end?: boolean; n?: number; k?: number; t?: number; wide?: number };
type Crossing = Hit & { n: number; k: number; t: number; wide: number };
export type Cut = [ring: number, edge: number, from: number, to: number];
export type Gate = { path: (Point2 & { end?: boolean })[]; half: number; tall: number; cuts: Cut[] };
const HALF: Record<string, number> = {
    motorway: 6,
    trunk: 5.5,
    primary: 5.5,
    secondary: 5,
    tertiary: 4.3,
    minor: 3.3,
    busway: 3.3,
    service: 2.6,
    path: 1.6,
    rail: 2.1,
    transit: 2.1,
  },
  C = 128;

/** Every road and passage that may go through a wall. `unit` is metres per map unit. */
export function wayFinder(layers: Layers, unit: number): (rings: Ring[]) => Gate[] {
  const L = layers.transportation,
    ways: Way[] = [],
    grid = new Map<number, Set<Way>>(),
    open = new Set<string>(),
    dug: Way[] = [],
    raised = viaducts(L, unit);
  if (!L) return () => [];
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i),
      P: MapProps = f.properties,
      half = HALF[P.class ?? ''];
    if (!half || f.type !== 2 || P.brunnel === 'bridge') continue;
    const under = P.brunnel === 'tunnel',
      rail = P.class === 'rail' || P.class === 'transit';
    if (rail && (under || (P.layer ?? 0) < 0)) continue;
    const deep = under && (P.layer ?? 0) < 0;
    if (P.class === 'path' && (!under || deep || P.level !== undefined || P.indoor)) continue;
    for (const l of f.loadGeometry()) {
      if (rail && raised(l)) continue;
      if (!deep) {
        open.add(`${l[0].x},${l[0].y}`);
        open.add(`${l[l.length - 1].x},${l[l.length - 1].y}`);
      }
      const w = {
        p: l.map((q) => ({ x: q.x, y: q.y })),
        half: half * (P.ramp ? 0.65 : 1) + 0.3,
        tall: P.class === 'path' ? 3.2 : rail ? 5.4 : 4.7,
        under,
        deep,
        rail,
      };
      if (deep) dug.push(w);
      ways.push(w);
    }
  }
  // A deep tunnel only meets walls close to its mouth.
  const mouths = dug.flatMap((w) => [w.p[0], w.p[w.p.length - 1]]).filter((q) => open.has(`${q.x},${q.y}`)),
    start = new Set(mouths.map((q) => `${q.x},${q.y}`));
  for (const w of ways) {
    if (!w.deep) w.ends = [w.p[0], w.p[w.p.length - 1]].map((q) => w.rail || start.has(`${q.x},${q.y}`)); // tracks may simply end inside. Otherwise: does a deep tunnel begin where this road ends?
    if (w.under)
      for (const [i, j] of [
        [0, 1],
        [w.p.length - 1, w.p.length - 2],
      ]) {
        const a = w.p[i],
          b = w.p[j],
          l = Math.hypot(a.x - b.x, a.y - b.y) || 1,
          k = 1.3 / unit / l;
        w.p[i] = { x: a.x + (a.x - b.x) * k, y: a.y + (a.y - b.y) * k };
      } // passages are drawn from wall to wall: reach a little further
    if (w.deep) w.near = mouths;
    for (let i = 1; i < w.p.length; i++) {
      const a = w.p[i - 1],
        b = w.p[i],
        n = Math.max(1, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) / C) * 2));
      for (let q = 0; q <= n; q++) {
        const x = Math.floor((a.x + ((b.x - a.x) * q) / n) / C),
          y = Math.floor((a.y + ((b.y - a.y) * q) / n) / C),
          k = x * 1000 + y;
        let at = grid.get(k);
        if (!at) {
          at = new Set();
          grid.set(k, at);
        }
        at.add(w);
      }
    }
  }
  /** The passages through one building: `cuts` are openings [ring, edge, from, to], `path` is the middle line. */
  return (rings: Ring[]) => {
    const [x0, y0, x1, y1] = span(rings[0]);
    const set = new Set<Way>();
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++)
      for (let j = Math.floor(y0 / C); j <= Math.floor(y1 / C); j++)
        for (const w of grid.get(i * 1000 + j) ?? []) set.add(w);
    const out: Gate[] = [];
    for (const w of set) {
      const hits: Hit[] = [];
      for (let i = 1; i < w.p.length; i++) {
        const a = w.p[i - 1],
          b = w.p[i],
          dx = b.x - a.x,
          dy = b.y - a.y;
        if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1)
          continue;
        rings.forEach((r, n) => {
          for (let k = 0; k < r.length; k++) {
            const p = r[k],
              q = r[(k + 1) % r.length],
              ex = q.x - p.x,
              ey = q.y - p.y,
              D = dx * ey - dy * ex;
            if (Math.abs(D) < 1e-9) continue;
            const s = ((p.x - a.x) * ey - (p.y - a.y) * ex) / D,
              t = ((p.x - a.x) * dy - (p.y - a.y) * dx) / D;
            if (s < 0 || s >= 1 || t < 0 || t >= 1) continue;
            const L = Math.hypot(ex, ey),
              sin = Math.abs(D) / (L * Math.hypot(dx, dy));
            hits.push({
              at: i - 1 + s,
              x: a.x + dx * s,
              y: a.y + dy * s,
              n,
              k,
              t,
              wide: w.half / unit / Math.max(0.35, sin) / L,
            });
          }
        });
      }
      if (!hits.length || (hits.length < 2 && !w.ends?.some(Boolean))) continue;
      hits.sort((a, b) => a.at - b.at);
      let inside = false;
      const s = w.p[0];
      for (const r of rings) if (inRing(r, s.x, s.y)) inside = !inside;
      // The tunnel may begin inside the building: then the road only goes in, and stops at the mouth.
      if (inside && w.ends?.[0]) {
        hits.unshift({ at: 0, x: s.x, y: s.y, end: true });
        inside = false;
      }
      const e = w.p[w.p.length - 1];
      if ((hits.length - (inside ? 1 : 0)) % 2 && w.ends?.[1])
        hits.push({ at: w.p.length - 1, x: e.x, y: e.y, end: true });
      for (let i = inside ? 1 : 0; i + 1 < hits.length; i += 2) {
        const a = hits[i],
          b = hits[i + 1],
          path: (Point2 & { end?: boolean })[] = [a];
        for (let k = Math.floor(a.at) + 1; k <= Math.floor(b.at); k++) if (k > a.at && k < b.at) path.push(w.p[k]);
        path.push(b);
        let len = 0;
        for (let k = 1; k < path.length; k++)
          len += Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y) * unit;
        if (len > (w.rail ? 600 : 160) || len < 0.5) continue;
        if (w.deep && !w.near?.some((m) => Math.hypot(m.x - (a.x + b.x) / 2, m.y - (a.y + b.y) / 2) * unit < 45))
          continue;
        out.push({
          path,
          half: w.half / unit,
          tall: w.tall,
          cuts: [a, b]
            .filter((h): h is Crossing => !h.end)
            .map((h): Cut => [h.n, h.k, Math.max(0, h.t - h.wide), Math.min(1, h.t + h.wide)]),
        });
      }
    }
    return out;
  };
}
/** Finds which passage a spot is in. `gates` holds [ax, ay, bx, by, half width, top] for each piece. */
export function gateGrid(gates: Float64Array) {
  const g = new Map<number, number[]>();
  for (let i = 0; i < gates.length; i += 6) {
    const [a, b, c, d, w] = gates.subarray(i, i + 5),
      m = w * 2;
    for (let x = Math.floor((Math.min(a, c) - m) / C); x <= Math.floor((Math.max(a, c) + m) / C); x++)
      for (let y = Math.floor((Math.min(b, d) - m) / C); y <= Math.floor((Math.max(b, d) + m) / C); y++) {
        const k = x * 1000 + y;
        addTo(g, k, i);
      }
  }
  return g;
}
/** Is this spot inside another passage of the same building? */
export const crossed = (gates: Gate[], me: Gate, x: number, y: number) =>
  gates.some(
    (g) =>
      g !== me &&
      g.path.some((q, i) => {
        if (!i) return false;
        const p = g.path[i - 1],
          dx = q.x - p.x,
          dy = q.y - p.y,
          t = ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1);
        return t > 0 && t < 1 && Math.hypot(p.x + dx * t - x, p.y + dy * t - y) < g.half * 0.97;
      }),
  );
export type GateHit = { over: number; x: number; y: number; half: number; top: number };
export function gateAt(gates: Float64Array, grid: Map<number, number[]>, x: number, y: number) {
  let best: GateHit | null = null;
  for (const i of grid.get(Math.floor(x / C) * 1000 + Math.floor(y / C)) ?? []) {
    const ax = gates[i],
      ay = gates[i + 1],
      dx = gates[i + 2] - ax,
      dy = gates[i + 3] - ay,
      t = along(ax, ay, dx, dy, x, y),
      ox = ax + dx * t - x,
      oy = ay + dy * t - y,
      over = Math.hypot(ox, oy) - gates[i + 4];
    if (!best || over < best.over) best = { over, x: ox, y: oy, half: gates[i + 4], top: gates[i + 5] };
  }
  return best;
}
