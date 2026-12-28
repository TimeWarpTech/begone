// Real roads, rivers, parks, railways and runways: pictures laid on the ground in two sizes around the viewer.
import { Constants, RawTexture, Texture } from '@babylonjs/core';
import { lonLatOf, mercator } from './terrain.js';

const LEVELS = [16, 14], TOP = [2600, 13000], SIDE = 4, PX = 1024, MASK = 256;
export class Streets {
  constructor(scene, materials) {
    this.engine = scene.getEngine(); this.materials = materials; this.jobs = new Map(); this.n = 0; this.uploads = []; this.version = 0; this.blank = new Uint8Array(PX * PX * 4);
    this.layers = LEVELS.map((z, i) => { const t = new RawTexture(null, SIDE * PX, SIDE * PX, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Texture.BILINEAR_SAMPLINGMODE); t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; materials.forEach((m) => m.setTexture('uT' + i, t)); return { z, t, slot: new Array(SIDE * SIDE).fill(null), cx: -1, cy: -1, retry: 0 }; });
    this.worker = new Worker(new URL('./streetWorker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: d }) => { const q = this.jobs.get(d.id); this.jobs.delete(d.id); if (!q || q.l.slot[q.s] !== q) return; if (d.error) { q.l.slot[q.s] = null; q.l.retry = performance.now() + 8000; if (import.meta.env.DEV) console.warn('Streets:', d.error); return; } this.uploads.push([q, d]); };
  }
  _put(l, x, y, data) { this.engine.updateTextureData(l.t.getInternalTexture(), data, (x % SIDE) * PX, (y % SIDE) * PX, PX, PX); }
  /** How much of what is wanted here has arrived, 0 to 1. */
  get progress() { let a = 0, n = 0; for (const l of this.layers) if (l.on) for (const s of l.slot) { n++; if (s?.ready) a++; } return n ? a / n : 1; }
  update(d, h, speed) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z), off = Math.abs(lat) > 84, [u, v] = mercator(lon, Math.max(-84, Math.min(84, lat))), K = [];
    this.layers.forEach((l, i) => {
      l.on = !off && h < TOP[i]; const n = 2 ** l.z, U = u * n, V = v * n;
      if (l.on && speed < 1500) {
        const cx = Math.round(U), cy = Math.round(V);
        if (cx !== l.cx || cy !== l.cy || l.retry && performance.now() > l.retry) {
          l.cx = cx; l.cy = cy; l.retry = 0; const want = []; for (let a = -SIDE / 2; a < SIDE / 2; a++) for (let b = -SIDE / 2; b < SIDE / 2; b++) { const y = cy + b; if (y >= 0 && y < n) want.push([((cx + a) % n + n) % n, y, Math.hypot(cx + a + 0.5 - U, y + 0.5 - V)]); }
          for (const [x, y] of want.sort((p, q) => p[2] - q[2])) { const s = (y % SIDE) * SIDE + (x % SIDE); if (l.slot[s]?.x === x && l.slot[s].y === y) continue; const q = l.slot[s] = { l, s, x, y, ready: false }; this._put(l, x, y, this.blank); this.jobs.set(++this.n, q); this.worker.postMessage({ id: this.n, z: l.z, x, y }); }
        }
      }
      const near = Math.abs(U - l.cx) < SIDE / 2 && Math.abs(V - l.cy) < SIDE / 2, mod = (q) => ((q % SIDE) + SIDE) % SIDE; for (const m of this.materials) m.setVector4('uJ' + i, { x: U - l.cx, y: V - l.cy, z: n, w: l.on && near ? 1 : 0 }); K.push(mod(l.cx), mod(l.cy));
    });
    for (const m of this.materials) m.setVector4('uK', { x: K[0], y: K[1], z: K[2], w: K[3] });
    const up = this.uploads.shift(); if (up) { const [q, r] = up; if (q.l.slot[q.s] === q) { this._put(q.l, q.x, q.y, r.data); q.ready = true; q.mask = r.mask; if (r.mask) this.version++; } }
  }
  /** Is there a road, a railway or water at this spot? */
  paved(d) {
    const l = this.layers[0], [lon, lat] = lonLatOf(d.x, d.y, d.z); if (!l.on || Math.abs(lat) > 84) return false; const [u, v] = mercator(lon, lat), n = 2 ** l.z, U = u * n, V = v * n, x = Math.floor(U) % n, y = Math.floor(V), q = l.slot[(y % SIDE) * SIDE + (x % SIDE)];
    return !!(q?.mask && q.x === x && q.y === y && q.mask[Math.floor((V - y) * MASK) * MASK + Math.floor((U - Math.floor(U)) * MASK)]);
  }
}
