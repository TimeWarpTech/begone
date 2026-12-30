// The corner map in space, in three dimensions: a tilted plate seen from behind the ship. The plate is level with the
// planets (or whatever plane you give it) and passes through you. Everything stands on a stalk that shows how far above
// or below it is. The way you head is up the screen. Directions are real; distances are squeezed by their logarithm.
const TAU = Math.PI * 2, TILT = 45 * Math.PI / 180, CT = Math.cos(TILT), ST = Math.sin(TILT);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v); return l > 1e-12 ? v.map((q) => q / l) : [0, 0, 0]; };
const off = (v, n) => { const k = dot(v, n); return v.map((q, i) => q - n[i] * k); };
const arr = (v) => (Array.isArray(v) ? v : [v.x, v.y, v.z]);

/**
 * The axes of the display for a ship looking along `f` with its roof towards `u`, over a plane with normal `n`.
 * Steering straight up or down does not spin the map: the roof then says where "ahead" is.
 */
export function frame(f, u, n) {
  const up = unit(n), F = unit(f), k = dot(F, up), a = off(F, up), b = off(unit(u), up);
  let h = a.map((q, i) => q - b[i] * k);
  if (Math.hypot(...h) < 1e-6) h = off(Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], up);
  const fwd = unit(h);
  return { right: cross(up, fwd), up, fwd }; // left handed, like the game
}
/** A direction or place in the display's axes: [to the right, above the plane, ahead]. */
export const local = (v, at) => [dot(v, at.right), dot(v, at.up), dot(v, at.fwd)];
/** Where a distance lands between the middle (0) and the rim (1), for distances from 10^lo to 10^hi. */
export const squeeze = (d, lo, hi) => 0.2 + 0.8 * clamp((Math.log10(Math.max(1, d)) - lo) / (hi - lo), 0, 1);
/** The powers of ten that the rim and the middle stand for. */
export function range(distances) {
  if (!distances.length) return [3, 6];
  const l = distances.map((d) => Math.log10(Math.max(1, d))), lo = Math.min(...l) - 0.3, hi = Math.max(...l);
  return [lo, Math.max(hi, lo + 1.5)];
}
/** Up to three round distances to draw rings at. */
export function rings(lo, hi) {
  const all = []; for (let k = Math.ceil(lo + 0.15); k <= hi - 0.08; k++) all.push(k);
  const step = Math.max(1, Math.ceil(all.length / 3));
  return all.filter((_, i) => (all.length - 1 - i) % step === 0).map((k) => 10 ** k);
}
/** Screen place of [right, up, ahead]: x, y in units of the plate's radius (y down), and depth (greater is nearer). */
export const project = ([x, y, z]) => [x, -(y * CT + z * ST), y * ST - z * CT];
/** A place relative to the ship on the display, its distance squeezed and its direction kept. */
export function place(rel, at, lo, hi, least = 0) {
  const p = local(rel, at), d = Math.hypot(...p), r = d > 0 ? Math.max(least, squeeze(d, lo, hi)) : 0;
  return { d, p: p.map((q) => (d > 0 ? q / d * r : 0)) };
}

const COLOURS = { Sun: '#ffd34d', Earth: '#4f9be0', Moon: '#cfcfcf', Mars: '#d0653a', Venus: '#e9cf97', Jupiter: '#d9b48c', Saturn: '#e6cf9a', Neptune: '#4a6fe0' };
const colourOf = (b) => COLOURS[b.name] ?? b.def?.glint ?? (b.galaxy ? '#b9ccff' : b.def?.type === 'sun' ? '#ffe2a8' : '#c9b8e8');
const INK = '#0a0a0a', CREAM = '#f0e8d8', YELLOW = '#ffc21a';

