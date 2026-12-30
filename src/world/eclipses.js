// The coming eclipses, worked out from the real orbits, and for each one a good city to see it from.
import { jdAt, spinAt } from '../core/clock.js';
import { moonAt, sunward, toEquator } from './orbits.js';
const SUN = 695700000, MOON = 1737400, EARTH = 6371000, RAD = Math.PI / 180, MIN = 60000, HOUR = 60 * MIN;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), sub = (a, b) => a.map((v, i) => v - b[i]), scale = (a, k) => a.map((v) => v * k);
/** Sun and Moon counted from the centre of the Earth, along its equator and pole, turning with it. */
function sky(t) { const jd = jdAt(t), g = spinAt(t), c = Math.cos(g), s = Math.sin(g), turn = (v) => { const [x, y, z] = toEquator(v); return [x * c + y * s, y * c - x * s, z]; }; return { S: turn(scale(sunward('Earth', jd), -1)), M: turn(moonAt('Moon', jd)) }; }
const ground = (lon, lat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
/** The moment within a few hours when `f` is smallest. */
function least(f, a, b) { for (let i = 0; i < 40; i++) { const p = a + (b - a) * 0.382, q = a + (b - a) * 0.618; if (f(p) < f(q)) b = q; else a = p; } return (a + b) / 2; }
/** How the Sun looks from a place: height, how deep the Moon stands in front of it, and the free part. */
function view(u, { S, M }) {
  const p = scale(u, EARTH), s = sub(S, p), m = sub(M, p), D = len(s), l = len(m), a = SUN / D, b = MOON / l, up = dot(s, u) / D, c = [s[1] * m[2] - s[2] * m[1], s[2] * m[0] - s[0] * m[2], s[0] * m[1] - s[1] * m[0]], sep = dot(s, m) > 0 ? Math.asin(Math.min(1, len(c) / D / l)) : 9;
  return { up, sep, a, b, full: sep <= Math.abs(a - b), part: Math.max(0, Math.min(1, (a + b - sep) / (2 * a))) };
}
function ofSun(t0, places) {
  const axis = (t) => { const { S, M } = sky(t), d = sub(M, S), k = -dot(M, d) / dot(d, d); return len(M.map((v, i) => v + d[i] * k)); }, t = least(axis, t0 - 16 * HOUR, t0 + 16 * HOUR), gap = axis(t) / EARTH; if (gap > 1.5) return null;
  const now = [], path = []; for (let q = t - 3.2 * HOUR; q <= t + 3.2 * HOUR; q += 4 * MIN) { const s = sky(q); now.push([q, s]); const d = sub(s.M, s.S), n = scale(d, 1 / len(d)), b = dot(s.M, n), c = dot(s.M, s.M) - EARTH * EARTH, w = b * b - c; if (w > 0) { const at = s.M.map((v, i) => v + n[i] * (-b - Math.sqrt(w))), u = scale(at, 1 / EARTH); path.push([q, u, view(u, s)]); } }
  const mid = path[path.length >> 1], kind = !mid ? 'part' : mid[2].b > mid[2].a ? 'total' : 'ring', worth = (v) => (v.full ? 3 + 0.8 * (1 - v.sep / Math.max(1e-9, Math.abs(v.a - v.b))) : v.part) + 0.7 * Math.min(0.8, v.up), some = []; let best = null;
  for (const [name, lon, lat, pop] of places.cities) { const u = ground(lon, lat); let top = null; for (const [q, s] of now) { if (dot(u, s.S) < 0.1 * len(s.S)) continue; const v = view(u, s); if (!top || v.sep - v.a < top.v.sep - top.v.a) top = { q, v }; } if (top && top.v.sep < top.v.a + top.v.b + 0.001) some.push({ name, lon, lat, pop, u, ...top }); }
  some.sort((a, b) => a.v.sep / a.v.a - b.v.sep / b.v.a); // the best ones once more, to the second
  for (const c of some.slice(0, 40)) { const q = least((x) => view(c.u, sky(x)).sep, c.q - 4 * MIN, c.q + 4 * MIN), v = view(c.u, sky(q)); if (v.up < 0.08 || !v.part) continue; const w = worth(v) + Math.min(0.25, Math.log10(1 + c.pop) * 0.08); if (!best || w > best.w) best = { ...c, w, q, v }; }
  if (kind !== 'part' && !best?.v.full) { const land = path.map((p) => ({ p, lon: Math.atan2(p[1][1], p[1][0]) / RAD, lat: Math.asin(p[1][2]) / RAD })).filter((p) => p.p[2].up > 0.05).map((p) => ({ ...p, at: places.at(p.lon, p.lat) })).sort((a, b) => b.at.land - a.at.land || b.p[2].up - a.p[2].up)[0]; if (land) best = { name: land.at.name, lon: land.lon, lat: land.lat, u: land.p[1], q: land.p[0] }; } // no city lies in the path
  if (!best) return null; const top = least((q) => view(best.u, sky(q)).sep, best.q - 8 * MIN, best.q + 8 * MIN); let from = top; while (from > top - 10 * MIN && view(best.u, sky(from)).full) from -= 5000;
  return { body: 'Sun', kind, t: top, from: from - 3 * MIN, name: best.name, lon: best.lon, lat: best.lat };
}
function ofMoon(t0, places) {
  const off = (t) => { const { S, M } = sky(t), s = scale(S, 1 / len(S)), z = dot(M, s); return len(M.map((v, i) => v - s[i] * z)); }, t = least(off, t0 - 16 * HOUR, t0 + 16 * HOUR), { S, M } = sky(t), l = len(M), dark = EARTH - l * (SUN - EARTH) / len(S), d = off(t); if (d - MOON > dark) return null;
  let best = null; for (const [name, lon, lat, pop] of places.cities) { const u = ground(lon, lat), up = dot(u, M) / l, sun = dot(u, S) / len(S); if (up < 0.4 || up > 0.85 || sun > -0.3) continue; const w = Math.log10(1 + pop) - Math.abs(up - 0.6); if (!best || w > best.w) best = { w, name, lon, lat }; }
  return best && { body: 'Moon', kind: d + MOON < dark ? 'total' : 'part', t, from: t - 2 * MIN, name: best.name, lon: best.lon, lat: best.lat };
}
/** One after the other, so that the picture never stops. `give` gets each eclipse as soon as it is known. */
export async function coming(from, days, places, give) {
  const month = 29.530588853 * 24 * HOUR, first = Date.UTC(2000, 0, 6, 18, 14), k0 = Math.floor((from - first) / month * 2) - 1;
  for (let k = k0; k < k0 + days / 29.53 * 2 + 3; k++) { const t0 = first + k * month / 2; let e = null; { const { S, M } = sky(t0), c = Math.abs(M[2] / len(M) - (k % 2 ? -1 : 1) * S[2] / len(S)); if (c < 0.16) e = k % 2 ? ofMoon(t0, places) : ofSun(t0, places); } if (e && e.t > from) give(e); await new Promise((r) => setTimeout(r, 0)); }
}
