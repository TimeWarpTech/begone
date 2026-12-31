import {
  Color3,
  Constants,
  Effect,
  Material,
  Matrix,
  RawTexture,
  type Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
} from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { BodyDef, PlanetDef } from './types.ts';

type ShaderOptions = { attributes?: string[]; defines?: string[]; blend?: 'add' | 'pre' | 'mix' };
/** A picture of a world: its materials, how sharp it is (0 to 2), the picture and the average colour that stands in. */
type Picture = {
  users: [ShaderMaterial, string][];
  level: number;
  t: Texture | null;
  hue: RawTexture;
  busy?: boolean;
  retry?: number;
};
type Cache = {
  none?: RawTexture;
  noise?: RawTexture;
  ring?: RawTexture;
  heights?: Float32Array;
  pictures: Record<string, Texture>;
};
type Limits = Record<'low' | 'mid' | 'high', Float32Array>;

// Parts of the library that it does not name in its types.
type Compiling = { _compiledEffects: Record<string, Effect> };
type WithTextures = { _textures: Record<string, Texture> };
const compiling = (e: object): e is Compiling => '_compiledEffects' in e;
const textured = (m: object): m is WithTextures => '_textures' in m;
const vector = (a: readonly number[]) => new Vector3(a[0], a[1], a[2]);

import { AIR_TABLE_GLSL } from '#atmosphere/airTables.ts';
import {
  CLOUD_DENSITY_GLSL,
  CLOUD_MARCH_MAIN,
  CLOUD_SHADE_GLSL,
  CLOUD_SHADOW_MAIN,
  cloudCompositeMain,
  QUAD_VERT,
} from '#atmosphere/cloudShaders.ts';
import { SKY_REFLECT_GLSL } from '#atmosphere/skyReflect.ts';
import { airTables } from '#atmosphere/skytables.ts';
import { Q } from '#core/quality.ts';
import { driftPicture } from '#space/storms.ts';
import { WATER_DETAIL_GLSL, WATER_OPTICS_GLSL, WATER_SOURCES_GLSL } from '#water/water.ts';
import { HORIZON_GLSL } from './horizon.ts';
import { starRGB } from './shade.ts';

export const FAR = 1e14;
const LOGC = 2 / Math.log2(FAR + 1),
  F = (x: number) => {
    const s = String(x);
    return /[.e]/.test(s) ? s : s + '.';
  };

export const VERT = `precision highp float;
attribute vec3 position; uniform mat4 world, viewProjection; varying vec3 vW; varying float vFD;
void main(){ vec4 w = world * vec4(position,1.); vW = w.xyz; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)}; }`;
const VERT_T = VERT.replace('uniform mat4 world', 'uniform mat4 uTurn, world').replace(
  'viewProjection * w;',
  'viewProjection * (uTurn * w);',
); // for worlds that turn on their own
export const HEAD = `#extension GL_EXT_frag_depth : enable
precision highp float; precision highp sampler2D; precision highp samplerCube;
varying vec3 vW; varying float vFD; uniform vec3 uCam, uFwd; uniform float uTime;
#define PI 3.14159265
float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
// The eight corners at once: h13 of each, four at a time.
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  vec4 X = fract(vec4(i.x, i.x+1., i.x, i.x+1.) * .1031), Y = fract(vec4(i.y, i.y, i.y+1., i.y+1.) * .1031), S = X * 31.32 + Y * (Y + 31.32); vec2 Z = fract(vec2(i.z, i.z+1.) * .1031);
  vec4 A = S + Z.x * (X + X + 31.32), B = S + Z.y * (X + X + 31.32), n = mix(fract((X + Y + A + A) * (Z.x + A)), fract((X + Y + B + B) * (Z.y + B)), f.z);
  vec2 m = mix(n.xy, n.zw, f.y); return mix(m.x, m.y, f.x); }
#ifdef LITE
#define OCT 3
#else
#define OCT 5
#endif
// Always 0, but the compiler cannot know it. Direct3D writes out every turn of a loop whose length it can work out, and takes a minute for it: such loops go to N + HOLD.
#define HOLD (uTime < -1. ? 1 : 0)
float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<OCT+HOLD;i++){ s+=a*vn(p); p=p*2.07+3.7; a*=.5; } return s; }
vec2 lonlat(vec3 d){ return vec2(atan(d.z, d.x) / (2.*PI) + .5, asin(clamp(d.y,-1.,1.)) / PI + .5); }
vec4 globe(sampler2D s, vec3 d){ vec2 u = lonlat(d), a = dFdx(u), b = dFdy(u); a.x -= floor(a.x + .5); b.x -= floor(b.x + .5); return textureGrad(s, u, a, b); }
vec3 lin(vec3 c){ return c * c * (c * .305 + .682) + c * .0125; }
float dith(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - .5) / 160.; }
`;
/** Depth for the vertex shader, before the exact one of the fragment shader. */
export const LOG_Z = `gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)};`;
export const DEPTH = `gl_FragDepthEXT = log2(vFD) * ${F(LOGC / 2)};`;
const depthAt = (m: string) => `gl_FragDepthEXT = log2(1. + max(.1, ${m})) * ${F(LOGC / 2)};`;

// Single scattering with an analytic (Chapman) sunlight path. Lengths are km, heights are above the reference radius.
export const ATMO = `
uniform float uR, uCamH, uHR, uHM, uG, uTop, uE, uHas; uniform vec3 uUp, uSun, uRay, uMie, uExt, uAmb, uUnder;
uniform sampler2D uCloudMap; uniform vec4 uCloud; uniform vec3 uCloudTint; uniform vec2 uCloudTurn; uniform vec4 uStormA, uStormB; // uCloudTurn: a closed deck that races round its planet (Venus)
// uVol.x = how much of the low clouds the volume draws (clouds.js); the flat layer keeps the rest and what is far.
uniform vec4 uVol;
// Live weather: uWx = cover here (-1: unknown), how much of the sun is hidden, fog per km, snow on the ground. uFog = its colour, dark rain clouds. uDrift = moved by the wind, wet ground.
uniform vec4 uWx, uFog, uDrift; uniform float uFlash; uniform vec2 uFogH; // height of the ground here (km), and 1 / the height in which fog thins out (0: it is the same at every height)
// uMoon = the way to the Moon and how strongly it lights the night. uOz = 1 where ozone colours the air (it makes the evening sky blue).
uniform vec4 uMoon; uniform float uOz;
// uCity = light of the cities in the night sky: towards the brightest side, and how strong.
uniform vec4 uCity;
// uLit = how bright daylight is this far from the Sun, in the colour of the star. uEcA, uEcB = worlds that may hide the Sun (place in km, radius). uEs = half the width of the Sun, 1 / its distance, 1 when the shadow is the Earth's.
uniform vec3 uLit; uniform vec4 uEcA, uEcB, uEs;
#ifdef FLAT
uniform float uFlat; uniform vec3 uSunT; // a flat planet is drawn in stretched space, but moons and their shadows are round in real space
#endif
float ecl1(vec3 p, vec4 o){
  vec3 q = o.xyz - p; float l = length(q); q /= l; 
#ifdef FLAT
  vec3 s = normalize(uSunT - p * uEs.y);
#else
  vec3 s = normalize(uSun - p * uEs.y);
#endif
  float a = uEs.x, b = o.w / l, k = abs(a - b), least = b >= a ? 0. : 1. - b*b / (a*a); return dot(q, s) <= 0. ? 1. : mix(least, 1., smoothstep(k, a + b, length(cross(q, s))));
}
// The part of the Sun that is free at a place, counted in km from the centre of the world.
vec3 ecl(vec3 p){ vec3 c = vec3(1.); if (uEcA.w > 0.) {
#ifdef FLAT
  p.y /= uFlat;
#endif
  float e = ecl1(p, uEcA); c = vec3(e) + uEs.z * (1. - e) * vec3(.075, .016, .005); if (uEcB.w > 0.) c *= ecl1(p, uEcB); } return c; } // the air of the Earth bends some red light into its shadow
float chap(float X, float mu){
  float c = sqrt(1.5708 * X), g = c / ((c - 1.) * abs(mu) + 1.), s = sqrt(max(0., 1. - mu*mu)), e = X * mu*mu / (1. + s);
  return mu >= 0. ? g : 2. * c * exp(min(e, 60.)) - g;
}
// uTab = the spectral tables of this world have arrived. uHz = how much thicker the haze is than usual today. uBend = n - 1 of the air at the ground, and sqrt(PI R / 2 HR).
uniform float uTab, uHz; uniform vec2 uBend;
${AIR_TABLE_GLSL}
// Where light from angle mu is really seen: air bends it. The same formula is in skytables.js.
float bent(float h, float mu){
  float r = uR + h, s = sqrt(max(0., 1. - mu*mu)), own = uBend.x * exp(-max(h, -1.) / uHR) * s / (abs(mu) + 1. / uBend.y);
  return uBend.x <= 0. || mu > .3 ? mu : mu + s * (mu >= 0. ? own : max(0., 2. * uBend.x * uBend.y * exp(-max(0., h - r * mu*mu / (1. + s)) / uHR) - own));
}
vec3 sunT(float h, float mu){
  mu = bent(h, mu);
  float r = uR + h, s = sqrt(max(0., 1. - mu*mu)), tangent = mu < 0. ? h - r * mu*mu / (1. + s) : 1e3;
  float open = smoothstep(-.0012 * uR, .0004 * uR, tangent); vec3 T = vec3(1.); // one way out: a return in the middle makes the Windows compiler very slow
  if (uHas >= .5 && open > 0.) {
    vec3 haze = uExt * uHM * exp(-h / uHM) * chap(r / uHM, mu);
    if (uTab > .5) T = airT(h, mu) * exp(-haze * (1. - 1. / uHz));
    else {
      float oz = 1. / sqrt(mu*mu + .0079); if (mu < 0.) oz = 22.5 - oz;
      T = exp(-uRay * uHR * exp(-h / uHR) * chap(r / uHR, mu) - haze - uOz * oz * exp(-max(0., h - 20.) / 10.) * vec3(.0098, .028, .0013));
    }
  }
  return uLit * open * T;
}
float exitT(float alt, float mu){ float r = uR + uCamH, b = r * mu, c = (uCamH - alt) * (2.*uR + uCamH + alt), q = sqrt(max(0., b*b - c)); return b > 0. ? -c / (b + q) : q - b; }
float enterT(float alt, float mu){ float r = uR + uCamH, b = r * mu, c = (uCamH - alt) * (2.*uR + uCamH + alt), q = b*b - c; return (q < 0. || b > 0.) ? -1. : c / (sqrt(q) - b); }
float hFrom(float h, float t, float mu){ float r = uR + h; return h + (2.*r*mu + t) * t / (sqrt(max(0., r*r + 2.*r*mu*t + t*t)) + r); }
float hAt(float t, float mu){ return hFrom(uCamH, t, mu); }
// How much light gets through the fog on t km in a direction, from height h. Fog lies on the ground, so from above you look down through a thin layer only.
float fogFrom(float h, float mu, float t){
  float a = max(0., (h - uFogH.x) * uFogH.y), b = max(0., (hFrom(h, t, mu) - uFogH.x) * uFogH.y);
  return exp(-uWx.z * t * (uFogH.y <= 0. ? 1. : abs(b - a) < .02 ? exp(-.5 * (a + b)) : (exp(-a) - exp(-b)) / (b - a)));
}
float fogT(float mu, float t){ return fogFrom(uCamH, mu, t); }
float toGround = 0.; // 1: the way ends on the ground and starts high up, so the thick air is at its end
// Light and transmittance of one or two ways along rd. ways = from, to, from, to. n1 and n2 = steps (n2 = 0: only one). Both share one flat loop: every copy of this march, and every loop around it, costs many seconds to compile on Windows.
void marches(vec3 rd, vec4 ways, int n1, int n2, out vec3 L1, out vec3 T1, out vec3 L2, out vec3 T2){
  L1 = L2 = vec3(0.); T1 = T2 = vec3(1.);
  float mu = dot(uUp, rd), nu = dot(rd, uSun), r = uR + uCamH, inside = uCamH < uTop ? 1. : 0.;
  float pR = .0597 * (1. + nu*nu), g = uG, pM = .0796 * (1. - g*g) / pow(max(1e-3, 1. + g*g - 2.*g*nu), 1.5);
  pM = min(pM, 4.); vec3 od = vec3(0.), L = vec3(0.); float all = uE * (1. - .72 * (uCamH < uCloud.x ? uCloud.z : 0.)); // little sunlight gets below a closed sheet of clouds
  int n = uHas < .5 ? 0 : n1 + n2;
  for (int i = 0; i < n + HOLD; i++) {
    if (i == n1) { L1 = L * all; T1 = exp(-od); L = od = vec3(0.); }
    vec2 way = i < n1 ? ways.xy : ways.zw; float N = float(i < n1 ? n1 : n2), len = max(0., way.y - way.x);
    float s = (float(i < n1 ? i : i - n1) + .5) / N, w = mix(mix(1., 2.*s, inside), 2. - 2.*s, toGround);
    float t = way.x + len * mix(mix(s, s*s, inside), s * (2. - s), toGround), dt = len / N * w, h = max(-1., hAt(t, mu));
    float dR = exp(-h / uHR), dM = exp(-h / uHM); vec3 e = (uRay * dR + uExt * dM) * dt; od += e * .5;
    vec3 p = uUp * r + rd * t; float ms = dot(p, uSun) / (uR + h); vec3 Tr = exp(-od), sh = ecl(p);
    vec3 sR = uRay * dR * dt, sM = uMie * dM * dt;
    L += Tr * sh * (sunT(h, ms) * (sR * pR + sM * pM) + uLit * (sR + sM) * (uTab > .5 ? airMS(h, ms) : vec3(.035 * smoothstep(-.12, .35, ms))) * uUnder); od += e * .5;
  }
  L *= all; vec3 T = exp(-od); if (n2 == 0) { L1 = L; T1 = T; } else { L2 = L; T2 = T; }
}
vec3 march(vec3 rd, float t0, float t1, int n, out vec3 T){ vec3 L, La, Ta; marches(rd, vec4(t0, t1, 0., 0.), n, 0, L, T, La, Ta); return L; }
// Cloud layer: returns opacity and lit colour where the ray crosses it.
#ifdef PUFFS
uniform sampler2D uNoise; uniform vec4 uSkyO, uSkyK; uniform vec3 uSkyE, uSkyN;
float nz(vec2 p, float l){ return texture2DLodEXT(uNoise, p, l).r; }
float puff(vec2 p, float l){ return nz(p / 96., l - 2.) * .35 + nz(p / 24., l) * .45 + mix(nz(p / 4., l + 2.), .5, smoothstep(1.4, 2.8, l)) * .2; } // from far away the smallest pattern would show as a grid
#endif
float cShade = 1.;
#ifndef PUFFS
// A single great storm (Titan). uStormA = the way to its middle, half its width in km (0: none). uStormB = how grown, 1 for the shape of an arrow, its own look.
float stormCover(vec3 d){
  vec3 s = uStormA.xyz, e = normalize(vec3(-s.z, 0., s.x) + vec3(1e-5, 0., 0.)), o = cross(e, s); o *= sign(o.y + 1e-6); if (dot(d, s) < .5) return 0.;
  vec2 p = vec2(dot(d, e), dot(d, o)) * uR / uStormA.w; float r = length(p); if (r > 1.5) return 0.;
  vec2 bent = vec2(0.); float m = 0., f = 0.;
  for (int i = 0; i < 4 + HOLD; i++) {
    float v = fbm(i == 0 ? vec3(p * 2.1, uStormB.z) : i == 1 ? vec3(p * 2.1 + 5., uStormB.z + 3.) : i == 2 ? vec3(p * 5. + bent * 3., uStormB.z + 7.) : vec3(p * 17. + bent * 6., uStormB.z + 9.));
    if (i == 0) bent.x = v - .5; else if (i == 1) bent.y = v - .5; else if (i == 2) m = v; else f = v;
  }
  p += bent * .75; float y = abs(p.y);
  float arms = smoothstep(.34, .0, abs(y - (.8 - p.x) * .6)) * smoothstep(-.7, .1, p.x) * smoothstep(1.05, .75, p.x), body = .8 * smoothstep(.42, .0, y) * smoothstep(-1., .1, p.x) * smoothstep(.95, .6, p.x);
  float patches = smoothstep(1., .1, length(p * vec2(.85, 1.35))) * .8, shape = mix(patches, max(arms, body), uStormB.y);
  float thick = shape * 1.05 + (m - .5) * 1.5 + (f - .5) * .7; return smoothstep(.25, 1.15, thick) * smoothstep(.02, .2, shape) * smoothstep(1.5, 1.1, r) * uStormB.x * .95;
}
#endif
// The planet's picture of clouds (m) at d, with small shapes added near by.
float cloudPicture(vec3 d, float m, float dist){
  float k = smoothstep(4000., 150., dist);
#ifdef PUFFS
  bool near = false; // near places with live weather show the pattern of puffs instead
#else
  bool near = uWx.x > 0. && dist < 95.;
#endif
  if (k > 0. && (m > .002 || near)) { vec3 p = d * uR - uDrift.xyz; float small = smoothstep(900., 60., dist), n = fbm(p / 38.) * .55 + .1; if (small > 0.) { vec3 q = p / 6.5 + 7.; float f = .06; for (int i = 0; i < 3 + HOLD; i++) f += vn(i == 0 ? q : i == 1 ? q * 2.07 + 3.7 : q * 4.28 + 11.4) * (i == 0 ? .5 : i == 1 ? .25 : .14); n += f * .3 * small; } m = mix(m, clamp(m * 1.25 + (n - .5) * 1.5 * smoothstep(0., .12, m), 0., 1.), k);
#ifndef PUFFS
    if (uWx.x >= 0.) m = mix(m, clamp(mix(-.25, 1.2, uWx.x) + (n - .5) * 1.5, 0., 1.) * smoothstep(0., .06, uWx.x), smoothstep(95., 35., dist));
#endif
  }
  return smoothstep(.18, .85, m) * .96;
}
float cloudCover(vec3 d, float dist){
#ifndef PUFFS
  if (uStormA.w > 0.) return stormCover(d);
#endif
  float m = globe(uCloudMap, d).r, a = 1.;
  if (uCloud.y <= .5) {
#ifdef PUFFS
  // Seen from above it is the same pattern of clouds as from below.
  if (uWx.x >= 0. && dist < 140.) { vec3 q = (d - uUp) * uR; vec2 p = uSkyO.xy + vec2(dot(q, uSkyE), dot(q, uSkyN)); float l = clamp(log2(max(dist, .5) * .09), 0., 5.), n = puff(p, l) + (nz(p / 1.3, l + 2.) - .5) * .05, near = smoothstep(125., 95., dist);
    float s = puff(p + vec2(dot(uSun, uSkyE), dot(uSun, uSkyN)) * .7, l) - n; cShade = mix(1., clamp(1. - s * 5., .55, 1.15), near * smoothstep(80., 45., dist)); a = mix(smoothstep(.18, .85, m) * .96, smoothstep(uSkyK.x - .005, uSkyK.x + .075, n) * .97, near); }
  else
#endif
  a = cloudPicture(d, m, dist);
  }
  return a;
}
vec3 cloudColor(vec3 d, float below){
  float mu = dot(d, uSun); vec3 e = ecl(d * (uR + uCloud.x)), s = sunT(uCloud.x, mu) * e; vec3 tex = uCloud.y > .5 ? lin(globe(uCloudMap, vec3(d.x * uCloudTurn.x - d.z * uCloudTurn.y, d.y, d.x * uCloudTurn.y + d.z * uCloudTurn.x)).rgb) * 1.35 : vec3(.92);
  return tex * uCloudTint * (s * (max(0., mu) * .8 + .16) * cShade + uLit * uAmb * e * smoothstep(-.12, .3, mu) * .7) * mix(1.25, mix(.8, .34, uFog.w), below) + uFlash * vec3(.5, .55, .7);
}
// Where the way t0..t1 crosses the flat layer of clouds: how much it covers there (0: nothing to draw), its distance and its light.
float cloudsOnWay(vec3 rd, float t0, float t1, out float tc, out vec3 lit){
  float mu = dot(uUp, rd), a = 0.; tc = -1.; lit = vec3(0.);
  if (uCloud.x > 0.) tc = uCamH < uCloud.x ? exitT(uCloud.x, mu) : enterT(uCloud.x, mu);
  float thin = 1. - uVol.x * (1. - smoothstep(60., 120., tc)); // where the deep clouds are drawn there is nothing to work out here
  if (tc > t0 && tc < t1 && thin > .004) {
    vec3 d = normalize(uUp * (uR + uCamH) + rd * tc); a = cloudCover(d, tc);
    // Clouds thin out edge-on so the layer never shows as a hard sheet, and near the camera so crossing it is soft.
    if (uCloud.y < .5) a *= smoothstep(0., 2.5, tc);
    a *= thin; if (a > .004) lit = a * cloudColor(d, uCamH < uCloud.x ? 1. : 0.); else a = 0.;
  }
  return a;
}
vec3 air(vec3 rd, float t0, float t1, vec3 bg, int n, out vec3 T){
  float tc; vec3 lit, La, Ta, Lb, Tb; float a = cloudsOnWay(rd, t0, t1, tc, lit); bool cut = a > 0.;
  marches(rd, vec4(t0, cut ? tc : t1, tc, t1), cut ? n / 2 : n, cut ? n / 2 : 0, La, Ta, Lb, Tb);
  T = Ta * Tb * (1. - a); return La + Ta * (lit + (1. - a) * (Lb + Tb * bg));
}
`;

