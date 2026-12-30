// GLSL of the volumetric clouds. No imports: shaders.js joins these with the air it already has.
// Positions are in km counted from the camera, in the axes of the Earth.

/** The shadow map of the clouds as a receiver sees it. uShX, uShY: the two axes of the map. uShP: up at the camera, and its height above the base of the layer.
 * uShQ: 1 / thickness, the light left outside the map, how strong the shadows are now (0: none). */
export const CLOUD_SHADE_GLSL = `
uniform sampler2D uVolSh; uniform vec4 uShX, uShY, uShP, uShQ;
float volShade(vec3 rel){
  if (uShQ.z <= 0.) return 1.;
  vec2 uv = vec2(dot(rel, uShX.xyz) + uShX.w, dot(rel, uShY.xyz) + uShY.w); float edge = smoothstep(.4, .5, max(abs(uv.x - .5), abs(uv.y - .5)));
  float t = mix(texture2DLodEXT(uVolSh, uv, 0.).r, uShQ.y, edge), above = clamp((dot(rel, uShP.xyz) + uShP.w) * uShQ.x, 0., 1.);
  return 1. - uShQ.z * (1. - t) * (1. - above);
}
`;

// uLayer = base (km), thickness, cover by the live weather, 1 when the weather is known. uOff* = where the camera is inside each noise tile.
export const CLOUD_DENSITY_GLSL = `
uniform highp sampler3D uBase3, uDet3; uniform vec4 uLayer; uniform vec3 uOffA, uOffD, uOffW;
float coverAt(vec3 rel){
  vec3 d = normalize(uUp * (uR + uCamH) + rel); float map = smoothstep(.12, .85, texture2DLodEXT(uCloudMap, lonlat(d), 0.).r);
  if (uLayer.w < .5) return map;
  float c = uLayer.z, w = textureLod(uBase3, rel / 61. + uOffW, 1.).r; c = clamp(c + (w - .5) * min(c, 1. - c) * 1.6, 0., 1.); // the live number, uneven as a real sky
  return mix(c, map, smoothstep(30., 90., length(rel)));
}
// 0..1 at a place; z = height inside the layer, 0..1.
float density(vec3 rel, float z, float lod, bool fine){
  if (z <= 0. || z >= 1.) return 0.; float c = coverAt(rel); if (c < .02) return 0.;
  float lim = 1. - c * .72 - .28 * c * c * c, n = textureLod(uBase3, rel / 7.5 + uOffA, lod).r;
  float d = (n - lim - .5 * z * z - .3 * (1. - smoothstep(0., .1, z)) - .6 * smoothstep(.6, 1., z)) * 4.; // rounded at the top, never cut off by the end of the layer

  if (d <= -.1) return 0.;
  if (fine) { float e = textureLod(uDet3, rel / 1.1 + uOffD, lod).r; d -= mix(1. - e, e, clamp(z * 4., 0., 1.)) * .9 * clamp(1. - d * .6, 0., 1.); }
  return clamp(d, 0., 1.);
}
#define SIGMA 32.
`;

export const QUAD_VERT = `precision highp float; attribute vec3 position; varying vec2 vUv; varying vec3 vW; varying float vFD;
void main(){ vUv = position.xy * .5 + .5; vW = vec3(0.); vFD = 1.; gl_Position = vec4(position.xy, 0., 1.); }`;

