// Hypersonic entry: the looks. Reads a ReentrySim (reentry.js) and draws the bow shock and plasma (ray marched in the frame of the
// stream), the glowing hull, the trail left in the air, the flakes of the heat shield, the light it all throws, and the haze behind.
// Everything is placed in the render (floating origin) frame: render = planet-relative + (shipRender - shipRel).

import type { Camera } from '@babylonjs/core/Cameras/camera.js';
import { PointLight } from '@babylonjs/core/Lights/pointLight.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess.js';
import {
  Color3,
  Constants,
  Effect,
  Mesh,
  MeshBuilder,
  Quaternion,
  RawTexture,
  type Scene,
  ShaderMaterial,
  Texture,
  type TransformNode,
  Vector2,
  Vector3,
  Vector4,
  VertexBuffer,
  VertexData,
} from '../core/babylon.ts';
import { clamp, smooth } from '../core/math.ts';
import { vec } from '../flight/math.ts';
import { NOISE as VALUE_NOISE } from './plume.ts';
import {
  adaptExposure,
  flowBasis,
  proxySpheres,
  type ReentrySim,
  rotate,
  shipProxy,
  shockField,
  shockShape,
  Trail,
} from './reentry.ts';
import type { Capsule, FlowBasis, Palette, ShockField, Sphere, Vec3 } from './types.ts';

export const QUALITY = { steps: 72, field: 64, sparks: 384, trail: 160, haze: true, near: 60, far: 1400 };
/** Art direction. standoff widens the true shock distance, which would be centimetres here. */
export const ART = {
  gain: 1,
  standoff: 5,
  filaments: 1,
  wake: 1,
  wakeLength: 34,
  trail: 1,
  trailLife: 2.6,
  hull: 1,
  sparks: 1,
  lights: 1,
  haze: 1,
};

const MAXC = 20,
  MAXT = 48; // capsules, and vec4s of patch temperatures
const NOISE = `${VALUE_NOISE}
float sq(float x){ return x * x; } // pow() of a negative number is undefined`;
// The same logarithmic depth as Babylon's own materials, so solids hide the glow that is behind them.
const DEPTH = (w: string) => `gl_FragDepthEXT = log2(1. + max(.01, ${w})) * uLogC * .5;`;

// ---------- the gas round the ship ----------
Effect.ShadersStore.reentryGasVertexShader = `precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; uniform vec3 uLo, uSize; varying vec3 vP;
void main(){ vP = uLo + (position + .5) * uSize; gl_Position = worldViewProjection * vec4(position, 1.); }`;

