// Hypersonic entry: the physics. Pure module (no Babylon, no DOM). SI units; vectors are [x, y, z].
// Ship frame: +Z nose, +Y up (shipLayout.js). World frame: the game's, +Y the north pole, longitude 0 at +X, east at longitude 0 is +Z.
// Approximations: Sutton-Graves stagnation heating with a mixed coefficient, Billig's correlations for the bow shock, speed thresholds in
// place of real gas chemistry, a lumped thermal node per hull patch. It aims to behave right, not to size a heat shield.

import { AIRS, GASES } from '../atmosphere/air.ts';
import { clamp, smooth } from '../core/math.ts';
import { add, cross, dot, len, lerp, mul, sub, vec } from '../flight/math.ts';
import type { WorldDef } from '../flight/types.ts';
import { JETS as BANDS, jetAt } from '../space/storms.js';
import { rateOf } from '../world/spin.js';
import { at, finPoint, STATIONS, skin, wingPoint } from './shipLayout.ts';
import type {
  AirConfig,
  AirOverride,
  Capsule,
  FlowBasis,
  FlowState,
  Gases,
  HullMaterial,
  HullPatch,
  HullStep,
  MaterialName,
  Palette,
  Rotation,
  ShockField,
  ShockShape,
  Species,
  Sphere,
  TrailNode,
  Tuning,
  Vec3,
} from './types.ts';

// Its own, not the one of flight/math.ts: it gives up on shorter vectors at another length.
const unit = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 1];
};

// ---- gases ----
// k: Sutton-Graves coefficient (air and Mars from Sutton & Graves 1971; H2 and He are rougher figures).
// glow, diss, ion: speeds (m/s) where visible emission, dissociation and ionisation set in and saturate. line: colour of the emission.
const SPECIES: Record<string, Species> = {
  N2: {
    gamma: 1.4,
    k: 1.74e-4,
    glow: [2200, 7000],
    diss: [3500, 7500],
    ion: [6000, 11000],
    line: [0.55, 0.32, 1.0],
    warm: [1.0, 0.36, 0.14],
  },
  O2: {
    gamma: 1.4,
    k: 1.74e-4,
    glow: [2000, 6500],
    diss: [2200, 5000],
    ion: [5500, 10500],
    line: [1.0, 0.45, 0.35],
    warm: [1.0, 0.42, 0.2],
  },
  Ar: {
    gamma: 1.667,
    k: 1.9e-4,
    glow: [2500, 7000],
    diss: [1e9, 2e9],
    ion: [4500, 9500],
    line: [0.65, 0.45, 1.0],
    warm: [0.8, 0.45, 0.9],
  },
  CO2: {
    gamma: 1.29,
    k: 1.9e-4,
    glow: [1800, 6000],
    diss: [2000, 5000],
    ion: [5000, 10500],
    line: [0.28, 0.55, 1.0],
    warm: [0.45, 0.75, 1.0],
  }, // CN violet, C2 Swan
  H2: {
    gamma: 1.41,
    k: 6.6e-5,
    glow: [3500, 13000],
    diss: [5000, 14000],
    ion: [11000, 28000],
    line: [1.0, 0.18, 0.42],
    warm: [1.0, 0.42, 0.62],
  }, // H-alpha and beta
  He: {
    gamma: 1.667,
    k: 1.1e-4,
    glow: [6000, 18000],
    diss: [1e9, 2e9],
    ion: [18000, 40000],
    line: [1.0, 0.8, 0.35],
    warm: [1.0, 0.85, 0.5],
  },
  CH4: {
    gamma: 1.31,
    k: 1.6e-4,
    glow: [2000, 7000],
    diss: [2000, 6000],
    ion: [6000, 14000],
    line: [0.15, 1.0, 0.65],
    warm: [0.3, 0.9, 0.8],
  },
};
const mixColour = (parts: [string, number][], key: 'line' | 'warm') => {
  const c: Vec3 = [0, 0, 0];
  let s = 0;
  for (const [n, x] of parts) {
    const w = x ** 0.4;
    s += w;
    for (let i = 0; i < 3; i++) c[i] += SPECIES[n][key][i] * w;
  }
  return mul(c, 1 / s);
};
// Art direction on top of what the gases give. The amber of Venus is artistic: its deep sulphur haze would redden what you see.
const PALETTES: Record<string, Palette> = {
  Earth: {
    core: [1.0, 0.86, 0.74],
    shock: [1.0, 0.5, 0.34],
    plasma: [1.0, 0.3, 0.13],
    outer: [0.6, 0.14, 0.42],
    wake: [1.0, 0.27, 0.12],
  },
  Mars: {
    core: [0.82, 0.9, 1.0],
    shock: [0.45, 0.68, 1.0],
    plasma: [0.3, 0.42, 1.0],
    outer: [0.12, 0.7, 0.62],
    wake: [0.3, 0.3, 0.95],
  },
  Venus: {
    core: [1.0, 0.95, 0.72],
    shock: [1.0, 0.74, 0.22],
    plasma: [0.95, 0.55, 0.07],
    outer: [0.55, 0.65, 0.1],
    wake: [0.85, 0.42, 0.05],
  },
};
/** Colours of the glow of a gas mix: white hot core, shock, plasma, the outer fringe that keeps the colour of the air, and the wake. */
export function paletteOf(gases: Gases): Palette {
  const parts = Object.entries(gases),
    line = mixColour(parts, 'line'),
    warm = mixColour(parts, 'warm'),
    mid = vec((i) => (line[i] + warm[i]) / 2);
  return {
    core: vec((i) => lerp(warm[i], 1, 0.75)),
    shock: vec((i) => lerp(mid[i], 1, 0.2)),
    plasma: mid,
    outer: line,
    wake: vec((i) => lerp(line[i], warm[i], 0.3)),
  };
}

