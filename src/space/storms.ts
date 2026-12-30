// The weather of the other planets: jet streams, the great spots, the storms at the poles, dust on Mars. Pure module, no Babylon.
// Latitudes are counted from the centre of the planet, as in the pictures. Winds are m/s, + = towards the east, seen from the turning planet.
import { clamp, smooth } from '#core/math.ts';
import type { Triple } from '#core/types.ts';
import { lot } from './random.ts';
import type { PaintedSpot, TitanStorm } from './types.ts';

const RAD = Math.PI / 180;
/** From the latitude in papers about Jupiter (by the slope of the surface) to the one from the centre. `flat` = equator radius / pole radius. */
export const centric = (lat: number, flat: number) => Math.atan(Math.tan(lat * RAD) / flat ** 2) / RAD;
export const FLAT: Record<string, number> = {
    Jupiter: 71492 / 66854,
    Saturn: 60268 / 54364,
    Uranus: 25559 / 24973,
    Neptune: 24764 / 24341,
  },
  WIDE: Record<string, number> = { Jupiter: 71492e3, Saturn: 60268e3, Uranus: 25559e3, Neptune: 24764e3 };

// Jupiter: mean of four sets of measurements (British Astronomical Association). Saturn: Cassini (arXiv 1609.09626); its middle latitudes are only joined by a line here. Uranus and Neptune: Voyager 2 and Hubble.
const J: [lat: number, wind: number][] = [
  [68, 31],
  [56, 21],
  [47, 21],
  [43, 22],
  [39, -18],
  [35, 37],
  [31, -27],
  [23.7, 149],
  [17, -22],
  [7.2, 109],
  [0, 76],
  [-7.2, 140],
  [-19.5, -59],
  [-26.5, 49],
  [-32, -16],
  [-36, 38],
  [-43, 43],
  [-53, 41],
  [-61, 25],
  [-67, 29],
];
export const JETS: Record<string, [lat: number, wind: number][]> = {
  Jupiter: [[90, 0], ...J.map(([a, v]): [number, number] => [centric(a, FLAT.Jupiter), v]), [-90, 0]],
  Saturn: [
    [90, 0],
    [88.3, 136],
    [84, 20],
    [75.5, 104],
    [70, 10],
    [35, 20],
    [0, 380],
    [-35, 20],
    [-64, 10],
    [-70, 87],
    [-78, 10],
    [-87.5, 174],
    [-90, 0],
  ],
  Uranus: [
    [90, 0],
    [55, -260],
    [0, 50],
    [-55, -260],
    [-90, 0],
  ],
  Neptune: [
    [90, 0],
    [74, 300],
    [50, 0],
    [0, -380],
    [-50, 0],
    [-74, 300],
    [-90, 0],
  ],
};
/** Wind at a latitude (degrees). */
export function jetAt(name: string, lat: number) {
  const t = JETS[name];
  if (!t) return 0;
  let i = 0;
  while (i < t.length - 2 && lat < t[i + 1][0]) i++;
  const [a, u] = t[i],
    [b, v] = t[i + 1];
  return u + (v - u) * clamp((lat - a) / (b - a), 0, 1);
}
/** How far the clouds go round in a day, in degrees. Held back near the poles, where a circle is short. */
export const driftAt = (name: string, lat: number) =>
  clamp(
    ((jetAt(name, lat) * 86400) / (2 * Math.PI * WIDE[name] * Math.max(0.05, Math.cos(lat * RAD)))) * 360,
    -90,
    90,
  ) || 0;
/** The drift as a picture, 256 latitudes from south to north, 16 bits in red and green, 0.5 = still. */
export function driftPicture(name: string) {
  const a = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = Math.round((JETS[name] ? driftAt(name, ((i + 0.5) / 256) * 180 - 90) / 200 + 0.5 : 0.5) * 65280);
    a.set([v >> 8, v & 255, 0, 255], i * 4);
  }
  return a;
}
export const driftOf = (r: number, g: number) => ((r * 256 + g) / 65280 - 0.5) * 200;

/** Moving a picture for ever without smearing it: two copies that start again in turn. Gives how many days each has moved, and how much of the second one to show. */
export function phase(days: number, T: number): Triple {
  const f = (x: number) => x - Math.floor(x),
    a = f(days / T),
    b = f(days / T + 0.5);
  return [(a - 0.5) * T, (b - 0.5) * T, Math.abs(2 * a - 1)];
}

