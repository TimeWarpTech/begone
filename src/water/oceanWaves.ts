// The waves of the sea, from deep water to the beach: dispersion, shoaling, refraction, breaking. Pure module: no Babylon, no DOM, runs in Node.
// Local frame: metres, x and z level, y up, 0 = mean sea level. Directions are radians from +x towards +z, the way the waves travel.
// Every formula that runs on the card (OCEAN_GLSL, at the end) is the twin of one here: change both.
//
// Sources: linear wave theory (Airy) for dispersion, orbits and shoaling; Fenton & McKee 1990 for the wavelength; the eikonal equation
// |grad phase| = k(depth) for refraction; McCowan 1894 (H/h = 0.78) and Miche 1944 (H/L = 0.142 tanh kh) for breaking; Iribarren number
// for the kind of breaker (Battjes 1974). The shape near breaking (skew, lean) is fitted by eye, not a solution of the flow.
// Micro ripples are not here: they are water.js (detailWaves / WATER_DETAIL_GLSL), which only tilt the light.

import { clamp, smooth } from '#core/math.ts';
import type { Bathymetry, BathymetryField, Random, Sea, SeaState, SeaWave } from '#underwater/types.ts';
import type { CachedSea, OceanSea, PackedSea, Particle, SeaOptions, WaterSample, WaveBuffers } from './types.ts';

const G = 9.81,
  TAU = 2 * Math.PI,
  F = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

const N_SWELL = 6,
  N_MID = 5,
  N_WIND = 5;
export const N_WAVES = N_SWELL + N_MID + N_WIND;
const HMIN = 0.05; // depth used in the formulas where there is hardly any water

/** Wavenumber of a wave of angular frequency `o` in water `h` deep: Fenton & McKee, then one step of Newton. */
export function wavenumber(o: number, h: number) {
  const d = Math.max(h, HMIN),
    k0 = (o * o) / G,
    k = k0 / Math.tanh((k0 * d) ** 0.75) ** (2 / 3),
    t = Math.tanh(Math.min(20, k * d));
  return k - (k * t - k0) / (t + k * d * (1 - t * t));
}
/** Speed of the energy. */
const groupSpeed = (o: number, k: number, h: number) => {
  const kd = Math.min(20, k * Math.max(h, HMIN));
  return ((0.5 * o) / k) * (1 + (4 * kd) / (Math.exp(2 * kd) - Math.exp(-2 * kd)));
};
/** How much higher a wave is at this depth than in deep water (energy flux kept). */
const shoal = (o: number, k: number, h: number) => Math.min(2.5, Math.sqrt((0.5 * G) / o / groupSpeed(o, k, h)));

