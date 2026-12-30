// Breaking waves: the overturning lip and the air tube under it, the peel along the crest, spray, mist, bubbles and the impacts.
// Local frame of the sea: metres, x and z level, y up, 0 = mean sea level. The sea itself comes in as `sample(sea, bathy, x, z, t)`
// (see docs/superpowers/specs/2026-12-29-ocean-design.md); this module only reads it.
//
// A cross section lives in the frame of its crest: f = metres ahead of the crest along the way it travels, y = height.
// The lip is made of water thrown off the crest faster than the wave runs, so seen from the crest each bit flies a parabola.
import {
  Color3,
  Constants,
  Effect,
  Mesh,
  type Scene,
  ShaderMaterial,
  TransformNode,
  VertexBuffer,
  VertexData,
} from '../core/babylon.ts';
import { clamp, smooth } from '../core/math.ts';
import type { Bathymetry, Point, Sea } from '../underwater/types.ts';
import type {
  BreakerEnvUpdate,
  BreakerNode,
  BreakerOptions,
  BreakerShape,
  CarveUniforms,
  CrestNode,
  CrossSection,
  Direction,
  Flight,
  Impact,
  Knot,
  LipRoot,
  Particle,
  SeaEnv,
  SeaFunction,
  SeaLookup,
  SectionInput,
  SectionNode,
  SectionPart,
  SectionPoint,
} from './types.ts';
import { WATER_OPTICS_GLSL, waterOptics } from './water.ts';

const G = 9.81,
  RHO = 1025;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const NOISE_TABLE = Float32Array.from({ length: 1024 }, (_, i) => hash(i)); // looked up: tens of thousands of these a frame
const vnoise = (x: number) => {
  const i = Math.floor(x),
    f = x - i;
  return lerp(NOISE_TABLE[i & 1023], NOISE_TABLE[(i + 1) & 1023], f * f * (3 - 2 * f)) * 2 - 1;
};

// ---------- pure maths ----------
/** Seconds until something thrown at w0 upward has dropped `drop` metres. */
export const fallTime = (drop: number, w0: number) => (w0 + Math.sqrt(w0 * w0 + 2 * G * Math.max(0, drop))) / G;
/** Where the water that left the root (fR, yR) `a` seconds ago is now. urel: how much faster than the wave it flies. */
export const lipPoint = (a: number, { fR, yR, urel, w0 }: LipRoot) => ({
  f: fR + urel * a,
  y: yR + w0 * a - 0.5 * G * a * a,
});
/** Thickness of the sheet; u = 0 at the root, 1 at the tip of a lip that has landed. It thins as it stretches and keeps a small rim. */
export const sheetThickness = (u: number, th0: number) =>
  th0 * (1 - 0.65 * smooth(0, 0.8, u) + 0.1 * Math.exp(-(((u - 1) / 0.08) ** 2)));
/** Seconds a crest takes to stand up before it throws, and to die after it has landed. */
export const LEAD = 1.0,
  COLLAPSE = 1.8;
/** 0 = just a wave, 1 = fully breaking. tau: seconds since the throw began, Tf: how long the lip flies. */
export const breakStrength = (tau: number, Tf: number, Tc = COLLAPSE) =>
  tau < 0 ? smooth(-LEAD, 0, tau) : 1 - smooth(Tf, Tf + Tc, tau);
/** Speed at which the breaking point runs along the crest. angle: between crest and foam line, as surfers measure it. */
export const peelSpeed = (c: number, angle = Math.PI / 4) => c / Math.tan(angle);
/** Unevenness along the crest, -1..1. l: metres along it. */
export const crestOffset = (l: number, seed = 0) =>
  clamp(0.7 * vnoise(l * 0.23 + seed * 17.3) + 0.3 * vnoise(l * 0.71 + seed * 5.1));

/** Gives each place of one crest (`j` = column, sorted, `brk` 0..1, `start` = when it throws, or null) its time to break.
 *  It starts at the worst place and runs sideways from there, never everywhere at once. Places not ready stay closed. */
export function schedulePeel<N extends CrestNode>(
  nodes: N[],
  t: number,
  spacing: number,
  speed: number,
  { on = 0.5, ready = 0.12, reach = 14 } = {},
): N[] {
  for (;;) {
    let seed: N | null = null;
    for (const n of nodes)
      if (
        n.start === null &&
        n.brk >= on &&
        (!seed || n.brk > seed.brk) &&
        !nodes.some((m) => m.start !== null && !m.spent && Math.abs(m.j - n.j) <= reach)
      )
        seed = n;
    if (seed) seed.start = t + LEAD;
    const spread = (i: number, from: number) => {
      const n = nodes[i],
        m = nodes[from];
      if (n.start !== null || n.brk < ready || m.start === null || Math.abs(n.j - m.j) !== 1) return;
      const step = (spacing / speed) * (0.8 + 0.45 * hash(n.j * 3.7));
      n.start = Math.max(t + step, m.start + step);
    };
    for (let i = 1; i < nodes.length; i++) spread(i, i - 1);
    for (let i = nodes.length - 2; i >= 0; i--) spread(i, i + 1);
    if (!seed) return nodes;
  }
}

/** A thing in the air (or a bubble, with g < 0) after `t` seconds, with linear drag k towards the wind. Exact, so any step size gives the same path. */
export function ballistic(
  p: Point,
  v: Point,
  k: number,
  wind: Direction | null | undefined,
  t: number,
  g = G,
  out: Flight = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
): Flight {
  const wx = wind?.x ?? 0,
    wz = wind?.z ?? 0;
  if (k < 1e-6)
    return Object.assign(out, {
      x: p.x + v.x * t,
      y: p.y + v.y * t - 0.5 * g * t * t,
      z: p.z + v.z * t,
      vx: v.x,
      vy: v.y - g * t,
      vz: v.z,
    });
  const e = Math.exp(-k * t),
    m = (1 - e) / k,
    ty = -g / k;
  out.x = p.x + wx * t + (v.x - wx) * m;
  out.y = p.y + ty * t + (v.y - ty) * m;
  out.z = p.z + wz * t + (v.z - wz) * m;
  out.vx = wx + (v.x - wx) * e;
  out.vy = ty + (v.y - ty) * e;
  out.vz = wz + (v.z - wz) * e;
  return out;
}
export const impactEnergy = (mass: number, speed: number) => 0.5 * mass * speed * speed;

// ---------- the cross section ----------
const ARC = new Float64Array(25); // length along the lip, scratch
const N_BACK = 12,
  N_LIP = 15,
  N_FACE = 16,
  N_APRON = 7;
export const PROFILE_N = N_BACK + 2 * N_LIP + N_FACE + N_APRON;
// Fixed per point of the section: how much of it dissolves into the plain sea, and how much it tears into drops (the tip of the lip only).
export const FADE = Array.from({ length: PROFILE_N }, (_, i) => smooth(0, 6, i) * smooth(0, 7, PROFILE_N - 1 - i));
export const FRAY = Array.from({ length: PROFILE_N }, (_, i) => {
  const d = Math.abs(i - (N_BACK + N_LIP - 0.5));
  return d > 4 ? 0 : 1 - smooth(0.5, 4, d);
});
// The inner face of the lip is pushed about exactly as the outer one above it, or the thin sheet would cross itself and show holes.
const TWIN = Uint8Array.from({ length: PROFILE_N }, (_, i) =>
  i >= N_BACK + N_LIP && i < N_BACK + 2 * N_LIP ? 2 * N_BACK + 2 * N_LIP - 1 - i : i,
);
const LIPNESS = Float32Array.from({ length: PROFILE_N }, (_, i) => Math.exp(-(((i - N_BACK - N_LIP) / 7) ** 2)));
/** The sizes of one breaker. p: { H wave height, c wave speed, yC height of the crest, yL of the water in front, vary -1..1 }. */
export function breakerShape(p: SectionInput): BreakerShape {
  const v = p.vary ?? 0,
    H = p.H,
    fR = H * (0.22 + 0.08 * v),
    yR = p.yC + H * (0.12 + 0.05 * v),
    th0 = 0.24 * H,
    w0 = 0.7 * Math.sqrt(H / 2) * (1 + 0.3 * v);
  const Tf = fallTime(yR - th0 / 2 - p.yL, w0),
    urel = clamp(0.5 * p.c, (0.7 * H) / Tf, (1.25 * H) / Tf) * (1 + 0.12 * v),
    fb = fR + urel * Tf + 0.35 * H;
  return { H, fR, yR, yL: p.yL, th0, w0, Tf, urel, fb, fe: fb + 1.6 * H, back: 3 * H, rec: 0.45 * H };
}
const bez = (a: number, b: number, c: number, d: number, u: number) => {
  const v = 1 - u;
  return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
};
/**
 * The line of the water surface through one breaker, from behind the crest over the lip, back under it, down the face and out in front.
 * p as breakerShape, plus sea(f): height of the plain sea, and l: place along the crest. Always PROFILE_N points
 * { f, y, th: thickness of water behind the surface, foam 0..1, open: how much sky it sees, part }.
 */
