// Railway stations: which buildings are halls that trains run into, the pillars that carry them, and the real platforms. Runs in a worker.
import earcut from 'earcut';
import { EXT, tileDir, viaducts } from '../world/tile.js';

const C = 128, HIGH = 0.55; // metres: the usual height of platforms in Europe. The map does not say how high each one is.
const inRing = (r, x, y) => { let hit = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].y > y !== r[j].y > y && x < (r[j].x - r[i].x) * (y - r[i].y) / (r[j].y - r[i].y) + r[i].x) hit = !hit; return hit; };
const span = (r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of r) { a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); } return [a, b, c, d]; };
const size = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].x * r[i].y - r[i].x * r[j].y; return Math.abs(a / 2); };
/** The part of a ring inside a box. */
function cut(r, box) {
  for (const [k, v, s] of [['x', box[0], 1], ['x', box[2], -1], ['y', box[1], 1], ['y', box[3], -1]]) { const out = []; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i], da = (a[k] - v) * s, db = (b[k] - v) * s; if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); } if (db >= 0) out.push(b); } r = out; if (r.length < 3) return r; } return r;
}

/** Knows where the tracks above ground are. */
export function stationFinder(layers, unit) {
  const L = layers.transportation, grid = new Map(), raised = viaducts(L, unit);
  for (let i = 0; L && i < L.length; i++) { const f = L.feature(i), P = f.properties; if (f.type !== 2 || P.class !== 'rail' && P.class !== 'transit' || P.subclass === 'tram' || P.brunnel === 'tunnel' || P.layer < 0) continue;
    for (const l of f.loadGeometry()) for (let k = 1, high = P.brunnel === 'bridge' || raised(l); k < l.length; k++) { const a = l[k - 1], b = l[k], m = Math.hypot(b.x - a.x, b.y - a.y) * unit, n = Math.max(1, Math.ceil(m / 3)); for (let q = 0; q < n; q++) { const x = a.x + (b.x - a.x) * (q + 0.5) / n, y = a.y + (b.y - a.y) * (q + 0.5) / n, c = Math.floor(x / C) * 1000 + Math.floor(y / C), s = [x, y, m / n, high]; if (grid.has(c)) grid.get(c).push(s); else grid.set(c, [s]); } } }
  const inBox = function* ([a, b, c, d]) { for (let i = Math.floor(a / C); i <= Math.floor(c / C); i++) for (let j = Math.floor(b / C); j <= Math.floor(d / C); j++) yield* grid.get(i * 1000 + j) ?? []; };
  const near = (x, y, m, bridge) => { const w = m / unit; for (const s of inBox([x - w, y - w, x + w, y + w])) if (s[3] === bridge && Math.hypot(s[0] - x, s[1] - y) < w) return true; return false; };
  /** Height in metres where the walls of this building begin, because trains run under it. 0 for all other buildings. */
  const hall = (ring) => { if (!grid.size) return 0; let low = 0, high = 0; for (const s of inBox(span(ring))) if (inRing(ring, s[0], s[1])) { if (s[3]) high += s[2]; else low += s[2]; } if ((low + high) * 9 < size(ring) * unit * unit * 0.3) return 0; return low >= high ? 5.8 : -1; }; // -1: the tracks run over a bridge here
  /** A few spots on the tracks inside a building. */
  const under = (ring) => { const l = []; for (const s of inBox(span(ring))) if (inRing(ring, s[0], s[1])) l.push(s); const k = Math.max(1, Math.floor(l.length / 16)); return l.filter((s, i) => i % k === 0); };
  return { near, hall, under, any: grid.size > 0 };
}

/** Pillars under the edge of a hall, two metres in from the wall and never on a track: [x, y]. */
export function pillars(ring, unit, rail) {
  const out = []; let left = 4; for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy), m = l * unit; if (l < 1e-6) continue; let at = left; for (; at < m; at += 12) { const x = p.x + dx * at / m - dy / l * 2 / unit, y = p.y + dy * at / m + dx / l * 2 / unit; if (x >= 0 && y >= 0 && x < EXT && y < EXT && inRing(ring, x, y) && !rail.near(x, y, 2.3, false) && !rail.near(x, y, 2.3, true) && !out.some((o) => Math.hypot(o[0] - x, o[1] - y) * unit < 5)) out.push([x, y]); } left = at - m; } return out;
}