function random(seed: number): Random {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * state: { height (significant, m), period (s), dir, windSpeed (m/s), windDir }.
 * options: gamma (breaker index on a flat bed), gammaSlope (its growth per unit slope), gammaMax, gammaStable (H/h left in a long broken wave),
 * mono (one wave only, for checks). `sea.origin` [x, z]: where the local frame is in a fixed one, so nothing jumps when the integrator moves it.
 */
export function makeSea(state: SeaState, seed = 1, options: SeaOptions = {}): OceanSea {
  const rnd = random(seed),
    U = Math.max(0, state.windSpeed ?? 0),
    H = Math.max(0, state.height),
    T = clamp(state.period || 8, 2, 25);
  const windH = options.mono ? 0 : Math.min(0.6 * H, (0.21 * U * U) / G),
    longE = (H * H - windH * windH) / 8,
    windE = (windH * windH) / 8; // energy as sum of a^2
  const peak = clamp(0.73 * U, 1.2, 0.65 * T); // Pierson & Moskowitz
  const waves: SeaWave[] = [];
  const band = (cls: number, periods: number[], spread: number, dir: number, energy: number, weight: number[]) => {
    const set = periods.map((p, i) => {
      const o = TAU / (p * (1 + (options.mono ? 0 : 0.02 * (rnd() - 0.5)))),
        turn = (i ? ((i * 0.618034 + rnd() * 0.3) % 1) * 2 - 1 : 0) * spread;
      return { cls, o, dir: dir + turn, w: weight[i] * (0.8 + 0.4 * rnd()), ph: rnd() * TAU };
    });
    const sum = set.reduce((s, w) => s + w.w * w.w, 0);
    for (const w of set) {
      const a = sum ? Math.sqrt(energy / sum) * w.w : 0,
        k = (w.o * w.o) / G;
      waves.push({ cls, o: w.o, dir: w.dir, a: Math.min(a, 0.13 / k), k, ph: w.ph });
    }
  };
  const one = options.mono ? 0 : 1;
  band(
    0,
    [1, 0.927, 1.083, 0.962, 1.041, 0.883].map((f) => f * T),
    0.2,
    state.dir,
    longE * (one ? 0.82 : 1),
    one ? [1, 0.75, 0.65, 0.55, 0.5, 0.35] : [1, 0, 0, 0, 0, 0],
  );
  band(
    1,
    [0.737, 0.659, 0.578, 0.513, 0.449].map((f) => f * T),
    0.5,
    state.dir,
    longE * 0.18 * one,
    [1, 0.8, 0.65, 0.5, 0.4],
  );
  band(
    2,
    [1.13, 0.89, 0.71, 0.53, 0.39].map((f) => f * peak),
    1.0,
    state.windDir ?? state.dir,
    windE,
    [1, 0.75, 0.55, 0.35, 0.22],
  );
  const ref = [TAU / T, TAU / (0.62 * T), TAU / peak];
  return {
    state: { ...state },
    waves,
    ref,
    dir: state.dir,
    windDir: state.windDir ?? state.dir,
    origin: [0, 0],
    fields: new WeakMap(),
    gamma: options.gamma ?? 0.78,
    gammaSlope: options.gammaSlope ?? 2,
    gammaMax: options.gammaMax ?? 1.2,
    gammaStable: options.gammaStable ?? 0.5,
  };
}

/** H/h at which a wave breaks on a bed of this slope (rise per metre along the way it travels). */
export const breakerGamma = (sea: Pick<OceanSea, 'gamma' | 'gammaSlope' | 'gammaMax'>, slope: number) =>
  Math.min(sea.gammaMax, sea.gamma + sea.gammaSlope * Math.max(0, slope - 0.02));
/** By the Iribarren number with the deep-water wavelength. */
export function breakerType(slope: number, H: number, period: number) {
  const xi = Math.max(0, slope) / Math.sqrt(Math.max(1e-3, H) / ((G * period * period) / TAU));
  return xi < 0.5 ? 'spilling' : xi < 3.3 ? 'plunging' : 'surging';
}

// ---------- the bed: depth, the phase that shallow water adds, and the turning of the waves ----------
/** Solves |grad p| = k on the grid, from the sides the waves come in by (fast sweeping). */
function eikonal(k: Float64Array, n: number, cell: number, dx: number, dz: number, k0: number, X: number, Z: number) {
  const p = new Float64Array(n * n).fill(1e18),
    fixed = new Uint8Array(n * n);
  const enter = (i: number, j: number) => {
    const q = j * n + i;
    p[q] = k0 * (dx * (X + i * cell) + dz * (Z + j * cell));
    fixed[q] = 1;
  };
  for (let m = 0; m < n; m++) {
    if (dx > 0.05) enter(0, m);
    if (dx < -0.05) enter(n - 1, m);
    if (dz > 0.05) enter(m, 0);
    if (dz < -0.05) enter(m, n - 1);
  }
  for (let round = 0; round < 2; round++)
    for (let s = 0; s < 4; s++)
      for (let jj = 0; jj < n; jj++)
        for (let ii = 0; ii < n; ii++) {
          const i = s & 1 ? n - 1 - ii : ii,
            j = s & 2 ? n - 1 - jj : jj,
            q = j * n + i;
          if (fixed[q]) continue;
          const a = Math.min(i > 0 ? p[q - 1] : 1e18, i < n - 1 ? p[q + 1] : 1e18),
            b = Math.min(j > 0 ? p[q - n] : 1e18, j < n - 1 ? p[q + n] : 1e18),
            f = k[q] * cell;
          const v =
            Math.abs(a - b) >= f ? Math.min(a, b) + f : 0.5 * (a + b + Math.sqrt(2 * f * f - (a - b) * (a - b)));
          if (v < p[q]) p[q] = v;
        }
  return p;
}

/** Where rays cross behind a shoal the first arrival leaves a sharp crease; diffraction rounds it. [1 2 1] along each axis, level slopes kept. */
function soften(e: Float64Array, n: number, passes: number) {
  const line = new Float64Array(n);
  for (let p = 0; p < passes; p++)
    for (const [step, next] of [
      [1, n],
      [n, 1],
    ])
      for (let l = 0; l < n; l++) {
        for (let m = 0; m < n; m++) line[m] = e[l * next + m * step];
        for (let m = 1; m < n - 1; m++) e[l * next + m * step] = 0.25 * (line[m - 1] + 2 * line[m] + line[m + 1]);
      }
}

/**
 * What the waves need to know of a bathymetry, once: two RGBA float grids, also the two textures of the card.
 * a: [depth, extra phase of swell, of mid waves, of wind waves]; b: [turn of swell (rad), turn of mid waves, refraction factor, slope towards the shallows].
 */
const isOcean = (sea: Sea): sea is OceanSea => 'ref' in sea;
/** A Sea as other modules hold it, with all that makeSea put in it. */
function oceanSea(sea: Sea): OceanSea {
  if (!isOcean(sea)) throw new Error('Not a sea made by makeSea');
  return sea;
}

export function prepare(of: Sea, bathy: Bathymetry): BathymetryField {
  const sea = oceanSea(of);
  let f = sea.fields.get(bathy);
  if (f) return f;
  const { size: n, cell, x0, z0, data } = bathy,
    a = new Float32Array(n * n * 4),
    b = new Float32Array(n * n * 4);
  const X = x0 + sea.origin[0],
    Z = z0 + sea.origin[1],
    at = (i: number, j: number) => data[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
  const diff = (get: (i: number, j: number) => number, i: number, j: number) => [
    (get(Math.min(n - 1, i + 1), j) - get(Math.max(0, i - 1), j)) / (cell * (i > 0 && i < n - 1 ? 2 : 1)),
    (get(i, Math.min(n - 1, j + 1)) - get(i, Math.max(0, j - 1))) / (cell * (j > 0 && j < n - 1 ? 2 : 1)),
  ];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[(j * n + i) * 4] = at(i, j);
  for (let c = 0; c < 3; c++) {
    const dir = c === 2 ? sea.windDir : sea.dir,
      dx = Math.cos(dir),
      dz = Math.sin(dir),
      o = sea.ref[c],
      k0 = (o * o) / G,
      k = new Float64Array(n * n);
    for (let q = 0; q < n * n; q++) k[q] = wavenumber(o, Math.max(0.3, data[q]));
    const p = eikonal(k, n, cell, dx, dz, k0, X, Z),
      e = new Float64Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) e[j * n + i] = p[j * n + i] - k0 * (dx * (X + i * cell) + dz * (Z + j * cell));
    soften(e, n, Math.round((6 / cell) ** 2 * 2));
    const extra = (i: number, j: number) => e[j * n + i];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const q = (j * n + i) * 4;
        a[q + 1 + c] = extra(i, j);
        if (c === 2) continue;
        const g = diff(extra, i, j),
          lx = k0 * dx + g[0],
          lz = k0 * dz + g[1],
          l = Math.hypot(lx, lz) || 1,
          ux = lx / l,
          uz = lz / l;
        // crests only swing within a right angle of where they came from
        b[q + c] = clamp(Math.atan2(dx * uz - dz * ux, dx * ux + dz * uz), -1.4, 1.4);
        if (c) continue;
        const h = diff(at, i, j),
          steep = Math.hypot(h[0], h[1]);
        b[q + 3] = -(h[0] * ux + h[1] * uz);
        let kr = 1;
        if (steep > 0.002) {
          const cos0 = -(dx * h[0] + dz * h[1]) / steep,
            cos = -(ux * h[0] + uz * h[1]) / steep;
          if (cos0 > 0.1 && cos > 0.1)
            kr = 1 + (clamp(Math.sqrt(cos0 / cos), 0.6, 1.3) - 1) * smooth(0.002, 0.01, steep);
        }
        b[q + 2] = kr;
      }
  }
  f = { size: n, cell, x0, z0, a, b };
  sea.fields.set(bathy, f);
  return f;
}