// Zonal wind in m/s (positive: towards the east) against height in km. Venus: its air races round the planet, westward like its ground, only far faster.
const JETS: Record<string, [number, number][]> = {
  Venus: [
    [0, 0],
    [10, -8],
    [30, -40],
    [50, -70],
    [65, -100],
    [90, -60],
    [110, -30],
  ],
  Earth: [
    [0, 0],
    [5, 12],
    [11, 30],
    [20, 8],
    [50, 45],
    [65, 60],
    [90, 10],
  ],
  Mars: [
    [0, 0],
    [10, 20],
    [40, 60],
    [80, 80],
  ],
  // The giants have many jets side by side (storms.js). Here only how much of them is left at a height: 1 = all.
  Jupiter: [
    [0, 1],
    [200, 0.4],
  ],
  Saturn: [
    [0, 1],
    [300, 0.43],
  ],
  Uranus: [
    [0, 1],
    [200, 0.53],
  ],
  Neptune: [
    [0, 1],
    [200, 0.43],
  ],
};

// air.ts has them by name: read here by the name of any world or gas.
const AIR_GASES: Partial<Record<string, { gases: Gases }>> = AIRS;
const MOLECULES: Record<string, { molar: number }> = GASES;

/**
 * Everything about the air of a world. `def` is a world from bodies.js; anything can be overridden.
 * model: 'body' (the game's own profile, the default when it has one), 'exponential' (rho0, scaleHeight) or 'layers' ([[h m, rho], ...]).
 * Returns null for a world without air.
 */
export function planetAir(def: WorldDef, over: AirOverride = {}): AirConfig | null {
  if (!def.air && over.rho0 === undefined && !over.layers) return null;
  const known = AIR_GASES[def.name],
    gases: Gases = over.gases ?? known?.gases ?? { N2: 1 };
  const mix = (f: (s: Species, g: { molar: number }) => number) =>
    Object.entries(gases).reduce((s, [n, x]) => s + x * f(SPECIES[n] ?? SPECIES.N2, MOLECULES[n] ?? MOLECULES.N2), 0);
  const molar = mix((_, g) => g.molar),
    cv = mix((s) => 1 / (s.gamma - 1));
  // Heating: mixed by mass fraction, 1/k^2 adds up.
  const heatK = 1 / Math.sqrt(mix((s, g) => g.molar / molar / (s.k * s.k)));
  const rho0 = over.rho0 ?? Number.NaN,
    gravity = def.gravity ?? Number.NaN; // NaN where the world does not say
  const base = def.air?.(0) ?? { rho: rho0, T: over.T ?? 250, P: (rho0 * 8.314 * (over.T ?? 250)) / molar };
  const H = over.scaleHeight ?? (def.atmo?.HR ? def.atmo.HR * 1000 : (8.314 * base.T) / (molar * gravity));
  return {
    name: def.name,
    R: def.R ?? Number.NaN,
    gravity: def.gravity,
    gases,
    molar,
    gamma: 1 + 1 / cv,
    heatK,
    top: def.atmo?.top ? def.atmo.top * 1000 * 1.3 : H * 16,
    rho0: base.rho,
    T0: base.T,
    scaleHeight: H,
    model: def.air ? 'body' : over.layers ? 'layers' : 'exponential',
    air: def.air,
    layers: null,
    rotation: rateOf(def),
    airRotation: 0,
    windProfile: JETS[def.name] ?? [[0, 0]],
    bands: Object.hasOwn(BANDS, def.name) ? def.name : null,
    heatScale: 1, // airRotation: extra turn of the whole air, rad/s
    palette: PALETTES[def.name] ?? paletteOf(gases),
    ...over,
  };
}