Effect.ShadersStore.reentryGasFragmentShader = `precision highp float; varying vec3 vP;
uniform sampler2D uEnv;
uniform vec3 uEye, uFwd, uE1, uE2, uU, uLo, uSize;
uniform vec4 uField; // min, span, tip of the shock, texels
uniform vec4 uGas;   // intensity, hot (0..1), time, flow phase
uniform vec4 uTail;  // rearmost point, reach, wake length, filaments
uniform vec2 uWing;  // the wings' direction across the flow
uniform vec4 uCapA[${MAXC}], uCapB[${MAXC}]; uniform float uFlat[${MAXC}];
uniform vec3 uCore, uShock, uPlasma, uOuter, uWake;
uniform float uSteps, uLogC, uCount, uInside;
${NOISE}
float body(vec3 p){
  float d = 1e3;
  for (int i = 0; i < ${MAXC}; i++) {
    if (float(i) >= uCount) break;
    vec3 pa = p - uCapA[i].xyz, ba = uCapB[i].xyz - uCapA[i].xyz; float f = uFlat[i]; pa.y /= f; ba.y /= f;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
    d = min(d, (length(pa - ba * h) - mix(uCapA[i].w, uCapB[i].w, h)) * f);
  }
  return d;
}
void main(){
  vec3 ro = uEye, rd = vP - uEye; float far = length(rd); rd /= far;
  vec3 inv = 1. / (rd + vec3(1e-6)), a0 = (uLo - ro) * inv, a1 = (uLo + uSize - ro) * inv, lo3 = min(a0, a1);
  float t = max(0., max(lo3.x, max(lo3.y, lo3.z)));
  float I = uGas.x, hot = uGas.y, time = uGas.z, phase = uGas.w, tail = uTail.x, reach = uTail.y;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); // interleaved gradient noise: even, not speckled
  // Coarser as the budget gets smaller, so that the march always reaches the far side.
  float fine = 72. / uSteps;
  t += jitter * .5 * fine;
  vec3 col = vec3(0.); float first = -1.; bool outside = false;
  for (int i = 0; i < 120; i++) {
    if (float(i) >= uSteps * 1.6 || t > far) break;
    vec3 x = ro + rd * t;
    vec4 env = texture2D(uEnv, (x.xy - uField.x) / uField.y * ((uField.w - 1.) / uField.w) + .5 / uField.w);
    float U = env.r, B = env.g, L = env.b;
    float d = U - x.z, behind = tail + 2. - x.z, inBox = step(abs(x.x - uLo.x - uSize.x * .5), uSize.x * .5);
    float sd = 9.;
    vec3 ps = uE1 * x.x + uE2 * x.y + uU * x.z;
    if (d > -1.5 && x.z > tail - 3. && L < 5.) { sd = body(ps); if (sd < 0.) { if (outside) break; } else outside = true; }
    float ds = clamp(min(abs(d - .35) * .55, sd * .6) + .12, .2, .9) * fine;
    if (d < -1.5) ds = clamp(-d * .5, .4, 3.) * fine;
    if (behind > 4.) ds = clamp(behind * .09, .7, 3.) * fine;
    vec3 e = vec3(0.);
    float back = max(uField.z - U, 0.), att = exp(-back / 13.);
    // The edge of the box fades away, so it never shows.
    vec2 edge = smoothstep(vec2(0.), vec2(4.), min(x.xy - uLo.xy, uLo.xy + uSize.xy - x.xy));
    float soft = edge.x * edge.y;
    if (d > -1.5 && behind < 22.) {
      float tailFade = 1. - smoothstep(0., 22., behind);
      // Flow noise: stretched along the stream and carried down it.
      float n = noise(vec3(x.xy * .8, x.z * .28 + phase));
      // The shock itself: a thin, steady sheet, standing off the front and leaning back round the sides.
      float w = .22 + .028 * back, sh = exp(-sq((d - .3) / w)) + .18 * exp(-max(d, 0.) / (1.2 + .12 * back)) * step(0., d);
      e += mix(uShock, uCore, hot * att * att) * sh * att * att * (.9 + .2 * n) * (.75 + .7 * att * att) * smoothstep(tail - 4., tail + 6., U) * tailFade;
      if (d > 0.) {
        // A faint veil through the whole shock layer: what the crew see outside their windows.
        e += mix(uPlasma, uShock, .5) * exp(-d / 3.5) * att * att * (.035 - .02 * uInside);
        // Gas squeezed between the shock and whatever faces the stream.
        float h = x.z - B, on = smoothstep(1.2, -.4, L);
        float comp = on * smoothstep(-.3, .25, h) * exp(-max(h, 0.) / (.55 + .05 * back)) * att;
        e += mix(uPlasma, uCore, clamp(hot * exp(-back / 5.) * (1.1 - h * .25), 0., 1.)) * comp * (.75 + .5 * n) * 1.15;
        // The boundary layer clinging to the hull, thinner in its lee.
        float n2 = noise(vec3(x.xy * 2.1 + n, x.z * .5 + phase * 1.9));
        float lee = smoothstep(-2.5, .3, h);
        float cling = exp(-max(sd, 0.) / .38) * smoothstep(0., .5, d) * mix(.1, .5, lee) * (.25 + 1.5 * n2 * n2);
        e += mix(uOuter, uPlasma, exp(-max(sd, 0.) * 2.)) * cling * exp(-back / 20.) * .5 * tailFade;
        // Filaments torn off round the sides, their turbulence growing downstream.
        float turb = smoothstep(2., 20., back);
        vec2 curl = vec2(noise(vec3(x.xy * .45, x.z * .12 + phase * .5) + vec3(0., 7.3, 0.)), -noise(vec3(x.xy * .45, x.z * .12 + phase * .5) + vec3(5.1, 0., 0.))) + vec2(-.5, .5);
        vec2 q = x.xy * .95 + curl * (.6 + 3.2 * turb);
        float f = 1. - abs(2. * noise(vec3(q, x.z * .045 + phase * .25)) - 1.); f *= f; f *= f * f;
        float shell = exp(-abs(L - .5 - 1.3 * turb) / (.8 + 1.4 * turb)) * smoothstep(-.3, .6, L);
        e += mix(uPlasma, uOuter, smoothstep(1., 14., back)) * f * shell * smoothstep(0., 1.4, d) * exp(-back / 17.) * uTail.w * .5 * tailFade;
      }
    }
    // The near wake: two counter-rotating vortices off the wings and a ragged core, carried along the flow and never with the ship's nose.
    if (behind > -3. && uTail.z > 0.) {
      float w = max(behind, 0.), R = reach * .3 + w * .11;
      float along = x.z * .11 + phase * .7;
      vec2 side = uWing * reach * .34 * exp(-w / 60.), p1 = x.xy - side, p2 = x.xy + side;
      float spin = w * .17 + time * 2.3;
      mat2 m1 = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)), m2 = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
      float v1 = exp(-dot(p1, p1) / (R * R * .22)), v2 = exp(-dot(p2, p2) / (R * R * .22)), c = exp(-dot(x.xy, x.xy) / (R * R));
      float n1 = noise(vec3(m1 * p1 * .75, along)), n3 = noise(vec3(m2 * p2 * .75 + 19., along)), n0 = noise(vec3(x.xy * .5 - vec2(time, 0.) * .6, along * 1.7));
      float g = v1 * n1 * n1 * n1 + v2 * n3 * n3 * n3 + c * n0 * n0 * n0 * .7;
      float fade = smoothstep(-3., 3., behind) * exp(-w / (uTail.z * .45)) * (1. - smoothstep(uTail.z * .6, uTail.z, w));
      e += mix(uPlasma, mix(uWake, uOuter, .5), smoothstep(2., uTail.z * .6, w)) * g * fade * 1.1;
    }
    // Close to the eye it fades, so a camera inside is not blinded.
    e *= soft * ds * mix(smoothstep(0., 2.5, t), .22 * smoothstep(0., 2., t), uInside) * I;
    col += e;
    if (first < 0. && dot(col, vec3(.33)) > .012) first = t;
    t += ds;
  }
  if (first < 0.) discard;
  gl_FragColor = vec4(col, 1.);
  ${DEPTH('first * dot(rd, uFwd)')}
}`;

// ---------- the hull: its own heat, and the gas licking the windward faces ----------
Effect.ShadersStore.reentryHullVertexShader = `precision highp float; attribute vec3 position, normal; attribute vec4 patchMix;
uniform mat4 world, viewProjection; uniform vec4 uT[${MAXT}]; varying vec3 vP, vN, vW; varying float vT, vZ;
float temp(float i){ int k = int(i + .5); vec4 v = uT[k / 4]; int j = k - (k / 4) * 4; return j == 0 ? v.x : j == 1 ? v.y : j == 2 ? v.z : v.w; }
void main(){
  vP = position; vN = normal;
  vT = temp(patchMix.x) * patchMix.z + temp(patchMix.y) * patchMix.w;
  vec4 w = world * vec4(position + normal * .012, 1.); vW = w.xyz;
  gl_Position = viewProjection * w; vZ = gl_Position.w;
}`;
Effect.ShadersStore.reentryHullFragmentShader = `precision highp float; varying vec3 vP, vN, vW; varying float vT, vZ;
uniform vec3 uU, uCore, uPlasma, uOuter; uniform vec4 uGas; uniform vec3 uE1, uE2; uniform float uLogC, uHull;
${NOISE}
void main(){
  vec3 n = normalize(vN);
  float c = dot(n, uU), I = uGas.x, phase = uGas.w;
  // Incandescence from the temperature alone: nothing below about 800 K, then red, orange, yellow white. It stays when the gas is gone.
  float mott = .75 + .5 * noise(vP * 2.7) * noise(vP * 7.3) * 1.8;
  float T = vT * (.93 + .14 * noise(vP * 1.3));
  float k = max(T - 780., 0.) / 1100.;
  vec3 glow = mix(vec3(1., .045, .004), vec3(1., .26, .025), smoothstep(1050., 1550., T));
  glow = mix(glow, vec3(1., .66, .34), smoothstep(1650., 2300., T));
  vec3 col = glow * min(pow(k, 2.1), 1.35) * 1.25 * mott * uHull;
  // The gas over the skin, streaming away from the stagnation side.
  vec3 q = vec3(dot(vP, uE1) * 2.2, dot(vP, uE2) * 2.2, dot(vP, uU) * .35 + phase * 2.);
  float s = noise(q) * .65 + noise(q * 2.3) * .35;
  float wind = max(c, 0.), graze = exp(-sq((c - .08) * 3.));
  float gas = pow(wind, 2.2) * (.5 + s) * .5 + graze * pow(s, 4.) * 1.6;
  col += mix(mix(uOuter, uPlasma, wind), uCore, pow(wind, 5.) * uGas.y) * gas * I * .55;
  if (dot(col, vec3(1.)) < .004) discard;
  gl_FragColor = vec4(col, 1.);
  ${DEPTH('vZ')}
}`;