// ---------- terrain ----------
Effect.ShadersStore.terrainVertexShader = `precision highp float;
attribute vec3 position, normal, dp; attribute vec4 color, hz0, hz1; uniform mat4 uTurn, world, viewProjection; uniform vec3 uSun, uCenter;
varying vec3 vW, vN, vD; varying vec4 vC; varying float vFD, vHz;
uniform vec4 uNear; // where the near sea is drawn: its middle in drawing space, and how far it reaches
${HORIZON_GLSL}
#ifdef EARTH
uniform vec4 uW0, uW1, uW2, uW3, uWA, uTide; uniform vec3 uCam; varying float vSea, vTop, vFlat;
${WATER_SOURCES_GLSL}
#endif
void main(){ vec4 w = world * vec4(position,1.);
#ifdef EARTH
  vTop = color.a; vFlat = 0.; if (color.a <= 0.) { vTop = uTide.x; if (color.g > 1.5) vTop = max(vTop, mix(uTide.y, uTide.z, color.g - 2.)); vFlat = vTop - uTide.x; w.xyz += normalize(w.xyz - uCenter) * vTop;
    if (color.g <= 1.5 && uNear.w > 0. && distance(w.xyz, uNear.xyz) < uNear.w) w.xyz -= normalize(w.xyz - uCenter) * (color.a > -.9 ? 2. : 45.); } // the tide, mud flats that rise out of it, and the ground under the near sea: deep under the real floor of reefWorld.ts, which shows through the water
  vSea = 0.; float hi = uWA.x + uWA.y + uWA.z + uWA.w; if (hi > 0. && color.a < 0.) { float f = clamp((-color.a - 1.) / (hi * 2. + 1.), 0., 1.) * smoothstep(700., 250., distance(w.xyz, uCam)); vSea = clamp((-color.a - 1.) / (hi * 2. + 1.), 0., 1.);
    if (f > 0.) w.xyz += normal * f * dot(uWA, sin(vec4(dot(uW0.xyz, w.xyz) + uW0.w, dot(uW1.xyz, w.xyz) + uW1.w, dot(uW2.xyz, w.xyz) + uW2.w, dot(uW3.xyz, w.xyz) + uW3.w))); }
  if (color.a < -1. && uRipCount > 0.) { float f = clamp(-color.a - 1., 0., 1.) * smoothstep(700., 250., distance(w.xyz, uCam)); if (f > 0.) w.xyz += normal * f * waterSources(w.xyz, 0.).x; }
#endif
  vW = w.xyz; vN = normal; vC = color; vD = dp; vHz = horizonAt(hz0, hz1, normalize(w.xyz - uCenter), uSun); gl_Position = viewProjection * (uTurn * w); vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)};
#ifdef FARTILE
  gl_Position.z = (gl_Position.z - 1.) * gl_Position.w;
#endif
}`;
// Cloud shadow on ground, sea and buildings: the shadow map of the volume where there is one, else the flat clouds.
export const SHADE = `
#if defined(PUFFS) && !defined(LITE)
${CLOUD_SHADE_GLSL}
float cloudShade(vec3 p, float dist){ if (uVol.x >= 1.) return volShade((vW - uCam) * .001); float old = cloudSun(p, dist); return uVol.x > 0. ? mix(old, volShade((vW - uCam) * .001), uVol.x) : old; }
#else
float cloudShade(vec3 p, float dist){ return cloudSun(p, dist); }
#endif
`;
Effect.ShadersStore.terrainFragmentShader =
  HEAD +
  ATMO +
  SKY_REFLECT_GLSL +
  HORIZON_GLSL +
  `
varying vec3 vN, vD; varying vec4 vC; varying float vHz;
uniform vec4 uNear; uniform vec3 uCenter, uRock, uLiquidCol, uLampP, uLampD; uniform vec4 uLook; uniform float uLiquid, uLamp, uNightOn, uEarth;
uniform sampler2D uMap, uNight, uShadow;
#ifndef PUFFS
uniform sampler2D uNoise;
#endif
 uniform mat4 uShadowM; uniform float uShadowOn;
#ifdef EARTH
uniform sampler2D uS0, uS1, uS2, uS3, uS4; uniform vec4 uI0, uI1, uI2, uI3, uI4;
// One level of satellite photo. The texture wraps around, so only the tiles near its centre are valid.
void photo(sampler2D s, vec4 I, vec2 m, float foot, inout vec4 acc){
  if (I.w >= .5 && acc.a <= .99) { vec2 d = m * I.x - I.yz; d.x -= I.x * floor(d.x / I.x + .5); float e = max(abs(d.x), abs(d.y));
  float w = smoothstep(3.9, 3.2, e) * smoothstep(9., 4., foot * I.x * 256.); if (w > 0.) { vec4 c = texture2D(s, m * I.x / 8.); float a = c.a * w * (1. - acc.a); acc.rgb += c.rgb * a; acc.a += a; } }
}
#endif
#ifdef EARTH
uniform vec4 uW0, uW1, uW2, uW3, uWA; uniform float uFoam; uniform vec4 uTide; varying float vSea, vTop, vFlat;
uniform sampler2D uIce; uniform float uIceOn; uniform vec3 uFlow; uniform vec2 uFloe;
${WATER_SOURCES_GLSL}${WATER_DETAIL_GLSL}${WATER_OPTICS_GLSL}
vec3 hash23(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
// Plates of ice, 32 m apart. x: is it ice, y: distance to the edge of the plate, z: a number of its own.
vec3 plates(vec2 p, float c, float px){
  vec2 i = floor(p), f = p - i; float a = 9., b = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); vec3 h = hash23(mod(i + g, 128.)); float l = length(g + .1 + .8 * h.xy - f); if (l < a) { b = a; a = l; id = h.z; } else if (l < b) b = l; }
  float e = b - a - (.14 - .13 * c); return vec3(step(id, c * 1.04) * smoothstep(-px, px, e), e, id);
}
uniform sampler2D uT0, uT1, uHoles; uniform vec4 uJ0, uJ1, uK; uniform vec3 uHoleP;
// Roads and rivers. The position is counted from the camera, because a whole-Earth position is too coarse for a road.
vec4 street(sampler2D s, vec4 J, vec2 k, vec2 dm, float foot, out float cover){
  vec2 p = J.xy + dm * J.z; float e = max(abs(p.x), abs(p.y)); vec4 c = vec4(0.); cover = 0.;
  if (J.w >= .5 && e <= 1.45) { cover = smoothstep(1.45, 1.2, e) * smoothstep(7., 2.5, foot * J.z * 1024.); c = texture2D(s, (k + p) / 4.) * cover; } return c;
}
#endif
// Tiling noise projected from three sides: slope in xyz, height in w.
#ifdef LITE
// Weak graphics cards look from one side only: a third of the work.
vec4 tri(vec3 p, vec3 w){ if (w.y >= w.x && w.y >= w.z) { vec4 b = texture2D(uNoise, p.xz); b.gb -= .5; return vec4(b.g, 0., b.b, b.r); } if (w.x >= w.z) { vec4 a = texture2D(uNoise, p.zy); a.gb -= .5; return vec4(0., a.b, a.g, a.r); } vec4 c = texture2D(uNoise, p.xy); c.gb -= .5; return vec4(c.g, c.b, 0., c.r); }
#else
vec4 tri(vec3 p, vec3 w){ vec4 a = texture2D(uNoise, p.zy), b = texture2D(uNoise, p.xz), c = texture2D(uNoise, p.xy); a.gb -= .5; b.gb -= .5; c.gb -= .5; return vec4(vec3(0.,a.b,a.g)*w.x + vec3(b.g,0.,b.b)*w.y + vec3(c.g,c.b,0.)*w.z, a.r*w.x + b.r*w.y + c.r*w.z); }
#endif
` +
  SHADE +
  `
float shadow(vec3 n){
  vec4 p = uShadowM * vec4(vW + n * .06, 1.); vec3 q = vec3(p.xy * .5 + .5, p.z * .5 + .5); vec2 e = abs(p.xy); float lit = 1.;
  if (uShadowOn > .5 && max(e.x, e.y) <= .98) {
  #ifdef LITE
  float s = 0.; for (int i = 0; i < 4; i++) s += step(q.z - .0006, texture2D(uShadow, q.xy + vec2(i - i / 2 * 2, i / 2) / 1024.).x);
  lit = mix(s / 4., 1., smoothstep(.8, .98, max(e.x, e.y)));
#else
  float s = 0.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += step(q.z - .0003, texture2D(uShadow, q.xy + vec2(i, j) / 2048.).x);
  lit = mix(s / 9., 1., smoothstep(.8, .98, max(e.x, e.y)));
#endif
  }
  return lit;
}
// HOLES: only near a tunnel. One discard in a shader keeps the graphics card from skipping what is hidden, which costs a quarter of the speed.
// Ground more than 9 km away (HIGH) has no roads, waves, puddles or shadows of things, and more than 0.9 km away (MID) no fine ripples. Left out completely, the rest runs up to three times faster.
#if defined(HIGH)
#define CLOSER(d) false
#elif defined(MID)
#define CLOSER(d) (d > 1000. && tm < d)
#else
#define CLOSER(d) (tm < d)
#endif
void main(){
  vec3 rel = vW - uCam; float tm = length(rel), t = tm * .001; vec3 rd = rel / tm;
  vec3 up = normalize(vW - uCenter), n = normalize(vN); float h = max(0., vC.a) * .001, slope = 1. - dot(n, up);
#if defined(EARTH) && !defined(MID) && !defined(HIGH)
  // The ground far under the near sea (the data says -1 m along many coasts): the water or the real floor hides it, so it gets no more than plain wet sand at the shore, where a deep trough may show a little of it, and further down the colour of deep water.
  if (uLiquid > .5 && uNear.w > 0. && vC.a < -.9 && distance(vW, uNear.xyz) < uNear.w) {
    float high = dot(up, uSun); gl_FragColor = vec4(mix(vec3(.20, .17, .12), vec3(.012, .06, .08), smoothstep(3., 9., dot(uNear.xyz - vW, up))) * (sunT(0., high) * max(0., high) * 1.2 * (1. - uWx.y) + uLit * uAmb * smoothstep(-.14, .4, high) + .003), 1.);
#ifndef FARTILE
    ${DEPTH}
#endif
    return;
  }
#endif
  vec3 w = pow(abs(n), vec3(4.)); w /= w.x + w.y + w.z;
  float cs = uCloud.y > .5 ? 0. : cloudShade((vW - uCenter) * .001, t); // clouds cast their shadows
#ifdef HIGH
  const float s1 = 0., s2 = 0.;
#elif defined(MID)
  const float s1 = 0.; float s2 = smoothstep(6000., 150., tm);
#else
  float s1 = smoothstep(260., 8., tm), s2 = smoothstep(6000., 150., tm);
#endif
  float s3 =  smoothstep(90000., 3000., tm);
  float mu = dot(up, uSun); vec3 alb = vC.rgb;
#ifdef EARTH
  if (alb.r > 1.5) { 
#ifdef HOLES
    if (uHoleP.z != 0. && alb.r > 105. && tm < (uHoleP.z < 0. ? 900. : 250.)) discard;
#endif
    alb.r = alb.g; } // a skirt would hang into the tunnel
#endif
  alb = lin(alb); alb = max(vec3(0.), mix(vec3(dot(alb, vec3(.3,.6,.1))), alb, 1.12)) * .62;
  vec3 col; float spec = 0.; vec3 glow = vec3(0.);
  if (uLook.x > .5) { alb = lin(globe(uMap, up).rgb); alb = max(vec3(0.), mix(vec3(dot(alb, vec3(.3,.6,.1))), alb, uLook.y)) * uLook.z; }
  float shot = 0.;
#ifdef EARTH
  if (tm < 6e6) {
    vec2 m = vec2(atan(up.z, up.x) / 6.28318531 + .5, .5 - atanh(clamp(up.y, -.9962, .9962)) / 6.28318531); vec4 acc = vec4(0.); float foot = tm * .0013 / 4.0075e7 / max(.1, sqrt(1. - up.y * up.y));
    photo(uS0, uI0, m, foot, acc); photo(uS1, uI1, m, foot, acc); photo(uS2, uI2, m, foot, acc); photo(uS3, uI3, m, foot, acc); photo(uS4, uI4, m, foot, acc);
    if (acc.a > 0.) { vec3 p = lin(acc.rgb / acc.a); p = max(vec3(0.), mix(vec3(dot(p, vec3(.3,.6,.1))), p, .92)) * vec3(1.95, 1.72, 1.35); shot = acc.a; alb = mix(alb, p, shot); }
  }
#endif
  float road = 0., river = 0.; vec3 roadC = vec3(0.);
#ifdef EARTH
  if (CLOSER(9000.) && uJ1.w > .5) {
    vec3 cu = normalize(uCam - uCenter); float cl = max(.08, length(cu.xz)), tn = cu.y / cl, R = length(uCam - uCenter); vec3 E = vec3(-cu.z, 0., cu.x) / cl, N = vec3(-cu.y * cu.x / cl, cl, -cu.y * cu.z / cl);
    float el = dot(rel, E) / R, nl = dot(rel, N) / R, dl = nl - el * el * tn * .5, ft = tm * .0013 / (R * cl * 6.28318531), c0, c1; vec2 dm = vec2(el * (1. + nl * tn), -(dl + dl * dl * tn * .5)) / cl / 6.28318531;
#ifdef HOLES
    if (uHoleP.z != 0. && CLOSER(900.) && texture2D(uHoles, uHoleP.xy + dm * abs(uHoleP.z)).r > .5) discard; // a ramp down into a tunnel
#endif
    vec4 a = street(uT0, uJ0, uK.xy, dm, ft, c0), b = street(uT1, uJ1, uK.zw, dm, ft, c1); a += b * (1. - c0);
    road = a.a; if (road > .01) { roadC = lin(a.rgb / road); river = road * smoothstep(.12, .2, (a.b - a.r) / road); }
  }
#endif
  bool wet = uLiquid > .5 && vC.a <= 0.; float bare = 0.;
#ifdef EARTH
  if (wet && (vFlat > .04 || abs(vTop - uTide.x) > .08 + tm * .003)) { wet = false; bare = 1.; road = 0.; river = 0.; }
  if (wet && uNear.w > 0. && distance(vW, uNear.xyz) < uNear.w) { wet = false; bare = 1.; road = 0.; river = 0.; } // the near sea lies over this: what is left is its bed
#endif
  float lost = 0.; // waves too fine for the pixel widen the glint instead
  if (wet) {
    float deep = smoothstep(0., -60., vC.a);
    n = up; vec3 bw = vec3(0.);
    if (s2 > 0.) { 
#ifdef EARTH
#define FL uFlow
#else
#define FL 0.
#endif
      bw = tri((vD - FL) / 64. + uTime * .012, w).xyz * .10 * s2 + tri((vD - FL) / 16. - uTime * .03, w).xyz * .10 * smoothstep(1500., 30., tm); if (s1 > 0.) bw += tri(vD / 4. + uTime * .08, w).xyz * .06 * s1; }
    if (uLiquid > 1.5) {
      float c = tri(vD / 1024., w).w * .5 + tri(vD / 64. + uTime * .001, w).w * .5 * s2 + .25 * (1. - s2), crust = smoothstep(.42, .62, c);
      alb = vec3(.03, .02, .02) * crust; glow = mix(vec3(3.2, .75, .08), vec3(.35, .04, .01), crust) * (.8 + .2 * sin(uTime * .7 + c * 20.));
    } else {
#ifdef EARTH
      // The picture of the planet has ice of another day painted into its seas. Real numbers replace it.
      float ice = uIceOn > .5 && abs(up.y) > .6 ? texture2DLodEXT(uIce, lonlat(up), 0.).r : 0.; if (uIceOn > .5) { float whit = smoothstep(.10, .25, min(alb.r, min(alb.g, alb.b))) * smoothstep(.6, .7, abs(up.y)); alb = mix(alb, vec3(.010,.030,.062), whit); }
#endif
      vec3 seaC = uLook.x > .5 ? mix(vec3(.02,.10,.11), max(alb * .7, vec3(.006,.022,.05)), deep) : lin(uLiquidCol) * mix(1.5, .55, deep);
      alb = seaC;
#ifdef EARTH
      if (vSea > 0. && CLOSER(9000.)) { // the slope of the real waves, and foam on the steep crests
        vec4 ph = vec4(dot(uW0.xyz, vW) + uW0.w, dot(uW1.xyz, vW) + uW1.w, dot(uW2.xyz, vW) + uW2.w, dot(uW3.xyz, vW) + uW3.w), c = cos(ph) * uWA * vSea, k = vec4(length(uW0.xyz), length(uW1.xyz), length(uW2.xyz), length(uW3.xyz)); c *= smoothstep(vec4(700.), vec4(120.), k * tm);
        bw -= uW0.xyz * c.x + uW1.xyz * c.y + uW2.xyz * c.z + uW3.xyz * c.w; float top = dot(uWA, sin(ph)) / max(.01, uWA.x + uWA.y + uWA.z + uWA.w);
        if (uFoam > 0. && s2 > 0.) alb = mix(alb, vec3(.75,.8,.82), uFoam * s2 * smoothstep(.25, .8, top) * smoothstep(.5, .72, tri(vD / 16. + uTime * .01, w).w) * vSea);
      }
#endif
#ifdef EARTH
      if (CLOSER(900.)) { float foot = tm * .0013; bw -= waterDetail(vW, foot, lost) + waterSources(vW, foot).yzw + waterRain(vD, up, uTime, foot); } // wind ripples, wakes, rings and rain
#endif
      n = normalize(up + bw); spec = 1.;
#ifdef EARTH
      // Looking into shallow water: the floor seen through the surface, where the bent ray meets it.
      float depth = max(.05, vTop - vC.a), clear = smoothstep(25., 3., depth) * smoothstep(4000., 900., tm);
      if (CLOSER(4000.) && clear > 0.) {
        vec3 path = waterToFloor(rd, n, up, depth), at = vD + path;
        vec3 bed = mix(vec3(.38,.31,.19), vec3(.05,.09,.05), smoothstep(.45, .62, tri(at / 16., w).w)) * (.6 + .8 * tri(at / 4., w).w);
        alb = mix(alb, waterLook(bed * mix(1., waterCaustic(at, depth, uTime, tm * .0013), .6 * cs), path, up, uSun), clear);
      }
      if (ice > .015) {
        float near = smoothstep(9000., 2500., tm), px = max(.012, tm * .0016 / 32.), cov = ice; vec3 pl = vec3(ice, .2, .5); { float far = smoothstep(260000., 60000., tm), lim = .505 + (.5 - ice) * .46; if (far > 0.) pl.x = mix(ice, smoothstep(lim - .07, lim + .07, vn(up * 1900.) * .4 + vn(up * 7300.) * .35 + tri(vD / 1024., w).w * .25), far * (1. - step(.985, ice))); cov = pl.x; } if (CLOSER(9000.) && near > 0.) { pl = plates((vD.xz - uFloe) / 32., ice, px); cov = mix(cov, pl.x, near); }
        float rough = s2 > 0. ? tri(vD / 64., w).w : .5; vec3 snow = vec3(.80,.85,.90) * mix(1., .80 + .3 * rough, s2) * mix(1., .90 + .16 * pl.z, near); snow = mix(snow, vec3(.42,.62,.70), near * smoothstep(.05, .0, pl.y) * .7); // blue, thinner edges
        alb = mix(mix(alb, vec3(.02,.09,.12), ice * .4), snow, cov); n = normalize(mix(n, up + (tri(vD / 64., w).xyz * .35 * s2 + tri(vD / 4., w).xyz * .25 * s1), cov)); spec = 1. - cov;
      }
#endif
    }
  } else {
    vec4 q1 = vec4(0.,0.,0.,.5), q2 = q1, q3 = q1; if (s1 > 0.) q1 = tri(vD / 4., w); if (s2 > 0.) q2 = tri(vD / 64., w); if (s3 > 0.) q3 = tri(vD / 1024., w); float d1 = q1.w, d2 = q2.w, d3 = q3.w;
    if (uEarth > .5) {
      // Satellite colours are dull up close; push them toward grass or dry soil near the viewer.
      float green = smoothstep(.0, .035, alb.g - alb.r * .93), near = smoothstep(60000., 1500., tm) * (1. - shot);
      alb = mix(alb, mix(alb * 1.25, mix(vec3(.10,.17,.035), vec3(.19,.21,.06), d2), green * .8), near);
      alb = mix(alb, vec3(.42,.36,.24), smoothstep(5., 1.5, vC.a) * near);
      float lat = abs(up.y); alb = mix(alb, vec3(.82,.86,.9), smoothstep(0., 350., vC.a - mix(5200., 300., smoothstep(.1, .95, lat)) + (d3 - .5) * 900.) * smoothstep(.45, .2, slope) * (1. - shot));
    }
    if (uLook.x > .5) alb = mix(alb, lin(uRock) * (.7 + dot(alb, vec3(.6))), smoothstep(.10, .24, slope + (d2 - .5) * .1 * s2) * smoothstep(200000., 8000., tm) * .85 * (1. - shot * .75));
    alb *= mix(1., .55 + .9 * d3, .55 * s3 * (1. - shot * .8)) * mix(1., .5 + d2, .6 * s2 * (1. - shot * .4)) * mix(1., .45 + 1.1 * d1, .7 * s1);
#ifdef EARTH
    if (bare > .5) alb = mix(vec3(.17,.14,.10), vec3(.42,.36,.25), clamp((vTop - uTide.x) * .45 + (d2 - .5) * .5, 0., 1.)); // wet mud, paler where it had time to dry
#endif
    if (road > .01) alb = mix(alb, roadC * mix(1., .7 + .6 * d1, .5 * s1), road);
    n = normalize(n + (q3.xyz * .5 * s3 + q2.xyz * .55 * s2 + q1.xyz * .7 * s1) * (1. - road * .8));
    if (river > .5) { n = normalize(up + (tri(vD / 16. - uTime * .03, w).xyz * .08 + tri(vD / 4. + uTime * .08, w).xyz * .05 * s1) * s2); spec = 1.; }
  }
#ifdef EARTH
  if (uWx.w > 0. && !wet) { float s = uWx.w * smoothstep(45000., 12000., tm) * smoothstep(.45, .2, slope) * (1. - river) * (1. - road * .55); alb = mix(alb, vec3(.78,.82,.87), s * .93); }
  if (uDrift.w > 0. && !wet) alb *= 1. - .38 * uDrift.w * smoothstep(45000., 12000., tm) * (1. - uWx.w);
  float pud = 0.; if (uDrift.w > .02 && !wet && CLOSER(500.)) { vec3 q = tri(vD / 16. + .31, w).www; pud = uDrift.w * (1. - uWx.w) * smoothstep(.67 - road * .1, .70 - road * .08, q.x) * smoothstep(.02, .004, slope) * smoothstep(500., 200., tm); alb *= 1. - .45 * pud; n = normalize(mix(n, up + tri(vD / 4. + uTime * .6, w).xyz * .03, pud)); }
#endif
  float overcast = max(uCloud.y > .5 ? 1. : 0., uWx.y * smoothstep(70000., 25000., tm)), ndl = max(0., dot(n, uSun));
#ifndef EARTH
  const float pud = 0.;
#endif
  skyLight(up, h, spec > 0. || pud > 0.);
  vec3 e = ecl((vW - uCenter) * .001), T = skyS * e, amb = uLit * uAmb * (e * .97 + .03) * smoothstep(-.14, .4, mu) + vec3(.0025,.003,.0045);
  float sh = CLOSER(130.) ? shadow(up) : 1.;
  amb = mix(amb, vec3(dot(amb, vec3(.3,.5,.2))) * vec3(1., 1.02, 1.06), overcast * .75 * step(uCloud.y, .5)) + uFlash * vec3(.35, .4, .5); float hill = horizonShade(vHz, mu, max(uEs.x, .00465)); // mountains and hills hide the Sun
  vec3 direct = T * smoothstep(-.02, .02, mu + .01) * hill;
  col = alb * (direct * ndl * 1.6 * sh * cs + amb * (.65 + .35 * dot(n, up)) * (1. + overcast * 1.6 * max(0., mu)));
  if (spec > 0. || pud > 0.) { // water, or else a puddle: one mirror for both, every copy costs seconds to compile on Windows
    bool pool = spec <= 0.; vec3 rr = reflect(rd, pool ? up : n); if (!pool) rr = normalize(rr + up * max(0., .03 - dot(rr, up)));
    vec3 seen = skyMirror(rr, up, h, pool ? sh * hill * cs : 0., pool ? .03 : .02); float side = 1. - max(0., dot(n, -rd));
    if (pool) { if (CLOSER(500.)) col = mix(col, seen, pud * min(.8, .06 + .94 * pow(side, 4.))); }
    else {
      float fr = .02 + .98 * pow(side, 5.); vec3 hv = normalize(uSun - rd); float rough = mix(70., 420., s2); rough /= 1. + lost * rough * .5;
      col = mix(col, seen, min(.75, fr) * spec) + direct * pow(max(0., dot(n, hv)), rough) * (rough * .004) * sh * cs * spec;
    }
  }
  col += glow; if (uMoon.w > 0.) { float ml = uMoon.w * (1. - overcast * .9); col += alb * vec3(.55, .68, 1.) * ml * (max(0., dot(n, uMoon.xyz)) * sh + .22); if (spec > 0.) col += vec3(.7, .8, 1.) * ml * 3. * pow(max(0., dot(n, normalize(uMoon.xyz - rd))), 160.); }
  // City lights only matter where it is dark and from high up.
  if (uNightOn > .5 && mu < .05 && tm > 2900.) { vec3 c = lin(globe(uNight, up).rgb); c = max(vec3(0.), c - vec3(.012,.014,.03)); col += c * vec3(2.6, 1.9, 1.1) * smoothstep(.04, -.14, mu) * smoothstep(3000., 40000., tm) * mix(.05, 1., smoothstep(3., 80., uCamH)); }
  if (uNightOn > .5 && road > .9) col += roadC * vec3(1., .66, .34) * .32 * smoothstep(.92, 1., road) * (1. - river) * smoothstep(.04, -.12, mu);
  if (CLOSER(9000.) && uLamp > 0.) { vec3 l = vW - uLampP; float d = length(l); l /= d; col += alb * uLamp * smoothstep(.72, .93, dot(l, uLampD)) * max(0., dot(n, -l) + .15) * 5. / (1. + d * d * .004); }
  float t0 = uCamH > uTop ? max(0., enterT(uTop, dot(uUp, rd))) : 0.; vec3 Tv;
  toGround = smoothstep(6., 20., uCamH);
  if (uHas > .5) 
#ifdef LITE
    col = air(rd, t0, t, col, tm < 2500. ? 1 : tm < 30000. ? 3 : 6, Tv);
#else
    col = air(rd, t0, t, col, tm < 2500. ? 2 : tm < 30000. || uCamH > 20. ? 5 : 8, Tv);
#endif
  if (uWx.z > 0.) col = mix(uFog.rgb, col, fogT(dot(uUp, rd), t));
  gl_FragColor = vec4(max(col, vec3(0.)) + dith() * .3, 1.);
#ifndef FARTILE
  ${DEPTH}
#endif
}`;

