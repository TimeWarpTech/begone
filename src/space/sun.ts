// The weather of the Sun: how it turns, its cycle of eleven years, groups of spots, prominences and flares. Pure module, no Babylon.
// Angles in degrees, sizes in radii of the Sun. The number, the place and the size of the spots follow the real cycle; each single one is drawn by lot.
import { clamp, smooth } from '#core/math.ts';
import { toTriple } from '#core/triple.ts';
import type { Triple } from '#core/types.ts';
import { lot } from './random.ts';
import type { SpotGroup, SunPatch } from './types.ts';

const RAD = Math.PI / 180;
/** How far the surface turns in a day, among the stars: faster at the equator than near the poles. */
export const sunTurn = (lat: number) => {
  const s = Math.sin(lat * RAD) ** 2;
  return 14.713 - 2.396 * s - 1.787 * s * s;
};
/** The turn of the longitudes on maps of the Sun. */
export const MAP_TURN = 14.1844;
const YEAR = 365.25,
  year = (y: number, m: number) => (Date.UTC(y, m - 1, 15) - Date.UTC(2000, 0, 1, 12)) / 86400000;
// Quietest and busiest month of each cycle, in days since 2000. Others are taken to last 11 years, with the peak after 4.6.
const CYCLES: [first: number, last: number][] = [
  [year(1996, 8), year(2001, 11)],
  [year(2008, 12), year(2014, 4)],
  [year(2019, 12), year(2024, 10)],
];
/** The cycle at a day: 0 = quiet, 1 = as busy as it gets, and the months since it began. */
export function cycleAt(d: number) {
  const [first] = CYCLES[0],
    [last] = CYCLES[CYCLES.length - 1],
    P = 11 * YEAR;
  let from: number, top: number, to: number;
  if (d < first) {
    const n = Math.ceil((first - d) / P);
    from = first - n * P;
    top = from + 4.6 * YEAR;
    to = from + P;
  } else if (d >= last + P) {
    const n = Math.floor((d - last) / P);
    from = last + n * P;
    top = from + 4.6 * YEAR;
    to = from + P;
  } else {
    // The last cycle that had begun by then.
    let i = CYCLES.length - 1;
    while (d < CYCLES[i][0]) i--;
    [from, top] = CYCLES[i];
    to = CYCLES[i + 1]?.[0] ?? from + P;
  }
  return { active: d < top ? smooth(from, top, d) : 1 - smooth(top, to, d), months: ((d - from) / YEAR) * 12 };
}
/** The middle of the belts where spots appear: 28 degrees when a cycle begins, near the equator at its end. */
export const beltAt = (months: number) => 28 * Math.exp(-months / 90);
const EVERY = 1.5,
  MOST = 8; // days between two new groups in a busy time; groups drawn at once
/** The groups of spots on a day, the largest first: { lat, lon, size, tilt, n }. */
export function spotsAt(d: number) {
  const out: SpotGroup[] = [];
  for (let n = Math.floor(d / EVERY), end = n - 30; n > end; n--) {
    const born = n * EVERY,
      c = cycleAt(born);
    if (lot(n, 1) > 0.04 + 0.96 * c.active) continue;
    const big = lot(n, 2) ** 2,
      life = 5 + 35 * big,
      age = d - born;
    if (age > life) continue;
    const lat = clamp(beltAt(c.months) + (lot(n, 3) - 0.5) * 14, 3, 40) * (lot(n, 4) < 0.5 ? -1 : 1),
      size = (0.007 + 0.022 * big) * smooth(-0.3, life * 0.25, age) * (1 - smooth(life * 0.45, life, age));
    if (size > 0.002)
      out.push({ lat, lon: (lot(n, 5) * 360 + (sunTurn(lat) - MAP_TURN) * age) % 360, size, tilt: 0.27 * lat, n });
  }
  return out.sort((a, b) => b.size - a.size).slice(0, MOST);
}
/** Four prominences: arches of cooler gas, held up by magnetism for weeks. Mostly between 30 and 60 degrees. */
export function archesAt(d: number): SunPatch[] {
  return [0, 1, 2, 3].map((i) => {
    const L = 26 + i * 5,
      n = Math.floor(d / L),
      age = d - n * L,
      k = n * 4 + i,
      lat = (28 + 30 * lot(k, 11)) * (i % 2 ? -1 : 1);
    return {
      lat,
      lon: (lot(k, 12) * 360 + i * 90 + (sunTurn(lat) - MAP_TURN) * age) % 360,
      size: (0.05 + 0.06 * lot(k, 13) ** 2) * smooth(0, 3, age) * (1 - smooth(L - 2, L, age)),
      tilt: (lot(k, 14) - 0.5) * 100,
    };
  });
}
/** A direction, and the way along a group in it (towards the west, the way the Sun turns, and `tilt` degrees towards the equator). x = longitude 0, y = north pole, z = 90 degrees east. */
export function placeOf({ lat, lon, tilt }: Omit<SunPatch, 'size'>): { n: Triple; a: Triple } {
  const a = lat * RAD,
    o = lon * RAD,
    t = tilt * RAD,
    n: Triple = [Math.cos(a) * Math.cos(o), Math.sin(a), Math.cos(a) * Math.sin(o)],
    east = [-Math.sin(o), 0, Math.cos(o)],
    north = [-Math.sin(a) * Math.cos(o), Math.cos(a), -Math.sin(a) * Math.sin(o)];
  return { n, a: toTriple(east.map((v, i) => v * Math.cos(t) - north[i] * Math.sin(t))) };
}
/** Flares, shown faster than in real life like all movement on the Sun: which of the groups flares, and how bright. More often in a busy time. */
export function flareAt(seconds: number, active: number, groups: number) {
  const n = Math.floor(seconds / 40),
    s = seconds - n * 40;
  if (!groups || lot(n, 21) > 0.1 + 0.8 * active) return { at: -1, k: 0 };
  return {
    at: Math.floor(lot(n, 22) * Math.min(groups, 4)),
    k: (0.4 + 0.6 * lot(n, 23)) * smooth(0, 3, s) * (s < 3 ? 1 : Math.exp(-(s - 3) / 9)),
  };
}