// Light, transmittance and mean distance of the clouds in every direction, at reduced size, smoothed over the last pictures.
export const CLOUD_MARCH_MAIN = `
varying vec2 vUv; uniform vec3 uRayF, uRayR, uRayU, uPrevF, uPrevR, uPrevU, uDelta; uniform vec4 uVolQ; uniform sampler2D uHist, uHistD;
layout(location = 0) out highp vec4 glFragData[2];
float hg(float nu, float g){ return (1. - g*g) / pow(1. + g*g - 2.*g*nu, 1.5); }
void main(){
  vec3 rd = normalize(uRayF + uRayR * (vUv.x * 2. - 1.) + uRayU * (vUv.y * 2. - 1.));
  float mu = dot(uUp, rd), base = uLayer.x, thick = uLayer.y, top = base + thick, t0 = -1., t1 = -1.;
  if (uCamH < base) { if (enterT(0., mu) < 0. || uCamH < -.02) { t0 = exitT(base, mu); t1 = exitT(top, mu); } }
  else if (uCamH <= top) { t0 = 0.; float e = enterT(base, mu); t1 = e > 0. ? e : exitT(top, mu); }
  else { t0 = enterT(top, mu); if (t0 >= 0.) { float e = enterT(base, mu); t1 = e > 0. ? e : exitT(top, mu); } }
  float T = 1., sumT = 0., sumW = 0.; vec3 L = vec3(0.);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uVolQ.z * 5.588238, vec2(.06711056, .00583715))));
  if (t0 >= 0. && t1 > t0 && t0 < 120.) {
    t1 = min(t1, t0 + 28.);
    vec3 mid = uUp * (uR + uCamH) + rd * t0, d = normalize(mid); float ms = dot(d, uSun), nu = dot(rd, uSun), full = uCloud.z;
    vec3 ec = ecl(mid), sun = sunT(base + thick * .6, ms) * ec * sqrt(uE / 9.) * (1. - full * .7 * smoothstep(.25, .05, ms));
    vec3 amb = uLit * uAmb * (ec * .97 + .03) * smoothstep(-.16, .3, ms) + uMoon.w * vec3(.55, .68, 1.) * .5 + vec3(.0012, .0014, .002) + uCity.w * vec3(1., .76, .52) * 1.6 * exp(-t0 / 22.); if (uCamH < base) { sun *= 1. - .6 * full; amb *= 1. + .35 * full; } // below a closed sky the light comes from everywhere
    // Light scatters mostly forwards in cloud drops: thin edges against the Sun shine.
    float phase = mix(min(3.6, .5 + .55 * mix(hg(nu, -.2), hg(nu, .72), .38)), 1., full * .85); // under a closed sky there is no bright rim
    float fine = min(thick / 28., (t1 - t0) / 6.), least = min(.025, fine), t = t0, sunUp = dot(d, uSun); bool big = true; int empty = 0;
    t += jit * clamp(max(t0 * .012, fine), least, .7);
    int most = int(uVolQ.x), tries = most * 2, used = 0;
    for (int i = 0; i < 256; i++) {
      if (i >= tries || used >= most || t >= t1 || T < .02) break;
      float dt = clamp(max(t * .012, fine), least, .7), lod = clamp(log2(max(t, .1) * .03), 0., 4.);
      vec3 rel = rd * t; float z = (hAt(t, mu) - base) / thick;
      if (big) { if (density(rel, z, lod, false) <= 0.) { t += dt * 2.5; continue; } big = false; empty = 0; t = max(t0, t - dt * 1.8); continue; }
      float den = density(rel, z, lod, true);
      if (den <= 0.) { t += dt; if (++empty > 4) big = true; continue; }
      empty = 0; used++;
      float od = 0., s = 0., ds = .045;
      for (int k = 0; k < 8; k++) { if (k >= int(uVolQ.y)) break; s += ds * .5; od += density(rel + uSun * s, z + s * sunUp / thick, lod + float(k) * .4, k < 2) * ds * SIGMA; s += ds * .5; ds *= 1.75; }
      float lit = max(exp(-od), .4 * exp(-od * .18)), a = 1. - exp(-den * min(dt, t1 - t + dt * jit) * SIGMA);
      vec3 c = sun * lit * mix(.62, phase, exp(-od * .35)) + amb * (.5 + .75 * clamp(z, 0., 1.));
      L += T * a * c; sumT += T * a * t; sumW += T * a; T *= 1. - a; t += dt;
    }
    if (T < .02) T = 0.;
  }
  float tm = sumW > 0. ? sumT / sumW : 300.;
  if (sumW > 0.) {
    float A = 1. - T; L = mix(L, vec3(dot(L, vec3(.3333))), uCloud.z * .7) * mix(1., .34, uFog.w) + A * uFlash * vec3(.5, .55, .7);
    vec3 Ta, La = march(rd, 0., tm, 5, Ta); L = L * Ta + La * A; // the air in front of the cloud
    if (uWx.z > 0.) L = mix(uFog.rgb * A, L, fogT(mu, tm));
    float keep = uVol.x * (1. - smoothstep(60., 120., tm)); L *= keep; T = 1. - A * keep;
  }
  vec4 now = vec4(L, T);
  if (uVolQ.w < 1.) {
    vec3 p = rd * min(tm, 40.) + uDelta; float z = dot(p, uPrevF);
    if (z > 0.) {
      vec2 q = vec2(dot(p, uPrevR) / dot(uPrevR, uPrevR), dot(p, uPrevU) / dot(uPrevU, uPrevU)) / z * .5 + .5;
      if (q.x > 0. && q.y > 0. && q.x < 1. && q.y < 1.) {
        vec4 old = texture2D(uHist, q); float od = texture2D(uHistD, q).r, w = uVolQ.w;
        w = max(w, smoothstep(.15, .6, abs(old.a - T))); // something else is there now
        bool here = now.a < .996; now = mix(old, now, w); tm = !here ? (now.a < .996 ? od : 300.) : od > 299. ? tm : mix(od, tm, max(w, .3)); // the distance of empty sky must not be mixed in
      }
    }
  }
  glFragData[0] = now; glFragData[1] = vec4(tm, 0., 0., 1.);
}`;

