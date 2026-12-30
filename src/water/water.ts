// Water: how light goes through it, and the small waves on it. Pure module: no Babylon, no DOM, runs in Node.
// Lengths in metres, coefficients per metre, colours as linear [red, green, blue] read at 680, 550 and 440 nm (as air.js).
//
// Sources: absorption of pure water: Pope & Fry 1997, Applied Optics 36:8710. Scattering of sea water: Morel 1974.
// Dissolved yellow matter: Bricaud et al. 1981. Particles: Gordon & Morel 1983; 1.8 % of it backwards (Petzold 1972).
// Plankton pigments: the power law of Bricaud et al. 1995; its three numbers per colour are approximate, from memory.
// Colour of deep and shallow water: Morel & Prieur 1977, Maritorena et al. 1994, Lee et al. 1998.
// Roughness of the sea by wind: Cox & Munk 1954. Wake: Kelvin's pattern of a moving point in deep water.

import { clamp, smooth } from '#core/math.ts';
import type { Point, Vec3 } from '#underwater/types.ts';
import type { Detail, MainWave, Optics, Ring, RippleFrame, RippleSource, Stirrer } from './types.ts';

export const N_WATER = 1.333;
const G = 9.81,
  TAU = 2 * Math.PI,
  F = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

// ---------- light at and in the water ----------
/** Sine of the angle after crossing from index n1 into n2, or null when all of the light is turned back. */
export const snell = (sin: number, n1 = 1, n2 = N_WATER) => {
  const s = (sin * n1) / n2;
  return s > 1 ? null : s;
};
/** The part that is reflected, unpolarised, exact. `cos`: of the angle to the normal, on the side of n1. */
export function fresnel(cos: number, n1 = 1, n2 = N_WATER) {
  const c = clamp(cos),
    s = snell(Math.sqrt(1 - c * c), n1, n2);
  if (s === null || (c === 0 && n1 !== n2)) return 1;
  const t = Math.sqrt(1 - s * s),
    a = (n1 * c - n2 * t) / (n1 * c + n2 * t),
    b = (n1 * t - n2 * c) / (n1 * t + n2 * c);
  return (a * a + b * b) / 2;
}
/** How deep a floor looks. `cos`: of the viewing angle in the air; 1 = straight down. */
export const apparentDepth = (depth: number, cos = 1) => {
  const t = Math.sqrt(1 - (1 - cos * cos) / N_WATER ** 2);
  return (depth / N_WATER) * (cos / t) ** 3;
};

const WL = [680, 550, 440] as const;
export const pureWater = () => ({
  a: [0.465, 0.0565, 0.00635],
  bb: WL.map((l): number => 0.00144 * (l / 500) ** -4.32),
});
// Open ocean and coast: chlorophyll mg/m3, yellow matter (absorption at 440 nm), fine sand and mud (scattering at 550 nm).
const WATERS = { clear: { chl: 0.05, cdom: 0.003, mud: 0 }, coast: { chl: 2, cdom: 0.15, mud: 0.5 } };
const PIGMENT = [
  [0.019, 0.85],
  [0.007, 0.86],
  [0.04, 0.67],
];
/** `turbid`: 0 = clear open ocean, 1 = coastal water. Returns K (how fast light is lost per metre) and `deep`, the colour of water with no floor. */
export function waterOptics(turbid = 0): Optics {
  const mix = (k: 'chl' | 'cdom' | 'mud') => WATERS.clear[k] + (WATERS.coast[k] - WATERS.clear[k]) * turbid,
    chl = mix('chl'),
    cdom = mix('cdom'),
    mud = mix('mud'),
    w = pureWater();
  const bb = WL.map((l, i) => w.bb[i] + (0.018 * (0.3 * chl ** 0.62 + mud) * 550) / l),
    a = WL.map((l, i) => w.a[i] + PIGMENT[i][0] * chl ** PIGMENT[i][1] + cdom * Math.exp(-0.014 * (l - 440)));
  const K = a.map((v, i) => v + bb[i]);
  return { a, bb, K, deep: K.map((k, i) => (0.33 * bb[i]) / k) };
}
/** What part of the light comes back up, just below the surface. mus, muv: cosines of sun and view IN the water. */
export const shallowReflectance = (o: Optics, floor: number[], depth: number, mus: number, muv: number) =>
  o.K.map((k, i) => {
    const e = Math.exp(-k * depth * (1 / mus + 1 / muv));
    return floor[i] * e + o.deep[i] * (1 - e);
  });

