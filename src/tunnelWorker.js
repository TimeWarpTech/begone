// Follows real road tunnels from one mouth to the other, across as many pieces of the map as needed.
import { VectorTile } from '@mapbox/vector-tile';
import * as PBF from 'pbf';
import { EXT, Z, cutLine } from './tile.js';
const Reader = PBF.PbfReader ?? PBF.default, N = 2 ** Z, WIDE = { motorway: 12, trunk: 11, primary: 11, secondary: 10, tertiary: 8.5, minor: 6.5, busway: 6.5, service: 5 }, MOST = 24, cache = new Map();

/** The roads of one square, in units counted over the whole world. */
function roads(url, x, y) {
  const k = x * N + y; let p = cache.get(k); if (p) return p;
  p = (async () => {
    const r = await fetch(url.replace('{z}', Z).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(15000) }); if (r.status === 404 || r.status === 204) return []; if (!r.ok) throw new Error(r.status);
    const L = new VectorTile(new Reader(new Uint8Array(await r.arrayBuffer()))).layers.transportation, out = [];
    for (let i = 0; L && i < L.length; i++) { const f = L.feature(i), P = f.properties, w = WIDE[P.class]; if (!w || f.type !== 2) continue; for (const l of f.loadGeometry()) for (const q of cutLine(l)) out.push({ w: w * (P.ramp ? 0.65 : 1) + (P.brunnel === 'tunnel' ? 1 : 0), kind: P.brunnel ?? '', layer: P.layer ?? 0, x, y, cut0: q.cut0, cut1: q.cut1, p: q.p.map((a) => [x * EXT + a.x, y * EXT + a.y]) }); }
    return out;
  })(); p.catch(() => cache.delete(k)); cache.set(k, p); if (cache.size > 60) cache.delete(cache.keys().next().value); return p;
}
const id = (p) => Math.round(p[0]) + ',' + Math.round(p[1]);
/** Splits roads where they meet, and joins the ends that were cut at a border. */
function graph(lines) {
  const uses = new Map(), nodes = new Map(), edges = [], cuts = [];
  for (const l of lines) for (const p of l.p) { const k = id(p); uses.set(k, (uses.get(k) ?? 0) + 1); }
  const node = (p, cut) => { let k = id(p); if (cut) { const c = cuts.find((c) => c.kind === cut.kind && (c.x !== cut.x || c.y !== cut.y) && Math.hypot(c.p[0] - p[0], c.p[1] - p[1]) < 4); if (c) { c.met = true; k = c.k; } else cuts.push({ p, k, kind: cut.kind, x: cut.x, y: cut.y }); } let n = nodes.get(k); if (!n) nodes.set(k, n = { k, p, e: [], cut: false }); return n; };
  for (const l of lines) { let from = 0; for (let i = 1; i < l.p.length; i++) { const last = i === l.p.length - 1; if (!last && uses.get(id(l.p[i])) < 2) continue; const p = l.p.slice(from, i + 1), a = node(p[0], from === 0 && l.cut0 ? l : null), b = node(p[p.length - 1], last && l.cut1 ? l : null); from = i; if (a === b) continue; const e = { a, b, p, w: l.w, kind: l.kind, layer: l.layer, x: l.x, y: l.y }; a.e.push(e); b.e.push(e); edges.push(e); } }
  for (const c of cuts) if (!c.met) nodes.get(c.k).cut = true; const rim = (v) => Math.abs(v / EXT - Math.round(v / EXT)) < 1e-4; for (const n of nodes.values()) if (n.e.length < 2 && (rim(n.p[0]) || rim(n.p[1]))) n.cut = true; // a road may also end exactly on the border
  return { nodes, edges };
}
function groups(G, x, y) {
  const seen = new Set(), out = []; for (const s of G.edges) { if (s.kind !== 'tunnel' || s.x !== x || s.y !== y || seen.has(s)) continue; const E = [], V = new Set(), todo = [s]; seen.add(s); while (todo.length) { const e = todo.pop(); E.push(e); for (const n of [e.a, e.b]) { V.add(n); for (const o of n.e) if (o.kind === 'tunnel' && !seen.has(o)) { seen.add(o); todo.push(o); } } } out.push({ E, V }); } return out;
}
async function tunnels({ url, x, y }) {
  const have = new Map([[x * N + y, await roads(url, x, y)]]); if (!have.get(x * N + y).some((l) => l.kind === 'tunnel')) return []; let G, list;
  for (;;) {
    G = graph([...have.values()].flat()); list = groups(G, x, y); const next = new Map();
    for (const g of list) for (const n of g.V) { // the open road outside is needed too, so look a little past every border
      if (!n.cut) continue; const fx = n.p[0] / EXT, fy = n.p[1] / EXT, near = (v) => Math.abs(v - Math.round(v)) < 0.002; for (const [a, b] of [near(fx) ? [Math.round(fx), Math.floor(fy)] : null, near(fx) ? [Math.round(fx) - 1, Math.floor(fy)] : null, near(fy) ? [Math.floor(fx), Math.round(fy)] : null, near(fy) ? [Math.floor(fx), Math.round(fy) - 1] : null].filter(Boolean)) { const k = a * N + b; if (a >= 0 && b >= 0 && a < N && b < N && !have.has(k)) next.set(k, [a, b]); }
    }
    if (!next.size || have.size >= MOST) break; await Promise.all([...next].slice(0, MOST - have.size).map(async ([k, [a, b]]) => have.set(k, await roads(url, a, b))));
  }
  const m = 40075017 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / N)))) / N / EXT, RAMP = 85 / m, out = [];
  for (const g of list) {
    const V = [...g.V], at = new Map(V.map((n, i) => [n, i])), P = V.map((n) => ({ p: n.p, mouth: false })), E = g.E.map((e) => ({ a: at.get(e.a), b: at.get(e.b), p: e.p.flat(), w: e.w, layer: e.layer, open: false })); let mouths = 0;
    for (const n of V) {
      const open = n.e.filter((e) => e.kind !== 'tunnel'); if (!open.length) continue; mouths++; const me = P[at.get(n)]; me.mouth = true; if (open.length !== 1 || n.e.length !== 2) continue;
      // Walk back along the open road to find room for the ramp, up to the next junction, bridge or tunnel.
      let e = open[0], from = n, left = RAMP; const path = [n.p]; while (e && e.kind === '' && left > 0) {
        const pts = e.a === from ? e.p : [...e.p].reverse(), to = e.a === from ? e.b : e.a, tunnel = to.e.some((o) => o.kind === 'tunnel'); let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); let room = Math.min(left, tunnel ? len * 0.48 : len); left -= room; const whole = room >= len - 1e-6;
        for (let i = 1; i < pts.length && room > 0; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l <= room) { path.push(b); room -= l; } else { path.push([a[0] + (b[0] - a[0]) * room / l, a[1] + (b[1] - a[1]) * room / l]); room = 0; } }
        if (!whole || to.e.length !== 2 || to.cut) break; const o = to.e.find((q) => q !== e); from = to; e = o;
      }
      if (path.length > 1 && RAMP - left > 6 / m) { me.mouth = false; P.push({ p: path[path.length - 1], mouth: true }); E.push({ a: at.get(n), b: P.length - 1, p: path.flat(), w: open[0].w + 0.6, layer: 0, open: true }); }
    }
    if (mouths < 2) continue; // garages and other dead ends
    out.push({ key: V.map((n) => n.k).sort()[0], nodes: P, edges: E, deep: g.E.some((e) => e.layer < 0) });
  }
  return out;
}
onmessage = async ({ data: q }) => { try { postMessage({ id: q.id, list: await tunnels(q) }); } catch (e) { postMessage({ id: q.id, error: String(e.message) }); } };
