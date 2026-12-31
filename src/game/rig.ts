// What goes with the ship: flight model, bore, ocean, weather, dust and the effects around it.
import { Weather } from '#atmosphere/weather.ts';
import type { Mesh, Vector3 } from '#core/babylon.ts';
import { Effect, MeshBuilder } from '#core/babylon.ts';
import { rng } from '#core/noise.ts';
import { createFlightDebug } from '#flight/debug.ts';
import { createPilot } from '#flight/pilot.ts';
import { player, ship } from '#game/actors.ts';
import { opts, sound } from '#game/input.ts';
import { camera, lit, scene } from '#game/render.ts';
import { astro, shipModel } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { city, home, nearSea, photos, sea } from '#game/worlds.ts';
import { bendInWater } from '#water/bendMaterial.ts';
import { DryView } from '#water/dryView.ts';
import { Floating } from '#water/floating.ts';
import { BOTH, Ocean, WET } from '#water/ocean.ts';
import { ReefWorld } from '#water/reefWorld.ts';
import { SeaLife } from '#water/seaLife.ts';
import { SeaTone } from '#water/seaTone.ts';
import { WaterView } from '#water/waterView.ts';
import { Bore } from '#world/deep.ts';
import { mat } from '#world/models.ts';
import { shader } from '#world/shaders.ts';

export let pilot: ReturnType<typeof createPilot>;
export let flightDebug: {
  toggle(): void;
  readonly on: boolean;
  update(
    flight: import('../flight/FlightDynamics').FlightDynamics | null,
    project: (point: import('#ship/types.ts').Vec3) => [number, number] | null,
  ): void;
};
let onlyArcade: boolean;
export let bore: Bore;
export let ocean: Ocean;
export let DRYEYE: number;
export let reef: ReefWorld;
export let seaLife: SeaLife;
export let floating: Floating;
export let dryView: DryView;
export let seaTone: SeaTone;
/** How things in the water are seen in this frame. */
export const waterView = new WaterView();
export let weather: Weather;
export let dust: {
  m: Mesh;
  buf: Float32Array<ArrayBuffer>;
  size: number;
  pts: number[][];
};
export let ice: {
  m: Mesh;
  buf: Float32Array<ArrayBuffer>;
  size: number;
  pts: number[][];
};
export let tunnel: Mesh;
export let streaks: Mesh;
export let shieldMesh: Mesh;

export const arcade = () => onlyArcade || opts.flight !== 'sim';
// Speed streaks and, near Saturn's rings, drifting ice.
const motesMesh = (name: string, n: number, color: string, alpha: number, size: number) => {
  const m = MeshBuilder.CreateIcoSphere(name, { radius: 0.5, subdivisions: 1 }, scene),
    buf = new Float32Array(n * 16);
  m.material = mat(scene, name, alpha < 1 ? '#000000' : color, alpha < 1 ? { emit: color, alpha } : { spec: 0.3 });
  m.alwaysSelectAsActiveMesh = true;
  m.thinInstanceSetBuffer('matrix', buf, 16, false);
  const r = rng(n);
  return { m, buf, size, pts: Array.from({ length: n }, () => [r(), r(), r(), r()]) };
};

/** The person in the water is bent and tinted by it as the floor is. */
export const bendPerson = () =>
  bendInWater(
    astro.root.getChildMeshes().map((m) => m.material),
    waterView,
    () => player.swim || player.deep > 0,
  );

