// The weather as it is right now: clouds over the whole Earth, and wind, rain, snow, fog, thunder and warmth where you are. Without live data there is none.

import { asker } from '../core/ask.ts';
import {
  type Color3,
  Constants,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  RawTexture,
  Scene,
  type ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  VertexData,
} from '../core/babylon.ts';
import { clamp, smooth } from '../core/math.ts';
import { Q, World } from '../core/quality.ts';
import { toTriple } from '../core/triple.ts';
import { fmtV } from '../core/units.ts';
import { mat } from '../world/models.js';
import { cloudLimit, earthAir, earthSky, giveMap, puffAt } from '../world/shaders.js';
import { lonLatOf } from '../world/terrain.js';
import { FOG_MOST, fogAt } from './cloudMath.ts';
import { Clouds } from './clouds.ts';
import { COLS, compassWord, errorText, ROWS } from './shared.ts';
import type { ByteMap, CloudMapRequest, Conditions, Reading, SkyHome } from './types.ts';

// ?cover=0.6 shows that much cloud whatever the real weather, to look at the clouds.
const FORCED = Number(new URLSearchParams(globalThis.location?.search).get('cover') ?? -1);
const NOW = 'https://api.open-meteo.com/v1/forecast',
  AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality',
  CLOUDS = 'https://clouds.matteason.co.uk/images/',
  RAD = Math.PI / 180,
  HOURS = 3.6e6,
  dot = Vector3.Dot;
const airMaterials: ShaderMaterial[] = earthAir,
  skyMaterials: ShaderMaterial[] = earthSky;

/** What Open-Meteo says about now. All may be missing. */
type CurrentWeather = {
  interval?: number;
  temperature_2m?: number;
  rain?: number;
  showers?: number;
  snowfall?: number;
  snow_depth?: number;
  weather_code?: number;
  cloud_cover?: number;
  cloud_cover_low?: number;
  cloud_cover_mid?: number;
  cloud_cover_high?: number;
  dew_point_2m?: number;
  surface_pressure?: number;
  wind_speed_10m?: number;
  wind_direction_10m?: number;
  wind_gusts_10m?: number;
  visibility?: number;
};
type AirQuality = { dust?: number; pm2_5?: number; aerosol_optical_depth?: number };
type Forecast = { key: string; busy: boolean; lon: number; lat: number; at?: number; data?: Reading };
/** What the game does for the weather: sounds, and where drops can hit the ground. */
type WeatherHooks = {
  thunder(away: number): void;
  noise(rain: number, wind: number): void;
  floor(p: Vector3): Vector3 | null;
};
/** Drops, flakes or stones: thin instances of one mesh. */
type Falling = { m: Mesh; buf: Float32Array<ArrayBuffer>; go?: Vector3 };
type Splashes = Falling & { list: { p: Vector3; t: number; s: number }[]; due: number };

const NAMES: Record<number, string> = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light showers',
  81: 'Showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Thunderstorm with hail',
};
const LEAST: Record<number, number> = {
    51: 0.2,
    53: 0.5,
    55: 1,
    56: 0.2,
    57: 1,
    61: 0.6,
    63: 2.5,
    65: 8,
    66: 0.6,
    67: 5,
    71: 0.5,
    73: 1.5,
    75: 4,
    77: 0.3,
    80: 1,
    81: 3,
    82: 9,
    85: 1,
    86: 4,
    95: 4,
    96: 6,
    99: 9,
  },
  ZERO: Conditions = {
    cover: -1,
    dim: 0,
    gloom: 0,
    fog: 0,
    snow: 0,
    wet: 0,
    rain: 0,
    flakes: 0,
    e: 0,
    n: 0,
    low: 0,
    mid: 0,
    high: 0,
    base: 1.6,
    thick: 1,
    hail: 0,
    dust: 0,
    haze: 1,
    deep: 1,
  };
const POINTS = Array.from({ length: COLS * ROWS }, (_, k) => [((k / COLS) | 0) * 15 - 82.5, (k % COLS) * 20 - 170]);