// ---------- waves made by things: the same numbers and the same formulas on both sides ----------
// A source: { x, y: place in the local flat frame, fx, fy: heading, type: 1 wake, 2 ring from an impact, 3 downwash, a: height, k: wave number, age: s, size }
const dsmooth = (e0: number, e1: number, x: number) => {
  const t = (x - e0) / (e1 - e0);
  return t <= 0 || t >= 1 ? 0 : (6 * t * (1 - t)) / (e1 - e0);
};
const RING_LIFE = 4,
  FADE_WAKE = 3;
/** Height and slope [h, dh/dx, dh/dy] of one source at a place of the local frame. `foot`: size of a pixel there; 0 keeps every wave. */
export function sourceWave(s: RippleSource, x: number, y: number, foot = 0): Vec3 {
  const dx = x - s.x,
    dy = y - s.y;
  let h = 0,
    gx = 0,
    gy = 0;
  if (s.type === 1) {
    const back = -(dx * s.fx + dy * s.fy),
      side = dy * s.fx - dx * s.fy,
      q0 = Math.abs(side) / back;
    if (back <= 0 || q0 >= 0.41) return [0, 0, 0];
    const q = Math.min(q0, 0.35355),
      root = Math.sqrt(Math.max(0, 1 - 8 * q * q)),
      r = Math.hypot(back, side),
      L = TAU / s.k,
      size = s.size ?? 2;
    const amp = s.a * Math.sqrt(L / (L + r)) * Math.exp(-r / (40 * L)) * smooth(0.41, 0.32, q0) * smooth(0, size, back),
      sg = side < 0 ? -1 : 1;
    let db = 0,
      ds = 0;
    for (const [t, part] of [
      [(2 * q) / (1 + root), 1],
      [Math.min(6, (1 + root) / Math.max(4 * q, 1e-4)), 0.6],
    ]) {
      const c = Math.sqrt(1 + t * t),
        w = s.k * (1 + t * t),
        a = amp * part * smooth(2, 0.7, w * foot) * (part < 1 ? smooth(0.02, 0.15, q) : 1),
        p = s.k * c * (back - Math.abs(side) * t);
      h += a * Math.cos(p);
      const d = -a * Math.sin(p) * s.k * c;
      db += d;
      ds -= d * t * sg;
    }
    gx = -db * s.fx - ds * s.fy;
    gy = -db * s.fy + ds * s.fx;
    return [h, gx, gy];
  }
  const r = Math.max(1e-4, Math.hypot(dx, dy)),
    w = Math.sqrt(G * s.k),
    fine = smooth(2, 0.7, s.k * foot);
  let dr = 0;
  const p = s.k * r - w * s.age,
    cos = Math.cos(p),
    sin = Math.sin(p);
  if (s.type === 2) {
    const L = TAU / s.k,
      mid = 0.5 * Math.sqrt(G / s.k) * s.age,
      wide = L * (1 + 0.5 * s.age),
      u = (r - mid) / wide,
      spread = Math.sqrt(L / (L + r));
    const env = s.a * Math.exp(-u * u) * spread * Math.exp(-s.age / RING_LIFE) * fine;
    h = env * cos;
    dr = env * (-s.k * sin + cos * ((-2 * u) / wide - 0.5 / (L + r)));
  } else {
    const R = s.size ?? 4,
      i0 = 0.5 * R,
      o0 = 4 * R,
      o1 = 1.5 * R,
      env = smooth(i0, R, r) * smooth(o0, o1, r),
      denv = dsmooth(i0, R, r) * smooth(o0, o1, r) + smooth(i0, R, r) * dsmooth(o0, o1, r);
    const hole = -2 * s.a * Math.exp(-(r / R) * (r / R));
    h = s.a * fine * env * cos + hole;
    dr = s.a * fine * (denv * cos - env * s.k * sin) - (hole * 2 * r) / (R * R);
  }
  return [h, (dr * dx) / r, (dr * dy) / r];
}

