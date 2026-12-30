// The weather of the other planets: jet streams, the great spots, the storms at the poles, dust on Mars. Pure module, no Babylon.
// Latitudes are counted from the centre of the planet, as in the pictures. Winds are m/s, + = towards the east, seen from the turning planet.
const RAD = Math.PI / 180, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** From the latitude in papers about Jupiter (by the slope of the surface) to the one from the centre. `flat` = equator radius / pole radius. */
export const centric = (lat, flat) => Math.atan(Math.tan(lat * RAD) / flat ** 2) / RAD;
export const FLAT = { Jupiter: 71492 / 66854, Saturn: 60268 / 54364, Uranus: 25559 / 24973, Neptune: 24764 / 24341 }, WIDE = { Jupiter: 71492e3, Saturn: 60268e3, Uranus: 25559e3, Neptune: 24764e3 };

// Jupiter: mean of four sets of measurements (British Astronomical Association). Saturn: Cassini (arXiv 1609.09626); its middle latitudes are only joined by a line here. Uranus and Neptune: Voyager 2 and Hubble.
const J = [[68, 31], [56, 21], [47, 21], [43, 22], [39, -18], [35, 37], [31, -27], [23.7, 149], [17, -22], [7.2, 109], [0, 76], [-7.2, 140], [-19.5, -59], [-26.5, 49], [-32, -16], [-36, 38], [-43, 43], [-53, 41], [-61, 25], [-67, 29]];
export const JETS = {
  Jupiter: [[90, 0], ...J.map(([a, v]) => [centric(a, FLAT.Jupiter), v]), [-90, 0]],
  Saturn: [[90, 0], [88.3, 136], [84, 20], [75.5, 104], [70, 10], [35, 20], [0, 380], [-35, 20], [-64, 10], [-70, 87], [-78, 10], [-87.5, 174], [-90, 0]],
  Uranus: [[90, 0], [55, -260], [0, 50], [-55, -260], [-90, 0]],
  Neptune: [[90, 0], [74, 300], [50, 0], [0, -380], [-50, 0], [-74, 300], [-90, 0]],
};
/** Wind at a latitude (degrees). */
export function jetAt(name, lat) { const t = JETS[name]; if (!t) return 0; let i = 0; while (i < t.length - 2 && lat < t[i + 1][0]) i++; const [a, u] = t[i], [b, v] = t[i + 1]; return u + (v - u) * clamp((lat - a) / (b - a), 0, 1); }
/** How far the clouds go round in a day, in degrees. Held back near the poles, where a circle is short. */
export const driftAt = (name, lat) => clamp(jetAt(name, lat) * 86400 / (2 * Math.PI * WIDE[name] * Math.max(0.05, Math.cos(lat * RAD))) * 360, -90, 90) || 0;
/** The drift as a picture, 256 latitudes from south to north, 16 bits in red and green, 0.5 = still. */
export function driftPicture(name) { const a = new Uint8Array(256 * 4); for (let i = 0; i < 256; i++) { const v = Math.round((JETS[name] ? driftAt(name, (i + 0.5) / 256 * 180 - 90) / 200 + 0.5 : 0.5) * 65280); a.set([v >> 8, v & 255, 0, 255], i * 4); } return a; }
export const driftOf = (r, g) => ((r * 256 + g) / 65280 - 0.5) * 200;

/** Moving a picture for ever without smearing it: two copies that start again in turn. Gives how many days each has moved, and how much of the second one to show. */
export function phase(days, T) { const f = (x) => x - Math.floor(x), a = f(days / T), b = f(days / T + 0.5); return [(a - 0.5) * T, (b - 0.5) * T, Math.abs(2 * a - 1)]; }

