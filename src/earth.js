import { RawTexture, Texture, Constants } from '@babylonjs/core';
import { faceDir, tileKey, TZ_MAX, zoomFor, lonLatOf, mercator } from './terrain.js';

const ELEV = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const PHOTO = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
const g2d = canvas.getContext('2d', { willReadFrequently: true });
async function pixels(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(r.status);
  const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  g2d.drawImage(b, 0, 0); b.close(); return g2d.getImageData(0, 0, 256, 256).data;
}

/** Real elevation, fetched as it is needed and shared with the terrain workers. */
export class Elevation {
  constructor(pool, store) { this.pool = pool; this.store = store; this.wait = new Map(); this.used = new Map(); this.failed = new Set(); this.n = 0; }
  _get(z, x, y) {
    const k = tileKey(z, x, y); this.used.set(k, ++this.n); if (this.store.has(k) || this.failed.has(k)) return null; if (this.wait.has(k)) return this.wait.get(k);
    const p = pixels(ELEV(z, x, y)).then((d) => {
      const buf = window.crossOriginIsolated ? new SharedArrayBuffer(131072) : new ArrayBuffer(131072), a = new Int16Array(buf);
      for (let i = 0; i < 65536; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round((d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768) * 3.5)));
      this.store.set(k, a); this.pool.tile('earth', k, a); this._trim();
    }).catch(() => { this.failed.add(k); setTimeout(() => this.failed.delete(k), 20000); }).finally(() => this.wait.delete(k));
    this.wait.set(k, p); return p;
  }
  _trim() { if (this.store.size < 650) return; const old = [...this.store.keys()].sort((a, b) => (this.used.get(a) ?? 0) - (this.used.get(b) ?? 0)).slice(0, 120); for (const k of old) { this.store.delete(k); this.used.delete(k); this.pool.tile('earth', k, null); } }
  _around(dirs, z) {
    const n = 2 ** z, keys = new Map(), m = 3 / 256;
    for (const d of dirs) { const [lon, lat] = lonLatOf(d[0], d[1], d[2]); if (Math.abs(lat) > 84.5) continue; const [u, v] = mercator(lon, lat); for (const a of [-m, m]) for (const b of [-m, m]) { const x = ((Math.floor(u * n + a) % n) + n) % n, y = Math.min(n - 1, Math.max(0, Math.floor(v * n + b))); keys.set(x * n + y, [x, y]); } }
    return [...keys.values()].map(([x, y]) => this._get(z, x, y)).filter(Boolean);
  }
  /** Resolves once the elevation needed to build a terrain tile has arrived (or failed). */
  forNode(f, l, i, j, cell, props) {
    const z = zoomFor(l, cell); if (!z && !props) return null; const S = 2 ** l, dirs = [];
    for (let a = 0; a <= 2; a++) for (let b = 0; b <= 2; b++) dirs.push(faceDir(f, (i + a / 2) / S * 2 - 1, (j + b / 2) / S * 2 - 1));
    const p = [...(z ? this._around(dirs, z) : []), ...(props ? this._around(dirs, TZ_MAX) : [])]; return p.length ? Promise.all(p) : null;
  }
  /** Loads the full detail around one direction, for choosing a landing spot. */
  region(d, tiles = 1) { const [lon, lat] = lonLatOf(d.x, d.y, d.z), [u, v] = mercator(lon, Math.max(-84, Math.min(84, lat))), n = 2 ** TZ_MAX, p = []; for (let a = -tiles; a <= tiles; a++) for (let b = -tiles; b <= tiles; b++) p.push(this._get(TZ_MAX, ((Math.floor(u * n) + a) % n + n) % n, Math.min(n - 1, Math.max(0, Math.floor(v * n) + b)))); return Promise.all(p); }
}