const sub = (a: Point, b: Point): Vec3 => [a.x - b.x, a.y - b.y, a.z - b.z],
  dot3 = (a: Point, b: Vec3) => a.x * b[0] + a.y * b[1] + a.z * b[2];
export const MAX_SOURCES = 16;
/** Everything that stirs the water near you. Places are counted from the middle of the planet, directions are unit vectors, `t` is the clock of the sea in seconds. */
export class Ripples {
  declare boats: Map<unknown, Stirrer>;
  declare rings: Ring[];
  declare frame: RippleFrame | null;
  declare list: RippleSource[];
  constructor() {
    Object.assign(this, { boats: new Map(), rings: [], frame: null, list: [] });
  }
  /** Call every frame for a boat or a swimmer. `speed` m/s, `beam`: width in the water. */
  craft(id: unknown, pos: Point, forward: Point, speed: number, beam: number, t: number) {
    const old = this.boats.get(id);
    if (speed < 0.3) return;
    // A stroke of a swimmer, or a hull at rest after moving, leaves its wake to die where it was.
    this.boats.set(id, {
      type: 1,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      f: { x: forward.x, y: forward.y, z: forward.z },
      k: G / Math.max(1, speed) ** 2,
      a: Math.min(0.4, 0.02 * speed * Math.sqrt(beam)),
      size: beam,
      t,
      born: old?.born ?? t,
    });
  }
  /** Call every frame for a craft hovering `height` above the water, or landing on it. `radius`: of the craft. */
  hover(id: unknown, pos: Point, radius: number, height: number, t: number) {
    const a = 0.12 * Math.max(0, 1 - height / (radius * 6));
    if (a <= 0) return;
    const old = this.boats.get(id);
    this.boats.set(id, {
      type: 3,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      k: TAU / Math.max(0.8, radius * 0.4),
      a,
      size: radius,
      t,
      born: old?.born ?? t,
    });
  }
  /** One hit on the water: a stroke, a jump, a ship touching down. `height` of the first wave, `length` between crests. */
  splash(pos: Point, t: number, height = 0.08, length = 1.2) {
    this.rings.push({ type: 2, pos: { x: pos.x, y: pos.y, z: pos.z }, k: TAU / length, a: height, t });
    if (this.rings.length > 32) this.rings.shift();
  }
  /** The numbers for this frame, nearest first. `focus`: what is drawn at (0,0,0), `up` there. Use the same result on the CPU (height) and on the card. */
  pack(focus: Point, up: Point, t: number, max = MAX_SOURCES) {
    const ax: Vec3 = Math.abs(up.y) < 0.9 ? [0, 1, 0] : [1, 0, 0],
      c = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
      U: Vec3 = [up.x, up.y, up.z];
    const side = c(ax, U),
      l = Math.hypot(...side),
      E: Vec3 = [side[0] / l, side[1] / l, side[2] / l],
      N = c(U, E);
    this.rings = this.rings.filter((r) => t - r.t < RING_LIFE * 2);
    for (const [id, b] of this.boats) if (t - b.t > FADE_WAKE) this.boats.delete(id);
    const all = [...this.boats.values(), ...this.rings]
      .map((s) => ({ s, d: Math.hypot(...sub(s.pos, focus)) }))
      .filter((q) => q.d < 700)
      .sort((p, q) => p.d - q.d)
      .slice(0, max);
    const A = new Float32Array(MAX_SOURCES * 4),
      B = new Float32Array(MAX_SOURCES * 4),
      S = new Float32Array(MAX_SOURCES);
    this.list = all.map(({ s }, i): RippleSource => {
      const p = sub(s.pos, focus),
        live = s.type === 2 ? 1 : 1 - Math.max(0, t - s.t) / FADE_WAKE,
        age = s.type === 2 ? t - s.t : (t - s.born) % (TAU / Math.sqrt(G * s.k));
      let fx = 0,
        fy = 0;
      if (s.f) {
        fx = dot3(s.f, E);
        fy = dot3(s.f, N);
        const n = Math.hypot(fx, fy) || 1;
        fx /= n;
        fy /= n;
      }
      A.set([p[0] * E[0] + p[1] * E[1] + p[2] * E[2], p[0] * N[0] + p[1] * N[1] + p[2] * N[2], fx, fy], i * 4);
      B.set([s.type, s.a * live, s.k, age], i * 4);
      S[i] = s.size ?? 0;
      return {
        x: A[i * 4],
        y: A[i * 4 + 1],
        fx: A[i * 4 + 2],
        fy: A[i * 4 + 3],
        type: s.type,
        a: B[i * 4 + 1],
        k: B[i * 4 + 2],
        age: B[i * 4 + 3],
        size: S[i],
      };
    });
    this.frame = { E, N, focus: { x: focus.x, y: focus.y, z: focus.z } };
    return { A, B, S, E, N, count: this.list.length };
  }
  /** Height the sources add at a place, for things that float. Of the last pack(). */
  height(pos: Point) {
    const f = this.frame;
    if (!f) return 0;
    const p = sub(pos, f.focus),
      x = p[0] * f.E[0] + p[1] * f.E[1] + p[2] * f.E[2],
      y = p[0] * f.N[0] + p[1] * f.N[1] + p[2] * f.N[2];
    let h = 0;
    for (const s of this.list) h += sourceWave(s, x, y)[0];
    return h;
  }
}

