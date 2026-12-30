// Volumetric rocket exhaust with shock (Mach) diamonds, ray marched inside a cylinder behind each nozzle. All lengths in the shader are in
// nozzle exit radii, so one shader serves an RCS thruster and a main engine. The plume local frame is the nozzle's: the gas leaves toward -Z.
// Shock cells come from the jet leaving at a pressure other than the air around it. With no air there is nothing to push back: the jet opens wide
// and the cells vanish.

import type { Camera } from '@babylonjs/core/Cameras/camera.js';
import { PointLight } from '@babylonjs/core/Lights/pointLight.js';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess.js';
import {
  Color3,
  Constants,
  Effect,
  Matrix,
  Mesh,
  type Scene,
  ShaderMaterial,
  type TransformNode,
  Vector2,
  Vector3,
  Vector4,
  VertexData,
} from '../core/babylon.ts';
import { clamp } from '../core/math.ts';
import { lerp } from '../flight/math.ts';
import type { Envelope, Plume, PlumeLook, Vec3 } from './types.ts';

// ---- pure maths ----
/** Length of one shock cell in exit diameters. More chamber pressure or less air makes the jet leave faster, and the cells longer. */
export function cellSpacing(throttle: number, air = 1) {
  return (0.55 + 0.55 * Math.sqrt(clamp(throttle))) * Math.max(0.15, clamp(air)) ** -0.25;
}
/** Number of visible shock cells, 4 at idle to 7 at full power. */
export const cellCount = (throttle: number) => 4 + 3 * clamp(throttle);
/** Brightness (and sharpness) of the cell at position u = distance / spacing: falls off and is gone past the last cell. */
export function cellIntensity(u: number, count: number) {
  const k = clamp((count + 0.5 - u) / 1.5);
  return Math.exp(-0.24 * Math.max(0, u - 0.5)) * k * k * (3 - 2 * k);
}
/** How strongly the air can form shocks at all: nothing in vacuum. */
export const shockStrength = (air: number) => {
  const k = clamp((clamp(air) - 0.02) / 0.45);
  return k * k * (3 - 2 * k);
};
/** Size of the plume in exit radii: how long it is and how wide it gets. */
export function plumeSize(throttle: number, air = 1, reach = 1) {
  const a = clamp(air),
    vac = 1 - a,
    cells = 2 * cellSpacing(throttle, a) * cellCount(throttle);
  const length = lerp(8 + 14 * clamp(throttle), cells * 1.45, shockStrength(a)) * reach;
  return { length, radius: 1.7 + 0.28 * Math.sqrt(length) + 5.5 * vac * vac };
}

export const newEnvelope = (): Envelope => ({ power: 0, grow: 0, shock: 0 });
/** One time step of ignition and shutdown: the jet grows fast, the shock cells settle a moment later; on cutoff the cells go first, then the glow. */
export function stepEnvelope(s: Envelope, target: number, dt: number) {
  const t = clamp(target),
    up = t > s.power,
    step = (v: number, to: number, tau: number) => v + (to - v) * (1 - Math.exp(-Math.max(0, dt) / tau));
  s.power = step(s.power, t, up ? 0.09 : 0.1);
  s.grow = step(s.grow, t > 0 ? 1 : 0.25, t > 0 ? 0.13 : 0.3);
  s.shock = step(s.shock, t > 0 ? 1 : 0, t > 0 ? 0.32 : 0.05);
  if (t === 0 && s.power < 0.004) s.power = s.grow = s.shock = 0;
  return s;
}

// ---- shader ----
const MAX_STEPS = 72;
/** Ray march steps per pixel; the game may lower this on weak machines. */
export const PlumeQuality = { steps: 48 };

