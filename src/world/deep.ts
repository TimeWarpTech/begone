// The inside of the Earth, and the tunnel the ship melts through it.
import { Effect, type Mesh, MeshBuilder, type Scene, type ShaderMaterial, Vector3 } from '#core/babylon.ts';
import { WET } from '#water/ocean.ts';
import { HEAD, shader, VERT } from './shaders.ts';

// Depth in km, pressure in GPa, gravity in m/s², density in t/m³ (Preliminary Reference Earth Model, from earthquake waves), and the best estimate of the temperature in kelvin.
const T = [
  [0, 0, 9.82, 2.6, 288],
  [15, 0.4, 9.83, 2.75, 640],
  [35, 1.0, 9.84, 3.35, 880],
  [100, 3.1, 9.86, 3.37, 1600],
  [220, 7.1, 9.9, 3.4, 1720],
  [410, 13.8, 9.97, 3.65, 1830],
  [660, 23.6, 10.01, 4.2, 1920],
  [1271, 49, 9.93, 4.72, 2130],
  [2000, 87, 9.99, 5.12, 2450],
  [2700, 126, 10.5, 5.48, 2800],
  [2885, 135.6, 10.68, 5.56, 4000],
  [2895, 136, 10.67, 9.9, 4050],
  [3500, 194, 9.1, 10.8, 4400],
  [4200, 260, 7.1, 11.5, 4850],
  [5145, 328, 4.42, 12.16, 5600],
  [5155, 329, 4.38, 12.76, 5650],
  [5700, 353, 2.45, 13.0, 5800],
  [6371, 364, 0, 13.09, 5900],
];
const LAYERS: [number, string][] = [
  [35, 'Crust'],
  [410, 'Upper mantle'],
  [660, 'Transition zone'],
  [2891, 'Lower mantle'],
  [5150, 'Outer core'],
  [Infinity, 'Inner core'],
];
const ABOUT: Record<string, string> = {
  Crust:
    'Cold hard rock, 30 to 50 km thick under land and only 7 km under the sea. The deepest hole people ever drilled is 12.3 km',
  'Upper mantle':
    'Green heavy rock, glowing hot. It is solid but creeps a few centimetres a year and carries the continents',
  'Transition zone': 'The pressure packs the rock into tighter crystals here',
  'Lower mantle': 'The biggest part of the Earth. The rock would melt at the surface, but the pressure keeps it solid',
  'Outer core': 'Liquid iron as hot as the Sun’s surface. Its flow makes the Earth’s magnetic field',
  'Inner core': 'A ball of solid iron, almost as big as the Moon. At the centre you weigh nothing',
};
/** What it is like this many metres below the ground. */
export function inside(deep: number) {
  const z = Math.min(6371, Math.max(0, deep / 1000));
  let i = 1;
  while (T[i][0] < z) i++;
  const a = T[i - 1],
    b = T[i],
    k = (z - a[0]) / (b[0] - a[0]),
    q = (n: number) => a[n] + (b[n] - a[n]) * k,
    layer = (LAYERS.find((l) => z < l[0]) as [number, string])[1];
  return {
    P: 101325 + q(1) * 1e9,
    g: q(2),
    rho: q(3) * 1000,
    T: q(4),
    layer,
    about: ABOUT[layer],
    liquid: layer === 'Outer core',
  };
}
/** The ship may go this fast under ground, m/s: slow near the surface, so it breaks out gently on the other side. */
export const digSpeed = (deep: number, boost: boolean) =>
  Math.min(boost ? 260000 : 90000, 40 + deep * (boost ? 0.9 : 0.4));