// ---------- real buildings ----------
Effect.ShadersStore.cityVertexShader = `precision highp float;
attribute vec3 position, normal; attribute vec4 color; attribute vec2 uv; uniform mat4 world, viewProjection;
varying vec3 vW, vN; varying vec4 vC; varying vec2 vU; varying float vFD;
void main(){ vec4 w = world * vec4(position,1.); vW = w.xyz; vN = normal; vC = color; vU = uv; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)};
#ifdef FARTILE
  gl_Position.z = (gl_Position.z - 1.) * gl_Position.w;
#endif
}`;
Effect.ShadersStore.cityFragmentShader =
  HEAD +
  ATMO +
  SKY_REFLECT_GLSL +
  `
varying vec3 vN; varying vec4 vC; varying vec2 vU; uniform vec3 uCenter, uLampP, uLampD; uniform float uLamp, uShadowOn; uniform sampler2D uShadow; uniform mat4 uShadowM;
` +
  SHADE +
  `
float shadow(vec3 n){
  vec4 p = uShadowM * vec4(vW + n * .06, 1.); vec3 q = vec3(p.xy * .5 + .5, p.z * .5 + .5); vec2 e = abs(p.xy); float lit = 1.;
  if (uShadowOn > .5 && max(e.x, e.y) <= .98) {
  #ifdef LITE
  float s = 0.; for (int i = 0; i < 4; i++) s += step(q.z - .0006, texture2D(uShadow, q.xy + vec2(i - i / 2 * 2, i / 2) / 1024.).x);
  lit = mix(s / 4., 1., smoothstep(.8, .98, max(e.x, e.y)));
#else
  float s = 0.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += step(q.z - .0003, texture2D(uShadow, q.xy + vec2(i, j) / 2048.).x);
  lit = mix(s / 9., 1., smoothstep(.8, .98, max(e.x, e.y)));
#endif
  }
  return lit;
}
void main(){
  vec3 rel = vW - uCam; float tm = length(rel), t = tm * .001; vec3 rd = rel / tm, up = normalize(vW - uCenter), n = normalize(vN); float mu = dot(up, uSun), h = max(0., length(vW - uCenter) * .001 - uR);
  vec3 alb = lin(vC.rgb) * .85; float glass = step(.495, vC.a), seed = fract(vC.a * 2.), win = 0., lit = 0.;
  if (vU.y > -.9 && abs(dot(n, up)) < .5) {
    // Windows, one per 3.2 m and floor. Far away they melt into their average.
    vec2 f = fract(vU), id = floor(vU), fw = fwidth(vU) + 1e-4, lo = mix(vec2(.24 + seed * .08, .26), vec2(.05, .1), glass), hi = 1. - mix(lo, vec2(.05, .06), glass); hi.y = mix(.8, .94, glass);
    vec2 a = smoothstep(lo - fw, lo + fw, f) * (1. - smoothstep(hi - fw, hi + fw, f)); float near = smoothstep(.8, .3, max(fw.x, fw.y)), full = (hi.x - lo.x) * (hi.y - lo.y);
    win = mix(full, a.x * a.y, near) * step(0., vU.y); float on = step(mix(.58, .5, glass), h13(vec3(id, floor(seed * 91.)))); lit = win * mix(.42, on * (.55 + .45 * h13(vec3(id.yx, 3.))), near);
    alb *= mix(.72, 1., smoothstep(0., 3., vU.y)) * (.94 + .12 * vn(vec3(vU * .7, seed * 40.)));
  } else if (vU.x > -1.5) alb *= .8 + .3 * vn(vW * .0 + vec3(vC.a * 60.));
  if (vU.x < -1.5 && vU.y > -.9) { float s = fract(vU.y), f = fwidth(vU.y) + 1e-4; alb *= mix(.75, 1.75, mix(.4, smoothstep(.3 - f, .3 + f, s) * (1. - smoothstep(.7 - f, .7 + f, s)), smoothstep(.7, .25, f))); } // railway sleepers
  if (vU.x > -1.5) { float r = smoothstep(.75, .95, dot(n, up)); alb = mix(alb, vec3(.78,.82,.87), uWx.w * r * .9); alb *= 1. - .3 * uDrift.w * r * (1. - uWx.w); }
  vec3 e = ecl((vW - uCenter) * .001), T = sunT(h, mu) * e * smoothstep(-.02, .02, mu + .01) * cloudShade((vW - uCenter) * .001, t), amb = uLit * uAmb * (e * .97 + .03) * (smoothstep(-.14, .4, mu) * (1. + uWx.y * .9 * max(0., mu))) + vec3(.0025,.003,.0045); amb = mix(amb, vec3(dot(amb, vec3(.3,.5,.2))) * vec3(1., 1.02, 1.06), uWx.y * .75) + uFlash * vec3(.35, .4, .5); float sh = tm < 130. ? shadow(n) : 1.;
  // Streets are lit by the sky and by light bouncing between the walls.
  vec3 bounce = T * max(0., mu) * .16, sky = amb * (1.05 + .25 * dot(n, up)) + bounce; vec3 col = alb * (T * max(0., dot(n, uSun)) * 1.6 * sh + sky);
  float fr = .06 + .94 * pow(1. - max(0., dot(n, -rd)), 5.); vec3 r = reflect(rd, n); float gl = pow(max(0., dot(r, uSun)), 220.);
  vec3 seen = win > 0. ? skyColor(r, up, h, 0., .01) : vec3(0.), pane = vec3(.03,.04,.05) * sky * 4. + seen * vec3(.95, .88, .76) * min(1., fr * .9 + .2 + glass * .14) + T * gl * 5. * sh;
  col = mix(col, pane, win); float night = smoothstep(.05, -.1, mu); col += vec3(1., .72, .38) * lit * night * .55;
  if (uMoon.w > 0.) col += alb * vec3(.55, .68, 1.) * uMoon.w * (1. - uWx.y * .9) * (max(0., dot(n, uMoon.xyz)) * sh + .22);
  if (vU.x < -1.5) col = mix(col, alb * vec3(1., .83, .56) * vC.a * .5, -vU.x - 2.); // inside a tunnel only its lamps give light
  if (uLamp > 0.) { vec3 l = vW - uLampP; float d = length(l); l /= d; col += alb * uLamp * smoothstep(.72, .93, dot(l, uLampD)) * max(0., dot(n, -l) + .15) * 5. / (1. + d * d * .004); }
  vec3 Tv; if (uHas > .5) 
#ifdef LITE
    col = air(rd, 0., t, col, tm < 2500. ? 1 : 2, Tv);
#else
    col = air(rd, 0., t, col, tm < 2500. ? 2 : 4, Tv);
#endif
  if (uWx.z > 0.) col = mix(uFog.rgb, col, fogT(dot(uUp, rd), t));
  gl_FragColor = vec4(max(col, vec3(0.)) + dith() * .3, 1.);
#ifndef FARTILE
  ${DEPTH}
#endif
}`;