export const NOISE = `float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

Effect.ShadersStore.machPlumeVertexShader = `precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying vec3 vP;
void main(){ vP = position; gl_Position = worldViewProjection * vec4(position, 1.); }`;

Effect.ShadersStore.machPlumeFragmentShader = `precision highp float; varying vec3 vP;
uniform mat4 worldViewProjection; uniform vec3 uEye, uCore, uTail, uShock; uniform vec2 uSize;
uniform vec4 uJet;   // power, shock strength, air, time
uniform vec4 uCell;  // spacing in radii, count, grown length 0..1, seed
uniform float uAlpha, uSteps, uLogC;
${NOISE}
void main(){
  vec3 ro = uEye, rd = vP - uEye;
  // Where the ray is inside the unit cylinder x2+y2<1, -1<z<0. t = 1 is this back face.
  float a = dot(rd.xy, rd.xy), b = dot(ro.xy, rd.xy), c = dot(ro.xy, ro.xy) - 1., t0 = 0., t1 = 1.;
  if (a > 1e-8) { float h = b * b - a * c; if (h <= 0.) discard; h = sqrt(h); t0 = max(t0, (-b - h) / a); t1 = min(t1, (-b + h) / a); }
  else if (c > 0.) discard;
  if (abs(rd.z) > 1e-8) { float za = (-1. - ro.z) / rd.z, zb = -ro.z / rd.z; t0 = max(t0, min(za, zb)); t1 = min(t1, max(za, zb)); }
  if (t1 <= t0) discard;
  vec3 size = vec3(uSize.x, uSize.x, uSize.y);
  float power = uJet.x, shock = uJet.y, air = uJet.z, time = uJet.w, vac = 1. - air, len = uSize.y * uCell.z;
  float steps = floor(uSteps), dtt = (t1 - t0) / steps, ds = length(rd * size) * dtt;
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  // A wobble shared by the whole jet keeps the cells alive without ever carrying them away.
  float wob = sin(time * 31. + uCell.w) * .6 + sin(time * 47.3 + uCell.w * 2.) * .4;
  vec3 col = vec3(0.); float wsum = 0., tsum = 0.;
  for (int i = 0; i < ${MAX_STEPS}; i++) {
    if (float(i) >= steps) break;
    float t = t0 + (float(i) + jitter) * dtt;
    vec3 q = (ro + rd * t) * size; float x = -q.z, rho = length(q.xy);
    if (x < 0. || x > len) continue;
    float k = x / len;
    // Turbulence streaming aft, stretched along the axis.
    vec3 flow = vec3(q.xy * 1.7, x * .45 - time * 17. + uCell.w);
    float n1 = noise(flow), n2 = noise(flow * vec3(2.6, 2.6, 2.1) - vec3(0., 0., time * 11.));
    float turb = n1 * .65 + n2 * .35 - .5, mixing = smoothstep(1.5, len * .7, x);
    float u = x / uCell.x - .012 * wob * min(x, 6.) / uCell.x, cell = floor(u), s = fract(u);
    float def = exp(-.24 * max(0., u - .5)) * smoothstep(uCell.y + .5, uCell.y - 1., u) * shock;
    def *= 1. + .09 * sin(time * 23. + cell * 2.4 + uCell.w);
    float lens = 1. - abs(2. * s - 1.);   // 0 at the ends of a cell, 1 at its waist
    // Jet edge: pinched where the gas is squeezed, bulging between; turbulent downstream; a wide fan without air.
    float J = .93 + .022 * x * air + vac * vac * 1.5 * sqrt(x) + .05 * x * vac;
    J *= 1. - .24 * def * (lens - .4);
    J *= 1. + turb * (.12 + .85 * mixing);
    float r = rho / max(J, .05);
    float body = exp(-pow(r, mix(4., 2., vac)) * 1.6);
    float sheath = exp(-pow((r - .95) * 3.6, 2.)) * air;
    float fade = smoothstep(1., .3, k) / (1. + .045 * x) * smoothstep(-.05, .15, x);
    float thin = 1. / (1. + vac * vac * .12 * x * x);
    // The diamond: a soft double cone, brightest near its waist, with the slanted shocks crossing outside it.
    float soft = .2 + .075 * u, half_ = (.72 + .03 * wob) * lens * (1. + turb * .35);
    float diamond = smoothstep(soft, -soft, r - half_) * smoothstep(0., .25, lens) * (.35 + .65 * lens * lens);
    float disk = exp(-pow((s - .5 - turb * .08) / (.085 + .022 * u), 2.) - pow(r / .36, 2.));
    float slant = exp(-pow((r - (1. - lens) * .9) / (.13 + .04 * u), 2.)) * smoothstep(1.2, .8, r);
    float hot = def * (diamond * 1.25 + disk * 1.7 + slant * .14);
    float coreI = exp(-r * r * 5.) * exp(-x / (len * .28));
    vec3 outer = mix(vec3(.12, .75, 1.), uTail, smoothstep(.04, .4, k));
    outer = mix(outer, vec3(.55, .18, .95), smoothstep(.3, .85, k));
    float grain = clamp(1. + turb * (.5 + 1.6 * mixing), .1, 2.);
    vec3 e = outer * (body * .11 + sheath * .13) * grain
           + uCore * coreI * (.34 - .2 * shock)
           + mix(uCore, uShock, smoothstep(0., uCell.y, u)) * hot * .95 * (1. + turb * .5)
           + vec3(.12, .5, 1.) * def * diamond * .3;
    // Without air the gas is too thin to glow much. Close to the eye it fades, so a camera inside is not blinded.
    e *= fade * thin * ds * (1. - .65 * vac * vac) * mix(.2, 1., smoothstep(0., 9., t * length(rd * size)));
    col += e;
    float w = dot(e, vec3(.33)); wsum += w; tsum += w * t;
  }
  if (wsum < 1e-4) discard;
  col *= power * uAlpha;
  // The depth of the light itself, so the hull and the ground hide the part of the exhaust that is behind them.
  vec4 clip = worldViewProjection * vec4(ro + rd * (tsum / wsum), 1.);
  gl_FragColor = vec4(col, 1.);
  gl_FragDepthEXT = log2(1. + max(.01, clip.w)) * uLogC * .5;
}`;

/** Closed cylinder of radius 1 from z = 0 to z = -1, faces wound outward. */
export function cylinderData(seg = 24) {
  const positions = [0, 0, 0, 0, 0, -1],
    indices: number[] = [];
  for (let j = 0; j < seg; j++) {
    const a = (j / seg) * Math.PI * 2,
      c = Math.cos(a) / Math.cos(Math.PI / seg),
      s = Math.sin(a) / Math.cos(Math.PI / seg);
    positions.push(c, s, 0, c, s, -1);
  }
  for (let j = 0; j < seg; j++) {
    const a = 2 + j * 2,
      b = 2 + ((j + 1) % seg) * 2;
    indices.push(a, b, a + 1, b, b + 1, a + 1, 0, b, a, 1, a + 1, b + 1);
  }
  return Object.assign(new VertexData(), { positions, indices });
}

const registry = new WeakMap<Scene, Set<Plume>>();
const plumesOf = (scene: Scene) => {
  let set = registry.get(scene);
  if (!set) {
    set = new Set();
    registry.set(scene, set);
    const plumes = set;
    scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
      for (const p of plumes) p.update(dt);
    });
    scene.onDisposeObservable.addOnce(() => registry.delete(scene));
  }
  return set;
};

/**
 * One exhaust jet. radius: nozzle exit radius in the units of the parent; look: { core, tail, shock, len, alpha, diamonds }.
 * Returns { mesh, state, set(throttle, air), update(dt) }. The caller places and turns the mesh; the plume sizes it.
 */
export function createPlume(scene: Scene, radius: number, look: PlumeLook): Plume {
  const mesh = new Mesh('flame', scene);
  cylinderData().applyToMesh(mesh);
  mesh.isPickable = false;
  const m = new ShaderMaterial(
    'machPlume',
    scene,
    { vertex: 'machPlume', fragment: 'machPlume' },
    {
      attributes: ['position'],
      uniforms: [
        'worldViewProjection',
        'uEye',
        'uCore',
        'uTail',
        'uShock',
        'uSize',
        'uJet',
        'uCell',
        'uAlpha',
        'uSteps',
        'uLogC',
      ],
      needAlphaBlending: true,
    },
  );
  m.backFaceCulling = true;
  m.cullBackFaces = false; // draw the far side only, so it still shows with the camera inside
  m.alphaMode = Constants.ALPHA_ADD;
  m.disableDepthWrite = true;
  mesh.material = m;
  const eye = new Vector3(),
    inv = new Matrix(),
    size = new Vector2(),
    jet = new Vector4(),
    cell = new Vector4(),
    seed = Math.random() * 40;
  const color = (c: Vec3) => new Color3(c[0], c[1], c[2]);
  m.setColor3('uCore', color(look.core));
  m.setColor3('uTail', color(look.tail));
  m.setColor3('uShock', color(look.shock));
  const reach = look.len / 8;
  const p: Plume = {
    mesh,
    radius,
    state: newEnvelope(),
    target: 0,
    throttle: 0,
    air: 0,
    time: 0,
    length: 0,
    width: 0,
    set(throttle, air = 0) {
      p.target = clamp(throttle);
      p.air = clamp(air);
      if (p.target > 0) p.throttle = p.target;
      if (p.target > 0) mesh.setEnabled(true);
      p.shape();
    },
    update(dt) {
      if (!mesh.isEnabled(false)) return;
      p.time = (p.time + dt) % 600;
      stepEnvelope(p.state, p.target, dt);
      if (p.target === 0 && p.state.power === 0) mesh.setEnabled(false);
      else p.shape();
    },
    shape() {
      // Size follows the smoothed power, so throttle jitter does not shake the cells.
      const th = p.target > 0 ? p.state.power : p.throttle,
        s = plumeSize(th, p.air, reach);
      p.length = s.length;
      p.width = s.radius;
      mesh.scaling.set(s.radius * radius, s.radius * radius, s.length * radius);
    },
  };
  mesh.setEnabled(false);
  m.onBindObservable.add(() => {
    const effect = m.getEffect(),
      camera = scene.activeCamera;
    if (!effect || !camera) return;
    mesh.getWorldMatrix().invertToRef(inv);
    Vector3.TransformCoordinatesToRef(camera.globalPosition, inv, eye);
    const shock = shockStrength(p.air) * look.diamonds * p.state.shock;
    effect.setVector3('uEye', eye);
    effect.setVector2('uSize', size.set(p.width, p.length));
    effect.setVector4(
      'uJet',
      jet.set(
        p.throttle > 0
          ? Math.min(1, p.state.power / Math.max(0.05, p.target || p.throttle)) ** 1.3 * (0.45 + 0.55 * p.state.power)
          : 0,
        shock,
        p.air,
        p.time,
      ),
    );
    effect.setVector4(
      'uCell',
      cell.set(2 * cellSpacing(p.state.power, p.air), cellCount(p.state.power), 0.2 + 0.8 * p.state.grow, seed),
    );
    effect.setFloat('uAlpha', look.alpha);
    effect.setFloat('uSteps', Math.min(MAX_STEPS, PlumeQuality.steps));
    effect.setFloat('uLogC', 2 / Math.log2(camera.maxZ + 1));
  });
  const set = plumesOf(scene);
  set.add(p);
  mesh.onDisposeObservable.addOnce(() => {
    set.delete(p);
    m.dispose();
  });
  return p;
}

/** One point light for a cluster of jets (materials take few lights). position is in the parent's frame. */
export function plumeLight(
  scene: Scene,
  parent: TransformNode,
  position: Vector3,
  plumes: Plume[],
  { range = 45, intensity = 1.1, color = [0.45, 0.65, 1] as Vec3 } = {},
) {
  const light = new PointLight('plumeLight', position.clone(), scene);
  light.parent = parent;
  light.range = range;
  light.intensity = 0;
  light.diffuse = new Color3(...color);
  light.specular = light.diffuse.scale(0.5);
  let time = 0;
  const watch = scene.onBeforeRenderObservable.add(() => {
    time += scene.getEngine().getDeltaTime() / 1000;
    const power = plumes.reduce((s, p) => s + (p.mesh.isEnabled() ? p.state.power : 0), 0) / (plumes.length || 1);
    light.intensity = intensity * power * (1 + 0.06 * Math.sin(time * 37) + 0.04 * Math.sin(time * 61));
  });
  light.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(watch));
  return light;
}

// ---- heat haze ----
const HAZE = 8;
Effect.ShadersStore.machHazeFragmentShader = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler;
uniform vec4 uSeg[${HAZE}]; uniform vec4 uRad[${HAZE}]; uniform float uCount, uTime, uAspect;
${NOISE}
void main(){
  vec2 p = vec2(vUV.x * uAspect, vUV.y), off = vec2(0.);
  for (int i = 0; i < ${HAZE}; i++) {
    if (float(i) >= uCount) break;
    vec2 a = uSeg[i].xy, d = uSeg[i].zw - a; float h = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0., 1.);
    float r = mix(uRad[i].x, uRad[i].y, h), m = length(p - a - d * h) / max(r, 1e-4);
    if (m >= 1.) continue;
    float w = (1. - m * m) * (1. - m * m) * smoothstep(.02, .25, h) * (1. - h * h) * uRad[i].z;
    vec2 q = (p - a) / max(r, .02) * 3.; vec3 f = vec3(q - normalize(d + 1e-5) * uTime * 14., uTime * 3.);
    off += (vec2(noise(f), noise(f + 17.3)) - .5) * w * min(r, .12) * .22;
  }
  gl_FragColor = texture2D(textureSampler, clamp(vUV + vec2(off.x / uAspect, off.y), 0., 1.));
}`;

