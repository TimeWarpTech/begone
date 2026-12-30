// Tables for the light in the air of one world (Hillaire 2020, "A Scalable and Production Ready Sky and Atmosphere").
// Pure module: runs in workers and in Node. Lengths are km, heights h are above the reference radius R, as in shaders.js.
//
// A medium: { R, top, albedo, wl: [nm], sun: [spectrum], toRGB(spectrum), parts: [{ sca: [per km for each wl], abs: [...], density(h) }] }
// toRGB must be linear. Density is 1 where sca and abs are given. Make one with mediumFor, or by hand.
//
// Texture layout: two RGBA float textures, linear filter, clamp, no mip maps, first row = v 0, texel centres at (i + .5) / size.
// Both use a bottom sphere Rb = R + AIR_BASE (so that heights down to -1 km work) and a top sphere Rt = R + top.
//
// transmittance, 256 x 64 (Bruneton 2008): the part of the star's light that comes from space to radius r, looking with mu = cos(angle from up).
//   H = sqrt(Rt^2 - Rb^2), rho = sqrt(r^2 - Rb^2), d = way to the top = sqrt(Rt^2 - r^2 (1 - mu^2)) - r mu
//   u = (d - (Rt - r)) / (rho + H - (Rt - r)),  v = rho / H     (u 0 = straight up, u 1 = just over the horizon)
// multiple, 32 x 32: light scattered twice or more, as radiance for each unit of starlight and unit of scattering per km.
//   u = .5 + .5 sign(muS) sqrt(|muS|)   (muS = cos of the sun's angle from up, fine near the horizon)
//   v = sqrt((h - AIR_BASE) / (top - AIR_BASE))     (fine near the ground)
// Both are colours against the star: toRGB(star * value) / toRGB(star). Multiply by the star's colour (and daylight) outside. A is 1.

import { clamp } from '#core/math.ts';
import { toTriple } from '#core/triple.ts';
import type { Triple } from '#core/types.ts';
import type * as airModule from './air.ts';
import type { AirTables, AtmoDef, Medium, MediumOptions, MediumPart } from './types.ts';

/** Width and height of a table. */
type Size = [w: number, h: number];
export const AIR_BASE = -1;
export const TRANS_SIZE: Size = [256, 64];
export const MS_SIZE: Size = [32, 32];
const PI = Math.PI;

// Value of a red, green, blue triple at a wavelength, straight lines between 440, 550 and 680 nm.
const fromRGB = ([r, g, b]: Triple, nm: number) =>
  nm >= 550 ? g + (r - g) * clamp((nm - 550) / 130, 0, 1) : g + (b - g) * clamp((550 - nm) / 110, 0, 1);
const expo = (H: number) => (h: number) => Math.exp(-h / H);

/**
 * The medium of a world. `air` is the air.js module, `atmo` the hand data in bodies.js (aerosols, top, and `ray`/`HR` for worlds that air.js does not know).
 * R in km. hand: true keeps the hand-typed `ray` even when air.js knows the gas. That also happens by itself for gas so deep
 * that these tables would leave the ground black (Venus, 92 bar): light that soaks through is more than they can follow.
 */