// ---------- sky seen through the air ----------
// The dome sits at one fixed depth, the distance to the planet's centre: behind all of its ground, in front of everything else.
// Without per-pixel depth the GPU skips the sky wherever the ground already covers it.
Effect.ShadersStore.airskyVertexShader = `precision highp float; attribute vec3 position; uniform mat4 uTurn, world, viewProjection; uniform float uR, uCamH; varying vec3 vW; varying float vFD;
void main(){ vec4 w = world * vec4(position,1.); vW = w.xyz; gl_Position = viewProjection * (uTurn * w); vFD = 1. + gl_Position.w; gl_Position.z = (log2(1. + (uR + uCamH) * 1000.) * ${F(LOGC)} - 1.) * gl_Position.w; }`;
// The clouds above you: a low layer with real thickness, a middle layer of small puffs and high ice clouds. uSkyO = place in the pattern (km), height of the base, thickness.
// uSkyK = limits in the pattern above which there is cloud, for the low, middle and high layer.
Effect.ShadersStore.airskyFragmentShader =
  HEAD +
  ATMO +
  `
#ifdef LITE
#define CSTEPS 7
#define CLONG 4.
#else
#define CSTEPS 12
#define CLONG 9.
#endif
// Sunlight that was scattered many times: the blue of the evening, a little stronger where the sun went down.
// In a total eclipse the sky above is dark blue, and daylight from outside the shadow glows all around the horizon.
vec3 ringGlow(vec3 rd){ if (uEcA.w <= 0.) return vec3(0.); float k = smoothstep(.05, .0, ecl(uUp * (uR + max(0., uCamH))).r) * smoothstep(-.02, .08, dot(uUp, uSun)), m = max(0., dot(uUp, rd)); return k * (vec3(.85, .40, .15) * .42 * exp(-m * 9.) + vec3(.10, .15, .27) * .30 * exp(-m * 2.5) + vec3(.012, .02, .045)); }
vec3 dusk(vec3 rd){ float s = dot(uUp, uSun), k = smoothstep(-.3, -.02, s) * smoothstep(.3, .02, s); return ringGlow(rd) + (1. - .5 * uTab) * k * k * mix(vec3(.05, .11, .27), vec3(.11, .23, .50), smoothstep(-.12, .02, s)) * (.55 + .75 * pow(.5 + .5 * dot(rd, uSun), 2.))
  + vec3(1., .36, .09) * .55 * smoothstep(-.21, -.03, s) * smoothstep(.06, -.05, s) * exp(-max(0., dot(uUp, rd)) * 11.) * pow(.5 + .5 * dot(rd, uSun), 5.); }
#ifdef CLOUDS3D
vec2 over(vec3 rd, float t){ return uSkyO.xy + vec2(dot(rd, uSkyE), dot(rd, uSkyN)) * t; }
vec4 lowClouds(vec3 rd, float mu, out float tc){
  float top = uSkyO.z + uSkyO.w, t0 = uCamH < uSkyO.z ? exitT(uSkyO.z, mu) : 0., t1 = exitT(top, mu); tc = t0; if (uSkyK.x > .99 || t0 > 170.) return vec4(0.);
  t1 = min(t1, t0 + CLONG); float dt = (t1 - t0) / float(CSTEPS), lod = clamp(log2(max(t0, .5) * .12), 0., 4.), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float lim = uSkyK.x; if (t0 > 35.) lim = mix(lim, mix(.74, .26, globe(uCloudMap, normalize(uUp * (uR + uCamH) + rd * t0)).r), smoothstep(35., 110., t0));
  vec3 d = normalize(uUp * (uR + uCamH) + rd * t0); float ms = dot(d, uSun), nu = dot(rd, uSun), ex = sqrt(uE / 9.);
  float full = uCloud.z; vec3 ec = ecl(uUp * (uR + uCamH) + rd * t0), sun = sunT(uSkyO.z + uSkyO.w * .6, ms) * ec * ex * (1. - full * .8 * smoothstep(.25, .05, ms)); sun = mix(sun, vec3(dot(sun, vec3(.3333))), full * .8); vec3 amb = uLit * uAmb * (ec * .97 + .03) * smoothstep(-.16, .3, ms) + uMoon.w * vec3(.55, .68, 1.) * .55 * (.5 + .5 * pow(max(0., dot(rd, uMoon.xyz)), 6.)) + vec3(.0012, .0014, .002) + uCity.w * vec3(1., .76, .52) * 1.6 * exp(-t0 / 22.);
  vec2 toSun = vec2(dot(uSun, uSkyE), dot(uSun, uSkyN)) * .45; float edge = 1.1 * pow(max(0., nu), 10.), T = 1.; vec3 L = vec3(0.); float sumT = 0., sumW = 0.;
  for (int i = 0; i < CSTEPS; i++) {
    float t = t0 + dt * (float(i) + j), z = clamp((hAt(t, mu) - uSkyO.z) / uSkyO.w, 0., 1.); vec2 p = over(rd, t);
    float n = puff(p, lod), den = n - lim - .13 * z * z;
#ifndef LITE
    if (den > -.09) { float zz = z * uSkyO.w; den += (nz(vec2(p.x + p.y * .6, zz * 1.3) / 5., lod + 1.) + nz(vec2(p.y - p.x * .6, zz * 1.3 + 2.) / 5., lod + 1.) - 1.) * .13 + (nz(vec2(p.x - p.y * .4, zz + p.y * .5) / 1.3, lod + 2.) - .5) * .06; }
#else
    if (den > -.07) den += (nz(vec2(p.x - p.y * .4, z * uSkyO.w * 1.2 + p.y * .5) / 3., lod + 1.) - .5) * .13;
#endif
    if (den <= 0.) continue; den = min(1., den * 24.);
    float s = 1.;
#ifndef LITE
    s = exp(-max(0., puff(p + toSun, lod) - lim - .13 * z * z) * 9.);
#else
    s = exp(-max(0., n - lim) * 6.);
#endif
    float a = 1. - exp(-den * dt * 5.); vec3 c = sun * (.16 + .84 * s) * (.62 + .4 * z) * (.75 + edge) + amb * (.55 + .6 * z);
    L += T * a * c; sumT += T * a * t; sumW += T * a; T *= 1. - a; if (T < .02) break;
  }
  if (sumW > 0.) tc = sumT / sumW; L = mix(L, L * mix(1., .28, uFog.w), 1.) + (1. - T) * uFlash * vec3(.5, .55, .7); return vec4(L, 1. - T);
}
// Thin layers: rgb is light, a how much they cover.
vec4 thinCloud(vec3 rd, float mu, float h, float lim, bool ice){
  if (lim > .99 || uCamH > h) return vec4(0.); float t = exitT(h, mu); if (t > 330.) return vec4(0.); vec2 p = over(rd, t) * (ice ? .8 : 1.); float l = clamp(log2(t * .06), 0., 5.), n;
  if (ice) { p.x += (nz(p / 96. + .3, l) - .5) * 14.; n = nz(vec2(p.x / 96., p.y / 24.) + .61, l) * .55 + nz(vec2(p.x / 32., p.y / 6.) + .17, l + 1.) * .45; }
  else n = nz(p / 96. + .43, l) * .5 + nz(p / 12. + .29, l + 1.) * .5;
  float a = ice ? smoothstep(lim - .06, lim + .28, n) * .62 : smoothstep(lim - .015, lim + .11, n) * .86; if (a <= 0.) return vec4(0.);
  float ms = dot(normalize(uUp * (uR + uCamH) + rd * t), uSun), nu = max(0., dot(rd, uSun)), body = ice ? 1. : 1. - .3 * smoothstep(lim, lim + .25, n);
  vec3 ec = ecl(uUp * (uR + uCamH) + rd * t), c = sunT(h, ms) * ec * sqrt(uE / 9.) * (.62 + .5 * pow(nu, 12.)) * body + uLit * uAmb * ec * smoothstep(-.16, .3, ms) * .6 + uMoon.w * vec3(.55, .68, 1.) * (.25 + pow(max(0., dot(rd, uMoon.xyz)), 30.)) + uCity.w * vec3(1., .76, .52) * .7 * exp(-t / 30.); return vec4(c * a, a);
}
#endif
void main(){
  vec3 rd = normalize(vW - uCam); float mu = dot(uUp, rd), t0 = 0., t1;
  if (uCamH > uTop) { t0 = enterT(uTop, mu); if (t0 < 0.) discard; }
  t1 = exitT(uTop, mu); if (uCamH > -.5) { float g = enterT(-.6, mu); if (g > 0.) t1 = min(t1, g); }
#ifdef LITE
#define SKYSTEPS 9
#else
#define SKYSTEPS 16
#endif
  vec3 T, L, Ta, La, lit = vec3(0.); float day = -1., tc = 0., a0 = 0.; vec3 city = vec3(0.); if (uCity.w > 0.) { float side = length(uCity.xyz); city = uCity.w * vec3(1., .79, .58) * (.24 * (1. - side) + .76 * exp(-max(0., mu) * (4. + side * 5.))) * mix(1., 2.4 * pow(.5 + .5 * dot(rd, uCity.xyz / max(side, .001)), 4.), side); } // outside a city only the side towards it glows, low above the horizon
  bool deep = false; int n1 = SKYSTEPS, n2 = 0; vec4 low = vec4(0.);
#ifdef CLOUDS3D
  deep = uWx.x >= 0. && uCamH < uSkyO.z + uSkyO.w && mu > -.05;
  if (deep && uVol.x < 1.) { low = lowClouds(rd, mu, tc) * (1. - uVol.x); if (low.a > .003) n2 = 4; }
#endif
  // The second way through the air: to the low clouds, or on from the flat layer of clouds.
  if (!deep) { a0 = cloudsOnWay(rd, t0, t1, tc, lit); if (a0 > 0.) n1 = n2 = SKYSTEPS / 2; }
  marches(rd, deep ? vec4(t0, t1, 0., tc) : vec4(t0, a0 > 0. ? tc : t1, tc, t1), n1, n2, L, T, La, Ta);
  if (!deep) { L += T * (lit + (1. - a0) * La); T *= Ta * (1. - a0); }
  vec3 glow = deep || uOz > .5 && uCamH < 40. ? dusk(rd) * (1. - T) : vec3(0.);
#ifdef CLOUDS3D
  if (deep) {
    day = 0.; L += city + glow * (1. - .85 * uCloud.z); L = mix(L, vec3(dot(L, vec3(.3333))), .85 * uCloud.z); float mo = max(0., dot(rd, uMoon.xyz)), nu = dot(rd, uSun); L += uMoon.w * (vec3(.10, .17, .34) * (1. - T) + vec3(.8, .9, 1.) * (exp((mo - 1.) * 9000.) * 2.4 + exp((mo - 1.) * 500.) * .5));
    // Two layers, high ice and small puffs, and the sunlight that the ring and the rainbow need: again one copy of each.
    vec4 hi = vec4(0.), mid = hi; for (int i = 0; i < 2 + HOLD; i++) { vec4 c = thinCloud(rd, mu, i == 0 ? 9.5 : max(4.6, uSkyO.z + uSkyO.w + .6), i == 0 ? uSkyK.z : uSkyK.y, i == 0); if (i == 0) hi = c; else mid = c; }
    vec3 sunHi = vec3(0.), sunLow = sunHi; for (int i = 0; i < 2 + HOLD; i++) if (i == 0 ? hi.a > 0. : uSkyK.w > 0.) { vec3 c = sunT(i == 0 ? 9.5 : .5, dot(uUp, uSun)); if (i == 0) sunHi = c; else sunLow = c; }
    L = L * (1. - hi.a * .4) + T * hi.rgb; T *= 1. - hi.a; L = L * (1. - mid.a * .55) + T * mid.rgb / max(.05, 1. - hi.a); T *= 1. - mid.a;
    if (hi.a > 0.) { float r = acos(clamp(nu, -1., 1.)) * 57.2958; L += sunHi * hi.a * .28 * (smoothstep(21.4, 22.2, r) * smoothstep(25., 22.2, r)) * mix(vec3(1., .8, .65), vec3(.9, .95, 1.), smoothstep(21.6, 23., r)); r = acos(clamp(mo, -1., 1.)) * 57.2958; L += uMoon.w * hi.a * vec3(.82, .9, 1.) * 1.5 * smoothstep(21.4, 22.2, r) * smoothstep(25.5, 22.2, r); } // ring of light around the Sun and the Moon in ice clouds
    if (low.a > .003) { L = L * (1. - low.a) + La * low.a + Ta * low.rgb; T *= 1. - low.a; }
    if (uSkyK.w > 0.) { // rainbow: always 42 degrees around the point opposite the sun, the second one 51 degrees with its colours the other way round
      float r = acos(clamp(-nu, -1., 1.)) * 57.2958; vec3 q = (vec3(42.2, 41.5, 40.7) - r) / .55, w = (vec3(50.4, 51.4, 52.8) - r) / .85; vec3 bow = exp(-q*q) + exp(-w*w) * .3 + vec3(.10) * smoothstep(41.5, 38., r) * smoothstep(10., 38., r); L += bow * uSkyK.w * sunLow * .30; }
  }
#endif
  if (day < 0.) { L += city + glow * exp(-max(0., uCamH) / 12.); day = uOz > .5 ? 0. : clamp(dot(L, vec3(.33)) * 9., 0., 1.); } // on the Earth the Moon shines through the blue of the day
  float a = 1. - dot(T, vec3(.3333)) * (1. - day * .9); if (uWx.z > 0.) { float f = uFogH.y > 0. ? fogT(mu, 60.) : exp(-uWx.z * min(60., .45 / max(.004, mu))); L = mix(uFog.rgb, L, f); a = 1. - (1. - a) * f; }
  gl_FragColor = vec4(L + dith() * min(1., L.g * 20.), a);
}`;

// ---------- lava ----------
Effect.ShadersStore.lavaVertexShader = `precision highp float; attribute vec3 position; attribute vec2 uv; uniform mat4 world, viewProjection; varying vec3 vW; varying vec2 vU; varying float vFD;
void main(){ vec4 w = world * vec4(position,1.); vW = w.xyz; vU = uv; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)}; }`;
Effect.ShadersStore.lavaFragmentShader =
  HEAD +
  `
varying vec2 vU;
void main(){
  vec2 p = vec2(vU.x * 1.3, vU.y - uTime * .16); float n = fbm(vec3(p * 1.4, uTime * .03)) * .65 + fbm(vec3(p * 5., 4. + uTime * .05)) * .35, crust = smoothstep(.40, .58, n + abs(vU.x) * .09);
  vec3 c = mix(vec3(3.4, .95, .12) * (1.25 - n), vec3(.16, .035, .02), crust); gl_FragColor = vec4(c, 1.); ${DEPTH}
}`;

// ---------- northern and southern lights ----------
// Curtains between 95 and 300 km up, in a ring around each magnetic pole. Each step looks at one height and asks how close the ray passes to a curtain.
Effect.ShadersStore.auroraVertexShader = `precision highp float; attribute vec3 position; uniform mat4 world, viewProjection; uniform float uR, uCamH; varying vec3 vW; varying float vFD;
void main(){ vec4 w = world * vec4(position,1.); vW = w.xyz; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; float z = uCamH > 340. ? uCamH - 320. : uR + uCamH; gl_Position.z = (log2(1. + z * 1000.) * ${F(LOGC)} - 1.) * gl_Position.w; }`;
Effect.ShadersStore.auroraFragmentShader =
  HEAD +
  ATMO +
  `
uniform vec3 uMag; uniform float uK; uniform sampler2D uOval, uNoise;
#ifdef LITE
#define STEPS 9
#else
#define STEPS 16
#endif
float ns(float x, float y){ return texture2DLodEXT(uNoise, vec2(x, y), 0.).r; }
void main(){
  vec3 rd = normalize(vW - uCam), col = vec3(0.), bx = normalize(cross(uMag, vec3(1.,0.,0.))), by = cross(uMag, bx); float mu = dot(uUp, rd), wall = uCamH > -.5 ? enterT(0., mu) : -1., j = h13(vec3(gl_FragCoord.xy, 1.));
  if (wall > 0. && uCamH < 90.) discard;
  for (int i = 0; i < STEPS; i++) {
    float s = (float(i) + j) / float(STEPS), h = 95. + 210. * pow(s, 1.5), t = uCamH < h ? exitT(h, mu) : enterT(h, mu); if (t < 0. || wall > 0. && t > wall) continue;
    vec3 p = normalize(uUp * (uR + uCamH) + rd * t); float real = texture2DLodEXT(uOval, vec2(atan(p.z, p.x) / 6.28318531 + .5 / 360., (asin(clamp(p.y, -1., 1.)) * 57.29578 + 90.5) / 181.), 0.).r; if (real < .012) continue; float night = smoothstep(.0, -.17, dot(p, uSun)); if (night <= 0.) continue;
    float m = dot(p, uMag), lam = asin(min(1., abs(m))) * 57.2958, a = atan(dot(p, by), dot(p, bx)) / 6.28318531, q = m > 0. ? .1 : .6; // the place along the curtains, as a part of the whole ring
    float wig = (ns(a * 2., q + uTime * .0004) - .5) * 7. + (ns(a * 16., q + uTime * .0015) - .5) * 1.1, at = (lam - wig) / 1.7, id = floor(at), sum = 0.;
    for (int k = 0; k < 2; k++) { float A = id + float(k), d = (at - A) * 1.7; sum += (exp(-d * d * 130.) + .16 * exp(-d * d * 3.)) * max(.1, 2.2 * ns(a * 3., q + A * .137 + uTime * .0008) - .35); }
    sum = mix(sum, .4, smoothstep(700., 2600., uCamH)); if (sum < .01) continue; // from far away the curtains melt into one glowing ring
    float ray = mix(.3 + .7 * smoothstep(.2, .8, ns(a * 160., q + uTime * .004)), .65, smoothstep(700., 2600., uCamH)); vec3 c = mix(vec3(.12, 1., .38), vec3(.95, .12, .3), smoothstep(150., 240., h)); c = mix(vec3(.62, .25, .95), c, smoothstep(95., 108., h));
    col += c * sum * ray * night * min(2., 2.4 * pow(real, 1.2)) * exp(-(h - 95.) / 62.) * min(2.2, 1. / max(.2, abs(mu)));
  }
  gl_FragColor = vec4(col * uK * 4.42 / float(STEPS), 1.);
}`;

