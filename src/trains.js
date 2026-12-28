// Metro trains: they follow the real tracks through the tunnels, stop at the real stations, and you can ride them.
// The map has no timetables, so when they come is made up. Only the few trains around you exist.
import { Mesh, MeshBuilder, Quaternion, TransformNode, Vector3 } from './babylon.js';
import { mat, tint } from './models.js';
import { Q } from './quality.js';

const CAR = 16.6, CARS = 4, LEN = CAR * CARS, TOP = 19, ACC = 1.1, BRAKE = 1.15, WAIT = 14, FLOOR = 0.62, HALF = 1.3, DOORS = [-4, 4], COLOURS = ['#1f5fae', '#c0392b', '#1e8449', '#d9822b', '#7d3c98'];
const dot = Vector3.Dot, look = (f, u) => { const z = f.normalizeToNew(), x = Vector3.Cross(u, z).normalize(); return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z); };

/** One carriage as a single mesh, with holes for the windows. `open` is the side whose doors are open: 1, -1 or 0. */
function carriage(scene, paint, colour, open) {
  const parts = [], box = (w, h, d, x, y, z, c) => { const m = MeshBuilder.CreateBox('train', { width: w, height: h, depth: d }, scene); m.position.set(x, y, z); parts.push(tint(m, c)); }, L = 8, SHELL = '#d5d9dc', DARK = '#2a2d33', SEAT = colour;
  box(2.6, 0.12, L * 2, 0, FLOOR - 0.06, 0, '#6b6f75'); box(2.3, 0.25, L * 2 - 1, 0, 0.42, 0, DARK); for (const z of [-5.3, 5.3]) box(1.75, 0.4, 2.6, 0, 0.32, z, '#191b1f');
  box(2.5, 0.08, L * 2, 0, 3.12, 0, SHELL); box(1.7, 0.12, L * 2 - 1, 0, 3.2, 0, '#9aa0a6');
  for (const s of [-1, 1]) {
    const x = s * 1.27; box(0.06, 0.5, L * 2, x, 2.87, 0, SHELL);
    for (const [a, b] of [[-L, -4.75], [-3.25, 3.25], [4.75, L]]) {
      const m = (a + b) / 2, w = b - a; box(0.06, 0.62, w, x, 1.18, m, SHELL); box(0.07, 0.4, w, x, 0.68, m, colour); for (const z of w > 5 ? [a + 0.1, m, b - 0.1] : [a + 0.1, b - 0.1]) box(0.06, 1.2, 0.2, x, 2.05, z, SHELL);
      box(0.46, 0.1, w - 0.5, s * 0.98, 1.06, m, SEAT); box(0.36, 0.4, w - 0.6, s * 1.02, 0.82, m, DARK); box(0.08, 0.5, w - 0.5, s * 1.18, 1.36, m, SEAT);
    }
    for (const z of DOORS) for (const q of [-1, 1]) { // two leaves for each door
      const o = open === s ? 0.72 : 0, dz = z + q * (0.375 + o), dx = x + (o ? s * 0.06 : -s * 0.01); box(0.05, 0.95, 0.74, dx, 1.09, dz, colour); box(0.05, 0.16, 0.74, dx, 2.55, dz, colour); for (const e of [-0.32, 0.32]) box(0.05, 0.95, 0.1, dx, 2.02, dz + e, colour);
    }
  }
  for (const z of [-L, L]) { box(2.56, 0.9, 0.08, 0, 1.05, z, colour); box(2.56, 0.45, 0.08, 0, 2.88, z, SHELL); for (const x of [-1.15, 0, 1.15]) box(x ? 0.26 : 0.1, 1.2, 0.08, x, 2.08, z, SHELL); }
  for (const z of [-2.9, 2.9]) for (const x of [-1.12, 1.12]) box(0.05, 2.4, 0.05, x, 1.85, z, '#e8c33a'); // beside the doors, out of the way of the camera
  const m = Mesh.MergeMeshes(parts, true, true); m.name = 'train'; m.material = paint; m.isPickable = false; m.setEnabled(false); return m;
}