export function crossSection(p: SectionInput, tau: number, out?: CrossSection): CrossSection {
  const s = breakerShape(p),
    { H, fR, yR, yL, Tf, urel, w0, fb, fe } = s,
    sea = p.sea,
    l = p.l ?? 0;
  const q = clamp((tau - Tf) / COLLAPSE),
    k = breakStrength(tau, Tf),
    w = smooth(-LEAD, -LEAD * 0.6, tau) * (1 - smooth(0.85, 1, q));
  const kLip = tau < 0 ? k : 1 - smooth(0, 0.5, q),
    kFace = tau < 0 ? k : 1 - smooth(0.05, 0.75, q);
  const A = clamp(tau, 0, Tf),
    th0 = s.th0 * smooth(0, 0.12, A),
    rec = s.rec * smooth(0, 0.55 * Tf, A);
  const centre = { fR, yR: yR - th0 / 2, urel, w0 },
    land = fR + urel * Tf;
  // After landing, what is left is a tumbling roller of foam that runs on ahead and sinks.
  const roller = (f: number) =>
    H * 0.3 * Math.sin(Math.PI * clamp(q * 1.15)) * Math.exp(-(((f - (land + p.c * 0.35 * q)) / (0.75 * H)) ** 2));
  const churn = (f: number) =>
    H *
    0.13 *
    Math.sin(Math.PI * q) *
    (vnoise(f * 1.9 + l * 1.3 + tau * 2.2) + 0.5 * vnoise(f * 4.3 - l * 2.9 - tau * 3.1));
  const blank = (): SectionPoint => ({ part: 'back', f: 0, y: 0, th: 0, foam: 0, open: 0 });
  const pts = out?.points ?? Array.from({ length: PROFILE_N }, blank);
  let i = 0;
  const put = (part: SectionPart, f: number, y: number, weight: number, th: number, foam: number, open: number) => {
    const base = sea(f),
      o = pts[i++],
      mess = q > 0 ? roller(f) + churn(f) * smooth(0, 0.3 * H, f + 0.3 * H) : 0;
    o.part = part;
    o.f = f;
    o.y = base + 0.04 * w + weight * (y - base) + mess;
    o.th = Math.max(0, th);
    o.foam = clamp(foam);
    o.open = open;
  };
  const broke = smooth(0, 0.25, q),
    shut = smooth(0, 0.5 * Tf, A) * (1 - q),
    top = sea(fR);
  for (let n = 0; n < N_BACK; n++) {
    const u = n / N_BACK,
      f = lerp(-s.back, fR, u),
      base = sea(f);
    put(
      'back',
      f,
      base + (yR - top) * u ** 4,
      kLip,
      lerp(3, s.th0, u * u),
      broke * u * 0.9 + 0.25 * smooth(0.8, 1, u) * k,
      1,
    );
  }
  // The lip, spaced evenly along its length so that nothing stretches.
  const arc = ARC,
    fine = arc.length - 1;
  arc[0] = 0;
  let prev = lipPoint(0, centre);
  for (let n = 1; n <= fine; n++) {
    const c = lipPoint((A * n) / fine, centre),
      ex = c.f - prev.f,
      ey = c.y - prev.y;
    arc[n] = arc[n - 1] + Math.sqrt(ex * ex + ey * ey);
    prev = c;
  }
  const at = (u: number) => {
    const want = u * arc[fine];
    let n = 1;
    while (n < fine && arc[n] < want) n++;
    const d = arc[n] - arc[n - 1];
    return (A * (n - 1 + (d > 0 ? (want - arc[n - 1]) / d : 0))) / fine;
  };
  const lip: { c: { f: number; y: number }; nf: number; ny: number; th: number; a: number }[] = [];
  for (let n = 0; n < N_LIP; n++) {
    const u = n / (N_LIP - 1),
      a = at(u),
      c = lipPoint(a, centre),
      vy = w0 - G * a,
      v = Math.hypot(urel, vy),
      th = sheetThickness(a / Tf, th0) * (n === N_LIP - 1 ? 0.35 : 1);
    lip.push({ c, nf: -vy / v, ny: urel / v, th, a });
  }
  const tip = { f: lip[N_LIP - 1].c.f, y: lip[N_LIP - 1].c.y };
  for (const m of lip)
    put(
      'outer',
      m.c.f + (m.nf * m.th) / 2,
      m.c.y + (m.ny * m.th) / 2,
      kLip,
      m.th + 0.04,
      Math.max(broke, 0.85 * smooth(0.55, 1, m.a / Tf) + 0.2 * (m.a / Tf)),
      1,
    );
  for (let n = N_LIP - 1; n >= 0; n--) {
    const m = lip[n];
    put(
      'inner',
      m.c.f - (m.nf * m.th) / 2,
      m.c.y - (m.ny * m.th) / 2,
      kLip,
      m.th + 0.04,
      Math.max(broke, 0.5 * smooth(0.7, 1, m.a / Tf)),
      1 - 0.75 * shut,
    );
  }
  // The face: hollow under the lip, then steep, then flat into the trough.
  const P0f = lip[0].c.f - (lip[0].nf * th0) / 2,
    P0y = lip[0].c.y - (lip[0].ny * th0) / 2;
  for (let n = 1; n <= N_FACE; n++) {
    const u = n / N_FACE;
    const f = bez(P0f, fR - 1.5 * rec + 0.04 * H, fR + 0.14 * H - 0.35 * rec, fb, u),
      y = bez(P0y, P0y - 0.28 * H, yL + 0.04 * H, yL, u);
    const landed = smooth(0.85 * Tf, Tf, tau) * Math.exp(-(((f - land) / (0.3 * H)) ** 2));
    put(
      'face',
      f,
      y,
      kFace,
      lerp(0.35 + 2 * u, 3, u),
      Math.max(smooth(0.02, 0.5, q) * 0.9, landed),
      1 - 0.7 * shut * (1 - smooth(0.4, 0.9, u)),
    );
  }
  const end = sea(fe) + 0.02;
  for (let n = 1; n <= N_APRON; n++) {
    const u = n / N_APRON,
      f = lerp(fb, fe, u),
      landed = smooth(0.9 * Tf, 1.1 * Tf, tau) * Math.exp(-(((f - land) / (0.45 * H)) ** 2));
    put(
      'apron',
      f,
      lerp(yL, end, smooth(0, 1, u)),
      kFace * (1 - smooth(0.7, 1, u)),
      3,
      Math.max(broke * (1 - u) * 0.8, landed),
      1,
    );
  }
  const res: CrossSection = { points: pts, root: { f: fR, y: yR }, tip, Tf, strength: k, weight: w, shape: s, q, A };
  return out ? Object.assign(out, res) : res;
}

