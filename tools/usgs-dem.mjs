// Turns the free USGS height maps of Mercury and Venus into raw 4096 x 2048 maps for pack-dem.mjs: node tools/usgs-dem.mjs <folder with mercury.tif and venus.tif>
// mercury.tif: planetarymaps.usgs.gov/mosaic/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif (MESSENGER, half metres, starts at longitude 0)
// venus.tif: planetarymaps.usgs.gov/mosaic/Venus_Magellan_Topography_Global_4641m_v02.tif (Magellan, metres, starts at longitude -180)
import { closeSync, openSync, readSync, writeFileSync } from 'node:fs';
const W = 4096, H = 2048, NONE = -32768;
/** `offset`: metres from the radius the map counts from to the one the game uses. */
function convert(dir, name, scale, start, offset) {
  const f = openSync(`${dir}/${name}.tif`), read = (o, n) => { const b = Buffer.alloc(n); readSync(f, b, 0, n, o); return b; }, at = read(4, 4).readUInt32LE(0), tags = {}; for (let i = 0, n = read(at, 2).readUInt16LE(0); i < n; i++) { const q = read(at + 2 + i * 12, 12); tags[q.readUInt16LE(0)] = [q.readUInt16LE(2), q.readUInt32LE(4), q]; }
  const one = (t) => (tags[t][0] === 3 ? tags[t][2].readUInt16LE(8) : tags[t][2].readUInt32LE(8)), w = one(256), h = one(257), first = read(one(273), 4).readUInt32LE(0); if (one(259) !== 1 || one(258) !== 16) throw new Error('Not the file this was made for');
  // Every point becomes the mean of the area it covers.
  const sum = new Float64Array(W * H), part = new Float64Array(W * H), kx = W / w, ky = H / h, shift = Math.round((start + 180) / 360 * w);
  for (let y = 0; y < h; y++) {
    const row = read(first + y * w * 2, w * 2), y0 = y * ky, y1 = (y + 1) * ky; for (let x = 0; x < w; x++) {
      const v = row.readInt16LE(x * 2); if (v === NONE) continue; const X = (x + shift) % w, x0 = X * kx, x1 = (X + 1) * kx;
      for (let j = Math.floor(y0); j < Math.min(H, Math.ceil(y1 - 1e-9)); j++) for (let i = Math.floor(x0); i < Math.min(W, Math.ceil(x1 - 1e-9)); i++) { const a = (Math.min(y1, j + 1) - Math.max(y0, j)) * (Math.min(x1, i + 1) - Math.max(x0, i)); sum[j * W + i] += v * a; part[j * W + i] += a; }
    }
  } closeSync(f);
  const o = new Float64Array(W * H); let holes = [], wrong = 0; for (let i = 0; i < o.length; i++) if (part[i] > 0.25) o[i] = sum[i] / part[i] * scale + offset; else { o[i] = NaN; holes.push(i); } const missing = holes.length;
  // The radar of Magellan made some false pits and needles. A point far off the middle value around it, where the ground is otherwise even, is taken as not measured; so is the lowest value of all when it stands in groups.
  if (name === 'venus') {
    let low = Infinity; for (const q of o) if (q < low) low = q; const bad = new Set(); for (let i = 0; i < o.length; i++) if (o[i] < low + 1) bad.add(i);
    for (const i of [...bad]) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const x = i % W, y = (i - x) / W + b; if (y >= 0 && y < H) bad.add(y * W + (x + a + W) % W); }
    for (let r = 2; r <= 4; r += 2) for (let y = r; y < H - r; y++) for (let x = 0; x < W; x++) { const i = y * W + x, m = []; if (!(o[i] === o[i]) || bad.has(i)) continue; if (Math.abs(o[i] - o[y * W + (x + r) % W]) < 250 && Math.abs(o[i] - o[(y - r) * W + x]) < 250) continue; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const k = (y + b) * W + (x + a + W) % W; if (k !== i && o[k] === o[k] && !bad.has(k)) m.push(o[k]); } if (m.length < 8) continue; m.sort((p, q) => p - q); const n = m.length; if (Math.abs(o[i] - m[n >> 1]) > Math.max(300, 100 + 4 * (m[n * 3 >> 2] - m[n >> 2]))) bad.add(i); }
    for (const i of bad) if (o[i] === o[i]) { o[i] = NaN; holes.push(i); wrong++; }
  }
  // Places the spacecraft never measured are filled from their edges.
  while (holes.length) { const left = [], put = []; for (const i of holes) { const x = i % W, y = (i - x) / W; let s = 0, n = 0; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) { const q = y + b; if (q < 0 || q >= H) continue; const v = o[q * W + (x + a + W) % W]; if (v === v) { s += v; n++; } } if (n) put.push([i, s / n]); else left.push(i); } if (!put.length) throw new Error('Nothing to fill from'); for (const [i, v] of put) o[i] = v; holes = left; }
  const v = Int16Array.from(o, Math.round); writeFileSync(`${dir}/${name}.bin`, Buffer.from(v.buffer)); let lo = 0, hi = 0; v.forEach((q, i) => { if (q < v[lo]) lo = i; if (q > v[hi]) hi = i; }); const where = (i) => `${(((i % W) + 0.5) / W * 360 - 180).toFixed(1)}, ${(90 - (Math.floor(i / W) + 0.5) / H * 180).toFixed(1)}`; console.log(name, `${(missing / o.length * 100).toFixed(2)}% never measured, ${wrong} false points, lowest ${v[lo]} m at ${where(lo)}, highest ${v[hi]} m at ${where(hi)}`);
}
const dir = process.argv[2]; convert(dir, 'mercury', 0.5, 0, 2439400 - 2439700); convert(dir, 'venus', 1, -180, 6051000 - 6051800);
