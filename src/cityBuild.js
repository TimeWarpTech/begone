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
  const R = def.R, layers = new VectorTile(new Reader(new Uint8Array(buf))).layers, layer = layers.building, mid = tileDir(tx, ty, EXT / 2, EXT / 2), C = mid.map((q) => q * t.ground(...mid).r);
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
  const decks = full ? bridges(layers, t, tx, ty, unit, (x, y) => bucket(Math.min(EXT - 1, Math.max(0, x)), Math.min(EXT - 1, Math.max(0, y))), put, tri) : null, woods = full ? trees(layers, t, tx, ty, unit) : null;
  const transfer = [], meshes = [...buckets.values()].map((b) => { const m = { pos: new Float32Array(b.pos), nor: new Float32Array(b.nor), col: new Float32Array(b.col), uv: new Float32Array(b.uv), idx: new Uint32Array(b.idx) }; for (const k in m) transfer.push(m[k].buffer); return m; });
  const F = full ? { pts: new Float32Array(foot.pts), rings: new Uint32Array(foot.rings), items: new Float64Array(foot.items), unit } : null; if (F) transfer.push(F.pts.buffer, F.rings.buffer, F.items.buffer);
  if (woods) for (const g of woods.groves) for (const k in g.kinds) transfer.push(g.kinds[k].buffer);
  return { meshes, C, foot: F, decks, woods, transfer };
}