/** Bilinear, held at the edges. */
function read(f: BathymetryField, grid: Float32Array, x: number, z: number, out: number[]) {
  const n = f.size,
    u = clamp((x - f.x0) / f.cell, 0, n - 1.001),
    v = clamp((z - f.z0) / f.cell, 0, n - 1.001),
    i = Math.floor(u),
    j = Math.floor(v),
    s = u - i,
    t = v - j,
    q = (j * n + i) * 4;
  for (let c = 0; c < 4; c++)
    out[c] =
      (grid[q + c] * (1 - s) + grid[q + 4 + c] * s) * (1 - t) +
      (grid[q + n * 4 + c] * (1 - s) + grid[q + n * 4 + 4 + c] * s) * t;
  return out;
}

/** What the card gets every frame. A: [wave vector x, z (deep), phase now, frequency]; B: [amplitude, class, extra-phase factor, 0]. */
export function packSea(
  of: Sea,
  t: number,
  out: WaveBuffers = { A: new Float32Array(N_WAVES * 4), B: new Float32Array(N_WAVES * 4) },
): PackedSea {
  const sea = oceanSea(of);
  sea.waves.forEach((w, i) => {
    const kx = w.k * Math.cos(w.dir),
      kz = w.k * Math.sin(w.dir);
    out.A.set([kx, kz, (w.ph - w.o * t + kx * sea.origin[0] + kz * sea.origin[1]) % TAU, w.o], i * 4);
    out.B.set([w.a, w.cls, w.o / sea.ref[w.cls], 0], i * 4);
  });
  return Object.assign(out, {
    ref: sea.ref,
    dir: [Math.cos(sea.dir), Math.sin(sea.dir)],
    windDir: [Math.cos(sea.windDir), Math.sin(sea.windDir)],
    gamma: [sea.gamma, sea.gammaSlope, sea.gammaMax, sea.gammaStable],
  });
}

