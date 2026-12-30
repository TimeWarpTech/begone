// Light of a star and the gas it crosses. Pure module: no Babylon, no DOM, runs in workers and in Node.
// Wavelengths are in nm, cross sections in m2 per molecule, coefficients per km.

import { clamp } from '../core/math.ts';
import { toTriple } from '../core/triple.ts';
import type { Triple } from '../core/types.ts';
import type { AbsorberLayer, Gas, PlanetAtmosphere } from './types.ts';

export const WAVELENGTHS = Array.from({ length: 36 }, (_, i) => 380 + 10 * i);
const SUN = 5772; // IAU 2015 effective temperature
const RGB: Triple = [680, 550, 440]; // where red, green and blue are read for smooth spectra (Bruneton & Neyret 2008)

// Planck's law, relative to its own value at 560 nm. A black body: no spectral lines.
const planck = (nm: number, T: number) => 1 / (nm ** 5 * Math.expm1(1.438776877e7 / (nm * T)));
export const starSpectrum = (T: number) => WAVELENGTHS.map((l) => planck(l, T) / planck(560, T));

// CIE 1931 2 degree observer, multi-lobe fit of Wyman, Sloan & Shirley 2013 (JCGT 2:2).
const lobe = (l: number, m: number, a: number, b: number) => Math.exp(-0.5 * ((l - m) / (l < m ? a : b)) ** 2);
const CMF = WAVELENGTHS.map((l) => [
  1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8),
]);
const YSUM = CMF.reduce((s, c) => s + c[1], 0);
// XYZ to linear sRGB (IEC 61966-2-1)
const srgb = ([x, y, z]: Triple): Triple => [
  3.2406 * x - 1.5372 * y - 0.4986 * z,
  -0.9689 * x + 1.8758 * y + 0.0415 * z,
  0.0557 * x - 0.204 * y + 1.057 * z,
];
// A flat spectrum of 1 has luminance 1. Values may be below 0 (colour outside sRGB).
export const toRGB = (spectrum: number[]) =>
  srgb(toTriple([0, 1, 2].map((k) => CMF.reduce((s, c, i) => s + c[k] * spectrum[i], 0) / YSUM)));

const SUNRGB = toRGB(starSpectrum(SUN));
// Colour of a star against the Sun (the eye's white here). The largest channel is 1.
export const starColor = (T: number) => {
  const c = toRGB(starSpectrum(T)).map((x, i) => Math.max(0, x / SUNRGB[i])),
    top = Math.max(...c);
  return toTriple(c.map((x) => x / top));
};

const STP = 101325 / (1.380649e-23 * 273.15); // molecules per m3 where the refractive indices below are given
// Value of a table that starts at nm0 with steps of 10 nm.
const look = (t: number[], nm0: number, nm: number) => {
  const x = clamp((nm - nm0) / 10, 0, t.length - 1),
    i = Math.min(t.length - 2, x | 0);
  return t[i] + (t[i + 1] - t[i]) * (x - i);
};

// O3 Chappuis band, 360 to 830 nm, m2 (Serdyuchenko et al. 2014, as tabulated by Bruneton 2017).
const O3 = [
  1.18e-27, 2.182e-28, 2.818e-28, 6.636e-28, 1.527e-27, 2.763e-27, 5.52e-27, 8.451e-27, 1.582e-26, 2.316e-26, 3.669e-26,
  4.924e-26, 7.752e-26, 9.016e-26, 1.48e-25, 1.602e-25, 2.139e-25, 2.755e-25, 3.091e-25, 3.5e-25, 4.266e-25, 4.672e-25,
  4.398e-25, 4.701e-25, 5.019e-25, 4.305e-25, 3.74e-25, 3.215e-25, 2.662e-25, 2.238e-25, 1.852e-25, 1.473e-25,
  1.209e-25, 9.423e-26, 7.455e-26, 6.566e-26, 5.105e-26, 4.15e-26, 4.228e-26, 3.237e-26, 2.451e-26, 2.801e-26,
  2.534e-26, 1.624e-26, 1.465e-26, 2.078e-26, 1.383e-26, 7.105e-27,
];
// CH4 bands, 380 to 730 nm, per km-amagat (Karkoschka 1994, PDS file 1995low.tab), averaged over 10 nm.
const CH4 = [
  0, 0, 0.000008, 0.000152, 0.000188, 0.000176, 0.00217, 0.000252, 0.00177, 0.000468, 0.0067, 0.00827, 0.00184, 0.00897,
  0.00378, 0.0056, 0.0812, 0.0103, 0.00328, 0.0198, 0.0229, 0.00728, 0.0207, 0.0875, 0.459, 0.0199, 0.0127, 0.0312,
  0.101, 0.112, 0.0267, 0.0254, 0.21, 0.13, 1.16, 2.62,
];

