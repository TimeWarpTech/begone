// A real family sedan in place of some of the simple cars: near you on the road, at the kerb, and to drive yourself.
import { AssetCache } from '#core/assets.ts';
import { type Mesh, type Scene, type StandardMaterial, Vector3 } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import type { Triple } from '#core/types.ts';
import type { RideMesh } from '#ship/types.ts';
import { Crowd, loadParts, type ModelPart, meshOf } from '#world/gltf.ts';
import type { Impostors } from '#world/impostor.ts';
import { fadeMaterial } from '#world/impostor.ts';
import { around, detail, joined, type ModelData, painted, swollen } from '#world/modelData.ts';
import { mat } from '#world/models.ts';
import type { Earth } from './types.ts';

/** A car as far as drawing it goes: its middle on the ground, counted from the centre of the Earth, its axes and its paint. */
type Place = { real?: boolean; c: Vector3; r: Vector3; u: Vector3; f: Vector3; col: number[] };
type Shape = {
  /** What takes the colour of the car, the rest of it, and the lamps that glow. */
  paint: ModelData;
  rest: ModelData;
  lamps: ModelData;
  /** For the car you drive: the rest without wheels, and the four wheels around their hubs. */
  bare: ModelData;
  wheels: { x: number; z: number; data: ModelData }[];
};
type CarModel = { shape: Shape; paint: Crowd; rest: Crowd; lamps: Crowd };

/** This part of the sedans is the real one. */
export const SHARE = 0.6;
const MOST = 256,
  ASK = 170, // metres: from here on the simple model is worth loading, and stays until KEEP
  KEEP = 270,
  WHITE: Triple = [1, 1, 1],
  FRONT: Triple = [1, 0.953, 0.812],
  BACK: Triple = [0.847, 0.149, 0.122];
/** Nobody can look inside, so the seats stay out. The clear covers of the headlights would hide the lamps. */
const INSIDE = new Set(['Interior', 'Seat', 'HeadlightGlass']),
  GLOW: Record<string, Triple> = { Headlight: FRONT, DRL: FRONT, FogLight: FRONT, Taillight: BACK };

function shapeOf(parts: ModelPart[]): Shape {
  const seen = parts.filter((p) => !INSIDE.has(p.material)),
    own = (p: ModelPart) => painted(p.data, p.material === 'Paint' ? WHITE : p.color),
    isWheel = (p: ModelPart) => p.nodes.some((n) => n.startsWith('wheel_')),
    body = seen.filter((p) => p.material !== 'Paint' && !isWheel(p)),
    hubs = new Map<string, { x: number; y: number; z: number; list: ModelPart[] }>();
  for (const p of seen.filter(isWheel)) {
    const name = p.nodes.find((n) => /^wheel_[FR][LR]$/.test(n)) ?? '',
      hub = hubs.get(name) ?? { x: p.pivot[0], y: p.pivot[1], z: p.pivot[2], list: [] };
    hub.list.push(p);
    hubs.set(name, hub);
  }
  return {
    paint: joined(seen.filter((p) => p.material === 'Paint').map(own)),
    rest: joined(seen.filter((p) => p.material !== 'Paint').map(own)),
    lamps: joined(seen.filter((p) => GLOW[p.material]).map((p) => painted(swollen(p.data, 0.004), GLOW[p.material]))),
    bare: joined(body.map(own)),
    wheels: [...hubs.values()].map(({ x, y, z, list }) => ({
      x,
      z,
      data: around(joined(list.map(own)), [x, y, z]),
    })),
  };
}