export function mediumFor(
  air: typeof airModule,
  name: string,
  atmo: AtmoDef,
  { R, starT = 5772, albedo = 0.3, hand = false }: MediumOptions,
): Medium {
  const wl = air.WAVELENGTHS,
    c = air.AIRS[name] && air.coefficients(name),
    a = hand || !c || c.ray[1] * c.HR > 3 ? null : air.AIRS[name],
    none = wl.map(() => 0),
    parts: MediumPart[] = [];
  if (c && a) {
    const N = ((atmo.above ?? 1) * a.P) / (1.380649e-23 * a.T),
      { HR } = c,
      gas = (nm: number, k: 'rayleigh' | 'absorption') =>
        Object.entries(a.gases).reduce((s, [g, x]) => s + x * air.GASES[g][k](nm), 0) * N * 1000;
    parts.push({ sca: wl.map((l) => gas(l, 'rayleigh')), abs: wl.map((l) => gas(l, 'absorption')), density: expo(HR) });
    for (const y of a.layers)
      parts.push({
        sca: none,
        abs: wl.map((l) => (y.column / y.half) * air.GASES[y.gas].absorption(l)),
        density: (h) => air.layerDensity(y, h),
      }); // column / (half km * 1000) * 1000
  } else if (atmo.ray) {
    const { ray } = atmo;
    parts.push({ sca: wl.map((l) => fromRGB(ray, l)), abs: none, density: expo(atmo.HR) });
  }
  if (atmo.ext?.some((x) => x > 0)) {
    const sca = wl.map((l) => fromRGB(atmo.mie, l));
    parts.push({ sca, abs: wl.map((l, i) => Math.max(0, fromRGB(atmo.ext, l) - sca[i])), density: expo(atmo.HM) });
  }
  return { R, top: atmo.top, albedo, wl, sun: air.starSpectrum(starT), toRGB: air.toRGB, parts };
}

// Flat arrays of a medium, and the share of each wavelength in red, green and blue.
function prepare(m: Medium) {
  const n = m.wl.length,
    P = m.parts.length,
    sca = new Float64Array(P * n),
    ext = new Float64Array(P * n),
    W = new Float64Array(n * 3),
    seen = new Float64Array(n * 3),
    white = m.toRGB(m.sun);
  m.parts.forEach((p, k) => {
    for (let i = 0; i < n; i++) {
      sca[k * n + i] = p.sca[i];
      ext[k * n + i] = p.sca[i] + p.abs[i];
    }
  });
  const one = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    one[i] = m.sun[i];
    const c = m.toRGB(one);
    one[i] = 0;
    for (let k = 0; k < 3; k++) {
      W[i * 3 + k] = c[k] / white[k];
      seen[i * 3 + k] = Math.max(0, c[k]);
    }
  }
  return { n, P, sca, ext, W, seen, Rb: m.R + AIR_BASE, Rt: m.R + m.top };
}

// The same mapping as in the GLSL below.
function transUV(Rb: number, Rt: number, r: number, mu: number): [u: number, v: number] {
  const H = Math.sqrt((Rt - Rb) * (Rt + Rb)),
    rho = Math.sqrt(Math.max(0, (r - Rb) * (r + Rb)));
  const d = Math.max(0, Math.sqrt(Math.max(0, (Rt - r) * (Rt + r) + r * r * mu * mu)) - r * mu),
    lo = Rt - r;
  return [clamp((d - lo) / (rho + H - lo), 0, 1), clamp(rho / H, 0, 1)];
}
// Bilinear place in a table of w x h: the four cells and their weights go into `at`.
function place(u: number, v: number, w: number, h: number, at: Float64Array) {
  const x = clamp(u, 0, 1) * (w - 1),
    y = clamp(v, 0, 1) * (h - 1),
    i = Math.min(w - 2, x | 0),
    j = Math.min(h - 2, y | 0),
    a = x - i,
    b = y - j,
    c = j * w + i;
  at[0] = c;
  at[1] = c + 1;
  at[2] = c + w;
  at[3] = c + w + 1;
  at[4] = (1 - a) * (1 - b);
  at[5] = a * (1 - b);
  at[6] = (1 - a) * b;
  at[7] = a * b;
  return at;
}

