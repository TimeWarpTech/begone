// The sky and the sea as they are right now: the aurora forecast of NOAA and the wave forecast of Open-Meteo.

import { asker } from '../core/ask.ts';
import { Constants, RawTexture, type Scene, type ShaderMaterial, Texture, Vector3 } from '../core/babylon.ts';
import { World } from '../core/quality.ts';
import type { Triple } from '../core/types.ts';
import { degC, fmtV, tall } from '../core/units.ts';
import { detailWaves, MAX_DETAIL, packDetail, Ripples, waterOptics, windFromWaves } from '../water/water.ts';
import { lonLatOf, unpack } from '../world/terrain.js';
import { Tide, together } from '../world/tide.js';
import { compassWord } from './shared.ts';
import type { ByteMap, IceRequest, SeaGround, SeaHome } from './types.ts';

const LIGHTS = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json',
  WAVES = 'https://marine-api.open-meteo.com/v1/marine',
  RAD = Math.PI / 180,
  dot = Vector3.Dot;

/** NOAA's forecast: [longitude, latitude, percent] for every degree. */
type AuroraForecast = { coordinates: Triple[] };

/** How likely the northern and southern lights are, for every degree of the Earth. Without real numbers there are none. */
export class Lights {
  a = new Uint8Array(360 * 181);
  on = false;
  wait = 0;
  buf = new Uint8Array(360 * 181 * 4);
  t: RawTexture;
  /** When the numbers came. */
  at = 0;
  constructor(scene: Scene, material: ShaderMaterial) {
    this.t = RawTexture.CreateRGBATexture(this.buf, 360, 181, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    this.t.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
    this.t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    material.setTexture('uOval', this.t);
  }
  set(points: Triple[]) {
    this.a.fill(0);
    for (const [lon, lat, v] of points) {
      const k = (lat + 90) * 360 + (((lon % 360) + 360) % 360);
      this.a[k] = v;
      this.buf[k * 4] = Math.min(255, v * 2.55);
    }
    this.t.update(this.buf);
    this.on = true;
    this.at = performance.now();
  }
  update(dt: number) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 600; // NOAA makes a new one every few minutes
    fetch(LIGHTS)
      .then((r): Promise<AuroraForecast> => (r.ok ? r.json() : Promise.reject()))
      .then((d) => this.set(d.coordinates))
      .catch(() => {
        this.wait = 60;
        if (this.on && performance.now() - this.at > 5.4e6) {
          this.on = false;
          this.a.fill(0);
        }
      });
  }
  /** The chance in percent straight above a direction. */
  chance(d: Vector3) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z);
    return this.a[Math.round(lat + 90) * 360 + ((Math.round(lon) + 360) % 360)];
  }
  /** Whether any could be seen from there: they are so high up that they show from about 1,000 km away. */
  near(d: Vector3) {
    if (!this.on) return false;
    const [lon, lat] = lonLatOf(d.x, d.y, d.z),
      y = Math.round(lat + 90),
      w = Math.min(180, Math.ceil(10 / Math.max(0.05, Math.cos(lat * RAD))));
    for (let j = Math.max(0, y - 10); j <= Math.min(180, y + 10); j += 2)
      for (let i = -w; i <= w; i += 2) if (this.a[j * 360 + ((Math.round(lon) + i + 720) % 360)] > 1) return true;
    return false;
  }
}

const GIBS = 'https://gibs.earthdata.nasa.gov/',
  ICE = `${GIBS}wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&SRS=EPSG:4326&BBOX=-180,-90,180,90&WIDTH=2048&HEIGHT=1024&FORMAT=image/png&TRANSPARENT=true&LAYERS=GHRSST_L4_MUR25_Sea_Ice_Concentration`,
  fr = (x: number) => x - Math.floor(x);
