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
  /** Away from the Earth: the planets around you. The way is right; near and far are squeezed together. */
  space(list, goal) {
    const W = this._start(); if (!W) return; const g = this.g; g.fillStyle = '#120a24'; g.fillRect(0, 0, W, W); g.strokeStyle = '#ffffff2e'; g.lineWidth = 1; for (const k of [0.33, 0.66]) { g.beginPath(); g.arc(W / 2, W / 2, W / 2 * k, 0, TAU); g.stroke(); }
    for (const q of list) { const l = Math.hypot(q.x, q.y) || 1, r = clamp((Math.log10(q.d) - 5) / 8, 0.12, 1) * (W / 2 - 12), on = q.name === goal; this._dot(W, q.x / l * r, q.y / l * r, on ? '#ffc21a' : q.col, on ? 6 : 4, true); if (on || q.near) { g.font = '800 11px Nunito, sans-serif'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = '#120a24'; const y = W / 2 + q.y / l * r + (q.y > 0 ? -12 : 14); g.strokeText(q.name, W / 2 + q.x / l * r * 0.8, y); g.fillStyle = '#f0e8d8'; g.fillText(q.name, W / 2 + q.x / l * r * 0.8, y); } }
    g.restore(); this._me(W);
  }
}