// ---------- the fine waves the wind makes ----------
export const meanSquareSlope = (wind: number) => 0.003 + 0.00512 * wind;
/** Wind that raises waves of this height, when no live wind is known (fully grown sea, Pierson & Moskowitz). */
export const windFromWaves = (height: number) => Math.sqrt((Math.max(0, height) * G) / 0.21);
/** Short waves to draw on top of the live ones. `main`: the live waves [{ D: {x,y,z}, a, k }], shortest last. They tilt the light only; things float on the live ones. */
export function detailWaves(main: MainWave[], up: Point, wind: number, count = 12): Detail {
  const live = main.filter((w) => w.a > 0),
    lead = live.at(-1);
  if (!lead) return { waves: [], steep: 0 };
  const D = lead.D,
    C = { x: up.y * D.z - up.z * D.y, y: up.z * D.x - up.x * D.z, z: up.x * D.y - up.y * D.x };
  const own = live.reduce((s, w) => s + (w.a * w.k) ** 2 / 2, 0),
    longest = Math.min(30, Math.max(3, TAU / lead.k / 1.6));
  const waves = Array.from({ length: count }, (_, i) => {
    const k = TAU / (longest * (0.35 / longest) ** (i / Math.max(1, count - 1))),
      turn = 1.2 * Math.sin(i * 2.39996 + 0.5),
      c = Math.cos(turn),
      s = Math.sin(turn);
    return { D: { x: D.x * c + C.x * s, y: D.y * c + C.y * s, z: D.z * c + C.z * s }, k, o: Math.sqrt(G * k) };
  });
  return { waves, steep: Math.sqrt((2 * Math.max(0, meanSquareSlope(wind) - own)) / count) };
}
export const MAX_DETAIL = 12;
/** vec4 per wave: wave vector and phase at `at` (the focus, counted from the middle of the planet), as live.js does, so nothing jumps when the origin moves. */
const isDetailWave = (w: object): w is Detail['waves'][number] => 'D' in w;
/** d: from detailWaves. */
export function packDetail(d: { waves: object[] }, at: Point, t: number, out = new Float32Array(MAX_DETAIL * 4)) {
  out.fill(0);
  d.waves.forEach((w, i) => {
    if (isDetailWave(w))
      out.set(
        [w.D.x * w.k, w.D.y * w.k, w.D.z * w.k, (w.k * (w.D.x * at.x + w.D.y * at.y + w.D.z * at.z) - w.o * t) % TAU],
        i * 4,
      );
  });
  return out;
}