// ---------- gas giants ----------
Effect.ShadersStore.giantVertexShader = VERT_T;
Effect.ShadersStore.giantFragmentShader =
  '#define FLAT\n' +
  HEAD +
  ATMO +
  `
uniform sampler2D uMap, uRingTex; uniform vec3 uDeep, uRingN; uniform vec2 uRing; uniform vec3 uShade; uniform float uDepthKm;
vec3 real(vec3 d){ return normalize(vec3(d.x, d.y / uFlat, d.z)); } // the pictures count latitude from the centre: the Great Red Spot is 20 degrees south on them
// Storms (storms.js). uPhA, uPhB = days that two copies of the picture have moved, and how much of the second to show. uSpot = place and half size of the painted spot; uSpotK = 1 turns it, 2 takes it away; radians per day.
// uPole: 1 = Saturn's hexagon, 2 = Jupiter's rings of cyclones; how far those have turned; how often lightning strikes.
uniform sampler2D uJet; uniform vec3 uPhA, uPhB, uPole; uniform vec4 uSpot; uniform vec2 uSpotK; uniform vec4 uWhite, uWhiteT;
// The great white storm of Saturn: longitude, latitude, strength of head and tail. Then the reach of the tail and the distance of its vortex.
vec3 from(float lon, float lat){ return vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)); }
vec3 paint(vec3 q, vec2 a, vec2 b){ return textureGrad(uMap, lonlat(q), a, b).rgb; }
vec2 swing(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
vec3 weather(vec3 q){
  vec2 u = lonlat(q), a = dFdx(u), b = dFdy(u); a.x -= floor(a.x + .5); b.x -= floor(b.x + .5); float lon = atan(q.z, q.x), lat = asin(clamp(q.y, -1., 1.)), dark = 1.;
  vec2 pole = (90. - abs(lat) * 57.29578) * vec2(cos(lon), (q.y > 0. ? 1. : -1.) * sin(lon)); float far = length(pole);
  if (uPole.x > .5 && uPole.x < 1.5 && q.y > .9) { // six straight sides round the pole, 15,000 km each, and the eye in the middle
    float edge = 13.5 / cos(mod(lon, PI / 3.) - PI / 6.); lat = PI / 2. - far * mix(12. / edge, 1., smoothstep(edge, 25., far)) / 57.29578; dark = 1. - .3 * exp(-pow((far - edge) / .45, 2.)) - .12 * smoothstep(edge, edge - 2., far) - .45 * exp(-far * far / 1.6);
  }
  vec2 e = vec2(mod(lon - uSpot.x + PI, 2. * PI) - PI, lat - uSpot.y) / uSpot.zw; float off = length(e), free = uSpotK.x > .5 && uSpotK.x < 1.5 ? smoothstep(1., 1.9, off) : 1.;
  vec2 j = texture2D(uJet, vec2(.5, lat / PI + .5)).rg; float w = ((j.x * 65280. + j.y * 255.) / 65280. - .5) * 200. / 57.29578 * free;
  vec3 c = mix(paint(from(lon - w * uPhA.x, lat), a, b), paint(from(lon - w * uPhA.y, lat), a, b), uPhA.z);
  if (uSpotK.x > .5 && off < 1.3) {
    if (uSpotK.x < 1.5) { float k = smoothstep(1., .45, off) * uSpotK.y; vec2 x = uSpot.xy + swing(e, -k * uPhB.x) * uSpot.zw, y = uSpot.xy + swing(e, -k * uPhB.y) * uSpot.zw; if (off < 1.) c = mix(paint(from(x.x, x.y), a, b), paint(from(y.x, y.y), a, b), uPhB.z); }
    else c = mix(paint(from(lon + 1.9, lat), a, b), c, smoothstep(.95, 1.3, off));
  }
  c = lin(c) * dark;
  if (uWhite.z + uWhite.w > .001) {
    float y = (lat - uWhite.y) * 57.29578, x = mod(lon - uWhite.x, 2. * PI), xs = x > PI ? x - 2. * PI : x, k = cos(uWhite.y); // x: to the east of the head
    if (abs(y) < 14.) {
      vec3 at = vec3(cos(x) * 9., sin(x) * 9., y * .42); float n = fbm(at + 2.3 * fbm(at * .9 + 5.)), m = fbm(at * 3.7 + 1.9 * n + 11.), along = smoothstep(0., .06, x) * mix(1., smoothstep(uWhiteT.x, uWhiteT.x * .7, x), step(uWhiteT.x, 6.28)) * mix(1., .55, x / (2. * PI)), sway = 1.6 * sin(x * 7. + 4. * n);
      float tail = along * smoothstep(1., .35, abs(y - sway) / (5.6 + 2.5 * (n - .5))) * smoothstep(.22, .62, n * .6 + m * .55) * uWhite.w;
      vec2 h = vec2(xs * 57.29578 * k / 6., y / 5.) + (vec2(n, m) - .5) * .9; float front = xs * 57.29578 * k < -1. ? 1.5 : .85, head = smoothstep(1.15, .35, length(h * vec2(front, 1.))) * uWhite.z;
      float puffs = .78 + .5 * m; c = mix(c, vec3(1., .97, .9) * puffs, clamp(max(tail * .8, head), 0., 1.) * .92);
      if (uWhiteT.y > .01) { float g = mod(x - uWhiteT.y + PI, 2. * PI) - PI; float o = length(vec2(g * 57.29578 * k / 5.7, (y - 1.5) / 5.2)); c = mix(c, vec3(.42, .5, .55) * (.85 + .4 * n), smoothstep(1., .55, o) * .75 * uWhite.w); c = mix(c, vec3(.95, .92, .85), exp(-pow((o - 1.02) / .16, 2.)) * .5 * uWhite.w); }
    }
  }
  if (uPole.x > 1.5 && far < 15.) { // 1 + 8 cyclones in the north, 1 + 5 in the south, each as wide as a continent. They turn like cyclones on Earth
    float n = q.y > 0. ? 8. : 5., s = q.y > 0. ? 1. : -1., big = q.y > 0. ? 2.1 : 2.8, ring = q.y > 0. ? 6.8 : 6.6, id = mod(floor(atan(pole.y, pole.x) / (2. * PI) * n + .5), n) * 2. * PI / n, v = (fbm(vec3(pole * .7, 3.)) - .5) * .7, cover = 0.;
    for (int i = 0; i < 2; i++) { vec2 at = i == 0 ? vec2(0.) : ring * vec2(cos(id), sin(id)); vec2 o = pole - at; float r = length(o) / big; if (r > 1.25) continue; float k = smoothstep(1.25, .8, r), turn = -s * uPole.y + s * 2.6 * log(r + .12); v = mix(v, (fbm(vec3(swing(o, turn) / big * 2.4, 4.37 + float(i) * (9. + id))) - .5) * 1.5 + .16 * cos(r * 9.) - .5 * exp(-r * r * 45.), k); cover = max(cover, k); }
    float k = smoothstep(15., 10., far); c = mix(c, vec3(.17, .21, .25) * mix(vec3(1.), vec3(1.35, 1.05, .8), smoothstep(-.1, .35, v)) * (1. + v), k * mix(.6, .9, cover));
  }
  return c;
}
// Lightning on the night side: spots of light some hundred km wide, mostly far from the equator.
vec3 bolts(vec3 d, float m, float dist){
  if (uPole.z <= 0. || m > .02) return vec3(0.); vec3 p = d * uR / 1100., i = floor(p); float now = floor(uTime * 8.), on = step(1. - .0009 * uPole.z * (smoothstep(.25, .75, abs(d.y)) + 60. * uWhite.z * smoothstep(.985, .995, dot(real(d), from(uWhite.x, uWhite.y)))), h13(i + vec3(now * 1.7, now * .37, 5.))); if (on < .5) return vec3(0.);
  vec3 o = fract(p) - .3 - .4 * vec3(h13(i + 3.), h13(i + 7.), h13(i + 11.)); float wide = max(.13, dist * 2.2e-6); return vec3(.55, .7, 1.) * exp(-dot(o, o) / (wide * wide)) * 9. * smoothstep(.02, -.1, m);
}
vec3 deck(vec3 d, float dist){
  vec3 p = d * uR; vec3 q = real(d);
  vec3 c = weather(q); float s = 0., w;
  w = smoothstep(200000., 30000., dist); if (w > 0.) s += w * (fbm(vec3(p.x, p.y * 3.5, p.z) / 9000. + uTime * .0006) - .5) * .7;
  w = smoothstep(30000., 3000., dist); if (w > 0.) s += w * (fbm(vec3(p.x, p.y * 2., p.z) / 900. + uTime * .002) - .5) * .8;
  w = smoothstep(4000., 300., dist); if (w > 0.) s += w * (fbm(p / 90. + uTime * .006) - .5) * .9;
  w = smoothstep(500., 40., dist); if (w > 0.) s += w * (fbm(p / 11. + uTime * .02) - .5) * .8;
  return c * max(.15, 1. + s);
}
void main(){
  vec3 rt = normalize(vW - uCam), rd = vec3(rt.x, rt.y * uFlat, rt.z); float ls = length(rd); rd /= ls; float zk = dot(rt, uFwd) / ls, mu = dot(uUp, rd), t = enterT(0., mu); vec3 T, col;
  vec3 here = uUp; float muC = dot(here, uSun);
  float fog = smoothstep(22., -4., uCamH);
  if (uCamH > 0. && t < 0. && uCamH > uTop) {
    float te = enterT(uTop, mu); if (te < 0.) discard;
    vec3 L = march(rd, te, exitT(uTop, mu), 12, T); gl_FragColor = vec4(L, 1. - dot(T, vec3(.333))); ${depthAt('te * 1000. * zk')} return;
  }
  float a = 1., dz = 1e9;
  if (uCamH > 0.) {
    if (t > 0.) {
      vec3 d = normalize(uUp * (uR + uCamH) + rd * t); float m = dot(d, uSun); vec3 s = sunT(1., m) * ecl(d * uR);
      if (uRing.x > 0.) { float k = dot(uSun, uRingN), z = -dot(d * uR, uRingN) / k; if (z > 0.) { float r = length(d * uR + uSun * z); float f = (r - uRing.x) / (uRing.y - uRing.x); if (f > 0. && f < 1.) s *= 1. - .85 * texture2D(uRingTex, vec2(f, .5)).a; } }
      col = deck(d, t) * (s * max(0., m) * 1.35 + .012 * uLit * smoothstep(-.3, .2, m)) + bolts(d, m, t); dz = t;
      float te = uCamH > uTop ? max(0., enterT(uTop, mu)) : 0.; vec3 L = march(rd, te, t, 8, T); col = L + T * col;
    } else { vec3 L = march(rd, 0., exitT(uTop, mu), 16, T); col = L; a = 1. - dot(T, vec3(.333)) * (1. - clamp(L.g * 8., 0., 1.)); }
  }
  if (fog > 0.) {
    // Inside the clouds: light fades with depth and lightning flickers far below.
    float dep = max(0., -uCamH), day = smoothstep(-.1, .4, muC);
    float n = fbm(rd * 3. + vec3(0., uTime * .25 + uCamH * .08, 0.)) * .7 + fbm(rd * 8. - uTime * .3) * .4;
    vec3 top = lin(globe(uMap, real(here)).rgb) * 1.1, c = mix(top, uDeep, smoothstep(0., uDepthKm * .55, dep)) * (.45 + n) * (.75 + .5 * mu * smoothstep(120., 0., dep));
    c *= day * uLit * exp(-dep / (uDepthKm * .33)) + .004;
    float fl = step(.965, fract(sin(floor(uTime * 7.) * 12.9898) * 43758.5)) * smoothstep(20., 90., dep); { float now = floor(uTime * 7.); vec3 to = normalize(vec3(h13(vec3(now, 1., 2.)), h13(vec3(now, 5., 3.)), h13(vec3(now, 9., 4.))) - .5 - uUp * .35); fl *= .06 + 1.6 * pow(max(0., dot(rd, to)), 7.); } c += fl * vec3(.5,.6,1.) * pow(n, 5.) * 2.5;
    col = mix(col, c, fog); a = mix(a, 1., fog); if (fog > .5) dz = 1e9;
  }
  gl_FragColor = vec4(max(vec3(0.), col) + dith() * .3, a); ${depthAt('min(dz, 1e9) * 1000. * max(.05, zk)')}
}`;

Effect.ShadersStore.ringVertexShader = VERT_T;
Effect.ShadersStore.ringFragmentShader =
  HEAD +
  `
uniform vec3 uCenter, uSun, uN, uStar; uniform vec2 uRing; uniform float uRad; uniform sampler2D uRingTex;
void main(){
  vec3 p = (vW - uCenter) * .001; float r = length(p), f = (r - uRing.x) / (uRing.y - uRing.x); if (f < 0. || f > 1.) discard;
  vec4 c = texture2D(uRingTex, vec2(f, .5)); float dist = length(vW - uCam) * .001;
  // Up close the sheet breaks into grain.
  float k = smoothstep(6000., 200., dist); if (k > 0.) c.a *= mix(1., .35 + 1.3 * fbm(p / 90.), k); c.a *= smoothstep(.5, 25., dist);
  float b = dot(p, uSun), d2 = dot(p, p) - b*b, lit = b < 0. ? smoothstep(uRad * .985, uRad * 1.015, sqrt(max(0., d2))) : 1.;
  float same = sign(dot(uCam - vW, uN)) * sign(dot(uSun, uN)) > 0. ? 1. : .5;
  gl_FragColor = vec4(lin(c.rgb) * 1.9 * uStar * (lit * same + .01), c.a); ${DEPTH}
}`;

