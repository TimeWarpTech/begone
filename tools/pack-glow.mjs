// How much city light brightens the night sky, everywhere on Earth, worked out from NASA's picture of the Earth at night.
// sips -s format bmp public/tex/earth_night.jpg --out <night.bmp> && node tools/pack-glow.mjs <night.bmp>
// Writes public/data/glow.png, one point every 0.25°: 36 · log2(1 + light of the cities / light of the natural sky).
import { readFileSync, writeFileSync } from 'fs'; import { deflateSync, crc32 } from 'zlib';
const b = readFileSync(process.argv[2]), at = b.readUInt32LE(10), w = b.readInt32LE(18), hh = b.readInt32LE(22), h = Math.abs(hh), n = b.readUInt16LE(28) / 8, row = Math.ceil(w * n / 4) * 4;
const lin = (v) => (v / 255) ** 2.2, W = 1440, H = 720, light = new Float32Array(w * h); // the dark blue of the ground is no light
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = at + (hh > 0 ? h - 1 - y : y) * row + x * n, warm = b[p + 2] * 0.6 + b[p + 1] * 0.4; light[y * w + x] = Math.max(0, lin(warm) - lin(38)); }
// Light that shines up from a place fades with distance^2.5 (Walker's law), over 250 km.
const KM = 20015 / h, R = Math.ceil(250 / KM), SOFT = 11, POWER = 1.75, raw = new Float32Array(W * H);
for (let j = 0; j < H; j++) {
  const y = (j + 0.5) / H * h - 0.5, lat = 90 - (j + 0.5) / H * 180, c = Math.max(0.05, Math.cos(lat * Math.PI / 180)), rx = Math.min(w / 2 - 1, Math.ceil(R / c)), K = [];
  for (let a = Math.ceil(y - R); a <= y + R; a++) if (a >= 0 && a < h) for (let q = -rx; q <= rx; q++) { const d = Math.hypot((a - y) * KM, (q + 0.5) * KM * c); if (d < 250) K.push([a * w, q, (1 + (d / SOFT) ** 2) ** -1.25 * c * KM * KM]); }
  for (let i = 0; i < W; i++) { const x = Math.floor((i + 0.5) / W * w); let s = 0; for (const [o, q, k] of K) { const l = light[o + (x + q + 1 + w) % w]; if (l) s += l * k; } raw[j * W + i] = s; }
}
const GAIN = +(process.argv[3] ?? 0.0013), glow = raw.map((v) => GAIN * v ** POWER);
const spot = (lat, lon) => glow[Math.floor((90 - lat) * 4) * W + Math.floor((lon + 180) * 4)];
for (const [name, lat, lon] of [['Tokyo', 35.69, 139.75], ['New York', 40.75, -73.98], ['Paris', 48.86, 2.35], ['London', 51.5, -0.12], ['Chartres', 48.45, 1.48], ['Beauce, 100 km from Paris', 48.0, 1.6], ['Reykjavik', 64.14, -21.94], ['Berlin', 52.52, 13.4], ['Flagstaff', 35.2, -111.65], ['Cherry Springs', 41.66, -77.82], ['Death Valley', 36.5, -117.1], ['Atacama', -24.6, -70.4], ['Sahara', 25, 5], ['Mont Saint-Michel', 48.64, -1.51], ['Nairobi', -1.29, 36.82], ['Sao Paulo', -23.55, -46.63]]) { const g = spot(lat, lon), S = 22 - 2.5 * Math.log10(1 + g); console.log(name.padEnd(28), 'glow', g.toFixed(2).padStart(8), 'sky', S.toFixed(1), 'faintest star', (7.93 - 5 * Math.log10(10 ** (4.316 - S / 5) + 1)).toFixed(1)); }
const px = Buffer.alloc((W + 1) * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) px[j * (W + 1) + 1 + i] = Math.min(255, Math.round(36 * Math.log2(1 + glow[j * W + i])));
const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc32(o.subarray(4, 8 + d.length)), 8 + d.length); return o; }, head = Buffer.alloc(13); head.writeUInt32BE(W); head.writeUInt32BE(H, 4); head[8] = 8;
writeFileSync(new URL('../public/data/glow.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(px, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
