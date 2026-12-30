// Real buildings from OpenStreetMap, loaded around you while you are low over the Earth.
import { Vector3 } from '../core/babylon.js';
import { breath, solid } from '../world/solid.js';
import { Q, World } from '../core/quality.js';
import { cityMaterial } from '../world/shaders.js';
import { put } from '../world/planet.js';
import { Detail } from './detail.js';
import { gateAt, gateGrid } from './gates.js';
import { HIGH, deckHeight, onPlatform } from './station.js';
import { CLEAR } from '../world/landmarks.js';
import { lonLatOf, mercator } from '../world/terrain.js';
import { Z, EXT, tileDir } from '../world/tile.js';

const SOURCE = 'https://tiles.openfreemap.org/planet', N = 2 ** Z, CELL = 128, CELLS = EXT / CELL, NEAR = 1, WIDE = 2;
export class City {
  constructor(scene, earth, pool, elevation) {
    Object.assign(this, { scene, earth, pool, elevation, tiles: new Map(), version: 0, failed: false, busy: 0, url: null });
    this.detail = new Detail(); this.near = cityMaterial(scene, earth.def, false); this.far = cityMaterial(scene, earth.def, true); this.materials = [this.near, this.far];
    earth.city = this; earth.blocked = (d) => this.inside(d);
  }

