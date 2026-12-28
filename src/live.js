// The sky and the sea as they are right now: the aurora forecast of NOAA and the wave forecast of Open-Meteo.
import { degC, fmtV, tall } from './units.js';
import { Constants, RawTexture, Texture, Vector3 } from './babylon.js';
import { asker } from './ask.js';
import { lonLatOf, unpack } from './terrain.js';
const LIGHTS = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', WAVES = 'https://marine-api.open-meteo.com/v1/marine', RAD = Math.PI / 180, dot = Vector3.Dot;

/** How likely the northern and southern lights are, for every degree of the Earth. Without real numbers there are none. */
export class Lights {
  constructor(scene, material) {
    this.a = new Uint8Array(360 * 181); this.on = false; this.wait = 0; this.buf = new Uint8Array(360 * 181 * 4);
    this.t = RawTexture.CreateRGBATexture(this.buf, 360, 181, scene, false, false, Texture.BILINEAR_SAMPLINGMODE); this.t.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE; this.t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE; material.setTexture('uOval', this.t);
  }
  set(points) { this.a.fill(0); for (const [lon, lat, v] of points) { const k = (lat + 90) * 360 + ((lon % 360) + 360) % 360; this.a[k] = v; this.buf[k * 4] = Math.min(255, v * 2.55); } this.t.update(this.buf); this.on = true; this.at = performance.now(); }
  update(dt) {
    if ((this.wait -= dt) > 0) return; this.wait = 600; // NOAA makes a new one every few minutes
    fetch(LIGHTS).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => this.set(d.coordinates)).catch(() => { this.wait = 60; if (this.on && performance.now() - this.at > 5.4e6) { this.on = false; this.a.fill(0); } });
  }
  /** The chance in percent straight above a direction. */
  chance(d) { const [lon, lat] = lonLatOf(d.x, d.y, d.z); return this.a[Math.round(lat + 90) * 360 + (Math.round(lon) + 360) % 360]; }
  /** Whether any could be seen from there: they are so high up that they show from about 1,000 km away. */
  near(d) { if (!this.on) return false; const [lon, lat] = lonLatOf(d.x, d.y, d.z), y = Math.round(lat + 90), w = Math.min(180, Math.ceil(10 / Math.max(0.05, Math.cos(lat * RAD)))); for (let j = Math.max(0, y - 10); j <= Math.min(180, y + 10); j += 2) for (let i = -w; i <= w; i += 2) if (this.a[j * 360 + (Math.round(lon) + i + 720) % 360] > 1) return true; return false; }
}