// Satellite photos as nested squares around the viewer: each level covers 4 times the width of the one before.
const LEVELS = [14, 12, 10, 8, 6], TOP = [16e3, 70e3, 280e3, 1.1e6, 4.5e6], SIDE = 8;
export class Photos {
  constructor(scene) {
    this.engine = scene.getEngine(); this.blank = new Uint8Array(256 * 256 * 4); this.busy = 0; this.queue = []; this.cache = new Map(); this.uploads = [];
    this.layers = LEVELS.map((z) => { const t = new RawTexture(null, SIDE * 256, SIDE * 256, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Texture.BILINEAR_SAMPLINGMODE); t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; return { z, t, slot: new Array(SIDE * SIDE).fill(null), cx: -1, cy: -1, on: false }; });
    for (const l of this.layers) l.t.update(new Uint8Array(SIDE * SIDE * 256 * 256 * 4));
  }
  _put(l, x, y, data) { this.engine.updateTextureData(l.t.getInternalTexture(), data, (x % SIDE) * 256, (y % SIDE) * 256, 256, 256); }
  _load() {
    while (this.busy < 10 && this.queue.length) {
      const q = this.queue.shift(); if (!q.l.on || q.l.slot[q.s] !== q.k) continue; this.busy++;
      pixels(PHOTO(q.l.z, q.x, q.y)).then((d) => { const a = new Uint8Array(d); this.cache.set(q.k, a); if (this.cache.size > 260) this.cache.delete(this.cache.keys().next().value); this.uploads.push([q, a]); }).catch(() => { q.l.slot[q.s] = null; q.l.retry = performance.now() + 5000; }).finally(() => { this.busy--; });
    }
  }
  update(dir, h, materials) {
    const [lon, lat] = lonLatOf(dir.x, dir.y, dir.z), [u, v] = mercator(lon, Math.max(-84.9, Math.min(84.9, lat)));
    this.layers.forEach((l, i) => {
      l.on = h < TOP[i]; const n = 2 ** l.z;
      if (l.on) {
        const cx = Math.round(u * n), cy = Math.round(v * n);
        if (cx !== l.cx || cy !== l.cy || l.retry && performance.now() > l.retry) {
          l.cx = cx; l.cy = cy; l.retry = 0; const want = [];
          for (let a = -SIDE / 2; a < SIDE / 2; a++) for (let b = -SIDE / 2; b < SIDE / 2; b++) { const y = cy + b; if (y >= 0 && y < n) want.push([((cx + a) % n + n) % n, y, Math.hypot(a + 0.5, b + 0.5)]); }
          for (const [x, y, d] of want.sort((p, q) => p[2] - q[2])) { const s = (y % SIDE) * SIDE + (x % SIDE), k = `${l.z}/${x}/${y}`; if (l.slot[s] === k) continue; l.slot[s] = k; const c = this.cache.get(k); if (c) this._put(l, x, y, c); else { this._put(l, x, y, this.blank); this.queue.push({ l, s, k, x, y }); } }
        }
      }
      for (const m of materials) m.setVector4('uI' + i, { x: n, y: l.cx, z: l.cy, w: l.on ? 1 : 0 });
    });
    for (let i = 0; i < 4 && this.uploads.length; i++) { const [q, a] = this.uploads.shift(); if (q.l.slot[q.s] === q.k) this._put(q.l, q.x, q.y, a); }
    this._load();
  }
}

/** Country, sea and city names. */
export class Places {
  constructor(d) {
    Object.assign(this, d); const box = (p) => { let a = 999, b = 999, c = -999, e = -999; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); e = Math.max(e, p[i + 1]); } return [a, b, c, e]; };
    for (const q of [...this.countries, ...this.seas]) q.b = q.p.map(box);
  }
  _in(list, lon, lat) {
    for (const q of list) for (let k = 0; k < q.p.length; k++) { const b = q.b[k]; if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue; const p = q.p[k]; let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > lat) !== (p[j + 1] > lat) && lon < (p[j] - p[i]) * (lat - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; if (c) return q; }
    return null;
  }
  at(lon, lat) {
    const c = this._in(this.countries, lon, lat); if (c) return { name: c.n, area: c.c === c.n ? '' : c.c.replace(' (open ocean)', ''), continent: c.c, land: true };
    const s = this._in(this.seas, lon, lat), title = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (q) => q.toUpperCase()); return { name: s ? title(s.n) : lat < -60 ? 'Southern Ocean' : 'Open sea', area: '', continent: null, land: false };
  }
  near(lon, lat, km = 400, n = 3) { const c = Math.cos(lat * Math.PI / 180); return this.cities.map((q) => ({ name: q[0], lon: q[1], lat: q[2], pop: q[3], d: Math.hypot((((q[1] - lon) % 360 + 540) % 360 - 180) * c, q[2] - lat) * 111.2 })).filter((q) => q.d < km).sort((a, b) => a.d - b.d).slice(0, n); }
}