// ---------- GLSL (ES 1.0, as the other shaders). Vectors are in drawing space, where the focus is at (0,0,0). ----------
/** The height and slope of the sources; for the vertex and the fragment shader. Define LITE for weak cards. */
export const WATER_SOURCES_GLSL = `
#ifdef LITE
#define RIP_N 8
#else
#define RIP_N ${MAX_SOURCES}
#endif
uniform vec4 uRipA[RIP_N], uRipB[RIP_N]; uniform float uRipS[RIP_N], uRipCount; uniform vec3 uRipE, uRipN;
float dsm(float a, float b, float x){ float t = (x - a) / (b - a); return t <= 0. || t >= 1. ? 0. : 6. * t * (1. - t) / (b - a); }
float sm(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
vec3 wakeArm(float t, float part, float amp, float k, float back, float side, float foot){
  float c = sqrt(1. + t * t), a = amp * part * sm(2., .7, k * (1. + t * t) * foot) * (part < 1. ? sm(.02, .15, abs(side) / back) : 1.), p = k * c * (back - abs(side) * t), d = -a * sin(p) * k * c;
  return vec3(a * cos(p), d, -d * t * (side < 0. ? -1. : 1.));
}
vec3 sourceWave(vec4 A, vec4 B, float size, vec2 at, float foot){
  vec2 d = at - A.xy; float a = B.y, k = B.z, age = B.w; vec3 wave = vec3(0.); // one way out: a return in the middle makes the Windows compiler slow
  if (B.x < 1.5) {
    vec2 f = A.zw; float back = -dot(d, f), side = d.y * f.x - d.x * f.y; float q0 = abs(side) / max(back, 1e-9);
    if (back > 0. && q0 < .41) {
    float q = min(q0, .35355), root = sqrt(max(0., 1. - 8. * q * q)), r = length(vec2(back, side)), L = 6.2831853 / k;
    float amp = a * sqrt(L / (L + r)) * exp(-r / (40. * L)) * sm(.41, .32, q0) * sm(0., size, back);
    vec3 v = wakeArm(2. * q / (1. + root), 1., amp, k, back, side, foot) + wakeArm(min(6., (1. + root) / max(4. * q, 1e-4)), .6, amp, k, back, side, foot);
    wave = vec3(v.x, -v.y * f.x - v.z * f.y, -v.y * f.y + v.z * f.x);
    }
  } else {
  float r = max(1e-4, length(d)), p = k * r - sqrt(9.81 * k) * age, c = cos(p), s = sin(p), fine = sm(2., .7, k * foot), h, dr;
  if (B.x < 2.5) {
    float L = 6.2831853 / k, wide = L * (1. + .5 * age), u = (r - .5 * sqrt(9.81 / k) * age) / wide, env = a * exp(-u * u) * sqrt(L / (L + r)) * exp(-age / ${F(RING_LIFE)}) * fine;
    h = env * c; dr = env * (-k * s + c * (-2. * u / wide - .5 / (L + r)));
  } else {
    float R = size, env = sm(.5 * R, R, r) * sm(4. * R, 1.5 * R, r), denv = dsm(.5 * R, R, r) * sm(4. * R, 1.5 * R, r) + sm(.5 * R, R, r) * dsm(4. * R, 1.5 * R, r), hole = -2. * a * exp(-(r / R) * (r / R));
    h = a * fine * env * c + hole; dr = a * fine * (denv * c - env * k * s) - hole * 2. * r / (R * R);
  }
  wave = vec3(h, dr * d / r);
  }
  return wave;
}
// x: height, yzw: slope (uphill, in drawing space). Surface normal: normalize(up - slope).
vec4 waterSources(vec3 p, float foot){
  vec2 at = vec2(dot(p, uRipE), dot(p, uRipN)); vec3 sum = vec3(0.);
  for (int i = 0; i < RIP_N; i++) { if (float(i) >= uRipCount) break; sum += sourceWave(uRipA[i], uRipB[i], uRipS[i], at, foot); }
  return vec4(sum.x, uRipE * sum.y + uRipN * sum.z);
}`;