// ---------- cutting the plain sea out from under the breaker ----------
/** Height of the hollow face at f, as the sea must be cut to. k: { fR, yR, yL, fb, fe, rec }. */
export function faceHeight(k: Pick<Knot, 'fR' | 'yR' | 'yL' | 'fb' | 'fe' | 'rec'>, f: number) {
  const f0 = k.fR - 1.1 * k.rec - 0.1;
  if (f < k.fb) {
    const u = clamp((f - f0) / (k.fb - f0));
    return k.yL + (k.yR - k.yL) * (1 - u) ** 3;
  }
  return k.yL + smooth(k.fb, k.fe, f) * (k.yR - k.yL);
}
/** The height the plain sea may have at (x, z) if it has height y. knots: from Breaker.knots. Never raises. */
export function carve(knots: Knot[], x: number, z: number, y: number) {
  let sum = 0,
    to = 0;
  for (const k of knots) {
    const rx = x - k.x,
      rz = z - k.z,
      f = rx * k.dx + rz * k.dz,
      l = Math.abs(rz * k.dx - rx * k.dz);
    if (l >= k.half || f < k.fR - 1.1 * k.rec - 1 || f > k.fe) continue;
    const w = (1 - l / k.half) * k.w;
    sum += w;
    to += w * (faceHeight(k, f) - 0.14);
  }
  return sum > 0 ? lerp(y, Math.min(y, to / sum), Math.min(1, sum)) : y;
}
export const MAX_KNOTS = 24;
/** The same for the vertex shader of the sea. xz in the local frame of the sea; uniforms from Breaker.carveUniforms(). */
export const BREAKER_CARVE_GLSL = `
uniform vec4 uBrkA[${MAX_KNOTS}], uBrkB[${MAX_KNOTS}], uBrkC[${MAX_KNOTS}]; uniform float uBrkN;
float breakerCarve(vec2 xz, float y){
  float sum = 0., to = 0.;
  for (int i = 0; i < ${MAX_KNOTS}; i++) {
    if (float(i) >= uBrkN) break;
    vec4 a = uBrkA[i], b = uBrkB[i], c = uBrkC[i]; vec2 r = xz - a.xy; float f = dot(r, a.zw), l = abs(r.y * a.z - r.x * a.w);
    if (l >= c.w || f < b.x - 1.1 * c.y - 1. || f > c.x) continue;
    float f0 = b.x - 1.1 * c.y - .1, h;
    if (f < b.w) h = b.z + (b.y - b.z) * pow(1. - clamp((f - f0) / (b.w - f0), 0., 1.), 3.);
    else h = b.z + smoothstep(b.w, c.x, f) * (b.y - b.z);
    float w = (1. - l / c.w) * c.z; sum += w; to += w * (h - .14);
  }
  return sum > 0. ? mix(y, min(y, to / sum), min(1., sum)) : y;
}`;

// ---------- looks ----------
const NOISE = `float bh(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bn(vec2 x){ vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(bh(i), bh(i + vec2(1,0)), f.x), mix(bh(i + vec2(0,1)), bh(i + vec2(1,1)), f.x), f.y); }`;

Effect.ShadersStore.breakerWaterVertexShader = `precision highp float; attribute vec3 position, normal; attribute vec4 color; attribute vec2 uv; attribute float fray;
uniform mat4 world, viewProjection; uniform float uLogC; varying vec3 vW, vN; varying vec4 vC; varying vec2 vU; varying float vFD, vFray; varying vec3 vL;
void main(){ vFray = fray; vL = position; vec4 w = world * vec4(position, 1.); vW = w.xyz; vN = mat3(world) * normal; vC = color; vU = uv; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * uLogC; }`;
// vC: x thickness of the water behind the surface in metres, y foam, z opacity, w how much of the sky is seen.
Effect.ShadersStore.breakerWaterFragmentShader = `precision highp float; varying vec3 vW, vN; varying vec4 vC; varying vec2 vU; varying float vFD, vFray; varying vec3 vL;
uniform vec2 uDrift; uniform vec3 uEye, uSun, uSunCol, uSkyTop, uSkyHor, uUp; uniform float uTime, uLogC;
${WATER_OPTICS_GLSL}
${NOISE}
// Cells of bubbles: distance to the nearest centre, and how far from the wall between two cells.
vec2 cells(vec2 x){
  vec2 i = floor(x), f = fract(x); float a = 9., b = 9.;
  for (int y = -1; y <= 1; y++) for (int k = -1; k <= 1; k++) {
    vec2 g = vec2(float(k), float(y)), r = g + vec2(bh(i + g), bh(i + g + 19.19)) - f; float d = dot(r, r);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return vec2(sqrt(a), sqrt(b) - sqrt(a));
}
// x: how much of the water the foam covers here; y: the light and shade of its grain.
vec2 foamAt(vec2 q, float amount){
  q += (vec2(bn(q * 1.3 + uTime * .4), bn(q * 1.3 + 9.2 - uTime * .3)) - .5) * .7;
  float patchy = bn(q * .9) * .55 + bn(q * 2.3 + 7.1) * .3 + bn(q * 5.7 + 3.3) * .15;
  vec2 c1 = cells(q * 3.6), c2 = cells(q * 10.5 + 4.7);
  float dense = amount * 1.5 + (patchy - .5) * 1.5 - .25;
  // Holes open inside the cells first, so what is left is a net.
  float walls = 1. - smoothstep(.04, .1 + max(0., dense) * .7, c1.y), fine = 1. - smoothstep(.03, .12 + max(0., dense) * .5, c2.y);
  // The net is torn and frothy, never a clean honeycomb.
  float torn = smoothstep(.2, .62, bn(q * 4.3 + 2.9) * .65 + bn(q * 13.) * .35), froth = smoothstep(.5, .8, bn(q * 17. + 5.) * .5 + patchy * .5);
  float cover = max(smoothstep(0., .45, dense) * max(max(walls, fine * .8) * (.25 + .75 * torn), froth * .7), smoothstep(.45, 1., dense));
  // Grain: every bubble a little dome, with shade between the clumps.
  return vec2(cover, .68 + .2 * patchy + .16 * (1. - c2.x) + .12 * (1. - c1.x) + .3 * (bn(q * 23.) - .5));
}
void main(){
  float alpha = vC.z;
  // Only the edge of the thrown sheet comes apart: soft fingers of water, thinning into the spray.
  if (vFray > 0.) {
    float finger = bn(vec2(vU.x * 7., vU.y * .7 - uTime * 2.)) * .65 + bn(vec2(vU.x * 19., vU.y * 2. - uTime * 5.)) * .35;
    alpha *= 1. - smoothstep(-.1, .1, vFray * vFray * .8 - finger - .1) * smoothstep(.1, .5, vC.y);
  }
  // Flat water with no foam is the plain sea again: let that one show, which knows its bed, or the strip is seen as a dark patch.
  alpha *= 1. - .85 * smoothstep(.86, .99, abs(dot(normalize(vN), uUp))) * (1. - smoothstep(.05, .45, vC.y)) * smoothstep(.3, 1.5, vC.x);
  if (alpha < .02) discard;
  vec3 V = normalize(uEye - vW), N = normalize(vN);
  // Ripples of three sizes, carried along with the sheet.
  vec2 p = vec2(vU.x, vU.y - uTime * .7);
  vec3 rip = vec3(0.);
  float s = 2.3, a = .17;
  for (int i = 0; i < 3; i++) { vec2 q = p * s * vec2(1.5, .6) + vec2(float(i) * 17.3, uTime * (.5 + float(i) * .4)); rip += vec3(bn(q) - .5, bn(q + 31.7) - .5, bn(q + 71.3) - .5) * a; s *= 2.7; a *= .75; }
  N = normalize(N + rip);
  if (dot(N, V) < 0.) N = reflect(N, V);
  float F = waterFresnel(dot(N, V)), open = vC.w;
  vec3 R = reflect(-V, N); float ry = dot(R, uUp);
  vec3 sky = mix(uSkyHor, uSkyTop, sqrt(clamp(ry, 0., 1.)));
  vec3 refl = mix(uWaterDeep * 2.5 + uSkyHor * .06, sky, smoothstep(-.15, .1, ry) * open);
  float sunUp = clamp(dot(uSun, uUp) * 2.5, 0., 1.), lit = max(0., dot(N, uSun));
  float foamLit = max(0., dot(normalize(mix(normalize(vN) * sign(dot(vN, V) + 1e-4), uUp, .65)), uSun));
  vec3 body = uWaterDeep * (uSunCol * (.55 + .6 * lit) * sunUp + uSkyHor) * 1.5;
  // Light that comes through: thin sheets and crests glow turquoise, most of all against the sun.
  float thin = exp(-vC.x * 2.1), back = pow(max(0., dot(-V, normalize(uSun - uUp * dot(uSun, uUp) * .5))), 4.);
  vec3 through = exp(-uWaterK * (vC.x * 4. + .6)) * vec3(.045, .24, .21);
  // Water drawn out along the sheet is never one even colour.
  body *= .78 + .3 * bn(vec2(vU.x * 3.2, vU.y * .8 - uTime * 1.4)) + .16 * bn(vec2(vU.x * 11., vU.y * 3. - uTime * 3.));
  body += through * thin * (uSunCol * sunUp * (.3 + 1.1 * back) + uSkyHor * .35) * (.45 + .55 * open);
  vec3 col = mix(body, refl, F) + uSunCol * sunUp * open * pow(max(0., dot(R, uSun)), 350.) * 5. * (F * 4. + .2);
  float streak = smoothstep(.62, .85, bn(vec2(vU.x * 5.5, vU.y * .9 - uTime * 2.6))) * smoothstep(1., .15, vC.x);
  col = mix(col, (uSkyHor + uSunCol * sunUp * .2) * .8, streak * .22 * open);
  // Foam: a lace of bubble walls where thin, closing into a grainy mass where thick.
  if (vC.y > .01) {
    // Laid on the place in the sea, not on the sheet, so no stretching smears it, and it rides with the wave:
    // from above on the flat, from ahead (along the crest, and height) on the steep faces.
    float flatness = smoothstep(.5, .8, abs(dot(normalize(vN), uUp)));
    vec2 f = vec2(0.);
    if (flatness > 0.) f += foamAt((vL.xz - uDrift) * 1.5, vC.y) * flatness;
    if (flatness < 1.) f += foamAt(vec2(vU.x, vL.y - uTime * .5) * 1.5, vC.y) * (1. - flatness);
    vec3 foam = (uSunCol * sunUp * (.12 + .2 * foamLit) + uSkyTop * .3 + uSkyHor * .3) * f.y * (.6 + .4 * open) + through * .08;
    col = mix(col, foam, f.x * (.6 + .4 * smoothstep(0., .5, vC.y)));
  }
  gl_FragColor = vec4(pow(col, vec3(1. / 2.2)), alpha);
  gl_FragDepthEXT = log2(vFD) * uLogC * .5;
}`;