// ---------- the trail left in the air ----------
Effect.ShadersStore.reentryTrailVertexShader = `precision highp float; attribute vec3 position; attribute vec4 info; uniform mat4 viewProjection; varying vec4 vI; varying float vZ;
void main(){ vI = info; gl_Position = viewProjection * vec4(position, 1.); vZ = gl_Position.w; }`;
Effect.ShadersStore.reentryTrailFragmentShader = `precision highp float; varying vec4 vI; varying float vZ; // alpha, age 0..1, side -1..1, metres along the trail
uniform vec3 uPlasma, uOuter, uWake; uniform float uTime, uLogC;
${NOISE}
void main(){
  float s = vI.z, age = vI.y, run = vI.w;
  vec3 p = vec3(run * .035, s * 2.2, uTime * .7 + age * 3.);
  float warp = noise(p * .7) - .5;
  float n = noise(p * vec3(1., 1.3, 1.) + warp * 2.) * .65 + noise(p * vec3(3.1, 2.7, 2.) - warp) * .35;
  float body = exp(-sq((s + warp * (.5 + age)) * 1.9)) * max(0., 1. - s * s);
  float a = body * (n * n * .85 + .15) * 14. * vI.x;
  if (a < .003) discard;
  vec3 col = mix(uPlasma, uWake, smoothstep(0., .25, age)); col = mix(col, uOuter, smoothstep(.35, .95, age));
  gl_FragColor = vec4(col * a, 1.);
  ${DEPTH('vZ')}
}`;

// ---------- flakes of the heat shield, moved on the graphics card ----------
Effect.ShadersStore.reentrySparkVertexShader = `precision highp float; attribute vec3 position, v0, vEnd; attribute vec4 info; // corner x, y, born, life
uniform mat4 viewProjection; uniform vec3 uOffset, uShipVel, uCam; uniform float uTime; varying vec2 vC; varying float vK, vZ;
void main(){
  float age = uTime - info.z, k = age / max(info.w, .001);
  if (k >= 1. || k < 0.) { gl_Position = vec4(2., 2., 2., 1.); vC = vec2(0.); vK = 1.; vZ = 1.; return; }
  float drag = 2.2, e = exp(-drag * age);
  vec3 p = position + vEnd * age + (v0 - vEnd) * (1. - e) / drag + uOffset;
  vec3 rel = vEnd + (v0 - vEnd) * e - uShipVel;
  vec3 axis = normalize(rel + 1e-4), view = normalize(p - uCam), side = normalize(cross(axis, view));
  float r = .035, l = r + min(length(rel) * .007, 1.6);
  p += side * info.x * r + axis * info.y * l;
  vC = info.xy; vK = k; gl_Position = viewProjection * vec4(p, 1.); vZ = gl_Position.w;
}`;
Effect.ShadersStore.reentrySparkFragmentShader = `precision highp float; varying vec2 vC; varying float vK, vZ; uniform float uLogC;
void main(){
  float a = max(0., 1. - dot(vC, vC)) * (1. - vK * vK);
  vec3 col = mix(vec3(1., .8, .5), vec3(1., .22, .02), smoothstep(0., .45, vK)); col = mix(col, vec3(.35, .02, 0.), smoothstep(.45, 1., vK));
  gl_FragColor = vec4(col * a * 3.2 * (1. - .6 * vK), 1.);
  ${DEPTH('vZ')}
}`;

// ---------- from far away: one soft glow ----------
Effect.ShadersStore.reentryFarVertexShader = `precision highp float; attribute vec3 position; uniform mat4 viewProjection; uniform vec3 uPos, uRight, uUp; uniform float uR; varying vec2 vC; varying float vZ;
void main(){ vC = position.xy * 2.; vec3 p = uPos + (uRight * position.x + uUp * position.y) * uR * 2.; gl_Position = viewProjection * vec4(p, 1.); vZ = gl_Position.w; }`;
Effect.ShadersStore.reentryFarFragmentShader = `precision highp float; varying vec2 vC; varying float vZ; uniform vec3 uPlasma, uCore; uniform float uI, uLogC;
void main(){ float r = dot(vC, vC), a = max(0., 1. - r); gl_FragColor = vec4(mix(uPlasma, uCore, a * a * a) * a * a * uI * 1.4, 1.); ${DEPTH('vZ')} }`;