/** Temperature, pressure, density and speed of sound at height `h` m above the reference surface. Fades to nothing at cfg.top. */
export function airAt(cfg: AirConfig, h: number) {
  let T: number, P: number, rho: number;
  if (cfg.model === 'layers') {
    const L = cfg.layers ?? [];
    let i = 0;
    while (i < L.length - 2 && h > L[i + 1][0]) i++;
    const [a, b] = [L[i], L[i + 1]],
      k = (h - a[0]) / (b[0] - a[0]);
    rho = a[1] * (b[1] / a[1]) ** k;
    T = cfg.air ? cfg.air(h).T : cfg.T0;
    P = (rho * 8.314 * T) / cfg.molar;
  } else if (cfg.model === 'exponential') {
    rho = cfg.rho0 * Math.exp(-h / cfg.scaleHeight);
    T = cfg.air ? cfg.air(h).T : cfg.T0;
    P = (rho * 8.314 * T) / cfg.molar;
  } else {
    if (!cfg.air) throw new Error(`no air profile for ${cfg.name}`);
    ({ T, P, rho } = cfg.air(h));
  }
  const fade = 1 - smooth(cfg.top * 0.8, cfg.top, h);
  return { T, P: P * fade, rho: rho * fade, sound: Math.sqrt((cfg.gamma * 8.314 * T) / cfg.molar) };
}

// Not the one of flight/math.ts: a profile may have a single row.
const table = (rows: [number, number][], x: number) => {
  let i = 0;
  while (i < rows.length - 1 && x > rows[i + 1][0]) i++;
  const a = rows[i],
    b = rows[Math.min(i + 1, rows.length - 1)];
  return a === b ? a[1] : lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0])));
};
/**
 * Velocity of the air at a place. `up`: unit vector from the planet's centre. frame 'ground': velocities are counted from the turning
 * ground (as the game does inside the air); 'inertial': the planet's turn is added. localWind (the live weather) replaces the profile near the ground.
 */
export function atmosphereVelocity(
  cfg: AirConfig,
  up: Vec3,
  h: number,
  {
    localWind = null,
    frame = 'ground',
    localTop = 11000,
  }: { localWind?: Vec3 | null; frame?: string; localTop?: number } = {},
) {
  const east: Vec3 = [-up[2], 0, up[0]],
    cos = Math.hypot(up[0], up[2]),
    e: Vec3 = cos > 1e-6 ? mul(east, 1 / cos) : [0, 0, 0];
  let v = mul(
    e,
    table(cfg.windProfile, h / 1000) * (cfg.bands ? jetAt(cfg.bands, Math.atan2(up[1], cos) * 57.29578) : cos),
  );
  v = add(v, mul(e, cfg.airRotation * (cfg.R + h) * cos));
  if (localWind)
    v = add(mul(localWind, 1 - smooth(localTop * 0.6, localTop, h)), mul(v, smooth(localTop * 0.6, localTop, h)));
  if (frame === 'inertial') v = add(v, mul(e, cfg.rotation * (cfg.R + h) * cos));
  return v;
}

export const dynamicPressure = (rho: number, speed: number) => 0.5 * rho * speed * speed;
/** Convective heat flux at the stagnation point, W/m2 (Sutton-Graves). Not a temperature. */
export const heatFlux = (k: number, rho: number, noseRadius: number, speed: number) =>
  k * Math.sqrt(rho / noseRadius) * speed ** 3;
/** Deceleration by the air, the game's own drag law, against the air. */
export const dragAccel = (rho: number, rel: Vec3, k = 3.6e-4) => mul(rel, -k * rho * len(rel));

export const TUNING: Tuning = { noseRadius: 1.2, machOn: [4, 8], rhoHalf: 3e-5, heatRef: 8e5 };
/**
 * The flow round the ship. velocity and atmosphereVelocity in the same frame.
 * excitation, dissociation, ionisation: 0..1 from speed and composition. intensity: how brightly the gas shines, 0 (none) to about 1.6.
 */
