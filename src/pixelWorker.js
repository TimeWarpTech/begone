// Downloads and decodes map pictures away from the page, so slow computers do not stutter while flying.
const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true });
onmessage = async ({ data: { id, url, heights } }) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(r.status);
    const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); g.drawImage(b, 0, 0); b.close(); const d = g.getImageData(0, 0, 256, 256).data;
    if (!heights) { const a = new Uint8Array(d.buffer); postMessage({ id, a }, [a.buffer]); return; }
    const a = new Int16Array(self.crossOriginIsolated ? new SharedArrayBuffer(131072) : new ArrayBuffer(131072)); for (let i = 0; i < 65536; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round((d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768) * 3.5)));
    postMessage({ id, a }, self.crossOriginIsolated ? [] : [a.buffer]);
  } catch (e) { postMessage({ id, error: String(e.message) }); }
};