// For every cell of the transmittance table: how much of each part lies on the way to space (km at density 1).
type Prepared = ReturnType<typeof prepare>;
function columns(m: Medium, { P, Rb, Rt }: Prepared, steps: number) {
  const [w, h] = TRANS_SIZE,
    col = new Float64Array(w * h * P),
    H = Math.sqrt((Rt - Rb) * (Rt + Rb));
  for (let j = 0; j < h; j++) {
    const rho = (H * j) / (h - 1),
      r = Math.sqrt(rho * rho + Rb * Rb);
    for (let i = 0; i < w; i++) {
      const lo = Math.max(0, Rt - r),
        d = lo + (i / (w - 1)) * (rho + H - lo),
        mu = d > 0 ? clamp(((H - rho) * (H + rho) - d * d) / (2 * r * d), -1, 1) : 1,
        c = (j * w + i) * P,
        dt = d / steps;
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) * dt,
          z = Math.sqrt(r * r + t * t + 2 * r * mu * t) - m.R;
        for (let k = 0; k < P; k++) col[c + k] += m.parts[k].density(z) * dt;
      }
    }
  }
  return col;
}

function multiple(m: Medium, q: Prepared, col: Float64Array, dirs: number, steps: number) {
  const { n, P, sca, ext, seen, Rb, Rt } = q,
    [w, h] = MS_SIZE,
    [tw, th] = TRANS_SIZE,
    out = new Float32Array(w * h * 4),
    at = new Float64Array(8);
  const L = new Float64Array(n),
    F = new Float64Array(n),
    T = new Float64Array(n),
    dens = new Float64Array(P),
    cs = new Float64Array(P),
    albedo = m.albedo ?? 0.3;
  // Sunlight that is left at radius r where the sun stands at muS. 0 when the ground is in the way.
  const sunAt = (r: number, muS: number) => {
    if (muS < 0 && r * r * (1 - muS * muS) < Rb * Rb) return false;
    const [u, v] = transUV(Rb, Rt, r, muS);
    place(u, v, tw, th, at);
    for (let k = 0; k < P; k++)
      cs[k] =
        col[at[0] * P + k] * at[4] +
        col[at[1] * P + k] * at[5] +
        col[at[2] * P + k] * at[6] +
        col[at[3] * P + k] * at[7];
    return true;
  };
  for (let j = 0; j < h; j++) {
    const z = AIR_BASE + (j / (h - 1)) ** 2 * (m.top - AIR_BASE),
      r = clamp(m.R + z, Rb + 0.001, Rt - 0.001);
    for (let i = 0; i < w; i++) {
      const a = (i / (w - 1)) * 2 - 1,
        muS = a * Math.abs(a),
        sS = Math.sqrt(1 - muS * muS);
      L.fill(0);
      F.fill(0);
      // Directions on the half sphere on one side of the sun; the other half is its mirror.
      for (let y = 0; y < dirs; y++)
        for (let x = 0; x < dirs; x++) {
          const mu = ((y + 0.5) / dirs) * 2 - 1,
            sn = Math.sqrt(1 - mu * mu),
            nu = mu * muS + sn * Math.cos(((x + 0.5) / dirs) * PI) * sS;
          const b = r * mu,
            under = b * b - (r - Rb) * (r + Rb),
            ground = mu < 0 && under >= 0,
            d = ground ? -b - Math.sqrt(under) : Math.sqrt(b * b + (Rt - r) * (Rt + r)) - b;
          T.fill(1);
          let t0 = 0;
          for (let s = 0; s < steps; s++) {
            const t1 = d * ((s + 1) / steps) ** 2,
              dt = t1 - t0,
              t = (t0 + t1) / 2;
            t0 = t1;
            const rr = Math.sqrt(r * r + t * t + 2 * b * t),
              mS = clamp((r * muS + t * nu) / rr, -1, 1),
              lit = sunAt(rr, mS);
            for (let k = 0; k < P; k++) dens[k] = m.parts[k].density(rr - m.R);
            for (let l = 0; l < n; l++) {
              let se = 0,
                ss = 0,
                od = 0;
              for (let k = 0; k < P; k++) {
                const c = k * n + l;
                se += ext[c] * dens[k];
                ss += sca[c] * dens[k];
                if (lit) od += ext[c] * cs[k];
              }
              if (se <= 1e-12) continue;
              const e = Math.exp(-se * dt),
                sum = (T[l] * ss * (1 - e)) / se;
              T[l] *= e;
              F[l] += sum;
              if (lit) L[l] += (sum * Math.exp(-od)) / (4 * PI);
            }
          }
          if (ground && sunAt(Rb, clamp((r * muS + d * nu) / Rb, -1, 1))) {
            const g = (Math.max(0, (r * muS + d * nu) / Rb) * albedo) / PI;
            for (let l = 0; l < n; l++) {
              let od = 0;
              for (let k = 0; k < P; k++) od += ext[k * n + l] * cs[k];
              L[l] += T[l] * g * Math.exp(-od);
            }
          }
        }
      // Every later bounce is the one before times the same factor: a geometric series.
      for (let k = 0; k < P; k++) dens[k] = m.parts[k].density(r - m.R);
      const c = (j * w + i) * 4,
        N = dirs * dirs;
      let sum = 0;
      for (let l = 0; l < n; l++) for (let k = 0; k < P; k++) sum += sca[k * n + l] * dens[k];
      // A weighted mean over wavelengths, so no weight may be below 0: with the negative lobes of sRGB and a star with little blue,
      // the sums change sign and blue came out black.
      for (let ch = 0; ch < 3; ch++) {
        let v = 0,
          s = 0;
        for (let l = 0; l < n; l++) {
          let ss = 0;
          for (let k = 0; k < P; k++) ss += sca[k * n + l] * (sum > 1e-12 ? dens[k] : 1);
          v += (seen[l * 3 + ch] * ss * (L[l] / N)) / (1 - Math.min(0.999, F[l] / N));
          s += seen[l * 3 + ch] * ss;
        }
        out[c + ch] = s > 0 ? v / s : 0; // weighted so that the colour of the scattering times this is right
      }
      out[c + 3] = 1;
    }
  }
  return out;
}