export function flowState(
  cfg: AirConfig,
  {
    h,
    velocity,
    atmosphereVelocity: wind = [0, 0, 0],
    tuning = TUNING,
  }: { h: number; velocity: Vec3; atmosphereVelocity?: Vec3; tuning?: Tuning },
): Required<FlowState> {
  const rel = sub(velocity, wind),
    speed = len(rel),
    air = airAt(cfg, h),
    mach = speed / air.sound,
    rho = air.rho;
  const share = (key: 'glow' | 'diss' | 'ion') =>
    Object.entries(cfg.gases).reduce((s, [n, x]) => {
      const [a, b] = (SPECIES[n] ?? SPECIES.N2)[key];
      return s + x * smooth(a, b, speed);
    }, 0);
  const heat = speed > 0 && rho > 0 ? heatFlux(cfg.heatK * cfg.heatScale, rho, tuning.noseRadius, speed) : 0;
  const hyper = smooth(tuning.machOn[0], tuning.machOn[1], mach),
    dense = rho / (rho + tuning.rhoHalf);
  const excitation = share('glow') * hyper,
    dissociation = share('diss') * hyper,
    ionisation = share('ion') * hyper;
  const intensity = excitation * dense * Math.min(1.6, Math.sqrt(heat / tuning.heatRef));
  return {
    rel,
    speed,
    dir: speed > 1e-6 ? mul(rel, 1 / speed) : [0, 0, 1],
    mach,
    rho,
    T: air.T,
    P: air.P,
    sound: air.sound,
    q: dynamicPressure(rho, speed),
    heat,
    excitation,
    dissociation,
    ionisation,
    intensity,
  };
}

export const exposure = (normal: Vec3, flowDir: Vec3) => Math.max(dot(normal, flowDir), 0);

/** Billig's bow shock of a sphere of radius R: distance ahead, curvature at the tip, and the Mach angle it opens to. Dissociating gas packs tighter. */
export function shockShape(R: number, mach: number, gamma: number, dissociation = 0): ShockShape {
  const M = Math.max(1.5, mach),
    g = lerp(gamma, 1.14, dissociation),
    eps = (g - 1) / (g + 1);
  return {
    standoff: R * 0.143 * Math.exp(3.24 / (M * M)) * eps * 6,
    radius: R * 1.143 * Math.exp(0.54 / (M - 1) ** 1.2),
    angle: Math.asin(1 / M),
  };
}

// ---- the ship as simple solids ----
const mirror = (list: Capsule[]) =>
  list.flatMap((c): Capsule[] => [c, { ...c, a: [-c.a[0], c.a[1], c.a[2]], b: [-c.b[0], c.b[1], c.b[2]] }]);
/** The large spaceplane as capsules with two radii. flat: height against width of the section. */
export function shipProxy(): Capsule[] {
  return [
    { a: [0, 0.4, -11], b: [0, 0.4, 4], ra: 2.9, rb: 2.85, flat: 0.82 },
    { a: [0, 0.4, 4], b: [0, 0.3, 11.5], ra: 2.85, rb: 2.35, flat: 0.95 },
    { a: [0, 0.3, 11.5], b: [0, -0.4, 15], ra: 2.35, rb: 1.4, flat: 0.9 },
    { a: [0, -0.4, 15], b: [0, -0.5, 17.4], ra: 1.4, rb: 0.65, flat: 0.95 },
    ...mirror([
      { a: [2.7, -1.35, 8.2], b: [5.2, -1.3, -1.6], ra: 0.4, rb: 0.3, flat: 0.8 },
      { a: [5.2, -1.3, -1.6], b: [11.4, -0.9, -9.6], ra: 0.3, rb: 0.2, flat: 0.8 },
      { a: [3.4, -1.35, -3], b: [6.5, -1.25, -8], ra: 1.9, rb: 1.3, flat: 0.25 },
      { a: [3.6, -1.35, -10], b: [10.8, -0.95, -10.6], ra: 1.5, rb: 0.8, flat: 0.25 },
      { a: [2.4, 2.4, -9.6], b: [3.9, 6.1, -12.2], ra: 0.7, rb: 0.35, flat: 1 },
      { a: [2.85, 1.15, -9.2], b: [2.85, 1.15, -12.8], ra: 0.85, rb: 0.85, flat: 1 },
    ]),
  ];
}
/** Distance to the proxy (approximate where a section is flattened). Written out flat: it runs thousands of times a frame. */
export function distance(
  proxy: Capsule[],
  p: Vec3 | number,
  y = typeof p === 'number' ? Number.NaN : p[1],
  z = typeof p === 'number' ? Number.NaN : p[2],
  x = typeof p === 'number' ? p : p[0],
) {
  let d = Infinity;
  for (let i = 0; i < proxy.length; i++) {
    const c = proxy[i],
      a = c.a,
      b = c.b,
      f = c.flat,
      px = x - a[0],
      py = (y - a[1]) / f,
      pz = z - a[2],
      bx = b[0] - a[0],
      by = (b[1] - a[1]) / f,
      bz = b[2] - a[2];
    let h = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz);
    h = clamp(h);
    const qx = px - bx * h,
      qy = py - by * h,
      qz = pz - bz * h,
      q = (Math.sqrt(qx * qx + qy * qy + qz * qz) - c.ra - (c.rb - c.ra) * h) * f;
    if (q < d) d = q;
  }
  return d;
}
/** Spheres along the solids, for the envelope of the bow shock. */
export function proxySpheres(proxy = shipProxy(), step = 1.6) {
  const list: Sphere[] = [];
  for (const c of proxy) {
    const n = Math.max(1, Math.round(len(sub(c.b, c.a)) / step));
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      list.push({ p: add(c.a, mul(sub(c.b, c.a), k)), r: lerp(c.ra, c.rb, k) * Math.max(0.5, c.flat) });
    }
  }
  return list;
}

