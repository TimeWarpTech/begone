// The sea from the inside: the real sea floor, how light dies in water, pressure and warmth.
import { Effect, Mesh, MeshBuilder, type Scene, Vector3, VertexData } from '#core/babylon.ts';
import type { ShadedMesh } from '#underwater/types.ts';
import { DEPTH, HEAD, shader, VERT } from '#world/shaders.ts';
import { unpack } from '#world/terrain.ts';
import type { DryView } from './dryView.ts';
import { FADE, GLOW_GLSL, GLOW_UNIFORMS } from './liquid.ts';
import type { NearSea } from './nearSea.ts';
import type { ReefWorld } from './reefWorld.ts';
import type { FloorJob, Lamp, LiveSea, SeaGround, SeaWorld, SunLight } from './types.ts';

/** Things with this mark are drawn while the camera is under water; all the rest is left out. */
export const WET = 0x10000000,
  BOTH = 0x1fffffff;
/** The fastest things under water, torpedoes that fly in their own bubble of gas, reach about 100 m/s. */
export const SEA_FAST = 100,
  SEA_CRUISE = 25;
const RHO = 1025,
  N = 72,
  WIDE = 420,
  V = N + 1,
  LAMP = 70;

const ZONES: [below: number, name: string][] = [
  [200, 'Sunlight zone'],
  [1000, 'Twilight zone'],
  [4000, 'Midnight zone'],
  [6000, 'Abyss'],
  [Infinity, 'Deep-sea trench'],
];
export const zone = (deep: number) => ZONES.find((z) => deep < z[0])?.[1] ?? '';
/** Pressure in pascal. Water gets a little heavier with depth, so it is 1,086 bar at 10,935 m, as measured. */
export const pressure = (deep: number) => 101325 + RHO * 9.81 * deep * (1 + 2.25e-6 * deep);
/** Warmth in kelvin: a warm layer on top, then cold water that sank near the poles, and a little warmer again where it is squeezed. `top` in °C. */
export const warmth = (deep: number, top: number) => {
  const cold = 1.4 + deep * 1e-4;
  return (
    273.15 +
    (top > cold
      ? cold +
        (top - cold) * (deep < 40 ? 1 : 0.35 * Math.exp(-(deep - 40) / 900) + 0.65 * Math.exp(-(deep - 40) / 160))
      : top)
  );
};
export const light = (deep: number) => FADE.map((k) => Math.exp(-k * Math.max(0, deep)));