// Droplets, mist, foam lumps and bubbles: one quad each, turned to the eye in view space. normal carries the velocity.
Effect.ShadersStore.breakerSprayVertexShader = `precision highp float; attribute vec3 position, normal; attribute vec4 color; attribute vec2 uv;
uniform mat4 world, view, projection; uniform float uLogC; varying vec2 vU; varying vec4 vC; varying float vFD;
void main(){
  vec4 p = view * world * vec4(position, 1.); vec3 v = (view * world * vec4(normal, 0.)).xyz;
  float size = color.x, sp = length(v.xy), len = size; vec2 a = vec2(1., 0.);
  if (color.z < .5 && sp > .3) { a = v.xy / sp; len = size + min(sp * .004, .035); }
  p.xy += a * uv.x * len + vec2(-a.y, a.x) * uv.y * size;
  vU = uv; vC = color; gl_Position = projection * p; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * uLogC;
}`;
Effect.ShadersStore.breakerSprayFragmentShader = `precision highp float; varying vec2 vU; varying vec4 vC; varying float vFD;
uniform vec3 uSunCol, uSkyTop, uSkyHor; uniform float uLogC;
${NOISE}
void main(){
  float r = dot(vU, vU); if (r >= 1.) discard;
  float kind = vC.z, a = vC.y, seed = vC.w * 37.;
  vec3 col = uSunCol * .22 + uSkyTop * .3 + uSkyHor * .3;
  // A drop in flight: a small bright bead with a tapering tail, not a disc.
  if (kind < .5) { float along = vU.x * .5 + .5, w = vU.y / (.25 + .75 * along); a *= smoothstep(1., .2, w * w) * smoothstep(0., .7, along) * smoothstep(1., .8, along); col *= 1. + .5 * smoothstep(.55, .85, along); }
  else if (kind < 1.5) { float n = bn(vU * 2.2 + seed); a *= (1. - r) * (1. - r) * (.4 + 1.2 * n); }
  else if (kind < 2.5) {
    // A burst of broken water: many drops of different sizes, thickest in the middle, with no outline of its own.
    float c = cos(seed), sn = sin(seed); vec2 w = mat2(c, sn, -sn, c) * vU + (vec2(bn(vU * 3. + seed), bn(vU * 3. - seed)) - .5) * .55;
    vec2 g = w * 7. + seed, i = floor(g), f = fract(g); float h = bh(i), rad = .08 + .34 * bh(i + 7.7) * bh(i + 2.2);
    float dots = smoothstep(rad, rad * .3, length(f - .5 - (vec2(bh(i + 3.1), bh(i + 5.3)) - .5) * (1. - 2. * rad))) * step(.35 + r, h);
    float n = bn(w * 4. + seed) * .55 + bn(w * 10. - seed) * .3 + bn(w * 23.) * .15;
    float core = smoothstep(.42, .8, n) * (1. - smoothstep(0., .75, r));
    a *= max(dots * .8, core) * (1. - r); col *= .85 + .4 * n;
  }
  else { a *= smoothstep(1., .75, r) * (.18 + .82 * smoothstep(.3, .85, r)); col = col * vec3(.55, .85, .88) + .06; }
  if (a < .004) discard;
  gl_FragColor = vec4(pow(col, vec3(1. / 2.2)), a);
  gl_FragDepthEXT = log2(vFD) * uLogC * .5;
}`;

const SUN = { x: -0.45, y: 0.42, z: 0.35 };
/** The same two shaders for who does the screen's gamma later, as the game does. */
for (const n of ['breakerWater', 'breakerSpray']) {
  Effect.ShadersStore[`${n}LinVertexShader`] = Effect.ShadersStore[`${n}VertexShader`];
  Effect.ShadersStore[`${n}LinFragmentShader`] = Effect.ShadersStore[`${n}FragmentShader`]
    .replace('pow(col, vec3(1. / 2.2))', 'clamp(col, 0., 8.)')
    .replaceAll('normalize(vN)', 'normalize(vN + uUp * 1e-4)');
} // a sheet folded flat has no normal: one such dot would bloom into a square
/** The water material of the breaker. env: { sun, sunColor [r,g,b], skyTop, skyHorizon, up, turbid }, linear colours. drift: how far the foam has ridden, { x, z }. */
export function waterMaterial(scene: Scene, env: SeaEnv, clock: () => number, drift = { x: 0, z: 0 }, lin = '') {
  const m = new ShaderMaterial(
    'breakerWater',
    scene,
    { vertex: `breakerWater${lin}`, fragment: `breakerWater${lin}` },
    {
      attributes: ['position', 'normal', 'color', 'uv', 'fray'],
      uniforms: [
        'world',
        'viewProjection',
        'uEye',
        'uSun',
        'uSunCol',
        'uSkyTop',
        'uSkyHor',
        'uUp',
        'uTime',
        'uLogC',
        'uWaterK',
        'uWaterDeep',
        'uDrift',
      ],
      needAlphaBlending: true,
    },
  );
  m.backFaceCulling = false;
  m.forceDepthWrite = true;
  m.onBindObservable.add(() => {
    const e = m.getEffect(),
      cam = scene.activeCamera;
    if (!e || !cam) return;
    const s = env.sun,
      l = Math.hypot(s.x, s.y, s.z) || 1,
      o = waterOptics(env.turbid);
    e.setVector3('uEye', cam.globalPosition);
    e.setFloat3('uSun', s.x / l, s.y / l, s.z / l);
    e.setFloat3('uUp', env.up.x, env.up.y, env.up.z);
    e.setFloat3('uSunCol', ...env.sunColor);
    e.setFloat3('uSkyTop', ...env.skyTop);
    e.setFloat3('uSkyHor', ...env.skyHorizon);
    e.setFloat3('uWaterK', o.K[0], o.K[1], o.K[2]);
    e.setFloat3('uWaterDeep', o.deep[0], o.deep[1], o.deep[2]);
    e.setFloat('uTime', clock() % 600);
    e.setFloat2('uDrift', drift.x, drift.z);
    e.setFloat('uLogC', 2 / Math.log2(cam.maxZ + 1));
  });
  return m;
}
export const defaultEnv = (): SeaEnv => ({
  sun: { ...SUN },
  sunColor: [2.4, 2.2, 1.9],
  skyTop: [0.13, 0.27, 0.55],
  skyHorizon: [0.5, 0.62, 0.74],
  up: { x: 0, y: 1, z: 0 },
  turbid: 0.25,
});