/**
 * Patches of the hull, each a thermal node: p, n (outwards), radius of curvature, material, ablator (kg/m2).
 * ablator: the sacrificial coat on the nose cap (kg/m2); 0 for a fully reusable shield.
 */
export function shipPatches({ ablator = 1.5 } = {}) {
  const list: HullPatch[] = [],
    push = (p: Vec3, n: Vec3, radius: number, mat: MaterialName, coat = 0) =>
      list.push({ p, n: unit(n), radius, mat, ablator: coat });
  const zs = [-12.5, -9, -5, -1, 3, 7, 10.5, 13, 15, 16.6, 17.5];
  for (const z of zs)
    for (let j = 0; j < 8; j++) {
      const a = (j / 8) * Math.PI * 2,
        p = skin(z, a),
        o = skin(z, a, 0.2),
        dz = skin(Math.min(18, z + 0.3), a),
        da = skin(z, a + 0.05);
      // Normal from the two tangents, turned outwards.
      const t = sub(dz, p),
        u = sub(da, p);
      let n = unit(cross(t, u));
      if (dot(n, sub(o, p)) < 0) n = mul(n, -1);
      const [w] = at(STATIONS, z),
        belly = Math.sin(a) < -0.1;
      push(p, n, Math.max(0.6, w * (z > 16 ? 1 : 1.2)), z > 16 ? 'rcc' : belly ? 'tile' : 'skin', z > 16 ? ablator : 0);
    }
  push([0, -0.4, 18], [0, 0, 1], 1.2, 'rcc', ablator);
  push([0, -0.2, -13], [0, 0, -1], 3, 'tile');
  push([1.6, 1.4, -13], [0, 0, -1], 2, 'tile');
  push([-1.6, 1.4, -13], [0, 0, -1], 2, 'tile');
  for (const s of [-1, 1]) {
    for (const x of [3.8, 6, 8.5, 11]) {
      const le = wingPoint(x, 0.01, 1, s);
      push(le, x < 5 ? [s * 0.98, 0, 0.21] : [s * 0.77, 0, 0.64], 0.45, 'rcc');
      for (const u of [0.35, 0.8]) {
        push(wingPoint(x, u, 1, s), [0, 1, 0.05], 4, 'skin');
        push(wingPoint(x, u, -1, s), [0, -1, 0.05], 4, 'tile');
      }
      push(wingPoint(x, 1, 1, s), [0, 0, -1], 0.5, 'skin');
    }
    push(wingPoint(11.6, 0.5, 1, s), [s, 0, 0], 0.5, 'rcc');
    for (const k of [0.3, 0.85]) {
      push(finPoint(k, 0.02, 1, s), [s * 0.27, 0.62, 0.74], 0.6, 'rcc');
      for (const face of [-1, 1]) push(finPoint(k, 0.55, face, s), [face * s, -face * 0.4, 0], 3, 'skin');
    }
    push([s * 3.7, 1.15, -10.9], [s, 0, 0], 0.8, 'skin');
    push([s * 2.85, 1.15, -13], [0, 0, -1], 0.8, 'tile');
  }
  return list;
}

/** 0..1: how freely the stream reaches a patch, by walking upstream through the proxy. */
export function occlusion(proxy: Capsule[], { p, n }: Pick<HullPatch, 'p' | 'n'>, v: readonly number[]) {
  let open = 1;
  const x = p[0] + n[0] * 0.5,
    y = p[1] + n[1] * 0.5,
    z = p[2] + n[2] * 0.5;
  for (let t = 1.2; t < 34 && open > 0; t += 0.7 + t * 0.06) {
    const o = distance(proxy, x + v[0] * t, y + v[1] * t, z + v[2] * t) / 0.5 + 0.2;
    if (o < open) open = Math.max(o, 0);
  }
  return open;
}
/** Heat flux on a patch from the stagnation flux: windward cosine, curvature (sharp edges heat more), shadow, and a little from the hot wake behind. */
export function localFlux(
  stagnation: number,
  patch: Pick<HullPatch, 'n' | 'radius'>,
  flowDir: Vec3,
  open: number,
  noseRadius: number,
) {
  const c = exposure(patch.n, flowDir),
    curve = clamp(Math.sqrt(noseRadius / patch.radius), 0.35, 1.4);
  return stagnation * (curve * c ** 1.5 * open + 0.03 + 0.05 * (1 - Math.abs(dot(patch.n, flowDir))) * open);
}

