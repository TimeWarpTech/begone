// Checks what the world map holds in every country, for the progress bars in the menu.
// Looks at the biggest city of each country (two small tiles each, a few at a time). Run: node tools/coverage.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
const D = JSON.parse(readFileSync('public/data/places.json')), url = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0];
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
const at = (lon, lat, z) => { const n = 2 ** z, s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n].map(Math.floor); };
const tile = async (z, x, y) => { for (let i = 0; ; i++) try { const r = await fetch(url.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(12000) }); if (r.status === 404 || r.status === 204) return {}; if (!r.ok) throw new Error(r.status); return new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer()))).layers; } catch (e) { if (i > 1) throw e; await new Promise((q) => setTimeout(q, 1500)); } };
const has = (t, l) => (t[l]?.length ?? 0) > 0, out = {}, jobs = [...D.countries];
async function one(c) {
  const city = D.cities.filter((q) => c.p.some((p) => inside(p, q[1], q[2]))).sort((a, b) => b[3] - a[3])[0], big = c.p.reduce((a, b) => (a.length > b.length ? a : b)); let m = 0, k = 0; for (let i = 0; i < big.length; i += 2) { m += big[i]; k += big[i + 1]; }
  const p = city ? [city[1], city[2]] : [m / big.length * 2, Math.max(-84, k / big.length * 2)], [x, y] = at(...p, 14), r = { city: city?.[0] ?? null, buildings: 0, roads: 0, water: 0, green: 0, airports: 0, bridges: 0, names: 0, shops: 0 };
  const add = (t) => { r.buildings |= has(t, 'building'); r.roads |= has(t, 'transportation'); r.water |= has(t, 'water') || has(t, 'waterway'); r.green |= has(t, 'park') || has(t, 'landcover'); r.airports |= has(t, 'aeroway'); r.names |= has(t, 'transportation_name'); for (let i = 0; !r.shops && t.poi && i < t.poi.length; i++) if (t.poi.feature(i).properties.name) r.shops = 1; const l = t.transportation; for (let i = 0; !r.bridges && l && i < l.length; i++) if (l.feature(i).properties.brunnel === 'bridge') r.bridges = 1; };
  add(await tile(14, x, y)); add(await tile(10, ...at(...p, 10)));
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!r.buildings || !r.roads) add(await tile(14, x + a, y + b));
  out[c.n] = r;
}
const failed = []; await Promise.all(Array.from({ length: 5 }, async () => { for (let c; (c = jobs.pop());) await one(c).catch((e) => failed.push(c.n + ' ' + e.message)); }));
const n = D.countries.length, sum = Object.fromEntries(['buildings', 'roads', 'water', 'green', 'airports', 'bridges', 'names', 'shops'].map((k) => [k, Object.values(out).filter((r) => r[k]).length]));
console.log({ countries: n, checked: Object.keys(out).length, failed, ...sum }); for (const k in sum) console.log('without', k, Object.entries(out).filter(([, r]) => !r[k]).map(([c]) => c).join(', '));
if (!failed.length) writeFileSync('public/data/coverage.json', JSON.stringify({ checked: new Date().toISOString().slice(0, 10), countries: n, ...sum }));