// ---------- star ----------
Effect.ShadersStore.sunVertexShader = VERT;
Effect.ShadersStore.sunFragmentShader =
  HEAD +
  `
uniform vec3 uTint; uniform vec3 uRel; uniform float uDist;
// The Sun's own axes. The groups of spots: way to the middle and size, then the way along the group and how strongly it flares. The prominences in the same way.
uniform vec3 uAx, uAy, uAz; uniform vec4 uSpots[8], uAlong[8], uArch[4], uArchA[4]; uniform float uPx; uniform vec2 uView; // x: 1 = as the eye sees it, 0 = as a solar telescope does. y: 1 = the Sun, 0 = another star
#ifdef LITE
#define STEPS 12
#else
#define STEPS 26
#endif
// Distance to the nearest and the second nearest of moving points: the cells of hot gas that rise, with dark lanes between them where it sinks.
vec2 cells(vec3 p){ vec3 i = floor(p), f = p - i; vec2 d = vec2(9.); for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) for (int z = -1; z < 2; z++) { vec3 g = vec3(x, y, z), k = i + g, h = vec3(h13(k), h13(k + 17.3), h13(k + 41.7)), o = g + .5 + .42 * sin(uTime * .28 + 6.283 * h) - f; float q = dot(o, o); if (q < d.x) d = vec2(q, d.x); else if (q < d.y) d.y = q; } return sqrt(d); }
// Colour of the gas in the light of a telescope: from dark red over orange to nearly white.
vec3 heat(float h){ if (uView.y < .5) return vec3(h * h * 1.5); return vec3(1.5, .34, .035) * smoothstep(0., .62, h) * (.25 + .75 * h) + vec3(.75, .85, .12) * smoothstep(.45, .95, h) + vec3(.6, .9, .9) * smoothstep(.85, 1.4, h); }
// One arch over the surface. n: way to its middle, a: way along it, s: size. Gives light and how much it hides. kind 0: thin bright loops over spots, 1: a prominence of cooler gas.
vec4 arch(vec3 rd, float end, vec3 n, vec3 a, float s, float kind, float flare){
  float R = s * (kind > .5 ? 1.25 : 3.4); vec3 at = n - uRel; float b = dot(at, rd), q = dot(at, at) - b * b; if (q > R * R) return vec4(0.); float h = sqrt(R * R - q), t0 = max(0., b - h), t1 = min(end, b + h); if (t1 <= t0) return vec4(0.);
  vec3 c = cross(n, a); float dt = (t1 - t0) / float(STEPS), sum = 0., t = t0 + dt * h13(vec3(gl_FragCoord.xy, 3.)), id = dot(n, vec3(31., 57., 83.));
  for (int i = 0; i < STEPS; i++, t += dt) { vec3 p = uRel + rd * t; float up = length(p) - 1.; if (up < 0.) continue; p -= n; vec3 l = vec3(dot(p, a), up, dot(p, c)) / s;
    if (kind > .5) { // a curtain of threads on both sides of an arch, slowly flowing
      float bend = (vn(vec3(l.x * 2.5, l.y * 2., id + uTime * .02)) - .5) * .5, r = length(vec2(l.x, l.y * 1.25)), w = atan(l.y, l.x); float thread = vn(vec3(l.x * 16. + l.y * 5., l.y * 5. - uTime * .10, l.z * 9. + id)) * .6 + vn(vec3(l.x * 40., l.y * 13. - uTime * .22, id)) * .4;
      float body = smoothstep(.30, .0, abs(r - .82 + bend * .5)) + .35 * smoothstep(.85, .3, r) * smoothstep(.45, .75, vn(vec3(l.x * 7., id, uTime * .015))); sum += body * smoothstep(.16, .02, abs(l.z + bend * .55)) * smoothstep(.38, .72, thread) * 5.;
    } else { // nested loops from one spot to the other, with gas streaming along them
      float r = length(vec2(l.x, l.y * .9)), w = atan(l.y, l.x), z = l.z / (.35 + r * .5); if (r > 3.3 || abs(z) > 1.) continue; float line = vn(vec3(r * 9. + id, z * 5. + r * 1.5, id)), fine = vn(vec3(r * 26., z * 13., id + 5.)), run = vn(vec3(w * 4. - uTime * .35, r * 4., id));
      sum += smoothstep(.58, .82, line * .65 + fine * .35) * (.45 + .9 * run) * smoothstep(3.3, 1.4, r) * smoothstep(.35, .8, r) * smoothstep(1., .5, abs(z)) * 3.2 * (1. + flare * 5.); }
  }
  sum *= dt / s; if (kind > .5) { float k = 1. - exp(-sum * 1.1); return vec4((uView.x > .5 ? vec3(1.15, .26, .36) : vec3(1.35, .40, .05) * mix(vec3(.6), vec3(1., 1.35, 2.2), k)) * k, k * .85); } return vec4((uView.x > .5 ? vec3(0.) : uView.y > .5 ? vec3(1.5, .62, .16) : vec3(1.)) * (1. - exp(-sum * .8)), 0.);
}
// The surface at p (radius 1). mu: how straight we look at it, px: size of a point of the picture. w: how bright beyond a quiet place.
vec3 surface(vec3 p, float mu, float px){
  vec3 L = vec3(dot(p, uAx), dot(p, uAy), dot(p, uAz)); float T = uTime * .05, tele = 1. - uView.x;
  vec3 W = vec3(vn(L * 9. + T), vn(L * 9. + 31. - T), vn(L * 9. + 67. + T * .7)) - .5; float big = fbm(L * 5. + W * .9), mid = fbm(L * 26. + W * 5. + vec3(0., T * 1.3, 0.)), net = 1. - abs(2. * vn(L * 24. + W * 4.) - 1.); // wide patches, clouds of gas, the net between the great cells
  float grain = 0., near = smoothstep(.0012, .00022, px); if (near > 0.) { vec3 g = L * 600.; g += (vec3(vn(g * 1.7 + 3.), vn(g * 1.7 + 19.), vn(g * 1.7 + 43.)) - .5) * .75 + (vec3(vn(g * 5.3), vn(g * 5.3 + 11.), vn(g * 5.3 + 29.)) - .5) * .16; vec2 c = cells(g);
    float own = vn(floor(g) + .5), puff = vn(g * 3.1 + vec3(0., uTime * .3, 0.)) * .6 + vn(g * 8. - uTime * .2) * .4; grain = (smoothstep(-.05, .42, c.y - c.x) * (1.2 - c.x * .75) * (.8 + .4 * own) + (puff - .5) * .45 - .62) * near; }
  float fine = near < 1. ? (fbm(L * 150. + W * 14. + vec3(T * 5., 0., T * 3.)) - .5) * smoothstep(.006, .0015, px) * (1. - near * .7) : (fbm(L * 150. + W * 14. + vec3(T * 5., 0., T * 3.)) - .5) * .3;
  float um = 0., pen = 0., plage = 0., fil = 0., ribbon = 0.;
  for (int i = 0; i < 8; i++) { float s = uSpots[i].w; vec3 n = uSpots[i].xyz; if (s <= 0. || dot(p, n) < .97) continue; vec3 a = uAlong[i].xyz, c = cross(n, a); vec2 q = vec2(dot(p, a), dot(p, c)) / s; float r0 = length(q); if (r0 > 7.) continue;
    float rough = (fbm(vec3(q * 1.7, float(i) * 9.)) - .5), fr = fbm(vec3(q * 5., float(i) * 5. + T)) - .5;
    for (int k = 0; k < 4; k++) { vec2 at = k == 0 ? vec2(1.5, 0.) : k == 1 ? vec2(-1.4, .15) : k == 2 ? vec2(-.35, .55) : vec2(-2.3, -.5); float size = k == 0 ? 1. : k == 1 ? .72 : .3; vec2 e = (q - at) / size; float r = length(e), w = atan(e.y, e.x), ray = vn(vec3(cos(w) * 23. + r, sin(w) * 23., r * 1.6 - T * 2. + float(k) * 7.)) * .6 + vn(vec3(cos(w) * 57., sin(w) * 57. + r * 2., r * 2.5 - T * 3.)) * .4 - .5; r += rough * .7 + (fbm(vec3(e.x * 1.5 + e.y * .9, e.y * 1.5 - e.x * .9, float(i + k * 3) + .37)) - .48) * .5 + ray * .06;
      um = max(um, smoothstep(.50, .38, r)); float pp = smoothstep(1.06, .94, r + ray * .22); fil += pp * ray * 1.1 * (1. - um); pen = max(pen, pp); }
    plage += smoothstep(4.6, .8, r0 + rough * 5.) * (.55 + fr * 1.7) * smoothstep(.0, .012, s); float line = abs(q.y + sin(q.x * 1.8 + float(i)) * .4 + rough * .8); ribbon += uAlong[i].w * smoothstep(.26, .05, abs(line - .42)) * smoothstep(2.3, 1.2, abs(q.x)) * (1. + fr);
    fil += (vn(vec3(atan(q.y, q.x) * 9., r0 * 1.2, float(i))) - .5) * .35 * smoothstep(5., 2., r0) * smoothstep(.8, 1.6, r0) * tele; }
  plage *= 1. - pen; grain *= 1. - .92 * pen; fine *= 1. - .6 * pen;
  if (tele > .5) { float h = .50 + (big - .48) * .55 + (mid - .48) * .75 + (net - .6) * .12 + fine * .55 + grain * .34 + plage * .27 + fil * .4; h = mix(h, .34 + fil * .45, pen * .8); h = mix(h, .10 + fine * .1, um); h *= .72 + .28 * mu; h += .22 * pow(1. - mu, 4.); return heat(max(0., h)) + vec3(2.2, 2., 1.7) * ribbon; }
  vec3 k = vec3(1.) - vec3(.58, .70, .80) * (1. - mu); k *= 1. + grain * .5 + fine * .22 + (big - .48) * .03 + plage * .32 * smoothstep(.75, .25, mu); vec3 dark = mix(vec3(1.), vec3(.79, .76, .72) * (1. + fil * .5), pen); dark = mix(dark, vec3(.30, .24, .19), um); return vec3(1., .89, .86) * k * dark + vec3(1.2) * ribbon;
}
// Seen through air: uUp = up at the camera, uRef = n - 1 at the ground, sqrt(PI R / 2 HR), height (km), radius (km). uHR = scale height (km).
uniform vec3 uUp; uniform vec4 uRef; uniform float uHR;
// The true direction of what you see in direction d. k: blue bends a little more than red.
vec3 unbent(vec3 d, float k){
  float mu = dot(uUp, d), s = sqrt(max(1e-6, 1. - mu*mu)), r = uRef.w + uRef.z, own = uRef.x * exp(-max(uRef.z, -1.) / uHR) * s / (abs(mu) + 1. / uRef.y);
  float a = mu >= 0. ? own : max(0., 2. * uRef.x * uRef.y * exp(-max(0., uRef.z - r * mu*mu / (1. + s)) / uHR) - own);
  return normalize(d - (uUp - d * mu) / s * a * k);
}
void main(){
  vec3 seen = normalize(vW - uCam), rd = seen; vec3 lim = vec3(-1.);
  if (uRef.x > 0.) { rd = unbent(seen, 1.); vec3 lo = unbent(seen, .98), hi = unbent(seen, 1.03); float a = dot(uRel, lo), c = dot(uRel, hi), own = dot(uRel, uRel); lim = vec3(own - a*a, 0., own - c*c); }
  float b = dot(uRel, rd), cc = dot(uRel, uRel), m2 = cc - b*b, m = sqrt(max(0., m2)); vec3 col = vec3(0.); float hide = 0., end = 1e6, close = smoothstep(40., 16., sqrt(cc)); if (cc < 1.) hide = 1.;
  if (cc < 1.) {
    // Inside the star: churning cells near the surface, calmer and bluer toward the core.
    float k = 1. - sqrt(cc), core = smoothstep(.55, .95, k); vec3 q = rd * 3.2 + uRel * 26.;
    float n = fbm(q + vec3(0., uTime * .22, 0.)), f = fbm(rd * 9. + uRel * 60. - uTime * .35), cell = mix(pow(n, 1.6) * 2.1 + pow(f, 3.) * 1.6, .55 + f * .35, smoothstep(.2, .5, k));
    vec3 c = mix(mix(vec3(1.15,.30,.05), vec3(1.25,.72,.26), smoothstep(0., .3, k)), vec3(.62,.80,1.25), core); col = c * cell * (1. + .7 * pow(max(0., dot(rd, -normalize(uRel + 1e-6))), 5.));
  }
  else if ((m < 1. || uRef.x > 0. && min(lim.r, lim.b) < 1.) && b < 0.) {
    end = -b - sqrt(max(0., 1. - m2)); vec3 p = normalize(uRel + rd * end); float mu = sqrt(max(0., 1. - m2)); hide = 1.;
    vec3 U = vec3(.58, .70, .80), plain = vec3(6., 5.34, 5.16) * (1. - U * (1. - mu)); col = plain;
    if (close > 0.) col = mix(plain, surface(p, mu, end * uPx / max(.12, mu)) * mix(1.12, 1.05, uView.x), close);
    if (uRef.x > 0.) { vec3 q = vec3(lim.r, m2, lim.b); col *= step(q, vec3(1.)) * (1. - U * (1. - sqrt(max(vec3(0.), 1. - q)))) / (1. - U * (1. - mu)); }
  }
  if (m >= 1. || b > 0.) {
    float d = max(1., b < 0. ? m : sqrt(cc)); vec3 q = normalize(uRel + rd * max(0., -b));
    float ray = .55 + .9 * fbm(q * 5. + vec3(0., 0., uTime * .02)) * fbm(q * 13.);
    float fade = smoothstep(8., 4., d); vec3 far = (vec3(1., .72, .42) * 1.6 * ray / pow(d, 5.) + vec3(1., .5, .2) * 3. * exp(-(d - 1.) * 45.)) * fade;
    if (close > 0.) { // the red rim with its jets, and the thin hot crown
      float e = d - 1., px = uPx * max(1e-4, -b), jet = 0.; vec3 L = vec3(dot(q, uAx), dot(q, uAy), dot(q, uAz)), side = L * 260.; float hi = .0035 + .0085 * pow(vn(side + vec3(0., uTime * .10, e * 240.)), 2.) * (.4 + 1.2 * vn(L * 45. + uTime * .03));
      jet = smoothstep(hi + px, hi * .35, e); if (b > 0.) jet *= 0.; vec3 rim = uView.x > .5 ? vec3(1., .25, .35) * .8 * jet : heat(.74) * jet + (uView.y > .5 ? vec3(.5, .13, .015) : vec3(.3)) * .5 * exp(-e / .012);
      float streams = pow(fbm(L * 4. + 3.), 2.) * 3.2 * (.6 + .8 * vn(L * 22.)); vec3 crown = (uView.x > .5 ? vec3(.05, .05, .055) : (uView.y > .5 ? vec3(.42, .15, .03) : vec3(.25))) * streams / pow(d, 7.) * fade; hide = min(.9, jet) * (uView.x > .5 ? .5 : .9); far = mix(far, rim + crown, close); }
    col += far;
  }
  if (close > 0. && cc > 1.) {
    for (int i = 0; i < 8; i++) if (uSpots[i].w > 0.) { vec4 v = arch(rd, end, uSpots[i].xyz, uAlong[i].xyz, uSpots[i].w, 0., uAlong[i].w); col += v.rgb * close * (end < 1e5 ? .35 : 1.); }
    for (int i = 0; i < 4; i++) if (uArch[i].w > 0.) { vec4 v = arch(rd, end, uArch[i].xyz, uArchA[i].xyz, uArch[i].w, 1., 0.); v *= close; float disc = end < 1e5 ? 1. : 0.; if (uView.x > .5) v *= 1. - disc; col = col * (1. - v.a) + v.rgb * mix(1., .42, disc); hide = max(hide, v.a); } // before the disc a prominence is a dark line
  }
  gl_FragColor = vec4(col * uTint, hide); ${depthAt('uDist * 1000. * max(.01, dot(rd, uFwd))')}
}`;
Effect.ShadersStore.glareVertexShader = `precision highp float; attribute vec3 position; uniform mat4 world, viewProjection; varying vec3 vP; varying vec3 vW; varying float vFD;
void main(){ vP = position; vec4 w = world * vec4(position,1.); vW = w.xyz; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)}; }`;
Effect.ShadersStore.glareFragmentShader =
  HEAD +
  `varying vec3 vP; uniform float uAmt; uniform vec3 uTint;
void main(){ float d = length(vP.xy) * 2.; float g = pow(max(0., 1. - d), 3.); gl_FragColor = vec4(vec3(1.,.8,.55) * (.012 / (d + .012) * g + g * g * .06) * uAmt * uTint, 1.); ${DEPTH} }`;

// ---------- hot air streaming around the ship during entry ----------
Effect.ShadersStore.plasmaVertexShader = `precision highp float; attribute vec3 position; uniform mat4 world, viewProjection; varying vec3 vP, vW, vN; varying float vFD;
void main(){ vP = position; vec4 w = world * vec4(position,1.); vW = w.xyz; vN = normalize(mat3(world) * (position / max(vec3(1.), vec3(1.)))); gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; gl_Position.z = log2(max(1e-6, vFD)) * ${F(LOGC)}; }`;
Effect.ShadersStore.plasmaFragmentShader =
  HEAD +
  `varying vec3 vP; uniform float uAmt;
void main(){ vec3 q = vP * 2.; float a = atan(q.y, q.x), z = q.z; float s = vn(vec3(cos(a) * 3. + 9., sin(a) * 3., z * 1.6 + uTime * 9.)) * .6 + vn(vec3(cos(a) * 9., sin(a) * 9. + 5., z * 3. + uTime * 17.)) * .4;
  float body = smoothstep(-1., .95, z), tip = smoothstep(.985, .7, z); float g = body * body * pow(s, 1.7) * tip + pow(body, 9.) * .25 * tip; vec3 c = mix(vec3(1., .22, .04), vec3(1., .62, .34), g + uAmt * .3);
  gl_FragColor = vec4(c * g * uAmt * .9, 1.); ${DEPTH} }`;

Effect.ShadersStore.blastVertexShader = Effect.ShadersStore.plasmaVertexShader;
Effect.ShadersStore.shieldVertexShader = Effect.ShadersStore.plasmaVertexShader;
Effect.ShadersStore.streaksVertexShader = Effect.ShadersStore.plasmaVertexShader;
Effect.ShadersStore.blastFragmentShader =
  HEAD +
  `varying vec3 vP; uniform float uAge;
void main(){ vec3 rd = normalize(vW - uCam), n = normalize(vP); float f = abs(dot(rd, n)), k = 1. - uAge, b = fbm(n * 3.5 + uAge * 1.5); vec3 c = mix(vec3(1.,.25,.04), vec3(1.,.9,.7), k * k * b * 1.6);
  gl_FragColor = vec4(c * pow(f, 1.3) * smoothstep(uAge * .85, uAge * .85 + .25, b + .12) * k * 4., 1.); ${DEPTH} }`;
Effect.ShadersStore.shieldFragmentShader =
  HEAD +
  `varying vec3 vP; uniform float uAmt;
void main(){ vec3 rd = normalize(vW - uCam), n = normalize(cross(dFdx(vW), dFdy(vW))); float f = pow(1. - abs(dot(rd, n)), 3.), w = fbm(normalize(vP) * 5. + uTime * .8); gl_FragColor = vec4(vec3(.3,.7,1.) * (f * (.3 + .6 * w) + pow(w, 7.) * .5) * uAmt, 1.); ${DEPTH} }`;
// Star streaks at warp. Each angular slice around the flight direction carries its own moving lines.
Effect.ShadersStore.streaksFragmentShader =
  HEAD +
  `varying vec3 vP; uniform vec3 uDir; uniform float uAmt;
void main(){ vec3 d = normalize(vP), x = normalize(cross(abs(uDir.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.), uDir)), y = cross(uDir, x); float a = atan(dot(d,y), dot(d,x)) / 6.2831853 + .5, c = acos(clamp(dot(d, uDir), -1., 1.)), z = 1. / tan(max(.01, c * .5)); vec3 col = vec3(0.);
  for (int k = 0; k < 4; k++) { float N = 70. + float(k) * 55., s = a * N, i = floor(s), r = h13(vec3(i, float(k) * 7., 1.)), r2 = h13(vec3(i, 3., float(k) * 5.)), w = abs(fract(s) - .5);
    float p = fract(z * (.05 + r2 * .06) + uTime * (.7 + r * 1.3) + r * 9.), len = .25 + .55 * uAmt; float l = smoothstep(1. - len, 1., p) * smoothstep(1., .985, p) * smoothstep(.32, .0, w) * step(.62, r);
    col += mix(vec3(.45,.65,1.25), vec3(1.2,1.1,1.), r2) * l * (.5 + r); }
  col *= smoothstep(.02, .30, c) * smoothstep(3., 1.9, c); col += vec3(.45,.7,1.3) * exp(-c * 9.) * .7; gl_FragColor = vec4(col * uAmt * 1.15, 1.); gl_FragDepthEXT = .9995; }`;

