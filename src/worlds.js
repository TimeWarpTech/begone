import { rng, smooth } from './noise.js';

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);

// Moon craters: [x, y, z, angular radius]
const cr = rng(77);
const craters = Array.from({ length: 70 }, () => {
  const z = cr() * 2 - 1, a = cr() * 6.283, q = Math.sqrt(1 - z * z);
  return [q * Math.cos(a), z, q * Math.sin(a), 0.05 + cr() ** 3 * 0.3];
});

const C = {
  sand: hex('#d9c489'), grass: hex('#6fa544'), grass2: hex('#4b8a3c'), rock: hex('#7d756c'), snow: hex('#f2f6fa'),
  red: hex('#c4683a'), red2: hex('#dd9456'), red3: hex('#8a4030'),
  ice: hex('#dcebf5'), ice2: hex('#9cc4de'), ice3: hex('#5c7f9e'),
  ash: hex('#3a3336'), ash2: hex('#5a4a48'), ember: hex('#8c3a22'),
  vio: hex('#7a4fa8'), vio2: hex('#3d8f8c'), vio3: hex('#c77fb4'),
  moon: hex('#a7a6a4'), moon2: hex('#77767a'),
};

/**
 * height(x,y,z,noise): terrain height for a unit direction; 0 is sea level.
 * color(h, slope, x,y,z, noise): colour of one triangle; slope is 0 (flat) to 1 (cliff).
 */
