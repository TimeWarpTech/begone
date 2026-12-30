// Cheap sky seen in a reflected direction, and shadows of clouds on ground and buildings. Only pure imports, so the JS twin also loads in Node.
// SKY_REFLECT_GLSL goes right after ATMO (shaders.js): it uses its uniforms, chap, sunT, airMS, fogFrom, cloudCover, puff and nz.
// The air is one scattering step through the whole column, with the same phase functions and sunlight as march().

import { smooth } from '#core/math.ts';
import { toTriple } from '#core/triple.ts';
import type { Triple } from '#core/types.ts';
import { dot, mix } from './shared.ts';

export const SHADOW = 0.85,
  SHEET = 0.92,
  SUN_RADIUS = 0.00465,
  DISC_GAIN = 20,
  GROUND = 0.18;

export const SKY_REFLECT_GLSL = `
// km from height h0 up to the shell at height H, for a ray with mu against the local up (h0 < H).
float shellT(float h0, float H, float mu){ float b = (uR + h0) * mu, c = (h0 - H) * (2.*uR + h0 + H), q = sqrt(max(0., b*b - c)); return b > 0. ? -c / (b + q) : q - b; }
// The part of direct sunlight that reaches p (km from the centre of the world) through the clouds. dist = km from the camera.
float cloudSun(vec3 p, float dist){
  float sheet = 1. - uCloud.z * ${SHEET}, a = 0.;
  if (uCloud.x > 0. && uCloud.y <= .5) {
  float r = length(p), h = r - uR, mu = dot(p, uSun) / r, H = uCloud.x;
#ifdef PUFFS
  if (uWx.x >= 0.) H = uSkyO.z + uSkyO.w * .3; // where the clouds you see have their body
#endif
  float fade = smoothstep(.02, .12, mu) * smoothstep(0., .15, H - h);
  if (fade > 0.) {
  vec3 d = normalize(p + uSun * shellT(h, H, mu)), q = (d - uUp) * uR; float away = length(q);
#ifdef PUFFS
  if (uWx.x >= 0.) {
    float near = smoothstep(140., 70., away);
    if (near < 1.) a = smoothstep(.18, .85, texture2DLodEXT(uCloudMap, lonlat(d), 0.).r) * .96;
    if (near > 0.) {
      vec2 s = uSkyO.xy + vec2(dot(q, uSkyE), dot(q, uSkyN)); float l = clamp(log2(max(dist, .5) * .09), 0., 5.), n = puff(s, l), low;
#ifndef LITE
      n += (nz(s / 1.3, l + 2.) - .5) * .05;
#endif
      low = uSkyK.x > .99 ? 0. : smoothstep(uSkyK.x - .005, uSkyK.x + .075, n) * .97;
#ifndef LITE
      if (uSkyK.y <= .99) { float m = nz(s / 96. + .43, l) * .5 + nz(s / 12. + .29, l + 1.) * .5; low = 1. - (1. - low) * (1. - smoothstep(uSkyK.y - .015, uSkyK.y + .11, m) * .4); }
#endif
      a = mix(a, low, near);
    }
  } else
#endif
  // No weather: the planet's picture of clouds, with the same small shapes as the sky when there is time for them.
#ifdef LITE
  a = smoothstep(.18, .85, texture2DLodEXT(uCloudMap, lonlat(d), 0.).r) * .96;
#elif defined(PUFFS)
  a = cloudPicture(d, globe(uCloudMap, d).r, away);
#else
  a = cloudCover(d, away); // also the great storm of Titan
#endif
  a *= fade; }
  }
  return min(sheet, 1. - a * ${SHADOW});
}
// What a mirror at height h (km) with local up \`up\` sees towards r. sunGain: 1 draws the Sun disc, 0 where the shader has its own glint. blur = roughness in radians.
// The sunlight it needs is worked out before, by skyLight() for the same up and h. It does not depend on r, so two mirrors at one place share it: every copy of it costs a second to compile on Windows.
vec3 skyE, skyS, skyS1, skyS2; // what an eclipse leaves, then sunlight at the place, in the air above it, at the clouds
float skyDeck(float h){
  float H = uCloud.x;
#ifdef PUFFS
  if (uWx.x >= 0. && uCloud.y <= .5 && h < H) H = max(h + .05, uSkyO.z + uSkyO.w * .3);
#endif
  return H;
}
// mirror = false: only the sunlight at the place (skyS), for what reflects nothing.
void skyLight(vec3 up, float h, bool mirror){
  float ms = dot(up, uSun); skyE = ecl(up * (uR + h)); skyS = skyS1 = skyS2 = vec3(0.); int n = mirror ? 3 : 1;
  for (int i = 0; i < n; i++) { vec3 s = sunT(i == 0 ? h : i == 1 ? h + uHR * .7 : skyDeck(h), ms); if (i == 0) skyS = s; else if (i == 1) skyS1 = s; else skyS2 = s; }
}
vec3 skyMirror(vec3 r, vec3 up, float h, float sunGain, float blur){
  float mr = dot(up, r), ms = dot(up, uSun), nu = dot(r, uSun), m = max(0., mr);
  vec3 e = skyE, L = vec3(0.), T = vec3(1.);
  if (uHas > .5) {
    float aR = uHR * exp(-h / uHR) * chap((uR + h) / uHR, m), aM = uHM * exp(-h / uHM) * chap((uR + h) / uHM, m), g = uG;
    float pR = .0597 * (1. + nu*nu), pM = min(4., .0796 * (1. - g*g) / pow(max(1e-3, 1. + g*g - 2.*g*nu), 1.5));
    vec3 tau = uRay * aR + uExt * aM, sR = uRay * aR, sM = uMie * aM, lit = (1. - exp(-tau)) / max(tau, vec3(1e-5)); T = exp(-tau);
    vec3 Ts = skyS1, many = uTab > .5 ? airMS(h + uHR * .5, ms) : vec3(.035 * smoothstep(-.12, .35, ms));
    L = uE * e * lit * (Ts * (sR * pR + sM * pM) + uLit * (sR + sM) * many * uUnder);
    // The blue of the evening and the warm band where the Sun went down, as dusk() of the sky.
    if (uOz > .5) { float k = smoothstep(-.3, -.02, ms) * smoothstep(.3, .02, ms), side = .5 + .5 * nu;
      L += ((1. - .5 * uTab) * k * k * mix(vec3(.05, .11, .27), vec3(.11, .23, .50), smoothstep(-.12, .02, ms)) * (.55 + .75 * side * side)
        + vec3(1., .36, .09) * .55 * smoothstep(-.21, -.03, ms) * smoothstep(.06, -.05, ms) * exp(-m * 11.) * pow(side, 5.)) * (1. - T) * exp(-max(0., h) / 12.); }
    L *= 1. - .85 * uCloud.z; L = mix(L, vec3(dot(L, vec3(.3333))), .85 * uCloud.z);
  }
  // Night: a faint floor, moonlight and city light.
  L += vec3(.0012, .0018, .0035) * uHas + uMoon.w * vec3(.10, .17, .34) * (1. - T);
  if (uCity.w > 0.) { float side = length(uCity.xyz); L += uCity.w * vec3(1., .79, .58) * (.24 * (1. - side) + .76 * exp(-m * (4. + side * 5.))) * mix(1., 2.4 * pow(.5 + .5 * dot(r, uCity.xyz / max(side, .001)), 4.), side); }
  float a = SUN_RADIUS_, w = a + blur;
  if (sunGain > 0.) L += skyS * e * ${DISC_GAIN}. * sunGain * (a * a) / (w * w) * smoothstep(w * 1.4, w * .7, length(r - uSun)) * (1. - uCloud.z);
  // Clouds in the mirror.
  if (uCloud.x > 0.) {
    float cover = uCloud.y > .5 ? 1. : 0., H = skyDeck(h);
    if (uCloud.y <= .5 && h < uCloud.x) {
#ifdef PUFFS
      if (uWx.x >= 0.) {
#ifdef LITE
        cover = uWx.x * .8;
#else
        float t = shellT(h, H, m); vec2 s = uSkyO.xy + vec2(dot(r, uSkyE), dot(r, uSkyN)) * t;
        cover = uSkyK.x > .99 ? 0. : mix(uWx.x * .8, smoothstep(uSkyK.x - .005, uSkyK.x + .075, puff(s, clamp(log2(max(t, .5) * .12), 0., 4.))) * .97, smoothstep(90., 35., t));
#endif
      } else
#endif
      cover = smoothstep(.18, .85, texture2DLodEXT(uCloudMap, lonlat(normalize(up * (uR + h) + r * shellT(h, H, m))), 0.).r) * .96;
    }
    cover = max(cover, uCloud.z) * smoothstep(-.02, .05, mr);
    if (cover > 0.) { vec3 c = uCloudTint * .92 * (skyS2 * e * (max(0., ms) * .8 + .16) + uLit * uAmb * e * smoothstep(-.12, .3, ms) * .7) * mix(.8, .34, uFog.w) + uFlash * vec3(.5, .55, .7); L = mix(L, c, cover); }
  }
  // Downwards the mirror sees the lit ground and streets.
  if (mr < .05) { vec3 g = ${GROUND} * (skyS * e * max(0., ms) * 1.6 * (1. - uWx.y) + uLit * uAmb * smoothstep(-.14, .4, ms) + vec3(.003)); L = mix(g, L, smoothstep(-.08, .05, mr)); }
  // The same fog as in the sky: it lies on the ground, so a mirror high up shows a clear sky. A way down ends on the ground.
  if (uWx.z > 0.) L = mix(uFog.rgb, L, uFogH.y > 0. ? fogFrom(h, mr, mr < 0. ? min(60., (max(0., h - uFogH.x) + .1) / -mr) : 60.) : exp(-uWx.z * min(60., .45 / max(.004, mr))));
  return max(L, vec3(0.));
}
vec3 skyColor(vec3 r, vec3 up, float h, float sunGain, float blur){ skyLight(up, h, true); return skyMirror(r, up, h, sunGain, blur); }
vec3 skyColor(vec3 r){ return skyColor(r, uUp, max(0., uCamH), 1., 0.); } // from where the camera is
`.replace('SUN_RADIUS_', `max(uEs.x, ${SUN_RADIUS})`);