// The painted spots: longitude, latitude, half width and half height in degrees. turn: days for one turn, + = anticlockwise. until: gone since this moment.
export const SPOTS: Record<string, PaintedSpot> = {
  Jupiter: { lon: -47, lat: -20.5, w: 8.5, h: 5.5, turn: 5 }, // the Great Red Spot, 16,500 km wide
  Neptune: { lon: 20, lat: -16, w: 24, h: 12, until: Date.UTC(1994, 5, 1) }, // the Great Dark Spot of 1989. Hubble found it gone in 1994
};
// The Great White Spots of Saturn: day it broke out, latitude, how long its head lived (days). The dates before 1990 are good to some weeks.
// 2010 is measured best (Sayanagi and others 2013, Cassini): 33 degrees north, 2.79 degrees a day to the west, 10,000 km from north to south, dead soon after 14 June 2011.
const DAY = 86400000;
export const WHITE: [from: number, lat: number, life: number][] = [
  [Date.UTC(1876, 11, 7), 5, 40],
  [Date.UTC(1903, 5, 15), 36, 90],
  [Date.UTC(1933, 7, 3), 5, 50],
  [Date.UTC(1960, 2, 31), 58, 60],
  [Date.UTC(1990, 8, 24), 5, 55],
  [Date.UTC(2010, 11, 5), 33, 191],
];
/** The great white storm at a moment, or null: longitude and latitude of its head, how strong head and tail are, how far the tail reaches to the east and how far off its blue vortex is (degrees). `now`: one like 2010, seven weeks old. */
export function whiteStorm(t: number, now = false) {
  const s: (typeof WHITE)[number] | undefined = now
    ? [t - 48 * DAY, 33, 1e9]
    : WHITE.find(([from, , life]) => t >= from && t < from + (life + 150) * DAY);
  if (!s) return null;
  const [from, lat, life] = s,
    d = (t - from) / DAY,
    drift = lat === 33 ? -2.79 : lat < 20 ? driftAt('Saturn', lat) : 0,
    moved = now ? (t / DAY) * drift : d * drift,
    lon = ((((117 + moved) % 360) + 540) % 360) - 180,
    slow = lat === 33 ? 55 : 30; // days until the tail has gone round the planet
  return {
    lon,
    lat,
    head: smooth(0, 12, d) * (1 - smooth(life, life + 25, d)),
    tail: smooth(3, 25, d) * (1 - smooth(life, life + 150, d)),
    reach: Math.min(360, (d / slow) * 360),
    vortex: lat === 33 ? clamp(1.94 * (d - 16.5), 0, 358) : 0,
  };
}
/** All that the picture of a giant needs for a moment: t in ms, days since 2000. white: show the white storm of Saturn whatever the date. */
export function stormsAt(name: string, t: number, days: number, white = false) {
  const s = SPOTS[name],
    mode = !s ? 0 : s.turn ? 1 : s.until !== undefined && t > s.until ? 2 : 0;
  return {
    spot: (s ? [s.lon * RAD, s.lat * RAD, s.w * RAD, s.h * RAD] : [0, 0, 1, 1]) as [number, number, number, number],
    mode,
    spin: s?.turn ? (2 * Math.PI) / s.turn : 0,
    slow: phase(days, 1),
    quick: phase(days, 0.5),
    pole: name === 'Saturn' ? 1 : name === 'Jupiter' ? 2 : 0,
    whirl: ((days / 0.75) % 1) * 2 * Math.PI,
    bolts: name === 'Jupiter' ? 1 : name === 'Saturn' ? 0.12 : 0,
    white: name === 'Saturn' ? whiteStorm(t, white) : null,
  };
}
/** The clouds of Venus go round towards the west once in about four days: how far they are now (radians). */
export const venusTurn = (days: number) => ((days / 4) % 1) * 2 * Math.PI;

// ---------- Mars ----------
/** The season on Mars in degrees: 0 = spring in the north, 270 = summer in the south (Allison and McEwen 2000, main terms). */
export function marsLs(jd: number) {
  const t = jd - 2451545,
    M = (19.3871 + 0.52402073 * t) * RAD;
  return (
    (((270.3871 + 0.524038496 * t + 10.691 * Math.sin(M) + 0.623 * Math.sin(2 * M) + 0.05 * Math.sin(3 * M)) % 360) +
      360) %
    360
  );
}
/** Years on Mars, counted from April 1955 as scientists do. */
export const marsYear = (jd: number) => Math.floor((jd - 2435208.456) / 686.9726) + 1;
// Years that really had a storm round the whole planet, and the season it began. Later years are drawn by lot: about one in three.
const GLOBAL: Record<number, number> = { 25: 185, 28: 262, 34: 185 },
  KNOWN = 37;
export const globalStorm = (year: number) =>
  GLOBAL[year] ?? (year > KNOWN && lot(year, 1) < 1 / 3 ? 185 + lot(year, 2) * 80 : null);
const swell = (ls: number, from: number, up: number, down: number) =>
  ls < from ? 0 : ls < from + up ? smooth(from, from + up, ls) : Math.exp(-(ls - from - up) / down);