// C: heat held per square metre and kelvin in the outer layer. e: emissivity. k: how fast it shares heat with its neighbours. limit: beyond it the material is damaged.
export const MATERIALS: Record<MaterialName, HullMaterial> = {
  rcc: { C: 2.2e4, e: 0.88, k: 90, limit: 2000, ablates: 1850 },
  tile: { C: 1.2e4, e: 0.86, k: 8, limit: 1900, ablates: 1700 },
  skin: { C: 1.8e4, e: 0.8, k: 60, limit: 1100, ablates: 1000 },
};
const SIGMA = 5.670374e-8,
  ABLATION = 1.4e7; // J carried off per kg of coat
export class ThermalHull {
  declare patches: HullPatch[];
  declare proxy: Capsule[];
  declare protection: number;
  declare noseRadius: number;
  T: Float64Array;
  coat: Float64Array;
  flux: Float64Array;
  /** How freely the stream reaches each patch, 0..1. */
  open: Float64Array;
  shed: Float64Array;
  /** The four patches nearest to each one. */
  near: number[][];
  /** The flow direction the shadows were worked out for. */
  last: Vec3 | null;
  constructor(
    patches = shipPatches(),
    proxy = shipProxy(),
    { protection = 1, T = 260, noseRadius = TUNING.noseRadius } = {},
  ) {
    Object.assign(this, { patches, proxy, protection, noseRadius });
    const n = patches.length;
    this.T = new Float64Array(n).fill(T);
    this.coat = Float64Array.from(patches, (p) => p.ablator);
    this.flux = new Float64Array(n);
    this.open = new Float64Array(n).fill(1);
    this.shed = new Float64Array(n);
    this.near = patches.map((p, i) =>
      patches
        .map((q, j): [number, number] => [len(sub(p.p, q.p)), j])
        .filter(([, j]) => j !== i)
        .sort((a, b) => a[0] - b[0])
        .slice(0, 4)
        .map(([, j]) => j),
    );
    this.last = null;
  }
  /** dt in s. heat: stagnation flux; dir: flow direction in the ship's frame; airT, rho, speed: the air. Returns the coat lost (kg) and the hottest patch. */
  step(dt: number, { heat, dir: flowDir, airT, rho = 0, speed = 0 }: HullStep) {
    const { patches, T } = this,
      n = patches.length,
      dir: Vec3 = [flowDir[0], flowDir[1], flowDir[2]];
    if (heat > 0 && (!this.last || dot(this.last, dir) < 0.9995)) {
      for (let i = 0; i < n; i++) this.open[i] = occlusion(this.proxy, patches[i], dir);
      this.last = [...dir];
    } // without heating the shadows do not matter
    let ablated = 0;
    this.shed.fill(0);
    const steps = Math.min(200, Math.max(1, Math.ceil(dt / 0.25))),
      s = dt / steps;
    for (let i = 0; i < n; i++) this.flux[i] = localFlux(heat, patches[i], dir, this.open[i], this.noseRadius);
    // Ordinary exchange with the air, for when there is no hypersonic heating.
    const film = 4 * Math.sqrt(rho) * Math.sqrt(speed + 10);
    for (let k = 0; k < steps; k++)
      for (let i = 0; i < n; i++) {
        const m = MATERIALS[patches[i].mat],
          t = T[i];
        let share = 0;
        for (const j of this.near[i]) share += T[j] - t;
        const out = m.e * SIGMA * (t ** 4 - 3 ** 4),
          air = film * (t - airT),
          q = this.flux[i] / this.protection;
        // Linear implicit step: stable however long dt is.
        let next = t + (s * (q - out - air + m.k * share)) / (m.C + s * (4 * m.e * SIGMA * t ** 3 + film + m.k * 4));
        if (this.coat[i] > 0 && next > m.ablates) {
          const spare = (next - m.ablates) * m.C,
            gone = Math.min(this.coat[i], spare / ABLATION);
          this.coat[i] -= gone;
          next -= (gone * ABLATION) / m.C;
          this.shed[i] += gone;
          ablated += gone;
        }
        T[i] = Math.min(next, 3900); // carbon sublimes about here: nothing on a hull gets hotter
      }
    let hottest = 0;
    for (let i = 1; i < n; i++) if (T[i] > T[hottest]) hottest = i;
    return { ablated, hottest, max: T[hottest], over: patches.some((p, i) => T[i] > MATERIALS[p.mat].limit) };
  }
}

