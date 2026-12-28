// Packs raw 16-bit elevation maps without any loss: node tools/pack-dem.mjs <folder with earth.bin, mars.bin, moon.bin>
// Mars and the Moon also get a small version, used until you go there.
import { deflateSync, inflateSync } from 'node:zlib'; import { readFileSync, writeFileSync } from 'node:fs';
const pack = (v, W) => { const N = v.length, b = Buffer.alloc(N * 2); for (let i = 0; i < N; i++) { const x = i % W, l = x ? v[i - 1] : 0, u = i >= W ? v[i - W] : 0, d = (v[i] - (l + u - (x && i >= W ? v[i - W - 1] : 0))) << 16 >> 16, z = d << 1 ^ d >> 31; b[i] = z & 255; b[N + i] = z >> 8 & 255; } return deflateSync(b, { level: 9 }); };
const unpack = (p, W) => { const b = inflateSync(p), N = b.length / 2, v = new Int16Array(N); for (let i = 0; i < N; i++) { const z = b[i] | b[N + i] << 8, x = i % W, l = x ? v[i - 1] : 0, u = i >= W ? v[i - W] : 0; v[i] = (z >>> 1 ^ -(z & 1)) + l + u - (x && i >= W ? v[i - W - 1] : 0); } return v; };
const save = (name, v, W) => { const p = pack(v, W), q = unpack(p, W); if (v.some((h, i) => h !== q[i])) throw new Error(`${name} did not survive packing`); writeFileSync(`public/dem/${name}.dem`, p); console.log(name, `${W}x${v.length / W}`, `${(v.length * 2 / 1e6).toFixed(1)} -> ${(p.length / 1e6).toFixed(1)} MB, identical`); };
for (const n of ['earth', 'mars', 'moon']) {
  const b = readFileSync(`${process.argv[2]}/${n}.bin`), v = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), W = 4096; save(n, v, W); if (n === 'earth') continue;
  const k = 4, w = W / k, h = v.length / W / k, s = new Int16Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0; for (let a = 0; a < k; a++) for (let c = 0; c < k; c++) t += v[(y * k + a) * W + x * k + c]; s[y * w + x] = Math.round(t / k / k); } save(`${n}_s`, s, w);
}
