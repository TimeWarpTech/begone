// What fills the water round an eye that is in it: specks that drift by, and shafts of sunlight between the waves. Both keep their place in the
// world: the box round the eye only chooses which copy is drawn. At night stirred plankton glows. All invented.
import { Effect, Mesh, type Scene, type ShaderMaterial, VertexData } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import type { Triple } from '#core/types.ts';
import { random } from '#underwater/flora.ts';
import { DEPTH, HEAD, LOG_Z, shader } from '#world/shaders.ts';
import { NET_GLSL } from './causticNet.ts';
import { GLOW_GLSL } from './liquid.ts';
import { WET } from './ocean.ts';
import type { ReefWorld } from './reefWorld.ts';
import { VIEW_UNIFORMS, type WaterView } from './waterView.ts';

const HEAD_V = `precision highp float; attribute vec3 position, seed; uniform mat4 world, viewProjection; uniform vec3 uCam, uUp, uTop, uEyeP; uniform float uTime;
varying vec3 vW; varying vec3 vC; varying vec4 vS; varying float vFD;
vec3 round_(vec3 p, vec3 box){ return uEyeP + mod(p - uEyeP + .5 * box, box) - .5 * box; }`,
  PUT = `gl_Position = viewProjection * vec4(vW, 1.); vFD = 1. + gl_Position.w; ${LOG_Z}`,
  AWAY = 'gl_Position = vec4(2., 2., 2., 1.); vFD = 1.;';

Effect.ShadersStore.motesVertexShader = `${HEAD_V} uniform vec4 uStir;
void main(){
  float r = fract(seed.x * 17.31 + seed.z * 3.7); vC = position; vS = vec4(0.);
  vec3 p = seed * 16. + vec3(.05, -.012, .03) * uTime * (.5 + r) + .18 * vec3(sin(uTime * .23 + seed.y * 40.), sin(uTime * .19 + seed.z * 40.) * .6, cos(uTime * .21 + seed.x * 40.));
  p = round_(p, vec3(16.)); vec3 away = p - uStir.xyz, w = (world * vec4(p, 1.)).xyz, dir = normalize(w - uCam), right = normalize(cross(dir, uUp) + 1e-5);
  float d = dot(uTop - w, uUp); if (d < .1) { ${AWAY} return; }
  // Plankton flashes where the water was just stirred.
  float glow_ = uStir.w * exp(-dot(away, away) * .8) * step(.55, r) * (.6 + .4 * sin(uTime * 9. + r * 90.)), size = (.0025 + .006 * fract(r * 7.7)) * (1. + glow_);
  vS = vec4(d, glow_, r, 0.); vW = w + (right * position.x + cross(right, dir) * position.y) * size; ${PUT}
}`;
Effect.ShadersStore.motesFragmentShader = `${HEAD}${GLOW_GLSL}
varying vec3 vC; varying vec4 vS; uniform vec3 uSunC, uSkyC;
void main(){
  float l = dot(vC.xy, vC.xy); if (l > 1.) discard;
  float dist = distance(vW, uCam), a = (1. - l) * smoothstep(.15, .7, dist) * smoothstep(8., 5., dist) * .55; vec3 keep = exp(-uSeaC * dist);
  gl_FragColor = vec4((vec3(.75, .72, .6) * (uSunC * .35 + uSkyC * .5) * exp(-uSeaK * vS.x) * a + vec3(.05, .55, .75) * vS.y * (1. - l) * 1.4) * keep, a * keep.g); ${DEPTH}
}`;

Effect.ShadersStore.shaftsVertexShader = `${HEAD_V} uniform vec3 uSunW, uSunL;
${NET_GLSL}
void main(){
  // A shaft starts where the waves gather light, and hangs along the bent light of the Sun.
  vec3 a = round_(vec3(seed.x * 46., 0., seed.z * 46.), vec3(46., 1e6, 46.)); a.y = 0.; vC = position; vS = vec4(0.);
  vec3 top = (world * vec4(a.x, uEyeP.y, a.z, 1.)).xyz; top += uUp * dot(uTop - top, uUp);
  float bright = focusNet(a.xz * .3 + seed.y * 40., 3.) - .75, len = 30.; if (bright <= 0.) { ${AWAY} return; }
  vec3 c = top - uSunW * len * position.y, side = normalize(cross(uSunW, c - uCam) + 1e-5); float wide = .12 + .5 * seed.y * seed.y;
  vW = c + side * position.x * wide * (1. + position.y); vS = vec4(len * position.y * dot(uSunW, uUp), min(bright, 1.5), smoothstep(23., 15., length(a.xz - uEyeP.xz)), 0.); ${PUT}
}`;
Effect.ShadersStore.shaftsFragmentShader = `${HEAD}${GLOW_GLSL}
varying vec3 vC; varying vec4 vS; uniform vec3 uSunL, uSunW;
void main(){
  float dist = distance(vW, uCam), across = 1. - vC.x * vC.x, ahead = max(0., dot(normalize(vW - uCam), uSunW));
  float a = across * across * smoothstep(1., 5., dist) * smoothstep(0., 1.6, vS.x) * vS.y * vS.z * (.4 + 2.5 * pow(ahead, 4.)) * .09;
  gl_FragColor = vec4(uSunL * vec3(.55, .9, 1.) * exp(-uSeaK * vS.x - uSeaC * dist) * a, 1.); ${DEPTH}
}`;