const GIBS = 'https://gibs.earthdata.nasa.gov/', ICE = `${GIBS}wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&SRS=EPSG:4326&BBOX=-180,-90,180,90&WIDTH=2048&HEIGHT=1024&FORMAT=image/png&TRANSPARENT=true&LAYERS=GHRSST_L4_MUR25_Sea_Ice_Concentration`, fr = (x) => x - Math.floor(x);
/** Sea ice as it was measured yesterday: how much of the sea is covered, everywhere. The same broken plates are drawn by the shader and stand under your feet. */
export class Ice {
  constructor(scene, materials) { Object.assign(this, { scene, materials, wait: 0, off: { x: 0, z: 0 }, move: new Vector3() }); this.ask = asker(new Worker(new URL('./iceWorker.js', import.meta.url), { type: 'module' })); }
  update(dt, on) { if (!on || this.busy || (this.wait -= dt) > 0) return; this.busy = true; this.ask({ pic: ICE, key: `${GIBS}colormaps/v1.3/GHRSST_Sea_Ice_Concentration.xml` }).then((d) => this.take(d)).catch((e) => { this.wait = 300; if (import.meta.env.DEV) console.warn('Sea ice:', e.message); }).finally(() => { this.busy = false; }); }
  take({ v, W, H }) {
    this.wait = 6 * 3600; Object.assign(this, { v, W, H }); const old = this.t, t = this.t = new RawTexture(v, W, H, Constants.TEXTUREFORMAT_R, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE); t.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE; t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = 4;
    for (const m of this.materials) { m.setTexture('uIce', t); m.setFloat('uIceOn', 1); } old?.dispose();
  }
  /** Loose ice goes with the current and with 2 % of the wind. Where it is packed tight it hardly moves. */
  drift(dt, flow, air, c) { const m = this.move.copyFrom(flow); if (air) m.addInPlace(air.scale(0.02)); m.scaleInPlace(c < 0.02 ? 0 : 1 - 0.8 * Math.min(1, Math.max(0, (c - 0.8) / 0.2))); this.off.x = (this.off.x + m.x * dt) % 4096; this.off.z = (this.off.z + m.z * dt) % 4096; for (const q of this.materials) q.setVector2('uFloe', { x: this.off.x, y: this.off.z }); }
  /** The ice as a white picture for the flat maps, in their projection. Null until the numbers are here. */
  picture() {
    if (!this.v || this.drawn === this.v) return this.pic ?? null; this.drawn = this.v; const S = 2048, c = this.pic = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), a = g.createImageData(S, S), { v, W, H } = this;
    for (let y = 0; y < S; y++) { const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / S))) / RAD; if (Math.abs(lat) < 36) continue; const J = Math.max(0, Math.min(H - 1.001, (lat + 90) / 180 * H - 0.5)), j = Math.floor(J) * W, b = J - Math.floor(J); for (let x = 0; x < S; x++) { const X = (x + 0.5) / S * W - 0.5 + W, i0 = Math.floor(X) % W, i1 = (i0 + 1) % W, f = X - Math.floor(X), q = (v[j + i0] * (1 - f) + v[j + i1] * f) * (1 - b) + (v[j + W + i0] * (1 - f) + v[j + W + i1] * f) * b; if (q > 1) { const i = (y * S + x) * 4; a.data[i] = a.data[i + 1] = a.data[i + 2] = 255; a.data[i + 3] = q * 0.9; } } } g.putImageData(a, 0, 0); return c;
  }
  /** The part of the sea that is covered, 0 to 1. `d` points from the middle of the Earth. */
  cover(d) {
    if (!this.v || Math.abs(d.y) < 0.6) return 0; const { v, W, H } = this, [lon, lat] = lonLatOf(d.x, d.y, d.z), x = (lon + 180) / 360 * W - 0.5, y = (lat + 90) / 180 * H - 0.5, i = Math.floor(x), j = Math.min(H - 2, Math.max(0, Math.floor(y))), a = x - i, b = Math.min(1, Math.max(0, y - j)), q = (p, r) => v[r * W + ((p % W) + W) % W];
    return ((q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b) / 255;
  }
  /** Is there a plate of ice here? The same sums as `plates` in the shader. */
  solid(d, r) {
    const c = this.cover(d); if (c < 0.02) return false; const px = (d.x * r - this.off.x) / FLOE, py = (d.z * r - this.off.z) / FLOE, ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, N = 4096 / FLOE; let best = 9, id = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const cx = (((ix + x) % N) + N) % N, cy = (((iy + y) % N) + N) % N, [h1, h2, h3] = hash(cx, cy), dx = x + 0.1 + 0.8 * h1 - fx, dy = y + 0.1 + 0.8 * h2 - fy, l = Math.hypot(dx, dy); if (l < best) { best = l; id = h3; } }
    return id < c * 1.04; // the cracks between two plates are narrow enough to step or drive over
  }
}
const FLOE = 32, hash = (x, y) => { let a = fr(x * 0.1031), b = fr(y * 0.103), c = fr(x * 0.0973); const k = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += k; b += k; c += k; return [fr((a + b) * c), fr((a + c) * b), fr((b + c) * a)]; };