// ---------- hot air behind bends the light ----------
Effect.ShadersStore.reentryHazeFragmentShader = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler; uniform vec4 uSeg, uHaze; // radii at both ends, strength, time
uniform float uAspect;
${NOISE}
void main(){
  vec2 p = vec2(vUV.x * uAspect, vUV.y), a = uSeg.xy, d = uSeg.zw - a, off = vec2(0.);
  float h = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0., 1.), r = mix(uHaze.x, uHaze.y, h), m = length(p - a - d * h) / max(r, 1e-4);
  if (m < 1. && uHaze.z > 0.) {
    float w = (1. - m * m) * (1. - m * m) * smoothstep(.05, .3, h) * (1. - h * h) * uHaze.z;
    vec2 q = (p - a) / max(r, .02) * 4.; vec3 f = vec3(q - normalize(d + 1e-5) * uHaze.w * 16., uHaze.w * 3.);
    off = (vec2(noise(f), noise(f + 17.3)) - .5) * w * min(r, .15) * .16;
  }
  gl_FragColor = texture2D(textureSampler, clamp(vUV + vec2(off.x / uAspect, off.y), 0., 1.));
}`;

const additive = (
  scene: Scene,
  name: string,
  shaderName: string,
  attributes: string[],
  uniforms: string[],
  samplers: string[] = [],
) => {
  const m = new ShaderMaterial(
    name,
    scene,
    { vertex: shaderName, fragment: shaderName },
    { attributes, uniforms, samplers, needAlphaBlending: true },
  );
  m.alphaMode = Constants.ALPHA_ADD;
  m.disableDepthWrite = true;
  return m;
};
const loose = (mesh: Mesh) => {
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setEnabled(false);
  return mesh;
};
const logC = (camera: Camera) => 2 / Math.log2(camera.maxZ + 1);

const PALETTE_UNIFORMS = [
  ['core', 'uCore'],
  ['shock', 'uShock'],
  ['plasma', 'uPlasma'],
  ['outer', 'uOuter'],
  ['wake', 'uWake'],
] as const;

export class ReentryFx {
  declare scene: Scene;
  declare camera: Camera;
  declare sim: ReentrySim;
  declare shipRoot: TransformNode;
  declare hullRoot: TransformNode;
  declare quality: typeof QUALITY;
  declare art: typeof ART;
  declare time: number;
  declare phase: number;
  declare exposure: number;
  /** What the shock field was worked out for. */
  declare fieldAt: { dir: Vec3; standoff: number; angle: number; basis: FlowBasis; time: number } | null;
  declare shipVel: Vec3;
  proxy: Capsule[];
  spheres: Sphere[];
  glow: { intensity: number; color: Color3; position: Vector3 };
  trail: Trail;
  hazeOn: boolean;
  palette?: Palette;
  world?: string;
  /** The two directions of the shock field, in the world. */
  E?: Vec3[];
  field!: ShockField;
  env!: RawTexture;
  gas!: Mesh;
  gasTurn!: Quaternion;
  gasMat!: ShaderMaterial;
  shell!: Mesh;
  shellMat!: ShaderMaterial;
  temps!: number[];
  trailMesh!: Mesh;
  trailMat!: ShaderMaterial;
  tPos!: Float32Array;
  tInfo!: Float32Array;
  sparkMesh!: Mesh;
  sparkMat!: ShaderMaterial;
  sparks!: {
    p: Float32Array;
    v0: Float32Array;
    vEnd: Float32Array;
    info: Float32Array;
    next: number;
    carry: number;
    anchor: Vec3 | null;
    last: number;
  };
  farMesh!: Mesh;
  farMat!: ShaderMaterial;
  lights!: PointLight[];
  haze?: PostProcess;
  hazeAt?: { from: Vector3; to: Vector3; radius: number; strength: number };
  /** shipRoot: the ship's TransformNode; its direct child meshes get the glowing shell. sim: a ReentrySim for the same ship. */
  constructor(
    scene: Scene,
    camera: Camera,
    {
      sim,
      shipRoot,
      hullRoot = shipRoot,
      proxy = shipProxy(),
      quality = {},
      art = {},
    }: {
      sim: ReentrySim;
      shipRoot: TransformNode;
      hullRoot?: TransformNode;
      proxy?: Capsule[];
      quality?: Partial<typeof QUALITY>;
      art?: Partial<typeof ART>;
    },
  ) {
    Object.assign(this, {
      scene,
      camera,
      sim,
      shipRoot,
      hullRoot,
      quality: { ...QUALITY, ...quality },
      art: { ...ART, ...art },
      time: 0,
      phase: 0,
      exposure: 1,
      fieldAt: null,
      shipVel: [0, 0, 0],
    });
    this.proxy = proxy.slice(0, MAXC);
    this.spheres = proxySpheres(this.proxy);
    this.glow = { intensity: 0, color: new Color3(), position: new Vector3() };
    this.trail = new Trail(this.quality.trail);
    this._gas();
    this._shell();
    this._trail();
    this._sparks();
    this._far();
    this._lights();
    if (this.quality.haze) this._haze();
    this.hazeOn = false; // whether the haze pass has anything to do (the game attaches it only then)
  }

  _gas() {
    const s = this.scene,
      n = this.quality.field;
    this.field = { data: new Float32Array(n * n * 4), size: n, min: 0, span: 0, tip: 0, smin: 0, smax: 0, reach: 0 };
    this.env = RawTexture.CreateRGBATexture(
      this.field.data,
      n,
      n,
      s,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_FLOAT,
    );
    this.env.wrapU = this.env.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.gas = loose(MeshBuilder.CreateBox('reentryGas', { size: 1 }, s));
    this.gasTurn = new Quaternion();
    this.gas.rotationQuaternion = this.gasTurn;
    this.gasMat = additive(
      s,
      'reentryGas',
      'reentryGas',
      ['position'],
      [
        'worldViewProjection',
        'uEye',
        'uFwd',
        'uE1',
        'uE2',
        'uU',
        'uLo',
        'uSize',
        'uField',
        'uGas',
        'uTail',
        'uWing',
        'uCapA',
        'uCapB',
        'uFlat',
        'uCore',
        'uShock',
        'uPlasma',
        'uOuter',
        'uWake',
        'uSteps',
        'uLogC',
        'uCount',
        'uInside',
      ],
      ['uEnv'],
    );
    const m = this.gasMat;
    m.backFaceCulling = true;
    m.cullBackFaces = false;
    m.setTexture('uEnv', this.env);
    this.gas.material = m;
    const a: number[] = [],
      b: number[] = [],
      f: number[] = [];
    for (let i = 0; i < MAXC; i++) {
      const c: Capsule = this.proxy[i] ?? { a: [0, 0, 0], b: [0, 0, 1], ra: 0, rb: 0, flat: 1 };
      a.push(...c.a, c.ra);
      b.push(...c.b, c.rb);
      f.push(c.flat);
    }
    m.setArray4('uCapA', a);
    m.setArray4('uCapB', b);
    m.setFloats('uFlat', f);
    m.setFloat('uCount', this.proxy.length);
  }

  /** Another ship under the same root: the shell takes the shape of its meshes. `hull` holds them, untransformed. */
  refit(hull: TransformNode) {
    this.shell.material?.dispose();
    this.shell.dispose();
    this.hullRoot = hull;
    this._shell();
    this.receive(hull.getChildMeshes());
  }

  /** A shell over the ship's own meshes; every vertex takes the temperature of its two nearest patches. */
  _shell() {
    const patches = this.sim.hull.patches,
      positions: number[] = [],
      normals: number[] = [],
      indices: number[] = [],
      mixes: number[] = [];
    for (const src of this.hullRoot.getChildMeshes(true)) {
      if (
        !src.getTotalVertices() ||
        ['glass', 'window', 'flame'].includes(src.material?.name ?? '') ||
        src.name === 'flame'
      )
        continue;
      const p = src.getVerticesData(VertexBuffer.PositionKind),
        n = src.getVerticesData(VertexBuffer.NormalKind),
        own = src.getIndices(),
        base = positions.length / 3;
      if (!p || !n || !own) throw new Error(`no geometry on ${src.name}`);
      for (const i of own) indices.push(i + base);
      for (let i = 0; i < p.length; i += 3) {
        positions.push(p[i], p[i + 1], p[i + 2]);
        normals.push(n[i], n[i + 1], n[i + 2]);
        let a = 0,
          b = 0,
          da = Infinity,
          db = Infinity;
        for (let k = 0; k < patches.length; k++) {
          const q = patches[k],
            x = p[i] - q.p[0],
            y = p[i + 1] - q.p[1],
            z = p[i + 2] - q.p[2];
          const d = x * x + y * y + z * z + 6 * (1 - n[i] * q.n[0] - n[i + 1] * q.n[1] - n[i + 2] * q.n[2]);
          if (d < da) {
            b = a;
            db = da;
            a = k;
            da = d;
          } else if (d < db) {
            b = k;
            db = d;
          }
        }
        const wa = 1 / (da + 0.3) ** 2,
          wb = 1 / (db + 0.3) ** 2;
        mixes.push(a, b, wa / (wa + wb), wb / (wa + wb));
      }
    }
    this.shell = loose(new Mesh('reentryHull', this.scene));
    const v = new VertexData();
    v.positions = positions;
    v.normals = normals;
    v.indices = indices;
    v.applyToMesh(this.shell);
    this.shell.setVerticesData('patchMix', mixes, false, 4);
    this.shell.parent = this.shipRoot;
    this.shellMat = additive(
      this.scene,
      'reentryHull',
      'reentryHull',
      ['position', 'normal', 'patchMix'],
      ['world', 'viewProjection', 'uT', 'uU', 'uCore', 'uPlasma', 'uOuter', 'uGas', 'uE1', 'uE2', 'uLogC', 'uHull'],
    );
    const m = this.shellMat;
    m.zOffset = -2;
    this.shell.material = m;
    this.temps = new Array(MAXT * 4).fill(0);
  }

  _trail() {
    const n = this.quality.trail + 1;
    this.trailMesh = loose(new Mesh('reentryTrail', this.scene));
    const m = this.trailMesh;
    this.tPos = new Float32Array(n * 6);
    this.tInfo = new Float32Array(n * 8);
    const indices: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const v = new VertexData();
    v.positions = this.tPos;
    v.indices = indices;
    v.applyToMesh(m, true);
    m.setVerticesData('info', this.tInfo, true, 4);
    this.trailMat = additive(
      this.scene,
      'reentryTrail',
      'reentryTrail',
      ['position', 'info'],
      ['viewProjection', 'uPlasma', 'uOuter', 'uWake', 'uTime', 'uLogC'],
    );
    const mat = this.trailMat;
    mat.backFaceCulling = false;
    m.material = mat;
  }

  _sparks() {
    const n = this.quality.sparks;
    this.sparkMesh = loose(new Mesh('reentrySparks', this.scene));
    const m = this.sparkMesh;
    this.sparks = {
      p: new Float32Array(n * 12),
      v0: new Float32Array(n * 12),
      vEnd: new Float32Array(n * 12),
      info: new Float32Array(n * 16),
      next: 0,
      carry: 0,
      anchor: null,
      last: -1e9,
    };
    const d = this.sparks,
      indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = i * 4;
      indices.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
    const v = new VertexData();
    v.positions = d.p;
    v.indices = indices;
    v.applyToMesh(m, true);
    m.setVerticesData('v0', d.v0, true, 3);
    m.setVerticesData('vEnd', d.vEnd, true, 3);
    m.setVerticesData('info', d.info, true, 4);
    this.sparkMat = additive(
      this.scene,
      'reentrySpark',
      'reentrySpark',
      ['position', 'v0', 'vEnd', 'info'],
      ['viewProjection', 'uOffset', 'uShipVel', 'uCam', 'uTime', 'uLogC'],
    );
    const mat = this.sparkMat;
    mat.backFaceCulling = false;
    m.material = mat;
  }

  _far() {
    this.farMesh = loose(MeshBuilder.CreatePlane('reentryFar', { size: 1 }, this.scene));
    const m = this.farMesh;
    this.farMat = additive(
      this.scene,
      'reentryFar',
      'reentryFar',
      ['position'],
      ['viewProjection', 'uPos', 'uRight', 'uUp', 'uR', 'uPlasma', 'uCore', 'uI', 'uLogC'],
    );
    this.farMat.backFaceCulling = false;
    m.material = this.farMat;
  }

  /** Two lights: one in the hot gas ahead, which lights whatever faces the stream (the cockpit too), one in the wake. */
  _lights() {
    this.lights = (
      [
        [70, 'reentryFront'],
        [110, 'reentryBack'],
      ] as const
    ).map(([range, name]) => {
      const l = new PointLight(name, new Vector3(), this.scene);
      l.range = range;
      l.intensity = 0;
      l.specular = new Color3(0.2, 0.2, 0.2);
      return l;
    });
    this.receive(this.shipRoot.getChildMeshes());
  }
  /** Materials take few lights: makes room on these meshes for the two of the plasma. */
  receive(meshes: AbstractMesh[]) {
    for (const m of meshes)
      if (m.material && 'maxSimultaneousLights' in m.material) {
        m.material.maxSimultaneousLights = 8;
        for (const l of this.lights) if (!l.includedOnlyMeshes.includes(m)) l.includedOnlyMeshes.push(m);
      }
  } // only these meshes pay for the two lights

  _haze() {
    const scene = this.scene,
      camera = this.camera,
      seg = new Vector4(),
      r = new Vector4(),
      a = new Vector3(),
      b = new Vector3();
    this.haze = new PostProcess('reentryHaze', 'reentryHaze', ['uSeg', 'uHaze', 'uAspect'], null, 1, camera);
    const pp = this.haze;
    pp.onApply = (effect) => {
      const engine = scene.getEngine(),
        aspect = engine.getRenderWidth() / engine.getRenderHeight(),
        view = camera.getViewMatrix(),
        proj = camera.getProjectionMatrix(),
        h = this.hazeAt;
      let strength = 0;
      if (h && h.strength > 0.01) {
        Vector3.TransformCoordinatesToRef(h.from, view, a);
        Vector3.TransformCoordinatesToRef(h.to, view, b);
        const near = camera.minZ * 4;
        if (a.z > near || b.z > near) {
          if (a.z < near) Vector3.LerpToRef(a, b, (near - a.z) / (b.z - a.z), a);
          if (b.z < near) Vector3.LerpToRef(b, a, (near - b.z) / (a.z - b.z), b);
          const f = 0.5 * proj.m[5];
          seg.set(
            ((a.x / a.z) * proj.m[0] * 0.5 + 0.5) * aspect,
            (a.y / a.z) * f + 0.5,
            ((b.x / b.z) * proj.m[0] * 0.5 + 0.5) * aspect,
            (b.y / b.z) * f + 0.5,
          );
          r.set(
            Math.min(0.5, (h.radius / a.z) * f),
            Math.min(0.8, ((h.radius * 2.2) / b.z) * f),
            h.strength,
            this.time % 100,
          );
          strength = h.strength;
        }
      }
      if (!strength) r.set(0, 0, 0, 0);
      effect.setVector4('uSeg', seg);
      effect.setVector4('uHaze', r);
      effect.setFloat('uAspect', aspect);
    };
  }

  /** Forget the trail and the flakes: after a jump, or on another world. */
  reset() {
    this.fieldAt = null;
    this.exposure = 1;
    this.hazeOn = false;
    this.trail.reset();
    this.sparks.info.fill(0);
    this.sparks.anchor = null;
    this.sparks.last = -1e9;
    this.sparkMesh.updateVerticesData('info', this.sparks.info);
  }

  /**
   * After sim.step. shipRender: the ship in render coordinates. shipRel: the ship relative to the planet's centre (game axes).
   * q: the ship's rotation. visible: false hides everything (on foot indoors, menus).
   */
  update(
    dt: number,
    {
      shipRender,
      shipRel,
      q,
      visible = true,
    }: { shipRender: Vector3; shipRel: Vector3; q: Quaternion; visible?: boolean },
  ) {
    const { sim, camera, art, quality } = this,
      flow = sim.flow,
      cfg = sim.cfg;
    if (!flow) return;
    if (this.world !== cfg?.name) {
      this.world = cfg?.name;
      this.reset();
    }
    this.time += dt;
    const I = flow.intensity * art.gain,
      hot = smooth(0.55, 1.15, flow.intensity);
    // How fast the noise is carried along: with the stream, slowed so that the eye can follow it.
    this.phase = (this.phase + dt * (2 + flow.speed * 0.0016)) % 1000;
    const pal = cfg?.palette ?? this.palette;
    if (pal) this.palette = pal;
    this.exposure = adaptExposure(
      this.exposure,
      visible ? I * (camera.globalPosition.subtract(shipRender).length() < 200 ? 1 : 0.2) : 0,
      dt,
    );
    const offset: Vec3 = [shipRender.x - shipRel.x, shipRender.y - shipRel.y, shipRender.z - shipRel.z];
    const camDist = Vector3.Distance(camera.globalPosition, shipRender),
      lc = logC(camera);
    const dirS = sim.dirShip,
      basis = flowBasis(dirS),
      V = (v: Vec3) => new Vector3(...v);
    const E1 = rotate(basis.e1, q),
      E2 = rotate(basis.e2, q),
      U = flow.dir;
    const on = visible && I > 0.004;
    // The shock: worked out again only when the stream or the regime changed.
    if (on && cfg) {
      const shape = shockShape(sim.tuning.noseRadius, flow.mach, cfg.gamma, flow.dissociation),
        at = this.fieldAt;
      const turn = at ? at.dir[0] * dirS[0] + at.dir[1] * dirS[1] + at.dir[2] * dirS[2] : 0;
      // While the flow keeps turning, at most 12 rebuilds a second: the march runs in the field's own frame meanwhile.
      if (
        !at ||
        turn < 0.99 ||
        (this.time - at.time > 0.08 &&
          (turn < 0.9998 ||
            Math.abs(at.standoff / shape.standoff - 1) > 0.05 ||
            Math.abs(at.angle / shape.angle - 1) > 0.05))
      ) {
        this.field = shockField(this.spheres, basis, shape, sim.tuning.noseRadius, {
          size: quality.field,
          wide: art.standoff,
          data: this.field.data,
        });
        this.env.update(this.field.data);
        this.fieldAt = { dir: [...dirS], standoff: shape.standoff, angle: shape.angle, basis, time: this.time };
      }
    }
    const F = this.field,
      near = on && camDist < quality.far && this.fieldAt;
    this.gas.setEnabled(!!near);
    if (near && this.fieldAt && pal) {
      // The march runs in the frame the field was made in.
      const fb = this.fieldAt.basis,
        e1 = rotate(fb.e1, q),
        e2 = rotate(fb.e2, q),
        u = rotate(fb.u, q),
        m = this.gasMat;
      const wake = art.wakeLength * art.wake * smooth(0.02, 0.8, flow.intensity);
      const ext = F.reach + 7,
        lo = new Vector3(-ext, -ext, F.smin - wake - 2),
        size = new Vector3(2 * ext, 2 * ext, F.tip + 2.5 - lo.z);
      Quaternion.RotationQuaternionFromAxisToRef(V(e1), V(e2), V(u), this.gasTurn);
      this.gas.position.copyFrom(shipRender).addInPlace(V(u).scaleInPlace(lo.z + size.z / 2));
      this.gas.scaling.copyFrom(size);
      const rel = camera.globalPosition.subtract(shipRender),
        fwd = camera.getDirection(Vector3.Forward()),
        to = (v: Vector3) => new Vector3(Vector3.Dot(v, V(e1)), Vector3.Dot(v, V(e2)), Vector3.Dot(v, V(u)));
      const wing = [1, 0, 0],
        wx = wing[0] * fb.e1[0] + wing[1] * fb.e1[1] + wing[2] * fb.e1[2],
        wy = wing[0] * fb.e2[0] + wing[1] * fb.e2[1] + wing[2] * fb.e2[2];
      // Is the eye within the shock layer (the cockpit, a camera close in)? Then the glow is all round it.
      const eye = to(rel),
        cell = (v: number) => Math.round(clamp((v - F.min) / F.span) * (F.size - 1)),
        k = (cell(eye.y) * F.size + cell(eye.x)) * 4;
      m.setFloat(
        'uInside',
        clamp(F.data[k] - eye.z + 0.5) * clamp(1.5 - F.data[k + 2] * 0.5) * smooth(F.smin - 3, F.smin, eye.z),
      );
      m.setVector3('uEye', eye);
      m.setVector3('uFwd', to(fwd));
      m.setVector3('uE1', V(fb.e1));
      m.setVector3('uE2', V(fb.e2));
      m.setVector3('uU', V(fb.u));
      m.setVector3('uLo', lo);
      m.setVector3('uSize', size);
      m.setVector4('uField', new Vector4(F.min, F.span, F.tip, F.size));
      m.setVector4('uGas', new Vector4(I, hot, this.time % 100, this.phase));
      m.setVector4('uTail', new Vector4(F.smin, F.reach, wake, art.filaments));
      m.setVector2('uWing', new Vector2(wx, wy));
      for (const [key, name] of PALETTE_UNIFORMS) m.setColor3(name, new Color3(...pal[key]));
      m.setFloat(
        'uSteps',
        clamp(Math.round(quality.steps * Math.sqrt(quality.near / Math.max(quality.near, camDist))), 20, 75),
      );
      m.setFloat('uLogC', lc);
    }
    // The hull: shown while anything on it is hot or the gas is on.
    const glowing = visible && camDist < quality.far && (I > 0.004 || (sim.hottest ?? 0) > 800);
    this.shell.setEnabled(glowing);
    if (glowing) {
      const m = this.shellMat,
        T = sim.hull.T;
      for (let i = 0; i < T.length && i < MAXT * 4; i++) this.temps[i] = T[i];
      m.setArray4('uT', this.temps);
      m.setVector3('uU', V(dirS));
      m.setVector3('uE1', V(basis.e1));
      m.setVector3('uE2', V(basis.e2));
      m.setVector4('uGas', new Vector4(I, hot, this.time % 100, this.phase));
      m.setFloat('uHull', art.hull);
      m.setFloat('uLogC', lc);
      const p: Pick<Palette, 'core' | 'plasma' | 'outer'> = this.palette ?? {
        core: [1, 1, 1],
        plasma: [1, 0.4, 0.2],
        outer: [0.6, 0.2, 0.5],
      };
      m.setColor3('uCore', new Color3(...p.core));
      m.setColor3('uPlasma', new Color3(...p.plasma));
      m.setColor3('uOuter', new Color3(...p.outer));
    }
    this._updateTrail(dt, shipRel, offset, I, visible, lc);
    this._updateSparks(dt, shipRel, offset, q, visible, lc);
    // Far away: a glow in place of the volume.
    const farOn = on && camDist > quality.far * 0.6;
    this.farMesh.setEnabled(farOn);
    if (farOn && pal) {
      const m = this.farMat,
        right = camera.getDirection(Vector3.Right()),
        up = camera.getDirection(Vector3.Up());
      m.setVector3('uPos', shipRender);
      m.setVector3('uRight', right);
      m.setVector3('uUp', up);
      m.setFloat('uR', Math.max(22, camDist * 0.004));
      m.setColor3('uPlasma', new Color3(...pal.plasma));
      m.setColor3('uCore', new Color3(...pal.core));
      m.setFloat('uI', I * smooth(quality.far * 0.6, quality.far * 1.1, camDist));
      m.setFloat('uLogC', lc);
    }
    // Light on the ship and on what is near.
    const p = this.palette,
      [front, back] = this.lights,
      flick = 1 + 0.05 * Math.sin(this.time * 31) + 0.03 * Math.sin(this.time * 53);
    const lamp = visible && p ? Math.min(I, 1.1) * art.lights * flick : 0;
    front.intensity = lamp * 0.5;
    back.intensity = lamp * 0.35;
    if (p) {
      front.diffuse.set(...vec((i) => p.plasma[i] * 0.8 + p.core[i] * 0.2));
      back.diffuse.set(...p.wake);
      this.glow.color.copyFrom(front.diffuse);
    }
    const tip = this.fieldAt ? F.tip : 18;
    front.position.copyFrom(shipRender).addInPlace(V(U).scaleInPlace(tip + 4));
    back.position.copyFrom(shipRender).addInPlace(V(U).scaleInPlace(-22));
    this.glow.intensity = lamp;
    this.glow.position.copyFrom(shipRender);
    if (this.haze) {
      const stern = shipRender.add(V(U).scale(-14));
      this.hazeAt = {
        from: stern,
        to: stern.add(V(U).scale(-55)),
        radius: 5,
        strength: visible ? art.haze * clamp(flow.heat / 5e5) : 0,
      };
      this.hazeOn = this.hazeAt.strength > 0.01;
    }
    this.E = [E1, E2];
  }

  _updateTrail(dt: number, shipRel: Vector3, offset: Vec3, I: number, visible: boolean, lc: number) {
    const { sim, art, camera, trail } = this,
      flow = sim.flow;
    if (!flow) return;
    const U = flow.dir;
    // The gas recombines faster where the air is thick: a shorter glow low down.
    const life = art.trailLife * clamp(Math.sqrt(3e-4 / (flow.rho + 3e-5)), 0.35, 1.6);
    const back = 20;
    trail.step(dt, {
      pos: [shipRel.x - U[0] * back, shipRel.y - U[1] * back, shipRel.z - U[2] * back],
      wind: sim.wind,
      strength: visible ? Math.min(1, I) * art.trail : 0,
      radius: 6,
      life,
      jump: Math.max(3000, flow.speed * 1.5),
    });
    const nodes = trail.nodes,
      n = nodes.length;
    this.trailMesh.setEnabled(visible && n > 2);
    const p = this.palette;
    if (!(visible && n > 2) || !p) return;
    const eye = camera.globalPosition,
      P = this.tPos,
      info = this.tInfo,
      max = P.length / 6;
    let px = 0,
      py = 0,
      pz = 1;
    for (let k = 0; k < max; k++) {
      const i = Math.min(k, n - 1),
        node = nodes[i],
        a = nodes[Math.max(0, i - 1)].pos,
        b = nodes[Math.min(n - 1, i + 1)].pos,
        w = node.wind;
      let tx = b[0] - a[0],
        ty = b[1] - a[1],
        tz = b[2] - a[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      // Turbulence pushes the old parts of the trail about, the more the older they are.
      const r = trail.radius(node),
        wob = r * 0.55 * Math.min(1, node.age * 2.5),
        s = node.run * 0.011;
      const x = node.pos[0] + offset[0] + wob * Math.sin(s * 1.7 + node.age * 2.1 + w[0]),
        y = node.pos[1] + offset[1] + wob * Math.sin(s * 2.3 + 2 - node.age * 1.7),
        z = node.pos[2] + offset[2] + wob * Math.sin(s * 1.3 + 4 + node.age * 1.3);
      let vx = x - eye.x,
        vy = y - eye.y,
        vz = z - eye.z;
      const vl = Math.hypot(vx, vy, vz) || 1;
      vx /= vl;
      vy /= vl;
      vz /= vl;
      const sx = ty * vz - tz * vy,
        sy = tz * vx - tx * vz,
        sz = tx * vy - ty * vx;
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 0.05) {
        px = sx / sl;
        py = sy / sl;
        pz = sz / sl;
      }
      // Seen end on, or right at the eye, a ribbon shows for what it is: fade it there.
      const alpha =
        k >= n || node.gap
          ? 0
          : trail.alpha(node) *
            smooth(0.02, 0.35, sl) *
            smooth(8, 60, vl) *
            (i === 0 ? 0 : 1) *
            smooth(0, 0.12, (n - 1 - i) / n + node.age / node.life);
      P.set([x - px * r, y - py * r, z - pz * r, x + px * r, y + py * r, z + pz * r], k * 6);
      const age = node.age / node.life;
      info.set([alpha, age, -1, node.run % 20000, alpha, age, 1, node.run % 20000], k * 8);
    }
    this.trailMesh.updateVerticesData(VertexBuffer.PositionKind, P);
    this.trailMesh.updateVerticesData('info', info);
    const m = this.trailMat;
    m.setColor3('uPlasma', new Color3(...p.plasma));
    m.setColor3('uOuter', new Color3(...p.outer));
    m.setColor3('uWake', new Color3(...p.wake));
    m.setFloat('uTime', this.time % 100);
    m.setFloat('uLogC', lc);
  }

  _updateSparks(dt: number, shipRel: Vector3, offset: Vec3, q: Quaternion, visible: boolean, lc: number) {
    const { sim, art } = this,
      d = this.sparks,
      max = d.p.length / 12,
      vel = sim.velocity,
      U = sim.flow?.dir ?? [0, 0, 1],
      shed = sim.hull.shed;
    d.carry += sim.ablated * 900 * art.sparks;
    let count = Math.min(24, Math.floor(d.carry));
    d.carry = Math.min(1, d.carry - count);
    if (!d.anchor || Math.hypot(shipRel.x - d.anchor[0], shipRel.y - d.anchor[1], shipRel.z - d.anchor[2]) > 30000) {
      // Single precision: positions are counted from a point near the ship, moved now and then.
      const next: Vec3 = [shipRel.x, shipRel.y, shipRel.z];
      if (d.anchor)
        for (let i = 0; i < d.p.length; i += 3) for (let k = 0; k < 3; k++) d.p[i + k] += d.anchor[k] - next[k];
      d.anchor = next;
      this.sparkMesh.updateVerticesData(VertexBuffer.PositionKind, d.p);
    }
    if (count > 0 && visible) {
      const sources: number[] = [];
      for (let i = 0; i < shed.length; i++) if (shed[i] > 0) sources.push(i);
      while (count-- > 0 && sources.length) {
        const i = sources[Math.floor(Math.random() * sources.length)],
          patch = sim.hull.patches[i],
          j = () => (Math.random() - 0.5) * 0.7;
        const local = rotate([patch.p[0] + j(), patch.p[1] + j(), patch.p[2] + j()], q),
          out = rotate(patch.n, q),
          slot = d.next;
        d.next = (d.next + 1) % max;
        // Born now: an earlier birth would carry it at orbital speed ahead of the ship. `back` spreads them along one frame's path instead.
        const born = this.time,
          life = 0.35 + Math.random() * 0.9,
          away = 4 + Math.random() * 10,
          slow = 40 + Math.random() * 110,
          back = slow * dt * Math.random();
        const end = vec((k) => vel[k] - U[k] * slow + j() * 30); // one flake, one path: the same for its four corners
        for (let c = 0; c < 4; c++) {
          d.p.set(
            [
              shipRel.x - d.anchor[0] + local[0] - U[0] * back,
              shipRel.y - d.anchor[1] + local[1] - U[1] * back,
              shipRel.z - d.anchor[2] + local[2] - U[2] * back,
            ],
            (slot * 4 + c) * 3,
          );
          d.v0.set([vel[0] + out[0] * away, vel[1] + out[1] * away, vel[2] + out[2] * away], (slot * 4 + c) * 3);
          // The air strips them: approximated as settling to a speed somewhat below the ship's, not to the air's own.
          d.vEnd.set(end, (slot * 4 + c) * 3);
          d.info.set([c === 1 || c === 2 ? 1 : -1, c > 1 ? 1 : -1, born, life], (slot * 4 + c) * 4);
        }
      }
      d.last = this.time;
      this.sparkMesh.updateVerticesData(VertexBuffer.PositionKind, d.p);
      this.sparkMesh.updateVerticesData('v0', d.v0);
      this.sparkMesh.updateVerticesData('vEnd', d.vEnd);
      this.sparkMesh.updateVerticesData('info', d.info);
    }
    const alive = visible && this.time - d.last < 1.4;
    this.sparkMesh.setEnabled(alive);
    if (alive && d.anchor) {
      const m = this.sparkMat;
      m.setVector3('uOffset', new Vector3(d.anchor[0] + offset[0], d.anchor[1] + offset[1], d.anchor[2] + offset[2]));
      m.setVector3('uShipVel', new Vector3(...vel));
      m.setVector3('uCam', this.camera.globalPosition);
      m.setFloat('uTime', this.time);
      m.setFloat('uLogC', lc);
    }
  }

  dispose() {
    for (const m of [this.gas, this.shell, this.trailMesh, this.sparkMesh, this.farMesh]) {
      m.material?.dispose();
      m.dispose();
    }
    for (const l of this.lights) l.dispose();
    this.env.dispose();
    this.haze?.dispose(this.camera);
  }
}
