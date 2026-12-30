// The Moon and the Sun pull the sea. How much it answers differs at every coast, so that is learned from two weeks of the live forecast there. With it the tide and its currents are known for any date.
import { jdAt, spinAt } from '../core/clock.js';
import { AU, moonAt, sunward, toEquator } from './orbits.js';

const RAD = Math.PI / 180, DAY = 864e5, HOUR = 36e5, LAGS = [0, 1.5 * DAY], N = 1 + LAGS.length * 8; // the sea also remembers the pull of a day and a half ago
const pull = (t) => [moonAt('Moon', jdAt(t)), sunward('Earth', jdAt(t)).map((v) => -v)].map((p, sun) => { const [x, y, z] = toEquator(p), r = Math.hypot(x, y, z), s = z / r; return { k: (sun ? 0.46 : 1) * ((sun ? AU : 3.844e8) / r) ** 3, s, c: Math.sqrt(1 - s * s), a: Math.atan2(y, x) }; });
/** The forces that raise the tide at a longitude: once and twice a day, for the Moon and the Sun, now and a day and a half ago. */
export function forces(t, lon, out = new Float64Array(N)) {
  let i = 0; out[i++] = 1; for (const lag of LAGS) { const T = t - lag, turn = spinAt(T) + lon * RAD; for (const { k, s, c, a } of pull(T)) { const H = turn - a, p = k * 2 * s * c, q = k * c * c; out[i++] = p * Math.cos(H); out[i++] = p * Math.sin(H); out[i++] = q * Math.cos(2 * H); out[i++] = q * Math.sin(2 * H); } } return out;
}
/** How a coast answers these forces. `h`: series of values, one every hour from `t0`. Returns the weights for each series, or null for one with too many gaps. */
export function learn(t0, lon, series) {
  const n = Math.max(...series.map((h) => h.length)), X = Array.from({ length: n }, (_, i) => forces(t0 + i * HOUR, lon));
  return series.map((h) => {
    const A = Array.from({ length: N }, () => new Float64Array(N + 1)); let used = 0; for (let i = 0; i < h.length; i++) { if (h[i] == null) continue; used++; const x = X[i]; for (let a = 0; a < N; a++) { for (let b = 0; b < N; b++) A[a][b] += x[a] * x[b]; A[a][N] += x[a] * h[i]; } } if (used < 200) return null;
    for (let a = 1; a < N; a++) A[a][a] += 1e-3 * used; // keeps the weights small where two weeks cannot tell two forces apart
    for (let c = 0; c < N; c++) { let p = c; for (let r = c; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < N; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= N; k++) A[r][k] -= f * A[c][k]; } }
    return A.map((r, i) => +(r[N] / r[i]).toFixed(4));
  });
}
const sum = (w, x) => { let s = 0; for (let i = 0; i < N; i++) s += w[i] * x[i]; return s; }, X = new Float64Array(N);

/** The tide at one place. Where the forecast reaches, it follows the forecast; before and after that the Moon and the Sun. */
export class Tide {
  /** `d`: what the forecast sent. */
  static from(lon, d) {
    const v = d.sea_level_height_msl?.filter((h) => h != null) ?? []; if (v.length < 200) return null; const q = new Tide(), mid = v.reduce((a, b) => a + b, 0) / v.length, way = (f) => d.ocean_current_velocity?.map((s, i) => (s == null || d.ocean_current_direction[i] == null ? null : s / 3.6 * f(d.ocean_current_direction[i] * RAD))) ?? [];
    Object.assign(q, { lon, t: d.time[0] * 1000, h: d.sea_level_height_msl.map((h) => (h == null ? null : h - mid)), e: way(Math.sin), n: way(Math.cos) }); // counted from the middle of the sea here
    q.w = learn(q.t, lon, [q.h, q.e, q.n]); if (!q.w[0]) return null; q.w[0][0] = 0; q.low = v.reduce((a, b) => Math.min(a, b)) - mid; q.high = v.reduce((a, b) => Math.max(a, b)) - mid; return q;
  }
  /** What to keep for a visit without internet. */
  pack() { return [this.lon, +this.low.toFixed(2), +this.high.toFixed(2), this.w]; }
  static unpack([lon, low, high, w]) { return Object.assign(new Tide(), { lon, low, high, w, t: 0, h: [], e: [], n: [] }); }
  _at(h, w, t) {
    const i = (t - this.t) / HOUR, j = Math.floor(i), a = h[j], b = h[j + 1], f = i - j, known = a == null || b == null ? null : a + (b - a) * f * f * (3 - 2 * f), edge = Math.min(i, h.length - 1 - i) / 8; if (known !== null && edge >= 1) return known;
    const m = w ? sum(w, forces(t, this.lon, X)) : 0; return known === null ? m : m + (known - m) * Math.max(0, edge); // the last hours lead over gently
  }
  level(t) { return this._at(this.h, this.w[0], t); }
  /** The current in m/s: [east, north]. It turns with the tide. */
  flow(t) { return [this._at(this.e, this.w[1], t), this._at(this.n, this.w[2], t)]; }
  /** The next high or low water: { t, high }. */
  next(t) {
    const S = 6e5, up = this.level(t + S) > this.level(t); let a = t, l = this.level(t); for (let i = 1; i < 160; i++) { const v = this.level(t + i * S); if (up ? v < l : v > l) return { t: a, high: up }; a = t + i * S; l = v; } return null;
  }
}
/** How the Moon and the Sun work together: 'spring' when they pull in one line, 'neap' when they work against each other. The sea follows a day or two later. */
export function together(t) {
  const [m, s] = [moonAt('Moon', jdAt(t)), sunward('Earth', jdAt(t))], a = ((Math.atan2(m[1], m[0]) - Math.atan2(-s[1], -s[0])) / RAD + 720) % 360, off = (x) => ((a - x + 540) % 360) - 180; // 0: new Moon, 180: full Moon
  for (const [at, kind, moon] of [[0, 'spring', 'new Moon'], [90, 'neap', 'half Moon'], [180, 'spring', 'full Moon'], [270, 'neap', 'half Moon']]) { const d = off(at); if (d > -10 && d < 38) return { kind, moon }; } return null;
}
