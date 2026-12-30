// Where every world of the solar system is at a given time. Positions come in metres in the ecliptic of the year 2000, with the Sun in the middle.
// Planets: JPL "Approximate Positions of the Planets", 1800 to 2050. Small worlds: JPL Small-Body Database and Horizons. Moon: the largest terms of Meeus, chapter 47.
// Checked against JPL Horizons: planets within 0.02° (Jupiter 0.1°, Saturn 0.2°), our Moon within 0.04°, other moons within 0.5° (Phobos 1°, Miranda 2.5°).
import type { Triple } from '#core/types.ts';

export const AU = 1.495978707e11;
const R = Math.PI / 180,
  EPS = 23.43928 * R,
  CE = Math.cos(EPS),
  SE = Math.sin(EPS),
  J2000 = 2451545;
// a (AU), e, inclination, mean longitude, longitude of perihelion, node; then the change of each in a century
const PLANETS: Record<string, number[]> = {
  Mercury: [
    0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749,
    149472.67411175, 0.16047689, -0.12534081,
  ],
  Venus: [
    0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889,
    58517.81538729, 0.00268329, -0.27769418,
  ],
  Earth: [
    1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668,
    35999.37244981, 0.32327364, 0,
  ], // the middle of Earth and Moon together
  Mars: [
    1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131,
    19140.30268499, 0.44441088, -0.29257343,
  ],
  Jupiter: [
    5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714,
    3034.74612775, 0.21252668, 0.20469106,
  ],
  Saturn: [
    9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609,
    1222.49362201, -0.41897216, -0.28867794,
  ],
  Uranus: [
    19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503, -0.00196176, -0.00004397, -0.00242939,
    428.48202785, 0.40805281, 0.04240589,
  ],
  Neptune: [
    30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 0.00026291, 0.00005105, 0.00035372,
    218.45945325, -0.32241464, -0.00508664,
  ],
  Pluto: [
    39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684, -0.00031596, 0.0000517, 0.00004818,
    145.20780515, -0.04062942, -0.01183482,
  ],
};
// epoch (Julian day), a (AU), e, inclination, node, argument of perihelion, mean anomaly, degrees per day
const SMALL: Record<string, number[]> = {
  Ceres: [2461200.5, 2.765552595, 0.0796922951, 10.5880278, 80.24862682, 73.29421453, 274.41934638, 0.21430445065],
  Pallas: [2461200.5, 2.769559011, 0.2307000996, 34.93279322, 172.88661934, 310.96991617, 254.24965217, 0.21383960293],
  Vesta: [2461200.5, 2.361365965, 0.0902037438, 7.14392555, 103.70129327, 151.46864782, 81.19015608, 0.27161836136],
  Hygiea: [2461200.5, 3.150974034, 0.1067092741, 3.82952995, 283.11989275, 312.42423873, 252.03442424, 0.17621255058],
  Eros: [2461200.5, 1.458243717, 0.2228779628, 10.8285441, 304.26797134, 178.91813191, 62.51145502, 0.5597046347],
  Ryugu: [2461200.5, 1.190918933, 0.1910730047, 5.86644249, 251.2897124, 211.60899381, 62.34067409, 0.75836935385],
  Bennu: [2461402.5, 1.125931348, 0.2036554937, 6.03299594, 1.96507646, 66.40308916, 239.10634785, 0.82496629903],
  Haumea: [
    2461200.5, 43.06029024, 0.1944430149, 28.20847393, 121.78605613, 240.69054725, 223.21041188, 0.0034880977318,
  ],
  Makemake: [2461200.5, 45.57093317, 0.1588889954, 29.02785604, 79.29483382, 297.09227334, 169.9379962, 0.00320385012],
  Eris: [2461200.5, 67.93394688, 0.4382385348, 43.92582795, 36.00477044, 150.79492358, 211.77443428, 0.0017602477706],
  Halley: [2461402.5, 17.85985976, 0.9680428565, 162.2008422, 59.19072739, 112.0921253, 195.0166325, 0.013058310992],
};
// epoch, a (km), mean longitude, degrees per day, e, pericentre and its change per day, inclination, node and its change per day, pole of the plane (right ascension, declination)
const E = 2461402.5,
  J = J2000,
  MOONS: Record<string, number[]> = {
    Phobos: [E, 9375, 203.333, 1128.8449457, 0.01511, 355.42, 0.435194, 1.0754, 193.34, -0.435843, 317.7, 52.9],
    Deimos: [J, 23457, 259.3, 285.16188899, 0, 0, 0, 1.8, 54.3, -0.017538, 316.6, 53.5],
    Io: [J, 421800, 20, 203.4889538, 0.004, 49.1, -0.739405, 0, 0, 0, 268.1, 64.5],
    Europa: [J, 671100, 214.4, 101.3747235, 0.009, 229, -0.739683, 0.5, 184, -0.032634, 268.1, 64.5],
    Ganymede: [J, 1070400, 221.6, 50.3176081, 0.001, 256.8, 0.007279, 0.2, 58.5, -0.007152, 268.2, 64.6],
    Callisto: [J, 1882700, 80.3, 21.5710715, 0.007, 352.9, 0.001839, 0.3, 309.1, -0.001707, 268.7, 64.8],
    Enceladus: [E, 238034, 221.906, 262.731902, 0.00474, 263.16, 0.337874, 0.0085, 199.6, -0.415943, 40.6, 83.5],
    Rhea: [E, 527064, 76.795, 79.6900445, 0.001, 214.18, 0.002675, 0.3202, 82.05, -0.029674, 40.6, 83.5],
    Titan: [E, 1221865, 84.272, 22.5769755, 0.02868, 222.1, 0.001417, 0.3488, 10.33, -0.001247, 36.4, 84],
    Iapetus: [E, 3560838, 264.356, 4.5379417, 0.0284, 325.26, 0.000223, 0.404, 316.73, -0.000344, 318.16, 75.03],
    Miranda: [E, 129826, 301.897, 254.6905121, 0.00128, 65.94, 0.041974, 4.4275, 274.61, -0.055413, 77.311, 15.175],
    Titania: [J, 436298, 281.6, 41.3514316, 0.002, 213.5, 0.001101, 0.1, 29.5, -0.000599, 77.311, 15.175],
    Oberon: [J, 583511, 352.6, 26.7394932, 0.002, 209, 0.001102, 0.1, 76.8, -0.005112, 77.311, 15.175],
    Triton: [E, 354759, 28.185, 61.2601277, 0.00013, 114.29, 0.003895, 156.8237, 192.01, 0.001434, 299.36, 43.46],
    Charon: [J, 19600, 304.1, 56.3625225, 0, 0, 0, 0, 0, 0, 132.993, -6.163],
  };
