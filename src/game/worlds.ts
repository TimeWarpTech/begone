// Loading the maps and building every world, the city and the sea on the Earth.
import { starColor } from '#atmosphere/air.ts';
import { Ice, Sea } from '#atmosphere/live.ts';
import { setStarT } from '#atmosphere/skytables.ts';
import { City } from '#city/city.ts';
import { Streets } from '#city/streets.ts';
import { Tunnels } from '#city/tunnels.ts';
import { asker } from '#core/ask.ts';
import type { ShaderMaterial, Texture } from '#core/babylon.ts';
import { Vector3 } from '#core/babylon.ts';
import { earthSun, moonOffset, planetPos, solarHour } from '#core/clock.ts';
import type { Triple } from '#core/types.ts';
import { scene } from '#game/render.ts';
import { state } from '#game/state.ts';
import type { Body, Standing } from '#game/types.ts';
import { $, lonLat, must, tangent, UP } from '#game/util.ts';
import { DeepSky, Giant, Hole, Star } from '#space/space.ts';
import type { GiantDef, PlacedDef, StarDef } from '#space/types.ts';
import { NearSea } from '#water/nearSea.ts';
import { SOL } from '#world/bodies.ts';
import { Elevation, Photos, Places } from '#world/earth.ts';
import { Planet, TilePool } from '#world/planet.ts';
import { setStar } from '#world/shade.ts';
import { ringTexture } from '#world/shaders.ts';
import type { ElevationTile, PlanetDef, TerrainData } from '#world/types.ts';

let unpack: (message: { name: string; colour?: boolean }) => Promise<
  {
    v: Int16Array | Uint8Array;
  } & import('#core/ask.ts').Reply
>;
export let places: Places;
let dems: Record<string, TerrainData>;
export let sky: DeepSky;
export let pool: TilePool;
export let systems: [Body[], [Star, Hole]];
export let nearStar: Star;
export let nearHole: Hole;
export let home: Planet;
export let elevation: Elevation;
export let photos: Photos;
export let START: Vector3;
export let photoMats: ShaderMaterial[];
export let city: City;
export let streets: Streets;
export let tunnels: Tunnels;
export let sea: Sea;
export let seaIce: Ice;
export let nearSea: NearSea;
let NO_STAR: Body;

const share = (buf: ArrayBuffer, T: Int16ArrayConstructor) => {
  if (!window.crossOriginIsolated) return new T(buf);
  const s = new T(new SharedArrayBuffer(buf.byteLength));
  s.set(new T(buf));
  return s;
};
export const dem = <T extends Int16Array | Uint8Array = Int16Array>(name: string, colour?: boolean): Promise<T> =>
  unpack({ name, colour }).then(
    (d) => d.v as T,
    () => {
      throw new Error(`Missing map data: ${name}`);
    },
  );
/** The loading screen: what is happening and how far along it is. */
export const status = (t: string, k?: number) => {
  $('loadtext').textContent = t;
  if (k !== undefined) $('loadfill').style.transform = `scaleX(${k})`;
};
export let earthDem: Int16Array;
let earthColor: Uint8Array;
let ringTex: Texture;
let placeData: ConstructorParameters<typeof Places>[0];
export const store = new Map<number, ElevationTile>();
// flat until you come close (relief.js)
// Every planet is where it really is today. The game's axes turn with the world you are at, so its ground stays still and the sky moves.
export const skyPos = (d: (typeof SOL)[number]): Triple => {
  if (d.type === 'sun') return [0, 0, 0];
  const p = planetPos(d.moonOf ?? d.name);
  return d.moonOf ? (moonOffset(d.name).map((v, i) => v + p[i]) as Triple) : p;
};
// Good places to begin. The first one is wherever it is mid-morning right now.
export const STARTS: [string, number, number][] = [
  ['Swiss Alps', 8.05, 46.83],
  ['Rio de Janeiro', -43.27, -22.95],
  ['Grand Canyon', -112.1077, 36.0612],
  ['New York', -74.0, 40.75],
  ['Mount Everest', 86.9, 27.95],
  ['Mount Fuji', 138.6, 35.4],
  ['Kilimanjaro', 37.4, -3.2],
  ['Giza', 31.15, 29.97],
  ['Sydney', 151.1, -33.8],
  ['Hawaii', -155.5, 19.7],
  ['Antarctica', -62.5, -64.8],
  ['Iceland', -19.0, 64.0],
  ['Patagonia', -72.9, -49.3],
  ['Tokyo', 139.6, 35.7],
];
export const hourAt = (lon: number) => solarHour(lon, earthSun());
/** The direction with the most to look at: the biggest rise or drop a few km away. */
export const scenic = (p: Planet, d: Vector3) => {
  const e = tangent(UP, d),
    f = Vector3.Cross(d, e),
    h0 = p.terrain.height(d.x, d.y, d.z);
  let best = e,
    top = -1;
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10,
      v = e.scale(Math.cos(a)).add(f.scale(Math.sin(a)));
    let s = 0;
    for (const m of [700, 2000, 5000, 10000]) {
      const q = d.add(v.scale(m / p.R)).normalize();
      s = Math.max(s, Math.abs(p.terrain.height(q.x, q.y, q.z) - h0) / (m + 2500));
    }
    if (s > top) {
      top = s;
      best = v;
    }
  }
  return best;
};
// After the graphics card stopped, the game goes on where you were, or where you were travelling to, without the menu.
export let goOn = false;
const make = (d: (typeof SOL)[number]): Body =>
  d.type === 'rock'
    ? new Planet(scene, d as PlanetDef, pool, dems[d.dem as string])
    : d.type === 'giant'
      ? new Giant(scene, d as GiantDef, ringTex)
      : d.type === 'sun'
        ? new Star(scene, d as StarDef)
        : new Hole(scene, d as PlacedDef, sky);