// ---------- bridges ----------
const LANE = { motorway: 13, trunk: 12, primary: 12, secondary: 11, tertiary: 9.5, minor: 7.5, busway: 7.5, raceway: 11, service: 4.6, track: 3.6, path: 3, rail: 5, transit: 5 }, SOLID = rgb('#8f8d88'), ROAD = rgb('#4b4c50'), WALK = rgb('#a39d92'), LINE = rgb('#e8e6dc');
/** Splits a line at the tile border. Every part remembers which of its ends were cut there. */
function cutLine(line) {
  const parts = []; let now = null; const end = () => { if (now && now.p.length > 1) parts.push(now); now = null; };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y; let t0 = 0, t1 = 1, out = false;
    for (const [p, q] of [[-dx, a.x], [dx, EXT - a.x], [-dy, a.y], [dy, EXT - a.y]]) { if (p === 0) { if (q < 0) out = true; } else { const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } }
    if (out || t0 >= t1) { end(); continue; } const P = (t) => ({ x: a.x + dx * t, y: a.y + dy * t }); if (!now || t0 > 0) { end(); now = { p: [P(t0)], cut0: t0 > 0, cut1: false }; } now.p.push(P(t1)); if (t1 < 1) { now.cut1 = true; end(); }
  }
  end(); return parts;
}
/** Raised decks. Loose ends sit on the ground, everything between is spread evenly and lifted a little. */
function bridges(layers, t, tx, ty, unit, bucket, put, tri) {
  const L = layers.transportation, parts = [], nodes = new Map(), out = []; if (!L) return new Float64Array(0); const ground = (x, y) => t.ground(...tileDir(tx, ty, x, y));
  const node = (p, cut) => { const k = `${Math.round(p.x)},${Math.round(p.y)}`; let n = nodes.get(k); if (!n) { const g = ground(p.x, p.y); nodes.set(k, n = { g: g.r, wet: g.liquid, links: [], cut: false }); } n.cut ||= cut; return n; };
  for (let i = 0; i < L.length; i++) { const f = L.feature(i), P = f.properties, c = (P.class ?? '').replace('_construction', ''); if (f.type !== 2 || P.brunnel !== 'bridge' || !LANE[c]) continue; for (const line of f.loadGeometry()) for (const q of cutLine(line)) { let len = 0; for (let k = 1; k < q.p.length; k++) len += Math.hypot(q.p[k].x - q.p[k - 1].x, q.p[k].y - q.p[k - 1].y) * unit; if (len < 4) continue; const a = node(q.p[0], q.cut0), b = node(q.p[q.p.length - 1], q.cut1), e = { ...q, a, b, len, c, w: LANE[c] * (P.ramp ? 0.65 : 1), layer: Math.max(1, Math.min(4, P.layer ?? 1)) }; a.links.push([b, len]); b.links.push([a, len]); parts.push(e); } }
  for (const n of nodes.values()) { n.fixed = n.cut || n.links.length < 2; n.h = n.g + (n.cut ? 6 : 0); n.d = n.cut ? 160 : n.fixed ? 0 : 1e9; }
  for (let i = 0; i < 80; i++) for (const n of nodes.values()) { for (const [o, l] of n.links) n.d = Math.min(n.d, o.d + l); if (n.fixed) continue; let s = 0, w = 0; for (const [o, l] of n.links) { s += o.h / l; w += 1 / l; } n.h = s / w; }
  for (const e of parts) {
    const n = Math.max(2, Math.ceil(e.len / 8)), pts = []; let k = 1, run = 0;
    for (let i = 0; i <= n; i++) {
      const s = e.len * i / n; let l; while (k < e.p.length - 1 && run + (l = Math.hypot(e.p[k].x - e.p[k - 1].x, e.p[k].y - e.p[k - 1].y) * unit) < s) { run += l; k++; } const a = e.p[k - 1], b = e.p[k]; l = Math.hypot(b.x - a.x, b.y - a.y) || 1; const f = Math.min(1, Math.max(0, (s - run) / (l * unit))), x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, g = ground(x, y).r;
      const d = Math.min(e.a.d + s, e.b.d + e.len - s); pts.push({ x, y, g, d, h: Math.max(e.a.h + (e.b.h - e.a.h) * s / e.len + Math.min(5 + e.layer * 2, d * 0.05) - (e.a.cut && s < 1 || e.b.cut && e.len - s < 1 ? Math.min(5 + e.layer * 2, d * 0.05) : 0), g + Math.min(0.35, d * 0.1)) + 0.06, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l });
    }
    const half = e.w / 2 / unit, road = e.c === 'path' ? WALK : e.c === 'rail' || e.c === 'transit' ? SOLID : ROAD, col = (c) => [...c, 0.2], at = (p, side, w = half) => tileDir(tx, ty, p.x - p.dy * side * w, p.y + p.dx * side * w), quad = (B, A, nn, c) => { const v = A.map(([d, r]) => put(B, d, r, nn, c, -1, -1)); tri(B, v[0], v[1], v[2]); tri(B, v[0], v[2], v[3]); };
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], B = bucket(p.x, p.y), up = tileDir(tx, ty, p.x, p.y), m = Math.hypot(up[0], up[2]), E = [-up[2] / m, 0, up[0] / m], N2 = [-up[1] * up[0] / m, m, -up[1] * up[2] / m], side = (s) => [0, 1, 2].map((j) => (E[j] * -p.dy - N2[j] * p.dx) * s);
      quad(B, [[at(p, 1), p.h], [at(p, -1), p.h], [at(q, -1), q.h], [at(q, 1), q.h]], up, col(road)); const thick = 1.1; if (p.h - p.g > 1 || q.h - q.g > 1) quad(B, [[at(p, 1), p.h - thick], [at(p, -1), p.h - thick], [at(q, -1), q.h - thick], [at(q, 1), q.h - thick]], up.map((v) => -v), col(SOLID));
      for (const s of [1, -1]) { quad(B, [[at(p, s), p.h - thick], [at(p, s), p.h + 0.9], [at(q, s), q.h + 0.9], [at(q, s), q.h - thick]], side(s), col(SOLID)); quad(B, [[at(p, s, half - 0.25 / unit), p.h], [at(p, s, half - 0.25 / unit), p.h + 0.9], [at(q, s, half - 0.25 / unit), q.h + 0.9], [at(q, s, half - 0.25 / unit), q.h]], side(-s), col(SOLID)); }
      if (e.w >= 9 && road === ROAD) { const f = { x: p.x + (q.x - p.x) * 0.4, y: p.y + (q.y - p.y) * 0.4, dx: p.dx, dy: p.dy, h: p.h + (q.h - p.h) * 0.4 }, w = 0.11 / unit; quad(B, [[at(p, 1, w), p.h + 0.05], [at(p, -1, w), p.h + 0.05], [at(f, -1, w), f.h + 0.05], [at(f, 1, w), f.h + 0.05]], up, col(LINE)); }
      if (i % 5 === 0 && p.h - p.g > 3.5 && e.w > 4) { const w = 0.8 / unit, c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => tileDir(tx, ty, p.x + a * w, p.y + b * w)); for (let j = 0; j < 4; j++) { const a = c[j], b = c[(j + 1) % 4]; quad(B, [[a, p.g - 2], [b, p.g - 2], [b, p.h - 1], [a, p.h - 1]], [E.map((v) => v * -1), N2, E, N2.map((v) => -v)][(j + 1) % 4], col(SOLID)); } }
      out.push(p.x, p.y, q.x, q.y, p.h, q.h, half);
    }
  }
  return new Float64Array(out);
}