/** { transmittance, multiple }: Float32Array RGBA in the layout above. */
export function computeTables(m: Medium, { steps = 96, msDirs = 8, msSteps = 24 } = {}): AirTables {
  const q = prepare(m),
    { n, P, ext, W } = q,
    [w, h] = TRANS_SIZE,
    col = columns(m, q, steps),
    trans = new Float32Array(w * h * 4),
    t = new Float64Array(n);
  for (let c = 0; c < w * h; c++) {
    for (let l = 0; l < n; l++) {
      let od = 0;
      for (let k = 0; k < P; k++) od += ext[k * n + l] * col[c * P + k];
      t[l] = Math.exp(-od);
    }
    for (let ch = 0; ch < 3; ch++) {
      let v = 0;
      for (let l = 0; l < n; l++) v += W[l * 3 + ch] * t[l];
      trans[c * 4 + ch] = Math.max(0, v);
    }
    trans[c * 4 + 3] = 1;
  }
  return { transmittance: trans, multiple: multiple(m, q, col, msDirs, msSteps) };
}

// The GLSL lookups below, in JavaScript (for tests and for light on the CPU).
const read = (data: Float32Array, u: number, v: number, [w, h]: Size) => {
  const at = place(u, v, w, h, new Float64Array(8));
  return toTriple(
    [0, 1, 2].map(
      (k) =>
        data[at[0] * 4 + k] * at[4] +
        data[at[1] * 4 + k] * at[5] +
        data[at[2] * 4 + k] * at[6] +
        data[at[3] * 4 + k] * at[7],
    ),
  );
};
export function sampleT(tables: AirTables, R: number, top: number, z: number, mu: number): Triple {
  const Rb = R + AIR_BASE,
    Rt = R + top;
  let r = Math.max(Rb, R + z);
  if (r > Rt) {
    const p = r * Math.sqrt(Math.max(0, 1 - mu * mu));
    if (mu >= 0 || p >= Rt) return [1, 1, 1];
    r = Rt;
    mu = -Math.sqrt(1 - (p / Rt) ** 2);
  }
  mu = Math.max(mu, -Math.sqrt(Math.max(0, 1 - (Rb / r) ** 2)));
  return read(tables.transmittance, ...transUV(Rb, Rt, r, mu), TRANS_SIZE);
}
export const sampleMS = (tables: AirTables, top: number, z: number, muS: number) =>
  read(
    tables.multiple,
    0.5 + 0.5 * Math.sign(muS) * Math.sqrt(Math.abs(muS)),
    Math.sqrt(clamp((z - AIR_BASE) / (top - AIR_BASE), 0, 1)),
    MS_SIZE,
  );

