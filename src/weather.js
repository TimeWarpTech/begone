// The weather as it is right now: clouds over the whole Earth, and wind, rain, snow, fog, thunder and warmth where you are. Without live data there is none.
import { Constants, Mesh, MeshBuilder, RawTexture, Scene, Texture, Vector3, Vector4 } from './babylon.js';
import { asker } from './ask.js';
import { lonLatOf } from './terrain.js';
import { mat } from './models.js';
import { Q } from './quality.js';
import { earthAir, giveMap } from './shaders.js';

const NOW = 'https://api.open-meteo.com/v1/forecast', CLOUDS = 'https://clouds.matteason.co.uk/images/', RAD = Math.PI / 180, HOURS = 3.6e6, COLS = 18, ROWS = 12, dot = Vector3.Dot, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const NAMES = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail' };
const LEAST = { 51: 0.2, 53: 0.5, 55: 1, 56: 0.2, 57: 1, 61: 0.6, 63: 2.5, 65: 8, 66: 0.6, 67: 5, 71: 0.5, 73: 1.5, 75: 4, 77: 0.3, 80: 1, 81: 3, 82: 9, 85: 1, 86: 4, 95: 4, 96: 6, 99: 9 }, ZERO = { cover: -1, dim: 0, gloom: 0, fog: 0, snow: 0, wet: 0, rain: 0, flakes: 0, e: 0, n: 0 };
const POINTS = Array.from({ length: COLS * ROWS }, (_, k) => [(k / COLS | 0) * 15 - 82.5, (k % COLS) * 20 - 170]);