// Our Moon. D, M, M', F, then sine terms of the longitude (1e-6 degrees) and cosine terms of the distance (m)
const LR = [
  [0, 0, 1, 0, 6288774, -20905355],
  [2, 0, -1, 0, 1274027, -3699111],
  [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888],
  [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158],
  [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586],
  [0, 1, -1, 0, -40923, -129620],
  [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755],
  [2, 0, 0, -2, 15327, 10321],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782],
  [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636],
  [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379],
  [1, 1, 0, 0, 4987, -16675],
  [2, -1, 1, 0, 4036, -12831],
];
const LB = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
];

const half = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
/** A point of an ellipse. All angles in degrees: inclination, node, argument of the nearest point, mean anomaly. */
export function ellipse(a: number, e: number, i: number, node: number, arg: number, M: number): Triple {
  M = half(M) * R;
  let q = M + e * Math.sin(M);
  for (let k = 0; k < 30; k++) {
    const d = (M - q + e * Math.sin(q)) / (1 - e * Math.cos(q));
    q += d;
    if (Math.abs(d) < 1e-11) break;
  }
  const x = a * (Math.cos(q) - e),
    y = a * Math.sqrt(1 - e * e) * Math.sin(q),
    o = arg * R,
    N = node * R,
    I = i * R,
    co = Math.cos(o),
    so = Math.sin(o),
    cn = Math.cos(N),
    sn = Math.sin(N),
    ci = Math.cos(I),
    si = Math.sin(I);
  return [
    (co * cn - so * sn * ci) * x - (so * cn + co * sn * ci) * y,
    (co * sn + so * cn * ci) * x + (co * cn * ci - so * sn) * y,
    so * si * x + co * si * y,
  ];
}
const add = (p: Triple, q: Triple, k = 1): Triple => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
/** From the Earth's equator of 2000 to the ecliptic, and back. */
export const toEcliptic = ([x, y, z]: Triple): Triple => [x, y * CE + z * SE, z * CE - y * SE],
  toEquator = ([x, y, z]: Triple): Triple => [x, y * CE - z * SE, y * SE + z * CE];