// Seen from the Sun: how much light gets through the layer along every line of the map.
export const CLOUD_SHADOW_MAIN = `
varying vec2 vUv; uniform vec3 uShO, uShU, uShV;
void main(){
  vec3 rel = uShO + uShU * (vUv.x - .5) + uShV * (vUv.y - .5), P = uUp * (uR + uCamH) + rel;
  float l = length(P), b = dot(P, uSun), base = uLayer.x, thick = uLayer.y, T = 1.;
  float r0 = uR + base, r1 = r0 + thick, q1 = b*b - (l - r1) * (l + r1);
  if (q1 > 0.) {
    float q0 = b*b - (l - r0) * (l + r0), s1 = -b + sqrt(q1), s0 = q0 > 0. ? -b + sqrt(q0) : s1 - 10.;
    s0 = max(s0, s1 - 9.); float ds = (s1 - s0) / 16., od = 0.;
    for (int i = 0; i < 16; i++) { float s = s0 + ds * (float(i) + .5); od += density(rel + uSun * s, (length(P + uSun * s) - r0) / thick, 1., false) * ds * SIGMA * .6; }
    T = max(exp(-od), .1 * exp(-od * .08));
  }
  gl_FragColor = vec4(T, T, T, 1.);
}`;

// Lays the clouds over the picture. The depth of each pixel is that of the cloud, so whatever is nearer stays in front.
export const cloudCompositeMain = (logc: string | number) => `
uniform sampler2D uVolC, uVolD; uniform vec2 uRes; uniform vec3 uRayF, uRayR, uRayU;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; vec4 c = texture2D(uVolC, uv); float a = 1. - c.a; if (a < .004) discard;
  vec3 rd = normalize(uRayF + uRayR * (uv.x * 2. - 1.) + uRayU * (uv.y * 2. - 1.));
  // The nearest of the four points around: at an edge the others are empty sky, far behind the ground, and would cut the cloud into squares.
  ivec2 last = textureSize(uVolD, 0) - 1, p = ivec2(floor(uv * vec2(last + 1) - .5)); float far = 300.; for (int i = 0; i < 4; i++) far = min(far, texelFetch(uVolD, clamp(p + ivec2(i & 1, i >> 1), ivec2(0), last), 0).r);
  gl_FragDepthEXT = log2(1. + max(.1, far * 1000. * dot(rd, uRayF))) * ${logc};
  gl_FragColor = vec4(c.rgb + dith() * a * .5, a);
}`;
