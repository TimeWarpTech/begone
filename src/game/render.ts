// The scene, the camera, the lights and the film effects.
import {
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  FreeCamera,
  HemisphericLight,
  ImageProcessingConfiguration,
  InstancedMesh,
  Mesh,
  PerfCounter,
  Quaternion,
  Scene,
  ShadowGenerator,
  SpotLight,
  Vector3,
} from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { engine } from '#game/boot.ts';
import type { AnyMesh, Drawn } from '#game/types.ts';
import { FWD, UP } from '#game/util.ts';
import { Flocks } from '#world/flock.ts';
import { FAR } from '#world/shaders.ts';

export let scene: Scene;
export let flocks: Flocks;
export let camera: FreeCamera;
export let camTurn: Quaternion;
export let sunLight: DirectionalLight;
export let ambient: HemisphericLight;
export let torch: SpotLight;
export let shadows: ShadowGenerator;
export let pipe: DefaultRenderingPipeline;

// nobody reads the library's own statistics
const awake = { data: [] as Drawn[], length: 0 };
export const lit = new Set<Drawn>();

export function initRender() {
  scene = new Scene(engine);
  // Thousands of tiles and forests wait in memory. Only those switched on are looked at each frame.
  PerfCounter.Enabled = false; // nobody reads the library's own statistics
  flocks = new Flocks(scene);
  {
    const add = scene.addMesh,
      set = Mesh.prototype.setEnabled;
    scene.addMesh = function (this: Scene, m: AnyMesh, all?: boolean) {
      add.call(this, m, all);
      if (m.isEnabled(false)) lit.add(m as Drawn);
    };
    scene.onMeshRemovedObservable.add((m) => lit.delete(m as Drawn));
    for (const m of scene.meshes) if (m.isEnabled(false)) lit.add(m as Drawn);
    for (const K of [Mesh, InstancedMesh])
      K.prototype.setEnabled = function (this: Mesh | InstancedMesh, on: boolean) {
        if (this.isEnabled(false) === on) return;
        set.call(this, on);
        if (!on) lit.delete(this as Drawn);
        else if (!this.isDisposed()) lit.add(this as Drawn);
      };
  }
  scene.getActiveMeshCandidates = () => {
    flocks.begin();
    let n = 0;
    for (const m of lit)
      if (m.flock && !(import.meta.env.DEV && (flocks as Flocks & { plain?: boolean }).plain && m.count)) {
        if (m.count) flocks.add(m);
      } else awake.data[n++] = m;
    awake.length = n;
    flocks.end(awake);
    return awake;
  };
  scene.clearColor = new Color4(0, 0, 0, 1);
  scene.skipPointerMovePicking = true;
  scene.autoClear = true;
  camera = new FreeCamera('cam', Vector3.Zero(), scene);
  camTurn = new Quaternion();
  camera.rotationQuaternion = camTurn;
  camera.minZ = 0.1;
  camera.maxZ = FAR;
  camera.fov = 1;
  // These lights are for the ship, the player and scenery. Planets are lit in their own shaders.
  sunLight = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
  ambient = new HemisphericLight('amb', UP, scene);
  torch = new SpotLight('torch', Vector3.Zero(), FWD, 1.5, 6, scene);
  torch.range = 90;
  torch.intensity = 0;
  sunLight.shadowFrustumSize = 150;
  sunLight.shadowMinZ = 1;
  sunLight.shadowMaxZ = 500;
  shadows = new ShadowGenerator(Q.shadow || 1024, sunLight, true);
  shadows.usePoissonSampling = true;
  shadows.bias = 0.00025;
  shadows.normalBias = 0.03;
  pipe = new DefaultRenderingPipeline('pipe', true, scene, [camera]);
  pipe.samples = Q.samples;
  pipe.bloomEnabled = Q.bloom;
  pipe.bloomThreshold = 0.9;
  pipe.bloomWeight = 0.4;
  pipe.bloomKernel = 72;
  pipe.bloomScale = 0.5;
  pipe.imageProcessing.toneMappingEnabled = true;
  pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  pipe.imageProcessing.contrast = 1.1;
  pipe.imageProcessing.exposure = 1.15;
  pipe.imageProcessing.vignetteEnabled = true;
  pipe.imageProcessing.vignetteWeight = 1.2;
}
