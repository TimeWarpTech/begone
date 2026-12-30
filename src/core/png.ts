/** Reads plain PNG pictures (heights, sea ice) without a canvas. In Safari every canvas, also in a worker, needs one shared drawing process, and Safari stops the whole game when that gets stuck. Returns red, green, blue and alpha, or null for a kind it does not know. */
export type Picture = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };
export async function readPng(buf: ArrayBuffer): Promise<Picture | null> {
  const b = new Uint8Array(buf),
    D = new DataView(buf);
  if (b.length < 45 || D.getUint32(0) !== 0x89504e47) return null;
  const W = D.getUint32(16),
    H = D.getUint32(20),
    channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 6: 4 },
    n = channels[b[25]],
    map = b[25] === 3;
  if (b[24] !== 8 || !n || b[28]) return null;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let colours: Uint8Array<ArrayBuffer> | null = null,
    clear: Uint8Array<ArrayBuffer> | null = null;
  for (let p = 8; p + 12 <= b.length; ) {
    const l = D.getUint32(p),
      k = D.getUint32(p + 4);
    if (k === 0x49444154) parts.push(b.subarray(p + 8, p + 8 + l));
    else if (k === 0x504c5445) colours = b.subarray(p + 8, p + 8 + l);
    else if (k === 0x74524e53) {
      if (!map) return null;
      clear = b.subarray(p + 8, p + 8 + l);
    }
    p += l + 12;
  }
  if (map && !colours) return null;
  const palette = colours ?? new Uint8Array(0);
  const d = new Uint8Array(
      await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(),
    ),
    S = W * n;
  if (d.length < (S + 1) * H) return null;
  const o = new Uint8ClampedArray(W * H * 4).fill(255);
  let up = new Uint8Array(S),
    row = new Uint8Array(S);
  for (let y = 0; y < H; y++) {
    const at = y * (S + 1),
      f = d[at];
    for (let i = 0; i < S; i++) {
      const v = d[at + 1 + i],
        a = i < n ? 0 : row[i - n],
        u = up[i];
      let q = 0;
      if (f === 1) q = a;
      else if (f === 2) q = u;
      else if (f === 3) q = (a + u) >> 1;
      else if (f === 4) {
        const c = i < n ? 0 : up[i - n],
          x = Math.abs(u - c),
          z = Math.abs(a - c),
          w = Math.abs(a + u - c - c);
        q = x <= z && x <= w ? a : z <= w ? u : c;
      }
      row[i] = v + q;
    }
    for (let x = 0, t = y * W * 4; x < W; x++, t += 4) {
      if (map) {
        const s = row[x];
        o[t] = palette[s * 3];
        o[t + 1] = palette[s * 3 + 1];
        o[t + 2] = palette[s * 3 + 2];
        o[t + 3] = clear?.[s] ?? 255;
      } else if (n === 1) o[t] = o[t + 1] = o[t + 2] = row[x];
      else {
        const s = x * n;
        o[t] = row[s];
        o[t + 1] = row[s + 1];
        o[t + 2] = row[s + 2];
        if (n === 4) o[t + 3] = row[s + 3];
      }
    }
    [up, row] = [row, up];
  }
  return { data: o, width: W, height: H };
}
