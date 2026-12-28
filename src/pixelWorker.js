// Downloads and decodes map pictures away from the page, so slow computers do not stutter while flying.
import { VectorTile } from '@mapbox/vector-tile';
import * as PBF from 'pbf';
import { lowland } from './terrain.js';
import { ROCKS, apron, banks, bare } from './ground.js';
import { cutLine } from './tile.js';
const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true });
async function pixels(url) { const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(r.status); const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); g.drawImage(b, 0, 0); b.close(); return g.getImageData(0, 0, 256, 256).data; }
const raw = new Map();
/** Heights of one tile in metres. The last few are kept, because neighbours need each other's edges. */
function metres(tpl, z, x, y) {
  const n = 2 ** z; if (y < 0 || y >= n) return Promise.resolve(null); x = (x % n + n) % n; const k = z + '/' + x + '/' + y; let p = raw.get(k); if (p) { raw.delete(k); raw.set(k, p); return p; }
  p = pixels(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then((d) => { const a = new Float32Array(65536); for (let i = 0; i < 65536; i++) a[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; return z > 10 ? mend(a, tpl, z, x, y) : a; }); p.catch(() => raw.delete(k)); raw.set(k, p); if (raw.size > 90) raw.delete(raw.keys().next().value); return p;
}
/** In parts of the deep ocean the finest maps are broken: exactly 0 m, or deeper than any sea. There the depth comes from a coarser map, which is right. */
async function mend(a, tpl, z, x, y) {
  let odd = 0; for (let i = 0; i < 65536; i += 7) if (a[i] === 0 || a[i] < -11000) odd++; if (odd < 1900) return a; const f = 2 ** (z - 10), X = Math.floor(x / f), Y = Math.floor(y / f), b = await metres(tpl, 10, X, Y).catch(() => null); if (!b) return a;
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const u = Math.min(255, Math.max(0, ((x - X * f) * 256 + i + 0.5) / f - 0.5)), v = Math.min(255, Math.max(0, ((y - Y * f) * 256 + j + 0.5) / f - 0.5)), p = Math.min(254, Math.floor(u)), q = Math.min(254, Math.floor(v)), s = u - p, t = v - q, o = q * 256 + p, h = (b[o] * (1 - s) + b[o + 1] * s) * (1 - t) + (b[o + 256] * (1 - s) + b[o + 257] * s) * t; if (h < -50) a[j * 256 + i] = h; } return a;
}
// ---------- land that falls dry at low tide ----------
const Reader = PBF.PbfReader ?? PBF.default; let source = null; const shores = new Map(), sc = new OffscreenCanvas(256, 256), sg = sc.getContext('2d', { willReadFrequently: true });
const link = () => (source ??= fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout(9000) }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => d.tiles[0]).catch((e) => { source = null; throw e; }));
/** Where OpenStreetMap has mud flats, salt marsh (red) and beaches (green) in one tile. */
function shore(z, x, y) {
  const n = 2 ** z; x = (x % n + n) % n; const k = z + '/' + x + '/' + y; let p = shores.get(k); if (p) return p;
  p = (async () => {
    const r = await fetch((await link()).replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(12000) }); if (r.status === 404 || r.status === 204) return null; if (!r.ok) throw new Error(r.status);
    const l = new VectorTile(new Reader(new Uint8Array(await r.arrayBuffer()))).layers.landcover; if (!l) return null; sg.globalCompositeOperation = 'source-over'; sg.clearRect(0, 0, 256, 256); let any = false;
    for (let i = 0; i < l.length; i++) { const f = l.feature(i), c = f.properties.class, beach = f.properties.subclass === 'beach'; if (c !== 'wetland' && !beach) continue; any = true; sg.fillStyle = beach ? '#0f0' : '#f00'; const s = 256 / f.extent; sg.beginPath(); for (const q of f.loadGeometry()) { q.forEach((v, j) => (j ? sg.lineTo(v.x * s, v.y * s) : sg.moveTo(v.x * s, v.y * s))); sg.closePath(); } sg.fill('evenodd'); }
    if (!any) return null; const d = sg.getImageData(0, 0, 256, 256).data, o = new Uint8Array(65536); for (let i = 0; i < 65536; i++) o[i] = d[i * 4 + 3] < 128 ? 0 : d[i * 4] > 127 ? 1 : 2; return o;
  })(); p.catch(() => shores.delete(k)); shores.set(k, p); if (shores.size > 60) shores.delete(shores.keys().next().value); return p;
}
/** Buildings and piers in one tile, a little wider than they are because the radar saw them blurred. The map has them from zoom 13. */
const towns = new Map();
function town(z, x, y) {
  const n = 2 ** z; x = (x % n + n) % n; const k = z + '/' + x + '/' + y; let p = towns.get(k); if (p) return p; const Z = Math.max(13, z), f = 2 ** (Z - z), S = 256 / f;
  p = (async () => {
    const all = await Promise.all(Array.from({ length: f * f }, async (_, i) => { const r = await fetch((await link()).replace('{z}', Z).replace('{x}', x * f + i % f).replace('{y}', y * f + Math.floor(i / f)), { signal: AbortSignal.timeout(12000) }); if (r.status === 404 || r.status === 204) return null; if (!r.ok) throw new Error(r.status); return new VectorTile(new Reader(new Uint8Array(await r.arrayBuffer()))).layers; }));
    sg.globalCompositeOperation = 'source-over'; sg.clearRect(0, 0, 256, 256); sg.fillStyle = sg.strokeStyle = '#fff'; sg.lineJoin = 'round'; sg.lineWidth = z > 12 ? 5 : 3;
    all.forEach((l, i) => { for (const b of [l?.building, l?.transportation]) if (b) for (let j = 0; j < b.length; j++) { const q = b.feature(j); if (b === l.transportation && q.properties.class !== 'pier') continue; const s = S / q.extent, X = i % f * S, Y = Math.floor(i / f) * S; sg.beginPath(); for (const g of q.loadGeometry()) g.forEach((v, w) => (w ? sg.lineTo(X + v.x * s, Y + v.y * s) : sg.moveTo(X + v.x * s, Y + v.y * s))); if (q.type === 3) sg.fill('evenodd'); sg.stroke(); } });
    const d = sg.getImageData(0, 0, 256, 256).data, o = new Uint8Array(65536); for (let i = 0; i < 65536; i++) o[i] = d[i * 4 + 3] > 100 ? 1 : 0; return o;
  })(); p.catch(() => towns.delete(k)); towns.set(k, p); if (towns.size > 40) towns.delete(towns.keys().next().value); return p;
}
/** Which of the tall pixels around a tile are made by people; only the tiles that hold some are asked for. */
async function built(tall, W, A, z, x, y) {
  const need = new Map(), at = (o) => { const X = o % W - A, Y = Math.floor(o / W) - A; return [Math.floor(X / 256), Math.floor(Y / 256), (Y & 255) * 256 + (X & 255)]; }; for (let o = 0; o < tall.length; o++) if (tall[o]) { const [i, j] = at(o); need.set(i + ',' + j, [i, j]); }
  await Promise.all([...need].map(async ([k, [i, j]]) => need.set(k, await town(z, x + i, y + j).catch(() => null)))); const out = new Uint8Array(W * W); for (let o = 0; o < tall.length; o++) if (tall[o]) { const [i, j, q] = at(o); out[o] = need.get(i + ',' + j)?.[q] ?? 0; }
  const seen = new Uint8Array(W * W); for (let o = 0; o < tall.length; o++) { // the radar often saw a tower a little beside its place, so each lump is judged as a whole
    if (!tall[o] || seen[o]) continue; const lump = [o]; seen[o] = 1; let made = 0; for (let k = 0; k < lump.length; k++) { const q = lump[k], X = q % W; made += out[q]; for (let j = -W; j <= W; j += W) for (let i = -1; i < 2; i++) { const t = q + j + i; if (t >= 0 && t < tall.length && X + i >= 0 && X + i < W && tall[t] && !seen[t]) { seen[t] = 1; lump.push(t); } } }
    if (made > lump.length * 0.35) for (const q of lump) out[q] = 1;
  } return out;
}
/** Steps to the nearest marked pixel, up to `max`. */
function reach(on, W, max) {
  const d = new Float32Array(W * W); for (let i = 0; i < d.length; i++) d[i] = on[i] ? 0 : max; const D = Math.SQRT2;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const o = j * W + i; let v = d[o]; if (i) v = Math.min(v, d[o - 1] + 1); if (j) { v = Math.min(v, d[o - W] + 1); if (i) v = Math.min(v, d[o - W - 1] + D); if (i < W - 1) v = Math.min(v, d[o - W + 1] + D); } d[o] = v; }
  for (let j = W - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const o = j * W + i; let v = d[o]; if (i < W - 1) v = Math.min(v, d[o + 1] + 1); if (j < W - 1) { v = Math.min(v, d[o + W] + 1); if (i < W - 1) v = Math.min(v, d[o + W + 1] + D); if (i) v = Math.min(v, d[o + W - 1] + D); } d[o] = v; } return d;
}
/** For every pixel 0, or how high it lies between the lowest (1) and the highest tide (255). The maps have no real heights there, so it rises evenly from the open sea to the land. */
async function flats(tpl, z, x, y) {
  if (z < 11) return null; const a = await metres(tpl, z, x, y); let some = false; for (let i = 0; i < 65536 && !some; i += 3) some = a[i] > -12 && a[i] <= 0.3; if (!some) return null;
  const mid = await shore(z, x, y).catch(() => null); if (!mid) return null; const A = 64 >> (13 - z), W = 256 + A * 2, sea = new Uint8Array(W * W), land = new Uint8Array(W * W), flat = new Uint8Array(W * W);
  const near = await Promise.all([-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => Promise.all([metres(tpl, z, x + i, y + j).catch(() => null), i || j ? shore(z, x + i, y + j).catch(() => null) : mid])))); const n = 2 ** z, todo = [];
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const X = i - A, Y = j - A, [h, s] = near[(Y < 0 ? 0 : Y > 255 ? 2 : 1) * 3 + (X < 0 ? 0 : X > 255 ? 2 : 1)], k = (Y & 255) * 256 + (X & 255), v = h ? h[k] : 0, c = s ? s[k] : 0, o = j * W + i;
    if (c && v <= 0.3) { flat[o] = 1; todo.push(o); } else if (v <= 0.3) { sea[o] = 1; if (h) todo.push(o); } else land[o] = c === 1 && v < 1.2 ? 2 : 1;
  }
  while (todo.length) { const o = todo.pop(), i = o % W; for (const q of [i ? o - 1 : -1, i < W - 1 ? o + 1 : -1, o - W, o + W]) if (q >= 0 && q < W * W && land[q] === 2) { land[q] = 0; flat[q] = 1; todo.push(q); } } // low marsh joined to the sea
  const ds = reach(sea, W, A), dl = reach(land, W, A), out = new Uint8Array(65536), f = 2 ** (13 - z); let any = false;
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const o = (j + A) * W + i + A; if (!flat[o]) continue; if (!(i & 7) && lowland(((x + i / 256) / n - 0.5) * 360, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + j / 256) / n))) * 180 / Math.PI)) { i += 7; continue; }
    const X = (x * 256 + i) * f, Y = (y * 256 + j) * f, w = Math.sin(X / 23 + 2 * Math.sin(Y / 41)) * Math.sin(Y / 19 + 2 * Math.sin(X / 37)); // shallow channels and banks
    any = true; out[j * 256 + i] = 1 + Math.round(254 * Math.min(1, Math.max(0, 0.04 + 0.84 * ds[o] / (ds[o] + dl[o]) + 0.1 * w)));
  } return any ? out : null;
}
/** The railways that lie on the ground in one tile, in its pixels. Trams follow their street, and funiculars and rack railways really are steep. */
const rails = new Map();
function tracks(z, x, y) {
  const n = 2 ** z; x = (x % n + n) % n; if (y < 0 || y >= n) return Promise.resolve([]); const k = z + '/' + x + '/' + y; let p = rails.get(k); if (p) return p;
  p = (async () => {
    const r = await fetch((await link()).replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(12000) }); if (r.status === 404 || r.status === 204) return []; if (!r.ok) throw new Error(r.status);
    const l = new VectorTile(new Reader(new Uint8Array(await r.arrayBuffer()))).layers.transportation, out = []; for (let i = 0; l && i < l.length; i++) { const f = l.feature(i), P = f.properties; if (f.type !== 2 || P.class !== 'rail' && P.class !== 'transit' || P.brunnel === 'tunnel' || ['tram', 'funicular'].includes(P.subclass)) continue; for (const g of f.loadGeometry()) for (const q of cutLine(g)) out.push(Object.assign(q.p.map((v) => [v.x / 16 - 0.5, v.y / 16 - 0.5]), { bridge: P.brunnel === 'bridge' || P.layer > 0 })); } return out;
  })(); p.catch(() => rails.delete(k)); rails.set(k, p); if (rails.size > 60) rails.delete(rails.keys().next().value); return p;
}
const move = (l, x, y) => Object.assign(l.map(([u, v]) => [u + x, v + y]), { bridge: l.bridge });
/** The tracks in and around a tile, or null if none come near it. */
async function railways(z, x, y, M) {
  const near = await Promise.all([-1, 0, 1].flatMap((j) => [-1, 0, 1].map(async (i) => (i || j ? [] : tracks(z, x, y))))), own = near[4]; if (!own.length) return null; const side = new Set(); // squares beside it only where a track leads there
  for (const l of own) for (const [u, v] of l) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if ((i || j) && (!i || (i < 0 ? u < 3 : u > 252)) && (!j || (j < 0 ? v < 3 : v > 252))) side.add(i + ',' + j);
  const more = await Promise.all([...side].map(async (k) => { const [i, j] = k.split(',').map(Number); return (await tracks(z, x + i, y + j)).map((l) => move(l, i * 256, j * 256)); })); return [...own, ...more.flat()].map((l) => move(l, M, M));
}
async function ground({ tpl, z, x, y }) {
  const a = await metres(tpl, z, x, y); if (z < 12) return { h: a }; const m = 156543.034 / 2 ** z * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / 2 ** z)))), M0 = Math.min(56, Math.ceil(500 / m)), lines = z === 13 ? await Promise.race([railways(z, x, y, M0).catch(() => null), new Promise((r) => setTimeout(r, 7000, null))]) : null, M = lines ? M0 : 0, A = apron(m).A + M, W = 256 + A * 2, h = new Float32Array(W * W);
  const near = await Promise.all([-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => (i || j ? metres(tpl, z, x + i, y + j).catch(() => null) : a))));
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const X = i - A, Y = j - A, u = X < 0 ? 0 : X > 255 ? 2 : 1, v = Y < 0 ? 0 : Y > 255 ? 2 : 1, t = near[v * 3 + u]; h[j * W + i] = t ? t[(Y & 255) * 256 + (X & 255)] : a[Math.min(255, Math.max(0, Y)) * 256 + Math.min(255, Math.max(0, X))]; }
  const n = 2 ** z * 256, S = 256 + M * 2, all = await bare(h, W, m, ROCKS.map(([lon, lat, r]) => { const s = Math.sin(lat * Math.PI / 180); return [(lon / 360 + 0.5) * n - x * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - y * 256, r]; }).filter((q) => Math.abs(q[0]) < 400 && Math.abs(q[1]) < 400), (tall) => Promise.race([built(tall, W, A, z, x, y), new Promise((r) => setTimeout(r, 7000, null))]), M);
  if (!M) return { h: all }; const calm = banks(all, S, m, lines), mid = (q) => { const o = new Float32Array(65536); for (let j = 0; j < 256; j++) o.set(q.subarray((j + M) * S + M, (j + M) * S + M + 256), j * 256); return o; }; return { h: mid(all), calm: calm && mid(calm) };
}
onmessage = async ({ data: { id, url, tile } }) => {
  try {
    if (url) { const a = new Uint8Array((await pixels(url)).buffer); postMessage({ id, a }, [a.buffer]); return; }
    const [{ h, calm }, flat] = await Promise.all([ground(tile), Promise.race([flats(tile.tpl, tile.z, tile.x, tile.y).catch(() => null), new Promise((r) => setTimeout(r, 7000, null))])]), shared = self.crossOriginIsolated, size = calm ? 196608 : 131072, a = new Int16Array(shared ? new SharedArrayBuffer(size) : new ArrayBuffer(size)); if (calm) { const c = new Uint8Array(a.buffer, 131072); for (let i = 0; i < 65536; i++) c[i] = Math.round(calm[i] * 255); } // behind the heights: where the ground was made for a railway
    for (let i = 0; i < 65536; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round(h[i] * 3.5)));
    postMessage({ id, a, flat }, shared ? [] : [a.buffer]);
  } catch (e) { postMessage({ id, error: String(e.message) }); }
};
