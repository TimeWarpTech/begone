// Turns NASA's daily picture of the sea ice into plain numbers: 0 = open water, 255 = the sea is fully covered.
import { readPng } from '../core/png.ts';
async function read(f) { const p = await readPng(f).catch(() => null); if (p) return p; const img = await createImageBitmap(new Blob([f]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), g = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height); }
onmessage = async ({ data: { id, pic, key } }) => {
  try {
    const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error(r.status); return r; }, [img, xml] = await Promise.all([get(pic).then((r) => r.arrayBuffer()).then(read), get(key).then((r) => r.text())]);
    const { width: W, height: H, data: d } = img, part = new Map();
    for (const [, rgb, from] of xml.matchAll(/<ColorMapEntry rgb="([\d,]+)" transparent="false"[^>]* value="[[(]([\d.]+)/g)) { const [r, G, b] = rgb.split(',').map(Number); part.set(r << 16 | G << 8 | b, Number(from)); } if (part.size < 50) throw new Error('No colour key');
    const v = new Uint8Array(W * H); let found = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i + 3] < 128) continue; const p = part.get(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); if (p === undefined) continue; found++; v[(H - 1 - y) * W + x] = Math.min(255, (p + 1) * 2.55); } // the first row becomes the south
    if (found < 2000) throw new Error('Empty picture');
    for (let y = H - 1, full = y; y > H - 40; y--) if (v.subarray(y * W, y * W + W).some((q) => q)) { full = y; for (let k = full + 1; k < H; k++) v.copyWithin(k * W, full * W, full * W + W); break; } // the satellites do not see the pole itself
    // The coarse picture leaves a gap along the coast. Closed ice reaches the shore, so it grows two steps into the gaps.
    for (let n = 0; n < 2; n++) { const a = v.slice(); for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (a[i]) continue; const q = Math.max(a[y * W + (x + 1) % W], a[y * W + (x + W - 1) % W], a[i + W], a[i - W]); if (q > 200) v[i] = q; } }
    postMessage({ id, W, H, v }, [v.buffer]);
  } catch (e) { postMessage({ id, error: String(e.message) }); }
};
