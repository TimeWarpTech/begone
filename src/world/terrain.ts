// Terrain shared by the page (physics) and the workers (meshes). Everything is in metres.
import { makeNoise, smooth } from '#core/noise.ts';
import type { Triple } from '#core/types.ts';
import type { ElevationTiles, PropKind, TerrainData, TerrainDef } from './types.ts';

/** What a lookup in the live tiles found. */
type LiveSample = { h: number; relief: number; px: number; flat: number; calm: number };
type DemSample = { relief: number; used: boolean };
/** Kinds of scenery and the chance of each. */
type Flora = [PropKind, number][];
type Area = readonly number[];

const FACES: [Triple, Triple, Triple][] = [
  [
    [1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, 0, 1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [1, 0, 0],
    [0, 1, 0],
  ],
];
export const GRID = 32;
export { FACES };

/** Unit direction for a point a,b in -1..1 on a cube face. */
export function faceDir(f: number, a: number, b: number): Triple {
  const [n, r, t] = FACES[f],
    u = Math.tan((a * Math.PI) / 4),
    v = Math.tan((b * Math.PI) / 4);
  const x = n[0] + r[0] * u + t[0] * v,
    y = n[1] + r[1] * u + t[1] * v,
    z = n[2] + r[2] * u + t[2] * v,
    l = 1 / Math.sqrt(x * x + y * y + z * z);
  return [x * l, y * l, z * l];
}

// ---------- live elevation tiles (web mercator, 256 px, stored as metres x 3.5) ----------
export const TZ_MAX = 13;
const PX0 = 156543.034; // metres per pixel at zoom 0 on the equator
export const tileKey = (z: number, x: number, y: number) => (x * 8192 + y) * 16 + z;
export const lonLatOf = (x: number, y: number, z: number): [number, number] => [
  Math.atan2(z, x) * 57.29577951308232,
  Math.asin(Math.max(-1, Math.min(1, y))) * 57.29577951308232,
];
export const mercator = (lon: number, lat: number): [number, number] => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
/** Zoom level whose pixels match a feature size in metres; 0 means the built-in global map is enough. */
const zoomOf = (w: number) => {
  const z = Math.round(Math.log2(PX0 / w));
  return z < 6 ? 0 : Math.min(TZ_MAX, z);
};
const EARTH_MAX = 17;
export const zoomFor = (l: number, cell: number) => zoomOf(l >= EARTH_MAX ? 5 : cell * 1.9);
function sampleTiles(store: ElevationTiles, lon: number, lat: number, want: number, out: LiveSample) {
  if (Math.abs(lat) > 84) return false;
  const [u, v] = mercator(lon, lat);
  for (let z = want; z >= 6; z--) {
    const n = 2 ** z,
      gx = u * n * 256 - 0.5,
      gy = v * n * 256 - 0.5,
      i = Math.floor(gx),
      j = Math.floor(gy),
      tx = Math.floor((i + 0.5) / 256),
      ty = Math.floor((j + 0.5) / 256),
      t = store.get(tileKey(z, ((tx % n) + n) % n, ty));
    if (!t) continue;
    const fx = gx - i,
      fy = gy - j,
      ix = i - tx * 256,
      iy = j - ty * 256,
      r = [0, 0, 0, 0];
    let lo = 1e9,
      hi = -1e9;
    const inside = ix > 0 && ix < 254 && iy > 0 && iy < 254;
    const px = (a: number, b: number) => {
      const X = ix + a,
        Y = iy + b;
      if (inside || (X >= 0 && X < 256 && Y >= 0 && Y < 256)) return t[Y * 256 + X];
      const q = store.get(tileKey(z, ((Math.floor((i + a) / 256) % n) + n) % n, Math.floor((j + b) / 256)));
      return q
        ? q[((Y + 256) % 256) * 256 + ((X + 256) % 256)]
        : t[Math.min(255, Math.max(0, Y)) * 256 + Math.min(255, Math.max(0, X))];
    };
    for (let k = 0; k < 4; k++) {
      const b = px(0, k - 1),
        c = px(1, k - 1);
      if (k === 1 || k === 2) {
        lo = Math.min(lo, b, c);
        hi = Math.max(hi, b, c);
      }
      r[k] = cub(px(-1, k - 1), b, c, px(2, k - 1), fx);
    }
    out.flat = -1;
    if (t.flat) {
      const q = t.flat,
        X = Math.min(255, Math.max(0, ix)),
        Y = Math.min(255, Math.max(0, iy)),
        X1 = Math.min(255, Math.max(0, ix + 1)),
        Y1 = Math.min(255, Math.max(0, iy + 1));
      if (q[(fy < 0.5 ? Y : Y1) * 256 + (fx < 0.5 ? X : X1)]) {
        let s = 0,
          m = 0;
        const add = (v: number, k: number) => {
          if (v) {
            s += v * k;
            m += k;
          }
        };
        add(q[Y * 256 + X], (1 - fx) * (1 - fy));
        add(q[Y * 256 + X1], fx * (1 - fy));
        add(q[Y1 * 256 + X], (1 - fx) * fy);
        add(q[Y1 * 256 + X1], fx * fy);
        out.flat = (s / m - 1) / 254;
      }
    }
    out.calm = 0;
    if (t.length > 65536) {
      t.calm ??= new Uint8Array(t.buffer, t.byteOffset + 131072, 65536);
      const c = t.calm,
        X = Math.min(255, Math.max(0, ix)),
        Y = Math.min(255, Math.max(0, iy)),
        X1 = Math.min(255, X + 1),
        Y1 = Math.min(255, Y + 1);
      out.calm =
        ((c[Y * 256 + X] * (1 - fx) + c[Y * 256 + X1] * fx) * (1 - fy) +
          (c[Y1 * 256 + X] * (1 - fx) + c[Y1 * 256 + X1] * fx) * fy) /
        255;
    }
    out.relief = (hi - lo) / 3.5;
    out.px = (PX0 / n) * Math.cos((lat * Math.PI) / 180);
    out.h = cub(r[0], r[1], r[2], r[3], fy) / 3.5;
    return true;
  }
  return false;
}

// ---------- land below the sea ----------
// Dry places that lie lower than the sea: [west, south, east, north], and the Caspian, a sea 28 m below the others.
const CASPIAN = [44, 36.3, 55.2, 49.5],
  HOLLAND = [
    4.0, 51.97, 4.38, 52.2, 4.55, 52.45, 4.61, 52.7, 4.7, 52.96, 4.95, 52.94, 5.05, 52.94, 5.4, 53.08, 5.4, 53.2, 5.75,
    53.33, 6.2, 53.42, 6.75, 53.47, 7.0, 53.34, 7.25, 53.24, 7.2, 52.6, 5.5, 51.6, 4.4, 51.3, 3.4, 51.35, 3.43, 51.54,
    3.68, 51.7, 3.82, 51.83,
  ];
const LOW = [
  [51.3, 43.2, 52.4, 43.8],
  [35.3, 30.5, 35.75, 33.05],
  [-117.3, 35.6, -116.4, 36.8],
  [-116.4, 32.3, -115.2, 33.8],
  [87.5, 42, 91, 43.4],
  [25, 28.6, 29.6, 30.6],
  [30.2, 29.2, 31, 29.6],
  [39.9, 12.8, 40.75, 14.75],
  [42.33, 11.6, 42.5, 11.72],
  [136.5, -29.8, 138.3, -27.6],
  [-68.7, -49.8, -68, -49.2],
  [-64.05, -42.7, -63.85, -42.5],
  [5.7, 33.9, 8.2, 34.7],
  [-12.9, 27.5, -12.5, 27.8],
  [56.8, 41, 58.2, 42.4],
  [-71.9, 18.35, -71.3, 18.65],
  [-0.3, 52.35, 0.4, 52.8],
  [11.9, 44.6, 12.35, 45.15],
  [-90.35, 29.85, -89.75, 30.05],
];
const within = (b: Area, x: number, y: number) => x > b[0] && x < b[2] && y > b[1] && y < b[3];
/** 1 where low land is dry, 2 around the Caspian, 0 where everything below zero is sea. */
export function lowland(x: number, y: number) {
  for (const b of LOW) if (within(b, x, y)) return 1;
  if (within(CASPIAN, x, y)) return 2;
  if (x < 3.4 || x > 7.25 || y < 51.3 || y > 53.47) return 0;
  let c = 0;
  const p = HOLLAND;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c ^= 1;
  return c;
}
// A height of zero or less means sea. Dry land below that is stored 100 km lower and the Caspian 200 km lower, so nothing mixes them up. The map has no depths for the Caspian, so it is at least 5 m deep.
// Mud flats and beaches that fall dry at low tide are stored 300 km lower, with their place between low and high tide.
const DRY = 1e5,
  LAKE = 2e5,
  FLAT = 3e5,
  isDry = (h: number) => h < -5e4 && h > -1.5e5,
  below = (h: number, x: number, y: number) => {
    const k = lowland(x, y);
    return !k ? null : k === 2 && h < -27.6 ? Math.min(-5, h + 28) - LAKE : Math.min(0, h) - DRY;
  };
/** The real height of dry land, or the depth of the water as a negative number. */
/** Where a mud flat lies between the lowest tide (0) and the highest (1), or -1 for all other places. */
export const tidal = (h: number) => (h < -2.5e5 ? (-FLAT - h) / 1000 : -1);
export const unpack = (h: number) => (h < -2.5e5 ? -0.5 : h > -5e4 ? h : isDry(h) ? h + DRY : h + LAKE);
/** Height for the shader, where zero or less means water. */
export const forShader = (h: number) => (isDry(h) ? 6 : unpack(h));

const cub = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
/** Bicubic elevation lookup; also returns local relief. */
function sampleDem(dem: Int16Array, x: number, y: number, z: number, out: DemSample) {
  out.used = true;
  const H = Math.round(Math.sqrt(dem.length / 2)),
    W = H * 2;
  const u = (Math.atan2(z, x) / (2 * Math.PI) + 0.5) * W - 0.5,
    v = Math.min(H - 1.001, Math.max(0, (0.5 - Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI) * H - 0.5));
  const i = Math.floor(u),
    j = Math.floor(v),
    fu = u - i,
    fv = v - j,
    row: number[] = [];
  let lo = 1e9,
    hi = -1e9;
  for (let k = -1; k < 3; k++) {
    const q = Math.min(H - 1, Math.max(0, j + k)) * W,
      g = (n: number) => dem[q + ((i + n + W) % W)];
    const b = g(0),
      c = g(1);
    lo = Math.min(lo, b, c);
    hi = Math.max(hi, b, c);
    row.push(cub(g(-1), b, c, g(2), fu));
  }
  out.relief = hi - lo;
  return cub(row[0], row[1], row[2], row[3], fv);
}

const hash = (x: number, y: number, z: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 974634777);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return (h ^ (h >>> 16)) >>> 0;
};
/** Impact craters at several sizes, scattered through 3D cells. */
function craters(X: number, Y: number, Z: number, sizes: number[], chance: number, minWave: number) {
  let sum = 0;
  for (let k = 0; k < sizes.length; k++) {
    const S = sizes[k];
    if (S * 0.25 < minWave) break;
    const px = X / S,
      py = Y / S,
      pz = Z / S,
      m = 0.54;
    for (let i = Math.floor(px - m); i <= Math.floor(px + m); i++)
      for (let j = Math.floor(py - m); j <= Math.floor(py + m); j++)
        for (let l = Math.floor(pz - m); l <= Math.floor(pz + m); l++) {
          const h = hash(i, j, l, k + 1);
          if ((h & 255) / 255 > chance) continue;
          const h2 = hash(l, i, j, k + 57),
            r = 0.12 + (((h >>> 8) & 255) / 255) * 0.27;
          const dx = px - i - (h2 & 1023) / 1023,
            dy = py - j - ((h2 >>> 10) & 1023) / 1023,
            dz = pz - l - ((h2 >>> 20) & 1023) / 1023;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / r;
          if (d < 1.35) {
            const dep = r * S * 0.22 * Math.min(1, (15000 / S) ** 0.62) * (0.4 + ((h >>> 16) & 255) / 400);
            sum += dep * (d < 1 ? Math.max(-0.8, d * d * 1.22 - 1) : 0.22 * (1 - (d - 1) / 0.35));
          }
        }
  }
  return sum;
}