/** Height of the railway bridges around a spot, as a radius: the closest track counts most. `S` holds [ax, ay, bx, by, height a, height b] for each piece. */
export function deckHeight(S, x, y, unit) {
  let sum = 0, all = 0; for (let i = 0; i < S.length; i += 6) { const ax = S[i], ay = S[i + 1], dx = S[i + 2] - ax, dy = S[i + 3] - ay, k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), e = Math.hypot(ax + dx * k - x, ay + dy * k - y) * unit; if (e > 45) continue; const w = 1 / (e * e + 0.5) ** 2; sum += w; all += w * (S[i + 4] + (S[i + 5] - S[i + 4]) * k); } return sum ? all / sum : 0;
}
/** Gives the platforms up on bridges the pieces of track they belong to. The ones without any are dropped. */
export function lift(list, tracks, unit) {
  const m = 40 / unit; return list.filter((s) => { if (!s.high) return true; const l = []; for (let i = 0; i < tracks.length; i += 6) if (Math.min(tracks[i], tracks[i + 2]) < s.box[2] + m && Math.max(tracks[i], tracks[i + 2]) > s.box[0] - m && Math.min(tracks[i + 1], tracks[i + 3]) < s.box[3] + m && Math.max(tracks[i + 1], tracks[i + 3]) > s.box[1] - m) l.push(...tracks.slice(i, i + 6)); s.S = new Float64Array(l); return s.ring.every((p) => deckHeight(s.S, p.x, p.y, unit)); });
}
/** Some platforms are only a line on the map. This makes them 3 m wide, or 1.5 m where a track is close on one side. Closed lines are outlines already. */
function widen(l, unit, rail) {
  const a = l[0], z = l[l.length - 1]; if (l.length > 3 && a.x === z.x && a.y === z.y) { let s = 0; for (let i = 0, j = l.length - 1; i < l.length; j = i++) s += l[j].x * l[i].y - l[i].x * l[j].y; return s > 0 ? l : [...l].reverse(); }
  const w = 1.5 / unit, N = l.map((p, i) => { const q = l[Math.max(0, i - 1)], r = l[Math.min(l.length - 1, i + 1)], m = Math.hypot(r.x - q.x, r.y - q.y) || 1; return [-(r.y - q.y) / m * w, (r.x - q.x) / m * w]; }), free = (s) => (l.some((p, i) => [false, true].some((up) => rail.near(p.x + N[i][0] * s, p.y + N[i][1] * s, 1.5, up))) ? 0 : s), side = (s) => l.map((p, i) => ({ x: p.x + N[i][0] * s, y: p.y + N[i][1] * s })), L = free(1), R = free(-1);
  if (L === R) return null; const r = [...side(R), ...side(L).reverse()]; r.push(r[0]); return r;
}
/** The outlines of the real platforms beside tracks, on the ground and on bridges. */
export function platforms(layers, unit, rail) {
  const L = layers.transportation, out = []; if (!L || !rail.any) return out;
  for (const type of [3, 2]) for (let i = 0; i < L.length; i++) {
    const f = L.feature(i), P = f.properties; if (f.type !== type || P.subclass !== 'platform' || P.brunnel || P.layer < 0 || P.level < 0) continue;
    for (const g of f.loadGeometry()) {
      const c = g[g.length >> 1], raw = type === 3 ? g : g.length > 1 && !onPlatform(out, c.x, c.y) ? widen(g, unit, rail) : null; if (!raw) continue; let ring = raw.slice(0, -1); if (ring.length < 3) continue; let a = 0; for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) a += ring[j].x * ring[k].y - ring[k].x * ring[j].y; if (a <= 0) continue; ring = cut(ring, [0, 0, EXT, EXT]); if (ring.length < 3 || size(ring) * unit * unit < 15) continue;
      const E = []; for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * unit / 8)); if (p.x === q.x && (p.x === 0 || p.x === EXT) || p.y === q.y && (p.y === 0 || p.y === EXT)) continue; for (let j = 0; j < n; j++) { const x = p.x + (q.x - p.x) * j / n, y = p.y + (q.y - p.y) * j / n, X = p.x + (q.x - p.x) * (j + 1) / n, Y = p.y + (q.y - p.y) * (j + 1) / n; E.push({ x, y, X, Y, rail: rail.near((x + X) / 2, (y + Y) / 2, 5, false), up: rail.near((x + X) / 2, (y + Y) / 2, 5, true) }); } }
      const up = E.filter((e) => e.up).length, low = E.filter((e) => e.rail).length; if (!up && !low) continue; out.push({ ring, box: span(ring), E, high: up > low }); } }
  return out;
}
/** Builds them, raised so you step straight into the train. */
export function raise(list, t, tx, ty, unit, bucket, put, tri) {
  const S = 16 / unit, TOP = [0.6, 0.585, 0.56, 0.2], SIDE = [0.47, 0.46, 0.44, 0.2], LINE = [0.93, 0.92, 0.88, 0.2];
  { for (const { ring, box, E, high, S: tracks } of list) { const G = high ? (x, y) => deckHeight(tracks, x, y, unit) : (x, y) => t.ground(...tileDir(tx, ty, x, y)).r;
      for (let x = box[0]; x < box[2]; x += S) for (let y = box[1]; y < box[3]; y += S) { const r = cut(ring, [x, y, x + S, y + S]); if (r.length < 3) continue; const T = earcut(r.flatMap((p) => [p.x, p.y])), b = bucket(x, y), o = r.map((p) => { const d = tileDir(tx, ty, p.x, p.y); return put(b, d, G(p.x, p.y) + HIGH, d, TOP, -1, -1); }); for (let k = 0; k < T.length; k += 3) tri(b, o[T[k]], o[T[k + 1]], o[T[k + 2]]); if (high) { const u = r.map((p) => { const d = tileDir(tx, ty, p.x, p.y); return put(b, d, G(p.x, p.y) - 0.6, d.map((v) => -v), SIDE, -1, -1); }); for (let k = 0; k < T.length; k += 3) tri(b, u[T[k]], u[T[k + 1]], u[T[k + 2]]); } }
      for (const e of E) {
        const l = Math.hypot(e.X - e.x, e.Y - e.y); if (l < 1e-6) continue; const nx = (e.Y - e.y) / l, ny = -(e.X - e.x) / l, up = tileDir(tx, ty, e.x, e.y), m = Math.hypot(up[0], up[2]), n = [-up[2] / m * nx + up[1] * up[0] / m * ny, -m * ny, up[0] / m * nx + up[1] * up[2] / m * ny], b = bucket(e.x, e.y), g = G(e.x, e.y), h = G(e.X, e.Y);
        const quad = (v, nn, c) => { const o = v.map(([x, y, r]) => put(b, tileDir(tx, ty, x, y), r, nn, c, -1, -1)); tri(b, o[0], o[1], o[2]); tri(b, o[0], o[2], o[3]); }, at = (w, z) => (z ? [e.X - nx * w / unit, e.Y - ny * w / unit, h + HIGH + 0.04] : [e.x - nx * w / unit, e.y - ny * w / unit, g + HIGH + 0.04]);
        quad([[e.x, e.y, g - 0.6], [e.x, e.y, g + HIGH], [e.X, e.Y, h + HIGH], [e.X, e.Y, h - 0.6]], n, SIDE); if (high ? e.up : e.rail) quad([at(0.7), at(0.85), at(0.85, 1), at(0.7, 1)], up, LINE); // the line to stay behind
        else if (high) for (const [w, s] of [[0, 1], [0.14, -1]]) { const a = at(w), c = at(w, 1), rise = (v, z) => [v[0], v[1], v[2] + z]; quad([a, rise(a, 1.1), rise(c, 1.1), c], n.map((v) => v * s), SIDE); } // a wall along the edge without a track
      }
    }
  }
}
/** Is this building only a roof over a platform? Long, with nearly all of it above platforms. Up on a bridge it has to be narrow too: a wide one is the station below the tracks. */
export function shelter(list, ring, unit) {
  const m2 = size(ring) * unit * unit, b = span(ring); if (!list.length || m2 < 40 || !list.some((s) => s.box[0] < b[2] && s.box[2] > b[0] && s.box[1] < b[3] && s.box[3] > b[1])) return false; let len = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) len += Math.hypot(ring[i].x - ring[j].x, ring[i].y - ring[j].y) * unit; const thin = len * len > m2 * 25; if (!thin && (m2 < 400 || list.some((s) => s.high && s.box[0] < b[2] && s.box[2] > b[0] && s.box[1] < b[3] && s.box[3] > b[1]))) return false;
  let n = 0, on = 0; for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) { const x = b[0] + (b[2] - b[0]) * (i + 0.5) / 30, y = b[1] + (b[3] - b[1]) * (j + 0.5) / 30; if (!inRing(ring, x, y)) continue; n++; if (onPlatform(list, x, y)) on++; } return n > 0 && on > n * 0.55;
}
/** Is this spot on one of these platforms? `list` holds { ring, box }. */
export const onPlatform = (list, x, y) => list.some((s) => x >= s.box[0] && y >= s.box[1] && x <= s.box[2] && y <= s.box[3] && inRing(s.ring, x, y));
export { HIGH };