/** How much light the dust takes on its way straight down (optical depth): 0.4 on a clear day, over 10 in the storm that ended the rover Opportunity. */
export function dustTau(ls: number, lat: number, lon: number, year: number, now = false) {
  let tau = 0.4 + 0.25 * smooth(140, 220, ls) * (1 - smooth(330, 360, ls));
  if (now) return 8;
  const g = globalStorm(year);
  if (g !== null) tau += (5 + 4 * lot(year, 3)) * swell(ls, g, 12, 28);
  for (const [i, from, to] of [
    [0, 205, 240],
    [1, 245, 285],
    [2, 305, 335],
  ]) {
    // the three storms that come in most years
    const at = from + lot(year, 10 + i) * (to - from) * 0.6,
      k = swell(ls, at, 5, 7);
    if (k < 0.01) continue;
    const la = -45 + lot(year, 20 + i) * 70,
      lo = lot(year, 30 + i) * 360,
      c =
        Math.sin(la * RAD) * Math.sin(lat * RAD) +
        Math.cos(la * RAD) * Math.cos(lat * RAD) * Math.cos((lon - lo) * RAD);
    tau += 3 * k * smooth(35, 12, Math.acos(clamp(c, -1, 1)) / RAD);
  }
  return Math.min(tau, 11);
}
/** Wind near the ground on Mars: some 6 m/s, up to 27 m/s in a great storm. */
export const marsWind = (tau: number) => 6 + 21 * smooth(1, 8, tau);

// ---------- Titan ----------
const YEAR = 10759.22,
  WET = Date.UTC(2010, 8, 27); // days in a year of Saturn; the day Cassini saw the great storm at the equator, a year after spring began in the north
/** The latitude where the methane clouds stand: over the pole that has summer, and at the equator soon after spring and autumn begin. Seen in the south in 2004, at the equator in 2010 and in the north in 2022 and 2023. */
export const titanBelt = (t: number) => 70 * Math.sin(((t - WET) / DAY / YEAR) * 2 * Math.PI);
/** The storm of a time slot, if there is one. They are rare: one in some weeks somewhere on the moon, up to 1,200 km wide. When and where is drawn by lot, except for the one of 2010. */
const SLOT = 24;
export function titanStorm(n: number): TitanStorm | null {
  const at = WET + n * SLOT * DAY;
  if (!n) return { from: at, days: 12, lat: -5, lon: 105, wide: 600 };
  if (lot(n, 41) > 0.45) return null;
  return {
    from: at + lot(n, 42) * 10 * DAY,
    days: 4 + lot(n, 43) * 8,
    lat: clamp(titanBelt(at) + (lot(n, 44) - 0.5) * 30, -88, 88),
    lon: lot(n, 45) * 360 - 180,
    wide: 250 + lot(n, 46) * 350,
  };
}
/** The storm cloud over Titan at a moment, or null: its place, half its width in km, how grown it is (0 to 1), whether it has the shape of an arrow, as storms near the equator do, and a number that gives each its own look. */
export function titanCloud(t: number) {
  const n = Math.floor((t - WET) / DAY / SLOT),
    s = titanStorm(n),
    d = s ? (t - s.from) / DAY : 0;
  if (!s || d < 0 || d > s.days) return null;
  return {
    lat: s.lat,
    lon: s.lon,
    wide: s.wide,
    k: smooth(0, 0.7, d) * (1 - smooth(s.days - 0.7, s.days, d)),
    arrow: Math.abs(s.lat) < 15 ? 1 : 0,
    look: lot(n, 47) * 50,
  };
}
/** How hard it rains methane at a place on Titan, 0 to 1, and how wet the ground still is: puddles last for weeks. */
export function titanRain(t: number, lat: number, lon: number, now = false) {
  if (now) return { rain: 1, wet: 1 };
  let rain = 0,
    wet = 0;
  const n = Math.floor((t - WET) / DAY / SLOT);
  for (let i = n - 2; i <= n; i++) {
    const s = titanStorm(i),
      d = s ? (t - s.from) / DAY : 0;
    if (!s || d < 0) continue;
    const c =
        Math.sin(s.lat * RAD) * Math.sin(lat * RAD) +
        Math.cos(s.lat * RAD) * Math.cos(lat * RAD) * Math.cos((lon - s.lon) * RAD),
      near = smooth(s.wide, s.wide * 0.6, 2575 * Math.acos(clamp(c, -1, 1)));
    rain = Math.max(rain, near * smooth(0, 0.5, d) * (1 - smooth(s.days - 0.5, s.days, d)));
    wet = Math.max(wet, near * smooth(0, 1, d) * (1 - smooth(s.days, s.days + 35, d)));
  }
  return { rain, wet };
}
/** Fall speed of the largest drops, m/s: 9.5 mm of methane in air four times as dense as ours, pulled down by a seventh of our weight. */
export const TITAN_FALL = 1.6;
/** Wind near the ground on Titan: still air on most days, some m/s below a storm. */
export const titanWind = (rain: number) => 0.5 + 4.5 * rain;