export class Trains {
  constructor(scene, earth, tunnels, on) {
    Object.assign(this, { scene, earth, tunnels, on, list: [], pool: [], t: 0, wait: 0, models: [], _up: new Vector3() });
  }
  // ---------- the tracks ----------
  _net(T) { if (T.adj) return T.adj; T.adj = new Map(); for (const s of T.segs) if (!s.open) for (const p of [s.a, s.b]) { const l = T.adj.get(p); if (l) l.push(s); else T.adj.set(p, [s]); } T.ends = [...T.adj].filter(([, l]) => l.length === 1).map(([p]) => p); return T.adj; }
  /** The straightest way on from the last point of a path, also into the next square of the map. */
  _next(e) {
    const s0 = e.s, k0 = s0.b === e.p ? 1 : -1, dx = s0.dx * k0, dy = s0.dy * k0; let best = null;
    const look1 = (T, p) => { for (const s of this._net(T).get(p) ?? []) { if (s === s0) continue; const k = s.a === p ? 1 : -1, q = (s.dx * dx + s.dy * dy) * k; if (q > 0.75 && (!best || q > best.q)) best = { q, s, T, p: k > 0 ? s.b : s.a }; } }; look1(e.T, e.p);
    if (!best) for (const T of this.tunnels.list.values()) { if (T === e.T || !T.segs[0]?.road.rail) continue; this._net(T); for (const p of T.ends) if (Math.abs(p.x - e.p.x) < 6 && Math.abs(p.y - e.p.y) < 6 && Math.abs(p.h - e.p.h) < 2.5) look1(T, p); }
    return best;
  }
  _push(path, s, T, p) { const e = path[path.length - 1], v = new Vector3(...p.d).scaleInPlace(p.h); path.push({ v, at: e ? e.at + Vector3.Distance(e.v, v) : 0, s, T, p }); }
  /** Makes a path at least `far` metres longer, as long as there is track. */
  _extend(path, far) { const to = path[path.length - 1].at + far; for (let i = 0; i < 400 && path[path.length - 1].at < to; i++) { const n = this._next(path[path.length - 1]); if (!n) return false; this._push(path, n.s, n.T, n.p); } return true; }
  _turn(path) { const n = path.length, end = path[n - 1].at; return path.map((_, i) => { const e = path[n - 1 - i]; return { ...e, at: end - e.at, s: i ? path[n - i].s : null, T: i ? path[n - i].T : e.T }; }); }
  /** Where on its path a train has to stop: with its middle at the station. One station can be marked on several pieces of track; the closest counts. */
  _halts(t, from = -0.6) {
    const all = [], P = t.path; for (let i = 1; i < P.length; i++) { const s = P[i].s; if (!s?.halt) continue; const at = P[i - 1].at + (P[i].at - P[i - 1].at) * (s.b === P[i].p ? s.haltT : 1 - s.haltT), l = all.at(-1); if (l && (l.name === s.halt && at - l.at < 280 || at - l.at < 90)) { if (s.haltM < l.s.haltM) Object.assign(l, { at, name: s.halt, s }); } else all.push({ at, name: s.halt, s }); }
    const gone = t.last; t.halts = all.filter((h) => h.at + LEN / 2 > t.s + from && !(gone && h.name === gone.name && Math.abs(h.at - gone.at) < 280));
  }
  /** Trains keep right where two tracks lie side by side. */
  _way(q) {
    if (q.road.way) return q.road.way; const g = this.tunnels.grid, find = (z) => [2.8, 3.8, 5, 6.5].some((m) => { const x = q.a.x - q.dy * m / q.unit * z, y = q.a.y + q.dx * m / q.unit * z; return (g.get(Math.floor(x / 64) * 2e6 + Math.floor(y / 64)) ?? []).some((o) => o.road !== q.road && o.road.rail && Math.abs(o.dx * q.dx + o.dy * q.dy) > 0.9 && Math.abs(o.a.h - q.a.h) < 2 && this.tunnels._near(o, x, y).e < 0.9 / q.unit); });
    const right = find(1), left = find(-1), k = left && !right ? 1 : right && !left ? -1 : Math.random() < 0.5 ? 1 : -1; return q.road.way = k; // map y points south, so +1 is the right-hand side
  }
  // ---------- coming and going ----------
  _paint() { if (!this.paint) { this.paint = mat(this.scene, 'trainPaint', '#ffffff', { spec: 0.25 }); this.paint.emissiveColor.set(0.34, 0.33, 0.3); this.paint.backFaceCulling = false; this.white = mat(this.scene, 'trainLamp', '#000000', { emit: '#fff4d6' }); this.red = mat(this.scene, 'trainTail', '#000000', { emit: '#e0312a' }); } }
  _make() {
    if (this.pool.length) return this.pool.pop();
    const c = this.made = (this.made ?? -1) + 1, M = this.models[c % COLOURS.length];
    return { cars: Array.from({ length: CARS }, (_, i) => {
      const root = new TransformNode('trainCar', this.scene), put = (m) => { m.parent = root; m.isPickable = false; return m; }; root.rotationQuaternion = new Quaternion();
      const lamp = (w, h, d, x, y, z, material) => { const m = put(MeshBuilder.CreateBox('trainLight', { width: w, height: h, depth: d }, this.scene)); m.position.set(x, y, z); m.material = material; }; lamp(0.3, 0.03, 14, 0, 3.05, 0, this.white); if (!i || i === CARS - 1) for (const x of [-0.85, 0.85]) lamp(0.32, 0.16, 0.05, x, 0.95, i ? -8.05 : 8.05, i ? this.red : this.white);
      return { root, body: M.map((m) => { const q = put(m.clone('train')); q.setEnabled(false); return q; }), c: new Vector3(), f: new Vector3(), u: new Vector3(), q: root.rotationQuaternion, shown: -1 };
    }) };
  }
  /** Sends a train towards a station, from far enough away that you do not see it appear. */
  _send(h, me) {
    for (const w of [this._way(h.s), -this._way(h.s)]) {
      const back = []; this._push(back, h.s, h.T, w > 0 ? h.s.b : h.s.a); this._push(back, h.s, h.T, w > 0 ? h.s.a : h.s.b); this._extend(back, 300); const path = this._turn(back), end = path[path.length - 1].at; if (end < LEN * 1.5 + 8) continue;
      const at = (s) => this._at(path, s), from = at(LEN + 2); if (Vector3.Distance(from, me) < 100 || Vector3.Distance(at(LEN / 2), me) < 100) continue; if (this.list.some((t) => t.cars.some((c) => Math.min(Vector3.Distance(c.c, from), Vector3.Distance(c.c, at(1))) < 90))) continue;
      const t = Object.assign(this._make(), { path, s: LEN + 2, v: TOP * 0.8, halts: null, last: null, stop: null, stuck: 0, left: false, need: 0 }); this._extend(path, 1200); this._halts(t); this._place(t); this.list.push(t); return true;
    } return false;
  }
  _gone(t) { for (const c of t.cars) c.root.setEnabled(false); this.pool.push(t); }
  clear() { if (!this.list.length) return; this.list.forEach((t) => this._gone(t)); this.list = []; }
  // ---------- moving ----------
  _at(path, s) { let a = 0, b = path.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (path[m].at <= s) a = m; else b = m; } const p = path[a], q = path[b]; return Vector3.Lerp(p.v, q.v, Math.min(1, Math.max(0, (s - p.at) / (q.at - p.at || 1)))); }
  _place(t) { t.cars.forEach((c, i) => { const m = t.s - CAR * (i + 0.5), a = this._at(t.path, m + 5.3), b = this._at(t.path, m - 5.3); c.c = a.add(b).scaleInPlace(0.5); c.f = a.subtractInPlace(b).normalize(); c.u = c.c.normalizeToNew(); c.r = Vector3.Cross(c.u, c.f).normalize(); c.q.copyFrom(look(c.f, c.u)); }); }
  /** A point in the space of one carriage: to the right, up and forward. */
  local(c, p) { const v = p.subtract(c.c); return new Vector3(dot(v, c.r), dot(v, c.u), dot(v, c.f)); }
  world(c, x, y, z) { return c.c.add(c.r.scale(x)).addInPlace(c.u.scale(y)).addInPlace(c.f.scale(z)); }
  /** How far along the track ahead of a train something is, or 1e9 if it is not on that track. */
  _ahead(t, p, w) {
    const P = t.path; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if (b.at < t.s) continue; if (a.at > t.s + 200) break; const L = b.at - a.at || 1, d = b.v.subtract(a.v).scaleInPlace(1 / L), v = p.subtract(a.v), z = dot(v, d); if (z < -1 || z > L + 1 || a.at + z < t.s - 1) continue; const u = this._up.copyFrom(a.v).normalize(), y = dot(v, u); if (Math.abs(y) < 3 && v.lengthSquared() - z * z - y * y < w * w) return a.at + z - t.s; } return 1e9;
  }
  _drive(t, dt, things) {
    if (t.stop) { t.stop.t -= dt; if (t.stop.t < 1.2 && !t.stop.shut) { t.stop.shut = true; this.on.doors(t, false); } if (t.stop.t > 0) return; t.last = t.stop.h; t.halts = t.halts.filter((h) => h !== t.last); t.last.s.next = this.t + 32; t.stop = null; t.left = false; }
    const end = () => t.path[t.path.length - 1].at; if (end() - t.s < 900 && this.t > t.need) { if (!this._extend(t.path, 500)) t.need = this.t + 1; this._halts(t); }
    const h = t.halts.find((q) => q.at + LEN / 2 > t.s - 0.5); let room = end() - 1 - t.s, why = 'end'; if (h && (h.at + LEN / 2 - t.s < room || t.need > this.t && h.at < end())) { room = Math.min(room, h.at + LEN / 2 - t.s); why = 'halt'; } // where the track ends just after a station, it stops a little early
    // It brakes for whatever is on the track ahead.
    for (const p of things) { const a = this._ahead(t, p, HALF + 0.1); if (a < 190 && a - 4 < room) { room = Math.max(0, a - 4); why = 'way'; } }
    for (const o of this.list) if (o !== t) for (const c of o.cars) { if (Vector3.DistanceSquared(c.c, t.cars[0].c) > 48400) continue; const a = this._ahead(t, c.c, 1.9) - CAR / 2; if (a < 190 && a - 8 < room) { room = Math.max(0, a - 8); why = 'way'; } }
    t.why = why; t.v = Math.min(TOP, t.v + ACC * dt, Math.sqrt(2 * BRAKE * Math.max(0, room))); t.s += Math.min(t.v * dt, Math.max(0, room));
    if (why === 'halt' && room < 0.25) { t.v = 0; t.stuck = 0; t.stop = { t: WAIT, h, side: this._door(t, h) }; this.on.doors(t, true); } else if (why !== 'halt' && room < 1.5 && t.v < 1.8) { t.v = 0; t.stuck += dt; if (t.stuck > (why === 'end' ? 9 : 25) && !(why === 'end' && this.tunnels.busy)) this._back(t); } else t.stuck = 0;
    while (t.path.length > 4 && t.path[2].at < t.s - LEN - 60) t.path.shift();
  }
  /** Goes back the way it came. */
  _back(t) { const old = t.path[t.path.length - 1].at; t.path = this._turn(t.path); t.s = old - t.s + LEN; t.stuck = 0; t.need = 0; t.last = null; this._halts(t, 3); this.on.turned(t); }
  /** Which side of the train the platform is on, seen in driving direction. */
  _door(t, h) { const T = this.tunnels, q = h.s, a = T._side(q, 1), b = T._side(q, -1), m = this.local(t.cars[1], this.me ?? t.cars[1].c).x, k = dot(new Vector3(...q.b.d).subtractInPlace(new Vector3(...q.a.d)), t.cars[1].f) > 0 ? 1 : -1; return a && b ? (m >= 0 ? 1 : -1) : a ? k : b ? -k : m >= 0 ? 1 : -1; }
  /** `me` is the player and `things` everything a train brakes for, both counted from the Earth's centre. `below` says if the player is underground. */
  update(dt, me, below, things, ride) {
    this.t += dt; this.me = me; if (!below && !ride) { if (this.list.length && (this.wait += dt) > 4) this.clear(); else for (const t of this.list) for (const c of t.cars) c.root.setEnabled(false); return; } this.wait = 0;
    const n = this.ready ?? 0; if (n < COLOURS.length * 3) { this._paint(); (this.models[n / 3 | 0] ??= []).push(carriage(this.scene, this.paint, COLOURS[n / 3 | 0], [0, 1, -1][n % 3])); this.ready = n + 1; return true; } // one model per picture, so the game does not stop for it
    if ((this.ask = (this.ask ?? 0) - dt) < 0) {
      this.ask = 1.2; this.list = this.list.filter((t) => { if (t === ride?.t || Vector3.Distance(t.cars[1].c, me) < 750) return true; this._gone(t); return false; });
      if (this.list.length < (Q.lite ? 3 : Q.big ? 6 : 4)) { const l = this.tunnels.halts.filter((h) => { const s = h.s; if ((s.next ?? 0) > this.t || !this.tunnels.list.has(h.T.key)) return false; h.v ??= new Vector3(...s.a.d).scaleInPlace(s.a.h); h.e = Vector3.Distance(h.v, me); return h.e < 420 && !this.list.some((t) => t.stop?.h.s === s || t.halts.some((q) => q.s === s)); }).sort((a, b) => a.e - b.e); for (const h of l.slice(0, 4)) if (this._send(h, me)) break; else h.s.next = this.t + 8; }
    }
    for (const t of this.list) { this._drive(t, dt, t === ride?.t ? things.slice(1) : things); this._place(t); }
    for (const t of this.list) for (const c of t.cars) c.near = Vector3.Distance(c.c, me);
    return true;
  }
  /** Puts the carriages in their places on the screen, after the player has moved. */
  draw(focus) {
    const o = this.earth.pos.subtract(focus); for (const t of this.list) for (const c of t.cars) { const show = c.near < 480; if (c.root.isEnabled(false) !== show) c.root.setEnabled(show); if (!show) continue; c.root.position.copyFrom(c.c).addInPlace(o); const k = t.stop && !t.stop.shut ? (t.stop.side > 0 ? 1 : 2) : 0; if (k !== c.shown) { c.body.forEach((m, i) => m.setEnabled(i === k)); c.shown = k; } }
  }
  /** A stopped train with open doors within reach. */
  door(me) { for (const t of this.list) { if (!t.stop || t.stop.shut || t.left) continue; for (let i = 0; i < CARS; i++) { const q = this.local(t.cars[i], me); if (Math.abs(q.z) < CAR / 2 && Math.abs(q.x) < 4.3 && Math.abs(q.y) < 2.5) return { t, i, z: DOORS.reduce((a, b) => (Math.abs(b - q.z) < Math.abs(a - q.z) ? b : a)) }; } } return null; }
  /** The push that keeps something `w` metres wide out of the trains, or null. */
  push(p, w) { for (const t of this.list) for (const c of t.cars) { if (Vector3.DistanceSquared(p, c.c) > 150) continue; const q = this.local(c, p), m = HALF + 0.05 + w - Math.abs(q.x); if (m > 0 && Math.abs(q.z) < CAR / 2 + w && q.y > -1.5 && q.y < 3) return c.r.scale(q.x < 0 ? -m : m); } return null; }
  /** The name of the next station on the way, if the track there is known. */
  coming(t) { return (t.stop ? t.halts.find((h) => h !== t.stop.h && h.at > t.stop.h.at) : t.halts.find((h) => h.at + LEN / 2 > t.s))?.name; }
}
export const RIDE = { floor: FLOOR, x: 0.72, z: 7.5, inside: (q) => Math.abs(q.x) < 1.05 && q.y > FLOOR + 0.25 && q.y < 2.92 && Math.abs(q.z) < 7.7 };