/** The lamps of a diver or a ship: what they light, and the water in front of them. */
export const LAMP_GLSL = `uniform vec3 uLampP, uLampD; uniform float uLampOn;
vec3 lampAt(vec3 p, vec3 n){ vec3 l = p - uLampP; float d = length(l); l /= d; return uLampOn * ${LAMP}. * (.12 + smoothstep(.35, .92, dot(l, uLampD))) * max(.15, dot(n, -l)) * exp(-uSeaC * d) / (1. + d * d * .012) * vec3(1.,.97,.9); }
vec3 haze(vec3 dir, float t){ float c = max(0., dot(dir, uLampD)); return uLampOn * vec3(.010,.030,.036) * pow(c, 14.) * (1. - exp(-t * .06)); }
`;
/** uSunL: daylight at the surface. */
const SEA = `uniform vec3 uUp, uSunL, uSunD;
${GLOW_GLSL}
${LAMP_GLSL}`;
Effect.ShadersStore.seafloorVertexShader = VERT.replace(
  'attribute vec3 position;',
  'attribute vec3 position, normal; attribute vec2 uv; varying vec3 vN; varying vec2 vU; varying vec3 vL;',
).replace('void main(){', 'void main(){ vN = normal; vU = uv; vL = position;');
Effect.ShadersStore.seafloorFragmentShader = `${HEAD}${SEA}
varying vec3 vN, vL; varying vec2 vU; uniform vec3 uShift;
void main(){
  vec3 to = vW - uCam, dir; float t = length(to); dir = to / t; vec3 p = vL + uShift, n = normalize(vN); float deep = vU.x, near = smoothstep(60., 10., t);
  float a = fbm(p * .035), b = fbm(p * .4), c = near > 0. ? vn(p * 5.) : .5, steep = 1. - dot(n, uUp);
  // Sand near the coast, pale shells of tiny plankton down to about 4,500 m, deeper the water dissolves them and red clay is left.
  vec3 mud = mix(vec3(.50,.44,.32), vec3(.52,.50,.44), smoothstep(80., 600., deep)); mud = mix(mud, vec3(.27,.17,.12), smoothstep(4200., 5000., deep));
  vec3 alb = mix(mud, vec3(.13,.13,.13), smoothstep(.06, .22, steep + (b - .5) * .12)) * (.72 + .35 * a + .2 * b) * mix(1., .75 + .5 * c, near);
  float ripple = deep < 120. ? sin(dot(p, vec3(4.1, 2.7, 3.3)) + b * 9.) * near * .10 : 0.; n = normalize(n + (vec3(vn(p * 1.3), vn(p * 1.3 + 7.), vn(p * 1.3 + 19.)) - .5) * .8 * near + (vec3(vn(p * .16), vn(p * .16 + 7.), vn(p * .16 + 19.)) - .5) * .5);
  // Waves above bend the sunlight into moving bright lines.
  float net = 0.; if (deep < 45.) { vec2 q = vec2(dot(p, vec3(.31,.02,.11)), dot(p, vec3(-.09,.05,.33))); float w = vn(vec3(q * 1.7, uTime * .55)) + vn(vec3(q * 3.1 + 5., uTime * .8)) * .6; net = pow(1. - abs(w - .8) * 1.6, 6.) * exp(-deep * .06); net = max(net, 0.); }
  vec3 sun = uSunL * exp(-uSeaK * deep) * (.25 + .75 * pow(max(0., dot(n, normalize(uUp + .45 * uSunD))), 1.5)) * (1. + net * 1.8 + ripple);
  vec3 col = alb * (sun + lampAt(vW, n)) * exp(-uSeaC * t) + glow(t, dot(dir, uUp)) + haze(dir, t);
  gl_FragColor = vec4(col + dith(), 1.); ${DEPTH}
}`;
Effect.ShadersStore.seawaterVertexShader = VERT;
Effect.ShadersStore.seawaterFragmentShader = `${HEAD}${SEA}
uniform vec3 uShift; uniform vec4 uSkyL; uniform samplerCube uDry; uniform float uDryOn, uEyeOpen;
void main(){
  vec3 dir = normalize(vW - uCam); float mu = dot(dir, uUp), t = 5000.; vec3 behind = vec3(0.);
  if (mu > .02) {
    t = uDeep / mu; vec3 p = uCam + dir * t + uShift; float k = exp(-t * .012);
    vec3 w = vec3(vn(p * .22 + uTime * .35), vn(p * .22 + 31. - uTime * .3), vn(p * .22 + 57.)) - .5 + (vec3(vn(p * .9 - uTime * .8), vn(p * .9 + 13. + uTime * .7), vn(p * .9 + 29.)) - .5) * .5;
    vec3 n = normalize(uUp + (w - uUp * dot(w, uUp)) * .34 * k); float c = dot(dir, n), s2 = 1.777 * (1. - c * c); // light bends by 1.333
    if (s2 < 1.) { // only within 48.6 degrees of straight up can you see out
      vec3 o = normalize(dir * 1.333 + n * (sqrt(1. - s2) - 1.333 * c)); float f = 1. - pow(1. - sqrt(1. - s2), 5.);
      // The sky, the coast and what stands or floats there, pictured from here (dryView.ts). Until that is ready, a plain sky.
      vec3 plain = uSkyL.rgb * (.8 + .5 * (1. - dot(o, uUp))), dry = uDryOn > 0. ? textureCube(uDry, vec3(o.x, -o.y, o.z)).rgb : plain;
      behind = f * (mix(plain, dry * uEyeOpen, uDryOn) + uSunL * uSkyL.a * (pow(max(0., dot(o, uSunD)), 900.) * 60. + pow(max(0., dot(o, uSunD)), 40.) * 1.2));
    } else behind = uSeaV * .8 + haze(dir, 40.); // all the rest is a mirror of the deep, and of the light of the lamps in it
    behind *= exp(-uSeaC * t);
  }
  gl_FragColor = vec4(behind + glow(t, mu) + haze(dir, t) + dith(), 1.); gl_FragDepthEXT = 1.;
}`;

