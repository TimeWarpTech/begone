// Turns the live satellite picture into a map of clouds. The picture shows warmth: cold ground looks like cloud in it, and near the poles it is only a mirror image.
// So live cloud numbers from a coarse grid say how much of each region is covered, and the picture says where.
export const COLS = 18, ROWS = 12; // every 20° of longitude and 15° of latitude, from the south
onmessage = async ({ data: { id, url, cover } }) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error(r.status); const pic = await createImageBitmap(await r.blob()), W = pic.width, H = pic.height, c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(pic, 0, 0); pic.close();
    const v = new Uint8Array(W * H); for (let y = 0; y < H; y += 128) { const h = Math.min(128, H - y), d = g.getImageData(0, y, W, h).data; for (let i = 0; i < W * h; i++) v[(H - 1 - y - (i / W | 0)) * W + i % W] = d[i * 4]; } // the first row becomes the south
    const T = new Float32Array(COLS * ROWS).fill(170); if (cover) {
      const hist = Array.from({ length: COLS * ROWS }, () => new Uint32Array(256)); for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) hist[Math.min(ROWS - 1, y * ROWS / H | 0) * COLS + (x * COLS / W | 0)][v[y * W + x]]++;
      // The limit between cloud and ground is where the covered part of the picture is as big as the live numbers say, counted together with the neighbours.
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const sum = new Float64Array(256); let n = 0, w = 0, a = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const y = j + q; if (y < 0 || y >= ROWS) continue; const k = y * COLS + (i + p + COLS) % COLS, f = p || q ? 1 : 2.5; a += cover[k] * f; w += f; for (let z = 0; z < 256; z++) { sum[z] += hist[k][z] * f; n += hist[k][z] * f; } } let left = n * a / w, z = 255; while (z > 0 && (left -= sum[z]) > 0) z--; T[j * COLS + i] = Math.max(20, z); }
    }
    const grid = (A, x, y) => { const u = x / W * COLS - 0.5, t = Math.min(ROWS - 1, Math.max(0, y / H * ROWS - 0.5)), i = Math.floor(u), j = Math.min(ROWS - 2, Math.floor(t)), a = u - i, b = t - j, k = (p, q) => A[q * COLS + (p + COLS) % COLS]; return (k(i, j) * (1 - a) + k(i + 1, j) * a) * (1 - b) + (k(i, j + 1) * (1 - a) + k(i + 1, j + 1) * a) * b; };
    const S = 16; for (let y = 0; y < H; y++) { const lat = Math.abs((y + 0.5) / H * 180 - 90), polar = Math.min(1, Math.max(0, (lat - 59) / 7)); for (let x0 = 0; x0 < W; x0 += S) { const t0 = grid(T, x0, y), t1 = grid(T, x0 + S, y), c0 = polar && cover ? grid(cover, x0, y) : 0, c1 = polar && cover ? grid(cover, x0 + S, y) : 0; for (let x = x0; x < x0 + S && x < W; x++) { const f = (x - x0) / S, m = Math.min(1, Math.max(0, 0.5 + (v[y * W + x] - t0 - (t1 - t0) * f) / 90)); v[y * W + x] = 255 * (m * (1 - polar) + (c0 + (c1 - c0) * f) * polar); } } }
    postMessage({ id, W, H, v }, [v.buffer]);
  } catch (e) { postMessage({ id, error: String(e.message) }); }
};