/** Sea ice as it was measured yesterday: how much of the sea is covered, everywhere. The same broken plates are drawn by the shader and stand under your feet. */
export class Ice {
  scene: Scene;
  materials: ShaderMaterial[];
  wait = 0;
  off = { x: 0, z: 0 };
  move = new Vector3();
  ask: (message: IceRequest) => Promise<ByteMap>;
  busy?: boolean;
  v?: ByteMap['v'];
  W = 0;
  H = 0;
  t?: RawTexture;
  /** The numbers that `pic` shows. */
  drawn?: ByteMap['v'];
  pic?: HTMLCanvasElement;
  constructor(scene: Scene, materials: ShaderMaterial[]) {
    this.scene = scene;
    this.materials = materials;
    this.ask = asker<IceRequest, ByteMap>(new Worker(new URL('./iceWorker.ts', import.meta.url), { type: 'module' }));
  }
  update(dt: number, on: boolean) {
    if (!on || this.busy) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.busy = true;
    this.ask({ pic: ICE, key: `${GIBS}colormaps/v1.3/GHRSST_Sea_Ice_Concentration.xml` })
      .then((d) => this.take(d))
      .catch((e) => {
        this.wait = 300;
        if (import.meta.env.DEV) console.warn('Sea ice:', e.message);
      })
      .finally(() => {
        this.busy = false;
      });
  }
  take({ v, W, H }: ByteMap) {
    this.wait = 6 * 3600;
    this.v = v;
    this.W = W;
    this.H = H;
    const old = this.t,
      t = new RawTexture(v, W, H, Constants.TEXTUREFORMAT_R, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    this.t = t;
    t.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
    t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 4;
    for (const m of this.materials) {
      m.setTexture('uIce', t);
      m.setFloat('uIceOn', 1);
    }
    old?.dispose();
  }
  /** Loose ice goes with the current and with 2 % of the wind. Where it is packed tight it hardly moves. */
  drift(dt: number, flow: Vector3, air: Vector3 | undefined, c: number) {
    const m = this.move.copyFrom(flow);
    if (air) m.addInPlace(air.scale(0.02));
    m.scaleInPlace(c < 0.02 ? 0 : 1 - 0.8 * Math.min(1, Math.max(0, (c - 0.8) / 0.2)));
    this.off.x = (this.off.x + m.x * dt) % 4096;
    this.off.z = (this.off.z + m.z * dt) % 4096;
    for (const q of this.materials) q.setVector2('uFloe', { x: this.off.x, y: this.off.z });
  }
  /** The ice as a white picture for the flat maps, in their projection. Null until the numbers are here. */
  picture() {
    if (!this.v || this.drawn === this.v) return this.pic ?? null;
    this.drawn = this.v;
    const S = 2048,
      c = document.createElement('canvas');
    this.pic = c;
    c.width = c.height = S;
    const g = c.getContext('2d');
    if (!g) throw new Error('No 2D canvas');
    const a = g.createImageData(S, S),
      { v, W, H } = this;
    for (let y = 0; y < S; y++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / S))) / RAD;
      if (Math.abs(lat) < 36) continue;
      const J = Math.max(0, Math.min(H - 1.001, ((lat + 90) / 180) * H - 0.5)),
        j = Math.floor(J) * W,
        b = J - Math.floor(J);
      for (let x = 0; x < S; x++) {
        const X = ((x + 0.5) / S) * W - 0.5 + W,
          i0 = Math.floor(X) % W,
          i1 = (i0 + 1) % W,
          f = X - Math.floor(X),
          q = (v[j + i0] * (1 - f) + v[j + i1] * f) * (1 - b) + (v[j + W + i0] * (1 - f) + v[j + W + i1] * f) * b;
        if (q > 1) {
          const i = (y * S + x) * 4;
          a.data[i] = a.data[i + 1] = a.data[i + 2] = 255;
          a.data[i + 3] = q * 0.9;
        }
      }
    }
    g.putImageData(a, 0, 0);
    return c;
  }
  /** The part of the sea that is covered, 0 to 1. `d` points from the middle of the Earth. */
  cover(d: Vector3) {
    if (!this.v || Math.abs(d.y) < 0.6) return 0;
    const { v, W, H } = this,
      [lon, lat] = lonLatOf(d.x, d.y, d.z),
      x = ((lon + 180) / 360) * W - 0.5,
      y = ((lat + 90) / 180) * H - 0.5,
      i = Math.floor(x),
      j = Math.min(H - 2, Math.max(0, Math.floor(y))),
      a = x - i,
      b = Math.min(1, Math.max(0, y - j)),
      q = (p: number, r: number) => v[r * W + (((p % W) + W) % W)];
    return ((q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b) / 255;
  }
  /** Is there a plate of ice here? The same sums as `plates` in the shader. */
  solid(d: Vector3, r: number) {
    const c = this.cover(d);
    if (c < 0.02) return false;
    const px = (d.x * r - this.off.x) / FLOE,
      py = (d.z * r - this.off.z) / FLOE,
      ix = Math.floor(px),
      iy = Math.floor(py),
      fx = px - ix,
      fy = py - iy,
      N = 4096 / FLOE;
    let best = 9,
      id = 0;
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        const cx = (((ix + x) % N) + N) % N,
          cy = (((iy + y) % N) + N) % N,
          [h1, h2, h3] = hash(cx, cy),
          dx = x + 0.1 + 0.8 * h1 - fx,
          dy = y + 0.1 + 0.8 * h2 - fy,
          l = Math.hypot(dx, dy);
        if (l < best) {
          best = l;
          id = h3;
        }
      }
    return id < c * 1.04; // the cracks between two plates are narrow enough to step or drive over
  }
}
const FLOE = 32,
  hash = (x: number, y: number): Triple => {
    let a = fr(x * 0.1031),
      b = fr(y * 0.103),
      c = fr(x * 0.0973);
    const k = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
    a += k;
    b += k;
    c += k;
    return [fr((a + b) * c), fr((a + c) * b), fr((b + c) * a)];
  };