// Refractive index n - 1 at 0 C and 1 atm. s = 1e7 / nm is the wavenumber per cm.
const at15 = 288.15 / 273.15; // some fits are given at 15 C
/** Of the wavenumber s (per cm) and the wavelength um. */
type Fit = (s: number, um: number) => number;
const gas = (
  molar: number,
  n1: Fit,
  king: (s: number) => number,
  absorption: (nm: number) => number = () => 0,
): Gas => ({
  molar,
  absorption,
  refractivity: (nm) => n1(1e7 / nm, nm / 1000),
  // Rayleigh: 24 pi^3 / (l^4 N^2) * ((n^2-1)/(n^2+2))^2 * King factor (molecules that are not round scatter more)
  rayleigh: (nm) => {
    const n = 1 + n1(1e7 / nm, nm / 1000),
      q = (n * n - 1) / (n * n + 2);
    return (24 * Math.PI ** 3 * q * q * king(1e7 / nm)) / ((nm * 1e-9) ** 4 * STP * STP);
  },
});

export const GASES: Record<string, Gas> = {
  // molar mass in kg/mol
  // N2, CO2, CH4: Sneep & Ubachs 2005 (JQSRT 92). O2: Bates 1984. Ar: Peck & Fisher 1964. H2, He: Allen's Astrophysical Quantities.
  N2: gas(
    0.028014,
    (s) => (6498.2 + 307.43305e12 / (14.4e9 - s * s)) * 1e-8 * at15,
    (s) => 1.034 + 3.17e-12 * s * s,
  ),
  O2: gas(
    0.031998,
    (s) => (20564.8 + 2.480899e13 / (4.09e9 - s * s)) * 1e-8,
    (s) => 1.096 + 1.385e-11 * s * s + 1.448e-20 * s ** 4,
  ),
  Ar: gas(
    0.039948,
    (s) => (6432.135 + 286.06021e12 / (14.4e9 - s * s)) * 1e-8 * at15,
    () => 1,
  ),
  // CO2 has only very weak bands in the visible: taken as none.
  CO2: gas(
    0.04401,
    (s) =>
      1.1427e3 *
      (5799.25 / (128908.9 ** 2 - s * s) +
        120.05 / (89223.8 ** 2 - s * s) +
        5.3334 / (75037.5 ** 2 - s * s) +
        4.3244 / (67837.7 ** 2 - s * s) +
        0.1218145e-4 / (2418.136 ** 2 - s * s)) *
      at15,
    (s) => 1.1364 + 25.3e-12 * s * s,
  ),
  H2: gas(
    0.002016,
    (_s, um) => 13.58e-5 * (1 + 7.52e-3 / (um * um)),
    () => 1.03,
  ),
  He: gas(
    0.0040026,
    (_s, um) => 3.48e-5 * (1 + 2.3e-3 / (um * um)),
    () => 1,
  ),
  // k per km-amagat: one km of gas at STP
  CH4: gas(
    0.016043,
    (s) => (46662 + 4.02e-6 * s * s) * 1e-8,
    () => 1,
    (nm) => look(CH4, 380, nm) / (STP * 1000),
  ),
  // Only a trace: it colours the sky but does not scatter or bend it.
  O3: gas(
    0.047998,
    () => 0,
    () => 1,
    (nm) => look(O3, 360, nm),
  ),
};