export const byName = (n: string) => state.bodies.find((b) => b.name === n);
export function world(n: string): Body {
  return must(byName(n), n);
}
export const solidsOf = (n: { solids: ArrayLike<number> | null; invented?: ArrayLike<number> }): ArrayLike<number>[] =>
  city.failed && n.invented ? [must(n.solids), n.invented] : [must(n.solids)];
export function walkable(b: Body): Planet {
  if (!(b instanceof Planet)) throw new TypeError(`${b.name} has no ground to walk on`);
  return b;
}
export function planet(n: string): Planet {
  return walkable(world(n));
}
// boats, swimmers and ships ride the waves
/** Where something at radius `r` would stand: the ground, or the roof under it. */
export const standOn = (P: Body, d: Vector3, r: number, walks?: boolean): Standing => {
  const g = P.ground(d);
  if (P !== home) return g;
  if (walks) {
    const t = tunnels.at(d, r);
    if (t && (t.open || r < g.r - 1)) return { r: t.r, n: must(t.n), liquid: false, roof: true, tunnel: t };
  }
  const top = city.roof(d, r);
  if (top > g.r) return { r: top, n: d.clone(), liquid: false, roof: true };
  if (!g.liquid && streets.kind(d) === 2) g.liquid = true;
  return g;
};
/** Buildings push things out of their walls, but not something driving underneath them. */
export const walls = (local: Vector3, r: number, lo: number, hi: number, w: number) => {
  const d = local.normalizeToNew(),
    t = tunnels.at(d, r);
  return t && (t.g - r > 0.4 || !t.seg.road.open) && r < t.g + 0.5 ? null : city.push(d, lo, hi, w);
};
export const within = <T>(p: Promise<T> | null, ms: number) =>
  Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);
export let settled = false;
/** The world whose neighbourhood you are in. A moon only counts close by; further out its planet is what matters. */
export const nearest = (pos: Vector3) => {
  let best: Body | null = null,
    bd = Infinity;
  for (const b of state.bodies) {
    const d = Vector3.Distance(b.pos, pos) - b.R;
    if (d < bd && !(b.def.moonOf && d > b.R * 30)) {
      bd = d;
      best = b;
    }
  }
  return must(best, 'a world');
};
export const star = () => state.bodies.find((b) => b.def.type === 'sun') ?? NO_STAR;
export const radiusOf = (b: Body, d: Vector3) => (b.radius ? b.radius(d) : b.R); // some worlds are flat
export const pullOf = (b: Body, d: Vector3, r: number) => (b.pull ? b.pull(d, r) : b.gravity * (b.R / r) ** 2);