// ---------- black hole: light paths are bent step by step (units: horizon radius = 1) ----------
Effect.ShadersStore.holeVertexShader = VERT;
Effect.ShadersStore.holeFragmentShader =
  HEAD +
  `
uniform vec3 uRel; uniform samplerCube uSky; uniform float uDist, uEdge; uniform mat4 uStars;
vec4 disc(vec3 p, vec3 v){
  float r = length(p.xz); if (r < 2.6 || r > 11.) return vec4(0.);
  float om = 2.2 / pow(r, 1.5), a = atan(p.z, p.x) + uTime * om * .6;
  float n = fbm(vec3(cos(a) * r * 1.1, r * 4., sin(a) * r * 1.1)) * .8 + fbm(vec3(r * 11., 3., 1.)) * .55;
  vec3 vel = normalize(vec3(p.z, 0., -p.x)) * min(.62, .72 / sqrt(max(1., r - 1.))); float dop = 1. / (1. + dot(vel, v)); dop *= sqrt(max(.05, 1. - 1.5 / r)) * 1.25;
  float heat = pow(3. / r, 1.6), e = smoothstep(2.6, 3.3, r) * smoothstep(11., 6.5, r);
  vec3 c = mix(vec3(1., .28, .05), vec3(1., .85, .65), clamp(heat * dop * 1.1, 0., 1.)); return vec4(c * heat * pow(dop, 3.) * n * 4.2, e * clamp(n * 1.25, 0., 1.));
}
void main(){
  vec3 rd = normalize(vW - uCam), p = uRel, v = rd; float cc = dot(p, p), b = dot(p, rd), m = sqrt(max(0., cc - b*b));
  if (cc > uEdge * uEdge) { float q = uEdge * uEdge - m * m; if (q < 0. || b > 0.) discard; p += rd * (-b - sqrt(q)); }
  vec3 col = vec3(0.); float left = 1.; bool cap = false; vec3 L = cross(p, v); float h2 = dot(L, L);
  for (int i = 0; i < 220; i++) {
    float r = length(p); if (r < 1.) { cap = true; break; } if (r > uEdge * 1.02 && dot(p, v) > 0.) break;
    float dt = clamp((r - .75) * .11, .03, 4.); if (r < 13.) dt = min(dt, .12 + abs(p.y) * .22 + max(0., r - 11.) * .3);
    vec3 o = p; v += -1.5 * h2 * p / pow(r, 5.) * dt; p += v * dt;
    if (o.y * p.y < 0.) { vec4 d = disc(mix(o, p, o.y / (o.y - p.y)), normalize(v)); col += left * d.a * d.rgb; left *= 1. - d.a * .92; if (left < .02) break; }
  }
  if (!cap) { vec3 d = normalize(mix(normalize(v), rd, smoothstep(.6, 1., m / uEdge))); d = (uStars * vec4(d, 0.)).xyz; col += left * textureCube(uSky, d * vec3(1., -1., 1.)).rgb; }
  gl_FragColor = vec4(col, 1.); ${depthAt('uDist * 1000. * max(.01, dot(rd, uFwd))')}
}`;

// ---------- deep sky ----------
Effect.ShadersStore.skybakeVertexShader = VERT;
// The Milky Way as NASA made it from 1.7 billion measured stars. Until the picture is here, a plain faint band.
Effect.ShadersStore.skybakeFragmentShader =
  HEAD +
  `uniform sampler2D uMap; uniform float uBand, uHere; uniform vec3 uFrom;
void main(){
  vec3 d = normalize(vW - uFrom), c; float s = dot(d, vec3(-.8677, .4560, -.1980));
  if (uHere > .5) { c = texture2D(uMap, vec2(.5 - atan(d.z, d.x) / 6.28318531, .5 + asin(clamp(d.y, -1., 1.)) / 3.14159265)).rgb; c = max(vec3(0.), pow(c, vec3(2.2)) - .014); c = mix(vec3(dot(c, vec3(.3, .5, .2))) * vec3(.96, 1., 1.06), c, .5) * .5; }
  else c = vec3(.012, .013, .016) * exp(-s*s*22.);
  gl_FragColor = vec4((c + vec3(.0006,.0009,.0016)) * uBand, 1.);
}`;
// The real stars, each a point of its own. uv = corner, color = tint and magnitude. uLimit = the faintest star that shows, uPx = the size of a pixel. What cannot be seen is not drawn at all.
Effect.ShadersStore.stars0VertexShader = `precision highp float; attribute vec3 position; attribute vec2 uv; attribute vec4 color; uniform mat4 world, viewProjection, uTurn; uniform vec3 uUp; uniform float uTime, uLimit, uAir, uPx, uDim; varying vec2 vU; varying vec3 vC, vW; varying float vFD;
void main(){ vec3 p = (uTurn * vec4(position, 0.)).xyz; float m = color.a, high = max(0., dot(p, uUp)), far = 1. / (high + .05), see = smoothstep(-.1, 1., uLimit - m - uAir * .2 * (far - .95)) * uDim; vU = uv * 3.; vC = vec3(0.); vW = p; vFD = 1.;
  if (see <= 0. || uAir > .5 && dot(p, uUp) < -.06) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float a = position.x * 91.7 + position.y * 57.3, blink = sin(uTime * 17. + a * 40.) * sin(uTime * 11.3 + a * 23.) + .5 * sin(uTime * 29. + a * 71.); see *= 1. + uAir * min(.55, .07 * pow(far, 1.5)) * blink * .6; // low stars twinkle most
  vC = mix(vec3(dot(color.rgb, vec3(.3333))), color.rgb, mix(1., smoothstep(4.5, 1.5, m), uAir * .8)) * 3. * exp2(-.66439 * (m - 1.)) * see; float size = max(.62 * uPx, .0005) * (1. + .25 * max(0., 1.5 - m));
  vec3 x = normalize(cross(p, abs(p.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))), y = cross(x, p); vec4 w = world * vec4((p + (x * uv.x + y * uv.y) * size * 3.) * 9., 1.); vW = w.xyz; gl_Position = viewProjection * w; }`;
Effect.ShadersStore.stars0FragmentShader =
  HEAD +
  `varying vec2 vU; varying vec3 vC;
void main(){ float g = exp(-dot(vU, vU) * .5) - .0111; if (g <= 0.) discard; gl_FragColor = vec4(vC * g, 1.); gl_FragDepthEXT = .99998; }`;
// Lights that move among the stars: uv = corner, color = colour and size.
Effect.ShadersStore.starsVertexShader = `precision highp float; attribute vec3 position; attribute vec2 uv; attribute vec4 color; uniform mat4 world, viewProjection; varying vec2 vU; varying vec3 vC, vW; varying float vFD;
void main(){ vec3 p = position, x = normalize(cross(p, abs(p.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))), y = cross(x, p); vU = uv * 3.; vC = color.rgb; vec4 w = world * vec4((p + (x * uv.x + y * uv.y) * color.a * 3.) * 9., 1.); vW = w.xyz; vFD = 1.; gl_Position = viewProjection * w; }`;
// Planets too far away to have a size: points of light among the stars.
Effect.ShadersStore.farlightVertexShader = Effect.ShadersStore.starsVertexShader;
Effect.ShadersStore.farlightFragmentShader =
  HEAD +
  `varying vec2 vU; varying vec3 vC; uniform float uDim;
void main(){ float g = exp(-dot(vU, vU) * .5) - .0111; if (g <= 0.) discard; gl_FragColor = vec4(vC * g * uDim, 1.); gl_FragDepthEXT = .99998; }`;
Effect.ShadersStore.deepskyVertexShader = VERT;
Effect.ShadersStore.deepskyFragmentShader =
  HEAD +
  `uniform samplerCube uSky; uniform float uDim; uniform mat4 uStars;
void main(){ vec3 d = normalize(vW - uCam); d = (uStars * vec4(d, 0.)).xyz; vec4 s = textureCube(uSky, d * vec3(1., -1., 1.)); // the painted cube is stored upside down
  gl_FragColor = vec4(s.rgb * uDim, 1.); gl_FragDepthEXT = .99999; }`;

// ---------- material helpers ----------
const UNI = ['world', 'viewProjection', 'uCam', 'uFwd', 'uTime'];
const AIR = [
  'uR',
  'uCamH',
  'uHR',
  'uHM',
  'uG',
  'uTop',
  'uE',
  'uHas',
  'uUp',
  'uSun',
  'uRay',
  'uMie',
  'uExt',
  'uAmb',
  'uUnder',
  'uLit',
  'uEcA',
  'uEcB',
  'uEs',
  'uCloud',
  'uCloudTint',
  'uCloudTurn',
  'uStormA',
  'uStormB',
  'uTab',
  'uHz',
  'uBend',
  'uWx',
  'uFog',
  'uFogH',
  'uDrift',
  'uFlash',
  'uMoon',
  'uOz',
  'uCity',
  'uVol',
];
const VOL = ['uShX', 'uShY', 'uShP', 'uShQ'];
export const live = new Set<ShaderMaterial>(); // every material that needs the camera uniforms
export function shader(
  scene: Scene,
  name: string,
  uniforms: string[] = [],
  samplers: string[] = [],
  o: ShaderOptions = {},
) {
  const m = new ShaderMaterial(
    name,
    scene,
    { vertex: name, fragment: name },
    {
      attributes: o.attributes ?? ['position'],
      uniforms: [...UNI, ...uniforms],
      samplers,
      defines: o.defines ?? [],
      needAlphaBlending: !!o.blend,
    },
  );
  if (o.blend) {
    m.alphaMode = { add: Constants.ALPHA_ONEONE, pre: Constants.ALPHA_PREMULTIPLIED, mix: Constants.ALPHA_COMBINE }[
      o.blend
    ];
    m.disableDepthWrite = true;
  }
  m.transparencyMode = o.blend ? Material.MATERIAL_ALPHABLEND : Material.MATERIAL_OPAQUE;
  m.backFaceCulling = false;
  live.add(m);
  quickReady(m, scene);
  return m;
}
// The long shaders. Each takes seconds to build on Windows, on threads of the graphics process; many at once can stop the graphics card.
const LONG = new Set(['terrain', 'city', 'airsky', 'giant', 'sun', 'nearsea', 'nearsand', 'cloudmarch']),
  AT_ONCE = 2;
/** May one more long shader be started now? Those that wait ask again with every picture. */
const roomToBuild = (engine: object) =>
  !compiling(engine) ||
  Object.values(engine._compiledEffects).filter(
    (e) =>
      LONG.has(typeof e.name === 'string' ? e.name : (e.name.fragment ?? '')) &&
      !e.isReady() &&
      !e.getCompilationError(),
  ).length < AT_ONCE;
/** The library builds the full list of shader settings again for every object in every frame. Here that happens only when a setting, the fog or a picture has changed. */
function quickReady(m: ShaderMaterial, scene: Scene) {
  const full = m.isReady,
    inner: object = m;
  let frame = -1,
    key = '',
    count = 0,
    asked = -1, // the state of the settings whose shader was last started
    fine = false;
  m.isReady = function (mesh, inst, sub) {
    const f = scene.getFrameId();
    if (f !== frame) {
      frame = f;
      const k = m.options.defines.join() + (scene.fogEnabled ? scene.fogMode : 0);
      if (k !== key) {
        key = k;
        count++;
      }
      fine = true;
      if (textured(inner))
        for (const n in inner._textures)
          if (!inner._textures[n].isReady()) {
            fine = false;
            break;
          }
    }
    const w = fine && sub?._drawWrapper;
    if (w && w.sure === count && w.effect && w._wasPreviouslyReady && w._wasPreviouslyUsingInstances === !!inst)
      return true;
    if (LONG.has(m.name) && asked !== count && !roomToBuild(scene.getEngine())) return false;
    const ok = full.call(this, mesh, inst, sub);
    if (sub?.effect || m.getEffect()) asked = count;
    if (ok && sub?._drawWrapper) sub._drawWrapper.sure = count;
    return ok;
  };
}
const cache: Cache = { pictures: {} };
// Pictures of planets arrive only when you get close enough to see them, small ones first. Until then a planet has its average colour.
const HUE: Record<string, number[]> = {
    mercury: [142, 134, 128],
    venus: [190, 150, 90],
    venus_clouds: [222, 200, 160],
    earth: [60, 78, 96],
    earth_night: [6, 6, 12],
    earth_clouds: [0, 0, 0],
    moon: [128, 126, 122],
    mars: [176, 112, 76],
    jupiter: [186, 164, 142],
    saturn: [214, 194, 152],
    uranus: [160, 212, 220],
    neptune: [72, 104, 200],
  },
  maps: Record<string, Picture> = {};