/** Little squares, each with corners in `position` and one random `seed`. down: the corners run from 0 to 1 instead of -1 to 1. */
function squares(scene: Scene, name: string, n: number, steps: number, down: boolean, seed: number) {
  const r = random(seed),
    P: number[] = [],
    S: number[] = [],
    I: number[] = [];
  for (let k = 0; k < n; k++) {
    const s = [r(), r(), r()],
      first = P.length / 3;
    for (let j = 0; j <= steps; j++)
      for (const x of [-1, 1]) {
        P.push(x, down ? j / steps : (j / steps) * 2 - 1, 0);
        S.push(...s);
      }
    for (let j = 0; j < steps; j++) {
      const q = first + j * 2;
      I.push(q, q + 1, q + 2, q + 2, q + 1, q + 3);
    }
  }
  const m = new Mesh(name, scene),
    v = new VertexData();
  v.positions = P;
  v.indices = I;
  v.applyToMesh(m);
  m.setVerticesData('seed', S, false, 3);
  m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
  m.isPickable = false;
  m.layerMask = WET;
  m.setEnabled(false);
  return m;
}

export class Floating {
  private readonly scene: Scene;
  private readonly world: ReefWorld;
  private readonly view: WaterView;
  private made: { mesh: Mesh; material: ShaderMaterial }[] = [];
  private stir = 0;
  private last: Triple | null = null;
  constructor(scene: Scene, world: ReefWorld, view: WaterView) {
    this.scene = scene;
    this.world = world;
    this.view = view;
  }
  private make() {
    const attributes = ['position', 'seed'],
      own = [...VIEW_UNIFORMS, 'uEyeP', 'uStir', 'uSunW', 'uSunL'];
    return [
      {
        mesh: squares(this.scene, 'motes', Q.big ? 2600 : 1200, 1, false, 5),
        material: shader(this.scene, 'motes', own, [], { attributes, blend: 'pre' }),
      },
      {
        mesh: squares(this.scene, 'shafts', Q.big ? 260 : 130, 6, true, 6),
        material: shader(this.scene, 'shafts', own, [], { attributes, blend: 'add' }),
      },
    ];
  }
  /** Once a frame. body: who swims there, in the frame of the reef. sun: towards the Sun as seen from in the water. shine: its light, free of clouds. */
  update(dt: number, body: Triple | null, sun: Triple, shine: Triple, night: number) {
    const on = this.world.on && this.view.under;
    if (on && !this.made.length) {
      this.made = this.make();
      for (const { mesh, material } of this.made) {
        mesh.material = material;
        mesh.parent = this.world.root;
      }
    }
    const speed =
      body && this.last && dt > 0
        ? Math.hypot(body[0] - this.last[0], body[1] - this.last[1], body[2] - this.last[2]) / dt
        : 0;
    this.last = body;
    this.stir += (Math.min(1, speed / 2) * night - this.stir) * Math.min(1, dt * (speed > 0.3 ? 5 : 0.8));
    this.made.forEach(({ mesh, material }, i) => {
      const seen = on && (i === 0 || Math.max(...shine) > 0.02);
      mesh.setEnabled(seen);
      if (!seen) return;
      this.view.bind(material);
      material.setVector3('uEyeP', this.world.eye);
      material.setVector4('uStir', { x: body?.[0] ?? 0, y: body?.[1] ?? 0, z: body?.[2] ?? 0, w: this.stir });
      material.setVector3('uSunW', { x: sun[0], y: sun[1], z: sun[2] });
      material.setVector3('uSunL', { x: shine[0], y: shine[1], z: shine[2] });
    });
  }
}