/** The glowing trail, held in coordinates fixed to the planet: nodes drift with the wind, widen, and fade. */
export class Trail {
  capacity: number;
  nodes: TrailNode[] = [];
  since = 0;
  run = 0;
  last: Vec3 | null = null;
  constructor(capacity = 160) {
    this.capacity = capacity;
  }
  reset() {
    this.nodes.length = 0;
    this.last = null;
  }
  /** pos: the ship relative to the planet's centre. strength 0 leaves nothing new behind. life: seconds a node shines. */
  step(
    dt: number,
    {
      pos,
      wind,
      strength,
      radius,
      life,
      jump = 20000,
    }: { pos: Vec3; wind: Vec3; strength: number; radius: number; life: number; jump?: number },
  ) {
    for (const n of this.nodes) {
      n.age += dt;
      for (let i = 0; i < 3; i++) n.pos[i] += n.wind[i] * dt;
    }
    while (this.nodes.length && this.nodes[0].age > this.nodes[0].life) this.nodes.shift();
    const moved = this.last ? len(sub(pos, this.last)) : 0;
    if (moved > Math.max(jump, 1)) this.reset();
    this.since += dt;
    const every = life / (this.capacity - 8);
    if (strength > 0.005 && (!this.last || (this.since >= every && moved > 2))) {
      this.run += this.last ? moved : 0;
      this.nodes.push({
        pos: [...pos],
        wind: [...wind],
        age: 0,
        life,
        strength,
        r0: radius,
        run: this.run,
        gap: this.since > every * 3,
      });
      if (this.nodes.length > this.capacity) this.nodes.shift();
      this.since = 0;
      this.last = [...pos];
    } else if (strength <= 0.005) this.last = null;
  }
  radius(n: Pick<TrailNode, 'r0' | 'age' | 'life'>) {
    return n.r0 * (1 + 3.5 * Math.sqrt(n.age / n.life)) + n.age * 3;
  }
  alpha(n: TrailNode) {
    const k = clamp(1 - n.age / n.life);
    return n.strength * k * Math.sqrt(n.r0 / this.radius(n));
  }
}

/** Camera exposure factor (times the game's own) for a glow of brightness `glow`: closes fast, opens slowly. */
export function adaptExposure(now: number, glow: number, dt: number) {
  const goal = 1 / (1 + 0.32 * glow),
    rate = goal < now ? 3.5 : 0.7;
  return now + (goal - now) * (1 - Math.exp(-rate * dt));
}