// ---------- the same maths in JavaScript, for tests ----------
// u holds the uniforms under their GLSL names without the u: { R, HR, HM, G, ray, mie, ext, E, lit, amb, sun, has, oz, sheet (uCloud.z), cover (cover along the ray), closed, fog, fogH ([uFogH.x, uFogH.y]), fogCol, wet (uWx.y) }.
const RGB: Triple = [0, 1, 2];
/** `f` for red, green and blue, in that order. */
const rgb = (f: (i: number) => number) => toTriple(RGB.map(f));
/** The uniforms of the shader under their GLSL names without the u, as far as the air and the fog need them. */
export type SkyUniforms = {
  R: number;
  HR: number;
  HM: number;
  G: number;
  ray: Triple;
  mie: Triple;
  ext: Triple;
  E: number;
  lit: Triple;
  amb: Triple;
  sun: Triple;
  has: boolean | number;
  oz?: boolean | number;
  sheet?: number;
  cover?: number;
  closed?: boolean | number;
  fog: number;
  fogH?: [low: number, per: number];
  fogCol: Triple;
  wet?: number;
};
export function chap(X: number, mu: number) {
  const c = Math.sqrt(1.5708 * X);
  if (mu >= 0) return c / ((c - 1) * mu + 1);
  const s = Math.sqrt(Math.max(0, 1 - mu * mu)),
    e = (X * mu * mu) / (1 + s);
  return 2 * c * Math.exp(Math.min(e, 60)) - c / ((c - 1) * -mu + 1);
}
export function shellT(R: number, h0: number, H: number, mu: number) {
  const b = (R + h0) * mu,
    c = (h0 - H) * (2 * R + h0 + H),
    q = Math.sqrt(Math.max(0, b * b - c));
  return b > 0 ? -c / (b + q) : q - b;
}
/** sunT without tables. */
export function sunT(u: SkyUniforms, h: number, mu: number): Triple {
  const r = u.R + h,
    s = Math.sqrt(Math.max(0, 1 - mu * mu)),
    tangent = mu < 0 ? h - (r * mu * mu) / (1 + s) : 1e3,
    open = smooth(-0.0012 * u.R, 0.0004 * u.R, tangent);
  if (open <= 0) return [0, 0, 0];
  if (!u.has) return toTriple(u.lit.map((l) => open * l));
  return rgb(
    (i) =>
      u.lit[i] *
      open *
      Math.exp(
        -u.ray[i] * u.HR * Math.exp(-h / u.HR) * chap(r / u.HR, mu) -
          u.ext[i] * u.HM * Math.exp(-h / u.HM) * chap(r / u.HM, mu),
      ),
  );
}
/** Share of direct sunlight left under a cloud that covers `a` (0..1) on the way to the Sun. mu = height of the Sun, below = cloud height minus the receiver's (km). */
export const cloudShare = (a: number, mu: number, below = 1, sheet = 0) =>
  Math.min(1 - sheet * SHEET, 1 - a * smooth(0.02, 0.12, mu) * smooth(0, 0.15, below) * SHADOW);