// ---------- the surface ----------
const A_ = [0, 0, 0, 0],
  B_ = [0, 0, 0, 0];
const SHORT = new Float64Array(N_WAVES * 6); // a, k, cos, sin, direction of each shorter wave

// Wavenumber and shoaling of each wave of a sea, tabled over the logarithm of the depth: what makes samplePosition cheap.
const ROWS = 1024,
  HMAX = 500,
  PER_LOG = (ROWS - 1) / Math.log(HMAX / HMIN),
  COLS = (N_WAVES + 1) * 2;
function tabled(sea: OceanSea, u: PackedSea) {
  if (sea.table) return sea.table;
  const T = new Float64Array(ROWS * COLS);
  sea.table = T;
  for (let r = 0; r < ROWS; r++)
    for (let i = 0; i <= N_WAVES; i++) {
      const h = HMIN * Math.exp(r / PER_LOG),
        o = i < N_WAVES ? u.A[i * 4 + 3] : u.ref[0],
        k = wavenumber(o, h);
      T[r * COLS + i * 2] = k;
      T[r * COLS + i * 2 + 1] = shoal(o, k, h);
    }
  return T;
}

/** Where the particle that rests at (x, z) is at the moment of `u` (a packSea), and the state of the wave there. T: a table of tabled(), or null for the exact formulas. */
function surface(
  u: PackedSea,
  f: BathymetryField,
  x: number,
  z: number,
  dt: number,
  T: Float64Array | null = null,
): Particle {
  read(f, f.a, x, z, A_);
  read(f, f.b, x, z, B_);
  const h = A_[0],
    turn0 = B_[0],
    turn1 = B_[1],
    kr = B_[2],
    slope = B_[3],
    o0 = u.ref[0];
  let at = 0,
    blend = 0;
  if (T) {
    const v = clamp(Math.log(Math.max(h, HMIN) / HMIN) * PER_LOG, 0, ROWS - 1.001),
      r = Math.floor(v);
    at = r * COLS;
    blend = v - r;
  }
  const tab = (table: Float64Array, c: number) => table[at + c] + (table[at + COLS + c] - table[at + c]) * blend;
  const k = T ? tab(T, N_WAVES * 2) : wavenumber(o0, h),
    ks = T ? tab(T, N_WAVES * 2 + 1) : shoal(o0, k, h);
  const c0 = Math.cos(turn0),
    s0 = Math.sin(turn0),
    d0x = u.dir[0] * c0 - u.dir[1] * s0,
    d0z = u.dir[0] * s0 + u.dir[1] * c0;
  const c1 = Math.cos(turn1),
    s1 = Math.sin(turn1);
  let zx = 0,
    zy = 0,
    mx = 0,
    my = 0,
    n = 0;
  for (let i = 0; i < N_WAVES; i++) {
    const a0 = u.B[i * 4],
      cls = u.B[i * 4 + 1];
    if (a0 <= 0) continue;
    const o = u.A[i * 4 + 3],
      ki = T ? tab(T, i * 2) : wavenumber(o, h),
      a = a0 * (T ? tab(T, i * 2 + 1) : shoal(o, ki, h)) * (cls < 2 ? kr : 1);
    const th = u.A[i * 4] * x + u.A[i * 4 + 1] * z + A_[1 + cls] * u.B[i * 4 + 2] + u.A[i * 4 + 2] - o * dt,
      c = Math.cos(th),
      s = Math.sin(th);
    if (cls === 0) {
      zx += a * c;
      zy += a * s;
    } else {
      if (cls === 1) {
        mx += a * c;
        my += a * s;
      }
      const len = Math.sqrt(u.A[i * 4] * u.A[i * 4] + u.A[i * 4 + 1] * u.A[i * 4 + 1]),
        dx = u.A[i * 4] / len,
        dz = u.A[i * 4 + 1] / len;
      SHORT[n] = a;
      SHORT[n + 1] = ki;
      SHORT[n + 2] = c;
      SHORT[n + 3] = s;
      SHORT[n + 4] = cls === 1 ? dx * c1 - dz * s1 : dx;
      SHORT[n + 5] = cls === 1 ? dx * s1 + dz * c1 : dz;
      n += 6;
    }
  }
  // Height of the wave here, and where it stands against the breaking limit.
  const amp = Math.hypot(zx, zy),
    H = 2 * Math.hypot(amp, Math.hypot(mx, my));
  const gamma = Math.min(u.gamma[2], u.gamma[0] + u.gamma[1] * Math.max(0, slope - 0.02)),
    ratio = h > 0 ? H / (gamma * h) : H > 0 ? 9 : 0;
  let age = 0,
    limit = gamma * Math.max(0, h);
  if (ratio > 1 && h > 0) {
    let hb = H / gamma;
    for (let i = 0; i < 3; i++) hb = ((H / ks) * shoal(o0, wavenumber(o0, hb), hb)) / gamma;
    hb = Math.max(hb, h);
    age = (hb - h) / Math.max(0.01, slope) / Math.sqrt(G * Math.max(HMIN, 0.5 * (h + hb)));
    limit = h * (u.gamma[3] + (gamma - u.gamma[3]) * Math.exp((-age * o0) / 3));
  }
  const keep = H > limit ? limit / H : 1,
    A = amp * keep,
    r = h > 0 ? ratio : 0;
  // Shape of the long wave: near the limit the front shortens, the crest narrows and leans ahead.
  const shallow = smooth(0.3, 1, r),
    coth = 1 / Math.tanh(Math.min(20, k * Math.max(h, HMIN))),
    akc = A * k * coth;
  const beta = 0.62 * shallow,
    nu = 0.42 * shallow,
    rho = Math.hypot(nu, beta),
    al = Math.atan2(beta, nu),
    b2 = 0.2 * shallow,
    lm = smooth(0.6, 1, r) * (0.45 + 0.55 * Math.exp(-age / 2));
  const th = amp > 1e-9 ? Math.atan2(zy, zx) : 0,
    phi = th + nu * Math.sin(th) + beta * (1 - Math.cos(th)),
    c = Math.cos(phi),
    s = Math.sin(phi);
  // taking the mean away keeps the water level where it was (Bessel J1, J2 to the order needed)
  const mean =
    -(rho / 2 - rho ** 3 / 16) * Math.cos(al + beta) +
    b2 * ((rho * rho) / 2 - rho ** 4 / 6) * Math.cos(2 * (al + beta));
  const q = 0.5 * (1 + c),
    lean = ((lm * Math.max(0, 0.68 - 0.5 * akc)) / (k * (1 + beta + nu))) * smooth(0, 0.05, A);
  const along = -Math.min(A * coth, 0.8 / (k * (1 + nu + 0.5 * beta))) * s + lean * (q * q * q * q - 0.27);
  let y = A * (c + b2 * Math.cos(2 * phi) - mean),
    px = x + d0x * along,
    pz = z + d0z * along;
  // The shorter waves ride on top; in the surf they are worn down.
  const calm = keep * (1 - 0.7 * smooth(0.5, 1, r));
  let squeeze = 0,
    ride = 0;
  for (let j = 0; j < n; j += 6) {
    const ki = SHORT[j + 1],
      co = SHORT[j + 2],
      si = SHORT[j + 3];
    const e = Math.min(SHORT[j] * calm, 0.14 / ki),
      side = Math.min(e / Math.tanh(Math.min(20, ki * Math.max(h, HMIN))), 0.3 / ki);
    y += e * co;
    ride += e * co;
    px -= SHORT[j + 4] * side * si;
    pz -= SHORT[j + 5] * side * si;
    squeeze += side * ki * co;
  }
  if (h > 0) y = Math.max(y, -0.95 * h);
  else y = 0;
  // Breaking: the depth, the steepness (Miche), the water outrunning the wave, the surface squeezed together. The worst of them counts.
  const steep = (H * keep * k) / (TAU * 0.142 * Math.tanh(Math.min(20, k * Math.max(h, HMIN))));
  // the shorter waves under a crest decide where along it the breaking begins
  const rb = r + (h > 0 ? (2.2 * ride) / (gamma * h) : 0);
  const unstable = h > 0 ? Math.max(smooth(0.85, 1.02, rb), smooth(0.75, 1.05, steep), smooth(0.6, 0.95, akc)) : 0;
  const front = smooth(0.25, 0.9, Math.cos(phi - 0.5 * smooth(0, 1.5, age)));
  const breaking = Math.max(unstable * front, h > 0 ? smooth(0.45, 0.8, squeeze + akc * c * 0.5) : 0);
  return { x: px, y, z: pz, H: H * keep, h, c: o0 / k, breaking, age, dirx: d0x, dirz: d0z };
}