/** Two directions across the flow. u: towards where the stream comes from (the ship's motion through the air). */
export function flowBasis(dir: Vec3): FlowBasis {
  const u = unit(dir),
    ref: Vec3 = Math.abs(u[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const e1 = unit(cross(ref, u));
  return { e1, e2: cross(u, e1), u };
}

/**
 * The bow shock as a height field across the flow: the envelope of the shocks of all the spheres the ship is made of, so it follows the
 * shape of whatever faces the stream. Per cell: [0] shock front along the flow, [1] front of the body, [2] distance outside the silhouette.
 * shape: from shockShape(noseRadius, ...). wide: artistic factor on the standoff distance.
 */
export function shockField(
  spheres: Sphere[],
  { e1, e2, u }: FlowBasis,
  shape: ShockShape,
  noseRadius: number,
  { size = 64, margin = 9, wide = 1, data = new Float32Array(size * size * 4) } = {},
): ShockField {
  const all = spheres
    .map(({ p, r }) => [dot(p, e1), dot(p, e2), dot(p, u), r])
    .sort((a, b) => b[2] + b[3] - a[2] - a[3]);
  let reach = 0,
    smin = Infinity,
    smax = -Infinity;
  for (const [a, b, s, r] of all) {
    reach = Math.max(reach, Math.abs(a) + r, Math.abs(b) + r);
    smin = Math.min(smin, s - r);
    smax = Math.max(smax, s + r);
  }
  // A sphere right behind another one that is as large shapes nothing: left out.
  const flat: number[][] = [];
  for (const q of all)
    if (!flat.some((k) => k[3] >= q[3] * 0.85 && (k[0] - q[0]) ** 2 + (k[1] - q[1]) ** 2 < 0.8)) flat.push(q);
  const n = flat.length,
    X = new Float64Array(n),
    Y = new Float64Array(n),
    S = new Float64Array(n),
    r0 = new Float64Array(n);
  flat.forEach((q, i) => {
    X[i] = q[0];
    Y[i] = q[1];
    S[i] = q[2];
    r0[i] = q[3];
  });
  const min = -(reach + margin),
    span = 2 * (reach + margin),
    cot = 1 / Math.tan(shape.angle),
    kD = (shape.standoff / noseRadius) * wide,
    kR = shape.radius / noseRadius;
  let tip = -Infinity;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const a = min + (span * i) / (size - 1),
        b = min + (span * j) / (size - 1);
      let front = -1e4,
        body = -1e4,
        side = 1e4;
      for (let k = 0; k < n; k++) {
        const x = a - X[k],
          y = b - Y[k],
          r = r0[k],
          d2 = x * x + y * y,
          d = Math.sqrt(d2),
          rc = r * kR * cot;
        // A shock is never ahead of its own tip: most spheres are ruled out without working out their curve.
        const top = S[k] + r * (1 + kD);
        if (top > front - 2.4) {
          const f = top - rc * cot * (Math.sqrt(1 + d2 / (rc * rc)) - 1);
          // Smooth maximum: the shocks of neighbouring parts merge without creases.
          const h = 2.4 - Math.abs(front - f);
          if (f > front) front = f;
          if (h > 0) front += (h * h * h * 0.1) / 13.824;
        }
        const g = S[k] + (d < r ? Math.sqrt(r * r - d2) : -3 * (d - r));
        if (g > body) body = g;
        if (d - r < side) side = d - r;
      }
      const k = (j * size + i) * 4;
      data[k] = front;
      data[k + 1] = body;
      data[k + 2] = side;
      data[k + 3] = 1;
      if (front > tip) tip = front;
    }
  return { data, size, min, span, tip, smin, smax, reach };
}

/** v turned by the quaternion {x, y, z, w} (ship to world, as Babylon's applyRotationQuaternion). unrotate: world to ship. */
export function rotate([x, y, z]: Vec3, q: Rotation): Vec3 {
  const tx = 2 * (q.y * z - q.z * y),
    ty = 2 * (q.z * x - q.x * z),
    tz = 2 * (q.x * y - q.y * x);
  return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
}
export const unrotate = (v: Vec3, q: Rotation) => rotate(v, { x: -q.x, y: -q.y, z: -q.z, w: q.w });

/**
 * The whole simulation for one ship: give it where the ship is and how it moves, read flow, hull temperatures and ablation.
 * It goes on cooling the hull when there is no air at all.
 */
export class ReentrySim {
  declare tuning: Tuning;
  declare cfg: AirConfig | null;
  declare flow: FlowState | null;
  declare ablated: number;
  declare dirShip: Vec3;
  declare wind: Vec3;
  declare velocity: Vec3;
  declare hottest?: number;
  declare over?: boolean;
  hull: ThermalHull;
  constructor({ patches = shipPatches(), proxy = shipProxy(), protection = 1, tuning = TUNING } = {}) {
    Object.assign(this, { tuning, cfg: null, flow: null, ablated: 0, dirShip: [0, 0, 1], wind: [0, 0, 0] });
    this.hull = new ThermalHull(patches, proxy, { protection, noseRadius: tuning.noseRadius });
  }
  /** A cold, whole ship again: after a jump or a new start. */
  reset() {
    const h = this.hull;
    h.T.fill(260);
    h.coat.set(h.patches.map((p) => p.ablator));
    h.last = null;
    this.flow = null;
    this.ablated = 0;
    this.hottest = 260;
  }
  /** cfg: from planetAir, or null without air. h: m above the surface. velocity, wind: world frame, m/s. q: the ship's rotation. */
  step(
    dt: number,
    {
      cfg,
      h,
      velocity,
      wind = [0, 0, 0],
      q,
    }: { cfg: AirConfig | null; h: number; velocity: Vec3; wind?: Vec3; q: Rotation },
  ) {
    this.cfg = cfg;
    this.wind = wind;
    const flow: FlowState = cfg
      ? flowState(cfg, { h, velocity, atmosphereVelocity: wind, tuning: this.tuning })
      : {
          rel: velocity,
          speed: len(velocity),
          dir: len(velocity) > 1e-6 ? unit(velocity) : [0, 0, 1],
          mach: 0,
          rho: 0,
          T: 3,
          heat: 0,
          q: 0,
          excitation: 0,
          dissociation: 0,
          ionisation: 0,
          intensity: 0,
        };
    this.flow = flow;
    this.velocity = velocity;
    this.dirShip = unrotate(flow.dir, q);
    const out = this.hull.step(dt, {
      heat: flow.heat,
      dir: this.dirShip,
      airT: flow.T,
      rho: flow.rho,
      speed: flow.speed,
    });
    this.ablated = out.ablated;
    this.hottest = out.max;
    this.over = out.over;
    return flow;
  }
}
