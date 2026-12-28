// Downloads and decodes map pictures away from the page, so slow computers do not stutter while flying.
import { ROCKS, apron, bare } from './ground.js';
const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true });
async function pixels(url) { const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(r.status); const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); g.drawImage(b, 0, 0); b.close(); return g.getImageData(0, 0, 256, 256).data; }
const raw = new Map();
/** Heights of one tile in metres. The last few are kept, because neighbours need each other's edges. */
function metres(tpl, z, x, y) {
  const n = 2 ** z; if (y < 0 || y >= n) return Promise.resolve(null); x = (x % n + n) % n; const k = z + '/' + x + '/' + y; let p = raw.get(k); if (p) { raw.delete(k); raw.set(k, p); return p; }
  p = pixels(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then((d) => { const a = new Float32Array(65536); for (let i = 0; i < 65536; i++) a[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; return a; }); p.catch(() => raw.delete(k)); raw.set(k, p); if (raw.size > 90) raw.delete(raw.keys().next().value); return p;
}
async function ground({ tpl, z, x, y }) {
  const a = await metres(tpl, z, x, y); if (z < 12) return a; const m = 156543.034 / 2 ** z * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / 2 ** z)))), { A } = apron(m), W = 256 + A * 2, h = new Float32Array(W * W);
  const near = await Promise.all([-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => (i || j ? metres(tpl, z, x + i, y + j).catch(() => null) : a))));
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const X = i - A, Y = j - A, u = X < 0 ? 0 : X > 255 ? 2 : 1, v = Y < 0 ? 0 : Y > 255 ? 2 : 1, t = near[v * 3 + u]; h[j * W + i] = t ? t[(Y & 255) * 256 + (X & 255)] : a[Math.min(255, Math.max(0, Y)) * 256 + Math.min(255, Math.max(0, X))]; }
  const n = 2 ** z * 256; return bare(h, W, m, ROCKS.map(([lon, lat, r]) => { const s = Math.sin(lat * Math.PI / 180); return [(lon / 360 + 0.5) * n - x * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - y * 256, r]; }).filter((q) => Math.abs(q[0]) < 400 && Math.abs(q[1]) < 400));
}
onmessage = async ({ data: { id, url, tile } }) => {
  try {
    if (url) { const a = new Uint8Array((await pixels(url)).buffer); postMessage({ id, a }, [a.buffer]); return; }
    const h = await ground(tile), shared = self.crossOriginIsolated, a = new Int16Array(shared ? new SharedArrayBuffer(131072) : new ArrayBuffer(131072)); for (let i = 0; i < 65536; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round(h[i] * 3.5)));
    postMessage({ id, a }, shared ? [] : [a.buffer]);
  } catch (e) { postMessage({ id, error: String(e.message) }); }
};