const EPS = 0.05,
  TICK = 0.02;
/**
 * The water particle whose resting place is (x, z), at time t (seconds): position, normal, velocity of the water, height H of the wave there,
 * depth h, phase speed c, breaking 0..1, age since it broke (s), direction of travel. `c` is the speed for a thrown lip; (vx, vy, vz) the orbit.
 */
export function sample(of: Sea, bathy: Bathymetry, x: number, z: number, t: number): WaterSample {
  const sea = oceanSea(of),
    f = prepare(sea, bathy);
  sea.scratch ??= { A: new Float32Array(N_WAVES * 4), B: new Float32Array(N_WAVES * 4) };
  const u = packSea(sea, t, sea.scratch);
  const p = surface(u, f, x, z, 0),
    ax = surface(u, f, x + EPS, z, 0),
    az = surface(u, f, x, z + EPS, 0),
    later = surface(u, f, x, z, TICK);
  const ux = ax.x - p.x,
    uy = ax.y - p.y,
    uz = ax.z - p.z,
    wx = az.x - p.x,
    wy = az.y - p.y,
    wz = az.z - p.z;
  const nx = wy * uz - wz * uy,
    ny = wz * ux - wx * uz,
    nz = wx * uy - wy * ux,
    l = Math.hypot(nx, ny, nz) || 1;
  return {
    x: p.x,
    y: p.y,
    z: p.z,
    nx: nx / l,
    ny: ny / l || 1,
    nz: nz / l,
    vx: (later.x - p.x) / TICK,
    vy: (later.y - p.y) / TICK,
    vz: (later.z - p.z) / TICK,
    H: p.H,
    h: p.h,
    c: p.c,
    breaking: p.breaking,
    age: p.age,
    dirx: p.dirx,
    dirz: p.dirz,
  };
}
/**
 * The same as sample() without the normal and the velocity of the water, for about a thirtieth of the cost (a tabled dispersion, one point
 * instead of four): for who asks in hundreds. Also reachable as sample.position, so it travels with sample.
 */
