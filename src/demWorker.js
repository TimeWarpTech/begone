// Unpacks an elevation map. Each height is stored as the difference from what its neighbours suggest, then compressed.
onmessage = async ({ data: { id, name } }) => {
  try {
    const r = await fetch(`/dem/${name}.dem`); if (!r.ok) throw new Error(r.status); const b = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    const N = b.length / 2, W = Math.round(Math.sqrt(N * 2)), v = new Int16Array(self.crossOriginIsolated ? new SharedArrayBuffer(b.length) : new ArrayBuffer(b.length));
    for (let i = 0; i < N; i++) { const z = b[i] | b[N + i] << 8, d = z >>> 1 ^ -(z & 1), x = i % W, l = x ? v[i - 1] : 0, u = i >= W ? v[i - W] : 0; v[i] = d + l + u - (x && i >= W ? v[i - W - 1] : 0); }
    postMessage({ id, v }, self.crossOriginIsolated ? [] : [v.buffer]);
  } catch (e) { postMessage({ id, error: e.message }); }
};