/** Light left after t km of fog from height h. */
export function fogFrom(u: SkyUniforms, h: number, mu: number, t: number) {
  const [low, per] = u.fogH ?? [0, 0];
  if (per <= 0) return Math.exp(-u.fog * t);
  const r = u.R + h,
    end = h + ((2 * r * mu + t) * t) / (Math.sqrt(Math.max(0, r * r + 2 * r * mu * t + t * t)) + r),
    a = Math.max(0, (h - low) * per),
    b = Math.max(0, (end - low) * per);
  return Math.exp(
    -u.fog * t * (Math.abs(b - a) < 0.02 ? Math.exp(-0.5 * (a + b)) : (Math.exp(-a) - Math.exp(-b)) / (b - a)),
  );
}
export function skyColor(u: SkyUniforms, r: Triple, up: Triple, h = 0, sunGain = 1, blur = 0): Triple {
  const mr = dot(up, r),
    ms = dot(up, u.sun),
    nu = dot(r, u.sun),
    m = Math.max(0, mr),
    sheet = u.sheet ?? 0;
  let L: Triple = [0, 0, 0],
    T: Triple = [1, 1, 1];
  if (u.has) {
    const aR = u.HR * Math.exp(-h / u.HR) * chap((u.R + h) / u.HR, m),
      aM = u.HM * Math.exp(-h / u.HM) * chap((u.R + h) / u.HM, m),
      g = u.G;
    const pR = 0.0597 * (1 + nu * nu),
      pM = Math.min(4, (0.0796 * (1 - g * g)) / Math.max(1e-3, 1 + g * g - 2 * g * nu) ** 1.5);
    const tau = rgb((i) => u.ray[i] * aR + u.ext[i] * aM),
      Ts = sunT(u, h + u.HR * 0.7, ms),
      many = 0.035 * smooth(-0.12, 0.35, ms);
    T = toTriple(tau.map((x) => Math.exp(-x)));
    L = rgb((i) => {
      const sR = u.ray[i] * aR,
        sM = u.mie[i] * aM,
        lit = (1 - T[i]) / Math.max(tau[i], 1e-5);
      return u.E * lit * (Ts[i] * (sR * pR + sM * pM) + u.lit[i] * (sR + sM) * many);
    });
    if (u.oz) {
      const k = smooth(-0.3, -0.02, ms) * smooth(0.3, 0.02, ms),
        side = 0.5 + 0.5 * nu,
        f = smooth(-0.12, 0.02, ms);
      const warm = 0.55 * smooth(-0.21, -0.03, ms) * smooth(0.06, -0.05, ms) * Math.exp(-m * 11) * side ** 5;
      L = rgb(
        (i) =>
          L[i] +
          (k * k * mix([0.05, 0.11, 0.27][i], [0.11, 0.23, 0.5][i], f) * (0.55 + 0.75 * side * side) +
            [1, 0.36, 0.09][i] * warm) *
            (1 - T[i]) *
            Math.exp(-Math.max(0, h) / 12),
      );
    }
    L = rgb((i) => L[i] * (1 - 0.85 * sheet));
    const grey = (L[0] + L[1] + L[2]) / 3;
    L = rgb((i) => mix(L[i], grey, 0.85 * sheet));
  }
  L = rgb((i) => L[i] + [0.0012, 0.0018, 0.0035][i] * (u.has ? 1 : 0));
  const a = SUN_RADIUS,
    w = a + blur,
    d = Math.hypot(r[0] - u.sun[0], r[1] - u.sun[1], r[2] - u.sun[2]);
  if (sunGain > 0) {
    const s = sunT(u, h, ms),
      disc = ((DISC_GAIN * sunGain * (a * a)) / (w * w)) * smooth(w * 1.4, w * 0.7, d) * (1 - sheet);
    L = rgb((i) => L[i] + s[i] * disc);
  }
  const cover = Math.max(u.closed ? 1 : (u.cover ?? 0), sheet) * smooth(-0.02, 0.05, mr);
  if (cover > 0) {
    const s = sunT(u, 1.5, ms);
    L = rgb((i) =>
      mix(
        L[i],
        0.92 * (s[i] * (Math.max(0, ms) * 0.8 + 0.16) + u.lit[i] * u.amb[i] * smooth(-0.12, 0.3, ms) * 0.7) * 0.8,
        cover,
      ),
    );
  }
  if (mr < 0.05) {
    const s = sunT(u, h, ms),
      k = smooth(-0.08, 0.05, mr);
    L = rgb((i) =>
      mix(
        GROUND *
          (s[i] * Math.max(0, ms) * 1.6 * (1 - (u.wet ?? 0)) + u.lit[i] * u.amb[i] * smooth(-0.14, 0.4, ms) + 0.003),
        L[i],
        k,
      ),
    );
  }
  if (u.fog > 0) {
    const f =
      u.fogH && u.fogH[1] > 0
        ? fogFrom(u, h, mr, mr < 0 ? Math.min(60, (Math.max(0, h - u.fogH[0]) + 0.1) / -mr) : 60)
        : Math.exp(-u.fog * Math.min(60, 0.45 / Math.max(0.004, mr)));
    L = rgb((i) => mix(u.fogCol[i], L[i], f));
  }
  return toTriple(L.map((v) => Math.max(0, v)));
}
