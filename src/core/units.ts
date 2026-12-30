// How speeds, distances and warmth are written. The game always counts in metres, seconds and degrees Celsius; only the text changes.
import { AU, C } from '../world/bodies.js';

/** A unit of speed: how many of it are one metre per second, and its name. */
type Unit = [factor: number, name: string];

/** What the player chose. `space` is for the long ways between planets. */
export const units = { speed: 'auto', dist: 'km', space: 'au', temp: 'c' };
const SPEED: Record<string, Unit> = {
    ms: [1, 'm/s'],
    kmh: [3.6, 'km/h'],
    mph: [2.2369363, 'mph'],
    kn: [1.9438445, 'knots'],
  },
  MILE = 1609.344,
  FOOT = 0.3048,
  NMI = 1852,
  forms: Record<number, Intl.NumberFormat> = {},
  formFor = (d: number) => {
    forms[d] ??= new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
    return forms[d];
  },
  num = (v: number, d = 0) => formFor(d).format(Math.round(v * 10 ** d) / 10 ** d || 0);
const LY = 9.4607304725808e15,
  big = (x: number) =>
    x < 1e6
      ? num(x, x < 100 ? 2 : 0)
      : x < 1e9
        ? `${num(x / 1e6, x < 1e8 ? 2 : 0)} million`
        : `${num(x / 1e9, 2)} billion`;
export function fmt(m: number): string {
  if (m >= 0.05 * LY) return `${big(m / LY)} ly`; // between the stars every other unit is too small
  if (units.space === 'light' && m >= 1e9) {
    const s = m / C;
    return s < 60
      ? `${num(s, 1)} light seconds`
      : s < 3600
        ? `${num(s / 60, 1)} light minutes`
        : `${num(s / 3600, 1)} light hours`;
  }
  if (units.space === 'au' && m >= 0.1 * AU) return `${(m / AU).toFixed(2)} AU`;
  const [unit, name] = units.dist === 'mi' ? [MILE, 'mi'] : units.dist === 'nmi' ? [NMI, 'nmi'] : [1000, 'km'],
    small = units.dist === 'mi' ? 1000 * FOOT : unit;
  if (m < small) return tall(m);
  const v = m / unit;
  return v < 100 ? `${num(v, 1)} ${name}` : v < 1e6 ? `${num(v)} ${name}` : `${num(v / 1e6, 1)} million ${name}`;
}
/** Heights and depths: always metres or feet. */
export const tall = (m: number, d = 0) => (units.dist === 'mi' ? `${num(m / FOOT, d)} ft` : `${num(m, d)} m`);
/** `auto` is what is used when the player made no choice: cars show km/h, the ship m/s. */
export const speedUnit = (auto = 'ms') => SPEED[units.speed] ?? SPEED[auto];
export function fmtV(v: number, d = 0): string {
  if (v >= 0.1 * LY) return `${big(v / LY)} ly/s`;
  if (v >= 0.1 * C) return `${v < 10 * C ? (v / C).toFixed(2) : num(v / C)} × light speed`;
  if (units.speed === 'auto' && v >= 1000) return `${v < 1e5 ? num(v / 1000, 1) : num(v / 1000)} km/s`;
  const [k, name] = speedUnit(),
    x = v * k;
  return x < 1e6 ? `${num(x, d)} ${name}` : `${num(x / 1e6, 1)} million ${name}`;
}
export const degC = (k: number) =>
  units.temp === 'k'
    ? `${num(k)} K`
    : units.temp === 'f'
      ? `${num((k - 273.15) * 1.8 + 32)} °F`
      : `${num(k - 273.15)} °C`;
/** Changes the units inside a written sentence, rounded about as much as it was. */
export const words = <T>(t: T) =>
  typeof t !== 'string'
    ? t
    : t.replace(
        /(-?[\d,]*\.?\d+)( million)? (km\/h|km|m|°C)(?![\w/²])/g,
        (all: string, n: string, big: string | undefined, u: string) => {
          const v = parseFloat(n.replaceAll(',', '')),
            as = (x: number, name: string) =>
              `${Number(x.toPrecision(Math.max(2, n.replace(/[-,.]/g, '').replace(/0+$/, '').length))).toLocaleString('en')}${big ?? ''} ${name}`;
          if (u === '°C')
            return units.temp === 'c'
              ? all
              : units.temp === 'k'
                ? as(v + (big ? 0 : 273.15), 'K')
                : as(v * 1.8 + (big ? 0 : 32), '°F');
          if (u === 'km/h')
            return units.speed === 'auto' || units.speed === 'kmh'
              ? all
              : as((v / 3.6) * SPEED[units.speed][0], SPEED[units.speed][1]);
          if (u === 'km')
            return units.dist === 'mi'
              ? as((v * 1000) / MILE, 'mi')
              : units.dist === 'nmi'
                ? as((v * 1000) / NMI, 'nmi')
                : all;
          return units.dist === 'mi' ? as(v / FOOT, 'ft') : all;
        },
      );
/** The marks of the ship's speedometer and where the needle stands, from walking pace to light speed. */
export function shipDial(v: number): [needle: number, marks: string[]] {
  const k = speedUnit()[0],
    at = [0, 2, 4, 6, 8, Math.log10(C * k)],
    x = Math.log10(Math.max(1, v * k));
  let i = 1;
  while (i < at.length - 1 && x > at[i]) i++;
  return [(i - 1 + (x - at[i - 1]) / (at[i] - at[i - 1])) / (at.length - 1), ['0', '100', '10k', '1M', '100M', 'c']];
}