export class SpaceRadar {
  /** `tr` translates a name, `distance` writes metres the way the player wants them. */
  constructor(canvas, { tr = (t) => t, distance = (m) => `${Math.round(m)} m` } = {}) {
    Object.assign(this, { c: canvas, g: canvas.getContext('2d'), tr, distance, pictures: {}, lo: null, hi: null });
  }
  /** Call when another kind of map takes the canvas. */
  rest() { this.c.classList.remove('holo'); }
  _picture(name) {
    if (!name) return null; const q = this.pictures;
    if (!q[name]) { q[name] = new Image(); q[name].src = `/tex/s/${name}.jpg`; }
    return q[name].complete && q[name].naturalWidth ? q[name] : null;
  }
  /**
   * `pos`: where you are. `forward`, `up`: your nose and roof. `velocity`: optional. `bodies`: things with name, pos, R
   * (and def, craft, galaxy), in the same axes. `here`: the world you are at. `target`: where you want to go.
   * `north`: the normal of the reference plane.
   */
  draw({ pos, forward, up, velocity = null, bodies, here = null, target = null, north = [0, 1, 0] }) {
    this.c.classList.add('holo');
    const { c, g } = this, W = c.clientWidth, ratio = Math.min(2, globalThis.devicePixelRatio || 1); if (!W) return;
    const px = Math.round(W * ratio); if (c.width !== px || c.height !== px) c.width = c.height = px;
    const half = W / 2, small = W < 140, R = half * (small ? 0.86 : 0.83), at = frame(arr(forward), arr(up), arr(north)), me = arr(pos);
    const list = bodies.map((b) => { const q = arr(b.pos), rel = q.map((v, i) => v - me[i]); return { b, rel, d: Math.hypot(...rel) }; });
    let [lo, hi] = range(list.filter((q) => q.b !== here).map((q) => q.d));
    if (this.lo !== null && Math.abs(lo - this.lo) < 3 && Math.abs(hi - this.hi) < 3) { lo = this.lo + (lo - this.lo) * 0.25; hi = this.hi + (hi - this.hi) * 0.25; }
    this.lo = lo; this.hi = hi;
    const cy = half - (small ? 0 : W * 0.02), xy = (p) => { const [x, y] = project(p); return [half + x * R, cy + y * R]; };
    g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, W, W); g.save(); g.beginPath(); g.arc(half, half, half, 0, TAU); g.clip();
    this._sky(W); const taken = this._plate(half, cy, R, at, lo, hi, small);

