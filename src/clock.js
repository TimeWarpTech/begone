// Where the Sun, Moon and planets really are, seen from the turning Earth.
// The game's axes are fixed to the Earth: x points to longitude 0, z to 90° east, y to the north pole.
import { moonAt, sunward, toEcliptic, toEquator } from './orbits.js';
const R = Math.PI / 180, LATE = 69.2 / 86400; // the planets follow an even clock, which is this many days ahead of ours
export const clock = {
  t: Date.now(), rate: 1,
  /** Days since noon on 1 January 2000 (UTC). */
  get days() { return (this.t - Date.UTC(2000, 0, 1, 12)) / 86400000; },
  /** The same moment as a Julian day of the even clock. */
  get jd() { return this.days + 2451545 + LATE; },
  /** Earth's rotation angle in radians, counted among the stars of the year 2000. */
  get spin() { const d = this.days; return ((280.4606184 + 0.98561228809 * d + 360 * (d % 1)) % 360) * R; },
};
/** Ecliptic coordinates to the game's Earth-fixed axes. */
export function toGame(v, g = clock.spin) { const [x, y, z] = toEquator(v), c = Math.cos(g), s = Math.sin(g); return [x * c + y * s, z, y * c - x * s]; }
/** And back: from the game's axes to the ecliptic. */
export const fromGame = (x, y, z, g = clock.spin) => toEcliptic([x * Math.cos(g) - z * Math.sin(g), x * Math.sin(g) + z * Math.cos(g), y]);
/** Direction fixed among the stars to the game's axes. */
export const fromStars = ([x, y, z], g) => [x * Math.cos(g) + z * Math.sin(g), y, -x * Math.sin(g) + z * Math.cos(g)];
export const planetPos = (name) => toGame(sunward(name, clock.jd));
export const moonOffset = (name = 'Moon') => toGame(moonAt(name, clock.jd));
/** Local solar time in hours at a longitude, given the direction to the Sun. */
export const solarHour = (lon, sun) => (((lon - Math.atan2(sun.z, sun.x) / R) / 15 + 12) % 24 + 24) % 24;