export const WORLDS = [
  {
    name: 'Verdia', seed: 11, R: 800, pos: [0, 0, 9000], gravity: 20,
    atmo: { color: [0.22, 0.48, 1.0], sunset: [1.0, 0.42, 0.18], fog: [0.62, 0.78, 0.95], density: 1 },
    liquid: { color: [0.10, 0.36, 0.55] },
    height(x, y, z, n) {
      const c = n.fbm(x, y, z, 1.6, 4);
      return c * 75 + 9 + n.ridge(x, y, z, 4, 4) ** 2 * smooth(0.12, 0.4, c) * 130 + n.fbm(x, y, z, 16, 3) * 7 * smooth(-0.05, 0.1, c);
    },
    color(h, s, x, y, z, n) {
      if (h < 3) return C.sand;
      if (s > 0.34) return C.rock;
      if (h > 74) return C.snow;
      return mix(C.grass, C.grass2, smooth(-0.3, 0.3, n.n3(x * 12, y * 12, z * 12)));
    },
    props: [{ kind: 'pine', n: 75, min: 7, max: 62, slope: 0.25 }, { kind: 'round', n: 45, min: 5, max: 30, slope: 0.22 }, { kind: 'rock', n: 14, min: 2, max: 90, slope: 0.6 }],
    rock: '#837b72',
  },
  {
    name: 'Luna', seed: 5, R: 260, pos: [2300, 700, 7800], gravity: 6,
    height(x, y, z, n) {
      let h = n.fbm(x, y, z, 3, 4) * 14;
      for (const c of craters) {
        const d = Math.acos(Math.min(1, x * c[0] + y * c[1] + z * c[2])) / c[3];
        if (d < 1.4) h += c[3] * 75 * (d < 1 ? d * d * 1.3 - 1 : 0.3 * (1 - (d - 1) / 0.4));
      }
      return h;
    },
    color(h, s) { return mix(C.moon2, C.moon, smooth(-10, 6, h) * (1 - s * 0.6)); },
    props: [{ kind: 'rock', n: 26, min: -99, max: 99, slope: 0.7 }],
    rock: '#8d8c8e',
  },
  {
    name: 'Rustara', seed: 23, R: 650, pos: [9500, 600, 4500], gravity: 14,
    atmo: { color: [0.85, 0.42, 0.2], sunset: [0.5, 0.55, 0.9], fog: [0.90, 0.68, 0.48], density: 0.75 },
    height(x, y, z, n) {
      const m = n.fbm(x, y, z, 3.2, 3);
      return n.fbm(x, y, z, 1.8, 3) * 40 + smooth(0.08, 0.16, m) * 34 + smooth(0.27, 0.33, m) * 28 + (1 - Math.abs(n.n3(x * 14, y * 5, z * 14))) * 5;
    },
    color(h, s, x, y, z, n) {
      if (s > 0.3) return Math.sin(h * 0.55) > 0 ? C.red3 : C.red;
      return mix(C.red2, C.red, smooth(-0.4, 0.4, n.n3(x * 7, y * 7, z * 7)));
    },
    props: [{ kind: 'cactus', n: 30, min: -99, max: 99, slope: 0.2 }, { kind: 'rock', n: 34, min: -99, max: 99, slope: 0.6 }],
    rock: '#9a5238',
  },
  {
    name: 'Glacius', seed: 37, R: 700, pos: [-11000, -800, 7500], gravity: 16,
    atmo: { color: [0.35, 0.72, 0.95], sunset: [0.9, 0.5, 0.75], fog: [0.80, 0.90, 0.97], density: 0.9 },
    liquid: { color: [0.16, 0.42, 0.56] },
    height(x, y, z, n) {
      const c = n.fbm(x, y, z, 2, 4);
      return c * 55 + 14 + n.ridge(x, y, z, 5, 3) ** 3 * 120 * smooth(0, 0.3, c);
    },
    color(h, s, x, y, z, n) {
      if (s > 0.36) return C.ice3;
      return mix(C.ice2, C.ice, smooth(-0.25, 0.2, n.n3(x * 9, y * 9, z * 9)) * smooth(0, 10, h));
    },
    props: [{ kind: 'shard', n: 24, min: 2, max: 120, slope: 0.5 }, { kind: 'snowpine', n: 40, min: 5, max: 50, slope: 0.25 }],
    rock: '#9fb8c9',
  },
  {
    name: 'Infernis', seed: 41, R: 550, pos: [-4200, 300, -3800], gravity: 18,
    atmo: { color: [0.75, 0.22, 0.12], sunset: [1, 0.3, 0.05], fog: [0.45, 0.22, 0.18], density: 0.7 },
    liquid: { color: [1.0, 0.36, 0.06], glow: true },
    height(x, y, z, n) {
      return n.fbm(x, y, z, 2.4, 4) * 50 + 7 + n.ridge(x, y, z, 5, 4) ** 3 * 95;
    },
    color(h, s) {
      if (h < 2.5) return C.ember;
      return mix(C.ash2, C.ash, Math.min(1, s * 2.2));
    },
    props: [{ kind: 'spike', n: 34, min: 3, max: 99, slope: 0.5 }, { kind: 'rock', n: 24, min: 3, max: 99, slope: 0.6 }],
    rock: '#40383a',
  },
  {
    name: 'Xenia', seed: 59, R: 600, pos: [6500, -900, -11000], gravity: 11,
    atmo: { color: [0.55, 0.3, 0.95], sunset: [0.2, 0.9, 0.75], fog: [0.72, 0.62, 0.92], density: 0.9 },
    liquid: { color: [0.12, 0.52, 0.48] },
    height(x, y, z, n) {
      const c = n.fbm(x, y, z, 2.2, 4);
      return c * 60 + 10 + smooth(0.55, 0.8, n.n3(x * 6, y * 6, z * 6)) * 45;
    },
    color(h, s, x, y, z, n) {
      if (s > 0.36) return C.vio2;
      if (h < 3) return C.vio3;
      return mix(C.vio, C.vio3, smooth(0, 0.7, n.n3(x * 8, y * 8, z * 8)));
    },
    props: [{ kind: 'mushroom', n: 60, min: 4, max: 90, slope: 0.3 }, { kind: 'shard', n: 8, min: 3, max: 90, slope: 0.5 }],
    rock: '#5b4a7a',
  },
];