const KEPT = 'begone-tides',
  COUNT = 4;

/** tide.js: how a coast answers the Moon and the Sun. */
type TideModel = Tide & { w: (number[] | null)[]; low: number; high: number };
/** What is kept of it for a visit without internet. */
type SavedTide = [lon: number, low: number, high: number, w: TideModel['w']];
/** The tide where you are, at this moment. */
type TideNow = {
  of: TideModel;
  from: number;
  now: number;
  next: { t: number; high: boolean };
  swing: number;
  moon: ReturnType<typeof together>;
  left?: number;
};
/** A train of waves of the forecast: height in m, the direction it comes from, period in s. */
type Swell = [height: number, from: number, period: number];
type SeaData = { wind: Swell; swell: Swell; temp?: number | null };
/** The forecast of one place, asked for or here. */
type Place = { key: string; busy: boolean; at?: number; tide?: TideModel | null; data?: SeaData };
type MarineForecast = {
  latitude: number;
  longitude: number;
  current: {
    wind_wave_height?: number | null;
    wind_wave_direction?: number | null;
    wind_wave_period?: number | null;
    swell_wave_height?: number | null;
    swell_wave_direction?: number | null;
    swell_wave_period?: number | null;
    sea_surface_temperature?: number | null;
  };
  hourly?: object;
};
/** Babylon hands typed arrays on to the graphics card as they are; its types only name lists. */
type SeaMaterial = ShaderMaterial & {
  setArray4(name: string, value: Float32Array): unknown;
  setFloats(name: string, value: Float32Array): unknown;
};
/** One of the four waves of the shader and the physics. */
type Wave = { D: Vector3; a: number; k: number; o: number; p: number };
/** Waves with the real height, length, speed and direction. The shader and the physics use the same four waves, so boats ride on what you see. */
export class Sea {
  home: SeaHome;
  materials: SeaMaterial[];
  wait = 0;
  cache = new Map<string, Place>();
  key = '';
  now: Place | null = null;
  next: Place | null = null;
  k = 0;
  t = 0;
  w: Wave[] = Array.from({ length: COUNT }, () => ({ D: new Vector3(), a: 0, k: 0, o: 0, p: 0 }));
  foam = 0;
  cam = new Vector3();
  flow = new Vector3();
  run = new Vector3();
  icy = 0;
  ice: Ice | null = null;
  kept: Record<string, TideModel | SavedTide>;
  here?: Place | null;
  rise?: TideModel | null;
  riseAt?: Vector3;
  last?: Vector3;
  gap?: number[];
  was?: TideModel | null;
  tide?: TideNow | null;
  stream?: { v: number; to: number } | null;
  calm = 1;
  live?: boolean;
  _want?: Vector3;
  ripples?: Ripples;
  dw?: Float32Array<ArrayBuffer>;
  optics?: ReturnType<typeof waterOptics>;
  /** Set by main.js: the waves near the shore, the wind and the weather. */
  near?: { lift(g: SeaGround, d: Vector3): unknown };
  air?: Vector3;
  weather?: { now: { rain: number } };
  constructor(home: SeaHome, materials: SeaMaterial[]) {
    this.home = home;
    this.materials = materials;
    try {
      this.kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null') ?? {};
    } catch {
      this.kept = {};
    }
  }
  /** Remembers how the sea answers the Moon here, for the next visit and for days without internet. */
  _keep(key: string, tide: TideModel) {
    delete this.kept[key];
    this.kept[key] = tide;
    const l = Object.keys(this.kept);
    if (l.length > 60) delete this.kept[l[0]];
    try {
      localStorage.setItem(
        KEPT,
        JSON.stringify(Object.fromEntries(Object.entries(this.kept).map(([k, q]) => [k, 'w' in q ? q.pack() : q]))),
      );
    } catch {
      /* no room: then only for now */
    }
  }
  /** A kept tide, ready for use. */
  _unkeep(key: string, saved: TideModel | SavedTide) {
    if ('w' in saved) return saved;
    const tide = Tide.unpack(saved) as TideModel;
    this.kept[key] = tide;
    return tide;
  }
  _ask(lon: number, lat: number, key: string) {
    this.wait = 3;
    const q: Place = { key, busy: true };
    this.cache.set(key, q);
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value as string);
    fetch(
      `${WAVES}?latitude=${lat}&longitude=${lon}&current=wind_wave_height,wind_wave_direction,wind_wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature&hourly=sea_level_height_msl,ocean_current_velocity,ocean_current_direction&past_days=7&forecast_days=7&timeformat=unixtime&cell_selection=sea`,
    )
      .then((r): Promise<MarineForecast> => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        const c = d.current,
          far = Math.hypot(d.latitude - lat, (((((d.longitude - lon) % 360) + 540) % 360) - 180) * Math.cos(lat * RAD));
        q.busy = false;
        q.at = performance.now();
        if (far > 0.4) return;
        if (d.hourly) {
          q.tide = Tide.from(lon, d.hourly) as TideModel | null;
          if (q.tide) this._keep(key, q.tide);
        }
        if (c.wind_wave_height == null && c.swell_wave_height == null) return;
        q.data = {
          wind: [c.wind_wave_height ?? 0, c.wind_wave_direction ?? 0, c.wind_wave_period ?? 0],
          swell: [c.swell_wave_height ?? 0, c.swell_wave_direction ?? 0, c.swell_wave_period ?? 0],
          temp: c.sea_surface_temperature,
        };
      })
      .catch(() => {
        this.cache.delete(key);
        this.wait = 30;
      });
  }
  /** Turns a wave forecast into four plain waves that together are as high as the real ones. */
  _take(q: Place | null, d: Vector3) {
    this.now = q;
    const s = q?.data;
    this.foam = s ? Math.min(1, Math.max(0, (s.wind[0] - 0.5) / 2.5)) : 0;
    const n = new Vector3(0, 1, 0).subtract(d.scale(d.y)).normalize(),
      e = Vector3.Cross(n, d).normalize();
    if (dot(e, new Vector3(-d.z, 0, d.x)) < 0) e.scaleInPlace(-1);
    const from: [train: Swell, turn: number, period: number, part: number][] = s
      ? [
          [s.swell, -9, 1, 0.8],
          [s.swell, 11, 0.87, 0.6],
          [s.wind, -20, 1, 0.8],
          [s.wind, 24, 0.8, 0.6],
        ]
      : [];
    this.w.forEach((w, i) => {
      const [[H, dir, T0] = [0, 0, 0], turn = 0, f = 1, part = 0] = from[i] ?? [],
        T = T0 * f;
      if (!(H > 0.02 && T > 1)) {
        w.a = 0;
        w.k = 0;
        return;
      }
      const a = (dir + 180 + turn) * RAD;
      w.a = (H / 4) * Math.SQRT2 * part;
      w.k = (2 * Math.PI) ** 2 / (9.81 * T * T);
      w.o = (2 * Math.PI) / T;
      w.D = n.scale(Math.cos(a)).addInPlace(e.scale(Math.sin(a))); // deep water: length = g T² / 2π
    });
  }
  /** Moves the sea to the height it has at this moment, however fast the time runs. Only when a new place takes over does it glide there. */
  _tide(dt: number, d: Vector3, near: boolean, time: number, key: string) {
    const T = this.home.terrain.tide,
      saved = near && !this.here?.tide && this.kept[key],
      fresh = near && (this.here?.tide ?? (saved ? this._unkeep(key, saved) : null));
    if (fresh) {
      this.rise = fresh;
      this.riseAt = d.clone();
    } else if (!near || this.here || (this.riseAt && dot(this.riseAt, d) < 0.99995)) this.rise = null;
    this.gap ??= [0, 0, 0];
    const gap = this.gap,
      q = this.rise,
      on = q && World.tides,
      now: number = on ? q.level(time) : 0,
      go = on ? [now, Math.min(now, q.low), Math.max(now, q.high)] : [0, 0, 0],
      far = !this.last || dot(this.last, d) < 0.99999,
      names = ['now', 'low', 'high'] as const;
    this.last = d.clone();
    if (far) gap.fill(0);
    else if ((on ? q : null) !== this.was)
      names.forEach((n, i) => {
        gap[i] = T[n] - go[i];
      });
    this.was = on ? q : null;
    const f = Math.exp(-dt / 2);
    names.forEach((n, i) => {
      gap[i] *= f;
      T[n] = go[i] + gap[i];
    });
    if (!on) this.tide = null;
    else {
      const o = this.tide;
      if (o?.of === q && time >= o.from && time < o.next.t) {
        o.now = now;
      } else {
        const next = q.next(time) ?? { t: time + 36e5, high: false },
          after = q.next(next.t + 6e5);
        this.tide = {
          of: q,
          from: time,
          now,
          next,
          swing: after ? Math.abs(q.level(after.t) - q.level(next.t)) : 0,
          moon: together(time),
        };
      }
      const tide = this.tide as TideNow;
      tide.left = tide.next.t - time;
    }
    this.stream = null;
    if (q?.w[1] && q.w[2]) {
      const [e, n] = World.tides ? q.flow(time) : [q.w[1][0], q.w[2][0]];
      this.stream = { v: Math.hypot(e, n), to: (Math.atan2(e, n) / RAD + 360) % 360 };
    }
    for (const m of this.materials) m.setVector4('uTide', { x: T.now, y: T.low, z: T.high, w: 0 });
  }
  update(dt: number, cam: Vector3, focus: Vector3, on: boolean, time = Date.now()) {
    this.t += dt;
    const v = cam.subtract(this.home.pos),
      l = v.length(),
      d = v.scale(1 / l),
      near = on && l - this.home.R < 12000;
    this.here = null;
    this.cam.copyFrom(v);
    let place = '';
    if (near) {
      const [lon, lat] = lonLatOf(d.x, d.y, d.z),
        x = Math.round(lon * 4) / 4,
        y = Math.round(lat * 4) / 4,
        key = `${x},${y}`;
      place = key;
      let q: Place | null | undefined = this.cache.get(key);
      if (q?.at && performance.now() - q.at > 3.6e6) {
        this.cache.delete(key);
        q = null;
      }
      if (!q) {
        this.wait -= dt;
        if (this.wait <= 0) this._ask(x, y, key);
      }
      if (q && !q.busy) this.next = this.here = q;
    }
    this._tide(dt, d, near, time, place);
    this.icy = near && this.ice ? this.ice.cover(d) : 0;
    // The current: which way the water itself moves. It carries whatever swims.
    {
      this._want ??= new Vector3();
      const f = near && this.stream,
        want = this._want;
      if (f) {
        const n = new Vector3(0, 1, 0).subtractInPlace(d.scale(d.y)).normalize(),
          a = f.to * RAD;
        want
          .set(-d.z, 0, d.x)
          .normalize()
          .scaleInPlace(Math.sin(a) * f.v)
          .addInPlace(n.scaleInPlace(Math.cos(a) * f.v));
      } else want.setAll(0);
      this.flow.addInPlace(want.subtract(this.flow).scaleInPlace(1 - Math.exp(-dt / 2)));
      this.run.addInPlace(this.flow.scale(dt));
      for (const a of ['x', 'y', 'z'] as const) this.run[a] %= 1024;
      for (const m of this.materials) m.setVector3('uFlow', this.run);
    }
    if (near && this.ice) this.ice.drift(dt, this.flow, this.air, this.icy);
    // New numbers come in gently: the old waves calm down and the new ones grow.
    if (this.next && this.next !== this.now) {
      this.k = this.now?.data ? this.k - dt / 2.5 : 0;
      if (this.k <= 0) {
        this.k = 0;
        this._take(this.next, d);
      }
    } else this.k = Math.min(1, this.k + dt / 2.5);
    this.calm = Math.max(0.03, 1 - this.icy * 1.3); // ice swallows the waves
    this.live = near && this.k > 0 && this.w.some((w) => w.a);
    const at = focus.subtract(this.home.pos);
    this.w.forEach((w, i) => {
      w.p = w.a ? (w.k * dot(w.D, at) - w.o * this.t) % (2 * Math.PI) : 0;
      for (const m of this.materials)
        m.setVector4(`uW${i}`, { x: w.D.x * w.k, y: w.D.y * w.k, z: w.D.z * w.k, w: w.p });
    });
    const A = this.live ? this.w.map((w) => w.a * this.k * this.calm) : [0, 0, 0, 0];
    for (const m of this.materials) {
      m.setVector4('uWA', { x: A[0], y: A[1], z: A[2], w: A[3] });
      m.setFloat('uFoam', this.live ? this.foam * this.k * this.calm : 0);
    }
    if (near) this._ripple(at, d, A);
  }
  /** Wakes, rings and the wind's small waves. The same numbers go to the card and to lift(). */
  _ripple(at: Vector3, up: Vector3, A: number[]) {
    this.ripples ??= new Ripples();
    const R = this.ripples,
      r = R.pack(at, up, this.t),
      rain = this.weather?.now.rain ?? 0,
      wind = this.air?.length() || windFromWaves(2 * A.reduce((s, a) => s + a, 0)) || 3;
    this.dw ??= new Float32Array(MAX_DETAIL * 4);
    this.optics ??= waterOptics(0.4);
    const fine = detailWaves(
        this.w.map((w, i) => ({ D: w.D, a: A[i], k: w.k })),
        up,
        wind * this.calm,
      ),
      dw = packDetail(fine, at, this.t, this.dw),
      o = this.optics;
    for (const m of this.materials) {
      m.setArray4('uRipA', r.A);
      m.setArray4('uRipB', r.B);
      m.setFloats('uRipS', r.S);
      m.setFloat('uRipCount', r.count);
      m.setVector3('uRipE', new Vector3(...r.E));
      m.setVector3('uRipN', new Vector3(...r.N));
      m.setArray4('uDW', dw);
      m.setFloat('uDSteep', fine.steep);
      m.setFloat('uRain', Math.min(1, rain / 4));
      m.setVector3('uWaterK', new Vector3(...o.K));
      m.setVector3('uWaterDeep', new Vector3(...o.deep));
    }
  }
  /** Lifts a spot on flat water to the wave there. Waves get lower where it is shallow. */
  lift(g: SeaGround, d: Vector3) {
    if (this.near?.lift(g, d)) {
      if (this.ripples?.list.length) g.r += this.ripples.height(d.scale(g.r));
      return g;
    }
    const stirred = this.ripples?.list.length;
    if (!this.live && !stirred) return g;
    const p = d.scale(g.r),
      away = Vector3.Distance(p, this.cam);
    if (away > 700) return g;
    const H = this.w.reduce((s, w) => s + w.a, 0),
      deep = Math.min(1, Math.max(0, (-unpack(this.home.terrain.height(d.x, d.y, d.z)) - 1) / (H * 2 + 1))),
      t = Math.min(1, Math.max(0, (700 - away) / 450)),
      f = deep * this.k * this.calm * t * t * (3 - 2 * t);
    let h = 0;
    const n = d.clone();
    for (const w of this.w) {
      if (!w.a) continue;
      const q = (w.k * dot(w.D, p) - w.o * this.t) % (2 * Math.PI);
      h += w.a * f * Math.sin(q);
      n.subtractInPlace(w.D.scale(w.a * w.k * f * Math.cos(q)));
    }
    if (stirred) {
      const under = Math.min(1, Math.max(0, -unpack(this.home.terrain.height(d.x, d.y, d.z)) - 1));
      h += (this.ripples as Ripples).height(p) * under * t * t * (3 - 2 * t);
    }
    g.r += h;
    g.n = n.normalize();
    return g;
  }
  /** Ice is ground: you can walk, drive and land on it. */
  ground(g: SeaGround, d: Vector3) {
    const w = this.lift(g, d);
    if (this.icy > 0 && Vector3.Distance(d.scale(g.r), this.cam) < 6000 && (this.ice as Ice).solid(d, this.home.R)) {
      w.liquid = false;
      w.ice = true;
    }
    return w;
  }
  /** What to tell the player about the water. */
  get text() {
    const s = this.now?.data,
      q = this.tide,
      f = this.stream,
      m = q?.left !== undefined ? Math.round(q.left / 6e4) : 0,
      up = q
        ? `Tide ${q.now < 0 ? '−' : '+'}${tall(Math.abs(q.now), 1)}, ${q.next.high ? 'rising' : 'falling'}${q.swing > 0.3 ? ` · ${q.next.high ? 'high' : 'low'} water in ${m >= 60 ? `${Math.floor(m / 60)} h ` : ''}${m % 60} min${q.moon ? ` · ${q.moon.kind} tide, ${q.moon.moon}` : ''}` : ''}`
        : '';
    return (
      up +
      (up && s ? ' · ' : '') +
      (s
        ? `Waves ${tall(Math.hypot(s.wind[0], s.swell[0]), 1)}${s.temp == null ? '' : ` · water ${degC(s.temp + 273.15)}`}`
        : '') +
      (f && f.v > 0.05 ? ` · current ${fmtV(f.v, 1)} to the ${compassWord(f.to)}` : '') +
      (this.icy > 0.02 ? ` · sea ice ${Math.round(this.icy * 100)} %` : '')
    );
  }
}