  async _source() { return this.url ??= (async () => { const r = await fetch(SOURCE, { signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error(r.status); return (await r.json()).tiles[0]; })().catch((e) => { this.url = null; throw e; }); }

  /** The map data of one square. The squares beside it need it too, so the last ones are kept. */
  _bytes(url, x, y) {
    const k = x * N + y, m = this.bytes ??= new Map(); let p = m.get(k); if (p) { m.delete(k); m.set(k, p); return p; }
    p = (async () => { const r = await fetch(url.replace('{z}', Z).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(15000) }); if (!r.ok && r.status !== 404 && r.status !== 204) throw new Error(r.status); return r.ok ? r.arrayBuffer() : new ArrayBuffer(0); })();
    p.catch(() => m.delete(k)); m.set(k, p); if (m.size > 40) m.delete(m.keys().next().value); return p;
  }
  /** Loads one tile: only tall buildings when it is far, everything with footprints when it is near. */
  _load(x, y, full) {
    const k = x * N + y; let t = this.tiles.get(k); if (!t) this.tiles.set(k, t = { x, y, k, meshes: [], level: 0, want: 0, retry: 0 });
    const level = full ? 2 : 1; if (t.want >= level || performance.now() < t.retry) return t.job ?? null; t.want = level; this.busy++;
    return t.job = (async () => {
      const dir = new Vector3(...tileDir(x, y, EXT / 2, EXT / 2)), [url] = await Promise.all([this._source(), this.elevation.region(dir)]);
      const own = this._bytes(url, x, y), beside = full ? Promise.all([[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => (y + b < 0 || y + b >= N ? null : this._bytes(url, (x + a + N) % N, y + b).catch(() => null)))) : null, buf = await own; if (full) t.extra ??= await this.detail.saved(x, y); const photo = full && this.photo ? await Promise.race([this.photo(x, y), new Promise((r) => setTimeout(r, 3000, null))]) : null;
      const sides = await beside, d = await new Promise((done) => this.pool.run({ body: 'Earth', city: { x, y, full, buf, beside: sides, extra: t.extra, photo } }, done)); this.failed = false; if (this.tiles.get(k) !== t || t.level > level || t.level === level && !t.again) return; t.again = false;
      if (d.error) throw new Error(d.error);
      // A few milliseconds of work in each frame. The old houses stay until all new ones are there.
      const fresh = []; let t0 = performance.now(); for (const q of d.meshes) {
        if (fresh.length && performance.now() - t0 > 3) { await breath(); t0 = performance.now(); if (this.tiles.get(k) !== t || t.level > level) { fresh.forEach((m) => m.dispose()); return; } }
        const m = solid('city', this.scene, q); m.hasVertexAlpha = false; m.isPickable = false; m.material = this.far; m.flock = true; m.box = q.box; m.setEnabled(false); fresh.push(m);
      }
      if (d.foot && performance.now() - t0 > 2) { await breath(); if (this.tiles.get(k) !== t || t.level > level) { fresh.forEach((m) => m.dispose()); return; } }
      this._drop(t); t.groves = null; t.C = new Vector3(...d.C); t.level = level;
      t.meshes = fresh;
      t.lights = d.lights; if (d.foot) { t.foot = d.foot; this._index(t); this._grow(t, d); t.shops = d.shops.map(([name, kind, a, r, n, w]) => ({ name, kind, d: new Vector3(...a), r, n: new Vector3(...n), w })); this.version++; }
    })().catch((e) => { if (![...this.tiles.values()].some((q) => q.level)) this.failed = true; t.want = t.level; t.retry = performance.now() + 8000; if (d3) console.warn('Buildings:', e.message); }).finally(() => { this.busy--; });
  }
  /** Bridges to stand on, and the forests and parks of this tile. */
  _grow(t, d) {
    t.slabs = d.slabs; t.gates = d.gates; t.gateGrid = gateGrid(d.gates);
    t.decks = d.decks; t.deckGrid = new Map(); for (let i = 0; i < d.decks.length; i += 7) { const [ax, ay, bx, by, , , w] = d.decks.subarray(i, i + 7); for (let a = Math.floor((Math.min(ax, bx) - w) / CELL); a <= Math.floor((Math.max(ax, bx) + w) / CELL); a++) for (let c = Math.floor((Math.min(ay, by) - w) / CELL); c <= Math.floor((Math.max(ay, by) + w) / CELL); c++) { const k = a * CELLS + c; if (t.deckGrid.has(k)) t.deckGrid.get(k).push(i); else t.deckGrid.set(k, [i]); } }
    t.wooded = d.woods.any; t.groves = d.woods.groves.map((g) => { const C = new Vector3(...g.C); return { C, reach: g.reach || 0, mid: new Vector3(...g.mid), rad: g.rad, solids: new Float32Array(g.solids), props: Object.entries(g.kinds).map(([k, b]) => this.earth.plant(k, b)) }; });
  }
  /** Asks for the small things of the piece of city you are in, then builds that piece again with them. */
  _details(p) {
    if (!this.detail.ready) return; let best = null, near = 0.35; for (const t of this.tiles.values()) { if (t.level < 2 || typeof t.extra === 'string' || t.asking) continue; const x = ((p.x + p.px / EXT - t.x + N * 1.5) % N) - N / 2, y = p.y + p.py / EXT - t.y, e = Math.hypot(Math.max(0, -x, x - 1), Math.max(0, -y, y - 1)); if (e < near) { near = e; best = t; } }
    if (!best) return; best.asking = true; this.detail.ask(best.x, best.y).then((text) => { best.asking = false; if (text === null || this.tiles.get(best.k) !== best) return; best.extra = text; if (text.length > 20) { best.again = true; best.want = 1; this._load(best.x, best.y, true); } });
  }
  _drop(t) { t.meshes.forEach((m) => m.dispose()); t.groves?.forEach((g) => g.props.forEach((p) => this.earth.discard(p))); }
  /** Radius of the deck of one bridge: the one whose middle runs through this spot in this direction. 0 if there is none. */
  deckOf(d, dx, dy) {
    const p = this._at(d), t = p && this.tiles.get(p.x * N + p.y); let best = 0, m = 3;
    for (const i of t?.deckGrid?.get(Math.floor(p.px / CELL) * CELLS + Math.floor(p.py / CELL)) ?? []) { const D = t.decks, ax = D[i], ay = D[i + 1], ex = D[i + 2] - ax, ey = D[i + 3] - ay, l = Math.hypot(ex, ey) || 1, k = Math.min(1, Math.max(0, ((p.px - ax) * ex + (p.py - ay) * ey) / (l * l))), e = Math.hypot(ax + ex * k - p.px, ay + ey * k - p.py); if (e < m && Math.abs(ex * dx + ey * dy) / l > 0.8) { m = e; best = D[i + 4] + (D[i + 5] - D[i + 4]) * k; } } return best;
  }
  /** Radius of the highest bridge deck at or below `r` here, or 0. */
  deck(d, r) {
    const p = this._at(d); if (!p) return 0; const t = this.tiles.get(p.x * N + p.y); let best = 0;
    for (const i of t?.deckGrid?.get(Math.floor(p.px / CELL) * CELLS + Math.floor(p.py / CELL)) ?? []) { const D = t.decks, ax = D[i], ay = D[i + 1], dx = D[i + 2] - ax, dy = D[i + 3] - ay, k = Math.min(1, Math.max(0, ((p.px - ax) * dx + (p.py - ay) * dy) / (dx * dx + dy * dy || 1))), h = D[i + 4] + (D[i + 5] - D[i + 4]) * k; if (h <= r && h > best && Math.hypot(ax + dx * k - p.px, ay + dy * k - p.py) <= D[i + 6]) best = h; } return best;
  }
  /** Radius of the station platform here, if it is at or below `r`, or 0. */
  slab(d, r) {
    const p = this._at(d), t = p && this.tiles.get(p.x * N + p.y); let best = 0; for (const l of t?.slabs ?? []) { if (!onPlatform([l], p.px, p.py)) continue; const h = (l.high ? deckHeight(l.S, p.px, p.py, t.foot.unit) : this.earth.ground(d).r) + HIGH; if (h <= r && h > best) best = h; } return best;
  }
  _index(t) {
    const { items, rings, pts } = t.foot; t.grid = new Map(); t.box = new Float32Array(items.length / 5 * 4);
    for (let b = 0; b < items.length / 5; b++) {
      const s = rings[items[b * 5] * 2], n = rings[items[b * 5] * 2 + 1]; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = s; i < s + n; i++) { x0 = Math.min(x0, pts[i * 2]); x1 = Math.max(x1, pts[i * 2]); y0 = Math.min(y0, pts[i * 2 + 1]); y1 = Math.max(y1, pts[i * 2 + 1]); } t.box.set([x0, y0, x1, y1], b * 4);
      for (let i = Math.floor(x0 / CELL); i <= Math.min(CELLS - 1, Math.floor(x1 / CELL)); i++) for (let j = Math.floor(y0 / CELL); j <= Math.min(CELLS - 1, Math.floor(y1 / CELL)); j++) { const c = i * CELLS + j; if (t.grid.has(c)) t.grid.get(c).push(b); else t.grid.set(c, [b]); }
    }
  }
  _at(d) { const [lon, lat] = lonLatOf(d.x, d.y, d.z); if (Math.abs(lat) > 84) return null; const [u, v] = mercator(lon, lat), x = Math.floor(u * N) % N, y = Math.floor(v * N); return { x, y, px: (u * N - Math.floor(u * N)) * EXT, py: (v * N - y) * EXT }; }
  /** Distance in metres from a point to a building's outline (negative inside), and the way out. */
  _edge(t, b, x, y) {
    const { items, rings, pts, unit } = t.foot; let inside = false, best = 1e18, ox = 0, oy = 0;
    for (let r = items[b * 5]; r < items[b * 5] + items[b * 5 + 1]; r++) { const s = rings[r * 2], n = rings[r * 2 + 1];
      for (let i = 0, j = n - 1; i < n; j = i++) { const ax = pts[(s + j) * 2], ay = pts[(s + j) * 2 + 1], bx = pts[(s + i) * 2], by = pts[(s + i) * 2 + 1]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside; const dx = bx - ax, dy = by - ay, k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), qx = ax + dx * k - x, qy = ay + dy * k - y, l = qx * qx + qy * qy; if (l < best) { best = l; ox = qx; oy = qy; } } }
    const l = Math.sqrt(best) || 1e-6, s = inside ? 1 : -1; return { d: l * unit * -s, x: ox / l * s, y: oy / l * s };
  }
  /** Visits every building within `m` metres of a direction. */
  _each(d, m, fn) {
    const p = this._at(d); if (!p) return;
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
      const t = this.tiles.get((((p.x + a) % N) + N) % N * N + p.y + c); if (!t?.foot) continue; const x = p.px - a * EXT, y = p.py - c * EXT, e = m / t.foot.unit; if (x < -e || y < -e || x > EXT + e || y > EXT + e) continue; const seen = new Set();
      for (let i = Math.max(0, Math.floor((x - e) / CELL)); i <= Math.min(CELLS - 1, Math.floor((x + e) / CELL)); i++) for (let j = Math.max(0, Math.floor((y - e) / CELL)); j <= Math.min(CELLS - 1, Math.floor((y + e) / CELL)); j++) for (const b of t.grid.get(i * CELLS + j) ?? []) {
        if (seen.has(b)) continue; seen.add(b); const o = b * 4, B = t.box; if (x < B[o] - e || y < B[o + 1] - e || x > B[o + 2] + e || y > B[o + 3] + e) continue; const q = this._edge(t, b, x, y); if (q.d > m) continue;
        const I = t.foot.items; let top = I[b * 5 + 3]; const s = I[b * 5 + 4], g = Math.abs(s); if (g) top = g + (top - g) * Math.min(1, Math.max(0, -q.d) / (Math.min(B[o + 2] - B[o], B[o + 3] - B[o + 1]) * t.foot.unit / 2)); fn(q, I[b * 5 + 2], top, s < 0);
      }
    }
  }
  /** Radius of the highest roof at or below `r` under this spot, or 0. */
  roof(d, r) { let best = Math.max(this.deck(d, r), this.slab(d, r)); this._each(d, 0, (q, bot, top) => { if (top <= r && top > best) best = top; }); return best; }
  /** The street through a building at this spot, if any. */
  _gate(d) { const p = this._at(d), t = p && this.tiles.get(p.x * N + p.y); return t?.gates?.length ? gateAt(t.gates, t.gateGrid, p.px, p.py) : null; }
  /** Is this point (radius r) inside a building? Without r: is the ground here built over? */
  inside(d, r) { let hit = false; this._each(d, 0, (q, bot, top) => { if (r === undefined || r > bot && r < top) hit = true; }); if (hit && r !== undefined) { const g = this._gate(d); if (g && g.over < 0 && r < g.top) return false; } return hit; }
  _unit(d) { return 40075017 * Math.sqrt(1 - d.y * d.y) / N / EXT; }
  /** Metres to the nearest building, at most `max`. */
  room(d, max) { let best = max; this._each(d, max, (q) => { best = Math.min(best, q.d); }); return best; }
  /** The push needed to keep something `w` metres wide out of walls between radii lo and hi, or null. */
  push(d, lo, hi, w) { let best = null; this._each(d, w, (q, bot, top, slope) => { if (slope || top <= lo || bot >= hi) return; if (!best || q.d < best.d) best = q; }); if (!best) return null; const l = Math.hypot(d.x, d.z), gate = this._gate(d);
    if (gate && lo - 0.9 < gate.top - 1.5) { const u = this._unit(d), over = gate.over * u + w; if (over <= 0) return null; if (best.d < 0 && over < w + 3) { const e = Math.hypot(gate.x, gate.y) || 1, m = (over + 0.02) / e; return new Vector3(-d.z / l, 0, d.x / l).scale(gate.x * m).add(new Vector3(-d.y * d.x / l, l, -d.y * d.z / l).scale(-gate.y * m)); } }
    const k = w - best.d; return new Vector3(-d.z / l, 0, d.x / l).scale(best.x * k).add(new Vector3(-d.y * d.x / l, l, -d.y * d.z / l).scale(-best.y * k)); }

  /** Loads everything within reach of one spot, for starting there. */
  around(d) { const p = this._at(d); if (!p) return null; const all = []; for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) if (p.px + a * -EXT < EXT + 600 && p.px + a * -EXT > -600 && p.py + c * -EXT < EXT + 600 && p.py + c * -EXT > -600) all.push(this._load((p.x + a + N) % N, p.y + c, true)); return Promise.all(all); }

  update(d, alt, speed, focus, cam, frame) {
    const p = this._at(d); if (p && frame % 10 === 0 && alt < 9000 && speed < 1500) {
      const want = [], W = Q.ring; for (let a = -W; a <= W; a++) for (let c = -W; c <= W; c++) want.push([(p.x + a + N) % N, p.y + c, Math.max(Math.abs(a), Math.abs(c)), Math.hypot(a + 0.5 - p.px / EXT, c + 0.5 - p.py / EXT)]);
      want.sort((a, b) => a[3] - b[3]); for (const [x, y, ring] of want) { if (this.busy >= 3) break; if (y >= 0 && y < N) this._load(x, y, ring <= NEAR && alt < 3500); }
    }
    if (p && frame % 30 === 7 && alt < 700 && speed < 150) this._details(p);
    this.casters = []; this.groves = [];
    for (const t of this.tiles.values()) {
      const dx = p ? Math.abs(((t.x - p.x + N * 1.5) % N) - N / 2) : 99, away = p ? Math.max(dx, Math.abs(t.y - p.y)) : 99;
      if (away > WIDE + 1 || alt > 14000) { this._drop(t); this.tiles.delete(t.k); if (t.foot) this.version++; continue; }
      if (!t.level) continue; const at = t.C.add(this.earth.pos).subtractInPlace(focus);
      for (const m of t.meshes) { m.setEnabled(true); put(m, at); const s = m.getBoundingInfo().boundingSphere, e = Vector3.Distance(s.center.add(at), cam) - s.radius; m.near = Math.max(0, e); m.material = e < 90 ? this.near : this.far; if (e < Q.casters) this.casters.push(m); }
      for (const g of t.groves ?? []) { const c = g.C.add(this.earth.pos).subtractInPlace(focus), v = c.add(g.mid).subtractInPlace(cam), e = v.length() - g.rad, on = World.trees && e < (g.reach ? Q.small : Q.grove) && (e < 60 || this.earth.sees(v, g.rad)); if (!on && !g.on) continue; g.on = on; for (const p of g.props) { const m = this.earth.show(p, on, e > Q.lod, c); if (e < Q.casters) this.casters.push(m); } if (on && e < 60) this.groves.push(g); }
    }
    // Take away trees that grew where a building, a road or a river really is.
    let left = frame % 3 ? 0 : 3; if (left) for (const n of this.earth.live) { if (!left) break; if (!n.props || n.pruned === this.version + this.streets.version * 1e5 || !n.props.some((q) => q.isEnabled())) continue; n.pruned = this.version + this.streets.version * 1e5; left--; this._prune(n); }
  }
  hide() { this.groves = []; for (const t of this.tiles.values()) { t.meshes.forEach((m) => m.setEnabled(false)); t.groves?.forEach((g) => g.props.forEach((m) => this.earth.show(m, false))); } this.casters = []; }
  _prune(n) {
    const d = new Vector3(), open = (this.open ??= CLEAR.map(([a, b, r]) => { const u = a * Math.PI / 180, v = b * Math.PI / 180; return { d: new Vector3(Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)), r: r / 6371000 }; })).filter((q) => Vector3.Distance(q.d, n.C.normalizeToNew()) < 0.0005), test = (x, y, z) => { d.set(n.C.x + x, n.C.y + y, n.C.z + z).normalize(); return open.some((q) => Vector3.Distance(q.d, d) < q.r) || this.streets.paved(d) || this.room(d, 1.6) < 1.5; };
    const mapped = (x, y, z) => { d.set(n.C.x + x, n.C.y + y, n.C.z + z).normalize(); const p = this._at(d); return p && this.tiles.get(p.x * N + p.y)?.wooded; };
    for (const p of n.props) { if (p.built) continue; const tree = p.name !== 'rock'; const m = p.mats; let any = false; for (let i = 0; i < m.length; i += 16) if ((m[i] || m[i + 1] || m[i + 2]) && (tree && mapped(m[i + 12], m[i + 13], m[i + 14]) || test(m[i + 12], m[i + 13], m[i + 14]))) { m.fill(0, i, i + 12); any = true; } if (any) { p.thinInstanceSetBuffer('matrix', m, 16, true); p.low?.dispose(); p.low = null; p.flat?.dispose(); p.flat = null; } }
    const s = n.solids; for (let i = 0; i < s.length; i += 4) if (s[i + 3] > 0 && (mapped(s[i], s[i + 1], s[i + 2]) || test(s[i], s[i + 1], s[i + 2]))) s[i + 3] = -50;
  }
}
const d3 = import.meta.env.DEV;