// ---------- particles ----------
export const DROP = 0,
  MIST = 1,
  FOAM = 2,
  BUBBLE = 3;
//          drag, gravity, life, alpha, growth per second
const KINDS: [drag: number, gravity: number, life: number, alpha: number, growth: number][] = [
  [0.45, G, 1.5, 0.7, 0],
  [2.6, 0.5, 2.6, 0.13, 0.9],
  [2.2, 5, 1.1, 0.92, 0.55],
  [4, -1.3, 2.4, 0.7, 0.05],
];
export class Particles {
  declare max: number;
  declare count: number;
  declare next: number | undefined;
  declare pos: Float32Array;
  declare vel: Float32Array;
  declare age: Float32Array;
  declare life: Float32Array;
  declare size: Float32Array;
  declare floor: Float32Array;
  declare kind: Uint8Array;
  declare seed: Float32Array;
  declare vp: Float32Array;
  declare vn: Float32Array;
  declare vc: Float32Array;
  declare mesh: Mesh;
  constructor(scene: Scene, parent: TransformNode, max: number, env: SeaEnv, lin = '') {
    Object.assign(this, {
      max,
      count: 0,
      pos: new Float32Array(max * 3),
      vel: new Float32Array(max * 3),
      age: new Float32Array(max),
      life: new Float32Array(max),
      size: new Float32Array(max),
      floor: new Float32Array(max),
      kind: new Uint8Array(max),
      seed: new Float32Array(max),
    });
    this.vp = new Float32Array(max * 12);
    this.vn = new Float32Array(max * 12);
    this.vc = new Float32Array(max * 16);
    const uv = new Float32Array(max * 8),
      indices = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      uv.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      indices.set(
        [0, 1, 2, 0, 2, 3].map((k) => k + i * 4),
        i * 6,
      );
    }
    const mesh = new Mesh('breakerSpray', scene);
    this.mesh = mesh;
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.alphaIndex = 3;
    Object.assign(new VertexData(), {
      positions: this.vp,
      normals: this.vn,
      colors: this.vc,
      uvs: uv,
      indices,
    }).applyToMesh(mesh, true);
    const m = new ShaderMaterial(
      'breakerSpray',
      scene,
      { vertex: `breakerSpray${lin}`, fragment: `breakerSpray${lin}` },
      {
        attributes: ['position', 'normal', 'color', 'uv'],
        uniforms: ['world', 'view', 'projection', 'uSunCol', 'uSkyTop', 'uSkyHor', 'uLogC'],
        needAlphaBlending: true,
      },
    );
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.alphaMode = Constants.ALPHA_COMBINE;
    mesh.material = m;
    m.onBindObservable.add(() => {
      const e = m.getEffect(),
        cam = scene.activeCamera;
      if (!e || !cam) return;
      e.setColor3('uSunCol', new Color3(...env.sunColor));
      e.setColor3('uSkyTop', new Color3(...env.skyTop));
      e.setColor3('uSkyHor', new Color3(...env.skyHorizon));
      e.setFloat('uLogC', 2 / Math.log2(cam.maxZ + 1));
    });
  }
  add(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    floor: number,
    life = 1,
  ) {
    // Full: the oldest places are taken over in turn.
    let i = this.count;
    if (i < this.max) this.count++;
    else {
      i = ((this.next ?? 0) + 1) % this.max;
      this.next = i;
    }
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = KINDS[kind][2] * life * (0.6 + 0.8 * Math.random());
    this.size[i] = size;
    this.floor[i] = floor;
    this.kind[i] = kind;
    this.seed[i] = Math.random();
  }
  step(dt: number, wind: Direction) {
    const p = { x: 0, y: 0, z: 0 },
      v = { x: 0, y: 0, z: 0 },
      o: Flight = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    for (let i = 0; i < this.count; i++) {
      const j = i * 3,
        k = this.kind[i],
        [drag, g] = KINDS[k];
      p.x = this.pos[j];
      p.y = this.pos[j + 1];
      p.z = this.pos[j + 2];
      v.x = this.vel[j];
      v.y = this.vel[j + 1];
      v.z = this.vel[j + 2];
      ballistic(p, v, drag, k === BUBBLE ? null : wind, dt, g, o);
      this.age[i] += dt;
      const gone =
        this.age[i] >= this.life[i] ||
        (k === BUBBLE ? o.y > this.floor[i] : k !== MIST && o.vy < 0 && o.y < this.floor[i]);
      if (gone) {
        const last = --this.count;
        if (i !== last) {
          for (const a of [this.pos, this.vel]) a.copyWithin(j, last * 3, last * 3 + 3);
          for (const a of [this.age, this.life, this.size, this.floor, this.kind, this.seed]) a[i] = a[last];
          i--;
        }
        continue;
      }
      this.pos[j] = o.x;
      this.pos[j + 1] = o.y;
      this.pos[j + 2] = o.z;
      this.vel[j] = o.vx;
      this.vel[j + 1] = o.vy;
      this.vel[j + 2] = o.vz;
    }
  }
  draw() {
    let n = this.count;
    for (let i = 0; i < n; i++) {
      const k = this.kind[i],
        t = this.age[i] / this.life[i],
        K = KINDS[k];
      const size = this.size[i] * (1 + K[4] * this.age[i]),
        a = K[3] * Math.min(1, this.age[i] * 14) * (1 - t * t);
      for (let q = 0; q < 4; q++) {
        const v = (i * 4 + q) * 3,
          c = (i * 4 + q) * 4;
        for (let d = 0; d < 3; d++) {
          this.vp[v + d] = this.pos[i * 3 + d];
          this.vn[v + d] = this.vel[i * 3 + d];
        }
        this.vc[c] = size;
        this.vc[c + 1] = a;
        this.vc[c + 2] = k;
        this.vc[c + 3] = this.seed[i];
      }
    }
    this.mesh.setEnabled(this.count > 0);
    if (!this.count) return;
    n = this.count;
    this.mesh.subMeshes[0].indexCount = n * 6;
    send(this.mesh, VertexBuffer.PositionKind, this.vp, n * 12);
    send(this.mesh, VertexBuffer.NormalKind, this.vn, n * 12);
    send(this.mesh, VertexBuffer.ColorKind, this.vc, n * 16);
  }
}

// ---------- the breaker ----------
const MAX_ROWS = 320,
  SUB = 4;
const FIELDS = 6; // x, y, z, thickness, foam, open
const send = (mesh: Mesh, kind: string, data: Float32Array, length: number) =>
  mesh.getVertexBuffer(kind)?.updateDirectly(data.subarray(0, length), 0);