function moon(jd: number): Triple {
  const T = (jd - J2000) / 36525,
    L = 218.3164477 + 481267.88123421 * T,
    D = 297.8501921 + 445267.1114034 * T,
    M = 357.5291092 + 35999.0502909 * T,
    m = 134.9633964 + 477198.8675055 * T,
    F = 93.272095 + 483202.0175233 * T,
    k = 1 - 0.002516 * T;
  let l = 0,
    r = 0,
    b = 0;
  for (const q of LR) {
    const a = (q[0] * D + q[1] * M + q[2] * m + q[3] * F) * R,
      w = q[1] ? k : 1;
    l += q[4] * w * Math.sin(a);
    r += q[5] * w * Math.cos(a);
  }
  for (const q of LB) b += q[4] * (q[1] ? k : 1) * Math.sin((q[0] * D + q[1] * M + q[2] * m + q[3] * F) * R);
  l = (L + l / 1e6 - 1.396971 * T) * R;
  b = (b / 1e6) * R;
  r += 385000560;
  return [r * Math.cos(b) * Math.cos(l), r * Math.cos(b) * Math.sin(l), r * Math.sin(b)];
}
/** A moon, counted from its planet. */
export function moonAt(name: string, jd: number): Triple {
  if (name === 'Moon') return moon(jd);
  const [t, a, L, n, e, p, dp, i, N, dN, ra, dec] = MOONS[name],
    d = jd - t,
    node = N + dN * d,
    peri = p + dp * d;
  const [x, y, z] = ellipse(a * 1000, e, i, node, peri - node, L + n * d - peri),
    A = (ra + 90) * R,
    I = (90 - dec) * R,
    ca = Math.cos(A),
    sa = Math.sin(A),
    ci = Math.cos(I),
    si = Math.sin(I);
  return toEcliptic([ca * x - sa * ci * y + sa * si * z, sa * x + ca * ci * y - ca * si * z, si * y + ci * z]);
}
/** Anything that goes around the Sun. */
export function sunward(name: string, jd: number): Triple {
  const s = SMALL[name];
  if (s) return ellipse(s[1] * AU, s[2], s[3], s[4], s[5], s[6] + s[7] * (jd - s[0]));
  const q = PLANETS[name],
    T = (jd - J2000) / 36525,
    [a, e, i, L, p, N] = [0, 1, 2, 3, 4, 5].map((k) => q[k] + q[k + 6] * T),
    v = ellipse(a * AU, e, i, N, p - N, L - p);
  return name === 'Earth' ? add(v, moon(jd), -0.0121506) : v;
}
/** The whole path around the Sun as points, for the map. */
export function path(name: string, jd: number, n = 180) {
  const s = SMALL[name],
    q = PLANETS[name],
    T = (jd - J2000) / 36525,
    [a, e, i, N, w] = s
      ? [s[1], s[2], s[3], s[4], s[5]]
      : [q[0] + q[6] * T, q[1] + q[7] * T, q[2] + q[8] * T, q[5] + q[11] * T, q[4] + q[10] * T - q[5] - q[11] * T];
  return Array.from({ length: n }, (_, k) => {
    const E = (k / n) * 2 * Math.PI;
    return ellipse(a * AU, e, i, N, w, (E - e * Math.sin(E)) / R);
  });
}