/** Fine wind waves and rain rings, fragment shader only. Both give a slope as waterSources().yzw does. */
export const WATER_DETAIL_GLSL = `
#ifdef LITE
#define DW_N 6
#else
#define DW_N ${MAX_DETAIL}
#endif
uniform vec4 uDW[DW_N]; uniform float uDSteep, uRain;
// lost: the slope too fine for the pixel, to make the glint wider instead.
vec3 waterDetail(vec3 p, float foot, out float lost){
  vec3 g = vec3(0.); lost = 0.;
  for (int i = 0; i < DW_N; i++) {
    vec4 w = uDW[i]; float k = length(w.xyz); if (k <= 0.) continue;
    float see = smoothstep(2., .7, k * foot); lost += (1. - see * see) * uDSteep * uDSteep * .5;
    if (see > 0.) g += w.xyz / k * (uDSteep * see * cos(dot(w.xyz, p) + w.w));
  }
  return g;
}
// One drop per cell and turn, each at its own place and moment. at: metres on the ground.
vec2 rainLayer(vec2 at, float t, float seed){
  vec2 cell = floor(at), r = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3))) + seed) * 43758.5453);
  float turn = fract(t * 1.3 + r.x * 7.), wet = step(fract(r.y * 13. + floor(t * 1.3 + r.x * 7.) * .618), uRain);
  vec2 d = at - cell - .3 - .4 * r; float l = length(d), u = (l - turn * .28) * 40.;
  return wet * (1. - turn) * (1. - turn) * sin(u * 2.5) * exp(-u * u * .5) * d / max(l, 1e-3);
}
// pos: a position that stays on the ground (vD), up: the normal there. uRain 0..1.
vec3 waterRain(vec3 pos, vec3 up, float t, float foot){
  if (uRain <= 0. || foot > .04) return vec3(0.);
  vec3 a = abs(up); vec2 q = a.y >= a.x && a.y >= a.z ? pos.xz : a.x >= a.z ? pos.zy : pos.xy;
  vec2 g = rainLayer(q * 2.5, t, 0.);
#ifndef LITE
  g += rainLayer(q * 3.3 + 17.3, t + .37, 4.1) + rainLayer(q * 1.9 + 41.7, t + .71, 9.2);
#endif
  vec3 v = a.y >= a.x && a.y >= a.z ? vec3(g.x, 0., g.y) : a.x >= a.z ? vec3(0., g.y, g.x) : vec3(g, 0.);
  return (v - up * dot(v, up)) * .35 * smoothstep(.04, .01, foot);
}`;

/** Looking into the water from above. uWaterK and uWaterDeep come from waterOptics(). */
export const WATER_OPTICS_GLSL = `
uniform vec3 uWaterK, uWaterDeep;
// cos: of the angle to the normal, in the air.
float waterFresnel(float cosi){
  float c = clamp(cosi, 0., 1.), t = sqrt(1. - (1. - c * c) / ${F(N_WATER * N_WATER)}), a = (c - ${F(N_WATER)} * t) / (c + ${F(N_WATER)} * t), b = (t - ${F(N_WATER)} * c) / (t + ${F(N_WATER)} * c); return (a * a + b * b) * .5;
}
// The refracted ray (rd: from the eye, n: surface normal) down to a level floor \`depth\` below. Returns the way from the surface point to the floor.
vec3 waterToFloor(vec3 rd, vec3 n, vec3 up, float depth){
  vec3 r = refract(rd, n, ${F(1 / N_WATER)}); return r * (max(0., depth) / max(.2, -dot(r, up)));
}
// Bright moving lines on the floor. p: place on the floor; its mean is 1.
float waterCaustic(vec3 p, float depth, float t, float foot){
#ifdef LITE
  return 1.;
#else
  float see = smoothstep(.5, .1, foot) * smoothstep(.05, .6, depth) * exp(-depth * .12); if (see <= 0.) return 1.;
  vec3 q = p * 2.1 + .6 * sin(p.yzx * 1.3 + t * .7);
  float w = sin(q.x + t) + sin(q.y * 1.13 - t * .9) + sin(q.z * .91 + t * 1.2), v = 1. - abs(w) / 3.;
  return 1. + (pow(v, 6.) * 4. - 1.) * see * .6;
#endif
}
// The colour to use as albedo of the water. floorCol: albedo of the floor, path: from waterToFloor, caustic: from waterCaustic.
// The sun's light loses what the surface reflects; what the eye loses there is left to the reflection (mix by waterFresnel).
vec3 waterLook(vec3 floorCol, vec3 path, vec3 up, vec3 sunDir){
  float depth = -dot(path, up), mus = max(.05, dot(up, sunDir)), in_ = sqrt(1. - (1. - mus * mus) / ${F(N_WATER * N_WATER)}), view = max(0., depth) / max(.01, length(path));
  vec3 keep = exp(-uWaterK * max(0., depth) * (1. / in_ + 1. / max(.2, view)));
  if (depth <= 0.) keep = vec3(1.);
  return (1. - waterFresnel(mus)) * (floorCol * .54 / (1. - .48 * floorCol) * keep + uWaterDeep * (1. - keep));
}`;
