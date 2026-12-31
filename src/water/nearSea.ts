// The sea near you, on the real coast: the waves of oceanWaves, the lips and spray of breaker.js, the swash, foam and wet sand of surf.js.
// Everything is in a tangent frame on the sphere (x east, y up, z north, 0 = the sea at rest with its tide) that follows the camera.
// The bed comes from the real terrain, with an invented beach where the data is too coarse (coast.js). Lit, clouded and hazed as the ground is.
// Far away the flat sea of the terrain shader goes on: near the edge the waves die out and both use the same sums for their colour.

import { SKY_REFLECT_GLSL } from '#atmosphere/skyReflect.ts';
import {
  Constants,
  Effect,
  Quaternion,
  RawTexture,
  type Scene,
  type ShaderMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import type { Bathymetry, SeaState, ShadedMesh } from '#underwater/types.ts';
import { shapeCoast } from '#world/coast.ts';
import { ATMO, FAR, HEAD, SHADE, seaMaterials } from '#world/shaders.ts';
import { tidal, unpack } from '#world/terrain.ts';
import { BREAKER_CARVE_GLSL, Breaker } from './breaker.ts';
import { floatTexture, gridMesh, setWaveUniforms, surfMirror, tangentFrame } from './meshes.ts';
import { spread } from './oceanScene.ts';
import { makeSea, OCEAN_GLSL, packSea, sample, samplePosition } from './oceanWaves.ts';
import { buffersOf } from './oceanWorker.ts';
import { SURF_GLSL, surfTextures } from './surf.ts';
import type {
  BedJob,
  Frame,
  Impact,
  LiveSea,
  NearEnv,
  NextBed,
  OceanSea,
  PackedSea,
  SeaGround,
  SeaWorld,
  SimRun,
  SortedMesh,
  SurfArrays,
  SurfMirror,
  SurfTextures,
  WorkerReply,
} from './types.ts';
import { WATER_DETAIL_GLSL, WATER_OPTICS_GLSL, WATER_SOURCES_GLSL, windFromWaves } from './water.ts';

const SIZE = 257,
  CELL = 3,
  HALF = ((SIZE - 1) * CELL) / 2;
/** Metres round the camera: the waves fade from CALM to FLAT, the terrain gives up its water inside R0, the mesh ends at R1. */
const CALM = 150,
  FLATAT = 250,
  R0 = 265,
  R1 = 300;
/** Every so many cells one height of the bed is kept, to notice when the ground gets sharper or changes. */
const PROBE = 32;
/** A new bed is made when the camera has gone this far from the middle of the old one. */
const AGAIN = 70;
const LOGV = `log2(max(1e-6, vFD)) * ${2 / Math.log2(FAR + 1)}`;
const COMMON = `uniform mat4 world, viewProjection; uniform vec3 uAt, uMid; uniform float uCurve; uniform sampler2D uGround; uniform vec4 uGroundBox;
float groundY(vec2 p){ return texture2D(uGround, ((p - uGroundBox.xy) / uGroundBox.z + .5) / uGroundBox.w).r; }`;

Effect.ShadersStore.nearseaVertexShader = `precision highp float; precision highp sampler2D;
attribute vec3 position; attribute float gap; ${COMMON}
varying vec3 vW, vP, vN; varying vec4 vS; varying float vFD;
${OCEAN_GLSL}
${BREAKER_CARVE_GLSL}
${SURF_GLSL}
${WATER_SOURCES_GLSL}
// Can this place, or anything within 30 m of it, be in the picture? The mesh lies all round the camera, and most of it is not.
bool inView(vec2 p){
  vec4 c = viewProjection * (world * vec4(p.x, 0., p.y, 1.)); float sx = length(vec3(viewProjection[0].x, viewProjection[1].x, viewProjection[2].x)), sy = length(vec3(viewProjection[0].y, viewProjection[1].y, viewProjection[2].y));
  return c.w > -30. && abs(c.x) - c.w < 30. * (1. + sx) && abs(c.y) - c.w < 30. * (1. + sy);
}
void main(){
  owFoot = gap * 1.8; // waves shorter than a few cells would draw rings
  vec2 rest = position.xz + uMid.xz;
  float away = distance(rest, uAt.xz), live = 1. - smoothstep(${CALM}., ${FLATAT}., away);
  vec3 p = vec3(rest.x, 0., rest.y), n = vec3(0., 1., 0.); float brk = 0., H = 0., h = 100., w = 0.;
  bool seen = inView(rest); if (seen && live > 0.) {
    Ocean o = oceanSample(rest, 0.); vec3 on = oceanNormal(rest, o.pos);
    p = mix(p, o.pos, live); n = normalize(mix(n, on, live)); brk = o.breaking * live; H = o.H * live; h = o.h;
    // Where the shallow flow rules, the surface is its water, and the orbit of the waves dies out.
    w = surfInside(rest) * surfFoam(rest).a;
    if (w > 0.) {
      p.xz = mix(p.xz, rest, w);
      float flow = surfState(p.xz).x, e = uSurfBox.z / uSurfBox.w;
      p.y = mix(p.y, flow, w);
      vec3 m = vec3(surfState(p.xz - vec2(e, 0.)).x - surfState(p.xz + vec2(e, 0.)).x, 2. * e, surfState(p.xz - vec2(0., e)).x - surfState(p.xz + vec2(0., e)).x);
      n = normalize(mix(n, normalize(m), w));
    }
    p.y = breakerCarve(p.xz, p.y);
  }
  vP = p; vN = n; vS = vec4(brk * (1. - .4 * surfInside(rest)), H, h, w);
  p.y -= dot(p.xz, p.xz) * uCurve; // the sea is round
  vec4 q = world * vec4(p, 1.);
  if (seen && uRipCount > 0. && away < 200.) { vec3 up = normalize((world * vec4(0., 1., 0., 0.)).xyz); q.xyz += up * waterSources(q.xyz, 0.).x * smoothstep(.2, 1., h); }
  vW = q.xyz; gl_Position = viewProjection * q; vFD = 1. + gl_Position.w; gl_Position.z = ${LOGV};
}`;

// What the water and the wet sand share: the light of the ground shader.
const LIGHT = `${HEAD}${ATMO}${SKY_REFLECT_GLSL}
uniform vec3 uCenter, uAx, uAy, uAz, uAt; uniform vec2 uPat; uniform sampler2D uGround; uniform vec4 uGroundBox;
#ifndef PUFFS
uniform sampler2D uNoise;
#endif
${SHADE}
${SURF_GLSL}
float groundY(vec2 p){ return texture2D(uGround, ((p - uGroundBox.xy) / uGroundBox.z + .5) / uGroundBox.w).r; }
vec3 toLocal(vec3 v){ return vec3(dot(v, uAx), dot(v, uAy), dot(v, uAz)); }
vec3 sandColor(vec2 p, float foot){
  vec2 q = p + uPat; float g = surfNoise(q * 9.), m = surfNoise(q * .7), big = surfNoise(q * .13 + 7.);
  return vec3(.36, .29, .18) * (.86 + .2 * m + .16 * (big - .5) + .2 * (g - .5) * smoothstep(.2, .02, foot));
}
// Sunlight and light of the sky that fall here, and the haze of the air on the way. Also readies skyMirror().
void lightHere(vec3 up, float t, out vec3 direct, out vec3 amb){
  float mu = dot(up, uSun); vec3 e = ecl((vW - uCenter) * .001); float cs = uCloud.y > .5 ? 0. : cloudShade((vW - uCenter) * .001, t);
  skyLight(up, 0., true); direct = skyS * e * smoothstep(-.02, .02, mu + .01) * cs;
  amb = uLit * uAmb * (e * .97 + .03) * smoothstep(-.14, .4, mu) + vec3(.0025, .003, .0045) + uFlash * vec3(.35, .4, .5);
  float overcast = uWx.y; amb = mix(amb, vec3(dot(amb, vec3(.3, .5, .2))) * vec3(1., 1.02, 1.06), overcast * .75);
  amb *= 1. + overcast * 1.6 * max(0., mu);
}
vec3 hazed(vec3 col, vec3 rd, float t){
  if (uHas > .5) { vec3 Tv; col = air(rd, 0., t, col, 2, Tv); }
  return uWx.z > 0. ? mix(uFog.rgb, col, fogT(dot(uUp, rd), t)) : col;
}`;

Effect.ShadersStore.nearseaFragmentShader = `#extension GL_OES_standard_derivatives : enable
${LIGHT}
varying vec3 vP, vN; varying vec4 vS;
uniform vec3 uLiquidCol; uniform sampler2D uMap, uS0, uS1, uS2, uS3, uS4; uniform vec4 uI0, uI1, uI2, uI3, uI4; uniform float uFoam2, uSee; // uSee: how far round the eye the real floor stands under the water, m
${WATER_SOURCES_GLSL}${WATER_DETAIL_GLSL}${WATER_OPTICS_GLSL}
// Sunlight gathered and spread by the ripples overhead: a moving, uneven net of bright lines on the bed.
float caustic(vec2 p, float depth, float foot){
  float see = smoothstep(.05, .35, depth) * smoothstep(4.5, 1., depth) * smoothstep(.16, .03, foot); if (see <= 0.) return 1.;
  vec2 q = p * 1.3 + (vec2(surfNoise(p * .8 + uSurfTime * .35), surfNoise(p * .8 - uSurfTime * .3 + 9.)) - .5) * 2.6;
  float a = surfCells(q, uSurfTime * 1.4), b = surfCells(q * 1.7 + 4.2, uSurfTime * 2.);
  return 1. + (pow(1. - clamp(min(a, b) * 1.4, 0., 1.), 4.) * .45 - .09) * see * (.4 + 1.2 * surfNoise(p * .31));
}
void photo(sampler2D s, vec4 I, vec2 m, float foot, inout vec4 acc){
  if (I.w >= .5 && acc.a <= .99) { vec2 d = m * I.x - I.yz; d.x -= I.x * floor(d.x / I.x + .5); float e = max(abs(d.x), abs(d.y));
  float w = smoothstep(3.9, 3.2, e) * smoothstep(9., 4., foot * I.x * 256.); if (w > 0.) { vec4 c = texture2D(s, m * I.x / 8.); float a = c.a * w * (1. - acc.a); acc.rgb += c.rgb * a; acc.a += a; } }
}
void main(){
  vec2 p = vP.xz; float away = distance(p, uAt.xz); if (away > ${R1}.) discard;
  float footp = length(fwidth(p));
  vec3 rel = vW - uCam; float tm = length(rel), t = tm * .001; vec3 rd = rel / tm;
  vec4 s = surfState(p), fm = surfFoam(p); float w = surfInside(p) * fm.a, floorY = groundY(p);
  float depth = mix(vP.y - floorY, min(s.y, vP.y - floorY + .05), w);
  if (depth < .004 || (w > .5 && s.y < .006)) discard;
  vec3 up = normalize(vW - uCenter); float mu = dot(up, uSun), foot = tm * .0013;
  // The colour of the open water, the same sums as the far sea of the ground.
  vec2 m = vec2(atan(up.z, up.x) / 6.28318531 + .5, .5 - atanh(clamp(up.y, -.9962, .9962)) / 6.28318531); vec4 acc = vec4(0.); float ft = tm * .0013 / 4.0075e7 / max(.1, sqrt(1. - up.y * up.y));
  photo(uS0, uI0, m, ft, acc); photo(uS1, uI1, m, ft, acc); photo(uS2, uI2, m, ft, acc); photo(uS3, uI3, m, ft, acc); photo(uS4, uI4, m, ft, acc);
  vec3 alb = lin(globe(uMap, up).rgb);
  if (acc.a > 0.) { vec3 q = lin(acc.rgb / acc.a); q = max(vec3(0.), mix(vec3(dot(q, vec3(.3,.6,.1))), q, .92)) * vec3(1.95, 1.72, 1.35); alb = mix(alb, q, acc.a); }
  vec3 seaC = mix(vec3(.02,.10,.11), clamp(alb * .7, vec3(.006,.022,.05), vec3(.035,.10,.13)), smoothstep(2., 25., depth));
  // The small waves of the wind, wakes, rings and rain tilt the light.
  // Seen at a low angle a pixel covers a long stretch of water: ripples shorter than that would draw rings.
  float lost; vec3 slope = waterDetail(vW, max(foot, length(fwidth(vW)) * .7), lost) * (.35 + 1.15 * surfNoise((p + uPat) * .09 + vec2(uSurfTime * .13, 4.))) * smoothstep(.01, .3, depth) * smoothstep(260., 50., tm) + waterSources(vW, foot).yzw;
  // Towards the edge of the mesh the ripples are those of the far sea, and the same drifting patches lie over both: no line where one ends.
  float rim = smoothstep(110., 270., away), lost2; lost += (1. - smoothstep(260., 50., tm)) * uDSteep * uDSteep * 3. * (1. - rim);
  if (rim > 0.) slope = mix(slope, waterDetail(vW, foot, lost2), rim);
  vec2 patches = (texture2D(uNoise, (p + uPat) / 64. + uTime * .012).gb - .5) * .1 + (texture2D(uNoise, (p + uPat) / 16. - uTime * .03).gb - .5) * .1 * smoothstep(1500., 30., tm);
  slope -= (uAx * patches.x + uAz * patches.y) * smoothstep(.05, .5, depth);
  vec3 wave = normalize(uAx * vN.x + uAy * vN.y + uAz * vN.z), n = normalize(wave - slope + up * 1e-4);
  if (dot(n, rd) > -.03) n = normalize(n - rd * (dot(n, rd) + .03));
  // Looking into shallow water: the sand under it, where the bent ray meets it.
  // Where the real floor is there, the water only covers it with what it mirrors and carries. The floor brings the colour of the water over it along (reefShaders.ts).
  float see = uSee > 1. ? smoothstep(uSee, uSee * .72, away) * smoothstep(.45, 1.3, depth) * smoothstep(34., 26., depth) : 0.;
  alb = seaC; float clear = smoothstep(14., 1.5, depth);
  if (clear > 0. && see < 1.) {
    vec3 path = waterToFloor(rd, n, up, depth); vec2 at = p + toLocal(path).xz;
    vec3 bed = sandColor(at, footp) * (.62 + .25 * smoothstep(0., 1.5, depth)) * (.9 + .25 * surfNoise((at + uPat) * .25));
    bed = mix(bed, bed * .45, smoothstep(.55, .75, surfNoise((at + uPat) * .06 + 3.)) * smoothstep(3., 6., depth)); // weed on the deeper bed
    bed *= caustic(at + uPat, depth, footp);
    alb = mix(alb, waterLook(bed, path, up, uSun), clear);
  }
  vec3 direct, amb; lightHere(up, t, direct, amb);
  float ndl = max(0., dot(n, uSun));
  float fr = .02 + .98 * pow(1. - max(0., dot(n, -rd)), 5.), mir = mix(min(.75, fr), fr, see), a = 1. - see * (1. - mir);
  vec3 col = alb * (direct * ndl * 1.6 + amb * (.65 + .35 * dot(n, up))) * (1. - see); // times a, as all of col from here on
  // Thin water at the crests lets the light through, turquoise, most against the sun.
  float crest = smoothstep(.15, .7, vP.y / max(.35, vS.y)) * smoothstep(.01, .2, 1. - dot(wave, up)) * (1. - w);
  col += vec3(.012, .12, .10) * crest * (.35 + 1.2 * pow(max(0., dot(rd, normalize(uSun - up * mu))), 3.)) * direct;
  vec3 hv = normalize(uSun - rd); float rough = mix(70., 420., smoothstep(6000., 150., tm)); rough /= 1. + lost * rough * .5;
  float gl = pow(max(0., dot(n, hv)), rough); vec3 rr = reflect(rd, n); rr = normalize(rr + up * max(0., .03 - dot(rr, up)));
  col = mix(col, skyMirror(rr, up, 0., 0., .02), mir) + direct * gl * rough * .004;
  if (uMoon.w > 0.) col += vec3(.7, .8, 1.) * uMoon.w * 3. * pow(max(0., dot(n, normalize(uMoon.xyz - rd))), 160.) * (1. - uWx.y * .9);
  // Foam: what the surf carries, and past its window the waves' own word for where they break, ragged and thin.
  vec2 q = p + uPat;
  float inside = surfInside(p), cover = inside > 0. ? surfFoamCover(q, s.zw, fm.rg, footp) * inside : 0.;
  if (vS.x > .3) cover = max(cover, smoothstep(.45, .95, vS.x) * smoothstep(.4, .8, surfNoise(q * vec2(.7, .2) + uSurfTime * .2) * .7 + surfNoise(q * 1.7) * .3) * .7 * smoothstep(1.2, .15, footp));
  float high = uFoam2 * smoothstep(.55, .85, vP.y / max(.35, vS.y));
  if (high > 0.) cover = max(cover, high * smoothstep(.62, .82, surfNoise(q * .6 + uSurfTime * .3) * .6 + surfNoise(q * 2.3) * .4) * smoothstep(1.5, .2, footp));
  if (cover > .002) col = mix(col, surfFoamColor(q, toLocal(n), toLocal(uSun), direct * .5, amb * .75 + skyMirror(up, up, 0., 0., .3) * .25, cover), cover * .94);
  a = mix(a, 1., cover * .94); a = max(a, .02);
  col = hazed(col / a, rd, t) * a;
  gl_FragColor = vec4(clamp(col, 0., 40.) + dith() * .3, a);
  gl_FragDepthEXT = log2(max(1e-6, vFD * .997)) * ${1 / Math.log2(FAR + 1)}; // wins over the flat water of the ground at the same height
}`;

// Wet sand and the foam left on it: laid over the terrain, on its own heights.
Effect.ShadersStore.nearsandVertexShader = `precision highp float; precision highp sampler2D;
attribute vec3 position; ${COMMON}
varying vec3 vW, vP; varying float vFD;
void main(){
  vec2 p = position.xz + uMid.xz; float y = groundY(p) + .04; vP = vec3(p.x, y, p.y);
  vec4 q = world * vec4(p.x, y - dot(p, p) * uCurve, p.y, 1.); vW = q.xyz; gl_Position = viewProjection * q; vFD = 1. + gl_Position.w; gl_Position.z = ${LOGV};
}`;
Effect.ShadersStore.nearsandFragmentShader = `#extension GL_OES_standard_derivatives : enable
${LIGHT}
varying vec3 vP;
void main(){
  vec2 p = vP.xz; float footp = length(fwidth(p)), inside = surfInside(p);
  if (vP.y > 4. || inside <= 0. || (vP.y < -.5 && surfState(p).y > .1)) discard; // the last: water stands over it and hides it
  vec2 q = p + uPat, nudge = (vec2(surfNoise(q * 1.3), surfNoise(q * 1.3 + 31.)) - .5) * 1.1;
  vec4 fm = surfFoam(p); float wet = surfFoam(p + nudge).b * inside * smoothstep(-.3, -.02, vP.y);
  wet = clamp(wet * (1. + (surfNoise(q * 1.9) - .5) * .7 * (1. - wet)), 0., 1.);
  float cover = surfFoamCover(q, vec2(0.), fm.rg, footp) * inside, a = max(wet * .55, cover * .85);
  if (a < .01) discard;
  vec3 rel = vW - uCam; float tm = length(rel); vec3 rd = rel / tm, up = normalize(vW - uCenter);
  vec3 direct, amb; lightHere(up, tm * .001, direct, amb);
  vec3 col = sandColor(p, footp) * .3 * (direct * max(0., dot(up, uSun)) * 1.6 + amb);
  // Freshly left sand still has a skin of water that mirrors the sky.
  float fr = min(.5, .02 + .98 * pow(1. - max(0., -dot(rd, up)), 5.)) * smoothstep(.6, 1., wet);
  col = mix(col, skyMirror(reflect(rd, up), up, 0., 1., .05), fr); a = max(a, fr);
  if (cover > .002) col = mix(col, surfFoamColor(q, vec3(0., 1., 0.), toLocal(uSun), direct * .5, amb * .85, cover), cover);
  gl_FragColor = vec4(max(hazed(col, rd, tm * .001), vec3(0.)), a);
  gl_FragDepthEXT = log2(max(1e-6, vFD * .996)) * ${1 / Math.log2(FAR + 1)};
}`;

/** A square of the sea or the sand, hidden until it has a bed. */
function grid(name: string, scene: Scene, places: number[]) {
  const mesh = gridMesh(name, scene, places, places, () => 0);
  mesh.setEnabled(false);
  return mesh;
}
const wrap = (x: number) => x - Math.floor(x / 512) * 512;

export class NearSea {
  declare scene: Scene;
  declare home: SeaWorld;
  declare sea: LiveSea;
  declare on: boolean;
  declare ready: boolean;
  declare off: boolean | undefined;
  /** The bed round the eye is known and has water over it, seen or not. */
  declare bed: boolean;
  declare job: BedJob | null;
  declare next: NextBed | null | undefined;
  declare frame: Frame | null;
  declare time: number;
  declare origin: number[];
  declare shift: number[] | null;
  declare pending: Impact[];
  declare queue: SimRun['steps'];
  declare busy: boolean;
  declare spare: SurfArrays | null;
  declare level: number;
  declare materials: Record<'water' | 'sand', ShaderMaterial>;
  declare root: TransformNode;
  declare water: ShadedMesh & SortedMesh;
  declare sand: SortedMesh;
  declare state: SeaState;
  declare worker: Worker | undefined;
  declare waves: OceanSea;
  declare bathy: Bathymetry;
  declare wet: number;
  declare probe: number[] | undefined;
  declare surf: SurfMirror;
  declare textures: SurfTextures;
  declare packed: PackedSea | undefined;
  declare breaker: Breaker | undefined;
  declare heights: Float32Array | undefined;
  declare tex: RawTexture[] | undefined;
  declare tick: number | undefined;
  declare look: number | undefined;
  declare maps: number | undefined;
  /** home: the Earth. sea: live.js. Materials are added to `lists`, so they get the weather, photos and wakes of the ground. */
  constructor(scene: Scene, home: SeaWorld, sea: LiveSea, lists: ShaderMaterial[][]) {
    Object.assign(this, {
      scene,
      home,
      sea,
      on: false,
      ready: false,
      bed: false,
      job: null,
      frame: null,
      time: 0,
      origin: [0, 0],
      shift: null,
      pending: [],
      queue: [],
      busy: false,
      spare: null,
      level: 0,
    });
    const M = seaMaterials(scene, home.def);
    this.materials = M;
    for (const l of lists) l.push(M.water, M.sand);
    this.root = new TransformNode('nearSea', scene);
    this.root.rotationQuaternion = new Quaternion();
    const water = grid('nearSea', scene, spread(-R1, R1, -24, 24, 0.55, 0.045));
    this.sand = grid('nearSand', scene, spread(-48, 48, -48, 48, 0.8, 0));
    this.water = Object.assign(water, { material: M.water });
    this.sand.material = M.sand;
    M.water.backFaceCulling = false;
    this.water.parent = this.sand.parent = this.root;
    this.water.alphaIndex = 1.5; // over the stars and the ground, under the air, the spray and the clouds
  }

  /** The sea state from the live numbers. */
  _state(): SeaState {
    const s = this.sea.here?.data ?? this.sea.now?.data,
      air = this.sea.air?.length() ?? 0;
    const [swell, wind] = s
        ? [s.swell, s.wind]
        : [
            [0.8, 180, 9],
            [0.3, 180, 4],
          ],
      main = swell[0] >= wind[0] ? swell : wind;
    const height = Math.max(0.15, Math.hypot(swell[0], wind[0])) * (this.sea.calm ?? 1),
      to = (d: number) => {
        const a = ((d + 180) * Math.PI) / 180;
        return Math.atan2(Math.cos(a), Math.sin(a));
      };
    return {
      height,
      period: Math.max(4, main[2] || 8),
      dir: to(main[1]),
      windSpeed: air || windFromWaves(wind[0]),
      windDir: to(wind[1] || main[1]),
    };
  }
  _differs(a: SeaState, b: SeaState) {
    return (
      Math.abs(a.height - b.height) > 0.12 * b.height + 0.05 ||
      Math.abs(a.period - b.period) > 1 ||
      Math.cos(a.dir - b.dir) < 0.97
    );
  }

  /** Starts a new bed round the direction `d`: the real heights, a few at a time. */
  _begin(d: Vector3) {
    const { e, n } = tangentFrame(d);
    this.job = {
      d: d.clone(),
      e,
      n,
      j: 0,
      data: new Float32Array(SIZE * SIZE),
      wet: 0,
      level: this.home.terrain.tide.now,
    };
  }
  /** Height of the real ground (metres above the middle sea level) at a place in the frame F. */
  _land(F: Frame, x: number, z: number) {
    const T = this.home.terrain,
      R = this.home.R,
      tide = T.tide,
      a = F.d.x * R + F.e.x * x + F.n.x * z,
      b = F.d.y * R + F.e.y * x + F.n.y * z,
      c = F.d.z * R + F.e.z * x + F.n.z * z,
      l = 1 / Math.hypot(a, b, c);
    const h = T.height(a * l, b * l, c * l),
      flat = tidal(h);
    return flat >= 0
      ? tide.low + (tide.high - tide.low) * flat
      : h > 0
        ? h
        : h < -5e4 && h > -1.5e5
          ? Math.max(1, unpack(h) + 2)
          : unpack(h);
  }
  /** Did better heights arrive since this bed was made? Who comes fast gets the coarse ones first, and they often have land where the sea is. */
  _outdated() {
    const F = this.frame,
      P = this.probe;
    if (!F || !P) return false;
    let k = 0;
    for (let j = 0; j < SIZE; j += PROBE)
      for (let i = 0; i < SIZE; i += PROBE)
        if (Math.abs(this._land(F, i * CELL - HALF, j * CELL - HALF) - P[k++]) > 0.6) return true;
    return false;
  }
  _build() {
    const J = this.job,
      end = performance.now() + 3;
    if (!J) return false;
    while (J.j < SIZE) {
      const z = J.j * CELL - HALF;
      for (let i = 0; i < SIZE; i++) {
        const x = i * CELL - HALF;
        const y = this._land(J, x, z);
        J.data[J.j * SIZE + i] = J.level - y;
        if (y < J.level) J.wet++;
      }
      J.j++;
      if (performance.now() > end) return false;
    }
    return true;
  }
  /** The bed is sampled: give it its beach and hand it to the worker. */
  _finish() {
    const J = this.job,
      R = this.home.R;
    this.job = null;
    if (!J) return;
    // where the new frame lies in the old one, and the place in the fixed frame of the waves
    let shift: number[] = [0, 0];
    if (this.frame) {
      const v = J.d.scale(R).subtractInPlace(this.frame.d.scale(R));
      shift = [Vector3.Dot(v, this.frame.e), Vector3.Dot(v, this.frame.n)];
    }
    const far = Math.hypot(...shift) > 1500;
    if (far) shift = [0, 0];
    const origin = this.frame && !far ? [this.origin[0] + shift[0], this.origin[1] + shift[1]] : [0, 0];
    const probe: number[] = [];
    for (let j = 0; j < SIZE; j += PROBE)
      for (let i = 0; i < SIZE; i += PROBE) probe.push(J.level - J.data[j * SIZE + i]);
    shapeCoast(J.data, SIZE, CELL, (i: number, j: number) => [
      origin[0] + i * CELL - HALF,
      origin[1] + j * CELL - HALF,
    ]);
    const bathy = { size: SIZE, cell: CELL, x0: -HALF, z0: -HALF, data: J.data };
    const next: NextBed = {
      d: J.d,
      e: J.e,
      n: J.n,
      bathy,
      origin,
      shift,
      level: J.level,
      wet: J.wet,
      far,
      probe,
    };
    this.next = next;
    const state = this._state();
    if (!this.worker) this._start(bathy, state, origin);
    else {
      next.state = far || this._differs(state, this.state) ? state : null;
      if (next.state) next.newState = state;
      this.worker.postMessage({ type: 'move', bathy, origin, shift, level: 0, state: next.state });
    }
  }
  _start(bathy: Bathymetry, state: SeaState, origin: number[]) {
    this.state = state;
    if (this.next) this.next.newState = state;
    this.worker = new Worker(new URL('./oceanWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onerror = (e) => console.error('ocean worker', e.message);
    this.worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => this._receive(data);
    const n = 128,
      cell = 0.9;
    const options = {
      n,
      cell,
      x0: (-n * cell) / 2,
      z0: (-n * cell) / 2,
      force: [0.7, 1.5],
      impactEnergy: 22000,
      quiet: 1.4 * state.period,
    };
    this.worker.postMessage({ type: 'init', state, seed: 3, origin, bathy, level: 0, surf: options });
    const m = n * 2;
    this.surf = surfMirror(n, m, cell, options.x0, options.z0);
    this.textures = surfTextures({ RawTexture, Texture, Constants }, this.scene, this.surf);
  }
  _receive(data: WorkerReply) {
    if (data.type === 'done') {
      this.busy = false;
      const p = data.packed;
      if (!p) return;
      if (this.surf.version) this.spare = this.surf.packed;
      this.surf.packed = { state: p.state, foam: p.foam };
      this.surf.x0 = p.x0;
      this.surf.z0 = p.z0;
      this.surf.version++;
      return;
    }
    // 'ready' or 'moved': the new bed takes over, all at once
    const N = this.next;
    this.next = null;
    if (!N) return;
    if (N.newState) {
      this.state = N.newState;
      this.waves = makeSea(this.state, 3);
    }
    this.waves.origin = [...N.origin];
    this.waves.fields = new WeakMap();
    this.waves.packed = null;
    this.waves.scratch = null;
    this.waves.fields.set(N.bathy, { size: SIZE, cell: CELL, x0: -HALF, z0: -HALF, a: data.a, b: data.b });
    this.frame = { d: N.d, e: N.e, n: N.n };
    this.origin = N.origin;
    this.bathy = N.bathy;
    this.level = N.level;
    this.wet = N.wet;
    this.probe = N.probe;
    if (this.surf.version) {
      this.surf.x0 -= N.shift[0];
      this.surf.z0 -= N.shift[1];
    }
    this._textures(data.a, data.b);
    this.root.rotationQuaternion ??= new Quaternion();
    Quaternion.RotationQuaternionFromAxisToRef(N.e, N.d, N.n, this.root.rotationQuaternion);
    if (!this.breaker) {
      this.breaker = new Breaker(this.scene, sample, {
        columns: 60,
        range: 45,
        linear: true,
        onImpact: (i) => {
          this.pending.push(i);
        },
      });
      this.breaker.root.parent = this.root;
    } else {
      this.breaker.nodes = [];
      this.breaker.D = null;
      this.breaker.knots = [];
      this.breaker.particles.count = 0;
    }
    this.breaker.setEnv({ windSpeed: this.state.windSpeed, windDir: this.state.windDir });
    this.ready = true;
  }
  _textures(a: Float32Array, b: Float32Array) {
    this.heights ??= new Float32Array(SIZE * SIZE * 4);
    const heights = this.heights;
    for (let c = 0; c < SIZE * SIZE; c++) heights[4 * c] = -this.bathy.data[c];
    if (!this.tex) {
      this.tex = [
        floatTexture(this.scene, heights, SIZE, Texture.BILINEAR_SAMPLINGMODE),
        floatTexture(this.scene, a, SIZE),
        floatTexture(this.scene, b, SIZE),
      ];
    } else {
      const tex = this.tex;
      for (const [i, d] of [heights, a, b].entries()) tex[i].update(d);
    }
    const tex = this.tex;
    for (const m of Object.values(this.materials)) {
      m.setTexture('uGround', tex[0]);
      m.setVector4('uGroundBox', { x: -HALF, y: -HALF, z: CELL, w: SIZE });
    }
    this.materials.water.setTexture('uOwBedA', tex[1]);
    this.materials.water.setTexture('uOwBedB', tex[2]);
    this.materials.water.setVector4('uOwGrid', { x: -HALF, y: -HALF, z: CELL, w: SIZE });
  }

  /** Depth of the invented bed below a direction, or null out of its reach. Divers and ships rest on the same bed as the eye sees. */
  depthAt(d: Vector3) {
    const F = this.frame;
    if (!F || this.off || Vector3.Distance(F.d, d) * this.home.R > HALF) return null;
    const c = this._local(d.scale(this.home.R)),
      i = Math.round((c.x + HALF) / CELL),
      j = Math.round((c.z + HALF) / CELL);
    return i >= 0 && j >= 0 && i < SIZE && j < SIZE ? this.bathy.data[j * SIZE + i] : null;
  }
  /** Within this many metres of the eye the real floor stands under the water, which then lets it be seen. */
  see(reach: number) {
    this.materials.water.setFloat('uSee', reach);
  }
  /** Height of the bed over the middle sea level below a direction, m, smooth between the cells. Null out of reach. */
  heightAt(d: Vector3) {
    const F = this.frame;
    if (!F || this.off || !this.ready) return null;
    const R = this.home.R,
      l = R / Vector3.Dot(d, F.d),
      u = (Vector3.Dot(d, F.e) * l + HALF) / CELL,
      w = (Vector3.Dot(d, F.n) * l + HALF) / CELL,
      i = Math.floor(u),
      j = Math.floor(w);
    if (l < 0 || i < 0 || j < 0 || i >= SIZE - 1 || j >= SIZE - 1) return null;
    const D = this.bathy.data,
      q = j * SIZE + i,
      a = u - i,
      b = w - j;
    return this.level - ((D[q] * (1 - a) + D[q + 1] * a) * (1 - b) + (D[q + SIZE] * (1 - a) + D[q + SIZE + 1] * a) * b);
  }
  /** Local place of a point counted from the middle of the planet. */
  _local(v: Vector3) {
    const F = this.frame;
    if (!F) throw new Error('The near sea has no frame');
    return {
      x: Vector3.Dot(v, F.e),
      y: Vector3.Dot(v, F.d) - this.home.R - this.home.terrain.tide.now,
      z: Vector3.Dot(v, F.n),
    };
  }

  /**
   * Once a frame. cam, focus: in the game's space. on: false on other worlds, under water or under ground.
   * env: { sun (direction in the world), sunColor, skyTop, skyHorizon }. under: the eye is in the water, so only the bed is kept up to date.
   */
  update(dt: number, cam: Vector3, focus: Vector3, on: boolean, env: NearEnv, under = false) {
    const R = this.home.R,
      v = cam.subtract(this.home.pos),
      l = v.length(),
      d = v.scale(1 / l),
      tide = this.home.terrain.tide.now;
    const want =
      on && !Q.lite && !this.off && l - R - tide < 250 && this.sea.here !== undefined && !((this.sea.icy ?? 0) > 0.3);
    let near: boolean | undefined = false;
    this.bed = false;
    if (want) {
      const at = this.frame ? Vector3.Distance(this.frame.d, d) * R : 1e9;
      if (this.job) {
        if (Vector3.Distance(this.job.d, d) * R > 2 * AGAIN) this._begin(d);
        else if (this._build()) this._finish();
      } else if (!this.next) {
        this.tick = (this.tick ?? 0) + dt;
        this.look = (this.look ?? 0) + dt;
        const due = this.look > 1;
        if (due) this.look = 0;
        const better = due && this._outdated();
        const stale =
          this.tick > 4 &&
          ((this.ready && (this._differs(this._state(), this.state) || Math.abs(tide - this.level) > 0.2)) ||
            this.home.terrain.maps !== this.maps);
        if (at > AGAIN || stale || better) {
          this.tick = 0;
          this.maps = this.home.terrain.maps;
          this._begin(d);
        }
      }
      // open ground without any water near: nothing to draw
      this.bed = this.ready && at < 2.5 * AGAIN && this.wet > 20;
      near = this.bed && !under;
    }
    this.on = !!near;
    this.water.setEnabled(this.on);
    this.sand.setEnabled(this.on);
    if (this.breaker) {
      this.breaker.root.setEnabled(this.on);
    }
    for (const m of this.home.materials) {
      if (near) m.setVector4('uNear', this._near(focus, d, tide));
      else m.setVector4('uNear', { x: 0, y: 0, z: 0, w: 0 });
    }
    const F = this.frame,
      breaker = this.breaker;
    if (!near || !F || !breaker) {
      this.queue.length = 0;
      return false;
    }
    this.time += dt;
    const t = this.time,
      c = this._local(v);
    this.root.position.copyFrom(
      F.d
        .scale(R + tide)
        .addInPlace(this.home.pos)
        .subtractInPlace(focus),
    );
    this.root.computeWorldMatrix(true);
    // the breaker and the surf
    const fx = this._seaward(c);
    breaker.setEnv({
      sun: env.sun,
      sunColor: env.sunColor,
      skyTop: env.skyTop,
      skyHorizon: env.skyHorizon,
      up: { x: F.d.x, y: F.d.y, z: F.d.z },
      turbid: 0.3,
    });
    const scene = this.scene.activeCamera;
    if (c.y < 60 && scene) breaker.update(this.waves, this.bathy, t, fx);
    this.queue.push({ dt, t, impacts: this.pending.splice(0) });
    if (this.queue.length > 4) this.queue.splice(0, this.queue.length - 4);
    if (!this.busy && !this.next) {
      const message = { type: 'run' as const, steps: this.queue.splice(0), focus: fx, spare: this.spare };
      this.spare = null;
      this.busy = true;
      this.worker?.postMessage(message, buffersOf(message.spare));
    }
    this.textures.update();
    const u = packSea(this.waves, t, this.packed),
      m = this.materials.water;
    this.packed = u;
    setWaveUniforms(m, u, breaker.carveUniforms());
    m.setFloat('uFoam2', Math.min(1, Math.max(0, ((this.state.windSpeed ?? 0) - 5) / 8)));
    const snap = (x: number) => Math.round(x / 1.1) * 1.1;
    for (const q of Object.values(this.materials)) {
      this.textures.bind(q, t);
      q.setVector3('uAx', F.e);
      q.setVector3('uAy', F.d);
      q.setVector3('uAz', F.n);
      q.setVector3('uAt', new Vector3(c.x, c.y, c.z));
      q.setVector3('uMid', new Vector3(snap(c.x), 0, snap(c.z)));
      q.setFloat('uCurve', 0.5 / R);
      q.setVector2('uPat', { x: wrap(this.origin[0]), y: wrap(this.origin[1]) });
      q.setVector3('uCenter', this.home.pos.subtract(focus));
    }
    return true;
  }
  /** Where to work the surf and the lips: a little out to sea from the camera, so that the breaking zone is inside. */
  _seaward(c: { x: number; z: number }) {
    let x = 0,
      z = 0,
      k = 0;
    for (let j = -60; j <= 60; j += 12)
      for (let i = -60; i <= 60; i += 12) {
        const a = Math.round((c.x + i + HALF) / CELL),
          b = Math.round((c.z + j + HALF) / CELL);
        if (a >= 0 && b >= 0 && a < SIZE && b < SIZE && this.bathy.data[b * SIZE + a] > 0.3) {
          x += i;
          z += j;
          k++;
        }
      }
    const l = Math.hypot(x, z) / (k || 1),
      out = k ? Math.min(35, l * 1.6) / (Math.hypot(x, z) || 1) : 0;
    return { x: c.x + x * out, z: c.z + z * out };
  }
  _near(focus: Vector3, d: Vector3, tide: number) {
    const q = d
      .scale(this.home.R + tide)
      .addInPlace(this.home.pos)
      .subtractInPlace(focus);
    return { x: q.x, y: q.y, z: q.z, w: R0 };
  }

  /** Height of the water above the sea at rest at a local place: what the mesh shows there. */
  _height(x: number, z: number) {
    const at = (rx: number, rz: number) => samplePosition(this.waves, this.bathy, rx, rz, this.time);
    let rx = x,
      rz = z,
      p = at(rx, rz);
    for (let i = 0; i < 2; i++) {
      rx += (x - p.x) * 0.8;
      rz += (z - p.z) * 0.8;
      p = at(rx, rz);
    }
    let y = p.y;
    const s = this.surf,
      i = Math.floor((x - s.x0) / s.cell),
      j = Math.floor((z - s.z0) / s.cell);
    if (s.version && i >= 0 && j >= 0 && i < s.n && j < s.n) {
      const w = s.packed.foam[4 * (j * 2 * s.m + i * 2) + 3] / 255;
      y += (s.packed.state[4 * (j * s.n + i)] - y) * w;
    }
    return y;
  }
  /** Lifts a spot on the flat water to the wave there, for who walks, swims, drives or floats. False: not in reach of the near sea. */
  lift(g: SeaGround, d: Vector3) {
    if (!this.on) return false;
    const c = this._local(d.scale(g.r)),
      F = this.frame;
    if (!F || Math.abs(c.x) > HALF - 4 || Math.abs(c.z) > HALF - 4) return false;
    const cam = this.scene.activeCamera;
    if (!cam) return false;
    const e = 0.6,
      h = this._height(c.x, c.z),
      hx = this._height(c.x + e, c.z),
      hz = this._height(c.x, c.z + e);
    g.r += h;
    g.n = d
      .subtract(F.e.scale((hx - h) / e))
      .subtractInPlace(F.n.scale((hz - h) / e))
      .normalize();
    return true;
  }
}