// These have one size only.
const ONE: Record<string, Triple> = {
  callisto: [147, 134, 122],
  charon: [133, 129, 123],
  deimos: [140, 129, 116],
  enceladus: [214, 217, 219],
  europa: [184, 175, 157],
  ganymede: [166, 157, 143],
  iapetus: [127, 116, 103],
  io: [170, 144, 83],
  miranda: [125, 125, 125],
  oberon: [121, 113, 109],
  phobos: [120, 110, 100],
  pluto: [123, 100, 93],
  rhea: [189, 187, 181],
  titania: [162, 153, 146],
  triton: [116, 104, 94],
};
Object.assign(HUE, ONE);
const heavy: ShaderMaterial[] = [];
const simple = (m: ShaderMaterial) => m.options.defines.some((d) => d.startsWith('LITE'));
let turnNo = 0;
/** Simple or full shaders. One material after the other, each only when the last is built: on Windows building a long shader is slow, and all at once can stop the graphics card. */
export const setLite = (on: boolean) => {
  const me = ++turnNo,
    l = heavy.filter((m) => simple(m) !== on);
  if (!l.length) return;
  const engine: object = l[0].getScene().getEngine(),
    built = () =>
      compiling(engine) && Object.values(engine._compiledEffects).every((e) => e.isReady() || e.getCompilationError());
  const next = () => {
    if (me !== turnNo || !l.length) return;
    l.shift()?.setDefine('LITE', on);
    let n = 0;
    const wait = () => {
      if (me !== turnNo) return;
      if (built() || ++n > 300) next();
      else setTimeout(wait, 100);
    };
    setTimeout(wait, 100);
  };
  next();
};
function lazyMap(m: ShaderMaterial, uniform: string, name: string | undefined, scene: Scene) {
  if (!name) {
    m.setTexture(uniform, tex(scene));
    return;
  }
  maps[name] ??= {
    users: [],
    level: 0,
    t: null,
    hue: RawTexture.CreateRGBATexture(new Uint8Array([...HUE[name], 255]), 1, 1, scene, false),
  };
  const q = maps[name];
  q.users.push([m, uniform]);
  m.setTexture(uniform, q.t ?? q.hue);
}
/** Level 0 frees a picture, 1 is the small one, 2 the full one. */
export function wantMap(scene: Scene, name: string, level: number) {
  const q = maps[name];
  if (!q || q.busy || performance.now() < (q.retry ?? 0)) return;
  const give = (t: Texture | null) => {
    const old = q.t;
    q.t = t;
    for (const [m, u] of q.users) m.setTexture(u, t ?? q.hue);
    old?.dispose();
  };
  if (!level) {
    if (q.level) {
      q.level = 0;
      give(null);
    }
    return;
  }
  const one = name in ONE,
    next = one ? 2 : q.level ? level : 1;
  if (next <= q.level) return;
  q.busy = true;
  const t = new Texture(
    `/tex/${next > 1 && !one ? '' : 's/'}${name}.jpg`,
    scene,
    false,
    true,
    Texture.TRILINEAR_SAMPLINGMODE,
    () => {
      q.busy = false;
      q.level = next;
      give(t);
    },
    () => {
      q.busy = false;
      q.retry = performance.now() + 8000;
      t.dispose();
    },
  );
  t.anisotropicFilteringLevel = 8;
  t.wrapV = Texture.CLAMP_ADDRESSMODE;
}
/** Puts a picture that was made while playing in the place of one from a file. */
export function giveMap(name: string, t: Texture | null) {
  const q = maps[name],
    old = q.t;
  q.t = t;
  for (const [m, u] of q.users) m.setTexture(u, t ?? q.hue);
  old?.dispose();
}
export function tex(scene: Scene, name?: string) {
  if (!name) {
    cache.none ??= RawTexture.CreateRGBATexture(new Uint8Array([0, 0, 0, 255]), 1, 1, scene, false);
    return cache.none;
  }
  if (cache.pictures[name]) return cache.pictures[name];
  const t = new Texture(`/tex/${name}.jpg`, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
  t.anisotropicFilteringLevel = 8;
  t.wrapV = Texture.CLAMP_ADDRESSMODE;
  cache.pictures[name] = t;
  return t;
}
/** Tiling noise: height in R, slope in GB. */
function noiseTexture(scene: Scene) {
  if (cache.noise) return cache.noise;
  const N = 256,
    h = new Float32Array(N * N);
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return ((seed >>> 8) & 0xffff) / 65535;
  };
  for (let f = 4, a = 0.5; f <= 128; f *= 2, a *= 0.62) {
    const g = Float32Array.from({ length: f * f }, rnd);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const u = (x / N) * f,
          v = (y / N) * f,
          i = u | 0,
          j = v | 0;
        let p = u - i,
          q = v - j;
        p = p * p * (3 - 2 * p);
        q = q * q * (3 - 2 * q);
        const i2 = (i + 1) % f,
          j2 = (j + 1) % f;
        h[y * N + x] +=
          a *
          ((g[j * f + i] * (1 - p) + g[j * f + i2] * p) * (1 - q) + (g[j2 * f + i] * (1 - p) + g[j2 * f + i2] * p) * q);
      }
  }
  let lo = 9,
    hi = -9;
  for (const q of h) {
    lo = Math.min(lo, q);
    hi = Math.max(hi, q);
  }
  cache.heights = h.map((q) => (q - lo) / (hi - lo));
  const d = new Uint8Array(N * N * 4),
    H = (x: number, y: number) => (h[((y + N) % N) * N + ((x + N) % N)] - lo) / (hi - lo),
    c = (q: number) => Math.max(0, Math.min(255, q * 255));
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      d.set(
        [c(H(x, y)), c(0.5 - (H(x + 1, y) - H(x - 1, y)) * 3), c(0.5 - (H(x, y + 1) - H(x, y - 1)) * 3), 255],
        (y * N + x) * 4,
      );
  const t = RawTexture.CreateRGBATexture(d, N, N, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  cache.noise = t;
  return t;
}
export async function ringTexture(scene: Scene) {
  const d = new Uint8Array(await (await fetch('/tex/saturn_ring.bin')).arrayBuffer());
  const t = RawTexture.CreateRGBATexture(d, 2048, 1, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  cache.ring = t;
  return t;
}
/** The materials that show the weather of the Earth. */
export const earthAir: ShaderMaterial[] = [];
function airConst(m: ShaderMaterial, scene: Scene, def: BodyDef) {
  const none = { x: 0, y: 0, z: 0, w: 0 };
  m.setVector4('uWx', { ...none, x: -1 });
  m.setVector4('uFog', none);
  m.setVector4('uDrift', none);
  m.setFloat('uFlash', 0);
  m.setVector4('uMoon', none);
  m.setVector4('uCity', none);
  m.setVector3('uLit', vector(starRGB));
  m.setFloat('uTab', 0);
  m.setFloat('uHz', 1);
  m.setVector2('uCloudTurn', new Vector2(1, 0));
  m.setVector4('uStormA', none);
  m.setVector4('uStormB', none);
  m.setVector2('uBend', new Vector2(def.bend?.N ?? 0, def.bend?.F ?? 1));
  m.setTexture('uAirTab', tex(scene));
  if (def.atmo) airTables(m, scene, { name: def.name, atmo: def.atmo }, (def.shape?.[0] ?? def.R) / 1000);
  for (const q of ['uEcA', 'uEcB', 'uEs']) m.setVector4(q, none);
  m.setFloat('uOz', def.name === 'Earth' ? 1 : 0);
  if (def.name === 'Earth') earthAir.push(m);
  const a = def.atmo,
    z: Triple = [0, 0, 0],
    c = def.clouds;
  m.setFloat('uR', def.R / 1000);
  m.setFloat('uHas', a ? 1 : 0);
  m.setFloat('uHR', a?.HR ?? 8);
  m.setFloat('uHM', a?.HM ?? 2);
  m.setFloat('uG', a?.g ?? 0.7);
  m.setFloat('uTop', a?.top ?? 1);
  m.setFloat('uE', 9);
  m.setVector3('uRay', vector(a?.ray ?? z));
  m.setVector3('uMie', vector(a?.mie ?? z));
  m.setVector3('uExt', vector(a?.ext ?? z));
  m.setVector3('uAmb', vector(a?.amb ?? [0.014, 0.014, 0.016]));
  m.setVector3('uUnder', vector(a?.under ?? [1, 1, 1]));
  m.setVector4('uCloud', { x: c?.alt ?? -1, y: c?.cover ?? 0, z: 0, w: 0 });
  m.setVector3('uCloudTint', vector(c?.tint ?? [1, 1, 1]));
  lazyMap(m, 'uCloudMap', c?.map, scene);
  if (['terrain', 'city', 'airsky', 'aurora'].includes(m.name)) {
    heavy.push(m);
    if (Q.lite) m.setDefine('LITE', true); // from the start, or the full shader is built first and thrown away
  }
}
export function setAir(m: ShaderMaterial, body: { light?: Vector3; sun: Vector3 }, up: Vector3, h: number) {
  m.setFloat('uCamH', h / 1000);
  m.setVector3('uUp', up);
  m.setVector3('uSun', body.light ?? body.sun);
}
/** `far` tiles skip per-pixel depth so the GPU can reject hidden pixels before shading them. */
export function auroraMaterial(scene: Scene, def: BodyDef) {
  const m = shader(scene, 'aurora', [...AIR, 'uMag', 'uK'], ['uCloudMap', 'uOval', 'uNoise', 'uAirTab'], {
    blend: 'add',
  });
  airConst(m, scene, def);
  m.setFloat('uK', 1);
  m.setTexture('uNoise', noiseTexture(scene));
  return m;
}
export function terrainMaterial(scene: Scene, def: PlanetDef, far?: boolean | 'mid' | 'high' | 'holes') {
  const m = shader(
    scene,
    'terrain',
    [
      'uTurn',
      ...AIR,
      ...PUFF,
      ...VOL,
      'uCenter',
      'uRock',
      'uLiquidCol',
      'uLampP',
      'uLampD',
      'uLook',
      'uLiquid',
      'uLamp',
      'uNightOn',
      'uEarth',
      'uShadowM',
      'uShadowOn',
      'uI0',
      'uI1',
      'uI2',
      'uI3',
      'uI4',
      'uJ0',
      'uJ1',
      'uK',
      'uHoleP',
      'uW0',
      'uW1',
      'uW2',
      'uW3',
      'uWA',
      'uTide',
      'uFoam',
      'uIceOn',
      'uFlow',
      'uFloe',
      'uNear',
      'uRipA',
      'uRipB',
      'uRipS',
      'uRipCount',
      'uRipE',
      'uRipN',
      'uDW',
      'uDSteep',
      'uRain',
      'uWaterK',
      'uWaterDeep',
    ],
    [
      'uAirTab',
      'uIce',
      'uT0',
      'uT1',
      'uHoles',
      'uCloudMap',
      'uMap',
      'uNight',
      'uNoise',
      'uShadow',
      'uS0',
      'uS1',
      'uS2',
      'uS3',
      'uS4',
      ...(def.name === 'Earth' ? ['uVolSh'] : []),
    ],
    {
      attributes: ['position', 'normal', 'color', 'dp', 'hz0', 'hz1'],
      defines: [
        ...(far ? ['#define FARTILE'] : []),
        ...(far === 'high'
          ? ['#define HIGH']
          : far === 'mid'
            ? ['#define MID']
            : !far || far === 'holes'
              ? ['#define HOLES']
              : []),
        ...(def.name === 'Earth' ? ['#define EARTH', '#define PUFFS'] : []),
      ],
    },
  );
  if (def.name === 'Earth') {
    for (const q of ['uW0', 'uW1', 'uW2', 'uW3', 'uWA', 'uTide']) m.setVector4(q, { x: 0, y: 0, z: 0, w: 0 });
    m.setFloat('uFoam', 0);
    m.setVector4('uNear', { x: 0, y: 0, z: 0, w: 0 });
    m.setFloat('uIceOn', 0);
    m.setFloat('uRipCount', 0);
    m.setFloat('uDSteep', 0);
    m.setFloat('uRain', 0);
    m.setVector3('uFlow', Vector3.Zero());
    m.setVector2('uFloe', { x: 0, y: 0 });
    m.setTexture('uIce', tex(scene));
    m.setTexture('uHoles', tex(scene));
    m.setVector3('uHoleP', Vector3.Zero());
    m.setVector4('uK', { x: 0, y: 0, z: 0, w: 0 });
    for (let i = 0; i < 2; i++) {
      m.setTexture('uT' + i, tex(scene));
      m.setVector4('uJ' + i, { x: 0, y: 0, z: 1, w: 0 });
    }
  }
  if (def.name === 'Earth') puffs(m, scene);
  if (def.name === 'Earth')
    for (let i = 0; i < 5; i++) {
      m.setTexture('uS' + i, tex(scene));
      m.setVector4('uI' + i, { x: 1, y: 0, z: 0, w: 0 });
    }
  airConst(m, scene, def);
  const r = Color3.FromHexString(def.rock);
  m.setVector4('uLook', { x: def.map ? 1 : 0, y: def.sat, z: def.gain, w: 0 });
  m.setVector3('uRock', new Vector3(r.r, r.g, r.b));
  m.setVector3('uLiquidCol', vector(def.liquidColor ?? [0, 0.1, 0.2]));
  m.setFloat('uLiquid', def.liquid ?? 0);
  m.setFloat('uNightOn', def.night ? 1 : 0);
  m.setFloat('uEarth', def.name === 'Earth' ? 1 : 0);
  m.setFloat('uLamp', 0);
  m.setFloat('uShadowOn', 0);
  m.setMatrix('uShadowM', Matrix.Identity());
  m.setVector3('uLampP', Vector3.Zero());
  m.setVector3('uLampD', Vector3.Up());
  lazyMap(m, 'uMap', def.map, scene);
  lazyMap(m, 'uNight', def.night, scene);
  m.setTexture('uNoise', noiseTexture(scene));
  m.setTexture('uShadow', tex(scene));
  return m;
}
/** The materials of the sea near you (nearSea.js): lit, clouded and hazed as the ground is. */
export function seaMaterials(scene: Scene, def: BodyDef) {
  const make = (name: string, attributes: string[], o: ShaderOptions = {}) => {
    const m = shader(
      scene,
      name,
      [
        ...AIR,
        ...PUFF,
        ...VOL,
        'uCenter',
        'uLiquidCol',
        'uAx',
        'uAy',
        'uAz',
        'uAt',
        'uMid',
        'uR0',
        'uCurve',
        'uFoam2',
        'uPat',
        'uGroundBox',
        'uSurfBox',
        'uSurfTime',
        'uOwA',
        'uOwB',
        'uOwRef',
        'uOwDir',
        'uOwGamma',
        'uOwGrid',
        'uBrkA',
        'uBrkB',
        'uBrkC',
        'uBrkN',
        'uI0',
        'uI1',
        'uI2',
        'uI3',
        'uI4',
        'uRipA',
        'uRipB',
        'uRipS',
        'uRipCount',
        'uRipE',
        'uRipN',
        'uDW',
        'uDSteep',
        'uRain',
        'uWaterK',
        'uWaterDeep',
        'uSee',
      ],
      [
        'uAirTab',
        'uCloudMap',
        'uNoise',
        'uVolSh',
        'uMap',
        'uS0',
        'uS1',
        'uS2',
        'uS3',
        'uS4',
        'uGround',
        'uSurfState',
        'uSurfFoam',
        'uOwBedA',
        'uOwBedB',
      ],
      { attributes, defines: ['#define EARTH', '#define PUFFS'], ...o },
    );
    puffs(m, scene);
    airConst(m, scene, def);
    lazyMap(m, 'uMap', def.map, scene);
    m.setVector3('uLiquidCol', vector(def.liquidColor ?? [0, 0.1, 0.2]));
    for (let i = 0; i < 5; i++) {
      m.setTexture('uS' + i, tex(scene));
      m.setVector4('uI' + i, { x: 1, y: 0, z: 0, w: 0 });
    }
    m.setFloat('uRipCount', 0);
    m.setFloat('uDSteep', 0);
    m.setFloat('uRain', 0);
    m.setFloat('uSee', 0);
    return m;
  };
  // The water lets the floor be seen, so it is drawn after all solid things. It still hides what lies behind it from the layers drawn later.
  const water = make('nearsea', ['position', 'gap'], { blend: 'pre' });
  water.disableDepthWrite = false;
  water.forceDepthWrite = true;
  return { water, sand: make('nearsand', ['position'], { blend: 'mix' }) };
}
export function cityMaterial(scene: Scene, def: BodyDef, far?: boolean) {
  const m = shader(
    scene,
    'city',
    [...AIR, ...PUFF, ...VOL, 'uCenter', 'uLampP', 'uLampD', 'uLamp', 'uShadowM', 'uShadowOn'],
    ['uCloudMap', 'uShadow', 'uNoise', 'uAirTab', 'uVolSh'],
    {
      attributes: ['position', 'normal', 'color', 'uv'],
      defines: ['#define PUFFS', ...(far ? ['#define FARTILE'] : [])],
    },
  );
  airConst(m, scene, def);
  puffs(m, scene);
  m.backFaceCulling = true;
  m.setFloat('uLamp', 0);
  m.setFloat('uShadowOn', 0);
  m.setMatrix('uShadowM', Matrix.Identity());
  m.setVector3('uLampP', Vector3.Zero());
  m.setVector3('uLampD', Vector3.Up());
  m.setTexture('uShadow', tex(scene));
  return m;
}
export function skyMaterial(scene: Scene, def: BodyDef) {
  const earth = def.name === 'Earth',
    m = shader(scene, 'airsky', ['uTurn', ...AIR, ...PUFF], ['uCloudMap', 'uNoise', 'uAirTab'], {
      blend: 'pre',
      defines: earth ? ['#define CLOUDS3D', '#define PUFFS'] : [],
    });
  airConst(m, scene, def);
  if (earth) puffs(m, scene);
  return m;
}
/** The materials that show these clouds, and the cloud pattern for the processor: where is a cloud, and how high must the limit be to cover a part of the sky. */
export const earthSky: ShaderMaterial[] = [],
  PUFF = ['uSkyO', 'uSkyK', 'uSkyE', 'uSkyN'];
function puffs(m: ShaderMaterial, scene: Scene) {
  m.setTexture('uNoise', noiseTexture(scene));
  m.setVector4('uSkyO', { x: 0, y: 0, z: 2, w: 1 });
  m.setVector4('uSkyK', { x: 1, y: 1, z: 1, w: 0 });
  m.setVector3('uSkyE', Vector3.Right());
  m.setVector3('uSkyN', Vector3.Up());
  m.setTexture('uVolSh', tex(scene));
  earthSky.push(m);
}
const at = (x: number, y: number) => {
  const N = 256,
    h = cache.heights;
  if (!h) return 0.5;
  x = (((x % 1) + 1) % 1) * N;
  y = (((y % 1) + 1) % 1) * N;
  const i = x | 0,
    j = y | 0,
    a = x - i,
    b = y - j,
    q = (p: number, r: number) => h[(r % N) * N + (p % N)];
  return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
};
export const puffAt = (x: number, y: number) =>
  at(x / 96, y / 96) * 0.35 + at(x / 24, y / 24) * 0.45 + at(x / 4, y / 4) * 0.2;
let limits: Limits | undefined;
export function cloudLimit(kind: keyof Limits, cover: number) {
  if (cover < 0.02 || !cache.heights) return 1;
  if (!limits) {
    const r = Math.random,
      mix = (w: number[]) =>
        Float32Array.from({ length: 6000 }, () => w.reduce((s, k) => s + at(r(), r()) * k, 0)).sort();
    limits = { low: mix([0.35, 0.45, 0.2]), mid: mix([0.5, 0.5]), high: mix([0.55, 0.45]) };
  }
  const q = limits[kind];
  return cover > 0.98 ? q[0] - 0.12 : q[Math.min(5999, ((1 - cover) * 6000) | 0)];
}
/** The three materials of the volumetric clouds (clouds.js): the march, the shadow map and the layer over the picture. */
export function cloudMaterials(scene: Scene, def: BodyDef) {
  const march = shader(
      scene,
      'cloudmarch',
      [
        ...AIR,
        'uLayer',
        'uOffA',
        'uOffD',
        'uOffW',
        'uRayF',
        'uRayR',
        'uRayU',
        'uPrevF',
        'uPrevR',
        'uPrevU',
        'uDelta',
        'uVolQ',
      ],
      ['uCloudMap', 'uAirTab', 'uBase3', 'uDet3', 'uHist', 'uHistD'],
    ),
    shadow = shader(
      scene,
      'cloudshadow',
      [...AIR, 'uLayer', 'uOffA', 'uOffD', 'uOffW', 'uShO', 'uShU', 'uShV'],
      ['uCloudMap', 'uAirTab', 'uBase3', 'uDet3'],
    );
  for (const m of [march, shadow]) {
    airConst(m, scene, def);
    m.disableDepthWrite = true;
  }
  const comp = shader(scene, 'cloudcomp', ['uRes', 'uRayF', 'uRayR', 'uRayU'], ['uVolC', 'uVolD'], { blend: 'pre' });
  return { march, shadow, comp };
}
Effect.ShadersStore.cloudmarchVertexShader =
  Effect.ShadersStore.cloudshadowVertexShader =
  Effect.ShadersStore.cloudcompVertexShader =
    QUAD_VERT;
Effect.ShadersStore.cloudmarchFragmentShader =
  '#extension GL_EXT_draw_buffers : require\n' + HEAD + ATMO + CLOUD_DENSITY_GLSL + CLOUD_MARCH_MAIN;
Effect.ShadersStore.cloudshadowFragmentShader = HEAD + ATMO + CLOUD_DENSITY_GLSL + CLOUD_SHADOW_MAIN;
Effect.ShadersStore.cloudcompFragmentShader = HEAD + cloudCompositeMain(F(LOGC / 2));

export function giantMaterial(scene: Scene, def: BodyDef) {
  const m = shader(
    scene,
    'giant',
    [
      'uTurn',
      ...AIR,
      'uDeep',
      'uRingN',
      'uRing',
      'uDepthKm',
      'uFlat',
      'uSunT',
      'uPhA',
      'uPhB',
      'uPole',
      'uSpot',
      'uSpotK',
      'uWhite',
      'uWhiteT',
    ],
    ['uCloudMap', 'uMap', 'uRingTex', 'uAirTab', 'uJet'],
    { blend: 'pre' },
  );
  m.disableDepthWrite = false;
  m.forceDepthWrite = true;
  airConst(m, scene, def);
  const jet = RawTexture.CreateRGBATexture(
    driftPicture(def.name),
    1,
    256,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  jet.wrapU = jet.wrapV = Texture.CLAMP_ADDRESSMODE;
  m.setTexture('uJet', jet); // the winds by latitude
  m.setVector3('uDeep', vector(def.deep ?? [0, 0, 0]));
  lazyMap(m, 'uMap', def.map, scene);
  m.setTexture('uRingTex', cache.ring as RawTexture);
  m.setFloat('uDepthKm', 260);
  m.setFloat('uR', (def.shape?.[0] ?? def.R) / 1000);
  m.setFloat('uFlat', def.shape ? def.shape[0] / def.shape[1] : 1);
  m.setVector3('uSunT', Vector3.Up());
  m.setVector2('uRing', new Vector2(def.ring ? def.ring.inner / 1000 : 0, def.ring ? def.ring.outer / 1000 : 0));
  return m;
}