// The painted spots: longitude, latitude, half width and half height in degrees. turn: days for one turn, + = anticlockwise. until: gone since this moment.
export const SPOTS = {
  Jupiter: { lon: -47, lat: -20.5, w: 8.5, h: 5.5, turn: 5 }, // the Great Red Spot, 16,500 km wide
  Neptune: { lon: 20, lat: -16, w: 24, h: 12, until: Date.UTC(1994, 5, 1) }, // the Great Dark Spot of 1989. Hubble found it gone in 1994
};
/** All that the picture of a giant needs for a moment: t in ms, days since 2000. */
export function stormsAt(name, t, days) {
  const s = SPOTS[name], mode = !s ? 0 : s.turn ? 1 : t > s.until ? 2 : 0;
  return { spot: s ? [s.lon * RAD, s.lat * RAD, s.w * RAD, s.h * RAD] : [0, 0, 1, 1], mode, spin: s?.turn ? 2 * Math.PI / s.turn : 0, slow: phase(days, 1), quick: phase(days, 0.5),
    pole: name === 'Saturn' ? 1 : name === 'Jupiter' ? 2 : 0, whirl: (days / 0.75 % 1) * 2 * Math.PI, bolts: name === 'Jupiter' ? 1 : name === 'Saturn' ? 0.12 : 0 };
}
/** The clouds of Venus go round towards the west once in about four days: how far they are now (radians). */
export const venusTurn = (days) => (days / 4 % 1) * 2 * Math.PI;

// ---------- Mars ----------
/** The season on Mars in degrees: 0 = spring in the north, 270 = summer in the south (Allison and McEwen 2000, main terms). */
export function marsLs(jd) { const t = jd - 2451545, M = (19.3871 + 0.52402073 * t) * RAD; return ((270.3871 + 0.524038496 * t + 10.691 * Math.sin(M) + 0.623 * Math.sin(2 * M) + 0.05 * Math.sin(3 * M)) % 360 + 360) % 360; }
/** Years on Mars, counted from April 1955 as scientists do. */
export const marsYear = (jd) => Math.floor((jd - 2435208.456) / 686.9726) + 1;
const seed = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
// Years that really had a storm round the whole planet, and the season it began. Later years are drawn by lot: about one in three.
const GLOBAL = { 25: 185, 28: 262, 34: 185 }, KNOWN = 37;
export const globalStorm = (year) => GLOBAL[year] ?? (year > KNOWN && seed(year, 1) < 1 / 3 ? 185 + seed(year, 2) * 80 : null);
const swell = (ls, from, up, down) => (ls < from ? 0 : ls < from + up ? smooth(from, from + up, ls) : Math.exp(-(ls - from - up) / down));
/** How much light the dust takes on its way straight down (optical depth): 0.4 on a clear day, over 10 in the storm that ended the rover Opportunity. */
export function dustTau(ls, lat, lon, year, now = false) {
  let tau = 0.4 + 0.25 * smooth(140, 220, ls) * (1 - smooth(330, 360, ls)); if (now) return 8;
  const g = globalStorm(year); if (g !== null) tau += (5 + 4 * seed(year, 3)) * swell(ls, g, 12, 28);
  for (const [i, from, to] of [[0, 205, 240], [1, 245, 285], [2, 305, 335]]) { // the three storms that come in most years
    const at = from + seed(year, 10 + i) * (to - from) * 0.6, k = swell(ls, at, 5, 7); if (k < 0.01) continue;
    const la = -45 + seed(year, 20 + i) * 70, lo = seed(year, 30 + i) * 360, c = Math.sin(la * RAD) * Math.sin(lat * RAD) + Math.cos(la * RAD) * Math.cos(lat * RAD) * Math.cos((lon - lo) * RAD); tau += 3 * k * smooth(35, 12, Math.acos(clamp(c, -1, 1)) / RAD);
  }
  return Math.min(tau, 11);
}
/** Wind near the ground on Mars: some 6 m/s, up to 27 m/s in a great storm. */
export const marsWind = (tau) => 6 + 21 * smooth(1, 8, tau);