export class RealCars {
  /** Are they drawn here? Then nobody else draws the cars marked `real`. */
  on = false;
  // set by the game
  pictures?: Impostors;
  /** The sedan you drive, if there is one. */
  ride?: RideMesh | null;
  private readonly scene: Scene;
  private readonly earth: Earth;
  private readonly models: AssetCache<CarModel>;
  private readonly here = new Set<CarModel>();
  private readonly dressed = new WeakSet<RideMesh>();
  private paint?: StandardMaterial;
  private glow?: StandardMaterial;
  private flat?: Mesh;
  private flatAt = new Float32Array(MOST * 16);
  private flatTint = new Float32Array(MOST * 4);
  private picture?: ModelData;
  private near = false;
  private frame = 0;
  constructor(scene: Scene, earth: Earth) {
    this.scene = scene;
    this.earth = earth;
    this.models = new AssetCache<CarModel>({
      load: async (name) => this.make(shapeOf(await loadParts(scene, `/models/${name}.glb`))),
      free: (m) => {
        for (const c of [m.paint, m.rest, m.lamps]) c.dispose();
        this.here.delete(m);
      },
    });
  }
  /** The same settings as the simple cars have, so the graphics card can use the programs it already has. */
  private look() {
    if (!this.paint) {
      this.paint = mat(this.scene, 'carPaint', '#ffffff', { spec: 0.45, power: 70 });
      fadeMaterial(this.paint);
    }
    this.glow ??= mat(this.scene, 'carLamp', '#000000', { emit: '#ffffff' });
    return { paint: this.paint, glow: this.glow };
  }
  private make(shape: Shape): CarModel {
    const { paint, glow } = this.look(),
      m = {
        shape,
        paint: new Crowd(this.scene, 'traffic', shape.paint, paint, MOST),
        rest: new Crowd(this.scene, 'traffic', shape.rest, paint, MOST),
        lamps: new Crowd(this.scene, 'traffic', shape.lamps, glow, MOST),
      };
    m.paint.mesh.receiveShadows = m.rest.mesh.receiveShadows = true;
    this.here.add(m);
    return m;
  }
  /** Draws all marked cars. `driving` have their lamps on. Call it before the simple cars are drawn. */
  update(focus: Vector3, driving: Place[], parked: Place[]) {
    if (++this.frame % 120 === 0) this.models.sweep();
    if (this.ride) this.dress(this.ride);
    const eye = this.scene.activeCamera?.position ?? Vector3.Zero(),
      o = this.earth.pos.subtract(focus),
      real = [...driving.filter((c) => c.real), ...parked.filter((c) => c.real)].slice(0, MOST),
      lit = driving.filter((c) => c.real).length,
      M = new Float32Array(real.length * 16),
      d = real.map(({ c, r, u, f }, i) => {
        const x = c.x + o.x,
          y = c.y + o.y,
          z = c.z + o.z;
        M.set([r.x, r.y, r.z, 0, u.x, u.y, u.z, 0, f.x, f.y, f.z, 0, x, y, z, 1], i * 16);
        return Math.hypot(x - eye.x, y - eye.y, z - eye.z);
      }),
      first = Math.min(...d, 1e9);
    this.near = first < (this.near ? KEEP : ASK);
    const plain = this.near ? this.models.use('cobalt-mid') : undefined,
      reach = {
        near: Q.lite ? 14 : 26,
        full: Q.lite ? 1 : Q.big ? 6 : 4,
        far: Q.lite ? 60 : 90,
        plain: Q.lite ? 16 : 60,
      },
      full = plain && first < reach.near + 25 ? this.models.use('cobalt') : undefined;
    for (const m of this.here)
      for (const c of [m.paint, m.rest, m.lamps]) {
        c.clear();
        if (m !== plain && m !== full) c.hide();
      }
    if (!plain || !this.pictures) {
      this.on = false;
      this.flat?.setEnabled(false);
      return;
    }
    if (!this.picture) this.picture = joined([plain.shape.paint, plain.shape.rest]);
    if (!this.pictures.templates.has('cobalt')) this.pictures.template('cobalt', this.picture);
    this.flat ??= this.pictures.layer('cobalt', { matrices: this.flatAt, tints: this.flatTint, near: reach.far });
    // The full model joins in when it is here; its shader is the same as the simple one's.
    const l = detail(d, full ? reach : { ...reach, full: 0 }),
      add = (m: CarModel, i: number) => {
        m.paint.add(M, i, real[i].col);
        m.rest.add(M, i);
        if (i < lit) m.lamps.add(M, i);
      };
    if (full) for (const i of l.full) add(full, i);
    for (const i of l.plain) add(plain, i);
    const close = new Set(l.plain);
    for (const i of l.flat) if (i < lit && !close.has(i)) plain.lamps.add(M, i); // lamps are seen from afar
    l.flat.forEach((i, n) => {
      this.flatAt.set(M.subarray(i * 16, i * 16 + 16), n * 16);
      this.flatTint.set([...real[i].col, 1], n * 4);
    });
    plain.paint.mesh.impostorNear = plain.rest.mesh.impostorNear = this.flat.impostorNear = l.swap;
    for (const m of full ? [full, plain] : [plain]) for (const c of [m.paint, m.rest, m.lamps]) c.commit(this.on);
    this.pictures.commit(this.flat, this.on ? l.flat.length : 0);
    if (!this.on)
      this.on = this.pictures.ready('cobalt') && (!l.plain.length || (plain.paint.ready && plain.rest.ready));
  }
  /** What throws a shadow. */
  get meshes() {
    return [...this.here].flatMap((m) => [m.paint.mesh, m.rest.mesh]).filter((m) => m.isEnabled());
  }
  /** Gives the sedan you drive its real body as soon as that is here. */
  private dress(ride: RideMesh) {
    const m = this.models.use('cobalt');
    if (!m || this.dressed.has(ride)) return;
    this.dressed.add(ride);
    const { paint, glow } = this.look(),
      old = ride.root.getChildMeshes(),
      visible = old[0]?.isVisible ?? true,
      add = (d: ModelData, material: StandardMaterial, parent: RideMesh['root'], col: Triple = WHITE) => {
        const q = meshOf(this.scene, 'ride', d, material);
        q.parent = parent;
        q.isVisible = visible;
        q.receiveShadows = material === paint;
        // One copy, drawn the way the crowd is: that needs no shader of its own.
        q.thinInstanceSetBuffer('matrix', new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), 16, true);
        if (material === paint) q.thinInstanceSetBuffer('color', new Float32Array([...col, 1]), 4, true);
      };
    add(m.shape.paint, paint, ride.root, [0.54, 0.09, 0.1]);
    add(m.shape.bare, paint, ride.root);
    add(m.shape.lamps, glow, ride.root);
    for (const axle of ride.wheels) {
      const p = (axle.parent as RideMesh['root']).position,
        w = m.shape.wheels.find((q) => q.x * p.x > 0 && q.z * p.z > 0);
      if (w) add(w.data, paint, axle);
    }
    for (const q of old) q.dispose();
  }
}