// ---------- trees ----------
const CELL2 = 512; let paper;
/** Trees where the map says there is a forest or a park, kept off roads, buildings and water. */
function trees(layers, t, tx, ty, unit) {
  paper ??= new OffscreenCanvas(CELL2, CELL2).getContext('2d', { willReadFrequently: true }); const g = paper, s = CELL2 / EXT; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, CELL2, CELL2); g.setTransform(s, 0, 0, s, 0, 0);
  const each = (n, fn) => { const l = layers[n]; for (let i = 0; l && i < l.length; i++) { const f = l.feature(i); if (f.type > 1 && fn(f.properties, f.type) !== false) { g.beginPath(); for (const r of f.loadGeometry()) r.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); if (f.type === 3) g.fill('evenodd'); else g.stroke(); } } };
  each('park', (p, k) => k === 3 && (g.fillStyle = '#080')); each('landcover', (p, k) => { if (k !== 3) return false; if (p.class === 'wood') g.fillStyle = '#f00'; else if (p.class === 'grass' && /park|garden|village_green/.test(p.subclass)) g.fillStyle = '#080'; else if (['sand', 'ice', 'rock', 'farmland'].includes(p.class)) g.fillStyle = '#000'; else return false; });
  g.fillStyle = g.strokeStyle = '#000'; each('water', (p, k) => k === 3); each('building', () => true); g.lineCap = 'round'; each('transportation', (p, k) => { if (p.brunnel === 'tunnel') return false; if (k === 2) g.lineWidth = ((LANE[p.class] ?? 4) + 3) / unit; });
  const px = g.getImageData(0, 0, CELL2, CELL2).data, cell = EXT / CELL2, m2 = (cell * unit) ** 2; let wish = 0, any = false; for (let i = 0; i < px.length; i += 4) wish += px[i] > 128 ? m2 / 110 : px[i + 1] > 60 ? m2 / 620 : 0; const k = Math.min(1, 9000 / Math.max(1, wish)), groves = new Map(), lat = Math.abs(Math.asin(tileDir(tx, ty, EXT / 2, EXT / 2)[1])) / RAD;
  for (let j = 0; j < CELL2; j++) for (let i = 0; i < CELL2; i++) {
    const o = (j * CELL2 + i) * 4, wood = px[o] > 128; if (!wood && px[o + 1] <= 60) continue; any = true; const a = tx * 512 + i, b = ty * 512 + j; if (hash(a, b) > m2 / (wood ? 110 : 620) * k) continue; const x = (i + hash(a, b + 0.5)) * cell, y = (j + hash(a + 0.5, b)) * cell, d = tileDir(tx, ty, x, y), q = t.ground(...d), h = q.r - 6371000; if (q.liquid || h > 4300 - lat * 32) continue;
    const u = hash(a + 0.3, b + 0.7), kind = lat < 26 && h < 700 && u < 0.35 ? 'palm' : lat > 54 || h > 1500 || lat > 34 && u < 0.28 ? 'pine' : 'round', c = Math.floor(i / 64) * 8 + Math.floor(j / 64); let G = groves.get(c); if (!G) groves.set(c, G = { C: d.map((v) => v * q.r), kinds: {}, solids: [] });
    const z = 1 + hash(a + 0.9, b + 0.1) * 1.4, z2 = z * (0.85 + u * 0.4), yaw = u * 40, l = Math.hypot(d[0], d[2]), E = [-d[2] / l, 0, d[0] / l], F = [-d[1] * d[0] / l, l, -d[1] * d[2] / l], cs = Math.cos(yaw), sn = Math.sin(yaw), X = d.map((v, n) => v * q.r - G.C[n]); (G.kinds[kind] ??= []).push(...E.map((v, n) => (v * cs + F[n] * sn) * z), 0, ...d.map((v) => v * z2), 0, ...F.map((v, n) => (v * cs - E[n] * sn) * z), 0, ...X, 1); G.solids.push(...X, z * 0.45);
  }
  return { any, groves: [...groves.values()].map((G) => { for (const n in G.kinds) G.kinds[n] = new Float32Array(G.kinds[n]); let a = [0, 0, 0], r = 0; const S = G.solids, m = S.length / 4; for (let i = 0; i < S.length; i += 4) for (let j = 0; j < 3; j++) a[j] += S[i + j] / m; for (let i = 0; i < S.length; i += 4) r = Math.max(r, Math.hypot(S[i] - a[0], S[i + 1] - a[1], S[i + 2] - a[2])); return Object.assign(G, { mid: a, rad: r + 6 }); }) };
}
