// Where the Sun, Moon and planets really are, seen from the turning Earth.
// The game's axes are fixed to the Earth: x points to longitude 0, z to 90° east, y to the north pole.
import { AU } from './bodies.js';
const R = Math.PI / 180, EPS = 23.4393 * R;
// a (AU), eccentricity, longitude of perihelion, mean longitude at J2000, degrees per day
const ORBITS = {
  Mercury: [0.387098, 0.20563, 77.456, 252.251, 4.0923388], Venus: [0.723332, 0.00677, 131.564, 181.98, 1.6021302], Earth: [1.000003, 0.01671, 102.937, 100.4664, 0.98564736],
  Mars: [1.52371, 0.0934, -23.944, -4.553, 0.5240208], Jupiter: [5.202887, 0.04839, 14.728, 34.396, 0.0830853], Saturn: [9.536676, 0.05386, 92.599, 49.954, 0.0334442],
  Uranus: [19.189165, 0.04726, 170.954, 313.238, 0.0117283], Neptune: [30.069923, 0.00859, 44.965, -55.12, 0.005981],
};
export const clock = {
  t: Date.now(), rate: 1,
  /** Days since noon on 1 January 2000 (UTC). */
  get days() { return (this.t - Date.UTC(2000, 0, 1, 12)) / 86400000; },
  /** Earth's rotation angle in radians. */
  get spin() { return ((280.46061837 + 360.98564736629 * this.days) % 360) * R; },
};
/** Ecliptic coordinates to the game's Earth-fixed axes. */
function toGame(x, y, z, g) {
  const yq = y * Math.cos(EPS) - z * Math.sin(EPS), zq = y * Math.sin(EPS) + z * Math.cos(EPS);
  return [x * Math.cos(g) + yq * Math.sin(g), zq, -x * Math.sin(g) + yq * Math.cos(g)];
}
/** Direction fixed among the stars to the game's axes. */
export const fromStars = ([x, y, z], g) => [x * Math.cos(g) + z * Math.sin(g), y, -x * Math.sin(g) + z * Math.cos(g)];
export function planetPos(name) {
  const [a, e, w, L0, n] = ORBITS[name], d = clock.days, M = (L0 + n * d - w) * R, v = M + (2 * e - e ** 3 / 4) * Math.sin(M) + 1.25 * e * e * Math.sin(2 * M) + 13 / 12 * e ** 3 * Math.sin(3 * M);
  const r = a * AU * (1 - e * e) / (1 + e * Math.cos(v)), l = v + w * R; return toGame(r * Math.cos(l), r * Math.sin(l), 0, clock.spin);
}
export function moonOffset() {
  const d = clock.days, M = (134.963 + 13.064993 * d) * R, F = (93.272 + 13.22935 * d) * R, l = (218.316 + 13.176396 * d) * R + 6.289 * R * Math.sin(M), b = 5.128 * R * Math.sin(F), r = 385001000 - 20905000 * Math.cos(M);
  return toGame(r * Math.cos(b) * Math.cos(l), r * Math.cos(b) * Math.sin(l), r * Math.sin(b), clock.spin);
}
/** Local solar time in hours at a longitude, given the direction to the Sun. */
export const solarHour = (lon, sun) => (((lon - Math.atan2(sun.z, sun.x) / R) / 15 + 12) % 24 + 24) % 24;