export class Weather {
  constructor(scene, home, on) {
    Object.assign(this, { scene, home, on, cache: new Map(), wait: 0, map: 0, data: null, now: { ...ZERO }, wind: new Vector3(), drift: new Vector3(), flash: 0, next: 6, last: null, t: 0, fall: new Vector3() }); this.ask = asker(new Worker(new URL('./skyWorker.js', import.meta.url), { type: 'module' }));
    scene.fogMode = Scene.FOGMODE_EXP; scene.fogDensity = 0; const make = (name, color, shape) => { const m = shape(); m.material = mat(scene, name, '#000000', { emit: color, alpha: name === 'rain' ? 0.32 : 0.9 }); m.material.fogEnabled = false; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; const buf = new Float32Array(2400 * 16); m.thinInstanceSetBuffer('matrix', buf, 16, false); m.setEnabled(false); return { m, buf }; };
    this.drops = make('rain', '#b9c8d6', () => MeshBuilder.CreateBox('rain', { width: 0.012, height: 1, depth: 0.012 }, scene)); this.flakes = make('snow', '#f4f7fa', () => MeshBuilder.CreatePolyhedron('snow', { type: 1, size: 0.016 }, scene)); let s = 7; const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 8) / 16777216; this.pts = Float32Array.from({ length: 2400 * 3 }, r);
  }
  // ---------- clouds over the whole Earth ----------
  /** How much of the sky is covered, on a coarse grid around the Earth. Kept for three hours, so that few questions are asked. */
  async _grid() {
    try { const o = JSON.parse(localStorage.getItem('begone-sky')); if (Date.now() - o.at < 3 * HOURS) return o.c; } catch { /* nothing kept yet */ }
    try { const r = await fetch(`${NOW}?latitude=${POINTS.map((p) => p[0])}&longitude=${POINTS.map((p) => p[1])}&current=cloud_cover`, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw 0; const c = (await r.json()).map((q) => (q.current.cloud_cover ?? 50) / 100); if (c.length !== POINTS.length) throw 0; localStorage.setItem('begone-sky', JSON.stringify({ at: Date.now(), c })); return c; } catch { return null; }
  }
  async _clouds() {
    if (this.busy) return; this.busy = true; try {
      const cover = await this._grid(), d = await this.ask({ url: `${CLOUDS}${Q.lite ? '2048x1024' : '4096x2048'}/clouds.jpg`, cover }); const t = new RawTexture(d.v, d.W, d.H, Constants.TEXTUREFORMAT_R, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE); t.wrapU = Texture.WRAP_ADDRESSMODE; t.wrapV = Texture.CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = 8; giveMap('earth_clouds', t); this.seen = Date.now(); this.map = cover ? 3 * 3600 : 900;
    } catch (e) { this.map = 90; if (import.meta.env.DEV) console.warn('Clouds:', e.message); if (this.seen && Date.now() - this.seen > 12 * HOURS) { giveMap('earth_clouds', null); this.seen = 0; } } finally { this.busy = false; }
  }
  // ---------- the weather where you are ----------
  _load(lon, lat, key) {
    this.wait = 3; const q = { key, busy: true, lon, lat }; this.cache.set(key, q); if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    fetch(`${NOW}?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,rain,showers,snowfall,snow_depth,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility&wind_speed_unit=ms`, { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { q.busy = false; q.at = performance.now(); q.data = this.read(d.current, d.elevation, d.current.interval); }).catch(() => { this.cache.delete(key); this.wait = 30; });
  }
  /** Turns the numbers of the weather service into what the game needs. */
  read(c, elevation = 0, seconds = 900) {
    const code = c.weather_code ?? 0, snowy = code >= 71 && code <= 77 || code === 85 || code === 86, per = 3600 / (seconds || 900), wet = ((c.rain ?? 0) + (c.showers ?? 0)) * per, white = (c.snowfall ?? 0) * 10 * per; // mm of rain and of loose snow in an hour
    const rain = snowy ? wet : Math.max(wet, LEAST[code] ?? 0), flakes = snowy ? Math.max(white, LEAST[code] * 3) : white, sight = code === 45 || code === 48 ? Math.min(c.visibility ?? 500, 900) : c.visibility ?? 24000, cover = (c.cloud_cover ?? 0) / 100, a = ((c.wind_direction_10m ?? 0) + 180) * RAD, w = c.wind_speed_10m ?? 0;
    return { name: NAMES[code] ?? '', temp: c.temperature_2m, pressure: c.surface_pressure, elevation: elevation || 0, thunder: code >= 95, speed: w, gust: c.wind_gusts_10m ?? w, from: c.wind_direction_10m ?? 0, cover, dim: smooth(0.55, 0.95, cover) * 0.92, gloom: clamp(smooth(0.2, 6, rain + flakes * 0.15) * 0.85 + (code >= 95 ? 0.3 : 0)), fog: Math.max(0, 3.4 / Math.max(0.05, sight / 1000) - 0.3), snow: smooth(0.004, 0.06, c.snow_depth ?? 0), wet: smooth(0.05, 1, rain), rain, flakes, e: Math.sin(a) * w, n: Math.cos(a) * w };
  }
  /** `d` is the way from the middle of the Earth to the camera, `h` its height, `dry` is true where no rain can fall. */
  update(dt, d, h, focus, up, day, on, playing, dry) {
    if (on && (this.map -= dt) <= 0) { this.map = 60; this._clouds(); } const near = on && h < 14000 && playing;
    if (near) { const [lon, lat] = lonLatOf(d.x, d.y, d.z), x = Math.round(lon * 5) / 5, y = Math.round(lat * 5) / 5, key = `${x},${y}`; let q = this.cache.get(key); if (q?.at && performance.now() - q.at > 0.25 * HOURS) { this.cache.delete(key); q = null; } if (!q && (this.wait -= dt) <= 0) this._load(x, y, key); if (q?.data) { this.data = q.data; this.at = d.clone(); } }
    if (this.data && (!near && h > 40000 || this.at && dot(this.at, d) < 0.99995)) this.data = null; // more than about 60 km away it is no longer the weather here
    const T = this.fake ?? this.data ?? ZERO, N = this.now, far = !this.last || dot(this.last, d) < 0.99999, k = far || N.cover < 0 || T.cover < 0 ? 1 : 1 - Math.exp(-dt / 5); (this.last ??= new Vector3()).copyFrom(d); for (const i in ZERO) N[i] += (T[i] - N[i]) * k; this.live = T !== ZERO; this.t += dt;
    const e = this._e ??= new Vector3(), n = this._n ??= new Vector3(); e.set(-d.z, 0, d.x).normalize(); n.set(0, 1, 0).subtractInPlace(d.scale(d.y)).normalize(); const gust = 1 + 0.22 * Math.sin(this.t * 0.7) * Math.sin(this.t * 0.31 + 2); this.wind.copyFrom(e).scaleInPlace(N.e * gust).addInPlace(n.scale(N.n * gust)); this.drift.addInPlace(this.wind.scale(dt * 0.0018));
    // Thunder: the light comes at once, the sound with 343 m/s.
    this.flash *= Math.exp(-dt * 7); if (near && T.thunder && (this.next -= dt) < 0) { this.next = 4 + Math.random() * 14; const away = 600 + Math.random() * 6000; this.flash = clamp(2400 / away, 0.35, 1.6); setTimeout(() => { if (this.live) this.on.thunder(away); }, away / 343 * 1000); }
    const low = 1 - smooth(700, 2200, h - (this.data?.elevation ?? 0)), fog = N.fog * low, g = 0.02 + day * (0.62 - N.gloom * 0.3), F = [g * 0.93, g * 0.97, g]; this.sight = fog;
    this.scene.fogDensity = near ? fog / 1000 : 0; this.scene.fogColor.set(...F);
    const U = this.uni ??= [0, 0, 0].map(() => new Vector4()); if (this.told !== earthAir.length) { this.told = earthAir.length; for (const m of earthAir) { m.setVector4('uWx', U[0]); m.setVector4('uFog', U[1]); m.setVector4('uDrift', U[2]); } } // all materials share these three
    U[0].set(h < 60000 ? N.cover : -1, near ? N.dim : 0, near ? fog : 0, N.snow); U[1].set(F[0], F[1], F[2], N.gloom); U[2].set(this.drift.x, this.drift.y, this.drift.z, N.wet); const light = near && this.flash > 0.002 ? this.flash : 0; if (light !== this.lit) { this.lit = light; for (const m of earthAir) m.setFloat('uFlash', light); }
    const falls = near && !dry && h < 6000 && day >= 0, r = falls ? N.rain : 0, s = falls ? N.flakes : 0; this._fill(this.drops, r > 0.04 ? clamp(0.1 + Math.sqrt(r / 14)) : 0, focus, up, 3.8 + Math.min(5, r * 0.6), dt, false); this._fill(this.flakes, s > 0.1 ? clamp(0.12 + Math.sqrt(s / 45)) : 0, focus, up, 1.1, dt, true);
    this.on.noise(falls ? clamp(r / 10) : 0, near ? clamp(Math.hypot(N.e, N.n) * gust / 25) : 0);
  }
  /** Drops and flakes fill a box around you that repeats, so a few hundred are enough. */
  _fill(set, k, focus, up, speed, dt, soft) {
    const n = Math.floor(k * (Q.lite ? 500 : Q.big ? 2400 : 1300)), on = n > 0; if (set.m.isEnabled() !== on) set.m.setEnabled(on); if (!on) return; const S = soft ? 22 : 26, v = this.wind.scale(soft ? 1 : 0.8).subtractInPlace(up.scale(speed)), go = set.go ??= new Vector3(); go.addInPlace(v.scale(dt)); for (const a of ['x', 'y', 'z']) go[a] %= S * 1000;
    const y = v.normalizeToNew(), x = Vector3.Cross(y, Math.abs(y.y) < 0.9 ? Vector3.Up() : Vector3.Right()).normalize(), z = Vector3.Cross(x, y), long = soft ? 1 : 0.16 + v.length() * 0.035, B = set.buf, P = this.pts, X = (focus.x - go.x) % S / S, Y = (focus.y - go.y) % S / S, Z = (focus.z - go.z) % S / S;
    for (let i = 0; i < n; i++) { const o = i * 16; let a = P[i * 3] - X, b = P[i * 3 + 1] - Y, c = P[i * 3 + 2] - Z; a -= Math.floor(a) + 0.5; b -= Math.floor(b) + 0.5; c -= Math.floor(c) + 0.5; B[o] = x.x; B[o + 1] = x.y; B[o + 2] = x.z; B[o + 3] = 0; B[o + 4] = y.x * long; B[o + 5] = y.y * long; B[o + 6] = y.z * long; B[o + 7] = 0; B[o + 8] = z.x; B[o + 9] = z.y; B[o + 10] = z.z; B[o + 11] = 0; const w = soft ? Math.sin(this.t * 1.3 + i) * 0.25 : 0; B[o + 12] = a * S + x.x * w; B[o + 13] = b * S + x.y * w; B[o + 14] = c * S + x.z * w; B[o + 15] = 1; }
    set.m.thinInstanceCount = n; set.m.thinInstanceBufferUpdated('matrix');
  }
  /** Wind gets stronger with height. */
  blow(h) { return this.wind.scale(clamp((Math.max(2, h) / 10) ** 0.16, 0.7, 2.4)); }
  /** Warmth in °C and pressure in hPa at a height above the sea, or null without live data. */
  air(h) { const q = this.fake ?? this.data; if (!q || q.temp == null || h > 11000) return null; const up = h - q.elevation, T = q.temp - up * 0.0065; return { temp: T, pressure: q.pressure * Math.exp(-up / (29.27 * (q.temp + 273.15 - up * 0.00325))) }; }
  get text() { const q = this.fake ?? this.data; return q ? `${q.name} · wind ${Math.round(q.speed)} m/s from ${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(q.from / 45) % 8]}` : ''; }
}
