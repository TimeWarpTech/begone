// Where the Sun, Moon and planets really are, seen from the turning Earth.
// The game's axes turn with the world you are at, so that its ground stands still: x points to its longitude 0, z to 90° east, y to its north pole.
import { moonAt, sunward, toEcliptic, toEquator } from '../world/orbits.js';
import { axesOf, into, outOf } from '../world/spin.js';
const R = Math.PI / 180, LATE = 69.2 / 86400; // the planets follow an even clock, which is this many days ahead of ours
const daysAt = (t) => (t - Date.UTC(2000, 0, 1, 12)) / 86400000;
/** The same two for any moment. */
export const jdAt = (t) => daysAt(t) + 2451545 + LATE, spinAt = (t) => { const d = daysAt(t); return ((280.4606184 + 0.98561228809 * d + 360 * (d % 1)) % 360) * R; };
export const clock = {
  t: Date.now(), rate: 1,
  /** Days since noon on 1 January 2000 (UTC). */
  get days() { return daysAt(this.t); },
  /** The same moment as a Julian day of the even clock. */
  get jd() { return this.days + 2451545 + LATE; },
  /** Earth's rotation angle in radians, counted among the stars of the year 2000. */
  get spin() { return spinAt(this.t); },
};
/** The world whose axes the game uses, and those axes among the stars. */
export const turning = { def: { name: 'Earth' }, axes: null, n: 0 };
export function turnFrame(def = turning.def) { turning.def = def; turning.axes = axesOf(def, clock.jd, clock.spin); turning.n++; return turning.axes; }
turnFrame();
/** Ecliptic coordinates to the game's axes. */
export const toGame = (v) => into(turning.axes, toEquator(v));
/** And back: from the game's axes to the ecliptic. */
export const fromGame = (x, y, z) => toEcliptic(outOf(turning.axes, [x, y, z]));
/** Direction fixed among the stars to the game's axes. Star directions have the pole in the middle. */
export const fromStars = ([x, y, z]) => into(turning.axes, [x, z, y]);
export const planetPos = (name) => toGame(sunward(name, clock.jd));
export const moonOffset = (name = 'Moon') => toGame(moonAt(name, clock.jd));
/** The direction from the Earth to the Sun, always in the Earth's own axes. */
export function earthSun() { const p = into(axesOf({ name: 'Earth' }, 0, clock.spin), toEquator(sunward('Earth', clock.jd))), l = -Math.hypot(...p); return { x: p[0] / l, y: p[1] / l, z: p[2] / l }; }
/** Local solar time in hours at a longitude, given the direction to the Sun. */
export const solarHour = (lon, sun) => (((lon - Math.atan2(sun.z, sun.x) / R) / 15 + 12) % 24 + 24) % 24;