const COUNT = 4, WAY = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Waves with the real height, length, speed and direction. The shader and the physics use the same four waves, so boats ride on what you see. */
export class Sea {
  constructor(home, materials) { Object.assign(this, { home, materials, wait: 0, cache: new Map(), key: '', now: null, next: null, k: 0, t: 0, w: Array.from({ length: COUNT }, () => ({ D: new Vector3(), a: 0, k: 0, o: 0, p: 0 })), foam: 0, cam: new Vector3(), flow: new Vector3(), run: new Vector3(), icy: 0, ice: null }); }
  _ask(lon, lat, key) {
    this.wait = 3; const q = { key, busy: true }; this.cache.set(key, q); if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    fetch(`${WAVES}?latitude=${lat}&longitude=${lon}&current=wind_wave_height,wind_wave_direction,wind_wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&hourly=sea_level_height_msl&past_days=7&forecast_days=7&timeformat=unixtime&cell_selection=sea`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
      const c = d.current, far = Math.hypot(d.latitude - lat, (((d.longitude - lon) % 360 + 540) % 360 - 180) * Math.cos(lat * RAD)); q.busy = false; q.at = performance.now(); if (far > 0.4) return; if (c.ocean_current_velocity > 0) q.flow = { v: c.ocean_current_velocity / 3.6, to: c.ocean_current_direction ?? 0 }; const H = d.hourly?.sea_level_height_msl, v = H?.filter((h) => h != null) ?? []; if (v.length > 100) q.tide = { t: d.hourly.time[0] * 1000, h: H, low: v.reduce((a, b) => Math.min(a, b)), high: v.reduce((a, b) => Math.max(a, b)) };
      if (c.wind_wave_height == null && c.swell_wave_height == null) return;
      q.data = { wind: [c.wind_wave_height ?? 0, c.wind_wave_direction ?? 0, c.wind_wave_period ?? 0], swell: [c.swell_wave_height ?? 0, c.swell_wave_direction ?? 0, c.swell_wave_period ?? 0], temp: c.sea_surface_temperature };
    }).catch(() => { this.cache.delete(key); this.wait = 30; });
  }
  /** Turns a wave forecast into four plain waves that together are as high as the real ones. */
  _take(q, d) {
    this.now = q; const s = q?.data; this.foam = s ? Math.min(1, Math.max(0, (s.wind[0] - 0.5) / 2.5)) : 0; const n = new Vector3(0, 1, 0).subtract(d.scale(d.y)).normalize(), e = Vector3.Cross(n, d).normalize(); if (dot(e, new Vector3(-d.z, 0, d.x)) < 0) e.scaleInPlace(-1);
    const from = s ? [[s.swell, -9, 1, 0.8], [s.swell, 11, 0.87, 0.6], [s.wind, -20, 1, 0.8], [s.wind, 24, 0.8, 0.6]] : []; this.w.forEach((w, i) => {
      const [[H, dir, T0] = [0, 0, 0], turn = 0, f = 1, part = 0] = from[i] ?? [], T = T0 * f; if (!(H > 0.02 && T > 1)) { w.a = 0; w.k = 0; return; }
      const a = (dir + 180 + turn) * RAD; w.a = H / 4 * Math.SQRT2 * part; w.k = (2 * Math.PI) ** 2 / (9.81 * T * T); w.o = 2 * Math.PI / T; w.D = n.scale(Math.cos(a)).addInPlace(e.scale(Math.sin(a))); // deep water: length = g T² / 2π
    });
  }
  /** The height of the sea at a moment; for days outside the forecast, the height right now. */
  _level(q, time) { const i = (time - q.t) / 3.6e6, a = q.h[Math.floor(i)], b = q.h[Math.floor(i) + 1]; if (a == null || b == null) return time === null ? null : this._level(q, Math.abs(time - Date.now()) < 1e4 ? null : Date.now()); const f = i % 1; return a + (b - a) * f * f * (3 - 2 * f); }
  _tide(dt, d, near, time) {
    const T = this.home.terrain.tide; if (this.here?.tide) { this.rise = this.here.tide; this.riseAt = d.clone(); } else if (this.here || this.riseAt && dot(this.riseAt, d) < 0.99995) this.rise = null;
    const q = this.rise, now = q ? this._level(q, time) : null, go = now === null ? [0, 0, 0] : [now, q.low, q.high], far = !this.last || dot(this.last, d) < 0.99999, k = far ? 1 : 1 - Math.exp(-dt / 2); this.last = d.clone();
    ['now', 'low', 'high'].forEach((n, i) => { T[n] += (go[i] - T[n]) * k; }); this.tide = now === null ? null : { now, up: this._level(q, time + 6e5) > now }; for (const m of this.materials) m.setVector4('uTide', { x: T.now, y: T.low, z: T.high, w: 0 });
  }
  update(dt, cam, focus, on, time = Date.now()) {
    this.t += dt; const v = cam.subtract(this.home.pos), l = v.length(), d = v.scale(1 / l), near = on && l - this.home.R < 12000; this.here = null; this.cam.copyFrom(v);
    if (near) {
      const [lon, lat] = lonLatOf(d.x, d.y, d.z), x = Math.round(lon * 4) / 4, y = Math.round(lat * 4) / 4, key = `${x},${y}`; let q = this.cache.get(key); if (q?.at && performance.now() - q.at > 3.6e6) { this.cache.delete(key); q = null; }
      if (!q && (this.wait -= dt) <= 0) this._ask(x, y, key); if (q && !q.busy) this.next = this.here = q;
    }
    this._tide(dt, d, near, time); this.icy = near && this.ice ? this.ice.cover(d) : 0;
    // The current: which way the water itself moves. It carries whatever swims.
    { const f = near && this.here?.flow, want = this._want ??= new Vector3(); if (f) { const n = new Vector3(0, 1, 0).subtractInPlace(d.scale(d.y)).normalize(), a = f.to * RAD; want.set(-d.z, 0, d.x).normalize().scaleInPlace(Math.sin(a) * f.v).addInPlace(n.scaleInPlace(Math.cos(a) * f.v)); } else want.setAll(0);
      this.flow.addInPlace(want.subtract(this.flow).scaleInPlace(1 - Math.exp(-dt / 2))); this.run.addInPlace(this.flow.scale(dt)); for (const a of ['x', 'y', 'z']) this.run[a] %= 1024; for (const m of this.materials) m.setVector3('uFlow', this.run); }
    if (near && this.ice) this.ice.drift(dt, this.flow, this.air, this.icy);
    // New numbers come in gently: the old waves calm down and the new ones grow.
    if (this.next && this.next !== this.now) { this.k = this.now?.data ? this.k - dt / 2.5 : 0; if (this.k <= 0) { this.k = 0; this._take(this.next, d); } } else this.k = Math.min(1, this.k + dt / 2.5);
    this.calm = Math.max(0.03, 1 - this.icy * 1.3); // ice swallows the waves
    this.live = near && this.k > 0 && this.w.some((w) => w.a); const at = focus.subtract(this.home.pos);
    this.w.forEach((w, i) => { w.p = w.a ? (w.k * dot(w.D, at) - w.o * this.t) % (2 * Math.PI) : 0; for (const m of this.materials) m.setVector4('uW' + i, { x: w.D.x * w.k, y: w.D.y * w.k, z: w.D.z * w.k, w: w.p }); });
    const A = this.live ? this.w.map((w) => w.a * this.k * this.calm) : [0, 0, 0, 0]; for (const m of this.materials) { m.setVector4('uWA', { x: A[0], y: A[1], z: A[2], w: A[3] }); m.setFloat('uFoam', this.live ? this.foam * this.k * this.calm : 0); }
  }
  /** Lifts a spot on flat water to the wave there. Waves get lower where it is shallow. */
  lift(g, d) {
    if (!this.live) return g; const p = d.scale(g.r), away = Vector3.Distance(p, this.cam); if (away > 700) return g; const H = this.w.reduce((s, w) => s + w.a, 0), deep = Math.min(1, Math.max(0, (-unpack(this.home.terrain.height(d.x, d.y, d.z)) - 1) / (H * 2 + 1))), t = Math.min(1, Math.max(0, (700 - away) / 450)), f = deep * this.k * this.calm * t * t * (3 - 2 * t);
    let h = 0; const n = d.clone(); for (const w of this.w) { if (!w.a) continue; const q = (w.k * dot(w.D, p) - w.o * this.t) % (2 * Math.PI); h += w.a * f * Math.sin(q); n.subtractInPlace(w.D.scale(w.a * w.k * f * Math.cos(q))); } g.r += h; g.n = n.normalize(); return g;
  }
  /** Ice is ground: you can walk, drive and land on it. */
  ground(g, d) { const w = this.lift(g, d); if (this.icy > 0 && Vector3.Distance(d.scale(g.r), this.cam) < 6000 && this.ice.solid(d, this.home.R)) { w.liquid = false; w.ice = true; } return w; }
  /** What to tell the player about the water. */
  get text() { const s = this.now?.data, q = this.tide, f = this.here?.flow, up = q ? `Tide ${q.now < 0 ? '−' : '+'}${tall(Math.abs(q.now), 1)}, ${q.up ? 'rising' : 'falling'}` : ''; return up + (up && s ? ' · ' : '') + (s ? `Waves ${tall(Math.hypot(s.wind[0], s.swell[0]), 1)}${s.temp == null ? '' : ` · water ${degC(s.temp + 273.15)}`}` : '') + (f && f.v > 0.05 ? ` · current ${fmtV(f.v, 1)} to the ${WAY[Math.round(f.to / 45) % 8]}` : '') + (this.icy > 0.02 ? ` · sea ice ${Math.round(this.icy * 100)} %` : ''); }
}
