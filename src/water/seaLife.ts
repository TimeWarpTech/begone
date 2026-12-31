// Fish and jellyfish round the eye, in the main scene over the reef. All invented: kinds, numbers and ways. They think in src/underwater/fish.ts.
import { Matrix, type Mesh, Quaternion, type Scene, type ShaderMaterial, Vector3 } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { makeField } from '#underwater/field.ts';
import { School, SPECIES } from '#underwater/fish.ts';
import { coral, fishShape, random } from '#underwater/flora.ts';
import type { Field, Fish, Reef, Vec3 } from '#underwater/types.ts';
import { type ReefWorld, reefMaterial } from './reefWorld.ts';
import { copiesOf } from './seaMesh.ts';
import type { WaterView } from './waterView.ts';

/** Seen up to here, m. A fish further away than the last number is moved up to the edge of sight. */
const SIGHT = 38,
  LEFT = 44,
  JELLIES = 12,
  /** Side of the square in which each jellyfish has one place, m. */
  FIELD = 40,
  /** No fish where the water is shallower, m. */
  LEAST = 2.5;

/** The matrix of a fish: nose along its way, up and down with its climb, leaning into its turns. */
export function poseOf(f: Fish, out: Matrix) {
  const q = Quaternion.RotationYawPitchRoll(-Math.atan2(f.v[2], f.v[0]), 0, 0),
    pitch = Math.atan2(f.v[1], Math.hypot(f.v[0], f.v[2])) * 0.8;
  q.multiplyInPlace(Quaternion.RotationAxis(new Vector3(0, 0, 1), pitch)).multiplyInPlace(
    Quaternion.RotationAxis(new Vector3(1, 0, 0), f.roll),
  );
  Matrix.ComposeToRef(new Vector3(f.size, f.size, f.size), q, new Vector3(...f.p), out);
  return out;
}
const wrap = (v: number, middle: number) => middle + ((((v - middle + FIELD / 2) % FIELD) + FIELD) % FIELD) - FIELD / 2;

export class SeaLife {
  private readonly scene: Scene;
  private readonly world: ReefWorld;
  private readonly view: WaterView;
  private readonly radius: number;
  private readonly field: Field = makeField(7);
  private made: { fish: Mesh[]; jelly: Mesh; materials: ShaderMaterial[] } | null = null;
  private school: School | null = null;
  private time = 0;
  private readonly jellies: { x: number; deep: number; z: number; size: number; phase: number }[];
  /** radius: of the Earth. */
  constructor(scene: Scene, world: ReefWorld, view: WaterView, radius: number) {
    this.scene = scene;
    this.world = world;
    this.view = view;
    this.radius = radius;
    const r = random(41);
    this.jellies = Array.from({ length: JELLIES }, () => ({
      x: r() * FIELD,
      deep: 0.2 + 0.6 * r(),
      z: r() * FIELD,
      size: 0.5 + r(),
      phase: r() * 6.28,
    }));
  }
  private make() {
    const { scene, world } = this,
      fish = reefMaterial(scene, 'FISH'),
      jelly = reefMaterial(scene, 'JELLY'),
      m = copiesOf(scene, 'jellyfish', coral('jelly', 7), jelly, world.root),
      hues = new Float32Array(JELLIES * 4);
    this.jellies.forEach((j, i) => {
      hues.set([...(i % 2 ? [0.1, 0.5, 0.9] : [0.6, 0.15, 0.8]), j.phase], i * 4);
    });
    m.thinInstanceSetBuffer('matrix', new Float32Array(JELLIES * 16), 16, false);
    m.thinInstanceSetBuffer('idata', hues, 4, false);
    return {
      fish: SPECIES.map((s) => copiesOf(scene, s.name, fishShape(s.deep, s.wide, Q.big ? 0.7 : 0.5), fish, world.root)),
      jelly: m,
      materials: [fish, jelly],
    };
  }
  private hide() {
    if (this.made) for (const m of [...this.made.fish, this.made.jelly]) m.setEnabled(false);
  }
  /** Once a frame, after the reef. diver: who swims there, in the frame of the reef. level: of the water, m over the middle sea level. */
  update(dt: number, level: number, diver: Vec3 | null) {
    const { world } = this,
      { x, y, z } = world.eye,
      reef = world.on && world.reach > 40 ? world.solid() : null,
      bed = reef ? reef.sandY(x, z) : 0;
    if (!reef || y > level + 30 || level - bed < LEAST) {
      this.hide();
      return;
    }
    this.made ??= this.make();
    this.time += dt;
    const centre: Vec3 = [x, (level + bed) / 2, z];
    if (!this.school || Math.hypot(this.school.centre[0] - x, this.school.centre[2] - z) > 400)
      this.school = new School(reef, this.field, { count: Q.big ? 170 : 90, seed: 7, centre, radius: 16, level });
    const school = this.school;
    school.reef = reef;
    school.level = level;
    school.centre = centre;
    school.follow(LEFT);
    school.step(dt, this.time, diver);
    this.placeFish(school, x, z, level);
    this.placeJellies(reef, x, z, level);
    for (const m of this.made.materials) this.view.bind(m);
  }
  private drop(x: number, z: number) {
    return (x * x + z * z) / (2 * this.radius);
  }
  private placeFish(school: School, x: number, z: number, level: number) {
    const M = new Matrix();
    this.made?.fish.forEach((mesh, k) => {
      const seen = school.fish.filter(
          (f) => f.k === k && Math.hypot(f.p[0] - x, f.p[2] - z) < SIGHT && f.p[1] < level - 0.3,
        ),
        matrix = new Float32Array(seen.length * 16),
        data = new Float32Array(seen.length * 4);
      seen.forEach((f, i) => {
        poseOf(f, M).copyToArray(matrix, i * 16);
        matrix[i * 16 + 13] -= this.drop(f.p[0], f.p[2]);
        data.set([f.effort, Math.max(-1, Math.min(1, f.turn * 0.4)), f.k, f.phase % (20 * Math.PI)], i * 4);
      });
      mesh.setEnabled(seen.length > 0);
      if (!seen.length) return;
      mesh.thinInstanceSetBuffer('matrix', matrix, 16, false);
      mesh.thinInstanceSetBuffer('idata', data, 4, false);
    });
  }
  private placeJellies(reef: Reef, ex: number, ez: number, level: number) {
    const mesh = this.made?.jelly,
      t = this.time,
      M = new Float32Array(JELLIES * 16);
    this.jellies.forEach((j, i) => {
      const x = wrap(j.x + t * this.field.flow[0] * 0.6 + Math.sin(t * 0.13 + j.phase) * 1.5, ex),
        z = wrap(j.z + t * this.field.flow[2] * 0.6 + Math.cos(t * 0.11 + j.phase) * 1.5, ez),
        room = level - reef.sandY(x, z);
      const y =
        level - 0.8 - (room - 2) * j.deep + Math.sin(t * 0.3 + j.phase) * 0.4 + 0.08 * Math.sin(t * 2.2 + j.phase);
      // At the edge of its square it is small, so nobody sees it change sides. None in the rock.
      const edge = FIELD / 2 - Math.max(Math.abs(x - ex), Math.abs(z - ez)),
        s = room < 4 || reef.sdf(x, y - 0.6, z) < 0.3 ? 0 : j.size * Math.min(1, edge / 4);
      M.set([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, x, Math.min(y, level - 0.8) - this.drop(x, z), z, 1], i * 16);
    });
    mesh?.setEnabled(true);
    mesh?.thinInstanceSetBuffer('matrix', M, 16, false);
  }
}
