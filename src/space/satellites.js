// Real satellites, each at its real place now. The orbits come from CelesTrak (measured by the US Space Force), the way along them from the SGP4 formulas.
// CelesTrak is free and shared by everyone: each list is asked for at most twice a day and kept.
import { json2satrec, sgp4, gstime, jday } from 'satellite.js';
import { Mesh, VertexData } from '../core/babylon.js';
import { shader } from '../world/shaders.js';
const URL_ = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=json&', HALF_DAY = 12 * 36e5, GM = 3.986004418e5, FIELDS = ['OBJECT_NAME', 'NORAD_CAT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'];
// Per list: brightness 1,000 km away in full sunlight (null: too faint for the eye), and how it looks close by.
const LISTS = [['visual', 'GROUP=visual', 3.4], ['gps', 'GROUP=gps-ops', null], ['starlink', 'NAME=STARLINK-310', 5.2], ['tv', 'GROUP=geo', null]];
export const STATIONS = { 25544: -1.8, 48274: 0, 20580: 2.2 };
const nice = (n) => (/^STARLINK/.test(n) ? n.replace('STARLINK-', 'Starlink ') : /PRN (\d+)/.test(n) ? `GPS satellite ${+/PRN (\d+)/.exec(n)[1]}` : / R\/B/.test(n) ? `Rocket stage ${n.replace(/ R\/B.*/, '')}` : n);