export class Weather {
  scene: Scene;
  home: SkyHome;
  on: WeatherHooks;
  cache = new Map<string, Forecast>();
  wait = 0;
  map = 0;
  data: Reading | null = null;
  now: Conditions = { ...ZERO };
  wind = new Vector3();
  drift = new Vector3();
  flash = 0;
  next = 6;
  last: Vector3 | null = null;
  t = 0;
  fall = new Vector3();
  ask: (message: CloudMapRequest) => Promise<ByteMap>;
  clouds: Clouds;
  drops: Falling;
  beads: Falling;
  stones: Falling;
  flakes: Falling;
  pts: Float32Array;
  busy?: boolean;
  seen?: number;
  /** Where `data` was measured. */
  at?: Vector3;
  forced?: Reading;
  /** Set by main.js when the time of the game is far from today. */
  fake?: Reading | null;
  live?: boolean;
  _e = new Vector3();
  _n = new Vector3();
  sight?: number;
  uni?: Vector4[];
  told?: number;
  fogH?: Vector2;
  lit?: number;
  hz?: number;
  hzN?: number;
  at2?: { lon: number; lat: number; x: number; y: number };
  skyO?: Vector4;
  skyK?: Vector4;
  cloud?: Vector4;
  limKey?: string;
  limKnown?: boolean;
  hide = 0;
  dim = 0;
  skySet?: number;
  airSet?: number;
  bolt?: Mesh;
  boltAt = new Vector3();
  boltT = 0;
  splash?: Splashes;
  _sq?: Quaternion;
  constructor(scene: Scene, home: SkyHome, on: WeatherHooks) {
    this.scene = scene;
    this.home = home;
    this.on = on;
    this.ask = asker<CloudMapRequest, ByteMap>(
      new Worker(new URL('./skyWorker.ts', import.meta.url), { type: 'module' }),
    );
    this.clouds = new Clouds(scene, home);
    scene.fogMode = Scene.FOGMODE_EXP;
    scene.fogDensity = 0;
    const make = (name: string, color: string, shape: () => Mesh): Falling => {
      const m = shape();
      const material = mat(scene, name, '#000000', { emit: color, alpha: name === 'rain' ? 0.32 : 0.9 });
      material.fogEnabled = false;
      m.material = material;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      const buf = new Float32Array(2400 * 16);
      m.thinInstanceSetBuffer('matrix', buf, 16, false);
      m.setEnabled(false);
      return { m, buf };
    };
    this.drops = make('rain', '#b9c8d6', () =>
      MeshBuilder.CreateBox('rain', { width: 0.012, height: 1, depth: 0.012 }, scene),
    );
    this.beads = make('methane', '#d9b27c', () =>
      MeshBuilder.CreatePolyhedron('methane', { type: 1, size: 0.0048 }, scene),
    );
    this.stones = make('hail', '#eef4f8', () => MeshBuilder.CreatePolyhedron('hail', { type: 1, size: 0.009 }, scene));
    this.flakes = make('snow', '#f4f7fa', () => MeshBuilder.CreatePolyhedron('snow', { type: 1, size: 0.016 }, scene));
    let s = 7;
    const r = () => {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      return (s >>> 8) / 16777216;
    };
    this.pts = Float32Array.from({ length: 2400 * 3 }, r);
  }
  // ---------- clouds over the whole Earth ----------
  /** How much of the sky is covered, on a coarse grid around the Earth. Kept for three hours, so that few questions are asked. */
  async _grid(): Promise<number[] | null> {
    try {
      const o: { at: number; c: number[] } = JSON.parse(localStorage.getItem('begone-sky') ?? 'null');
      if (Date.now() - o.at < 3 * HOURS) return o.c;
    } catch {
      /* nothing kept yet */
    }
    try {
      const r = await fetch(
        `${NOW}?latitude=${POINTS.map((p) => p[0])}&longitude=${POINTS.map((p) => p[1])}&current=cloud_cover`,
        { signal: AbortSignal.timeout(20000) },
      );
      if (!r.ok) throw 0;
      const places: { current: CurrentWeather }[] = await r.json(),
        c = places.map((q) => (q.current.cloud_cover ?? 50) / 100);
      if (c.length !== POINTS.length) throw 0;
      localStorage.setItem('begone-sky', JSON.stringify({ at: Date.now(), c }));
      return c;
    } catch {
      return null;
    }
  }
  async _clouds() {
    if (this.busy) return;
    this.busy = true;
    try {
      const cover = await this._grid(),
        d = await this.ask({ url: `${CLOUDS}${Q.lite ? '2048x1024' : '4096x2048'}/clouds.jpg`, cover });
      const t = new RawTexture(
        d.v,
        d.W,
        d.H,
        Constants.TEXTUREFORMAT_R,
        this.scene,
        true,
        false,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.CLAMP_ADDRESSMODE;
      t.anisotropicFilteringLevel = 8;
      giveMap('earth_clouds', t);
      this.seen = Date.now();
      this.map = cover ? 3 * 3600 : 900;
    } catch (e) {
      this.map = 90;
      if (import.meta.env.DEV) console.warn('Clouds:', errorText(e));
      if (this.seen && Date.now() - this.seen > 12 * HOURS) {
        giveMap('earth_clouds', null);
        this.seen = 0;
      }
    } finally {
      this.busy = false;
    }
  }
  // ---------- the weather where you are ----------
  _load(lon: number, lat: number, key: string) {
    this.wait = 3;
    const q: Forecast = { key, busy: true, lon, lat };
    this.cache.set(key, q);
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value as string);
    fetch(
      `${NOW}?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,rain,showers,snowfall,snow_depth,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,dew_point_2m,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility&wind_speed_unit=ms`,
      { signal: AbortSignal.timeout(15000) },
    )
      .then((r): Promise<{ current: CurrentWeather; elevation?: number }> => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        q.busy = false;
        q.at = performance.now();
        const data = this.read(d.current, d.elevation, d.current.interval);
        q.data = data;
        // Desert dust and dirty air, from the European air quality service. Without it the air is simply clean.
        fetch(`${AIR}?latitude=${lat}&longitude=${lon}&current=dust,pm2_5,aerosol_optical_depth`, {
          signal: AbortSignal.timeout(15000),
        })
          .then((r): Promise<{ current?: AirQuality }> => (r.ok ? r.json() : Promise.reject()))
          .then((a) => this.dirt(data, a.current))
          .catch(() => {});
      })
      .catch(() => {
        this.cache.delete(key);
        this.wait = 30;
      });
  }
  /** Dust and smoke in the air: how far you can see, and the colour of it. */
  dirt(q: Reading, c?: AirQuality) {
    const dust = c?.dust ?? 0,
      fine = c?.pm2_5 ?? 0,
      km = dust * 0.0006 + fine * 0.0035;
    q.haze = clamp((c?.aerosol_optical_depth ?? 0.12) / 0.12, 0.5, 6); // what a kilometre of this air swallows
    if (km > 0.12) {
      q.fog = Math.max(q.fog, km - 0.1);
      q.deep = Math.max(q.deep, 1.2);
      q.dust = clamp((dust * 0.0006) / km) * smooth(0.15, 0.6, km);
    }
    if (dust > 1500) q.name = 'Dust storm';
    else if (dust > 400) q.name = `${q.name} with dust`;
    else if (fine > 55) q.name = `${q.name} with smog`;
  }
  /** Turns the numbers of the weather service into what the game needs. */
  read(c: CurrentWeather, elevation = 0, seconds = 900): Reading {
    const code = c.weather_code ?? 0,
      snowy = (code >= 71 && code <= 77) || code === 85 || code === 86,
      per = 3600 / (seconds || 900),
      wet = ((c.rain ?? 0) + (c.showers ?? 0)) * per,
      white = (c.snowfall ?? 0) * 10 * per; // mm of rain and of loose snow in an hour
    const rain = snowy ? wet : Math.max(wet, LEAST[code] ?? 0),
      flakes = snowy ? Math.max(white, LEAST[code] * 3) : white,
      sight = code === 45 || code === 48 ? Math.min(c.visibility ?? 500, 900) : (c.visibility ?? 24000),
      cover = (c.cloud_cover ?? 0) / 100,
      a = ((c.wind_direction_10m ?? 0) + 180) * RAD,
      w = c.wind_speed_10m ?? 0;
    // Clouds start where rising air gets cold enough: 125 m higher for every degree between the warmth and the dew point.
    const low = c.cloud_cover_low == null ? cover : c.cloud_cover_low / 100,
      mid = (c.cloud_cover_mid ?? 0) / 100,
      high = (c.cloud_cover_high ?? 0) / 100,
      thunder = code >= 95,
      base = (elevation || 0) / 1000 + clamp(0.125 * ((c.temperature_2m ?? 15) - (c.dew_point_2m ?? 7)), 0.35, 3),
      thick = thunder ? 4 : rain > 2 ? 2 : low > 0.9 ? 0.7 : 1.1,
      shut = 1 - (1 - low) * (1 - mid * 0.75) * (1 - high * 0.2);
    return {
      deep: code === 45 || code === 48 || sight < 1000 ? 0.15 : 0.9,
      hail: code === 96 || code === 99 ? (code === 99 ? 1 : 0.5) : 0,
      dust: 0,
      haze: 1,
      low,
      mid,
      high,
      base,
      thick,
      name: NAMES[code] ?? '',
      temp: c.temperature_2m,
      pressure: c.surface_pressure,
      elevation: elevation || 0,
      thunder: code >= 95,
      speed: w,
      gust: c.wind_gusts_10m ?? w,
      from: c.wind_direction_10m ?? 0,
      cover,
      dim: smooth(0.62, 0.97, shut) * 0.92,
      gloom: clamp(smooth(0.2, 6, rain + flakes * 0.15) * 0.85 + (code >= 95 ? 0.3 : 0)),
      fog: Math.max(0, 3.4 / Math.max(0.05, sight / 1000) - 0.3),
      snow: smooth(0.004, 0.06, c.snow_depth ?? 0),
      wet: smooth(0.05, 1, rain),
      rain,
      flakes,
      e: Math.sin(a) * w,
      n: Math.cos(a) * w,
    };
  }
  /** `d` is the way from the middle of the Earth to the camera, `h` its height, `dry` is true where no rain can fall. */
  update(
    dt: number,
    d: Vector3,
    h: number,
    focus: Vector3,
    up: Vector3,
    day: number,
    on: boolean,
    playing: boolean,
    dry: boolean,
    sun: Vector3,
  ) {
    if (on) {
      this.map -= dt;
      if (this.map <= 0) {
        this.map = 60;
        this._clouds();
      }
    }
    const near = on && h < 14000 && playing;
    if (near) {
      const [lon, lat] = lonLatOf(d.x, d.y, d.z),
        x = Math.round(lon * 5) / 5,
        y = Math.round(lat * 5) / 5,
        key = `${x},${y}`;
      let q: Forecast | null | undefined = this.cache.get(key);
      if (q?.at && performance.now() - q.at > 0.25 * HOURS) {
        this.cache.delete(key);
        q = null;
      }
      if (!q) {
        this.wait -= dt;
        if (this.wait <= 0) this._load(x, y, key);
      }
      if (q?.data) {
        this.data = q.data;
        this.at = d.clone();
      }
    }
    if (this.data && ((!near && h > 40000) || (this.at && dot(this.at, d) < 0.99995))) this.data = null; // more than about 60 km away it is no longer the weather here
    const ground = this.data?.elevation ?? 0;
    if (FORCED >= 0 && this.forced?.elevation !== ground) {
      const c = FORCED * 100;
      this.forced = this.read(
        {
          cloud_cover: c,
          cloud_cover_low: c,
          cloud_cover_mid: c / 3,
          visibility: 40000,
          surface_pressure: this.data?.pressure,
        },
        ground,
      );
    } // clouds stand over the ground you are on, also high in the mountains
    const T: Conditions & Partial<Reading> = this.forced ?? this.fake ?? this.data ?? ZERO,
      N = this.now,
      far = !this.last || dot(this.last, d) < 0.99999,
      k = far || N.cover < 0 || T.cover < 0 ? 1 : 1 - Math.exp(-dt / 5);
    this.last ??= new Vector3();
    this.last.copyFrom(d);
    for (const i of Object.keys(ZERO) as (keyof Conditions)[]) N[i] += (T[i] - N[i]) * k;
    this.live = T !== ZERO;
    this.t += dt;
    const e = this._e,
      n = this._n;
    e.set(-d.z, 0, d.x).normalize();
    n.set(0, 1, 0).subtractInPlace(d.scale(d.y)).normalize();
    const gust = 1 + 0.22 * Math.sin(this.t * 0.7) * Math.sin(this.t * 0.31 + 2);
    this.wind
      .copyFrom(e)
      .scaleInPlace(N.e * gust)
      .addInPlace(n.scale(N.n * gust));
    this.drift.addInPlace(this.wind.scale(dt * 0.0018));
    // Thunder: the light comes at once, the sound with 343 m/s.
    this.flash *= Math.exp(-dt * 7);
    if (near && World.rain && T.thunder) {
      this.next -= dt;
      if (this.next < 0) {
        this.next = 4 + Math.random() * 14;
        const away = 600 + Math.random() * 6000;
        this.flash = clamp(2400 / away, 0.35, 1.6);
        this._bolt(away, focus, up);
        setTimeout(
          () => {
            if (this.live) this.on.thunder(away);
          },
          (away / 343) * 1000,
        );
      }
    }
    // Fog lies on the ground and thins out upwards. Very high up it is no longer drawn: it is only known for the place below you, not for all you see.
    const above = Math.max(0, h - (this.data?.elevation ?? 0)),
      fog = Math.min(N.fog, FOG_MOST[World.fog] ?? FOG_MOST[1]) * (1 - smooth(2500, 7000, above)),
      { here, down } = fogAt(above / 1000, N.deep),
      g = 0.02 + day * (0.62 - N.gloom * 0.3),
      D = N.dust,
      F = [g * (0.93 + D * 0.12), g * (0.97 - D * 0.2), g * (1 - D * 0.5)];
    this.sight = fog * here;
    this.scene.fogDensity = near ? (fog * down) / 1000 : 0;
    this.scene.fogLies = near ? { most: fog / 1000, a: above / 1000 / N.deep, per: 0.001 / N.deep } : null; // for the pictures of far trees, which may stand on a hill above the fog
    const fogColor: Color3 = this.scene.fogColor;
    fogColor.set(...toTriple(F.map((v) => v ** (1 / 2.2)))); // the library turns its fog into linear light, our own shaders use it as it is
    this._sky(dt, d, h, e, n, sun, near);
    this.clouds.update(on, focus, N, this.drift);
    this.uni ??= [0, 0, 0].map(() => new Vector4());
    const U = this.uni;
    if (this.told !== earthAir.length) {
      this.told = earthAir.length;
      for (const m of airMaterials) {
        m.setVector4('uWx', U[0]);
        m.setVector4('uFog', U[1]);
        m.setVector4('uDrift', U[2]);
        this.fogH ??= new Vector2();
        m.setVector2('uFogH', this.fogH);
      }
    }
    this.fogH?.set((this.data?.elevation ?? 0) / 1000, 1 / Math.max(0.05, N.deep)); // all materials share these three
    U[0].set(h < 60000 ? N.cover : -1, near ? Math.max(N.dim, this.dim) : 0, near ? fog : 0, N.snow);
    U[1].set(F[0], F[1], F[2], N.gloom);
    U[2].set(this.drift.x, this.drift.y, this.drift.z, N.wet);
    const light = near && this.flash > 0.002 ? this.flash : 0;
    if (light !== this.lit) {
      this.lit = light;
      for (const m of airMaterials) m.setFloat('uFlash', light);
    }
    const falls = near && World.rain && !dry && h < 6000 && day >= 0,
      r = falls ? N.rain : 0,
      s = falls ? N.flakes : 0;
    this._fill(this.stones, falls ? N.hail * 0.5 : 0, focus, up, 13, dt, false, 1);
    this._drip(dt, r, focus, up, d);
    this._fill(
      this.drops,
      r > 0.04 ? clamp(0.1 + Math.sqrt(r / 14)) : 0,
      focus,
      up,
      3.8 + Math.min(5, r * 0.6),
      dt,
      false,
    );
    this._fill(this.flakes, s > 0.1 ? clamp(0.12 + Math.sqrt(s / 45)) : 0, focus, up, 1.1, dt, true);
    this.on.noise(falls ? clamp(r / 10) : 0, near ? clamp((Math.hypot(N.e, N.n) * gust) / 25) : 0);
  }
  /** The clouds over your head: the pattern moves with the wind and stays over the ground when you travel. `dim` is how much of the sun is hidden just now. */
  _sky(dt: number, d: Vector3, h: number, e: Vector3, n: Vector3, sun: Vector3, near: boolean) {
    const hz = near ? 1 + (this.now.haze - 1) * Math.exp(-h / 3000) : 1;
    if (Math.abs(hz - (this.hz ?? 1)) > 0.02 || this.hzN !== earthAir.length) {
      this.hz = hz;
      this.hzN = earthAir.length;
      const a = this.home.def.atmo;
      for (const m of airMaterials) {
        m.setFloat('uHz', hz);
        m.setVector3('uMie', new Vector3(...a.mie).scaleInPlace(hz));
        m.setVector3('uExt', new Vector3(...a.ext).scaleInPlace(hz));
      }
    }
    const N = this.now,
      [lon, lat] = lonLatOf(d.x, d.y, d.z);
    this.at2 ??= { lon, lat, x: 0, y: 0 };
    this.skyO ??= new Vector4();
    this.skyK ??= new Vector4(1, 1, 1, 0);
    this.cloud ??= new Vector4(6, 0, 0, 0);
    const P = this.at2,
      O = this.skyO,
      K = this.skyK,
      C = this.cloud;
    let dl = lon - P.lon;
    dl -= Math.round(dl / 360) * 360;
    const wrap = (v: number) => ((v % 96) + 96) % 96,
      go = dt * 0.0016;
    P.x = wrap(P.x + dl * RAD * 6371 * Math.cos(lat * RAD) - N.e * go);
    P.y = wrap(P.y + (lat - P.lat) * RAD * 6371 - N.n * go);
    P.lon = lon;
    P.lat = lat;
    const known = N.cover >= 0;
    O.set(P.x, P.y, N.base, N.thick);
    const key = `${N.low.toFixed(2)},${N.mid.toFixed(2)},${N.high.toFixed(2)}`;
    if (key !== this.limKey || this.limKnown !== known) {
      this.limKey = key;
      this.limKnown = known;
      K.set(
        known ? cloudLimit('low', N.low) : 1,
        known ? cloudLimit('mid', N.mid) : 1,
        known ? cloudLimit('high', N.high) : 1,
        0,
      );
    }
    K.w =
      near && N.rain > 0.05 && N.flakes < 0.1
        ? smooth(-0.01, 0.05, dot(sun, d)) * (1 - N.dim) * clamp(0.35 + N.rain / 4)
        : 0; // sun and rain together make a rainbow
    C.x = known && h < 60000 ? N.base + N.thick * 0.5 : 6;
    C.z = near ? clamp((N.dim - 0.45) / 0.47) : 0; // 1 = a closed sheet; with gaps the sky between the clouds stays blue // seen from above, the layer lies at the same height
    let hide = 0;
    const up = dot(sun, d);
    if (near && known && up > 0.02 && K.x < 0.99 && h / 1000 < N.base) {
      const t = (N.base - h / 1000) / up,
        v: number = puffAt(P.x + dot(sun, e) * t, P.y + dot(sun, n) * t);
      hide = smooth(K.x, K.x + 0.05, v) * 0.85;
    }
    this.hide = (this.hide ?? 0) + (hide - (this.hide ?? 0)) * (1 - Math.exp(-dt / 0.8));
    const vol = this.clouds.blend ?? 0;
    this.dim = Math.max(N.dim * (1 - 0.8 * vol), near ? this.hide * (1 - vol) : 0);
    if (this.skySet !== earthSky.length) {
      this.skySet = earthSky.length;
      for (const m of skyMaterials) {
        m.setVector4('uSkyO', O);
        m.setVector4('uSkyK', K);
        m.setVector3('uSkyE', e);
        m.setVector3('uSkyN', n);
      }
    }
    if (this.airSet !== earthAir.length) {
      this.airSet = earthAir.length;
      for (const m of airMaterials) m.setVector4('uCloud', C);
    }
  }
  /** Drops and flakes fill a box around you that repeats, so a few hundred are enough. */
  _fill(
    set: Falling,
    k: number,
    focus: Vector3,
    up: Vector3,
    speed: number,
    dt: number,
    soft: boolean,
    size?: number,
    room = soft ? 22 : 26,
  ) {
    const n = Math.floor(k * (Q.lite ? 500 : Q.big ? 2400 : 1300)),
      on = n > 0;
    if (set.m.isEnabled() !== on) set.m.setEnabled(on);
    if (!on) return;
    const S = room,
      v = this.wind.scale(soft ? 1 : 0.8).subtractInPlace(up.scale(speed)),
      go = set.go ?? new Vector3();
    set.go = go;
    go.addInPlace(v.scale(dt));
    for (const a of ['x', 'y', 'z'] as const) go[a] %= S * 1000;
    const y = v.normalizeToNew(),
      x = Vector3.Cross(y, Math.abs(y.y) < 0.9 ? Vector3.Up() : Vector3.Right()).normalize(),
      z = Vector3.Cross(x, y),
      long = size ?? (soft ? 1 : 0.16 + v.length() * 0.035),
      B = set.buf,
      P = this.pts,
      X = ((focus.x - go.x) % S) / S,
      Y = ((focus.y - go.y) % S) / S,
      Z = ((focus.z - go.z) % S) / S;
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      let a = P[i * 3] - X,
        b = P[i * 3 + 1] - Y,
        c = P[i * 3 + 2] - Z;
      a -= Math.floor(a) + 0.5;
      b -= Math.floor(b) + 0.5;
      c -= Math.floor(c) + 0.5;
      B[o] = x.x;
      B[o + 1] = x.y;
      B[o + 2] = x.z;
      B[o + 3] = 0;
      B[o + 4] = y.x * long;
      B[o + 5] = y.y * long;
      B[o + 6] = y.z * long;
      B[o + 7] = 0;
      B[o + 8] = z.x;
      B[o + 9] = z.y;
      B[o + 10] = z.z;
      B[o + 11] = 0;
      const w = soft ? Math.sin(this.t * 1.3 + i) * 0.25 : 0;
      B[o + 12] = a * S + x.x * w;
      B[o + 13] = b * S + x.y * w;
      B[o + 14] = c * S + x.z * w;
      B[o + 15] = 1;
    }
    set.m.thinInstanceCount = n;
    set.m.thinInstanceBufferUpdated('matrix');
  }
  /** Methane rain on Titan: round drops, larger than ours, that sink as slowly as snow. `wind` in m/s, `speed` how fast they fall. They fill the air around `eye`. */
  methane(dt: number, k: number, eye: Vector3, focus: Vector3, up: Vector3, wind: Vector3, speed: number) {
    const own = this.wind;
    this.wind = wind;
    this._fill(this.beads, World.rain && k > 0.02 ? clamp(0.3 + 0.7 * k) : 0, eye, up, speed, dt, false, 2.4, 12);
    this.beads.m.position.copyFrom(eye).subtractInPlace(focus);
    this.wind = own;
  }
  /** Lightning: a jagged line of light from the cloud to the ground, with a few side arms. */
  _bolt(away: number, focus: Vector3, up: Vector3) {
    this.bolt ??= (() => {
      const q = new Mesh('bolt', this.scene);
      const material = mat(this.scene, 'bolt', '#000000', { emit: '#dfe6ff' });
      material.fogEnabled = false;
      material.backFaceCulling = false;
      q.material = material;
      q.isPickable = false;
      q.alwaysSelectAsActiveMesh = true;
      q.doNotSyncBoundingInfo = true;
      return q;
    })();
    const m = this.bolt;
    const a = Math.random() * 6.283,
      e = this._e,
      n = this._n,
      dir = e.scale(Math.cos(a)).addInPlace(n.scale(Math.sin(a))),
      side = Vector3.Cross(up, dir),
      top = Math.max(500, this.now.base * 1000),
      pos: number[] = [],
      idx: number[] = [],
      drop = (away * away) / 12742000;
    const arm = (x: number, y: number, z: number, end: number, wide: number) => {
      const N = Math.max(4, Math.round((y - end) / 45)),
        dy = (y - end) / N;
      let k = pos.length / 3;
      for (let i = 0; i <= N; i++) {
        const w = wide * (1 - (i / N) * 0.5);
        for (const s of [-w, w]) {
          const p = dir
            .scale(away + z)
            .addInPlace(side.scale(x + s))
            .addInPlace(up.scale(y - drop));
          pos.push(p.x, p.y, p.z);
        }
        if (i) {
          idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
          k += 2;
        }
        if (i && wide > away * 0.0011 && Math.random() < 0.14)
          arm(x, y, z, Math.max(end, y - 150 - Math.random() * 300), wide * 0.4);
        x += (Math.random() - 0.5) * dy * 1.5;
        z += (Math.random() - 0.5) * dy;
        y -= dy;
      }
    };
    arm(0, top, 0, -40, Math.max(0.5, away * 0.0014));
    const v = new VertexData();
    v.positions = pos;
    v.indices = idx;
    v.applyToMesh(m, true);
    this.boltAt = focus.subtract(this.home.pos);
    this.boltT = 0.45;
  }
  /** Small rings where drops hit the ground around you. */
  _drip(dt: number, r: number, focus: Vector3, up: Vector3, _d: Vector3) {
    if (this.bolt) {
      this.boltT -= dt;
      const on = this.boltT > 0 && (this.boltT > 0.3 || Math.sin(this.boltT * 90) > -0.2);
      this.bolt.setEnabled(on);
      if (on) this.bolt.position.copyFrom(this.boltAt).addInPlace(this.home.pos).subtractInPlace(focus);
    }
    this.splash ??= (() => {
      const m = MeshBuilder.CreateTorus('splash', { diameter: 1, thickness: 0.07, tessellation: 10 }, this.scene);
      m.material = mat(this.scene, 'splash', '#000000', { emit: '#aebccb', alpha: 0.35 });
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      const buf = new Float32Array(160 * 16);
      m.thinInstanceSetBuffer('matrix', buf, 16, false);
      m.setEnabled(false);
      return { m, buf, list: [] as Splashes['list'], due: 0 };
    })();
    const N = Q.lite ? 60 : 160,
      S = this.splash;
    const on = r > 0.1 && this.on.floor;
    if (S.m.isEnabled() !== !!(on || S.list.length)) S.m.setEnabled(!!(on || S.list.length));
    if (!on && !S.list.length) return;
    S.due = on ? Math.min(7, S.due + dt * N * 2.6 * clamp(0.15 + r / 6)) : 0;
    while (S.due >= 1) {
      S.due--;
      if (S.list.length >= N) continue;
      const a = Math.random() * 6.283,
        l = 1 + Math.sqrt(Math.random()) * 13,
        p = focus.add(this._e.scale(Math.cos(a) * l)).addInPlace(this._n.scale(Math.sin(a) * l)),
        g = this.on.floor(p);
      if (g)
        S.list.push({
          p: g.subtractInPlace(this.home.pos), // counted from the Earth, which moves
          t: 0,
          s: 0.07 + Math.random() * 0.1,
        });
    }
    S.list = S.list.filter((q) => {
      q.t += dt;
      return q.t < 0.32;
    });
    this._sq ??= new Quaternion();
    const q0 = this._sq,
      M = Matrix.Identity(),
      sc = new Vector3(),
      at = new Vector3();
    Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, up, q0);
    S.list.forEach((q, i) => {
      const w = q.s * (0.3 + q.t * 5);
      sc.set(w, w * 0.6, w);
      q.p.addToRef(this.home.pos, at);
      at.subtractInPlace(focus);
      Matrix.ComposeToRef(sc, q0, at, M);
      M.copyToArray(S.buf, i * 16);
    });
    S.m.thinInstanceCount = S.list.length;
    S.m.thinInstanceBufferUpdated('matrix');
  }
  /** Wind gets stronger with height. */
  blow(h: number) {
    return this.wind.scale(clamp((Math.max(2, h) / 10) ** 0.16, 0.7, 2.4));
  }
  /** Warmth in °C and pressure in hPa at a height above the sea, or null without live data. */
  air(h: number) {
    const q = this.fake ?? this.data;
    if (!q || q.temp == null || h > 11000) return null;
    const up = h - q.elevation,
      T = q.temp - up * 0.0065;
    return {
      temp: T,
      pressure: (q.pressure ?? Number.NaN) * Math.exp(-up / (29.27 * (q.temp + 273.15 - up * 0.00325))),
    };
  }
  get text() {
    const q = this.fake ?? this.data;
    return q ? `${q.name} · wind ${fmtV(q.speed)} from ${compassWord(q.from)}` : '';
  }
}
