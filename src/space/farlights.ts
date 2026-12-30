// Planets, moons and asteroids that are too far away to show a disc. They shine as points of light, as bright as they really are for an eye at this place.
import type { Scene, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import type { CelestialBody } from '#types/body.ts';
import type { ShadedMesh } from '#underwater/types.ts';
import { AU } from '#world/orbits.ts';
import { sunFree } from '#world/shade.ts';
import { seen } from './nightsky.ts';
import { pointLights } from './points.ts';
import type { EyeView } from './types.ts';

/** A world that may shine; `glint` is its colour. */
type Shiner = Pick<CelestialBody, 'name' | 'pos' | 'R'> & { def: CelestialBody['def'] & { glint?: string } };

// Brightness (magnitude) at 1 AU from the Sun and from the eye, fully lit. Planets from JPL, small worlds rounded.
const V0: Record<string, number> = {
  Mercury: -0.6,
  Venus: -4.47,
  Earth: -3.86,
  Moon: 0.21,
  Mars: -1.52,
  Jupiter: -9.4,
  Saturn: -8.88,
  Uranus: -7.19,
  Neptune: -6.87,
  Pluto: -1,
  Ceres: 3.34,
  Vesta: 3.2,
  Pallas: 4.1,
  Hygiea: 5.6,
  Eros: 10.4,
  Haumea: 0.2,
  Makemake: -0.2,
  Eris: -1.1,
  Halley: 14,
  Bennu: 20,
  Ryugu: 19,
  Io: -1.7,
  Europa: -1.4,
  Ganymede: -2.1,
  Callisto: -1,
  Titan: -1.2,
  Rhea: 0.1,
  Iapetus: 1.5,
  Enceladus: 2.1,
  Triton: -1.2,
  Charon: 1,
  Titania: 1,
  Oberon: 1.2,
  Miranda: 3.6,
  Phobos: 11.8,
  Deimos: 12.9,
};
const N = 48;
export class FarLights {
  declare mesh: ShadedMesh;
  declare pos: Float32Array;
  declare col: Float32Array;
  /** Frames until the points are worked out again. */
  declare wait: number;
  declare n?: number;

  constructor(scene: Scene) {
    const { mesh, pos, col } = pointLights(scene, 'farlights', N);
    this.mesh = mesh;
    this.pos = pos;
    this.col = col;
    this.wait = 0;
  }
  /** `eye`: where the camera is, `at`: its place in the drawn world, `s`: what the eye sees of the stars, as in `DeepSky.update`. */
  update(bodies: Shiner[], eye: Vector3, at: Vector3, s0: EyeView, on: boolean) {
    this.mesh.setEnabled(on);
    if (!on) return;
    this.mesh.position = at;
    this.mesh.material.setFloat('uDim', s0.dim);
    if (this.wait-- > 0) return;
    this.wait = 4;
    let i = 0;
    for (const b of bodies) {
      const v = V0[b.name];
      if (v === undefined || i >= N || sunFree(b, b.pos) < 0.02) continue;
      const x = b.pos.x - eye.x,
        y = b.pos.y - eye.y,
        z = b.pos.z - eye.z,
        l = Math.hypot(x, y, z),
        s = Math.hypot(b.pos.x, b.pos.y, b.pos.z);
      if (b.R / l > 0.0012) continue;
      const c = clamp((x * b.pos.x + y * b.pos.y + z * b.pos.z) / l / s, -1, 1),
        a = Math.acos(c),
        lit = Math.max(1e-4, (Math.sin(a) + (Math.PI - a) * c) / Math.PI),
        m = v + 5 * Math.log10((l * s) / AU / AU) - 2.5 * Math.log10(lit);
      if (m > s0.limit) continue;
      const see = seen(m, s0.limit, (x * s0.up.x + y * s0.up.y + z * s0.up.z) / l, s0.air);
      if (see <= 0) continue;
      const k = Math.min(12, 3 * 10 ** (-0.2 * (m - 1))) * see,
        h = b.def.glint ?? '#ffffff',
        size = Math.max(0.62 * s0.px, 0.0005) * (1 + 0.25 * Math.min(5, Math.max(0, 1.5 - m)));
      for (let q = 0; q < 4; q++) {
        const p = (i * 4 + q) * 3,
          o = (i * 4 + q) * 4;
        this.pos[p] = x / l;
        this.pos[p + 1] = y / l;
        this.pos[p + 2] = z / l;
        for (let e = 0; e < 3; e++)
          this.col[o + e] = (0.35 + (0.65 * parseInt(h.slice(1 + e * 2, 3 + e * 2), 16)) / 255) * k;
        this.col[o + 3] = size;
      }
      i++;
    }
    this.pos.fill(1, i * 12);
    this.col.fill(0, i * 16);
    this.n = i;
    this.mesh.updateVerticesData('position', this.pos);
    this.mesh.updateVerticesData('color', this.col);
  }
}
