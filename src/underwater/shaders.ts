// GLSL of the underwater passes (ES 1.0 style, Babylon turns it into WebGL2). Positions are in the local frame of the sea.
import { OCEAN_GLSL } from '../water/oceanWaves.ts';
import { WATER_DETAIL_GLSL } from '../water/water.ts';
import { FIELD_GLSL } from './field.ts';

export const FAR = 60000;
const HI = 'precision highp float; precision highp sampler2D;\n';

// ---------- the liquid: shared by everything ----------
export const MEDIUM = `
uniform vec3 uExt, uScat, uKd, uSunE, uSkyE, uL, uSunDir, uEye; uniform float uIor, uTime;
vec3 trans(float d){ return exp(-uExt * max(0., d)); }
// light that reaches a depth: the sun along its bent way, the sky spread over many ways
vec3 sunAt(float d){ return uSunE * exp(-uKd * max(0., d) / max(.3, uL.y)); }
vec3 skyAtDepth(float d){ return (uSkyE + uSunE * .12) * exp(-uKd * max(0., d) * 1.2); }
// What the water itself sends along a line of length t that starts at depth d and rises with cosine up: the light already scattered about.
vec3 glow(float d, float t, float up){
  vec3 a = uExt - uKd * up; a = mix(a, vec3(1e-3), step(abs(a), vec3(1e-3)));
  return uScat * (1.6 / 12.566) * (sunAt(d) * .45 + skyAtDepth(d)) * (1. - exp(-clamp(a * t, -8., 60.))) / a;
}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
// ---------- sun shadows along the refracted sun, and the caustic map ----------
export const LIGHTMAPS = `
uniform sampler2D uShadow, uCaustic; uniform vec3 uShX, uShY, uShC; uniform vec4 uShP; // half width, texel, -, -
uniform vec4 uCaP; // centre x, z, half width, strength
float shadowRaw(vec2 uv){ return texture2D(uShadow, uv).r; }
vec2 shadowUV(vec3 p){ vec3 q = p - uShC; return vec2(dot(q, uShX), dot(q, uShY)) / uShP.x * .5 + .5; }
float lit(vec2 uv, float z){ return step(z, shadowRaw(uv)); }
// Soft away from what throws it, sharp at the contact.
float shadowSoft(vec3 p, vec3 n, float turn){
  vec3 q = p + n * .035; vec2 uv = shadowUV(q); float z = dot(uShC - q, uL) - .03;
  if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return 1.;
  float m = 1. / (2. * uShP.x), sum = 0., cnt = 0.;
  for (int i = 0; i < 6; i++) { float a = turn + float(i) * 2.4, r = sqrt((float(i) + .5) / 6.) * .3; float b = shadowRaw(uv + vec2(cos(a), sin(a)) * r * m); if (b < z) { sum += b; cnt += 1.; } }
  if (cnt == 0.) return 1.;
  float w = clamp((z - sum / cnt) * .045, uShP.y * 1.2, .45), v = 0.;
  for (int i = 0; i < 12; i++) { float a = turn + float(i) * 2.399963, r = sqrt((float(i) + .5) / 12.) * w; v += lit(uv + vec2(cos(a), sin(a)) * r * m, z); }
  return v / 12.;
}
// The light gathered or thinned by the waves over p: 1 on the average. Looked up where its ray came in through the surface.
float causticAt(vec3 p){
  float d = -p.y; if (d <= 0.) return 1.;
  vec2 e = p.xz + uL.xz / uL.y * d, uv = (e - uCaP.xy) / (2. * uCaP.z) + .5; vec2 edge = smoothstep(vec2(.5), vec2(.42), abs(uv - .5));
  float see = edge.x * edge.y * uCaP.w; if (see <= 0.) return 1.;
  float px = .8 / 1024.; vec3 c = (texture2D(uCaustic, uv + vec2(px, px * .4)).rgb + texture2D(uCaustic, uv - vec2(px, px * .4)).rgb + texture2D(uCaustic, uv + vec2(-px * .4, px)).rgb + texture2D(uCaustic, uv - vec2(-px * .4, px)).rgb) * .25;
  float v = d < 2. ? mix(1., c.r, d / 2.) : d < 6. ? mix(c.r, c.g, (d - 2.) / 4.) : d < 14. ? mix(c.g, c.b, (d - 6.) / 8.) : mix(c.b, 1., clamp((d - 14.) / 14., 0., 1.));
  return mix(1., min(v, 2.3), see * .65);
}
`;
export const LIGHTMAP_UNIFORMS = ['uShX', 'uShY', 'uShC', 'uShP', 'uCaP'];
export const MEDIUM_UNIFORMS = ['uExt', 'uScat', 'uKd', 'uSunE', 'uSkyE', 'uL', 'uSunDir', 'uEye', 'uIor', 'uTime'];
const LAMPS = `
uniform vec3 uLampP, uLampD, uLampI;
// a lamp: falls off with distance and loses colour on its way there
vec3 lampAt(vec3 p, out vec3 to){ vec3 v = p - uLampP; float d = length(v); vec3 dir = v / max(d, 1e-3); to = -dir; return uLampI * smoothstep(.72, .96, dot(dir, uLampD)) / (1. + d * d * .35) * trans(d); }
`;
export const LAMP_UNIFORMS = ['uLampP', 'uLampD', 'uLampI'];

// ---------- everything solid: rock, coral, plants, fish. Defines: INSTANCES, FLEX, FISH, JELLY, REEF, SHADOW ----------
export const SOLID_VERT = `${HI}
attribute vec3 position, normal;
#ifdef REEF
attribute vec4 color; varying vec4 vC;
#else
attribute float flex, along;
#endif
#ifdef INSTANCES
attribute vec4 world0, world1, world2, world3, idata;
#endif
uniform mat4 viewProjection, world; uniform float uTime, uNear;
uniform vec3 uShX, uShY, uShC, uL; uniform vec4 uShP;
varying vec3 vP, vN, vO; varying vec4 vI; varying float vAlong, vZ;
${FIELD_GLSL}
void main(){
#ifdef INSTANCES
  mat4 M = mat4(world0, world1, world2, world3); vI = idata;
#else
  mat4 M = world; vI = vec4(0.);
#endif
  vec3 q = position, nq = normal;
#ifdef REEF
  vC = color; vAlong = 0.;
#else
  vAlong = along;
#endif
#ifdef FISH
  // a wave down the spine, growing to the tail, the tail bends into turns, fins flutter, the gill covers work
  float ph = vI.w, effort = vI.x, s = clamp(along, 0., 1.), A = (.012 + .11 * s * s) * (.25 + effort);
  q.z += A * sin(s * 5.6 - ph) + vI.y * s * s * .16 + flex * .05 * sin(ph * 1.7 + s * 9. + q.y * 8.);
  q.z *= 1. + .09 * exp(-pow((s - .26) * 16., 2.)) * sin(ph * .55);
  nq.x += A * 5.6 * cos(s * 5.6 - ph) * nq.z;
#endif
#ifdef JELLY
  float beat = sin(uTime * 2.2 + vI.w), bell = 1. - smoothstep(.15, .25, along);
  q.xz *= 1. + beat * .16 * bell; q.y *= 1. - beat * .1 * bell; q.xz *= 1. + .25 * sin(uTime * 2.2 + vI.w - along * 4.) * step(.25, along);
#endif
  vO = q;
  vec4 w = M * vec4(q, 1.);
#ifdef FLEX
  // soft things give way to the water, the far end later than the root, a stem keeps its length
  if (flex > 0.) {
    float size = length(M[0].xyz);
    vec3 push = currentAt(w.xyz, uTime - along * 1.1) * flex * size; push.y *= .35;
    float l = length(push), most = flex * size * .75 + 1e-4; push *= most / (most + l) * 1.6;
    push += vec3(sin(uTime * 2.3 + w.x * 7. + along * 6.), 0., cos(uTime * 1.9 + w.z * 7. + along * 5.)) * .025 * flex;
    w.xyz += push; w.y -= dot(push.xz, push.xz) / (2. * max(.25, w.y - M[3].y + .3));
  }
#endif
  vP = w.xyz; vN = mat3(M[0].xyz, M[1].xyz, M[2].xyz) * nq;
#ifdef SHADOW
  vec3 r = w.xyz - uShC; vZ = dot(uShC - w.xyz, uL);
  gl_Position = vec4(dot(r, uShX) / uShP.x, dot(r, uShY) / uShP.x, clamp(vZ / 80., -.999, .999), 1.);
#else
  vZ = 0.; gl_Position = viewProjection * w;
#endif
}`;

export const SHADOW_FRAG = `${HI} varying float vZ; void main(){ gl_FragColor = vec4(vZ, 0., 0., 1.); }`;

export const SOLID_FRAG = `${HI}
${MEDIUM}${LIGHTMAPS}${LAMPS}
uniform vec3 uFluor;
varying vec3 vP, vN, vO; varying vec4 vI; varying float vAlong;
#ifdef REEF
varying vec4 vC;
#endif
void main(){
  vec3 n = normalize(vN), view = normalize(uEye - vP);
#ifndef REEF
  if (dot(n, view) < 0.) n = -n; // thin things are lit from the side we see, rock has one side only, and turned over at a grazing crest it went black
#endif
  float dist = length(uEye - vP), near = smoothstep(25., 6., dist), sky = 1., soft = 0., ao = 1.;
  vec3 alb, emit = vec3(0.), fluor = vec3(0.);
  float g1 = n3(vP * 7.), g2 = n3(vP * 2.1 + 3.), g3 = n3(vP * .7);
#ifdef REEF
  sky = vC.a;
  float sand = vC.r;
  vec3 rock = mix(vec3(.10, .085, .06), vec3(.23, .2, .14), g2);
  rock = mix(rock, vec3(.30, .12, .15), smoothstep(.12, .45, vC.g + (g1 - .5) * .5) * .8);   // coralline crust
  rock = mix(rock, vec3(.10, .15, .045), smoothstep(.1, .4, vC.b + (g2 - .5) * .6) * max(0., n.y)); // turf
  rock = mix(rock, vec3(.34, .2, .05), smoothstep(.72, .86, n3(vP * 1.6 + 11.)));            // sponges
  vec3 bed = vec3(.62, .54, .38) * (.82 + .22 * g2 + .22 * (n3(vP * 31.) - .5) * near + .1 * g3);
  alb = mix(rock * (.65 + .7 * g1), bed, sand);
  vec3 bump = vec3(n3(vP * 9.), n3(vP * 9. + 5.), n3(vP * 9. + 9.)) - .5 + (vec3(n3(vP * 3.), n3(vP * 3. + 7.), n3(vP * 3. + 13.)) - .5);
  n = normalize(n + bump * near * mix(1.1, .25, sand));
  ao = mix(.55 + .45 * smoothstep(.2, .75, g2 + .4 * g1), 1., sand);
#else
  float speck = n3(vO * 38.);
  #ifdef FISH
    float s = vAlong, back = smoothstep(-.05, .13, vO.y);
    alb = mix(vec3(.5, .55, .58), vI.z < 1.5 ? (vI.z < .5 ? vec3(.04, .36, .52) : vec3(.8, .58, .04)) : (vI.z < 2.5 ? vec3(.03, .07, .4) : vec3(.24, .15, .09)), .45 + .55 * back);
    if (vI.z > 1.5 && vI.z < 2.5) alb = mix(alb, vec3(.75, .6, .05), smoothstep(.78, .86, s));
    if (vI.z > .5 && vI.z < 1.5) alb = mix(alb, vec3(.15, .3, .5), smoothstep(.55, .9, sin(vO.y * 75.)) * .7);
    if (vI.z > 2.5) alb *= .5 + speck;
    alb *= .85 + .3 * n3(vO * vec3(60., 60., 20.));
    float eye = length(vec2(vO.x - .39, vO.y - .03)); alb = mix(alb, vec3(.01), smoothstep(.028, .02, eye)); alb = mix(alb, vec3(.7), smoothstep(.012, .0, abs(eye - .032)));
    soft = .15;
  #else
    alb = vI.rgb * (.7 + .6 * g1) * (.75 + .5 * smoothstep(.3, .7, speck));
    sky = floor(vI.w) / 15.; float health = fract(vI.w);
    float tip = smoothstep(.55, 1., vAlong); alb = mix(alb, alb * 1.7 + .08, tip * .45);
    float bleach = smoothstep(.55, .75, g3 + health - .5) * step(.001, health); alb = mix(alb, vec3(.72, .7, .64) * (.8 + .3 * speck), bleach);
    soft = .3; ao = .45 + .55 * smoothstep(-.02, .28, vO.y);
    n = normalize(n + (vec3(n3(vO * 45.), n3(vO * 45. + 5.), n3(vO * 45. + 9.)) - .5) * .9 * near);
    fluor = vec3(.02, .5, .12) * smoothstep(.55, .85, n3(vO * 9. + vI.rgb * 20.)) * (1. - bleach);
  #endif
#endif
  float d = -vP.y;
  float sh = shadowSoft(vP, n, ign(gl_FragCoord.xy) * 6.283);
  vec3 sun = (d > 0. ? sunAt(d) : uSunE) * (d > 0. ? causticAt(vP) : 1.) * sh;
  vec3 L = d > 0. ? uL : uSunDir;
  vec3 light = sun * (max(0., dot(n, L)) + soft * max(0., dot(-n, L) * .7 + .3));
  vec3 amb = skyAtDepth(max(0., d)) * sky * ao * (.3 + .7 * (n.y * .5 + .5));
  amb += sunAt(max(0., d)) * vec3(.62, .54, .38) * .12 * sky * ao * max(0., -n.y * .6 + .4); // back from the sand
  vec3 to, lamp = lampAt(vP, to); lamp *= max(0., dot(n, to)) * .8 + .2 * soft;
  vec3 col = alb * (light + amb + lamp) * .42;
  // wet skin: a little shine, nothing like plastic
  col += sun * pow(max(0., dot(reflect(-view, n), L)), 24.) * .012;
#ifdef FISH
  col += (sun * .5 + amb) * pow(max(0., dot(reflect(-view, n), normalize(L + vec3(0, .3, 0)))), 6.) * .09;
#endif
  // fluorescence: takes in blue, gives back green. No light, no glow.
  col += fluor * (light + amb + lamp).b * .28;
  gl_FragColor = vec4(col + emit, dist);
}`;

// ---------- jellyfish: thin, lets the background through, makes its own light ----------
export const JELLY_FRAG = `${HI}
${MEDIUM}${LIGHTMAPS}
uniform sampler2D uSolid; uniform vec2 uSize;
varying vec3 vP, vN, vO; varying vec4 vI; varying float vAlong;
void main(){
  float dist = length(uEye - vP); if (texture2D(uSolid, gl_FragCoord.xy / uSize).a < dist) discard;
  vec3 n = normalize(vN), v = normalize(uEye - vP); float rim = pow(1. - abs(dot(n, v)), 1.5), d = max(0., -vP.y);
  float pulse = pow(.5 + .5 * sin(uTime * 2.2 + vI.w - vAlong * 5.), 4.);
  vec3 lit_ = (sunAt(d) + skyAtDepth(d)) * vec3(.5, .55, .6) * (.05 + .25 * rim);
  vec3 own = vI.rgb * (rim * .5 + .12 + .25 * step(.25, vAlong)) * (.15 + pulse) * .5;
  float a = clamp(.12 + .5 * rim, 0., .7);
  gl_FragColor = vec4((lit_ + own) * trans(dist), a * trans(dist).g);
}`;

// ---------- the waves of this frame as a texture: place and fine slope of a grid of points ----------
export const WAVES_FRAG = `${HI}
${OCEAN_GLSL}
${WATER_DETAIL_GLSL}
uniform vec4 uCaP; uniform float uOut;
varying vec2 vUV;
void main(){
  vec2 rest = uCaP.xy + (vUV * 2. - 1.) * uCaP.z * 1.15; float cell = uCaP.z * 2.3 / 256.; owFoot = cell;
  Ocean o = oceanSample(rest, 0.);
  if (uOut < .5) gl_FragColor = vec4(o.pos, 1.);
  else { float lost; vec3 slope = waterDetail(o.pos, cell * .6, lost); gl_FragColor = vec4(slope, 1.); }
}`;
export const CAUSTIC_VERT = `${HI}
attribute vec3 position; // uv of the wave texture
uniform sampler2D uPos, uSlope; uniform vec4 uCaP; uniform vec3 uL, uSunDir; uniform float uIor, uPlane, uTexel;
varying vec2 vOld, vNew;
void main(){
  vec2 uv = position.xy; vec3 p = texture2D(uPos, uv).xyz;
  vec3 ax = texture2D(uPos, uv + vec2(uTexel, 0)).xyz - texture2D(uPos, uv - vec2(uTexel, 0)).xyz, az = texture2D(uPos, uv + vec2(0, uTexel)).xyz - texture2D(uPos, uv - vec2(0, uTexel)).xyz;
  vec3 n = normalize(normalize(cross(az, ax)) - texture2D(uSlope, uv).xyz);
  vec3 r = refract(-uSunDir, n, 1. / uIor);
  vec3 q = p + r * ((p.y + uPlane) / max(.2, -r.y));
  vNew = q.xz + uL.xz / uL.y * uPlane; vOld = uCaP.xy + (uv * 2. - 1.) * uCaP.z * 1.15;
  gl_Position = vec4((vNew - uCaP.xy) / uCaP.z, 0., 1.);
}`;
export const CAUSTIC_FRAG = `#extension GL_OES_standard_derivatives : enable
${HI}
uniform vec3 uChan; varying vec2 vOld, vNew;
void main(){
  vec2 a = dFdx(vOld), b = dFdy(vOld), c = dFdx(vNew), d = dFdy(vNew);
  float k = abs(a.x * b.y - a.y * b.x) / max(abs(c.x * d.y - c.y * d.x), 1e-7);
  gl_FragColor = vec4(uChan * min(k, 7.), 1.);
}`;

// ---------- the surface: normal and distance ----------
export const SURFACE_VERT = `${HI}
attribute vec3 position; // x, z from the middle, y: spacing of the mesh there
uniform mat4 viewProjection; uniform vec2 uMid;
varying vec3 vP, vN;
${OCEAN_GLSL}
void main(){
  vec2 rest = uMid + position.xz; owFoot = position.y; Ocean o = oceanSample(rest, 0.);
  vP = o.pos; vN = oceanNormal(rest, o.pos); gl_Position = viewProjection * vec4(o.pos, 1.);
}`;
export const SURFACE_FRAG = `#extension GL_OES_standard_derivatives : enable
${HI}
uniform vec3 uEye; varying vec3 vP, vN;
${WATER_DETAIL_GLSL}
void main(){
  float foot = length(fwidth(vP.xz)), lost; vec3 slope = waterDetail(vP, foot, lost);
  gl_FragColor = vec4(normalize(normalize(vN) - slope), length(vP - uEye));
}`;

// ---------- floating matter ----------
export const PARTICLE_VERT = `${HI}
attribute vec3 position, pseed; // corner, a random place of the cube
uniform mat4 viewProjection; uniform vec3 uRight, uUp; uniform vec4 uKind; // box side, size, sink speed (+ up), how many of 1
uniform vec4 uTrail[12]; uniform float uFloor;
varying vec2 vC; varying vec3 vP; varying float vBio, vR;
${MEDIUM}
${FIELD_GLSL}
void main(){
  float r = fract(pseed.x * 17.31 + pseed.z * 3.7);
  if (uKind.x < 0.) {
    // the plankton where water was just stirred: each flashes once, in its own moment, and is carried off by the water
    vec4 t = uTrail[int(floor(fract(pseed.x * 97.13) * 11.999))]; float age = uTime - t.w - fract(pseed.y * 53.7) * .35;
    vec3 off = pseed - .5, p = t.xyz + off * (.55 + 1.4 * dot(off, off)) * (1. + age * .5) + currentAt(t.xyz + off, uTime) * max(0., age) * .5;
    float glow_ = age < 0. || age > 3.5 ? 0. : smoothstep(0., .08, age) * exp(-age * 1.5) * (.65 + .35 * sin(uTime * 11. + r * 60.));
    vC = position.xy; vP = p; vBio = glow_ * step(p.y, -.05) * (.3 + 1.7 * r * r * r); vR = r;
    float sz = uKind.y * (.5 + 1.6 * r * r);
    gl_Position = vBio > .004 ? viewProjection * vec4(p + (uRight * position.x + uUp * position.y) * sz, 1.) : vec4(2., 2., 2., 1.); return;
  }
  // a place in the world, not on the lens: it drifts, orbits with the waves, sinks or rises, the cube round the eye only chooses which copy is seen
  vec3 p = pseed * uKind.x + uCurFlow.xyz * uTime + vec3(0., uKind.z * (.5 + r) * uTime, 0.);
  p += vec3(sin(uTime * .23 + pseed.y * 40.), sin(uTime * .19 + pseed.z * 40.) * .6, cos(uTime * .21 + pseed.x * 40.)) * .18;
  p = uEye + mod(p - uEye + .5 * uKind.x, uKind.x) - .5 * uKind.x;
  for (int i = 0; i < ${4}; i++) { vec4 w = uCurW[i]; float k = uCurP[i].y; if (k <= 0.) continue; float a = dot(w.xy, p.xz) - w.z * uTime + uCurP[i].x, amp = w.w / w.z * exp(k * min(0., p.y)); vec2 d = w.xy / k; p += vec3(-d.x * sin(a), cos(a), -d.y * sin(a)) * amp; }
  for (int i = 0; i < 4; i++) { float br = uCurB[i].w; if (br <= 0.) continue; vec3 d = p - uCurB[i].xyz; float k = exp(-dot(d, d) / (br * br)); p += normalize(d + 1e-4) * k * br * .5 + uCurV[i].xyz * k * .3; }
  // bioluminescence: light of its own, set off by being moved, dying away
  float bio = 0.;
  for (int i = 0; i < 12; i++) { vec4 t = uTrail[i]; float age = uTime - t.w; if (age < 0. || age > 5.) continue; vec3 d = p - t.xyz; bio += exp(-dot(d, d) * 2.5) * exp(-age * .9) * smoothstep(0., .15, age); }
  bio *= step(.62, r) * (.6 + .4 * sin(uTime * 9. + r * 90.));
  float size = uKind.y * (.5 + 1.2 * fract(r * 7.7)) * (1. + 1.5 * min(1., bio));
  float there = step(p.y, -.05) * step(uFloor, p.y) * step(fract(r * 31.7), uKind.w);
  vC = position.xy; vP = p; vBio = bio; vR = r;
  gl_Position = there > 0. ? viewProjection * vec4(p + (uRight * position.x + uUp * position.y) * size, 1.) : vec4(2., 2., 2., 1.);
}`;
export const PARTICLE_FRAG = `${HI}
${MEDIUM}${LIGHTMAPS}${LAMPS}
uniform sampler2D uSolid; uniform vec2 uSize; uniform vec4 uTint; uniform float uBubble;
varying vec2 vC; varying vec3 vP; varying float vBio, vR;
void main(){
  float l = length(vC); if (l > 1.) discard;
  float dist = length(vP - uEye); if (texture2D(uSolid, gl_FragCoord.xy / uSize).a < dist) discard;
  float d = max(0., -vP.y), soft = 1. - l * l;
  vec2 uv = shadowUV(vP); float vis = step(dot(uShC - vP, uL), shadowRaw(uv));
  vec3 to, lamp = lampAt(vP, to);
  vec3 light = (sunAt(d) * vis * causticAt(vP) * .25 + skyAtDepth(d) * .35 + lamp * .5);
  if (uBubble > .5) soft = smoothstep(.45, .85, l) * (1. - smoothstep(.85, 1., l)) + .12 + smoothstep(.3, 0., length(vC - vec2(-.3, .35)));
  float a = uTint.a * soft * smoothstep(.12, .5, dist);
  vec3 col = uTint.rgb * light * a + vec3(.05, .55, .75) * vBio * soft * 1.4;
  gl_FragColor = vec4(col * trans(dist), a * trans(dist).g);
}`;

// ---------- shafts: the sun's light scattered once, marched through the shadows and the caustics, half size, smoothed over time ----------
export const VOLUME_FRAG = `${HI}
${MEDIUM}${LIGHTMAPS}${LAMPS}
uniform sampler2D uSolid, uSurf, uPrev; uniform vec3 uR, uU, uF, uPR, uPU, uPF, uPEye; uniform vec2 uTan; uniform float uFrame, uG, uBlend, uWet;
uniform int uSteps;
varying vec2 vUV;
float hg(float c, float g){ return (1. - g * g) / (12.566 * pow(1. + g * g - 2. * g * c, 1.5)); }
void main(){
  vec3 rd = normalize(uF + uR * (vUV.x * 2. - 1.) * uTan.x + uU * (vUV.y * 2. - 1.) * uTan.y);
  float far = min(texture2D(uSolid, vUV).a, ${FAR}.), ds = texture2D(uSurf, vUV).a; if (ds > 0.) far = min(far, ds);
  float len = min(far, 32.); vec3 sum = vec3(0.);
  if (uWet > .5) {
    float c = dot(rd, uL), phase = mix(hg(c, .35), hg(c, uG), .45), j = fract(ign(gl_FragCoord.xy) + uFrame * .618);
    float prev = 0.;
    for (int i = 0; i < 48; i++) {
      if (i >= uSteps) break;
      float a = (float(i) + j) / float(uSteps), t = a * a * .5 + a * .5; t *= len; float dt = t - prev; prev = t;
      vec3 p = uEye + rd * t; if (p.y > 0.) continue;
      vec2 uv = shadowUV(p); float vis = (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) ? step(dot(uShC - p, uL), shadowRaw(uv)) : 1.;
      float ca = causticAt(vec3(p.x, min(p.y, -2.5), p.z));
      vec3 sun = sunAt(-p.y) * vis * max(0., .1 + 1.3 * ca - .4) * phase * 1.1;
      vec3 to, lamp = lampAt(p, to) * .09;
      sum += uScat * (sun + lamp) * trans(t) * dt;
    }
  }
  // the last pictures, seen from where they were taken
  vec3 q = uEye + rd * len * .45 - uPEye; float z = dot(q, uPF); vec2 old = vec2(dot(q, uPR) / uTan.x, dot(q, uPU) / uTan.y) / max(z, 1e-3) * .5 + .5;
  float keep = (z > 0. && old.x > 0. && old.x < 1. && old.y > 0. && old.y < 1.) ? uBlend : 0.;
  vec4 h = texture2D(uPrev, old); keep *= 1. - smoothstep(.15, .5, abs(h.a - len) / (len + .5));
  gl_FragColor = vec4(mix(sum, h.rgb, keep), len);
}`;

// ---------- the picture: which medium each pixel looks from, the surface from both sides, the water between ----------
export const COMPOSE_FRAG = `${HI}
${MEDIUM}${LIGHTMAPS}
uniform sampler2D uSolid, uSurf, uVol, uPart;
uniform vec3 uR, uU, uF, uSkyTop, uSkyHor; uniform vec2 uTan, uVolSize, uSize; uniform vec4 uNearH; // wave height at the eye, slope x, z, near distance
uniform float uExposure, uOpen, uBed, uDrops, uAspect; uniform vec3 uWhite;
varying vec2 vUV;
vec3 sky(vec3 d){
  vec3 c = mix(uSkyHor, uSkyTop, pow(clamp(d.y, 0., 1.), .45)); if (d.y < 0.) c = uSkyHor * .5;
  float s = max(0., dot(d, uSunDir)); return c + uSunE * (pow(s, 1600.) * 25. + pow(s, 24.) * .08);
}
vec3 rayOf(vec2 uv){ return normalize(uF + uR * (uv.x * 2. - 1.) * uTan.x + uU * (uv.y * 2. - 1.) * uTan.y); }
// screen place of a world point, z < 0 when behind
vec3 screenOf(vec3 p){ vec3 v = p - uEye; float z = dot(v, uF); return vec3(vec2(dot(v, uR) / uTan.x, dot(v, uU) / uTan.y) / max(z, 1e-3) * .5 + .5, z); }
bool onScreen(vec3 s){ return s.z > 0. && s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1.; }
float surfDist(vec2 uv){ float a = texture2D(uSurf, uv).a; return a > 0. ? a : ${FAR}.; }
float fres(float c, float n1, float n2){
  float s = n1 / n2 * sqrt(max(0., 1. - c * c)); if (s >= 1.) return 1.; float t = sqrt(1. - s * s);
  float a = (n1 * c - n2 * t) / (n1 * c + n2 * t), b = (n1 * t - n2 * c) / (n1 * t + n2 * c); return (a * a + b * b) * .5;
}
void main(){
  vec2 uv = vUV; float drop = 0.;
  if (uDrops > 0.) { // drops left on the lens after coming up
    for (int k = 0; k < 2; k++) { vec2 g = uv * vec2(uAspect, 1.) * (k == 0 ? 9. : 21.), c = floor(g), r = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3))) + float(k) * 7.) * 43758.5453);
      vec2 d = fract(g) - .3 - .4 * r; d.y -= (1. - uDrops) * r.x * .5; float rad = .08 + .2 * r.y, m = smoothstep(rad, rad * .6, length(d)) * step(r.x, uDrops * .2);
      uv -= d * m * .09; drop += m; }
  }
  vec3 rd = rayOf(uv);
  // Is this pixel of the lens under the water? Its point on the near plane against the wave there.
  vec3 nearP = uEye + rd * (uNearH.w / max(.2, dot(rd, uF)));
  float above = nearP.y - (uNearH.x + dot(uNearH.yz, nearP.xz - uEye.xz));
  bool wet = above < 0.;
  vec4 solid = texture2D(uSolid, uv), surf = texture2D(uSurf, uv);
  float dg = solid.a, ds = surf.a > 0. ? surf.a : ${FAR}.;
  vec3 col; float camD = max(0., -uEye.y);
  if (!wet) {
    if (ds < dg) {
      vec3 p = uEye + rd * ds, n = normalize(surf.xyz); if (dot(n, rd) > -.02) n = normalize(n - rd * (dot(n, rd) + .02));
      float F = fres(-dot(rd, n), 1., uIor); vec3 r = reflect(rd, n); r.y = abs(r.y);
      vec3 t = refract(rd, n, 1. / uIor);
      // follow the bent ray to what it really meets: a floor looks shallower than it is
      float bed = max(.1, p.y - uBed) / max(.15, -t.y), len = dg < ${FAR - 1}. ? min(dg - ds, bed) : bed; vec3 found = uSkyHor * 0.; bool ok = false;
      for (int i = 0; i < 4; i++) {
        vec3 s = screenOf(p + t * len); if (s.z <= 0.) break; s.xy = clamp(s.xy, .002, .998); vec4 q = texture2D(uSolid, s.xy); if (q.a < surfDist(s.xy) || q.a > ${FAR - 1}.) break;
        vec3 hit = uEye + rayOf(s.xy) * q.a; len = max(0., dot(hit - p, t)); found = q.rgb; ok = true;
      }
      if (!ok) { len = bed; found = vec3(.3, .27, .19) * (sunAt(-uBed) + skyAtDepth(-uBed)) * .42; }
      vec3 below = found * trans(len) + glow(0., len, t.y);
      col = mix(below, sky(r), F) + uSunE * pow(max(0., dot(r, uSunDir)), 500.) * F * 30.;
    } else col = dg < ${FAR - 1}. ? solid.rgb : sky(rd);
    float way = min(ds, dg); if (way < ${FAR - 1}.) col = mix(col, uSkyHor, 1. - exp(-way / 1500.));
  } else {
    if (ds < dg) {
      vec3 p = uEye + rd * ds, n = normalize(surf.xyz); // n points into the air
      if (dot(n, rd) < .02) n = normalize(n + rd * (.02 - dot(n, rd)));
      float ci = dot(rd, n), F = fres(ci, uIor, 1.);
      vec3 out_ = vec3(0.);
      if (F < .999) { // Snell's window: the sky and what stands above, squeezed into a cone
        vec3 t = refract(rd, -n, uIor); out_ = sky(t);
        vec3 s = screenOf(p + t * 4.); if (onScreen(s)) { vec4 q = texture2D(uSolid, s.xy); if (q.a < ${FAR - 1}. && q.a > ds && (uEye + rayOf(s.xy) * q.a).y > 0.) out_ = q.rgb; }
        out_ *= uIor * uIor * .75; // the same light in a narrower cone
      }
      // total reflection: the sea seen again in its own roof
      vec3 r = reflect(rd, -n); r.y = min(r.y, -.03); r = normalize(r);
      float pd = max(0., -p.y), floorT = min(60., (p.y - uBed) / -r.y);
      vec3 mirror = vec3(.2, .19, .13) * (sunAt(-uBed) + skyAtDepth(-uBed)) * .3 * trans(floorT) + glow(pd, floorT, r.y);
      float t = .25 + .1 * ign(gl_FragCoord.xy);
      for (int i = 0; i < 18; i++) {
        vec3 q = p + r * t, s = screenOf(q); if (!onScreen(s)) break;
        vec4 h = texture2D(uSolid, s.xy); float gap = length(q - uEye) - h.a;
        if (gap > 0. && gap < .6 + t * .15 && h.a < ${FAR - 1}.) { vec2 e = smoothstep(vec2(.5), vec2(.4), abs(s.xy - .5)); mirror = mix(mirror, h.rgb * trans(t) + glow(pd, t, r.y), e.x * e.y); break; }
        t *= 1.27;
      }
      col = mix(out_, mirror, F);
      col = col * trans(ds) + glow(camD, ds, rd.y) * uOpen;
    } else if (dg < ${FAR - 1}.) col = solid.rgb * trans(dg) + glow(camD, dg, rd.y) * uOpen;
    else col = glow(camD, 200., min(rd.y, .2)) * uOpen;
    // shafts: from the half-size picture, taking the neighbours that end at the same distance
    float len = min(min(ds, dg), 32.); vec2 g = uv * uVolSize - .5, i0 = floor(g), f = g - i0; vec3 v = vec3(0.); float w = 0.;
    for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++) {
      vec4 q = texture2D(uVol, (i0 + vec2(a, b) + .5) / uVolSize); float k = (a == 0 ? 1. - f.x : f.x) * (b == 0 ? 1. - f.y : f.y) / (.05 + abs(q.a - len) / (len + .3));
      v += q.rgb * k; w += k;
    }
    col += v / max(w, 1e-4);
  }
  vec4 part = texture2D(uPart, uv); col = col * (1. - clamp(part.a, 0., 1.)) + part.rgb;
  col *= uExposure * uWhite;
  // the lip of water on the glass where the surface cuts it
  col *= 1. - .45 * exp(-pow(above / (uNearH.w * .006), 2.)); col += exp(-pow((above + uNearH.w * .012) / (uNearH.w * .008), 2.)) * .08;
  col += drop * .03;
  col = clamp((col * (2.51 * col + .03)) / (col * (2.43 * col + .59) + .14), 0., 1.);
  gl_FragColor = vec4(pow(col, vec3(1. / 2.2)) + (ign(gl_FragCoord.xy) - .5) / 255., 1.);
}`;
