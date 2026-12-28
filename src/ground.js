// The free elevation maps were measured by radar from space, and in most countries the radar saw roofs and treetops.
// This takes narrow bumps off nearly flat land, so cities stand on their real ground. Hills, cliffs and mountains stay as they are.
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** One pass over all rows or all columns with a small window. */
function pass(a, W, R, fn, down) { const o = new Float32Array(a.length), s = down ? W : 1, t = down ? 1 : W; for (let r = 0; r < W; r++) for (let i = 0; i < W; i++) o[r * t + i * s] = fn(a, r * t, s, Math.max(0, i - R), Math.min(W - 1, i + R), i); return o; }
const low = (a, o, s, p, q) => { let v = 1e9; for (let k = p; k <= q; k++) { const h = a[o + k * s]; if (h < v) v = h; } return v; }, high = (a, o, s, p, q) => { let v = -1e9; for (let k = p; k <= q; k++) { const h = a[o + k * s]; if (h > v) v = h; } return v; }, mean = (a, o, s, p, q) => { let v = 0; for (let k = p; k <= q; k++) v += a[o + k * s]; return v / (q - p + 1); };
const both = (a, W, R, fn) => pass(pass(a, W, R, fn), W, R, fn, true);
/** How many pixels around a tile are needed for one of this size (metres per pixel). */
export const apron = (m) => { const R = Math.max(2, Math.min(9, Math.round(85 / m))); return { R, A: R * 6 + 2 }; };
// Real rocks standing on flat land, which would otherwise be taken for buildings: longitude, latitude, metres.
export const ROCKS = [[-1.5113, 48.636, 450], [23.7263, 37.9715, 320], [23.7431, 37.9819, 400], [-3.2003, 55.9486, 400], [80.76, 7.957, 300], [-5.477, 50.117, 300]];
/** `h` is a square of W pixels in metres; returns the middle without its outer `A` pixels. Something high and narrow is a rock or a tower: `ask` gets those pixels and tells which of them belong to buildings or piers. */
export async function bare(h, W, m, rocks = [], ask = null) {
  const { R, A } = apron(m), n = W - 2 * A, soft = both(h, W, 1, mean), open = both(both(soft, W, R, low), W, R, high), flat = both(both(open, W, Math.ceil(R * 0.7), mean), W, Math.ceil(R * 0.5), mean), out = new Float32Array(n * n);
  const keep = new Float32Array(W * W), tall = new Uint8Array(W * W), d = R * 2; let odd = false; for (let j = d; j < W - d; j++) for (let i = d; i < W - d; i++) { const o = j * W + i, slope = Math.hypot(flat[o + d] - flat[o - d], flat[o + d * W] - flat[o - d * W]) / (2 * d * m); const s = 1 - step(0.05, 0.13, slope), t = 1 - step(20, 34, Math.abs(h[o] - flat[o])); keep[o] = s * t; if (t < 1 && s > 0 && h[o] > flat[o]) { tall[o] = 1 + Math.round(s * 254); odd = true; } }
  if (odd && ask) { const made = await ask(tall); if (made) for (let o = 0; o < tall.length; o++) if (tall[o] && made[o]) keep[o] = (tall[o] - 1) / 254; }
  const k = both(keep, W, Math.ceil(R * 0.8), mean); // a lone tower does what its surroundings do
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const o = (j + A) * W + i + A, was = h[o]; let c = k[o]; for (const [x, y, r] of rocks) c *= step(r * 0.8, r * 1.2, Math.hypot(i - x, j - y) * m); let v = was + (flat[o] - was) * c; if (was > 1.6 && v < 1.6) v = 1.6; out[j * n + i] = v; // never turns a pier or a low island into sea
  } return out;
}
