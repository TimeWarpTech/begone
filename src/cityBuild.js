// Turns one OpenStreetMap tile into building meshes and footprints. Runs in a worker.
import { VectorTile } from '@mapbox/vector-tile';
import * as PBF from 'pbf';
import earcut from 'earcut';
const Reader = PBF.PbfReader ?? PBF.default;

export const Z = 14, EXT = 4096, CHUNKS = 4, BIG = 22;
const N = 2 ** Z, RAD = Math.PI / 180;
export const tileDir = (tx, ty, x, y) => { const lon = ((tx + x / EXT) / N * 2 - 1) * Math.PI, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + y / EXT) / N))), c = Math.cos(lat); return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)]; };
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].x * r[i].y - r[i].x * r[j].y; return a / 2; };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Keep the part of a ring inside this tile, so neighbouring tiles meet without overlapping. */
function clip(ring) {
  let r = ring; if (r.every((p) => p.x >= 0 && p.y >= 0 && p.x <= EXT && p.y <= EXT)) return r;
  for (const [k, v, s] of [['x', 0, 1], ['x', EXT, -1], ['y', 0, 1], ['y', EXT, -1]]) {
    const out = []; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i], da = (a[k] - v) * s, db = (b[k] - v) * s; if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); } if (db >= 0) out.push(b); } r = out; if (r.length < 3) return r;
  }
  return r;
}
const onEdge = (a, b) => a.x === b.x && (a.x === 0 || a.x === EXT) || a.y === b.y && (a.y === 0 || a.y === EXT);
const WALLS = ['#d8d0c2', '#c9c4ba', '#b9b2a6', '#cbb8a0', '#b98d72', '#a86f58', '#dcd9d2', '#9fa3a6', '#c3b59b', '#e3dccb'], GLASS = ['#7f97a8', '#8ea4b0', '#6f8494', '#9aa8ae', '#5f7687'], ROOF = ['#8b8a86', '#77777a', '#9a958b', '#a5a29c'], TILES = ['#a0614a', '#8f5a48', '#7b5a4e'];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const paint = (c) => (/^#[0-9a-f]{6}$/i.test(c ?? '') ? rgb(c) : null);
// The pyramids of Giza are mapped as plain buildings with a height; give them their slopes back.
const PYRAMIDS = [[31.1342, 29.9792], [31.1308, 29.9761], [31.1282, 29.9725]];

export function buildCity({ def, t }, { x: tx, y: ty, full, buf }) {
  const R = def.R, layer = new VectorTile(new Reader(new Uint8Array(buf))).layers.building, mid = tileDir(tx, ty, EXT / 2, EXT / 2), C = mid.map((q) => q * t.ground(...mid).r);
  const unit = Math.cos(Math.asin(mid[1])) * 2 * Math.PI * R / N / EXT, buckets = new Map(), foot = { pts: [], rings: [], items: [] };
  const bucket = (x, y) => { const k = full ? Math.min(CHUNKS - 1, Math.floor(x / EXT * CHUNKS)) * CHUNKS + Math.min(CHUNKS - 1, Math.floor(y / EXT * CHUNKS)) : 0; let b = buckets.get(k); if (!b) buckets.set(k, b = { pos: [], nor: [], col: [], uv: [], idx: [] }); return b; };
  const put = (b, d, r, n, c, u, v) => { b.pos.push(d[0] * r - C[0], d[1] * r - C[1], d[2] * r - C[2]); b.nor.push(n[0], n[1], n[2]); b.col.push(c[0], c[1], c[2], c[3]); b.uv.push(u, v); return b.pos.length / 3 - 1; };
  const tri = (b, i, j, k) => {
    const p = b.pos, n = b.nor, a = [0, 1, 2].map((q) => p[i * 3 + q] - p[j * 3 + q]), c = [0, 1, 2].map((q) => p[k * 3 + q] - p[j * 3 + q]);
    const s = (a[1] * c[2] - a[2] * c[1]) * n[i * 3] + (a[2] * c[0] - a[0] * c[2]) * n[i * 3 + 1] + (a[0] * c[1] - a[1] * c[0]) * n[i * 3 + 2]; if (s >= 0) b.idx.push(i, j, k); else b.idx.push(i, k, j);
  };
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i), P = f.properties; if (P.hide_3d) continue;
    // One feature holds every building with the same height and colour.
    const polys = []; for (const ring of f.loadGeometry()) { const q = ring.slice(0, -1); if (q.length < 3) continue; const a = area(q); if (a > 0) polys.push([q]); else if (polys.length) polys[polys.length - 1].push(q); }
    for (const raw of polys) {
      const rings = raw.map(clip).filter((r) => r.length > 2); if (!rings.length || rings[0] === undefined) continue; const outer = rings[0], m2 = Math.abs(area(raw[0])) * unit * unit; if (m2 < 12) continue;
      let cx = 0, cy = 0; for (const p of raw[0]) { cx += p.x; cy += p.y; } cx /= raw[0].length; cy /= raw[0].length; const seed = hash(Math.round(cx / 8), Math.round(cy / 8));
      let h = P.render_height ?? 5; const low = P.render_min_height ?? 0; if (h === 5 && !low) h = 4 + seed * 4; if (h - low < 0.5) continue; if (!full && h < BIG) continue;
      let min = 1e12, sum = 0, n = 0; const step = Math.max(1, Math.floor(outer.length / 6)); for (let k = 0; k < outer.length; k += step) { const g = t.ground(...tileDir(tx, ty, outer[k].x, outer[k].y)).r; min = Math.min(min, g); sum += g; n++; } const base = sum / n, top = base + h, bot = low ? base + low : min - 2;
      const lon = (tx + cx / EXT) / N * 360 - 180, lat = Math.asin(tileDir(tx, ty, cx, cy)[1]) / RAD, pyramid = !low && h > 40 && PYRAMIDS.some((p) => Math.hypot(p[0] - lon, p[1] - lat) < 0.0012);
      const glass = h > 55 && seed > 0.3 || h > 28 && seed > 0.75, own = paint(P.colour), pick = (l) => rgb(l[Math.floor(hash(cx, cy) * l.length)]), wall = pyramid ? rgb('#cdb285') : own ?? pick(glass ? GLASS : WALLS), roof = pyramid ? wall : h < 12 && m2 < 260 && seed > 0.45 ? pick(TILES) : pick(ROOF), cw = [...wall, seed * 0.49 + (glass ? 0.5 : 0)], cr = [...roof, seed * 0.49];
      const b = bucket(Math.min(EXT - 1, Math.max(0, cx)), Math.min(EXT - 1, Math.max(0, cy))), up = tileDir(tx, ty, cx, cy), l = Math.hypot(up[0], up[2]), east = [-up[2] / l, 0, up[0] / l], north = [-up[1] * up[0] / l, l, -up[1] * up[2] / l], floors = Math.max(1, Math.round(h / 3.5));
      if (pyramid) {
        const apex = up; for (let k = 0; k < outer.length; k++) { const p = outer[k], q = outer[(k + 1) % outer.length], dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, s = 0.62, nn = [0, 1, 2].map((a) => (east[a] * dy / L + north[a] * dx / L) * 0.785 + up[a] * s); const a = put(b, tileDir(tx, ty, p.x, p.y), bot, nn, cw, -1, -1), c = put(b, tileDir(tx, ty, q.x, q.y), bot, nn, cw, -1, -1), e = put(b, apex, top, nn, cw, -1, -1); tri(b, a, c, e); }
      } else {
        for (const ring of rings) {
          let u = 0; for (let k = 0; k < ring.length; k++) {
            const p = ring[k], q = ring[(k + 1) % ring.length]; if (onEdge(p, q)) continue; const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy); if (L < 0.05) continue; const len = L * unit;
            if (len > 6) u = Math.ceil(u); const u1 = u + (len > 6 ? Math.max(1, Math.round(len / 3.2)) : len / 3.2), nn = [0, 1, 2].map((a) => east[a] * dy / L + north[a] * dx / L), d0 = tileDir(tx, ty, p.x, p.y), d1 = tileDir(tx, ty, q.x, q.y), v0 = (bot - base) / h * floors;
            const a = put(b, d0, bot, nn, cw, u, v0), c = put(b, d1, bot, nn, cw, u1, v0), e = put(b, d1, top, nn, cw, u1, floors), g = put(b, d0, top, nn, cw, u, floors); tri(b, a, c, e); tri(b, a, e, g); u = u1;
          }
        }
        const flat = rings.flat(), holes = []; let at = 0; for (const r of rings) { if (at) holes.push(at); at += r.length; } const T = earcut(flat.flatMap((p) => [p.x, p.y]), holes);
        for (const [r, nn, on] of [[top, up, true], [bot, up.map((q) => -q), low > 2]]) { if (!on) continue; const o = b.pos.length / 3; for (const p of flat) put(b, tileDir(tx, ty, p.x, p.y), r, nn, cr, -1, -1); for (let k = 0; k < T.length; k += 3) tri(b, o + T[k], o + T[k + 1], o + T[k + 2]); }
      }
      if (full) { foot.items.push(foot.rings.length / 2, rings.length, bot, top, pyramid ? base : 0); for (const r of rings) { foot.rings.push(foot.pts.length / 2, r.length); for (const p of r) foot.pts.push(p.x, p.y); } }
    }
  }
  const transfer = [], meshes = [...buckets.values()].map((b) => { const m = { pos: new Float32Array(b.pos), nor: new Float32Array(b.nor), col: new Float32Array(b.col), uv: new Float32Array(b.uv), idx: new Uint32Array(b.idx) }; for (const k in m) transfer.push(m[k].buffer); return m; });
  const F = full ? { pts: new Float32Array(foot.pts), rings: new Uint32Array(foot.rings), items: new Float64Array(foot.items), unit } : null; if (F) transfer.push(F.pts.buffer, F.rings.buffer, F.items.buffer);
  return { meshes, C, foot: F, transfer };
}