// Both tables go to the graphics card in one picture, because the terrain has few texture places left: transmittance on top, multiple scattering below it.
export const ATLAS_SIZE: Size = [TRANS_SIZE[0], TRANS_SIZE[1] + MS_SIZE[1]];
export function atlas({ transmittance, multiple }: AirTables) {
  const [W, H] = ATLAS_SIZE,
    out = new Float32Array(W * H * 4);
  out.set(transmittance);
  for (let j = 0; j < MS_SIZE[1]; j++)
    out.set(multiple.subarray(j * MS_SIZE[0] * 4, (j + 1) * MS_SIZE[0] * 4), (TRANS_SIZE[1] + j) * W * 4);
  return out;
}
const F = (x: number) => x.toFixed(6),
  cell = ([w, h]: Size, row: number) =>
    `vec2(${F(0.5 / ATLAS_SIZE[0])}, ${F((row + 0.5) / ATLAS_SIZE[1])}) + x * vec2(${F((w - 1) / ATLAS_SIZE[0])}, ${F((h - 1) / ATLAS_SIZE[1])})`;
/** Needs uR and uTop to be declared before it. Gives airT(h, mu) and airMS(h, muS). */
export const AIR_TABLE_GLSL = `
uniform sampler2D uAirTab;
vec3 airT(float h, float mu){
  float Rb = uR + ${F(AIR_BASE)}, Rt = uR + uTop, r = max(Rb, uR + h);
  bool free = false; // above the air, and not looking down into it
  if (r > Rt) { float p = r * sqrt(max(0., 1. - mu*mu)); free = mu >= 0. || p >= Rt; r = Rt; mu = -sqrt(max(0., (Rt - p) * (Rt + p))) / Rt; }
  float rho = sqrt(max(0., (r - Rb) * (r + Rb))), H = sqrt((Rt - Rb) * (Rt + Rb)); mu = max(mu, -rho / r);
  float d = max(0., sqrt(max(0., (Rt - r) * (Rt + r) + r*r*mu*mu)) - r * mu), lo = Rt - r;
  vec2 x = clamp(vec2((d - lo) / (rho + H - lo), rho / H), 0., 1.);
  return free ? vec3(1.) : texture2DLodEXT(uAirTab, ${cell(TRANS_SIZE, 0)}, 0.).rgb;
}
vec3 airMS(float h, float muS){
  vec2 x = vec2(.5 + .5 * sign(muS) * sqrt(abs(muS)), sqrt(clamp((h - (${F(AIR_BASE)})) / (uTop - (${F(AIR_BASE)})), 0., 1.)));
  return texture2DLodEXT(uAirTab, ${cell(MS_SIZE, TRANS_SIZE[1])}, 0.).rgb;
}
`;
/** Takes the place of sunT in shaders.js: the same soft edge of the ground, the same uLit and airless case. Eclipses (`ecl`) stay outside. */
export const AIR_SUNT_GLSL = `
vec3 sunT(float h, float mu){
  float r = uR + h, s = sqrt(max(0., 1. - mu*mu)), tangent = mu < 0. ? h - r * mu*mu / (1. + s) : 1e3;
  float open = smoothstep(-.0012 * uR, .0004 * uR, tangent); if (open <= 0.) return vec3(0.);
  if (uHas < .5) return vec3(open * uLit);
  return uLit * open * airT(h, mu);
}
`;