export class Breaker {
  declare keys: Float32Array[];
  declare drift: Direction;
  declare scene: Scene;
  declare position: SeaLookup;
  declare onImpact: (impact: Impact) => void;
  declare columns: number;
  declare spacing: number;
  declare range: number;
  declare scanPerFrame: number;
  declare quality: number;
  declare peelAngle: number;
  declare env: SeaEnv;
  declare wind: Direction;
  declare nodes: BreakerNode[];
  declare knots: Knot[];
  /** The way the swell travels, once it is known. */
  declare D: Direction | null;
  declare time: number | null;
  declare scan: number;
  declare frame: number | undefined;
  declare eye: Direction | undefined;
  declare root: TransformNode;
  declare vp: Float32Array;
  declare vn: Float32Array;
  declare vc: Float32Array;
  declare vu: Float32Array;
  declare used: number;
  declare mesh: Mesh;
  declare material: ShaderMaterial;
  declare particles: Particles;
  declare ua: Float32Array | undefined;
  declare ub: Float32Array | undefined;
  declare uc: Float32Array | undefined;
  /** sample: the function of the sea. position: a cheaper one giving only place and state (no normal, no velocity), which is all that is used here. onImpact({ x, z, t, energy, vx, vz }): energy in joules for the metres of crest it stands for. */
  constructor(
    scene: Scene,
    sample: SeaFunction,
    {
      onImpact = () => {},
      columns = 44,
      spacing = 1.2,
      range = 32,
      scanPerFrame = 2,
      maxParticles = 7000,
      quality = 1,
      peelAngle = Math.PI / 4,
      env = {},
      position = sample.position ?? sample,
      linear = false,
    }: BreakerOptions = {},
  ) {
    Object.assign(this, {
      keys: [],
      drift: { x: 0, z: 0 },
      scene,
      position,
      onImpact,
      columns,
      spacing,
      range,
      scanPerFrame,
      quality,
      peelAngle,
      env: { ...defaultEnv(), ...env },
      wind: { x: 0, z: 0 },
      nodes: [],
      knots: [],
      D: null,
      time: null,
      scan: 0,
    });
    this.root = new TransformNode('breaker', scene);
    const V = MAX_ROWS * PROFILE_N;
    this.vp = new Float32Array(V * 3);
    this.vn = new Float32Array(V * 3);
    this.vc = new Float32Array(V * 4);
    this.vu = new Float32Array(V * 2);
    this.used = 0;
    const fray = new Float32Array(V);
    for (let v = 0; v < V; v++) fray[v] = FRAY[v % PROFILE_N];
    const indices = new Uint32Array((MAX_ROWS - 1) * (PROFILE_N - 1) * 6);
    let n = 0;
    for (let r = 0; r < MAX_ROWS - 1; r++)
      for (let i = 0; i < PROFILE_N - 1; i++) {
        const a = r * PROFILE_N + i,
          b = a + PROFILE_N;
        indices.set([a, b, a + 1, b, b + 1, a + 1], n);
        n += 6;
      }
    const mesh = new Mesh('breakerLip', scene);
    this.mesh = mesh;
    mesh.parent = this.root;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.alphaIndex = 2;
    Object.assign(new VertexData(), {
      positions: this.vp,
      normals: this.vn,
      colors: this.vc,
      uvs: this.vu,
      indices,
    }).applyToMesh(mesh, true);
    mesh.setVerticesData('fray', fray, false, 1);
    mesh.material = this.material = waterMaterial(
      scene,
      this.env,
      () => this.time ?? 0,
      this.drift,
      linear ? 'Lin' : '',
    );
    mesh.setEnabled(false);
    this.particles = new Particles(scene, this.root, maxParticles, this.env, linear ? 'Lin' : '');
  }
  /** Light and sky, and the wind: { sun, sunColor, skyTop, skyHorizon, up, turbid, windSpeed, windDir }. */
  setEnv(env: BreakerEnvUpdate) {
    Object.assign(this.env, env);
    if (env.windSpeed !== undefined)
      this.wind = { x: Math.cos(env.windDir ?? 0) * env.windSpeed, z: Math.sin(env.windDir ?? 0) * env.windSpeed };
  }
  carve(x: number, z: number, y: number) {
    return carve(this.knots, x, z, y);
  }
  carveUniforms(): CarveUniforms {
    this.ua ??= new Float32Array(MAX_KNOTS * 4);
    this.ub ??= new Float32Array(MAX_KNOTS * 4);
    this.uc ??= new Float32Array(MAX_KNOTS * 4);
    const A = this.ua,
      B = this.ub,
      C = this.uc;
    // Nearest to the eye first when there are too many.
    const e = this.eye ?? { x: 0, z: 0 },
      list = [...this.knots]
        .sort((a, b) => Math.hypot(a.x - e.x, a.z - e.z) - Math.hypot(b.x - e.x, b.z - e.z))
        .slice(0, MAX_KNOTS);
    list.forEach((k, i) => {
      A.set([k.x, k.z, k.dx, k.dz], i * 4);
      B.set([k.fR, k.yR, k.yL, k.fb], i * 4);
      C.set([k.fe, k.rec, k.w, k.half], i * 4);
    });
    return { uBrkA: A, uBrkB: B, uBrkC: C, uBrkN: list.length };
  }
  /** D, for who only runs after update() has found it. */
  way(): Direction {
    if (!this.D) throw new Error('The swell has no direction yet');
    return this.D;
  }
  at(sea: Sea, bathy: Bathymetry, l: number, s: number, t: number) {
    const D = this.way();
    return this.position(sea, bathy, -D.z * l + D.x * s, D.x * l + D.z * s, t);
  }