// Mole fractions from the NASA planetary fact sheets (Mars: Trainer et al. 2019). P, T, g at the surface, giants at 1 bar, as in bodies.js.
// layers: absorbers with their own height profile, a tent: full at `center` km, gone `half` km away. column in molecules per m2.
export const AIRS: Record<string, PlanetAtmosphere> = {
  Venus: { gases: { CO2: 0.965, N2: 0.035 }, P: 9.21e6, T: 735, g: 8.87, layers: [] },
  // 300 Dobson units of ozone (Bruneton 2017)
  Earth: {
    gases: { N2: 0.7808, O2: 0.2095, Ar: 0.0093, CO2: 0.0004 },
    P: 101325,
    T: 288.15,
    g: 9.81,
    layers: [{ name: 'ozone', gas: 'O3', column: 300 * 2.687e20, center: 25, half: 15 }],
  },
  Mars: { gases: { CO2: 0.951, N2: 0.0259, Ar: 0.0194, O2: 0.0016 }, P: 699, T: 242.1, g: 3.71, layers: [] },
  Jupiter: { gases: { H2: 0.895, He: 0.102, CH4: 0.003 }, P: 1e5, T: 165, g: 24.79, layers: [] },
  Saturn: { gases: { H2: 0.963, He: 0.0325, CH4: 0.0045 }, P: 1e5, T: 134, g: 10.44, layers: [] },
  Uranus: { gases: { H2: 0.825, He: 0.152, CH4: 0.023 }, P: 1e5, T: 76, g: 8.87, layers: [] },
  Neptune: { gases: { H2: 0.8, He: 0.19, CH4: 0.015 }, P: 1e5, T: 72, g: 11.15, layers: [] },
};

// Density of a layer at height h km, 1 at its middle.
export const layerDensity = (layer: Pick<AbsorberLayer, 'center' | 'half'>, h: number) =>
  Math.max(0, 1 - Math.abs(h - layer.center) / layer.half);

const mix = (a: PlanetAtmosphere, f: (gas: Gas) => number) =>
  Object.entries(a.gases).reduce((s, [name, x]) => s + x * f(GASES[name]), 0);

// n - 1 of the planet's gas at its reference level: how much it bends light.
export const refractivity = (name: string, nm: number) => {
  const a = AIRS[name];
  return mix(a, (q) => q.refractivity(nm)) * (a.P / 101325) * (273.15 / a.T);
};

// Red, green and blue of a banded spectrum: mean weighted by how much each wavelength feeds the channel.
const SEEN = WAVELENGTHS.map((_, i) => srgb(toTriple(CMF[i])).map((x) => Math.max(0, x)));
const banded = (f: (nm: number) => number) =>
  toTriple(
    [0, 1, 2].map(
      (k) => WAVELENGTHS.reduce((s, l, i) => s + SEEN[i][k] * f(l), 0) / SEEN.reduce((s, w) => s + w[k], 0),
    ),
  );

/**
 * ray: scattering per km at the reference level, falling with scale height HR (km).
 * abs: absorption per km where the absorber is densest. absLayer: its tent profile, or null when it is mixed in the gas (follows HR).
 */
export const coefficients = (name: string) => {
  const a = AIRS[name],
    N = a.P / (1.380649e-23 * a.T),
    HR = (8.314462 * a.T) / (mix(a, (q) => q.molar) * a.g) / 1000;
  const ray = toTriple(RGB.map((l) => N * mix(a, (q) => q.rayleigh(l)) * 1000));
  const layer = a.layers[0]; // one absorbing layer at most for now
  const abs = toTriple(
    layer
      ? RGB.map((l) => (layer.column / (layer.half * 1000)) * GASES[layer.gas].absorption(l) * 1000)
      : banded((l) => mix(a, (q) => q.absorption(l))).map((s) => N * s * 1000),
  );
  return { ray, HR, abs, absLayer: layer ? { center: layer.center, half: layer.half } : null };
};