/** One satellite. `p` is its place in km, in axes that do not turn. */
class Sat {
  constructor(a, mag) { Object.assign(this, { name: nice(a[0]), id: a[1], a, mag, kind: / R\/B/.test(a[0]) ? 'stage' : 'sat', epoch: Date.parse(`${a[2].slice(0, 23)}Z`), t: NaN, p: [0, 0, 0], q: null, ok: false }); }
  rec(still) { const o = Object.fromEntries(FIELDS.map((f, i) => [f, this.a[i]])); if (still) o.BSTAR = 0; return json2satrec({ ...o, OBJECT_ID: '', EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 0 }); }
  /** The full formula runs only every few seconds. Between, gravity alone moves it: less than a centimetre off. */
  at(t) {
    let d = (t - this.t) / 1000; if (!(Math.abs(d) < (this.slow ? 20 : 2))) {
      const min = (t - this.epoch) / 6e4, far = Math.abs(min) > 28800; // over 20 days away its real place is not known, and the drag of the air would make it fall
      const r = far ? this.r0 ??= this.rec(true) : this.r1 ??= this.rec(false); let s = null; try { s = sgp4(r, min); } catch { /* it has fallen down */ } this.ok = !!s?.position && isFinite(s.position.x); this.t = t; d = 0; if (!this.ok) return null;
      const { x, y, z } = s.position, v = s.velocity, R = Math.hypot(x, y, z), k = -GM / R ** 3 / 2; this.slow = R > 2e4; this.q = [x, y, z, v.x, v.y, v.z, x * k, y * k, z * k];
    }
    if (!this.ok) return null; const q = this.q, p = this.p; for (let i = 0; i < 3; i++) p[i] = q[i] + (q[i + 3] + q[i + 6] * d) * d; return p;
  }
}
export class Satellites {
  constructor(scene) {
    this.list = []; this.by = new Map(); this.wait = 1; const N = this.N = 72, m = this.mesh = new Mesh('satlights', scene), d = new VertexData(), idx = [], uv = []; this.pos = new Float32Array(N * 12); this.col = new Float32Array(N * 16); this.shown = 0;
    for (let i = 0; i < N; i++) { idx.push(...[0, 1, 2, 2, 1, 3].map((k) => k + i * 4)); for (let q = 0; q < 4; q++) uv.push(q & 1 ? 1 : -1, q & 2 ? 1 : -1); }
    d.positions = this.pos; d.colors = this.col; d.uvs = uv; d.indices = idx; d.applyToMesh(m, true); m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.hasVertexAlpha = false; m.alphaIndex = 0; m.material = shader(scene, 'farlight', ['uDim'], [], { blend: 'add', attributes: ['position', 'uv', 'color'] }); m.setEnabled(false);
  }
  async load() {
    if (this.busy) return; this.busy = true; let bad = false;
    for (const [name, ask, mag] of LISTS) {
      const key = `begone-sat-${name}`; let kept = null; try { kept = JSON.parse(localStorage.getItem(key)); } catch { /* nothing kept yet */ }
      if (!kept || Date.now() - kept.at > HALF_DAY) try {
        const r = await fetch(URL_ + ask, { signal: AbortSignal.timeout(20000) }), d = r.ok ? await r.json() : null; if (!Array.isArray(d) || !d.length) throw new Error(`answer ${r.status}`);
        kept = { at: Date.now(), d: d.map((o) => FIELDS.map((f) => o[f])) }; try { localStorage.setItem(key, JSON.stringify(kept)); } catch { /* no room: ask again next time */ }
      } catch (e) { bad = true; if (import.meta.env?.DEV) console.warn('Satellites:', name, e.message); }
      if (kept && this[name] !== kept.at) { this[name] = kept.at; for (const a of kept.d) { const s = new Sat(a, STATIONS[a[1]] ?? mag); s.group = name; if (name === 'visual' || !this.by.has(s.id)) this.by.set(s.id, s); } this.list = [...this.by.values()]; await new Promise((r) => setTimeout(r, 50)); }
    }
    this.busy = false; this.wait = bad ? 1800 : 3600;
  }
  /** Asks for the lists when it is time. */
  tick(dt, on) { if (on && (this.wait -= dt) <= 0) { this.wait = 60; this.load(); } }
  /** Turns the still axes of the orbits into those of the turning Earth: [cos, sin]. */
  turn(t) { const d = new Date(t), g = gstime(jday(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds() + d.getUTCMilliseconds() / 1000)); return [Math.cos(g), Math.sin(g)]; }
  /** Place from the centre of the Earth in metres, in the Earth's own game axes (x to longitude 0, y to the pole, z to 90° east), or null. */
  static place(s, t, [c, n], out = [0, 0, 0]) { const p = s.at(t); if (!p) return null; const x = p[0] * c + p[1] * n, z = p[1] * c - p[0] * n, r = Math.hypot(x, p[2], z), k = p[2] / r, w = Math.hypot(x, z) || 1e-9, h = r - 6378.137 * (1 - k * k / 298.257); // the real Earth is a bit flat, the game's is a ball: keep the height and the latitude of the map
    const a = Math.asin(k) + 2 * k * (w / r) / 298.257 * 6378.137 / r, R = (6371 + h) * 1000, q = R * Math.cos(a) / w; out[0] = x * q; out[1] = R * Math.sin(a); out[2] = z * q; return out; }
  /** The satellites that shine in the sunlight, as moving points. `eye` counts from the centre of the Earth, `sun` is the way to the Sun, both in the Earth's axes; `turned` brings a direction into the game's axes. */
  lights(t, eye, sun, camera, s0, on, turned) {
    this.mesh.setEnabled(on && this.list.length > 0); if (!on || !this.list.length) { this.shown = 0; return; }
    const T = this.turn(t), o = this._o ??= [0, 0, 0], R = Math.hypot(...eye), ground = R < 6.6e6; let i = 0; this.high = null;
    for (const s of this.list) {
      if (s.mag == null || i >= this.N || !Satellites.place(s, t, T, o)) continue; const x = o[0] - eye[0], y = o[1] - eye[1], z = o[2] - eye[2], l = Math.hypot(x, y, z); if (l < 6e4 || l > 8e6) continue;
      const up = (x * eye[0] + y * eye[1] + z * eye[2]) / l / R; if (ground && up < 0.03) continue; const b = o[0] * sun.x + o[1] * sun.y + o[2] * sun.z; if (b < 0 && o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - b * b < 6.40e6 ** 2) continue; // in the shadow of the Earth
      const a = Math.acos(Math.max(-1, Math.min(1, -(x * sun.x + y * sun.y + z * sun.z) / l))), lit = Math.max(0.03, (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI), m = s.mag + 5 * Math.log10(l / 1e6) - 2.5 * Math.log10(lit) - 1.2 + (ground ? 0.25 / (up + 0.05) - 0.24 : 0); if (m > Math.min(6, s0.limit)) continue;
      if (s.id === 25544 && up > 0.35) this.high = s; const k = Math.min(9, 3 * 10 ** (-0.2 * (m - 1))) * Math.min(1, (s0.limit - m) * 1.2), size = Math.max(0.62 * s0.px, 0.0005) * (1 + 0.25 * Math.min(5, Math.max(0, 1.5 - m))), v = turned(x / l, y / l, z / l);
      for (let q = 0; q < 4; q++) { const p = (i * 4 + q) * 3, c = (i * 4 + q) * 4; this.pos[p] = v.x; this.pos[p + 1] = v.y; this.pos[p + 2] = v.z; this.col[c] = k; this.col[c + 1] = k * 0.96; this.col[c + 2] = k * 0.88; this.col[c + 3] = size; } i++;
    }
    this.mesh.position = camera; this.mesh.material.setFloat('uDim', s0.dim); if (!i && !this.shown) return; this.pos.fill(1, i * 12); this.col.fill(0, i * 16); this.shown = i; this.mesh.updateVerticesData('position', this.pos); this.mesh.updateVerticesData('color', this.col);
  }
}