export function samplePosition(of: Sea, bathy: Bathymetry, x: number, z: number, t: number): Particle {
  const sea = oceanSea(of),
    f = prepare(sea, bathy);
  // t: NaN, so it is filled below before anyone reads it
  const fresh = (): CachedSea => ({
    A: new Float32Array(N_WAVES * 4),
    B: new Float32Array(N_WAVES * 4),
    ref: [],
    dir: [],
    windDir: [],
    gamma: [],
    t: Number.NaN,
    ox: 0,
    oz: 0,
  });
  sea.packed ??= fresh();
  const u = sea.packed;
  if (u.t !== t || u.ox !== sea.origin[0] || u.oz !== sea.origin[1]) {
    packSea(sea, t, u);
    u.t = t;
    u.ox = sea.origin[0];
    u.oz = sea.origin[1];
  }
  return surface(u, f, x, z, 0, tabled(sea, u));
}
sample.position = samplePosition;
/** The sample of the water that is at (x, z) now: for boats and swimmers. */
export function heightAt(sea: Sea, bathy: Bathymetry, x: number, z: number, t: number) {
  let rx = x,
    rz = z;
  for (let i = 0; i < 4; i++) {
    const p = sample(sea, bathy, rx, rz, t);
    rx += (x - p.x) * 0.8;
    rz += (z - p.z) * 0.8;
  }
  return sample(sea, bathy, rx, rz, t);
}