export class Ocean {
  declare scene: Scene;
  declare home: SeaWorld;
  declare sea: LiveSea;
  declare under: boolean;
  declare job: FloorJob | null;
  declare at: FloorJob | null;
  declare water: ShadedMesh;
  declare bed: ShadedMesh;
  declare index: number[];
  /** Set by the game: the sea near you, which invents the bed along the coast. */
  declare near: NearSea | undefined;
  /** Set by the game: the sand and rock drawn near you. */
  declare reef: ReefWorld | undefined;
  /** Set by the game: the world over the water, as seen from inside it. */
  declare dry: DryView | undefined;
  declare deep: number;
  constructor(scene: Scene, home: SeaWorld, sea: LiveSea) {
    Object.assign(this, { scene, home, sea, under: false, job: null, at: null });
    const U = ['uUp', 'uSunL', 'uLampP', 'uLampD', 'uLampOn', 'uShift', 'uSunD', ...GLOW_UNIFORMS];
    this.water = Object.assign(MeshBuilder.CreateSphere('seawater', { diameter: 60, segments: 12 }, scene), {
      material: shader(scene, 'seawater', [...U, 'uSkyL', 'uDryOn', 'uEyeOpen'], ['uDry']),
    });
    this.bed = Object.assign(new Mesh('seafloor', scene), {
      material: shader(scene, 'seafloor', U, [], { attributes: ['position', 'normal', 'uv'] }),
    });
    for (const m of [this.water, this.bed]) {
      m.layerMask = WET;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      m.setEnabled(false);
    }
    const I: number[] = [];
    for (let a = 0; a < N; a++)
      for (let b = 0; b < N; b++) {
        const i = a * V + b;
        I.push(i, i + V, i + 1, i + 1, i + V, i + V + 1);
      }
    this.index = I;
  }
  /** Water depth on the real map below a direction, counted from the middle sea level; 0 on land. */
  depth(d: Vector3): number {
    const made = this.near?.depthAt(d);
    if (made && made > 0) return made;
    const h = this.home.terrain.height(d.x, d.y, d.z),
      q = unpack(h);
    return q < 0 && !(h < -5e4 && h > -1.5e5) ? -q : 0;
  }
  /** Depth to dive to below a direction: where the map says 1 m it does not know, and there is room for a dive. */
  room(d: Vector3) {
    const made = this.near?.depthAt(d);
    if (made !== null && made !== undefined) return made;
    const map = this.depth(d);
    return map > 0 ? Math.max(8, map) : 0;
  }
  /** The sea floor as something to stand on. */
  floor(d: Vector3): SeaGround {
    const R = this.home.R,
      e = 6 / R,
      t = Vector3.Cross(d, Math.abs(d.y) < 0.9 ? Vector3.UpReadOnly : Vector3.RightReadOnly).normalize(),
      b = Vector3.Cross(t, d),
      h = (p: Vector3) => this.reef?.sandAt(p.normalize()) ?? -Math.max(0.5, this.depth(p)),
      h0 = h(d.clone());
    const n = d
      .subtract(t.scale((h(d.add(t.scale(e))) - h0) / 6))
      .subtractInPlace(b.scale((h(d.add(b.scale(e))) - h0) / 6))
      .normalize();
    return { r: R + h0, n, liquid: false, bed: true };
  }
  /** How warm the sea is on top, in °C: live, or the usual value for this distance from the equator. */
  top(d: Vector3) {
    return this.sea.here?.data?.temp ?? 28 - 30 * d.y * d.y;
  }
  /** A few rows of the floor at a time, so no picture has to wait for it. */
  _build() {
    const j = this.job,
      R = this.home.R,
      end = performance.now() + 2.5;
    if (!j) return;
    while (j.a < V) {
      for (let b = 0; b < V; b++) {
        const w = (q: number) => {
            const s = (q / N) * 2 - 1;
            return WIDE * (0.16 * s + 0.84 * s * s * s);
          },
          d = j.c
            .add(j.t.scale(w(j.a) / R))
            .addInPlace(j.s.scale(w(b) / R))
            .normalize(),
          deep = Math.max(0.5, this.depth(d)),
          i = j.a * V + b,
          p = d.scale(R - deep).subtractInPlace(j.o);
        j.pos.set([p.x, p.y, p.z], i * 3);
        j.uv[i * 2] = deep;
      }
      j.a++;
      if (performance.now() > end) return;
    }
    const nor = new Float32Array(V * V * 3);
    VertexData.ComputeNormals(j.pos, this.index, nor);
    if (nor[0] * j.c.x + nor[1] * j.c.y + nor[2] * j.c.z < 0) for (let i = 0; i < nor.length; i++) nor[i] = -nor[i];
    const v = new VertexData();
    v.positions = j.pos;
    v.normals = nor;
    v.uvs = j.uv;
    v.indices = this.index;
    v.applyToMesh(this.bed, true);
    this.at = j;
    this.job = null;
  }
  /** `cam` and `focus` in the game's space, `sun`: { dir, light, sky, clear }, `lamp`: { on, pos, dir } counted from the focus. */
  update(cam: Vector3, focus: Vector3, on: boolean, sun: SunLight, lamp: Lamp) {
    const v = cam.subtract(this.home.pos),
      l = v.length(),
      d = v.scale(1 / l),
      g = on && l < this.home.R + 60 ? this.home.ground(d) : null,
      deep = g ? g.r - l : 0;
    this.under = !!g && g.liquid && deep > 0.05;
    this.water.setEnabled(this.under);
    if (!this.under) {
      this.bed.setEnabled(false);
      this.job = null;
      this.at = null;
      return false;
    }
    this.deep = deep;
    const moved = this.at ? Vector3.Distance(this.at.c.scale(l), v) : 1e9,
      high = l - this.home.R + this.depth(d);
    if (high < 380) {
      if (!this.job && moved > 35) {
        const t = Vector3.Cross(d, Math.abs(d.y) < 0.9 ? Vector3.UpReadOnly : Vector3.RightReadOnly).normalize(),
          s = Vector3.Cross(t, d);
        this.job = {
          c: d,
          t,
          s,
          o: d.scale(this.home.R - this.depth(d)),
          a: 0,
          pos: new Float32Array(V * V * 3),
          uv: new Float32Array(V * V * 2),
        };
      }
      if (this.job) this._build();
    }
    const wrap = (p: Vector3) => new Vector3(p.x % 1024, p.y % 1024, p.z % 1024); // so the pattern stays in place when the drawing's origin moves
    this.bed.setEnabled(!!this.at && high < 420 && moved < 1500 && !(this.reef?.on && this.reef.reach > 60));
    if (this.at) this.bed.position = this.at.o.add(this.home.pos).subtractInPlace(focus);
    this.water.position = cam.subtract(focus);
    for (const m of [this.water.material, this.bed.material]) {
      m.setVector3('uUp', d);
      m.setVector3('uSunL', sun.light);
      m.setVector3('uLampP', lamp.pos);
      m.setVector3('uLampD', lamp.dir);
      m.setVector3('uSeaK', Vector3.FromArray(sun.K));
      m.setVector3('uSeaC', Vector3.FromArray(sun.C));
      m.setVector3('uSeaV', Vector3.FromArray(sun.glow));
      m.setFloat('uDeep', deep);
      m.setFloat('uLampOn', lamp.on);
      m.setVector3('uSunD', sun.dir);
    }
    this.water.material.setVector3('uShift', wrap(focus.subtract(this.home.pos)));
    if (this.dry) this.water.material.setTexture('uDry', this.dry.cube);
    this.water.material.setFloat('uDryOn', this.dry?.ready ? 1 : 0);
    this.water.material.setFloat('uEyeOpen', sun.open);
    if (this.at) this.bed.material.setVector3('uShift', wrap(this.at.o));
    this.water.material.setVector4('uSkyL', { x: sun.sky.x, y: sun.sky.y, z: sun.sky.z, w: sun.clear });
    return true;
  }
}