/** Refraction of the picture behind the exhaust, as a last post process of the camera. Returns the PostProcess. */
export function plumeHaze(scene: Scene, camera: Camera, strength = 1) {
  const pp = new PostProcess('machHaze', 'machHaze', ['uSeg', 'uRad', 'uCount', 'uTime', 'uAspect'], null, 1, camera);
  const seg: number[] = new Array(HAZE * 4).fill(0),
    rad: number[] = new Array(HAZE * 4).fill(0),
    a = new Vector3(),
    b = new Vector3(),
    v = new Vector3(),
    axis = new Vector3();
  let time = 0;
  pp.onApply = (effect) => {
    const engine = scene.getEngine(),
      aspect = engine.getRenderWidth() / engine.getRenderHeight();
    time = (time + engine.getDeltaTime() / 1000) % 600;
    let n = 0;
    const view = camera.getViewMatrix(),
      proj = camera.getProjectionMatrix();
    for (const p of registry.get(scene) ?? []) {
      if (n >= HAZE || !p.mesh.isEnabled() || p.state.power < 0.02) continue;
      const world = p.mesh.getWorldMatrix(),
        r = Vector3.TransformNormalFromFloatsToRef(1 / p.width, 0, 0, world, v).length();
      Vector3.TransformCoordinatesFromFloatsToRef(0, 0, 0, world, a);
      Vector3.TransformCoordinatesFromFloatsToRef(0, 0, -1, world, b);
      // From ahead of the nozzle the ship is in the way, and the picture must not wobble over it.
      a.subtractToRef(b, axis).normalize();
      const ahead = Vector3.Dot(camera.globalPosition.subtract(a).normalize(), axis);
      Vector3.TransformCoordinatesToRef(a, view, a);
      Vector3.TransformCoordinatesToRef(b, view, b);
      const near = camera.minZ * 2;
      if (a.z < near && b.z < near) continue;
      if (a.z < near) Vector3.LerpToRef(a, b, (near - a.z) / (b.z - a.z), a);
      if (b.z < near) Vector3.LerpToRef(b, a, (near - b.z) / (a.z - b.z), b);
      const f = 0.5 * proj.m[5];
      seg.splice(
        n * 4,
        4,
        ((a.x / a.z) * proj.m[0] * 0.5 + 0.5) * aspect,
        (a.y / a.z) * f + 0.5,
        ((b.x / b.z) * proj.m[0] * 0.5 + 0.5) * aspect,
        (b.y / b.z) * f + 0.5,
      );
      const fade = strength * p.state.power * clamp((0.85 - ahead) / 0.35) * (0.25 + 0.75 * p.air);
      rad.splice(n * 4, 4, Math.min(0.5, ((2 * r) / a.z) * f), Math.min(0.8, ((4 * r) / b.z) * f), fade, 0);
      n++;
    }
    effect.setArray4('uSeg', seg);
    effect.setArray4('uRad', rad);
    effect.setFloat('uCount', n);
    effect.setFloat('uTime', time);
    effect.setFloat('uAspect', aspect);
  };
  return pp;
}