// ---------- GLSL (ES 1.0, needs highp; 8 texture reads in the vertex shader per point) ----------
/**
 * Uniforms: uOwA, uOwB, uOwRef (vec3), uOwDir, uOwGamma (vec4) from packSea; uOwBedA, uOwBedB: float textures of prepare().a and .b, NEAREST;
 * uOwGrid: (x0, z0, cell, size). Call oceanSample(rest.xz, 0.) for the point, oceanNormal for its normal (two more calls).
 */
export const OCEAN_GLSL = `
#define OW_N ${N_WAVES}
uniform vec4 uOwA[OW_N], uOwB[OW_N], uOwDir, uOwGamma, uOwGrid; uniform vec3 uOwRef; uniform sampler2D uOwBedA, uOwBedB;
// Always 0, which the compiler cannot know: Direct3D writes out loops of a fixed length, and three samples of the sea then take 20 s to compile.
#define OW_HOLD (uOwGrid.w < 0. ? 1 : 0)
struct Ocean { vec3 pos; float H, h, c, breaking, age; vec2 dir; };
float owK(float o, float h){
  float d = max(h, ${F(HMIN)}), k0 = o * o / ${F(G)}, k = k0 / pow(owTanh(pow(k0 * d, .75)), ${F(2 / 3)}), t = owTanh(k * d);
  return k - (k * t - k0) / (t + k * d * (1. - t * t));
}
float owShoal(float o, float k, float h){ float kd = min(20., k * max(h, ${F(HMIN)})); return min(2.5, sqrt(.5 * ${F(G)} / o / (.5 * o / k * (1. + 4. * kd / (exp(2. * kd) - exp(-2. * kd)))))); }
vec4 owRead(sampler2D tex, vec2 at){
  float n = uOwGrid.w; vec2 u = clamp((at - uOwGrid.xy) / uOwGrid.z, 0., n - 1.001), i = floor(u), s = u - i, a = (i + .5) / n; float e = 1. / n;
  return mix(mix(texture2D(tex, a), texture2D(tex, a + vec2(e, 0.)), s.x), mix(texture2D(tex, a + vec2(0., e)), texture2D(tex, a + vec2(e, e)), s.x), s.y);
}
// Size of a mesh cell here, metres: the card leaves out of the shape the short waves a mesh this coarse cannot hold (they would sparkle). 0 = all, as sample().
float owFoot = 0.;
vec2 owTurn(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(d.x * c - d.y * s, d.x * s + d.y * c); }
Ocean oceanSample(vec2 rest, float dt){
  vec4 A = owRead(uOwBedA, rest), B = owRead(uOwBedB, rest); float h = A.x, o0 = uOwRef.x, k = owK(o0, h), ks = owShoal(o0, k, h);
  vec2 d0 = owTurn(uOwDir.xy, B.x), Z = vec2(0.), M = vec2(0.), move = vec2(0.); float ride = 0., squeeze = 0.;
  // the short waves are summed before their wearing down is known: so their sums go without it, and it is applied after
  vec4 short_[OW_N - ${N_SWELL}]; vec3 more[OW_N - ${N_SWELL}];
  for (int i = 0; i < OW_N + OW_HOLD; i++) {
    vec4 w = uOwA[i], q = uOwB[i];
    float o = w.w, ki = owK(o, h), a = q.x * owShoal(o, ki, h) * (q.y < 1.5 ? B.z : 1.);
    float th = dot(w.xy, rest) + (q.y < .5 ? A.y : q.y < 1.5 ? A.z : A.w) * q.z + w.z - o * dt, c = cos(th), s = sin(th);
    if (i < ${N_SWELL}) Z += a * vec2(c, s);
    else {
      vec2 d = w.xy / length(w.xy);
      if (q.y < 1.5) { M += a * vec2(c, s); d = owTurn(d, B.y); }
      short_[i - ${N_SWELL}] = vec4(a, ki, c, s); more[i - ${N_SWELL}] = vec3(d, 0.);
    }
  }
  float amp = length(Z), H = 2. * length(vec2(amp, length(M)));
  float slope = B.w, gamma = min(uOwGamma.z, uOwGamma.x + uOwGamma.y * max(0., slope - .02)), ratio = h > 0. ? H / (gamma * h) : H > 0. ? 9. : 0.;
  float age = 0., limit = gamma * max(0., h);
  if (ratio > 1. && h > 0.) {
    float hb = H / gamma; for (int i = 0; i < 3 + OW_HOLD; i++) hb = H / ks * owShoal(o0, owK(o0, hb), hb) / gamma;
    hb = max(hb, h); age = (hb - h) / max(.01, slope) / sqrt(${F(G)} * max(${F(HMIN)}, .5 * (h + hb)));
    limit = h * (uOwGamma.w + (gamma - uOwGamma.w) * exp(-age * o0 / 3.));
  }
  float keep = H > limit ? limit / H : 1., Am = amp * keep, r = h > 0. ? ratio : 0.;
  float shallow = smoothstep(.3, 1., r), th0 = owTanh(k * max(h, ${F(HMIN)})), coth = 1. / th0, akc = Am * k * coth;
  float beta = .62 * shallow, nu = .42 * shallow, rho = length(vec2(nu, beta)), al = nu > 0. ? atan(beta, nu) : 0., b2 = .2 * shallow, lm = smoothstep(.6, 1., r) * (.45 + .55 * exp(-age / 2.));
  float th = amp > 1e-9 ? atan(Z.y, Z.x) : 0., phi = th + nu * sin(th) + beta * (1. - cos(th)), c = cos(phi), s = sin(phi);
  float mean = -(rho / 2. - rho * rho * rho / 16.) * cos(al + beta) + b2 * (rho * rho / 2. - rho * rho * rho * rho / 6.) * cos(2. * (al + beta));
  float q = .5 * (1. + c), lean = lm * max(0., .68 - .5 * akc) / (k * (1. + beta + nu)) * smoothstep(0., .05, Am);
  float along = -min(Am * coth, .8 / (k * (1. + nu + .5 * beta))) * s + lean * (q * q * q * q - .27);
  float y = Am * (c + b2 * cos(2. * phi) - mean); vec2 p = rest + d0 * along;
  float calm = keep * (1. - .7 * smoothstep(.5, 1., r));
  for (int i = 0; i < OW_N - ${N_SWELL} + OW_HOLD; i++) {
    vec4 v = short_[i]; float e = min(v.x * calm, .14 / v.y), side = min(e / owTanh(v.y * max(h, ${F(HMIN)})), .3 / v.y);
    float held = smoothstep(2.2, 1.1, v.y * owFoot); y += e * v.z * held; ride += e * v.z; p -= more[i].xy * side * v.w * held; squeeze += side * v.y * v.z;
  }
  y = h > 0. ? max(y, -.95 * h) : 0.;
  float steep = H * keep * k / (${F(TAU)} * .142 * th0);
  float rb = r + (h > 0. ? 2.2 * ride / (gamma * h) : 0.);
  float unstable = h > 0. ? max(max(smoothstep(.85, 1.02, rb), smoothstep(.75, 1.05, steep)), smoothstep(.6, .95, akc)) : 0.;
  float front = smoothstep(.25, .9, cos(phi - .5 * smoothstep(0., 1.5, age)));
  float breaking = max(unstable * front, h > 0. ? smoothstep(.45, .8, squeeze + akc * c * .5) : 0.);
  return Ocean(vec3(p.x, y, p.y), H * keep, h, o0 / k, breaking, age, d0);
}
// here: oceanSample(rest, 0.).pos
vec3 oceanNormal(vec2 rest, vec3 here){
  vec3 a = oceanSample(rest + vec2(${F(EPS)}, 0.), 0.).pos - here, b = oceanSample(rest + vec2(0., ${F(EPS)}), 0.).pos - here;
  return normalize(cross(b, a));
}
vec3 oceanVelocity(vec2 rest, vec3 here){ return (oceanSample(rest, ${F(TICK)}).pos - here) / ${F(TICK)}; }
`.replace(
  'struct Ocean',
  'float owTanh(float x){ x = min(x, 20.); float e = exp(-2. * x); return (1. - e) / (1. + e); }\nstruct Ocean',
);