Effect.ShadersStore.boreVertexShader = VERT;
Effect.ShadersStore.boreFragmentShader = `${HEAD}
uniform vec3 uAxis, uSide, uTop; uniform float uRun, uSpeed, uHeat, uLiquid, uDepthK, uRock;
// The colour of something this hot, in kelvin, as the eye sees it after getting used to the brightness.
vec3 hot(float t){ float k = t / 1000.; vec3 c = vec3(1., clamp((k - .75) * .17, 0., .80), clamp((k - 2.4) * .12, 0., .40)); return c * smoothstep(.75, 1.9, k) * .62; }
void main(){
  vec3 d = normalize(vW - uCam), o = uCam; float R = 15., dz = dot(d, uAxis); vec2 dr = vec2(dot(d, uSide), dot(d, uTop)), q = vec2(dot(o, uSide), dot(o, uTop)); float zo = dot(o, uAxis);
  float l = length(q); if (l > R * .93) q *= R * .93 / l; float a = max(dot(dr, dr), 1e-7), b = dot(q, dr), t = (-b + sqrt(max(0., b * b - a * (dot(q, q) - R * R)))) / a, front = 26.; bool face = false;
  if (dz > 0.) { float tf = (front - zo) / dz; if (tf < t) { t = tf; face = true; } }
  vec2 w = q + dr * t; float z = zo + dz * t, ang = atan(w.y, w.x), away = min(t, 900.);
  float blur = smoothstep(150., 6000., uSpeed), s = z + uRun; vec2 u = vec2(cos(ang), sin(ang)) * 3.2;
  float grain = mix(fbm(vec3(u * 1.6, s * .22)), fbm(vec3(u * 3.4, s * .004 + uTime * .7)), blur), cracks = pow(1. - abs(vn(vec3(u * 2.3, s * .17 * (1. - blur))) - .5) * 2., 9.) * (1. - blur * .7), ring = (.5 + .5 * sin(s * 2.1)) * (1. - blur);
  // Granite, then green-black mantle rock, then metal.
  vec3 rock = mix(vec3(.30,.26,.23), vec3(.13,.17,.09), smoothstep(.0, .12, uDepthK)); rock = mix(rock, vec3(.34,.32,.30), smoothstep(.44, .46, uDepthK)); rock *= .45 + .9 * grain;
  float lamp = exp(-away * .018) * (.35 + .65 * smoothstep(-.4, .9, dz)); vec3 col = rock * lamp * 1.1 * (.85 + .15 * ring);
  // Rock glows by itself. Freshly cut walls right behind the cutting face are hotter.
  float cut = face ? 1. : exp(-max(0., front - z) * .16); vec3 glow = hot(uHeat) * (.35 + .9 * grain + cracks * .8) * mix(1., .75 + .5 * vn(vec3(u, s * .02 - uTime * .4)), uLiquid);
  col += glow * .8 + cut * (vec3(1.0,.34,.07) + hot(uHeat) * .5) * (.25 + 1.3 * pow(grain, 1.5)) * mix(.35, 1.2, smoothstep(0., 60., uSpeed));
  if (face) { float r = length(w) / R; col += vec3(1.,.75,.4) * exp(-r * r * 5.) * (.4 + grain) * smoothstep(0., 40., uSpeed); }
  // Behind the ship the rock closes again; far away you see only its glow, or the dark.
  col = mix(col, hot(uHeat) * .55, 1. - exp(-away * mix(.006, .03, uLiquid)));
  gl_FragColor = vec4(col * uRock + dith(), 1.); gl_FragDepthEXT = 1.;
}`;

export class Bore {
  m: Mesh;
  run: number;
  constructor(scene: Scene) {
    this.m = MeshBuilder.CreateSphere('bore', { diameter: 60, segments: 12 }, scene);
    this.m.material = shader(scene, 'bore', [
      'uAxis',
      'uSide',
      'uTop',
      'uRun',
      'uSpeed',
      'uHeat',
      'uLiquid',
      'uDepthK',
      'uRock',
    ]);
    this.m.layerMask = WET;
    this.m.isPickable = false;
    this.m.alwaysSelectAsActiveMesh = true;
    this.m.setEnabled(false);
    this.run = 0;
  }
  /** `at`: the camera counted from the ship, `axis`: where the ship goes. */
  update(dt: number, on: boolean, at: Vector3, axis: Vector3, up: Vector3, speed: number, deep: number) {
    this.m.setEnabled(on);
    if (!on) return;
    this.run = (this.run + speed * dt) % 4000;
    const q = inside(deep),
      m = this.m.material as ShaderMaterial,
      side = Vector3.Cross(up, axis).normalize();
    this.m.position = at;
    m.setVector3('uAxis', axis);
    m.setVector3('uSide', side);
    m.setVector3('uTop', Vector3.Cross(axis, side));
    m.setFloat('uRun', this.run);
    m.setFloat('uSpeed', speed);
    m.setFloat('uHeat', q.T);
    m.setFloat('uLiquid', q.liquid ? 1 : 0);
    m.setFloat('uDepthK', deep / 6371000);
    m.setFloat('uRock', 1);
  }
}