  update(sea: Sea, bathy: Bathymetry, t: number, focus: Direction) {
    const dt = this.time === null ? 0 : clamp(t - this.time, 0, 0.1);
    this.time = t;
    this.eye = focus;
    this.frame = (this.frame ?? 0) + 1;
    const here = this.position(sea, bathy, focus.x, focus.z, t),
      len = Math.hypot(here.dirx, here.dirz);
    // The columns are fixed in the world, so they are only laid anew when the swell has turned a lot.
    if (len > 0 && (!this.D || (here.dirx * this.D.x + here.dirz * this.D.z) / len < 0.9)) {
      this.D = { x: here.dirx / len, z: here.dirz / len };
      this.nodes = [];
    }
    if (!this.D) return;
    const sp = this.spacing,
      D = this.D,
      fl = -D.z * focus.x + D.x * focus.z,
      fs = D.x * focus.x + D.z * focus.z,
      j0 = Math.round(fl / sp),
      half = this.columns >> 1;
    this.track(sea, bathy, t, dt, j0, half, fs);
    // The first call looks everywhere, later ones a few columns at a time.
    const scans = dt === 0 ? this.columns : this.scanPerFrame;
    for (let n = 0; n < scans; n++) this.search(sea, bathy, t, j0 - half + (this.scan++ % this.columns), fs);
    this.build(sea, bathy, t, dt);
    this.particles.step(dt, this.wind);
    this.particles.draw();
  }
  search(sea: Sea, bathy: Bathymetry, t: number, j: number, fs: number) {
    const step = 2,
      l = j * this.spacing;
    let a: Particle | null = null,
      b: Particle | null = null;
    for (let s = fs - this.range; s <= fs + this.range; s += step) {
      const c = this.at(sea, bathy, l, s, t);
      if (
        a &&
        b &&
        b.y >= a.y &&
        b.y > c.y &&
        b.breaking >= 0.12 &&
        !this.nodes.some((n) => n.j === j && Math.abs(n.s - (s - step)) < 4)
      )
        this.nodes.push({ j, s: s - step, brk: b.breaking, c: b.c, start: null, hit: 0, idle: 0, smp: b });
      a = b;
      b = c;
    }
  }
  track(sea: Sea, bathy: Bathymetry, t: number, dt: number, j0: number, half: number, fs: number) {
    const d = 0.6,
      keep: BreakerNode[] = [],
      D = this.way(),
      frame = this.frame ?? 0;
    this.nodes.sort((a, b) => a.j - b.j || a.s - b.s);
    for (const n of this.nodes) {
      const l = n.j * this.spacing;
      n.s += n.c * dt;
      // The place is corrected every fourth frame; in between it runs on at the speed of the wave.
      if (((frame + n.j) & 3) === 0) {
        const a = this.at(sea, bathy, l, n.s - d, t),
          b = this.at(sea, bathy, l, n.s, t),
          c = this.at(sea, bathy, l, n.s + d, t),
          bend = a.y - 2 * b.y + c.y;
        n.s += bend < -1e-5 ? clamp((0.5 * d * (a.y - c.y)) / bend, -d, d) : c.y > a.y ? d : -d;
      }
      // Places are looked at in turns: every second frame where it is breaking or about to, every fourth elsewhere.
      // In between, the last look just rides on with the wave.
      const every = n.start !== null || n.brk >= 0.08 ? 1 : 3;
      if (((frame + n.j) & every) === 0) {
        n.smp = this.at(sea, bathy, l, n.s, t);
        n.c = n.smp.c;
        n.brk = n.smp.breaking;
      } else {
        n.smp.x += D.x * n.c * dt;
        n.smp.z += D.z * n.c * dt;
      }
      n.idle =
        n.brk < 0.12 && (n.start === null || (n.Tf !== undefined && t > n.start + n.Tf + COLLAPSE)) ? n.idle + dt : 0;
      const last = keep[keep.length - 1];
      if (last && last.j === n.j && Math.abs(last.s - n.s) < 3) {
        if (last.start === null && n.start !== null) keep[keep.length - 1] = n;
        continue;
      }
      if (n.idle < 1.5 && Math.abs(n.s - fs) < this.range + 6 && Math.abs(n.j - j0) <= half + 2) keep.push(n);
    }
    this.nodes = keep;
  }
  /** Places of one crest in neighbouring columns. */
  chains() {
    const done: BreakerNode[][] = [],
      open: BreakerNode[][] = [];
    for (const n of this.nodes) {
      let best: BreakerNode[] | null = null,
        gap = 5;
      for (const c of open) {
        const e = c[c.length - 1],
          g = Math.abs(e.s - n.s);
        if (e.j === n.j - 1 && g < gap) {
          best = c;
          gap = g;
        }
      }
      if (best) best.push(n);
      else open.push(done[done.push([n]) - 1]);
    }
    return done;
  }
  /** One node's cross section in the world. */
  section(sea: Sea, bathy: Bathymetry, t: number, n: SectionNode, tau: number) {
    const l = n.j * this.spacing,
      D = this.way(),
      m = n.smp,
      v = crestOffset(l, 1),
      H = Math.max(0.2, m.H * (1 + 0.14 * v));
    // Kept relative to the crest, so that it travels with it between looks.
    if (!n.line || (((this.frame ?? 0) + n.j) & 3) === 0) {
      const fs: number[] = [],
        ys: number[] = [];
      for (const u of [-3, -1.6, -0.7, 0, 0.9, 1.9, 3.6]) {
        const q = u === 0 ? m : this.at(sea, bathy, l, n.s + u * H, t),
          f = (q.x - m.x) * D.x + (q.z - m.z) * D.z;
        if (!fs.length || f > fs[fs.length - 1] + 0.01) {
          fs.push(f);
          ys.push(q.y - m.y);
        }
      }
      n.line = { fs, ys };
    }
    const { fs, ys } = n.line;
    const plain = (f: number) => {
      let i = 1;
      while (i < fs.length - 1 && fs[i] < f) i++;
      return m.y + lerp(ys[i - 1], ys[i], clamp((f - fs[i - 1]) / (fs[i] - fs[i - 1])));
    };
    const p = { H, c: m.c, yC: m.y, yL: Math.min(plain(1.9 * H), m.y - 0.75 * H), vary: v, l, sea: plain };
    n.section = crossSection(p, tau, n.section);
    return n.section;
  }
  build(sea: Sea, bathy: Bathymetry, t: number, dt: number) {
    const D = this.way(),
      sp = this.spacing,
      starts: number[] = [];
    let rows = 0;
    this.knots = [];
    for (const chain of this.chains()) {
      const c = chain.reduce((s, n) => s + n.c, 0) / chain.length;
      if (!rows) {
        this.drift.x = (this.drift.x + D.x * c * dt) % 512;
        this.drift.z = (this.drift.z + D.z * c * dt) % 512;
      }
      schedulePeel(chain, t, sp, peelSpeed(c, this.peelAngle));
      // Runs of places that show: each becomes a strip, closed at both ends by a flat row.
      let run: BreakerNode[] = [];
      const flush = () => {
        if (run.length && rows < MAX_ROWS) {
          starts.push(rows);
          rows = this.strip(sea, bathy, t, run, rows);
        }
        run = [];
      };
      for (const n of chain) {
        const tau = n.start === null ? -Infinity : t - n.start;
        // A lip that has come and gone no longer holds back its neighbours: the next crest may start beside it.
        if (n.Tf !== undefined && tau >= n.Tf + COLLAPSE) n.spent = true;
        if (tau <= -LEAD || n.spent) {
          flush();
          continue;
        }
        const s = this.section(sea, bathy, t, n, tau),
          sh = s.shape;
        n.Tf = s.Tf;
        run.push(n);
        const w = s.strength * (1 - smooth(0.15, 0.7, s.q));
        if (w > 0.01)
          this.knots.push({
            x: n.smp.x,
            z: n.smp.z,
            dx: D.x,
            dz: D.z,
            fR: sh.fR,
            yR: sh.yR,
            yL: sh.yL,
            fb: sh.fb,
            fe: sh.fe,
            rec: sh.rec * smooth(0, 0.55 * s.Tf, s.A),
            w,
            half: sp,
          });
        if (dt > 0) this.emit(t, dt, n, s, tau);
      }
      flush();
    }
    this.used = rows;
    this.upload(rows, starts);
  }
  strip(sea: Sea, bathy: Bathymetry, t: number, run: BreakerNode[], rows: number) {
    const D = this.way(),
      sp = this.spacing,
      E = { x: -D.z, z: D.x };
    let used = 0;
    const world = (n: BreakerNode, side: number) => {
      const row = used++;
      this.keys[row] ??= new Float32Array(PROFILE_N * FIELDS);
      const out = this.keys[row],
        m = n.smp;
      // The row beyond each end is the plain sea under the same line.
      let flat: CrossSection | null = null;
      if (side) {
        // The plain sea beside the run changes slowly: looked at again every fourth frame.
        n.ends ??= {};
        n.ends[side] ??= { j: n.j + side, s: n.s, smp: n.smp };
        const end: SectionNode = n.ends[side];
        if (!end.section || (((this.frame ?? 0) + n.j) & 3) === 2) {
          end.s = n.s;
          end.smp = this.at(sea, bathy, end.j * sp, n.s, t);
          this.section(sea, bathy, t, end, -LEAD);
        }
        flat = end.section ?? null;
      }
      const s = flat ?? n.section ?? this.section(sea, bathy, t, n, -LEAD),
        ox = flat ? m.x + E.x * sp * side : m.x,
        oz = flat ? m.z + E.z * sp * side : m.z;
      for (let i = 0, o = 0; i < PROFILE_N; i++, o += FIELDS) {
        const p = s.points[i];
        out[o] = ox + D.x * p.f;
        out[o + 1] = p.y;
        out[o + 2] = oz + D.z * p.f;
        out[o + 3] = p.th;
        out[o + 4] = p.foam;
        out[o + 5] = p.open;
      }
      return { data: out, alpha: flat ? 0 : s.weight, l: (n.j + side) * sp, H: s.shape.H };
    };
    const keys = [world(run[0], -1), ...run.map((n) => world(n, 0)), world(run[run.length - 1], 1)],
      last = keys.length - 1;
    for (let k = 0; k < last; k++) {
      const a = keys[Math.max(0, k - 1)].data,
        b = keys[k],
        c = keys[k + 1],
        d = keys[Math.min(last, k + 2)].data,
        B = b.data,
        C = c.data;
      for (let q = 0; q < SUB + (k === last - 1 ? 1 : 0) && rows < MAX_ROWS; q++, rows++) {
        const u = q / SUB,
          l = lerp(b.l, c.l, u),
          alpha = lerp(b.alpha, c.alpha, u),
          H = lerp(b.H, c.H, u);
        // Catmull-Rom weights, the same for the whole row.
        const u2 = u * u,
          u3 = u2 * u,
          wa = 0.5 * (-u3 + 2 * u2 - u),
          wb = 0.5 * (3 * u3 - 5 * u2 + 2),
          wc = 0.5 * (-3 * u3 + 4 * u2 + u),
          wd = 0.5 * (u3 - u2);
        const opacity = smooth(0, 0.35, alpha),
          lf = l * 2.1 + t * 0.6,
          ly = l * 1.3 - t * 0.9,
          l1 = l * 1.9 + t * 2.3,
          l2 = l * 0.9 - t * 1.7;
        let arc = 0,
          px = 0,
          py = 0,
          pz = 0;
        for (let i = 0; i < PROFILE_N; i++) {
          const o = i * FIELDS,
            v = rows * PROFILE_N + i;
          let x = wa * a[o] + wb * B[o] + wc * C[o] + wd * d[o],
            y = wa * a[o + 1] + wb * B[o + 1] + wc * C[o + 1] + wd * d[o + 1],
            z = wa * a[o + 2] + wb * B[o + 2] + wc * C[o + 2] + wd * d[o + 2];
          if (i) {
            const ex = x - px,
              ey = y - py,
              ez = z - pz;
            arc += Math.sqrt(ex * ex + ey * ey + ez * ez);
          }
          px = x;
          py = y;
          pz = z;
          // The edge of the lip is ragged: fingers and lumps that the next column does not have.
          const j = TWIN[i],
            oj = j * FIELDS,
            lipness = LIPNESS[j] * alpha;
          if (lipness > 0.01) {
            const finger = vnoise(lf) * 0.09 * H * lipness;
            x += D.x * finger;
            z += D.z * finger;
            y += vnoise(ly + j * 0.21) * 0.035 * H * lipness;
          }
          // Broken water is lumpy, not a sheet.
          const foam = lerp(B[o + 4], C[o + 4], u),
            froth = lerp(B[oj + 4], C[oj + 4], u) * alpha * H * FADE[j];
          if (froth > 0.01) y += froth * 0.065 * (vnoise(l1 + j * 0.31) + vnoise(l2 - j * 0.17));
          this.vp[v * 3] = x;
          this.vp[v * 3 + 1] = y;
          this.vp[v * 3 + 2] = z;
          this.vc[v * 4] = lerp(B[o + 3], C[o + 3], u);
          this.vc[v * 4 + 1] = foam;
          this.vc[v * 4 + 2] = opacity * FADE[i];
          this.vc[v * 4 + 3] = lerp(B[o + 5], C[o + 5], u);
          this.vu[v * 2] = l;
          this.vu[v * 2 + 1] = arc;
        }
      }
    }
    return rows;
  }
  /** starts: the first row of every strip; a normal is never taken across two of them. Only the rows in use go to the card. */
  upload(rows: number, starts = [0]) {
    const P = PROFILE_N,
      p = this.vp,
      nr = this.vn;
    for (let k = 0; k < starts.length; k++) {
      const first = starts[k],
        end = k + 1 < starts.length ? starts[k + 1] : rows;
      for (let r = first; r < end; r++) {
        const up = Math.min(end - 1, r + 1) * P,
          down = Math.max(first, r - 1) * P;
        for (let i = 0; i < P; i++) {
          const v = (r * P + i) * 3,
            a = (r * P + (i < P - 1 ? i + 1 : i)) * 3,
            b = (r * P + (i ? i - 1 : 0)) * 3,
            c = (up + i) * 3,
            d = (down + i) * 3;
          const ux = p[a] - p[b],
            uy = p[a + 1] - p[b + 1],
            uz = p[a + 2] - p[b + 2],
            wx = p[c] - p[d],
            wy = p[c + 1] - p[d + 1],
            wz = p[c + 2] - p[d + 2];
          // Across the crest (w) times along the profile (u) points out of the water.
          const x = wy * uz - wz * uy,
            y = wz * ux - wx * uz,
            z = wx * uy - wy * ux,
            l = Math.sqrt(x * x + y * y + z * z) || 1;
          nr[v] = x / l;
          nr[v + 1] = y / l;
          nr[v + 2] = z / l;
        }
      }
    }
    this.mesh.setEnabled(rows > 1);
    if (rows < 2) return;
    this.mesh.subMeshes[0].indexCount = (rows - 1) * (P - 1) * 6;
    send(this.mesh, VertexBuffer.PositionKind, p, rows * P * 3);
    send(this.mesh, VertexBuffer.NormalKind, nr, rows * P * 3);
    send(this.mesh, VertexBuffer.ColorKind, this.vc, rows * P * 4);
    send(this.mesh, VertexBuffer.UVKind, this.vu, rows * P * 2);
  }
  emit(t: number, dt: number, n: BreakerNode, s: CrossSection, tau: number) {
    const D = this.way(),
      sp = this.spacing,
      m = n.smp,
      sh = s.shape,
      H = sh.H,
      P = this.particles,
      floor = sh.yL,
      scale = this.quality * sp;
    const many = (rate: number) => {
        const x = rate * dt * scale;
        return Math.floor(x) + (Math.random() < x % 1 ? 1 : 0);
      },
      r = () => Math.random() - 0.5;
    // One particle somewhere along this column's metres, at f ahead of the crest, moving fv forward.
    const add = (
      kind: number,
      f: number,
      y: number,
      fv: number,
      up: number,
      side: number,
      size: number,
      spread: number,
      under = floor - 0.1,
    ) => {
      const l = r() * sp,
        ff = f + r() * spread;
      P.add(
        kind,
        m.x - D.z * l + D.x * ff,
        y + r() * spread * 0.5,
        m.z + D.x * l + D.z * ff,
        D.x * fv - D.z * side,
        up,
        D.z * fv + D.x * side,
        size * (0.6 + 0.8 * Math.random()),
        under,
      );
    };
    if (tau > -0.5 && tau < 0.15)
      for (let i = many(7); i > 0; i--)
        add(MIST, sh.fR - 0.2, sh.yR, m.c * 0.5 + r(), 0.6 + Math.random(), r(), 0.14 * H, 0.5);
    const vyTip = sh.w0 - G * s.A,
      forward = m.c + sh.urel;
    if (tau > 0.08 && tau < s.Tf) {
      for (let i = many(80); i > 0; i--)
        add(
          DROP,
          s.tip.f - Math.random() * 0.35,
          s.tip.y + Math.random() * 0.15,
          forward + r() * 2.4,
          vyTip + Math.random() * 1.8 - 0.5,
          r() * 1.6,
          0.011,
          0.2,
        );
      for (let i = many(3); i > 0; i--) add(MIST, s.tip.f, s.tip.y, m.c + r(), r(), r(), 0.12 * H, 0.4);
    }
    const speed = Math.hypot(sh.urel, G * sh.Tf - sh.w0);
    const hit = (strength: number, f: number) => {
      const length = Math.hypot(sh.urel * sh.Tf, sh.yR - sh.yL),
        energy = strength * impactEnergy(RHO * sh.th0 * 0.55 * length * sp, speed);
      this.onImpact({ x: m.x + D.x * f, z: m.z + D.z * f, t, energy, vx: D.x * forward, vz: D.z * forward });
      const k = this.quality * sp * strength * Math.min(1.6, H);
      for (let i = 110 * k; i >= 1; i--)
        add(
          DROP,
          f,
          floor + 0.15,
          m.c + (Math.random() - 0.3) * speed,
          Math.random() ** 1.5 * speed * 0.85,
          r() * 3,
          0.014,
          0.6,
        );
      for (let i = 14 * k; i >= 1; i--)
        add(
          FOAM,
          f,
          floor + 0.2,
          m.c + (Math.random() - 0.2) * 2.5,
          Math.random() * speed * 0.55,
          r() * 1.5,
          0.14 * H,
          0.7,
        );
      for (let i = 4 * k; i >= 1; i--)
        add(MIST, f, floor + 0.4, m.c * 0.8 + r() * 2, Math.random() * 2.2, r() * 2, 0.24 * H, 0.8);
      for (let i = 16 * k; i >= 1; i--)
        add(
          BUBBLE,
          f,
          floor - 0.15 - Math.random() * 0.6 * H,
          m.c * 0.4 + r() * 2,
          -Math.random() * 1.5,
          r(),
          0.035,
          0.8,
          floor,
        );
    };
    const land = sh.fR + sh.urel * sh.Tf;
    if (n.hit === 0 && tau >= sh.Tf) {
      n.hit = 1;
      hit(1, land);
    } else if (n.hit === 1 && tau >= sh.Tf + 0.35) {
      n.hit = 2;
      hit(0.3, land + 0.9 * H);
    }
    if (s.q > 0 && s.q < 0.75) {
      const fade = 1 - s.q / 0.75,
        f = land + m.c * 0.35 * s.q;
      for (let i = many(34 * fade); i > 0; i--)
        add(
          FOAM,
          f + r() * H,
          floor + 0.2 * H + Math.random() * 0.45 * H,
          m.c + r() * 2,
          Math.random() * 2.2,
          r(),
          0.1 * H,
          0.9,
        );
      for (let i = many(5 * fade); i > 0; i--)
        add(MIST, f, floor + 0.6 * H, m.c * 0.7, 0.4 + Math.random(), r(), 0.2 * H, 1);
      for (let i = many(22 * fade); i > 0; i--)
        add(DROP, f, floor + 0.3 * H, m.c + Math.random() * 2, Math.random() * 3.5 * fade, r() * 2, 0.011, 0.8);
      for (let i = many(8 * fade); i > 0; i--)
        add(BUBBLE, f - 0.5, floor - Math.random() * 0.5 * H, m.c * 0.6, r(), r(), 0.03, 1, floor);
    }
  }
  dispose() {
    this.mesh.material?.dispose();
    this.mesh.dispose();
    this.particles.mesh.material?.dispose();
    this.particles.mesh.dispose();
    this.root.dispose();
  }
}
