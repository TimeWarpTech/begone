// Railway stations: which buildings are halls that trains run into, the pillars that carry them, and the real platforms. Runs in a worker.
import earcut from 'earcut';
import { EXT, tileDir } from './tile.js';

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
  const L = layers.transportation, grid = new Map();
  for (let i = 0; L && i < L.length; i++) { const f = L.feature(i), P = f.properties; if (f.type !== 2 || P.class !== 'rail' && P.class !== 'transit' || P.subclass === 'tram' || P.brunnel === 'tunnel' || P.layer < 0) continue;
    for (const l of f.loadGeometry()) for (let k = 1; k < l.length; k++) { const a = l[k - 1], b = l[k], m = Math.hypot(b.x - a.x, b.y - a.y) * unit, n = Math.max(1, Math.ceil(m / 3)); for (let q = 0; q < n; q++) { const x = a.x + (b.x - a.x) * (q + 0.5) / n, y = a.y + (b.y - a.y) * (q + 0.5) / n, c = Math.floor(x / C) * 1000 + Math.floor(y / C), s = [x, y, m / n, P.brunnel === 'bridge']; if (grid.has(c)) grid.get(c).push(s); else grid.set(c, [s]); } } }
  const inBox = function* ([a, b, c, d]) { for (let i = Math.floor(a / C); i <= Math.floor(c / C); i++) for (let j = Math.floor(b / C); j <= Math.floor(d / C); j++) yield* grid.get(i * 1000 + j) ?? []; };
  const near = (x, y, m, bridge) => { const w = m / unit; for (const s of inBox([x - w, y - w, x + w, y + w])) if (s[3] === bridge && Math.hypot(s[0] - x, s[1] - y) < w) return true; return false; };
  /** Height in metres where the walls of this building begin, because trains run under it. 0 for all other buildings. */
  const hall = (ring, h) => { if (!grid.size) return 0; let low = 0, high = 0; for (const s of inBox(span(ring))) if (inRing(ring, s[0], s[1])) { if (s[3]) high += s[2]; else low += s[2]; } if ((low + high) * 9 < size(ring) * unit * unit * 0.3) return 0; return low >= high ? 5.8 : h > 14 ? 12.5 : 0; }; // houses under a railway bridge stay as they are
  /** A few spots on the tracks inside a building. */
  const under = (ring) => { const l = []; for (const s of inBox(span(ring))) if (inRing(ring, s[0], s[1])) l.push(s); const k = Math.max(1, Math.floor(l.length / 16)); return l.filter((s, i) => i % k === 0); };
  return { near, hall, under, any: grid.size > 0 };
}

/** Pillars under the edge of a hall, two metres in from the wall and never on a track: [x, y]. */
export function pillars(ring, unit, rail) {
  const out = []; let left = 4; for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy), m = l * unit; if (l < 1e-6) continue; let at = left; for (; at < m; at += 12) { const x = p.x + dx * at / m - dy / l * 2 / unit, y = p.y + dy * at / m + dx / l * 2 / unit; if (x >= 0 && y >= 0 && x < EXT && y < EXT && inRing(ring, x, y) && !rail.near(x, y, 2.3, false) && !rail.near(x, y, 2.3, true) && !out.some((o) => Math.hypot(o[0] - x, o[1] - y) * unit < 5)) out.push([x, y]); } left = at - m; } return out;
}