export type Terrain = ReturnType<typeof makeTerrain>;
export function makeTerrain(def: TerrainDef, data?: TerrainData) {
  const n = makeNoise(def.seed),
    R = def.R,
    tmp = { relief: 0, used: false },
    live = { h: 0, relief: 0, px: 1, flat: -1, calm: 0 };
  /** Fractal detail between wavelengths `from` and `to` metres. */
  const detail = (
    X: number,
    Y: number,
    Z: number,
    from: number,
    to: number,
    amp: number,
    power: number,
    ridged: number,
  ) => {
    let s = 0;
    for (let L = from, i = 0; L > to && i < 18; L *= 0.47, i++) {
      let v = n.n3(X / L + i * 5.3, Y / L, Z / L - i * 3.1);
      if (ridged && L > 90) v = v * (1 - ridged) + (0.62 - 1.7 * Math.abs(v)) * ridged;
      s += v * amp * (L / from) ** power;
    }
    return s;
  };
  let dem = data?.dem;
  const map = () => {
    if (!dem) throw new Error(`${def.name} has no height map`);
    return dem;
  };
  let height: (x: number, y: number, z: number, w?: number) => number;
  let color: (h: number, slope: number, x: number, y: number, z: number) => number[] = () => [1, 1, 1];
  if (def.dem) {
    const earth = def.terrain === 'earth',
      mars = def.terrain === 'mars';
    height = (x, y, z, w = 5) => {
      if (earth && data?.tiles?.size) {
        const q = zoomOf(w);
        if (q) {
          const [lon, lat] = lonLatOf(x, y, z);
          if (sampleTiles(data.tiles, lon, lat, q, live)) {
            if (live.flat >= 0) return -FLAT - live.flat * 1000;
            if (live.h <= 0.3) {
              const q = below(live.h, lon, lat);
              if (q !== null) return q;
            }
            if (live.h <= 0.3) return Math.min(-1, live.h, sampleDem(map(), x, y, z, tmp));
            const steep = Math.min(1, live.relief / live.px);
            const wild = (0.5 + steep * live.px * 0.09) * smooth(0, 25, live.h) * (1 - live.calm); // no invented bumps under a railway
            return Math.max(
              0.35,
              wild < 0.01 ? live.h : live.h + detail(x * R, y * R, z * R, live.px * 2, w, wild, 1.05, steep * 0.6),
            );
          }
        }
      }
      const b = sampleDem(map(), x, y, z, tmp),
        X = x * R,
        Y = y * R,
        Z = z * R,
        rel = smooth(20, 1700, tmp.relief);
      if (earth) {
        if (b < 0) {
          const [lon, lat] = lonLatOf(x, y, z),
            q = below(b, lon, lat);
          if (q !== null) return q;
        }
        if (b < -300) return b;
        const coast = b > 0 ? 0.05 + 0.95 * smooth(0, 260, b) : 0.05;
        return b + 4 * smooth(-20, 6, b) + detail(X, Y, Z, 15000, w, (45 + 900 * rel) * coast, 1.02, rel);
      }
      if (def.terrain === 'venus') return b + detail(X, Y, Z, 18000, w, 35 + 420 * rel, 0.98, 0.2 + rel * 0.5); // its thick air stops small rocks, so there are no small craters
      if (def.terrain === 'mercury')
        return (
          b +
          detail(X, Y, Z, 7000, w, 25 + 180 * rel, 1.05, 0) +
          craters(X, Y, Z, [8000, 3000, 1100, 380, 120, 36], 0.8, w)
        );
      if (mars)
        return (
          b +
          detail(X, Y, Z, 9000, w, 25 + 420 * rel, 0.98, rel * 0.8) +
          craters(X, Y, Z, [9000, 2500, 700, 180], 0.35, w)
        );
      return (
        b +
        detail(X, Y, Z, 5000, w, 22 + 160 * rel, 1.05, 0) +
        craters(X, Y, Z, [9000, 3200, 1100, 380, 120, 36], 0.8, w)
      );
    };
  } else {
    // The shape of the ground is invented: soft hills and craters of every size that fits on this world.
    const tall = Math.min(2600, R * 0.012),
      S: number[] = [];
    for (let s = Math.min(420000, R * 0.45); s > 24 && S.length < 9; s *= 0.32) S.push(s);
    height = (x, y, z, w = 5) => {
      const X = x * R,
        Y = y * R,
        Z = z * R;
      return (
        n.fbm(x, y, z, 2, 4) * tall +
        detail(X, Y, Z, Math.min(60000, R * 0.12), w, tall * 0.16, 0.95, 0) +
        craters(X, Y, Z, S, 0.72, w)
      );
    };
    if (!def.map) {
      const c = [1, 3, 5].map((i) => (parseInt(def.rock.slice(i, i + 2), 16) / 255) ** 2.2 * 1.3);
      color = (_h, _s, x, y, z) => {
        const k = 0.85 + 0.3 * n.n3(x * 7, y * 7, z * 7);
        return c.map((v) => v * k);
      };
    }
  }
  const wet = !!def.liquid;
  const lim = (h: number) => (!wet || h >= 0 ? h : h < -2.5e5 ? 0 : isDry(h) ? h + DRY : h < -5e4 ? -28 : 0),
    sea = (h: number) => h <= 0 && !isDry(h);

  /** Which scenery grows at a point: list of [kind, chance]. */
  const flora = ((): ((x: number, y: number, z: number, h: number) => Flora) => {
    if (def.terrain === 'earth') {
      const c = data?.color,
        cities = data?.cities ?? [];
      let last: number | null = null,
        town = 0;
      if (!c) throw new Error('The Earth has no colour map');
      return (x, y, z, h) => {
        // How built-up this spot is, worked out once per few hundred metres.
        const cell = Math.round(x * 20000) * 7 + Math.round(y * 20000) * 131 + Math.round(z * 20000) * 4099;
        if (cell !== last) {
          last = cell;
          town = 0;
          for (const q of cities) {
            const d = Math.hypot(x - q[0], y - q[1], z - q[2]) * 6371,
              r = q[3];
            if (d < r) town = Math.max(town, 1 - d / r);
          }
        }
        // The tree line as in the real world: about 4,000 m in the tropics, 2,400 m in the Alps, sea level at 72 degrees north, and lower in the south, where the last trees stand at Cape Horn.
        const lat = Math.abs(Math.asin(y)) * 57.3,
          line = y < 0 ? (lat > 56 ? 0 : Math.min(4000, (62 - lat) * 75)) : Math.min(4000, (72.5 - lat) * 95);
        if (town > 0.02 && h > 1)
          return [
            ['tower', Math.max(0, town - 0.55) * 0.35],
            ['house', 0.1 + town * 0.35],
            ['round', h > line ? 0 : 0.06],
          ];
        const i = Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * 1023),
          j = Math.floor((0.5 - Math.asin(y) / Math.PI) * 511),
          k = (j * 1024 + i) * 3;
        const g = c[k + 1] / (c[k] + 1),
          bright = c[k] + c[k + 1] + c[k + 2];
        if (h < 6 || bright > 520 || h > line) return [['rock', 0.05]];
        const wood = smooth(-0.35, 0.35, n.n3((x * R) / 700, (y * R) / 700, (z * R) / 700)) * smooth(0.98, 1.12, g);
        if (g < 0.94 && lat < 38)
          return [
            ['cactus', 0.04],
            ['rock', 0.05],
          ];
        return lat > 48 || h > 1300
          ? [
              ['pine', wood],
              ['rock', 0.03],
            ]
          : [
              ['round', wood * 0.65],
              ['pine', wood * 0.2],
              ['rock', 0.02],
            ];
      };
    }
    return () => [['rock', def.terrain === 'venus' ? 0.12 : 0.09]];
  })();

  const maxLevel = Math.max(1, Math.round(Math.log2((R * Math.PI) / 2 / GRID / 2.4)));
  const propLevel = R < 2000 ? 99 : Math.round(Math.log2((R * Math.PI) / 2 / 620));

  /** Exact radius and normal of the finest rendered triangle under a unit direction. */
  const N = GRID * 2 ** maxLevel,
    tide = { now: 0, low: 0, high: 0 }; // metres above the middle sea level; only the page knows them, the workers build for a flat sea
  const ground = (x: number, y: number, z: number): { r: number; n: Triple; liquid: boolean } => {
    const d = [x, y, z];
    let f = 0,
      best = -9;
    for (let i = 0; i < 6; i++) {
      const q = FACES[i][0],
        v = q[0] * x + q[1] * y + q[2] * z;
      if (v > best) {
        best = v;
        f = i;
      }
    }
    const [, r, t] = FACES[f],
      u = (r[0] * x + r[1] * y + r[2] * z) / best,
      v = (t[0] * x + t[1] * y + t[2] * z) / best;
    const cell = (q: number) => Math.min(N - 1, Math.max(0, Math.floor((((Math.atan(q) * 4) / Math.PI + 1) / 2) * N))),
      edge = (i: number) => Math.tan((((i / N) * 2 - 1) * Math.PI) / 4);
    const i = cell(u),
      j = cell(v),
      fu = (u - edge(i)) / (edge(i + 1) - edge(i)),
      fv = (v - edge(j)) / (edge(j + 1) - edge(j));
    let under = wet;
    const at = (a: number, b: number) => {
      const q = faceDir(f, (a / N) * 2 - 1, (b / N) * 2 - 1),
        h = height(q[0], q[1], q[2]);
      let y = lim(h);
      if (wet) {
        if (!sea(h)) under = false;
        else {
          const k = tidal(h),
            top = k < 0 ? -1e9 : tide.low + (tide.high - tide.low) * k;
          if (top > tide.now) under = false;
          y += Math.max(tide.now, top);
        }
      }
      const s = R + y;
      return [q[0] * s, q[1] * s, q[2] * s, h];
    };
    const A = at(i, j),
      B = at(i + 1, j + 1),
      P = fu >= fv ? at(i + 1, j) : at(i, j + 1);
    const e = [P[0] - A[0], P[1] - A[1], P[2] - A[2]],
      g = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    let nx = e[1] * g[2] - e[2] * g[1],
      ny = e[2] * g[0] - e[0] * g[2],
      nz = e[0] * g[1] - e[1] * g[0];
    const l = 1 / Math.hypot(nx, ny, nz);
    nx *= l;
    ny *= l;
    nz *= l;
    let dn = nx * d[0] + ny * d[1] + nz * d[2];
    if (dn < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      dn = -dn;
    }
    // Offset from vertex A keeps full precision at planetary radii.
    const ra = Math.hypot(A[0], A[1], A[2]),
      off = (nx * (A[0] - d[0] * ra) + ny * (A[1] - d[1] * ra) + nz * (A[2] - d[2] * ra)) / dn;
    return { r: ra + off, n: [nx, ny, nz], liquid: under };
  };
  /** Did the map of the whole world shape anything since the last time? */
  const usedDem = () => {
    const u = !!tmp.used;
    tmp.used = false;
    return u;
  };
  return {
    usedDem,
    maps: 0,
    setDem(d: Int16Array) {
      dem = d;
      this.maps++;
    },
    tide,
    height,
    color,
    lim,
    ground,
    flora,
    maxLevel,
    propLevel,
  };
}
