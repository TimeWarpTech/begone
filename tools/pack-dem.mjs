// Packs raw 16-bit elevation maps without any loss: node tools/pack-dem.mjs <folder with earth.bin, mars.bin, moon.bin, mercury.bin, venus.bin>; maps that are not there keep their packed version. mercury.bin and venus.bin come from usgs-dem.mjs
// Without a folder it only makes the small versions again, from the packed maps. The game starts with the small ones and loads the exact ones afterwards.
// The colours of the Earth's land (earth_color) are packed the same way: node tools/pack-dem.mjs colour <earth_color.bin>
import { deflateSync, inflateSync } from 'node:zlib'; import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const pack = (v, W) => { const N = v.length, b = Buffer.alloc(N * 2); for (let i = 0; i < N; i++) { const x = i % W, l = x ? v[i - 1] : 0, u = i >= W ? v[i - W] : 0, d = (v[i] - (l + u - (x && i >= W ? v[i - W - 1] : 0))) << 16 >> 16, z = d << 1 ^ d >> 31; b[i] = z & 255; b[N + i] = z >> 8 & 255; } return deflateSync(b, { level: 9 }); };
const unpack = (p, W) => { const b = inflateSync(p), N = b.length / 2, v = new Int16Array(N); for (let i = 0; i < N; i++) { const z = b[i] | b[N + i] << 8, x = i % W, l = x ? v[i - 1] : 0, u = i >= W ? v[i - W] : 0; v[i] = (z >>> 1 ^ -(z & 1)) + l + u - (x && i >= W ? v[i - W - 1] : 0); } return v; };
const save = (name, v, W) => { const p = pack(v, W), q = unpack(p, W); if (v.some((h, i) => h !== q[i])) throw new Error(`${name} did not survive packing`); writeFileSync(`public/dem/${name}.dem`, p); console.log(name, `${W}x${v.length / W}`, `${(v.length * 2 / 1e6).toFixed(1)} -> ${(p.length / 1e6).toFixed(1)} MB, identical`); };
const small = (n, v, W, k = 4) => {
  const w = W / k, h = v.length / W / k, s = new Int16Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0, land = 0; for (let a = 0; a < k; a++) for (let c = 0; c < k; c++) { const q = v[(y * k + a) * W + x * k + c]; t += q; if (q > 0) land++; } t = Math.round(t / k / k); s[y * w + x] = n !== 'earth' ? t : land * 2 >= k * k ? Math.max(1, t) : Math.min(-1, t); } save(`${n}_s`, s, w); // coasts stay where they are
};
if (process.argv[2] === 'colour') {
  const c = readFileSync(process.argv[3]), W = 1024, b = Buffer.alloc(c.length), N = c.length / 3; for (let k = 0; k < 3; k++) for (let i = 0; i < N; i++) { const x = i % W, at = (j) => c[j * 3 + k], l = x ? at(i - 1) : 0, u = i >= W ? at(i - W) : 0; b[k * N + i] = at(i) - (l + u - (x && i >= W ? at(i - W - 1) : 0)); }
  const p = deflateSync(b, { level: 9 }); writeFileSync('public/dem/earth_color.dem', p); console.log('earth_color', c.length, '->', p.length);
} else for (const n of ['earth', 'mars', 'moon', 'mercury', 'venus']) {
  const W = 4096; let v; if (process.argv[2] && existsSync(`${process.argv[2]}/${n}.bin`)) { const b = readFileSync(`${process.argv[2]}/${n}.bin`); v = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); save(n, v, W); } else v = unpack(readFileSync(`public/dem/${n}.dem`), W);
  small(n, v, W);
}
