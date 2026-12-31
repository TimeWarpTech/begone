// The world over the water as an eye in the water sees it: the coast, houses, trees, boats and the sky stand in the round window straight above,
// squeezed together by the surface. For that the same things of the same scene are drawn into the six sides of a small cube, a side a picture.
import type { Mesh, RenderTargetTexture, Scene } from '#core/babylon.ts';
import { ReflectionProbe, Vector3 } from '#core/babylon.ts';
import { Flocks } from '#world/flock.ts';

type Drawn = Mesh & { flock?: boolean; count?: number };
const SIZE = 512,
  SIDES = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, -1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ].map((v) => Vector3.FromArray(v));

/** The sides of the cube in which something over the horizon can be seen. */
export const sidesOver = (up: { x: number; y: number; z: number }) =>
  SIDES.flatMap((s, i) => (s.x * up.x + s.y * up.y + s.z * up.z > -0.82 ? [i] : []));

export class DryView {
  readonly cube: RenderTargetTexture;
  private readonly scene: Scene;
  private readonly probe: ReflectionProbe;
  private readonly flocks: Flocks;
  /** The side to draw now, and those drawn since the last long pause. */
  private side = -1;
  private turn = 0;
  private done = new Set<number>();
  private sides: number[] = [];
  /** shown: all meshes that are switched on. wet: the mark of what is seen in the water itself, which is left out here. */
  constructor(scene: Scene, shown: Iterable<Drawn>, wet: number) {
    this.scene = scene;
    this.flocks = new Flocks(scene);
    this.probe = new ReflectionProbe('dryView', SIZE, scene, false, true, true);
    this.cube = this.probe.cubeTexture;
    this.cube.renderList = [];
    this.cube.onClearObservable.add((engine) => {
      if (this.now === this.side) engine.clear(scene.clearColor, true, true, true);
    });
    this.cube.onBeforeRenderObservable.add((side) => {
      this.now = side;
    });
    const out = { data: [] as Mesh[], length: 0 };
    this.cube.getCustomRenderList = (side) => {
      out.length = out.data.length = 0;
      if (side !== this.side) return out.data;
      this.flocks.begin();
      for (const m of shown) {
        if (m.layerMask & wet) continue;
        if (m.flock) {
          if (m.count) this.flocks.add(m);
        } else if (m.isVisible && m.isInFrustum(scene.frustumPlanes)) out.data[out.length++] = m;
      }
      this.flocks.end(out);
      return out.data;
    };
  }
  private now = 0;
  get ready() {
    return this.sides.length > 0 && this.sides.every((s) => this.done.has(s));
  }
  /** Once a frame. at: just over the water, in drawing space. every: a side in so many frames, 0 for none. */
  update(at: Vector3, up: Vector3, every: number) {
    const list = this.scene.customRenderTargets,
      i = list.indexOf(this.cube);
    if (!every) {
      if (i >= 0) list.splice(i, 1);
      this.done.clear();
      return;
    }
    this.sides = sidesOver(up);
    const due = ++this.turn % every === 0;
    if (due) {
      this.side = this.sides[(this.turn / every) % this.sides.length];
      this.done.add(this.side);
      this.probe.position.copyFrom(at);
      if (i < 0) list.push(this.cube);
    } else if (i >= 0) list.splice(i, 1);
  }
}