export function initRig() {
  // The ship flies by forces (src/flight). The old direct steering is left for warp, the autopilot, digging, diving and between the stars; the option Flying: Arcade (or ?arcade) keeps it everywhere.
  pilot = createPilot(ship);
  flightDebug = createFlightDebug();
  onlyArcade = new URLSearchParams(location.search).has('arcade');
  ship.phys = false;
  ship.off = false;
  bore = new Bore(scene);
  ocean = new Ocean(scene, home, sea as ConstructorParameters<typeof Ocean>[2]);
  DRYEYE = camera.layerMask;
  // The floor near the coast stands in the world itself, seen from above and from below (reefWorld.ts). ?noreef keeps the plain sea floor.
  ocean.near = nearSea;
  ocean.reef = reef = new ReefWorld(scene, home, nearSea, waterView);
  reef.off = new URLSearchParams(location.search).has('noreef');
  seaLife = new SeaLife(scene, reef, waterView, home.R);
  floating = new Floating(scene, reef, waterView);
  seaTone = new SeaTone((x, y) => photos.pixels(x, y));
  ocean.dry = dryView = new DryView(scene, lit, WET);
  bendPerson();
  weather = new Weather(scene, home as ConstructorParameters<typeof Weather>[1], {
    thunder: (m: number) => sound.thunder(m),
    noise: (r: number, w: number) => sound.weather(r, w),
    floor: (p: Vector3) => {
      if (state.mode !== 'foot') return null;
      const v = p.subtract(home.pos),
        l = v.length(),
        u = v.scale(1 / l),
        g = home.ground(u);
      return Math.abs(g.r - l) < 5 && !city.inside(u, g.r + 0.3) ? home.pos.add(u.scale(g.r + 0.03)) : null;
    },
  });
  dust = motesMesh('dust', 240, '#c6dcff', 0.5, 260);
  ice = motesMesh('ice', 900, '#d9d2c4', 1, 900);
  for (const m of [...shipModel.root.getChildMeshes(), ...astro.root.getChildMeshes(), dust.m]) m.layerMask = BOTH; // seen under water too
  Effect.ShadersStore.tunnelVertexShader = `precision highp float; attribute vec3 position; uniform mat4 world, viewProjection; varying vec3 vP; void main(){ vP = position; gl_Position = viewProjection * world * vec4(position,1.); gl_Position.z = 0.; }`;
  Effect.ShadersStore.tunnelFragmentShader = `#extension GL_EXT_frag_depth : enable
precision highp float; varying vec3 vP; uniform vec3 uFwd; uniform float uTime, uK;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); } float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){ vec3 d = normalize(vP), x = normalize(cross(vec3(.01,1.,.02), uFwd)), y = cross(uFwd, x); float a = atan(dot(d,y), dot(d,x)), c = acos(clamp(dot(d,uFwd),-1.,1.)); float z = 1. / (c + .02);
  float s = n(vec2(cos(a) * 9. + 20., sin(a) * 9. + z * .5 - uTime * 6.)) * n(vec2(cos(a) * 30. + 50., sin(a) * 30. + z * .2 - uTime * 11.));
  vec3 col = mix(vec3(1.4,.35,.08), vec3(.35,.6,1.8), uK) * pow(s, 1.6) * 5. * smoothstep(.0, .5, c); col += vec3(.9,.95,1.) * exp(-c * mix(60., 1.2, uK * uK * uK)) * uK * uK * 6.; gl_FragColor = vec4(col, 1.); gl_FragDepthEXT = .16; }`;
  tunnel = MeshBuilder.CreateSphere('tunnel', { diameter: 50, segments: 12 }, scene);
  tunnel.material = shader(scene, 'tunnel', ['uK']);
  tunnel.alwaysSelectAsActiveMesh = true;
  tunnel.setEnabled(false);
  streaks = MeshBuilder.CreateSphere('streaks', { diameter: 60, segments: 16 }, scene);
  streaks.material = shader(scene, 'streaks', ['uDir', 'uAmt'], [], { blend: 'add' });
  streaks.alwaysSelectAsActiveMesh = true;
  streaks.alphaIndex = 0;
  streaks.setEnabled(false);
  shieldMesh = MeshBuilder.CreateSphere('shield', { diameter: 1, segments: 24 }, scene);
  shieldMesh.material = shader(scene, 'shield', ['uAmt'], [], { blend: 'add' });
  shieldMesh.material.backFaceCulling = true;
  shieldMesh.scaling.set(32, 18, 42);
  shieldMesh.position.set(0, 0.5, 2);
  shieldMesh.parent = shipModel.root;
  shieldMesh.layerMask = BOTH;
  shieldMesh.setEnabled(false);
}