    // Everything that stands on the plate, far things first.
    const things = list.map((q) => {
      const near = q.b === here, wide = near ? clamp(Math.asin(Math.min(1, q.b.R / Math.max(1, q.d))) * R * 0.22, small ? 5 : 8, R * 0.24) : 0;
      const { p } = place(q.rel, at, lo, hi, near ? Math.min(0.9, wide / R + 0.2) : 0), [x, y] = xy(p), [fx, fy] = xy([p[0], 0, p[2]]);
      return { ...q, p, x, y, fx, fy, z: project(p)[2], near, wide, goal: q.b === target };
    });
    const goal = things.find((q) => q.goal);
    for (const q of [...things, { ship: true, z: 0 }].sort((a, b) => a.z - b.z)) {
      if (q.ship) { if (goal) this._route([half, cy], goal); this._ship(half, cy, R, at, arr(forward), arr(up), velocity && arr(velocity), small); } else this._body(q, small);
    }
    this._names(things, W, small, taken);
    if (goal && !small) this._chip(W, goal);
    g.restore();
  }
  _sky(W) {
    const g = this.g; g.fillStyle = '#1a0a2e'; g.fillRect(0, 0, W, W); g.fillStyle = '#ffffff14';
    for (let y = 4; y < W; y += 7) for (let x = (y % 14 ? 7.5 : 4); x < W; x += 7) { g.beginPath(); g.arc(x, y, 0.8, 0, TAU); g.fill(); }
  }
  _plate(x, y, R, at, lo, hi, small) {
    const g = this.g, taken = [], ring = (r) => { g.beginPath(); g.ellipse(x, y, r * R, r * R * ST, 0, 0, TAU); };
    ring(1); g.fillStyle = '#3a1a5cd9'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#8e3bc4'; g.stroke();
    // The part of the plate ahead of you.
    g.beginPath(); g.moveTo(x, y); g.ellipse(x, y, R, R * ST, 0, -Math.PI * 0.72, -Math.PI * 0.28); g.closePath(); g.fillStyle = '#ffc21a1f'; g.fill();
    // Spokes stand still among the stars, so you see the ship turn.
    const a = Math.atan2(local([1, 0, 0], at)[0], local([1, 0, 0], at)[2]); g.lineWidth = 1; g.strokeStyle = '#f0e8d81f';
    for (let i = 0; i < 8; i++) { const t = a + i * Math.PI / 4; g.beginPath(); g.moveTo(x + Math.sin(t) * R * 0.2, y - Math.cos(t) * R * ST * 0.2); g.lineTo(x + Math.sin(t) * R, y - Math.cos(t) * R * ST); g.stroke(); }
    g.font = '800 8px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const d of rings(lo, hi)) {
      const r = squeeze(d, lo, hi); ring(r); g.strokeStyle = '#f0e8d84d'; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([]);
      if (!small && r > 0.35) { const t = this.tr(this.distance(d)), tx = x - r * R * 0.64, ty = y + r * R * ST * 0.77; g.lineWidth = 2.5; g.strokeStyle = '#2a1244'; g.strokeText(t, tx, ty); g.fillStyle = '#cdbbe6'; g.fillText(t, tx, ty); const w = g.measureText(t).width; taken.push([tx - w / 2, ty - 5, w, 10]); g.lineWidth = 1; }
    }
    return taken;
  }
  _body(q, small) {
    const g = this.g, { b, x, y, fx, fy, goal, near, wide } = q, below = q.p[1] < 0, col = goal ? YELLOW : colourOf(b), size = near ? wide : (goal ? 5 : b.craft ? 2.6 : 3.8) * (small ? 0.75 : 1);
    g.fillStyle = '#0a0a0a80'; g.beginPath(); g.ellipse(fx, fy, Math.max(2, size * 0.8), Math.max(1.2, size * 0.8 * ST), 0, 0, TAU); g.fill();
    g.strokeStyle = col; g.lineWidth = goal ? 2 : 1.4; g.setLineDash(below ? [2, 2] : []); g.beginPath(); g.moveTo(fx, fy); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
    const shape = () => { g.beginPath(); if (b.craft) { g.moveTo(x, y - size - 1); g.lineTo(x + size + 1, y); g.lineTo(x, y + size + 1); g.lineTo(x - size - 1, y); g.closePath(); } else g.arc(x, y, size, 0, TAU); };
    shape(); g.fillStyle = col; g.fill();
    const pic = near && this._picture(b.def?.map);
    if (pic) { g.save(); shape(); g.clip(); g.drawImage(pic, pic.naturalWidth / 4, 0, pic.naturalWidth / 2, pic.naturalHeight, x - size, y - size, size * 2, size * 2); g.restore(); }
    if (near) { g.save(); shape(); g.clip(); g.fillStyle = '#0a0a0a66'; g.beginPath(); g.arc(x, y, size * 1.6, 0, TAU); g.arc(x - size * 0.45, y - size * 0.45, size * 1.25, 0, TAU, true); g.fill(); g.restore(); }
    shape(); g.strokeStyle = INK; g.lineWidth = 1.8; g.stroke();
    if (b.def?.ring) { g.strokeStyle = CREAM; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x, y, size * 1.8, size * 0.6, -0.3, 0, TAU); g.stroke(); }
    if (goal) { const s = size + 4; g.strokeStyle = YELLOW; g.lineWidth = 2; for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.beginPath(); g.moveTo(x + i * s, y + j * (s - 4)); g.lineTo(x + i * s, y + j * s); g.lineTo(x + i * (s - 4), y + j * s); g.stroke(); } }
  }
  _route([x, y], goal) {
    const g = this.g; g.strokeStyle = YELLOW; g.lineWidth = 1.6; g.setLineDash([5, 4]); g.lineDashOffset = -(performance.now() / 60) % 9; g.beginPath(); g.moveTo(x, y); g.lineTo(goal.x, goal.y); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
  }
  /** A paper dart that pitches and rolls as the ship does. */
  _ship(x, y, R, at, f, u, velocity, small) {
    const g = this.g, F = local(unit(f), at), U = local(unit(off(u, unit(f))), at), S = local(unit(cross(u, f)), at), k = R * (small ? 0.17 : 0.14);
    const pt = (s, h, a) => { const [px, py, pz] = project([0, 1, 2].map((i) => S[i] * s + U[i] * h + F[i] * a)); return [x + px * k, y + py * k, pz]; };
    if (velocity && Math.hypot(...velocity) > 1) { const [vx, vy] = project(local(unit(velocity), at)), l = R * 0.3; g.strokeStyle = '#7dffe0'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + vx * l, y + vy * l); g.stroke(); g.fillStyle = '#7dffe0'; g.beginPath(); g.arc(x + vx * l, y + vy * l, 2.2, 0, TAU); g.fill(); }
    const nose = pt(0, 0, 1.55), left = pt(-1.05, 0, -0.85), right = pt(1.05, 0, -0.85), notch = pt(0, 0, -0.35), fin = pt(0, 0.75, -0.8);
    g.lineJoin = 'round'; g.lineWidth = 1.6; g.strokeStyle = CREAM;
    for (const [face, col] of [[[nose, left, notch], '#d92f8a'], [[nose, notch, right], '#b0226f'], [[nose, fin, notch], '#ff8a1e']].sort((a, b) => a[0].reduce((s, p) => s + p[2], 0) - b[0].reduce((s, p) => s + p[2], 0))) {
      g.beginPath(); face.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fillStyle = col; g.fill(); g.stroke();
    }
  }
  _names(things, W, small, taken) {
    const g = this.g, half = W / 2, put = [[half - 14, half - 16, 28, 26], ...taken], rank = (q) => (q.goal ? 0 : q.near ? 1 : q.b.def?.type === 'sun' ? 2 : 3);
    g.font = '800 10px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    let left = small ? 1 : 5;
    for (const q of [...things].sort((a, b) => rank(a) - rank(b) || a.d - b.d)) {
      if (!left) break; if (small && !q.goal && !q.near) continue;
      const name = this.tr(q.b.name), w = g.measureText(name).width + 4, size = q.near ? q.wide : 5;
      for (const [tx, ty] of [[q.x, q.y - size - 8], [q.x, q.y + size + 9], [q.x - size - w / 2 - 3, q.y], [q.x + size + w / 2 + 3, q.y]]) {
        const box = [tx - w / 2, ty - 6, w, 12];
        if (Math.hypot(Math.abs(tx - half) + w / 2, ty - half) > half - 3 || (!small && ty > W - 34) || put.some(([a, b, c, d]) => box[0] < a + c && a < box[0] + w && box[1] < b + d && b < box[1] + 12)) continue;
        put.push(box); g.lineWidth = 3; g.strokeStyle = '#120a24'; g.strokeText(name, tx, ty); g.fillStyle = q.goal ? YELLOW : CREAM; g.fillText(name, tx, ty); left--; break;
      }
    }
  }
  /** How far the target is, and whether it is above or below you. */
  _chip(W, goal) {
    const g = this.g, side = goal.p[1] >= 0 ? '▲' : '▼', text = `${side} ${this.tr(this.distance(goal.d))}`;
    g.font = '800 10px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = Math.min(g.measureText(text).width + 14, W * 0.62), x = (W - w) / 2, y = W - 27;
    g.fillStyle = INK; g.fillRect(x + 2, y + 2, w, 15); g.fillStyle = YELLOW; g.fillRect(x, y, w, 15); g.strokeStyle = INK; g.lineWidth = 1.5; g.strokeRect(x, y, w, 15); g.fillStyle = INK; g.fillText(text, W / 2, y + 8, w - 6);
  }
}