export async function initWorlds() {
  unpack = asker<{ name: string; colour?: boolean }, { v: Int16Array | Uint8Array }>(
    new Worker(new URL('../world/demWorker.ts', import.meta.url), { type: 'module' }),
  );
  status('Unfolding the maps', 0.08);
  try {
    [placeData, earthDem, earthColor, ringTex] = await Promise.all([
      fetch('/data/places.json').then((r) => {
        if (!r.ok) throw new Error('Missing place names');
        return r.json();
      }),
      dem<Int16Array>('earth_s'),
      dem<Uint8Array>('earth_color', true),
      ringTexture(scene),
    ]);
  } catch (e) {
    status(`${e instanceof Error ? e.message : e}. Reload the page to try again.`);
    throw e;
  }
  places = new Places(placeData);
  const cityDirs = places.cities.map(([, lon, lat, pop]) => [...lonLat(lon, lat).asArray(), 2 + Math.sqrt(pop) * 0.25]);
  dems = { earth: { dem: earthDem, color: earthColor, tiles: store, cities: cityDirs } };
  const noDem = share(new ArrayBuffer(16), Int16Array);
  for (const n of ['mars', 'moon', 'mercury', 'venus']) dems[n] = { dem: noDem }; // flat until you come close (relief.js)
  for (const d of SOL) d.pos = skyPos(d);
  state.origin = [...STARTS].sort((a, b) => Math.abs(hourAt(a[1]) - 10) - Math.abs(hourAt(b[1]) - 10))[0];
  try {
    const b = JSON.parse(sessionStorage.getItem('begone.back') ?? 'null');
    sessionStorage.removeItem('begone.back');
    if (b && Number.isFinite(Number(b[1])) && Number.isFinite(Number(b[2]))) {
      state.origin = b;
      goOn = b[3] === true;
    }
  } catch {
    /* a fresh start then */
  }
  sky = new DeepSky(scene);
  pool = new TilePool();
  // ?star=<kelvin> gives the Sun another temperature, to see red and blue light.
  {
    const T = +(new URLSearchParams(location.search).get('star') ?? 0),
      sun = SOL.find((d) => d.type === 'sun');
    if (T) must(sun).T = Math.min(40000, Math.max(2300, T));
    setStarT(sun?.T as number);
    setStar(starColor(sun?.T as number));
  }
  // The second list is what is near you between the stars: one star or one black hole, whichever is closest.
  systems = [
    SOL.map(make),
    [
      new Star(scene, { name: 'Star', type: 'sun', R: 7e8, gravity: 274, pos: [0, 0, 0], facts: '' } as StarDef),
      new Hole(scene, { name: 'Black hole', type: 'hole', R: 1.2e10, gravity: 1, pos: [0, 0, 0], facts: '' }, sky),
    ],
  ];
  [nearStar, nearHole] = systems[1];
  state.bodies = systems[0];
  systems[1].forEach((b) => {
    b.setActive(false);
  });
  home = planet('Earth');
  elevation = new Elevation(pool, store);
  photos = new Photos(scene);
  home.elevation = elevation;
  START = lonLat(state.origin[1], state.origin[2]);
  home.materials.forEach((m) => {
    photos.layers.forEach((l, i) => {
      m.setTexture('uS' + i, l.t);
    });
  });
  photoMats = [...home.materials];
  city = new City(scene, home, pool, elevation);
  home.materials.push(...city.materials);
  city.photo = (x, y) => photos.pixels(x, y);
  streets = city.streets = new Streets(scene, photoMats);
  tunnels = new Tunnels(scene, home, city, elevation, photoMats);
  sea = new Sea(home, photoMats as ConstructorParameters<typeof Sea>[1]);
  seaIce = sea.ice = new Ice(scene, photoMats);
  // The sea near the camera, on the real coast (nearSea.js). ?flatsea leaves it out.
  nearSea = new NearSea(scene, home, sea as ConstructorParameters<typeof NearSea>[2], [home.materials, photoMats]);
  nearSea.off = new URLSearchParams(location.search).has('flatsea');
  sea.near = nearSea;
  {
    const flat = home.ground.bind(home);
    home.ground = (d) => {
      const g = flat(d);
      return g.liquid ? sea.ground(g, d) : g;
    };
  } // boats, swimmers and ships ride the waves
  status(`Flying to ${state.origin[0]}`, 0.35);
  elevation.ahead(START);
  await within(elevation.spot(START, 2600), 9000);
  within(
    Promise.all([city.around(START), tunnels.around(START)]).catch(() => 0),
    7000,
  ).then(() => {
    settled = true;
  }); // goes on while the ground takes shape
  systems[0].forEach((b) => {
    b.setActive(true);
  });
  NO_STAR = {
    update: () => {},
    facts: '',
    landable: false,
    sun: UP,
    air: () => ({ T: 0, P: 0, rho: 0 }),
    ground: (d: Vector3) => ({ r: 1, n: d, liquid: false }),
    setActive: () => {},
    name: 'Star',
    pos: new Vector3(0, 1e27, 0),
    R: 1,
    gravity: 0,
    still: true,
    def: { type: 'sun', lum: 1e-9, name: 'Star', R: 1, gravity: 0, facts: '' },
  };
}
