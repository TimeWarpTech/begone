// The round map in the corner. Forward is always up. It uses the pictures of the big map, so nothing is loaded twice.
import { laid } from './map.js';
import { mercator } from './terrain.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), TAU = Math.PI * 2;
export class MiniMap {
  constructor(canvas, flat, places) { Object.assign(this, { c: canvas, g: canvas.getContext('2d'), flat, places, z: 16, base: {} }); }
  /** The land of the whole Earth, drawn once. It shows until the real pictures are there. */
  _base(street) {
    if (this.base[street]) return this.base[street]; const o = this.base[street] = document.createElement('canvas'), S = o.width = o.height = 1024, g = o.getContext('2d'); g.fillStyle = street ? '#a9d9f5' : '#0b2036'; g.fillRect(0, 0, S, S); g.fillStyle = street ? '#f4f1ea' : '#2f4a35'; g.beginPath();
    for (const q of this.places.countries) for (const p of q.p) { let last = null; for (let i = 0; i < p.length; i += 2) { const [u, v] = mercator(p[i], clamp(p[i + 1], -84.9, 84.9)), x = u * S, y = v * S; if (last === null || Math.abs(x - last) > S / 2) g.moveTo(x, y); else g.lineTo(x, y); last = x; } } g.fill(); return o;
  }
  _start() { const { c, g } = this, W = c.clientWidth, r = Math.min(2, devicePixelRatio || 1); if (!W) return 0; if (c.width !== Math.round(W * r)) c.width = c.height = Math.round(W * r); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, W); g.save(); g.beginPath(); g.arc(W / 2, W / 2, W / 2, 0, TAU); g.clip(); return W; }
  _me(W) { const g = this.g; g.save(); g.translate(W / 2, W / 2); g.fillStyle = '#d92f8a'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(0, -11); g.lineTo(7.5, 8); g.lineTo(0, 4); g.lineTo(-7.5, 8); g.closePath(); g.fill(); g.stroke(); g.restore(); }
  /** A sign at x, y from the middle. Things further away stick to the edge if `keep` is set. */
  _dot(W, x, y, col, size, keep, text) {
    const g = this.g, R = W / 2 - 11, l = Math.hypot(x, y); if (l > R) { if (!keep) return; x *= R / l; y *= R / l; } g.fillStyle = col; g.strokeStyle = '#120a1c'; g.lineWidth = 2; g.beginPath(); g.arc(W / 2 + x, W / 2 + y, size, 0, TAU); g.fill(); g.stroke();
    if (text) { g.font = '800 10px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#120a1c'; g.fillText(text, W / 2 + x, W / 2 + y + 0.5); }
  }
  /** A planet at the edge. One that is below the horizon is see-through. */
  _edge(W, a, col, text, up, on) { const g = this.g, r = W / 2 - 9, x = W / 2 + Math.sin(a) * r, y = W / 2 - Math.cos(a) * r; g.globalAlpha = up || on ? 1 : 0.4; g.fillStyle = col; g.strokeStyle = '#120a1c'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, on ? 8 : 6.5, 0, TAU); g.fill(); g.stroke(); g.font = '800 7.5px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#120a1c'; g.fillText(text, x, y + 0.5); g.globalAlpha = 1; }
  /** `me`: {lon, lat, turn}, `reach`: metres from the middle to the edge, `marks`: [lon, lat, colour, size, keep, letter], `sky`: planets as [direction, colour, name, chosen, above the horizon]. */
  earth(me, reach, kind, marks, sky = []) {
    const W = this._start(); if (!W) return; const { g, flat } = this, street = kind === 'street', lat = clamp(me.lat, -84, 84), [u, v] = mercator(me.lon, lat), want = clamp(Math.log2(40075017 * Math.cos(lat * Math.PI / 180) * W / 2 / reach / 256), 1, street ? 17.4 : 14.4);
    this.z += Math.abs(want - this.z) > 5 ? want - this.z : (want - this.z) * 0.15; const s = 256 * 2 ** this.z, half = W / 2; g.fillStyle = street ? '#a9d9f5' : '#0b2036'; g.fillRect(0, 0, W, W); g.translate(half, half); g.rotate(-me.turn);
    const b = this._base(street); for (const k of [-1, 0, 1]) { const x = (k - u) * s; if (x < W && x + s > -W) g.drawImage(b, x, -v * s, s, s); }
    const z = clamp(Math.round(this.z), 0, street ? 17 : 14); for (const m of [Math.max(0, z - 2), z]) { const n = 2 ** m, d = s / n; for (let y = Math.max(0, Math.floor((v - half / s) * n)); y <= Math.min(n - 1, Math.floor((v + half / s) * n)); y++) for (let x = Math.floor((u - half / s) * n); x <= Math.floor((u + half / s) * n); x++) { const t = flat[street ? '_street' : '_tile'](m, ((x % n) + n) % n, y); if (t.ok) g.drawImage(t.image ?? t, (x / n - u) * s, (y / n - v) * s, d + 0.6, d + 0.6); } }
    const ice = flat.ice?.(); if (ice) laid(g, ice, -u * s, -v * s, s, -W, -W, W, W);
    g.restore(); g.save(); const cs = Math.cos(-me.turn), sn = Math.sin(-me.turn); for (const [lon, la, ...q] of marks) { const [a, c] = mercator(lon, clamp(la, -84.9, 84.9)); let du = a - u; du -= Math.round(du); const x = du * s, y = (c - v) * s; this._dot(W, x * cs - y * sn, x * sn + y * cs, ...q); }
    for (const [a, col, name, on, up] of sky.sort((p, q) => p[4] - q[4] || p[3] - q[3])) this._edge(W, a - me.turn, on ? '#ffc21a' : col, name.slice(0, 2), up, on);
    this._dot(W, Math.sin(-me.turn) * W, -Math.cos(-me.turn) * W, '#f0e8d8', 8, true, 'N'); g.restore(); this._me(W);
  }
  /** The picture of a world, loaded once. */
  _picture(name) { if (!name) return null; const q = this.pictures ??= {}; if (!q[name]) { q[name] = new Image(); q[name].src = `/tex/s/${name}.jpg`; } return q[name].complete && q[name].naturalWidth ? q[name] : null; }
  /** Hills and craters around you as light and shade, worked out a few rows at a time. */
  _relief(b, up, north, east, reach) {
    const N = 56, R = b.R, old = this.hills, fits = (h) => h && h.b === b && Math.abs(Math.log(h.reach / reach)) < 0.35 && Math.hypot(...h.away(up)) < reach * 0.4;
    if (!fits(this.making) && !fits(old)) this.making = { b, reach, row: 0, H: new Float32Array((N + 1) ** 2), up, north, east, away: (u) => [u.x * east.x + u.y * east.y + u.z * east.z, u.x * north.x + u.y * north.y + u.z * north.z].map((v) => v * R) };
    const m = this.making; if (m) {
      const c = m.reach * 3 / N; for (let k = 0; k < 5 && m.row <= N; k++, m.row++) for (let x = 0; x <= N; x++) { const e = (x - N / 2) * c / R, n = (N / 2 - m.row) * c / R, X = m.up.x + m.east.x * e + m.north.x * n, Y = m.up.y + m.east.y * e + m.north.y * n, Z = m.up.z + m.east.z * e + m.north.z * n, l = Math.hypot(X, Y, Z); m.H[m.row * (N + 1) + x] = b.terrain.height(X / l, Y / l, Z / l, c); }
      if (m.row > N) { const o = document.createElement('canvas'); o.width = o.height = N; const g = o.getContext('2d'), d = g.createImageData(N, N), H = m.H; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = y * (N + 1) + x, s = clamp(((H[k + 1] - H[k]) + (H[k + N + 1] - H[k])) / c * 2.2, -1, 1), i = (y * N + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = s > 0 ? 255 : 0; d.data[i + 3] = Math.abs(s) * (s > 0 ? 95 : 150); } g.putImageData(d, 0, 0); m.o = o; this.hills = m; this.making = null; }
    }
    const h = this.hills; return h && h.b === b && h.reach / reach < 4 && reach / h.reach < 4 ? h : null;
  }
  /** Close to another world: its picture, its hills and its places. `me` as in `earth`, with up, north and east; `marks`: [direction, colour, size, keep, letter, name]. */
  world(b, me, reach, marks, sky = []) {
    const W = this._start(); if (!W) return; const { g } = this, half = W / 2, k = half / reach, c = Math.max(0.12, Math.cos(me.lat * Math.PI / 180)), pic = this._picture(b.def.map); g.fillStyle = b.def.rock ?? b.def.glint ?? '#8a8580'; g.fillRect(0, 0, W, W); g.save(); g.translate(half, half); g.rotate(-me.turn);
    if (pic) { const w = 2 * Math.PI * b.R * k * c, h = Math.PI * b.R * k, D = W * 0.75, pw = pic.naturalWidth, ph = pic.naturalHeight; for (const q of [-1, 0, 1]) { const x0 = -((me.lon + 180) / 360 + q) * w, y0 = -(90 - me.lat) / 180 * h, a = Math.max(-D, x0), e = Math.min(D, x0 + w), t = Math.max(-D, y0), f = Math.min(D, y0 + h); if (e > a && f > t) g.drawImage(pic, (a - x0) / w * pw, (t - y0) / h * ph, Math.max(0.01, (e - a) / w * pw), Math.max(0.01, (f - t) / h * ph), a, t, e - a, f - t); } }
    const r = b.terrain && reach < b.R * 0.35 ? this._relief(b, me.up, me.north, me.east, reach) : null; if (r) { const [x, y] = r.away(me.up), s = r.reach * 3 * k; g.imageSmoothingEnabled = true; g.drawImage(r.o, -x * k - s / 2, y * k - s / 2, s, s); }
    g.restore(); const cs = Math.cos(-me.turn), sn = Math.sin(-me.turn), dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z; let names = 0;
    for (const [d, col, size, keep, text, name] of marks) { const z = clamp(dot(d, me.up), -1, 1), x = dot(d, me.east), y = -dot(d, me.north), l = Math.hypot(x, y) || 1, s = Math.acos(z) * b.R * k / l, X = (x * cs - y * sn) * s, Y = (x * sn + y * cs) * s; this._dot(W, X, Y, col, size, keep, text); if (name && names < 4 && Math.hypot(X, Y) < half - 14) { names++; this._name(half + X, half + Y - 11, name); } }
    for (const [a, col, name, on, up] of sky.sort((p, q) => p[4] - q[4] || p[3] - q[3])) this._edge(W, a - me.turn, on ? '#ffc21a' : col, name.slice(0, 2), up, on);
    this._dot(W, Math.sin(-me.turn) * W, -Math.cos(-me.turn) * W, '#f0e8d8', 8, true, 'N'); g.restore(); this._me(W);
  }
  _name(x, y, name) { const g = this.g; g.font = '800 10px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = '#120a24'; g.strokeText(name, x, y); g.fillStyle = '#f0e8d8'; g.fillText(name, x, y); }
  /** In space: the worlds and stations around you. The way is right; near and far are squeezed together. */
  space(list, goal) {
    const W = this._start(); if (!W) return; const g = this.g, half = W / 2; g.fillStyle = '#120a24'; g.fillRect(0, 0, W, W); g.strokeStyle = '#ffffff2e'; g.lineWidth = 1; for (const k of [0.33, 0.66]) { g.beginPath(); g.arc(half, half, half * k, 0, TAU); g.stroke(); }
    const names = []; for (const q of list.sort((a, b) => b.d - a.d)) {
      const l = Math.hypot(q.x, q.y) || 1, on = q.name === goal, wide = q.near ? clamp(Math.asin(Math.min(1, q.R / q.d)) * half * 0.3, 7, half * 0.3) : 0, r = clamp((Math.log10(Math.max(1, q.d)) - 5) / 8, 0.12, 1) * (half - 12), away = q.near ? Math.max(r, wide + 13) : r, x = q.x / l * away, y = q.y / l * away, pic = q.near && this._picture(q.map);
      if (q.near) { g.save(); g.beginPath(); g.arc(half + x, half + y, wide, 0, TAU); g.fillStyle = q.col; g.fill(); if (pic) { g.clip(); g.drawImage(pic, pic.naturalWidth / 4, 0, pic.naturalWidth / 2, pic.naturalHeight, half + x - wide, half + y - wide, wide * 2, wide * 2); } g.restore(); g.strokeStyle = on ? '#ffc21a' : '#120a1c'; g.lineWidth = 2; g.beginPath(); g.arc(half + x, half + y, wide, 0, TAU); g.stroke(); }
      else this._dot(W, x, y, on ? '#ffc21a' : q.col, on ? 6 : q.craft ? 3 : 4, true); if (on || q.near || q.close) names.push([half + x * 0.85, clamp(half + y + (y > 0 ? -(wide || 5) - 8 : (wide || 5) + 9), 12, W - 12), q.name]);
    }
    const put = []; for (const q of names.reverse()) if (!put.some((p) => Math.abs(p[1] - q[1]) < 11 && Math.abs(p[0] - q[0]) < 46)) { put.push(q); this._name(...q); } g.restore(); this._me(W);
  }
}
