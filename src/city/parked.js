// Parked cars. Where cars may park is real (OpenStreetMap: parking along streets and the shapes of car parks). Which cars stand there is made up.
import { Vector3 } from '../core/babylon.js';
import { asker } from '../core/ask.js';
import { EXT, Z, tileDir } from '../world/tile.js';
import { FLAT, KINDS, PAINT, carPicture, cell, model } from './traffic.js';
import { fadeMaterial } from '../world/impostor.js';
import { mat } from '../world/models.js';
import { Q } from '../core/quality.js';

const N = 2 ** Z, CELL = 128, KEY = 2e6, at = (x, y) => Math.floor(x / CELL) * KEY + Math.floor(y / CELL);

export class Parked {
  constructor(scene, earth, city, traffic, rails, streets) { Object.assign(this, { scene, earth, city, traffic, rails, streets, tiles: new Map(), grid: new Map(), list: [], models: [], C: new Vector3(), t: 0, wait: 0, seen: -1, most: Q.lite ? 70 : Q.big ? 420 : 220, far: Q.lite ? 110 : Q.big ? 280 : 190 }); this.ask = asker(new Worker(new URL('./parkWorker.js', import.meta.url), { type: 'module' })); }
  async _load(x, y, k) {
    const T = { k, spots: [], done: false }; this.tiles.set(k, T); let text = await this.city.detail.saved(x, y, true); text ??= await this.city.detail.ask(x, y, true); if (this.tiles.get(k) !== T) return; if (text === null) { this.tiles.delete(k); return; }
    try { const { spots } = await this.ask({ text, x, y, left: this.traffic.on.left({ d: () => tileDir(x, y, EXT / 2, EXT / 2) }) }); if (this.tiles.get(k) !== T) return; T.spots = spots.map((s) => ({ ...s, col: PAINT[s.tone * PAINT.length | 0], ok: undefined, due: 0 })); } catch (e) { if (import.meta.env.DEV) console.warn('Parked cars:', e.message); }
    T.done = true; for (const s of T.spots) { const c = at(s.x, s.y); if (this.grid.has(c)) this.grid.get(c).push(s); else this.grid.set(c, [s]); }
  }
  _drop(T) { this.tiles.delete(T.k); const gone = new Set(T.spots); if (gone.size) for (const [c, l] of this.grid) { const n = l.filter((s) => !gone.has(s)); if (n.length === l.length) continue; if (n.length) this.grid.set(c, n); else this.grid.delete(c); } }
  /** Puts a car on the ground, or says that there is no room: a house, a road, a track, a tree or water is in the way. Undefined while the map around it is not loaded. */
  _check(s, unit) {
    const k = Math.floor(s.x / EXT) * N + Math.floor(s.y / EXT); if (this.city.tiles.get(k)?.level !== 2 || !this.traffic.tiles.has(k)) return undefined; const K = KINDS[s.k], a = K.len / 2 / unit, b = K.half / unit, P = (f, r) => [s.x + s.dx * f * a - s.dy * r * b, s.y + s.dy * f * a + s.dx * r * b], ends = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([f, r]) => { const d = new Vector3(...tileDir(0, 0, ...P(f, r))), g = this.earth.ground(d); if (g.liquid) s.wet = true; return d.scaleInPlace(g.r); }); if (s.wet) return false;
    const [A, B, D, E] = ends; s.f = A.subtract(B).normalize(); const r = D.subtract(E); s.u = Vector3.Cross(s.f, r).normalize(); s.r = Vector3.Cross(s.u, s.f); s.c = A.add(B).addInPlace(D).addInPlace(E).scaleInPlace(0.25); if (s.ok) return true;
    const d = s.c.normalizeToNew(), R = s.c.length(); if (s.f.dot(d) ** 2 > 0.08 || s.r.dot(d) ** 2 > 0.05 || this.city.deck(d, R + 40)) return false; for (const p of [s.c, ...ends]) if (this.city.inside(p.normalizeToNew(), R + 1)) return false;
    const pts = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([f, r]) => P(f, r)), near = (ax, ay, bx, by, m) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1; return pts.some(([x, y]) => { const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)); return Math.hypot(ax + dx * t - x, ay + dy * t - y) * unit < m; }); };
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { for (const { e } of this.traffic.grid.get(cell(s.x, s.y) + i * KEY + j) ?? []) { if (e.kind === 'tunnel') continue; const p = e.p; for (let q = 2; q < p.length; q += 2) if (near(p[q - 2], p[q - 1], p[q], p[q + 1], e.w / 2)) return false; } for (const q of this.rails.grid.get((Math.floor(s.x / 64) + i) * KEY + Math.floor(s.y / 64) + j) ?? []) if (near(q.a.x, q.a.y, q.b.x, q.b.y, 1.9)) return false; }
    if (s.lot && this.streets.kind(d) === 1) return false; // the lanes of a car park stay free
    for (const g of this.city.groves) { const x = s.c.x - g.C.x, y = s.c.y - g.C.y, z = s.c.z - g.C.z; if ((x - g.mid.x) ** 2 + (y - g.mid.y) ** 2 + (z - g.mid.z) ** 2 > (g.rad + 6) ** 2) continue; const S = g.solids; for (let i = 0; i < S.length; i += 4) { const w = S[i + 3], px = S[i] - x, py = S[i + 1] - y, pz = S[i + 2] - z; if (w <= 0 || px * px + py * py + pz * pz > 36) continue; if (Math.abs(px * s.r.x + py * s.r.y + pz * s.r.z) < K.half + w && Math.abs(px * s.f.x + py * s.f.y + pz * s.f.z) < K.len / 2 + w) return false; } }
    return true;
  }
  clear() { if (this.list.length) { this.list = []; this.models.forEach((M) => { M.setEnabled(false); M.flat?.setEnabled(false); }); } }
  /** `me` is the player, counted from the Earth's centre. `avoid` are big things that already stand there: [place, radius]. */
  update(dt, me, alt, below, avoid, frame) {
    this.t += dt; const p = this.traffic.tunnels._spot(me.normalizeToNew()); if (!p || alt > 500 || below) { this.clear(); return; } const [X, Y, unit] = p;
    if (frame % 30 === 13) {
      const fx = X / EXT, fy = Y / EXT, tx = Math.floor(fx), ty = Math.floor(fy); for (const T of [...this.tiles.values()]) if (Math.max(Math.abs(Math.floor(T.k / N) - tx), Math.abs(T.k % N - ty)) > 1) this._drop(T);
      if (this.city.detail.ready) { let best = null; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const x = tx + a, y = ty + b, k = x * N + y, e = Math.hypot(Math.max(0, x - fx, fx - x - 1), Math.max(0, y - fy, fy - y - 1)); if (y >= 0 && y < N && x >= 0 && x < N && e < 0.13 && !this.tiles.has(k) && typeof this.city.tiles.get(k)?.extra === 'string' && (!best || e < best.e)) best = { e, x, y, k }; } if (best) this._load(best.x, best.y, best.k); } // the street details come first
    }
    if (!this.grid.size) return; if (this.models.length < 4) { if (!this.paint) { this.paint = mat(this.scene, 'parkedPaint', '#ffffff', { spec: 0.45, power: 70 }); if (this.pictures) fadeMaterial(this.paint); } const [m, lamp] = model(this.scene, KINDS[this.models.length], this.paint, this.paint); lamp.dispose(); m.name = 'parked'; m.at = new Float32Array(this.most * 16); m.col = new Float32Array(this.most * 4); m.thinInstanceSetBuffer('matrix', m.at, 16, false); m.thinInstanceSetBuffer('color', m.col, 4, false); if (this.pictures) { m.key = carPicture(this.pictures, this.models.length, m); m.flat = this.pictures.layer(m.key, { matrices: m.at, tints: m.col, near: FLAT }); } this.models.push(m); return; }
    if (this.seen !== this.city.version) { this.seen = this.city.version; for (const l of this.grid.values()) for (const s of l) { s.ok = undefined; s.due = 0; } }
    if ((this.wait -= dt) < 0) { // the nearest ones
      this.wait = 0.5; const R = this.far / unit, r = Math.ceil(R / CELL), cx = Math.floor(X / CELL), cy = Math.floor(Y / CELL), l = []; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (const s of this.grid.get((cx + i) * KEY + cy + j) ?? []) { s.e = Math.hypot(s.x - X, s.y - Y); if (s.e < R && s.ok !== false) l.push(s); } this.near = l.sort((a, b) => a.e - b.e).slice(0, this.most * 1.3 | 0); this.fresh = true;
    }
    let left = 10; for (const s of this.near ?? []) { if (!left) break; if (s.ok === false || s.due > this.t) continue; left--; const had = s.c; s.ok = this._check(s, unit); s.due = this.t + (s.ok === undefined ? 1 : had ? 9 : 3); }
    if (!this.fresh) return; this.fresh = false; this.C.copyFrom(me); this.list = []; const n = [0, 0, 0, 0];
    for (const s of this.near) { if (!s.ok || !s.c || this.list.length >= this.most || avoid.some(([v, w]) => Vector3.DistanceSquared(v, s.c) < (w + 2) ** 2)) continue; this.list.push(s); const M = this.models[s.k], i = n[s.k]++; M.at.set([s.r.x, s.r.y, s.r.z, 0, s.u.x, s.u.y, s.u.z, 0, s.f.x, s.f.y, s.f.z, 0, s.c.x - me.x, s.c.y - me.y, s.c.z - me.z, 1], i * 16); M.col.set([...s.col, 1], i * 4); }
    this.models.forEach((M, k) => { if (M.flat) this.pictures.commit(M.flat, n[k]); M.setEnabled(n[k] > 0); if (n[k]) { M.thinInstanceBufferUpdated('matrix'); M.thinInstanceBufferUpdated('color'); M.thinInstanceCount = n[k]; } });
  }
  draw(focus) { if (this.list.length) for (const M of this.models) { this.earth.pos.subtractToRef(focus, M.position).addInPlace(this.C); if (!M.flat) continue; M.flat.position.copyFrom(M.position); const ready = this.pictures.ready(M.key); M.impostorNear = ready ? FLAT : 0; if (ready && M.isEnabled() && !M.flat.isEnabled()) this.pictures.commit(M.flat, M.thinInstanceCount); } }
  get meshes() { return this.models.filter((M) => M.isEnabled()); }
  /** The push that keeps something `w` metres wide out of the parked cars, or null. */
  push(p, w) { for (const s of this.list) { if (Vector3.DistanceSquared(p, s.c) > 40) continue; const K = KINDS[s.k], v = p.subtract(s.c), x = v.dot(s.r), y = v.dot(s.u), z = v.dot(s.f), a = K.half + w - Math.abs(x), b = K.len / 2 + w - Math.abs(z); if (a > 0 && b > 0 && y > -1.5 && y < 1.6) return a < b ? s.r.scale(x < 0 ? -a : a) : s.f.scale(z < 0 ? -b : b); } return null; }
}