/** The outlines of the real platforms beside tracks on the ground. */
export function platforms(layers, unit, rail) {
  const L = layers.transportation, out = []; if (!L || !rail.any) return out;
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i), P = f.properties; if (f.type !== 3 || P.subclass !== 'platform' || P.brunnel || P.layer < 0 || P.level < 0) continue; // the ones up on a bridge are left out below
    for (const raw of f.loadGeometry()) {
      let ring = raw.slice(0, -1); if (ring.length < 3) continue; let a = 0; for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) a += ring[j].x * ring[k].y - ring[k].x * ring[j].y; if (a <= 0) continue; ring = cut(ring, [0, 0, EXT, EXT]); if (ring.length < 3 || size(ring) * unit * unit < 15) continue;
      const E = []; for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * unit / 8)); if (p.x === q.x && (p.x === 0 || p.x === EXT) || p.y === q.y && (p.y === 0 || p.y === EXT)) continue; for (let j = 0; j < n; j++) { const x = p.x + (q.x - p.x) * j / n, y = p.y + (q.y - p.y) * j / n, X = p.x + (q.x - p.x) * (j + 1) / n, Y = p.y + (q.y - p.y) * (j + 1) / n; E.push({ x, y, X, Y, rail: rail.near((x + X) / 2, (y + Y) / 2, 5, false), up: rail.near((x + X) / 2, (y + Y) / 2, 5, true) }); } }
      if (!E.some((e) => e.rail) || E.filter((e) => e.up).length > E.filter((e) => e.rail).length) continue; out.push({ ring, box: span(ring), E }); } }
  return out;
}
/** Builds them, raised so you step straight into the train. */
export function raise(list, t, tx, ty, unit, bucket, put, tri) {
  const G = (x, y) => t.ground(...tileDir(tx, ty, x, y)).r, S = 16 / unit, TOP = [0.6, 0.585, 0.56, 0.2], SIDE = [0.47, 0.46, 0.44, 0.2], LINE = [0.93, 0.92, 0.88, 0.2];
  { for (const { ring, box, E } of list) {
      for (let x = box[0]; x < box[2]; x += S) for (let y = box[1]; y < box[3]; y += S) { const r = cut(ring, [x, y, x + S, y + S]); if (r.length < 3) continue; const T = earcut(r.flatMap((p) => [p.x, p.y])), b = bucket(x, y), o = r.map((p) => { const d = tileDir(tx, ty, p.x, p.y); return put(b, d, G(p.x, p.y) + HIGH, d, TOP, -1, -1); }); for (let k = 0; k < T.length; k += 3) tri(b, o[T[k]], o[T[k + 1]], o[T[k + 2]]); }
      for (const e of E) {
        const l = Math.hypot(e.X - e.x, e.Y - e.y); if (l < 1e-6) continue; const nx = (e.Y - e.y) / l, ny = -(e.X - e.x) / l, up = tileDir(tx, ty, e.x, e.y), m = Math.hypot(up[0], up[2]), n = [-up[2] / m * nx + up[1] * up[0] / m * ny, -m * ny, up[0] / m * nx + up[1] * up[2] / m * ny], b = bucket(e.x, e.y), g = G(e.x, e.y), h = G(e.X, e.Y);
        const quad = (v, nn, c) => { const o = v.map(([x, y, r]) => put(b, tileDir(tx, ty, x, y), r, nn, c, -1, -1)); tri(b, o[0], o[1], o[2]); tri(b, o[0], o[2], o[3]); }, at = (w, z) => (z ? [e.X - nx * w / unit, e.Y - ny * w / unit, h + HIGH + 0.04] : [e.x - nx * w / unit, e.y - ny * w / unit, g + HIGH + 0.04]);
        quad([[e.x, e.y, g - 0.6], [e.x, e.y, g + HIGH], [e.X, e.Y, h + HIGH], [e.X, e.Y, h - 0.6]], n, SIDE); if (e.rail) quad([at(0.7), at(0.85), at(0.85, 1), at(0.7, 1)], up, LINE); // the line to stay behind
      }
    }
  }
}
/** Is this building only a roof over a platform? Long, with nearly all of it above platforms. */
export function shelter(list, ring, unit) {
  const m2 = size(ring) * unit * unit, b = span(ring); if (!list.length || m2 < 40 || !list.some((s) => s.box[0] < b[2] && s.box[2] > b[0] && s.box[1] < b[3] && s.box[3] > b[1])) return false; let len = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) len += Math.hypot(ring[i].x - ring[j].x, ring[i].y - ring[j].y) * unit; if (len * len < m2 * 25 && m2 < 400) return false;
  let n = 0, on = 0; for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) { const x = b[0] + (b[2] - b[0]) * (i + 0.5) / 30, y = b[1] + (b[3] - b[1]) * (j + 0.5) / 30; if (!inRing(ring, x, y)) continue; n++; if (onPlatform(list, x, y)) on++; } return n > 0 && on > n * 0.55;
}
/** Is this spot on one of these platforms? `list` holds { ring, box }. */
export const onPlatform = (list, x, y) => list.some((s) => x >= s.box[0] && y >= s.box[1] && x <= s.box[2] && y <= s.box[3] && inRing(s.ring, x, y));
export { HIGH };
