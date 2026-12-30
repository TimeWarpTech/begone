// The real trains of Finland, where they are right now: GPS, timetable and length from Fintraffic / digitraffic.fi (CC BY 4.0). No other country gives this away so freely yet.
import { lonLatOf } from '../world/terrain.js';

const API = 'https://rata.digitraffic.fi/api/v1/', EVERY = 5, KIND = { IC: 'InterCity', S: 'Pendolino', PYO: 'Night train', HL: 'Commuter train', HV: 'Commuter train', T: 'Freight train' };
const get = (u) => fetch(API + u, { signal: AbortSignal.timeout(12000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));

export class LiveTrains {
  /** `inside(lon, lat)` says whether a place is in Finland. */
  constructor(inside) { Object.assign(this, { inside, on: false, list: new Map(), stations: null, wait: 0, look: 0, skew: 0, busy: false }); }
  /** `d` is the direction of the player from the Earth's centre. Returns whether real trains run here. */
  update(d, dt) {
    if ((this.look -= dt) < 0) { this.look = 2; const [x, y] = this.at = lonLatOf(d.x, d.y, d.z); this.on = x > 19 && x < 32 && y > 59.5 && y < 70.2 && [[0, 0], [0.06, 0], [-0.06, 0], [0, 0.04], [0, -0.04]].some(([a, b]) => this.inside(x + a, y + b)); if (!this.on) this.list.clear(); }
    if (this.on && !this.busy && (this.wait -= dt) < 0) { this.wait = EVERY; this.busy = true; this._ask().catch((e) => { this.wait = 25; if (import.meta.env.DEV) console.warn('Live trains:', e.message); }).finally(() => { this.busy = false; }); }
    return this.on;
  }
  async _ask() {
    this.stations ??= new Map((await get('metadata/stations')).map((s) => [s.stationShortCode, { name: s.stationName.replace(/ asema$/, ''), lon: s.longitude, lat: s.latitude }]));
    const [x, y] = this.at, l = await get(`train-locations/latest/?bbox=${(x - 0.09).toFixed(3)},${(y - 0.045).toFixed(3)},${(x + 0.09).toFixed(3)},${(y + 0.045).toFixed(3)}`), now = Date.now(), seen = new Set();
    // A clock that is wrong would put every train in the wrong place.
    const age = now - Math.max(...l.filter((p) => p.speed > 5).map((p) => Date.parse(p.timestamp))); if (Number.isFinite(age) && (age - this.skew < 0 || age - this.skew > 45e3)) this.skew = age - 4000;
    for (const p of l) {
      const at = Date.parse(p.timestamp) + this.skew, id = `${p.departureDate}/${p.trainNumber}`, [lon, lat] = p.location.coordinates; if (now - at > 9e5 || p.speed > 5 && now - at > 9e4) continue; seen.add(id);
      let q = this.list.get(id); if (!q) this.list.set(id, q = { id, n: p.trainNumber, date: p.departureDate, fix: null, old: null, rows: null, told: 0 });
      if (q.fix && at <= q.fix.at) continue; q.old = q.fix && far(q.fix, { lon, lat }) > 25 ? q.fix : q.old; const v = p.speed / 3.6, b = q.fix, s = b ? (at - b.at) / 1000 : 0; q.fix = { at, lon, lat, v, a: s > 1 && s < 25 ? Math.max(-1, Math.min(0.8, (v - b.v) / s)) : 0 };
    }
    for (const id of this.list.keys()) if (!seen.has(id)) this.list.delete(id);
    for (const q of this.list.values()) if (now - q.told > 6e4) { q.told = now; this._plan(q).catch(() => { q.told = now - 4e4; }); }
  }
  /** What kind of train it is, where it goes and how long it is. */
  async _plan(q) {
    const [t] = await get(`trains/${q.date}/${q.n}`); if (!t) return; q.rows = t.timeTableRows.filter((r) => !r.cancelled); q.type = t.trainType; q.cat = t.trainCategory; q.line = t.commuterLineID;
    if (q.size === undefined && ['Long-distance', 'Commuter'].includes(q.cat)) q.size = await get(`compositions/${q.date}/${q.n}`).then((c) => Math.max(0, ...(c.journeySections ?? []).map((s) => s.totalLength)) || null, () => null); q.size ??= null;
    const name = (r) => this.stations.get(r?.stationShortCode)?.name, a = name(q.rows[0]), b = name(q.rows.at(-1)); q.people = ['Long-distance', 'Commuter'].includes(q.cat); q.ready = true;
    q.name = `${q.line ? `${q.line} train` : `${KIND[q.type] ?? (q.cat === 'Locomotive' ? 'Locomotive' : 'Train')} ${q.n}`}${a && b ? `, ${a} to ${b}` : ''}`;
  }
  /** The stop it stands at or comes to next: {name, lon, lat, here}. */
  stop(q) {
    const R = q.rows ?? []; let i = R.findLastIndex((r) => r.actualTime) + 1; if (q.fix.v < 1) { const near = R.find((r) => r.commercialStop && r.trainStopping && far(this.stations.get(r.stationShortCode), q.fix) < 700); if (near) return { ...this.stations.get(near.stationShortCode), here: true }; }
    for (; i < R.length; i++) if (R[i].type === 'ARRIVAL' && R[i].commercialStop) { const s = this.stations.get(R[i].stationShortCode); if (s && far(s, q.fix) > 700) return { ...s, here: false }; } return null;
  }
  /** The next station where people get on and off, after the one it stands at. */
  next(q) { const R = q.rows ?? [], k = R.findLastIndex((r) => r.actualTime), n = this.stop(q); for (let i = k + 1; i < R.length; i++) if (R[i].type === 'ARRIVAL' && R[i].commercialStop) { const s = this.stations.get(R[i].stationShortCode); if (s && !(n?.here && s.name === n.name)) return s; } return null; }
  /** Which way it drives, as [east, north], or null while that is not known. */
  way(q) {
    let a = q.old, b = q.fix; if (!a) { const R = q.rows ?? [], S = (r) => this.stations.get(r?.stationShortCode), k = R.findLastIndex((r) => r.actualTime); b = R.slice(k + 1).map(S).find((s) => s && far(s, q.fix) > 900) ?? q.fix; a = b === q.fix ? R.slice(0, k + 1).map(S).findLast((s) => s && far(s, q.fix) > 900) : q.fix; if (!a) return null; }
    const x = (b.lon - a.lon) * Math.cos(b.lat * Math.PI / 180), y = b.lat - a.lat, l = Math.hypot(x, y); return l ? [x / l, y / l] : null;
  }
}
/** How far a train has come since a report, and how fast it is now: it goes on braking or speeding up for a while. */
export function since(f, now) {
  const t = Math.min(60, Math.max(0, (now - f.at) / 1000)), a = f.a, k = a < 0 ? Math.min(t, 15, f.v / -a) : Math.min(t, 6), v = Math.max(0, f.v + a * k); return { m: f.v * k + a * k * k / 2 + v * (t - k), v };
}
/** Metres between two places close to each other. */
export const far = (a, b) => (a && b ? Math.hypot((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180), a.lat - b.lat) * 111195 : 1e9);
