import { mercator } from './terrain.js';

const TILE = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
const unproject = (u, v) => [u * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180 / Math.PI];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (u) => u - Math.floor(u);

/** The flat map of the Earth: drag to move, wheel to zoom, click to mark. */
export class FlatMap {
  constructor(canvas, places, on) {
    Object.assign(this, { c: canvas, g: canvas.getContext('2d'), places, on, u: 0.5, v: 0.5, z: 4, tiles: new Map(), me: null, ship: null, mark: null });
    let from = null, moved = false;
    canvas.onpointerdown = (e) => { from = [e.clientX, e.clientY, this.u, this.v]; moved = false; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => { if (!from) return; const dx = e.clientX - from[0], dy = e.clientY - from[1]; if (Math.hypot(dx, dy) > 5) moved = true; if (moved) { const s = this.span(); this.u = wrap(from[2] - dx / s); this.v = clamp(from[3] - dy / s, 0.02, 0.98); this.draw(); } };
    canvas.onpointerup = (e) => { if (from && !moved) this.click(e); from = null; }; canvas.onpointercancel = () => { from = null; };
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(-clamp(e.deltaY, -120, 120) / 240, e.offsetX, e.offsetY); }, { passive: false });
  }
  span() { return 256 * 2 ** this.z; }
  zoom(dz, x = this.c.clientWidth / 2, y = this.c.clientHeight / 2) {
    const a = this.span(), ox = x - this.c.clientWidth / 2, oy = y - this.c.clientHeight / 2; this.z = clamp(this.z + dz, 1.5, 14.5); const b = this.span();
    this.u = wrap(this.u + ox / a - ox / b); this.v = clamp(this.v + oy / a - oy / b, 0.02, 0.98); this.draw();
  }
  centre(lon, lat, z) { [this.u, this.v] = mercator(lon, clamp(lat, -84, 84)); if (z) this.z = z; this.draw(); }
  /** Zoom out just enough to show two places together. */
  fit(a, b) {
    const p = mercator(a.lon, clamp(a.lat, -84, 84)), q = mercator(b.lon, clamp(b.lat, -84, 84)); let du = q[0] - p[0]; du -= Math.round(du);
    this.u = wrap(p[0] + du / 2); this.v = (p[1] + q[1]) / 2; this.z = clamp(Math.log2(Math.min(this.c.clientWidth * 0.6 / Math.max(1e-6, Math.abs(du)), this.c.clientHeight * 0.6 / Math.max(1e-6, Math.abs(q[1] - p[1]))) / 256), 1.5, 12); this.draw();
  }
  xy(lon, lat) { const [u, v] = mercator(lon, clamp(lat, -84.9, 84.9)), s = this.span(); let du = u - this.u; du -= Math.round(du); return [this.c.clientWidth / 2 + du * s, this.c.clientHeight / 2 + (v - this.v) * s]; }
  click(e) {
    const s = this.span(), [lon, lat] = unproject(wrap(this.u + (e.offsetX - this.c.clientWidth / 2) / s), clamp(this.v + (e.offsetY - this.c.clientHeight / 2) / s, 0.001, 0.999));
    // Clicking a city's name or dot picks that city.
    const hit = (this.shown ?? []).find((q) => e.offsetX > q.x - 9 && e.offsetX < q.x + q.w + 14 && Math.abs(e.offsetY - q.y) < 11); this.on(hit ? { name: hit.c[0], lon: hit.c[1], lat: hit.c[2] } : { name: null, lon, lat });
  }
  _tile(z, x, y) {
    const k = `${z}/${x}/${y}`; let t = this.tiles.get(k); if (t) { this.tiles.delete(k); this.tiles.set(k, t); return t; }
    t = new Image(); t.crossOrigin = 'anonymous'; t.onload = () => { t.ok = true; this.later(); }; t.onerror = () => setTimeout(() => this.tiles.delete(k), 4000); t.src = TILE(z, x, y); this.tiles.set(k, t);
    if (this.tiles.size > 300) this.tiles.delete(this.tiles.keys().next().value); return t;
  }
  later() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.draw(); }); }
  draw() {
    const { c, g } = this, W = c.clientWidth, H = c.clientHeight, r = Math.min(2, devicePixelRatio || 1); if (!W) return; if (c.width !== Math.round(W * r) || c.height !== Math.round(H * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#0b2036'; g.fillRect(0, 0, W, H); const s = this.span(), lo = Math.floor(this.z);
    // Country shapes first, so the map still works without a connection.
    const outline = () => { g.beginPath(); for (const q of this.places.countries) for (const p of q.p) { let last = null; for (let i = 0; i < p.length; i += 2) { const [x, y] = this.xy(p[i], p[i + 1]); if (last === null || Math.abs(x - last) > s / 2) g.moveTo(x, y); else g.lineTo(x, y); last = x; } } };
    outline(); g.fillStyle = '#2f4a35'; g.fill();
    for (const z of [Math.max(0, lo - 2), clamp(lo, 0, 14)]) {
      const n = 2 ** z, d = s / n, x0 = Math.floor((this.u - W / 2 / s) * n), x1 = Math.floor((this.u + W / 2 / s) * n), y0 = Math.max(0, Math.floor((this.v - H / 2 / s) * n)), y1 = Math.min(n - 1, Math.floor((this.v + H / 2 / s) * n));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const t = this._tile(z, ((x % n) + n) % n, y); if (t.ok) g.drawImage(t, W / 2 + (x / n - this.u) * s, H / 2 + (y / n - this.v) * s, d + 0.6, d + 0.6); }
    }
    if (this.z < 7) { outline(); g.strokeStyle = '#ffffff66'; g.lineWidth = 1; g.stroke(); }
    // Biggest cities first; a name is skipped when it would cover another.
    g.font = '600 13px "Avenir Next",system-ui,sans-serif'; g.textBaseline = 'middle'; g.lineJoin = 'round'; this.shown = []; const min = this.z < 3 ? 9000 : this.z < 4.5 ? 3000 : this.z < 6 ? 800 : 0;
    const text = (t, x, y, col) => { g.lineWidth = 3.5; g.strokeStyle = '#04060ccc'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
    for (const q of this.places.cities) { if (q[3] < min || this.shown.length > 60) break; const [x, y] = this.xy(q[1], q[2]); if (x < 0 || y < 0 || x > W || y > H) continue; const w = g.measureText(q[0]).width; if (this.shown.some((o) => x < o.x + o.w + 20 && o.x < x + w + 20 && Math.abs(y - o.y) < 18)) continue; this.shown.push({ c: q, x, y, w }); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); text(q[0], x + 8, y, '#fff'); }
    if (this.me && this.mark) { const a = this.xy(this.me.lon, this.me.lat), b = this.xy(this.mark.lon, this.mark.lat); g.setLineDash([7, 6]); g.strokeStyle = '#ffb454'; g.lineWidth = 2; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]); }
    if (this.mark) { const [x, y] = this.xy(this.mark.lon, this.mark.lat); g.fillStyle = '#ffb454'; g.strokeStyle = '#1c1204'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - 17, 9, Math.PI * 0.85, Math.PI * 2.15); g.lineTo(x, y); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#1c1204'; g.beginPath(); g.arc(x, y - 18, 3.2, 0, 7); g.fill(); }
    if (this.me) { const [x, y] = this.xy(this.me.lon, this.me.lat); g.save(); g.translate(x, y); g.rotate(this.me.turn); g.fillStyle = '#7dffe0'; g.strokeStyle = '#04201a'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke(); g.restore(); text('You', x + 13, y, '#7dffe0'); }
  }
}
