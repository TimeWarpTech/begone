// Things to ride: on the road, on water and in the air. Grip, turning, lift and falling all follow the real gravity and air of the planet.
import {
  Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  type StandardMaterial,
  TransformNode,
  Vector3,
} from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { mat } from '#world/models.ts';
import type { Ride, RideEvent, RideInput, RideMesh, RideName, Rider, RideWorld } from './types.ts';

const dot = Vector3.Dot,
  ease = (k: number, dt: number) => 1 - Math.exp(-k * dt),
  UP = Vector3.Up(),
  RIGHT = Vector3.Right();
const flat = (v: Vector3, u: Vector3) => v.subtract(u.scale(dot(v, u))),
  tangent = (v: Vector3, u: Vector3): Vector3 => {
    const t = flat(v, u);
    return t.lengthSquared() < 1e-8 ? tangent(Math.abs(u.y) < 0.9 ? UP : RIGHT, u) : t.normalize();
  };
const look = (f: Vector3, u: Vector3) => {
  const z = f.normalizeToNew(),
    x = Vector3.Cross(u, z).normalize();
  return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z);
};
const turn = (v: Vector3, u: Vector3, a: number) => v.applyRotationQuaternion(Quaternion.RotationAxis(u, a));

// Speeds in m/s, accelerations in m/s². R: tightest turn in metres. w: half width. mu: grip. off: how well it copes off the road. cam: camera height and distance.
export const TYPES: Record<RideName, Ride> = {
  car: {
    name: 'Car',
    kind: 'ground',
    max: 45,
    boost: 62,
    acc: 6.5,
    brake: 10,
    R: 5.5,
    w: 1.05,
    mu: 0.95,
    off: 0.6,
    roll: 0.012,
    drag: 0.0011,
    cam: [2.5, 7.5],
    len: 4.4,
    wheel: 0.34,
    engine: 1,
  },
  // A family sedan with 106 hp. Its body is a model that arrives a moment later (realCars.ts); until then it looks like the simple car.
  sedan: {
    name: 'Sedan',
    kind: 'ground',
    max: 36,
    boost: 47,
    acc: 4.2,
    brake: 9.5,
    R: 5.4,
    w: 1,
    mu: 0.9,
    off: 0.55,
    roll: 0.012,
    drag: 0.0012,
    cam: [2.4, 7.2],
    len: 4.48,
    wheel: 0.317,
    engine: 1,
  },
  moto: {
    name: 'Motorcycle',
    kind: 'ground',
    max: 52,
    boost: 78,
    acc: 9,
    brake: 9.5,
    R: 3.6,
    w: 0.45,
    mu: 1,
    off: 0.6,
    roll: 0.012,
    drag: 0.0012,
    lean: 1,
    cam: [2.2, 5.5],
    len: 2.2,
    wheel: 0.33,
    engine: 1,
    seat: [0, 0, 0],
    pose: 'ride',
  },
  bike: {
    name: 'Bicycle',
    kind: 'ground',
    max: 9,
    boost: 15,
    acc: 2.4,
    brake: 6,
    R: 2.4,
    w: 0.35,
    mu: 0.9,
    off: 0.75,
    roll: 0.006,
    drag: 0.004,
    lean: 1,
    hop: 2.4,
    cam: [2.1, 4.8],
    len: 1.8,
    wheel: 0.35,
    seat: [0, 0, 0],
    pose: 'pedal',
  },
  skate: {
    name: 'Skateboard',
    kind: 'ground',
    max: 6.5,
    boost: 11,
    acc: 2.6,
    brake: 4,
    R: 1.8,
    w: 0.35,
    mu: 0.8,
    off: 0.3,
    roll: 0.012,
    drag: 0.005,
    lean: 0.6,
    hop: 3,
    cam: [2.2, 4.6],
    len: 0.9,
    wheel: 0.04,
    seat: [0, 0.13, 0],
    pose: 'stand',
  },
  boat: {
    name: 'Boat',
    kind: 'ground',
    water: true,
    max: 18,
    boost: 30,
    acc: 4,
    brake: 3,
    R: 9,
    w: 1.3,
    mu: 0.6,
    off: 1,
    roll: 0.02,
    drag: 0.004,
    lean: 0.35,
    cam: [3, 9],
    len: 6,
    wheel: 1,
    engine: 1,
    seat: [0, 0.6, -0.9],
    pose: 'stand',
  },
  plane: {
    name: 'Plane',
    kind: 'plane',
    max: 95,
    boost: 95,
    acc: 9,
    stall: 27,
    w: 4.2,
    cam: [3.4, 14],
    len: 8,
    engine: 1,
  },
  heli: {
    name: 'Helicopter',
    kind: 'hover',
    max: 60,
    boost: 85,
    climb: 11,
    yaw: 1.3,
    resp: 0.8,
    w: 2.6,
    cam: [3.6, 14],
    len: 9,
    engine: 1,
  },
  balloon: {
    name: 'Hot-air balloon',
    kind: 'hover',
    max: 5,
    boost: 9,
    climb: 4.5,
    yaw: 0.5,
    resp: 0.35,
    w: 1.2,
    cam: [6, 24],
    len: 2,
    seat: [0, 0.17, 0],
    pose: 'stand',
  },
};

/** Metres of the real ones: a Cessna 172 (span), a balloon for four people (width of the envelope), a Robinson R44 (rotor). */
export const REAL = { plane: 11, balloon: 16.5, heli: 10 };

function build(scene: Scene, type: RideName) {
  const root = new TransformNode(`ride-${type}`, scene),
    M: Record<string, StandardMaterial> = {},
    out: RideMesh = { root, wheels: [], front: [], spin: [] };
  const m = (n: string, c: string, o?: { spec?: number; power?: number; emit?: string }) =>
    (M[n + c] ??= mat(scene, `ride${n}`, c, o));
  const put = (q: Mesh, material: StandardMaterial, x: number, y: number, z: number, parent: TransformNode = root) => {
    q.material = material;
    q.parent = parent;
    q.position.set(x, y, z);
    return q;
  };
  const box = (
    w: number,
    h: number,
    d: number,
    material: StandardMaterial,
    x: number,
    y: number,
    z: number,
    parent?: TransformNode,
  ) => put(MeshBuilder.CreateBox('p', { width: w, height: h, depth: d }, scene), material, x, y, z, parent);
  const rod = (
    len: number,
    d: number,
    material: StandardMaterial,
    x: number,
    y: number,
    z: number,
    rx = 0,
    rz = 0,
    parent?: TransformNode,
    d2 = d,
  ) => {
    const q = put(
      MeshBuilder.CreateCylinder('p', { height: len, diameterBottom: d, diameterTop: d2, tessellation: 10 }, scene),
      material,
      x,
      y,
      z,
      parent,
    );
    q.rotation.set(rx, 0, rz);
    return q;
  };
  const ball = (
    sx: number,
    sy: number,
    sz: number,
    material: StandardMaterial,
    x: number,
    y: number,
    z: number,
    parent?: TransformNode,
  ) => {
    const q = put(MeshBuilder.CreateSphere('p', { diameter: 1, segments: 8 }, scene), material, x, y, z, parent);
    q.scaling.set(sx, sy, sz);
    return q;
  };
  const dark = m('dark', '#23262c'),
    steel = m('steel', '#a9afb6', { spec: 0.6 }),
    glass = m('glass', '#16303f', { spec: 1, power: 110 }),
    lamp = m('lamp', '#000000', { emit: '#fff3cf' }),
    tail = m('tail', '#000000', { emit: '#e0312a' });
  /** A wheel that rolls. Front wheels hang on a node that steers. */
  const wheel = (r: number, w: number, x: number, z: number, front?: boolean, thin?: boolean) => {
    const s = new TransformNode('steer', scene);
    s.parent = root;
    s.position.set(x, r, z);
    const a = new TransformNode('axle', scene);
    a.parent = s;
    if (thin) {
      const t = put(
        MeshBuilder.CreateTorus('p', { diameter: r * 2 - w, thickness: w, tessellation: 24 }, scene),
        dark,
        0,
        0,
        0,
        a,
      );
      t.rotation.z = Math.PI / 2;
      for (let i = 0; i < 3; i++) rod(r * 1.9, 0.015, steel, 0, 0, 0, (i * Math.PI) / 3, 0, a);
    } else {
      rod(w, r * 2, dark, 0, 0, 0, 0, Math.PI / 2, a);
      rod(w * 1.05, r * 1.1, steel, 0, 0, 0, 0, Math.PI / 2, a);
      box(w * 1.08, r * 1.0, r * 0.2, dark, 0, 0, 0, a);
    }
    out.wheels.push(a);
    if (front) out.front.push(s);
    return s;
  };
  if (type === 'car' || type === 'sedan') {
    const c = m('paint', type === 'car' ? '#d92f8a' : '#8a1719', { spec: 0.5, power: 80 });
    box(1.8, 0.5, 4.3, c, 0, 0.62, 0);
    box(1.74, 0.16, 3.9, c, 0, 0.93, 0);
    const cab = put(
      MeshBuilder.CreateCylinder('p', { height: 0.56, diameterBottom: 2.36, diameterTop: 1.8, tessellation: 4 }, scene),
      glass,
      0,
      1.24,
      -0.25,
    );
    cab.rotation.y = Math.PI / 4;
    cab.position.setAll(0);
    cab.parent = null;
    cab.bakeCurrentTransformIntoVertices();
    cab.parent = root;
    cab.position.set(0, 1.24, -0.25);
    cab.scaling.set(1, 1, 1.35);
    box(1.26, 0.05, 1.7, c, 0, 1.53, -0.25);
    box(1.84, 0.18, 0.2, dark, 0, 0.45, 2.12);
    box(1.84, 0.18, 0.2, dark, 0, 0.45, -2.12);
    for (const s of [-1, 1]) {
      box(0.38, 0.14, 0.06, lamp, s * 0.62, 0.72, 2.15);
      box(0.4, 0.12, 0.06, tail, s * 0.62, 0.76, -2.15);
      if (type === 'car') for (const z of [1.35, -1.35]) wheel(0.34, 0.24, s * 0.86, z, z > 0);
      else for (const z of [1.31, -1.31]) wheel(0.317, 0.19, s * 0.7535, z, z > 0);
    }
  } else if (type === 'moto') {
    const c = m('paint', '#ff8a1e', { spec: 0.5 });
    wheel(0.33, 0.14, 0, 0.78, true);
    wheel(0.33, 0.18, 0, -0.72);
    ball(0.36, 0.34, 0.72, c, 0, 0.92, 0.18);
    box(0.28, 0.1, 0.75, dark, 0, 0.88, -0.45);
    box(0.3, 0.36, 0.5, steel, 0, 0.5, 0.05);
    ball(0.32, 0.36, 0.3, c, 0, 1.02, 0.66);
    ball(0.18, 0.18, 0.1, lamp, 0, 1.0, 0.82);
    for (const s of [-1, 1]) {
      rod(0.85, 0.05, steel, s * 0.11, 0.68, 0.68, -0.38);
      rod(0.7, 0.07, steel, s * 0.17, 0.36, -0.5, 1.5);
    }
    rod(0.72, 0.035, dark, 0, 1.13, 0.5, 0, Math.PI / 2);
    box(0.16, 0.06, 0.05, tail, 0, 0.9, -0.84);
  } else if (type === 'bike') {
    const c = m('paint', '#2980b9', { spec: 0.4 });
    wheel(0.35, 0.04, 0, 0.52, true, true);
    wheel(0.35, 0.04, 0, -0.52, false, true);
    rod(0.62, 0.035, c, 0, 0.78, 0.05, 1.45);
    rod(0.68, 0.035, c, 0, 0.56, 0.12, 0.8);
    rod(0.56, 0.035, c, 0, 0.6, -0.2, -0.28);
    rod(0.5, 0.025, c, 0, 0.33, -0.3, 1.5);
    rod(0.62, 0.03, steel, 0, 0.66, 0.44, -0.27);
    rod(0.5, 0.025, dark, 0, 0.98, 0.36, 0, Math.PI / 2);
    box(0.13, 0.05, 0.26, dark, 0, 0.9, -0.28);
    const crank = new TransformNode('crank', scene);
    crank.parent = root;
    crank.position.set(0, 0.32, -0.08);
    rod(0.03, 0.17, steel, 0, 0, 0, 0, Math.PI / 2, crank);
    for (const s of [-1, 1]) {
      rod(0.17, 0.02, steel, s * 0.06, s * 0.085, 0, 0, 0, crank);
      box(0.1, 0.02, 0.08, dark, s * 0.12, s * 0.17, 0, crank);
    }
    out.crank = crank;
  } else if (type === 'skate') {
    const c = m('paint', '#8e3bc4', { spec: 0.2 });
    box(0.22, 0.02, 0.6, c, 0, 0.115, 0);
    for (const s of [-1, 1]) {
      const e = box(0.22, 0.02, 0.16, c, 0, 0.14, s * 0.37);
      e.rotation.x = -s * 0.36;
      for (const x of [-0.09, 0.09]) wheel(0.04, 0.05, x, s * 0.23, s > 0);
    }
    box(0.2, 0.004, 0.62, dark, 0, 0.127, 0);
  } else if (type === 'boat') {
    const c = m('paint', '#f0e8d8', { spec: 0.4 }),
      stripe = m('stripe', '#c0392b', { spec: 0.3 });
    const hull = put(
      MeshBuilder.CreateCylinder('p', { height: 5, diameterTop: 0.1, diameterBottom: 2.4, tessellation: 6 }, scene),
      c,
      0,
      0.1,
      1.1,
    );
    hull.rotation.x = Math.PI / 2;
    hull.scaling.z = 0.55;
    box(2.1, 0.75, 3, c, 0, 0.2, -1.5);
    box(2.16, 0.12, 3.02, stripe, 0, 0.45, -1.5);
    box(1.7, 0.02, 2.6, dark, 0, 0.59, -1.5);
    box(1.3, 0.55, 0.4, c, 0, 0.85, -0.1);
    const s = box(1.4, 0.5, 0.05, glass, 0, 1.25, 0.05);
    s.rotation.x = -0.4;
    for (const x of [-0.45, 0.45]) {
      box(0.35, 0.7, 0.45, dark, x, 0.75, -3.1);
      rod(0.9, 0.12, steel, x, 0.05, -3.15);
    }
    box(1.6, 0.35, 0.5, stripe, 0, 0.75, -2.5);
  } else if (type === 'plane') {
    const c = m('paint', '#f0e8d8', { spec: 0.4 }),
      red = m('stripe', '#c0392b', { spec: 0.3 });
    const f = put(
      MeshBuilder.CreateLathe(
        'p',
        {
          shape: [
            [0, -4],
            [0.22, -3.9],
            [0.4, -2],
            [0.62, 0],
            [0.62, 1.6],
            [0.5, 2.6],
            [0.2, 2.85],
            [0, 2.9],
          ].map(([x, y]) => new Vector3(x, y, 0)),
          tessellation: 14,
          sideOrientation: Mesh.DOUBLESIDE,
        },
        scene,
      ),
      c,
      0,
      1.25,
      0,
    );
    f.rotation.x = Math.PI / 2;
    ball(0.95, 0.95, 2.2, glass, 0, 1.72, 0.65);
    box(10, 0.12, 1.4, c, 0, 1.95, 0.7);
    for (const s of [-1, 1]) {
      box(1.2, 0.13, 1.42, red, s * 4.45, 1.95, 0.7);
      rod(1.9, 0.06, steel, s * 1.35, 1.45, 0.7, 0, s * -0.95);
      wheel(0.24, 0.14, s * 1.05, 0.45);
      rod(0.95, 0.07, steel, s * 0.72, 0.6, 0.45, 0, s * 0.9);
    }
    wheel(0.2, 0.12, 0, 2.2, true);
    rod(0.7, 0.07, steel, 0, 0.6, 2.2);
    box(3.2, 0.08, 0.8, c, 0, 1.4, -3.6);
    const fin = box(0.09, 1.3, 0.9, red, 0, 2, -3.65);
    fin.rotation.x = -0.3;
    const prop = new TransformNode('prop', scene);
    prop.parent = root;
    prop.position.set(0, 1.25, 2.95);
    box(0.14, 1.9, 0.05, dark, 0, 0, 0, prop);
    ball(0.32, 0.32, 0.4, red, 0, 0, 0, prop);
    out.spin.push([prop, 'z', 30]);
  } else if (type === 'heli') {
    const c = m('paint', '#ffc21a', { spec: 0.4 });
    ball(2, 2.05, 3.6, c, 0, 1.6, 0.6);
    ball(1.85, 1.6, 2, glass, 0, 1.72, 1.55);
    rod(4.6, 0.55, c, 0, 1.95, -3, -Math.PI / 2, 0, root, 0.2);
    const fin = box(0.1, 1.5, 0.7, c, 0, 2.5, -5.1);
    fin.rotation.x = -0.4;
    box(1.5, 0.07, 0.45, c, 0, 2, -4.4);
    rod(0.8, 0.18, steel, 0, 2.85, 0.2);
    for (const s of [-1, 1]) {
      rod(3.4, 0.09, dark, s * 1, 0.06, 0.5, Math.PI / 2);
      for (const z of [-0.5, 1.4]) rod(0.75, 0.07, dark, s * 0.85, 0.38, z, 0, s * 0.4);
    }
    const top = new TransformNode('rotor', scene);
    top.parent = root;
    top.position.set(0, 3.25, 0.2);
    box(10, 0.05, 0.28, dark, 0, 0, 0, top);
    box(0.28, 0.05, 10, dark, 0, 0, 0, top);
    out.spin.push([top, 'y', 26]);
    const back = new TransformNode('rotor', scene);
    back.parent = root;
    back.position.set(0.16, 2.6, -5.2);
    box(0.04, 1.6, 0.14, dark, 0, 0, 0, back);
    out.spin.push([back, 'x', 38]);
  } else {
    const wick = m('wick', '#8a5f35'),
      cols = ['#d92f8a', '#ff8a1e', '#ffc21a', '#8e3bc4', '#2980b9', '#c0392b'];
    for (const [w, d, x, z] of [
      [1.5, 0.08, 0, 0.75],
      [1.5, 0.08, 0, -0.75],
      [0.08, 1.5, 0.75, 0],
      [0.08, 1.5, -0.75, 0],
    ])
      box(w, 1, d, wick, x, 0.6, z);
    box(1.5, 0.1, 1.5, wick, 0, 0.12, 0);
    for (const x of [-0.7, 0.7])
      for (const z of [-0.7, 0.7]) rod(3.2, 0.04, dark, x * 1.4, 2.6, z * 1.4, z * 0.25, -x * 0.25);
    for (let i = 0; i < 12; i++) {
      const g = put(
        MeshBuilder.CreateLathe(
          'p',
          {
            shape: [
              [1.2, 0],
              [2.6, 1.6],
              [4.6, 4],
              [5.5, 6.6],
              [5.2, 9],
              [3.6, 11],
              [1.4, 12],
              [0, 12.2],
            ].map(([x, y]) => new Vector3(x, y, 0)),
            tessellation: 3,
            arc: 1 / 12,
            closed: false,
            sideOrientation: Mesh.DOUBLESIDE,
          },
          scene,
        ),
        m('gore', cols[i % 6], { spec: 0.05 }),
        0,
        4,
        0,
      );
      g.rotation.y = (i * Math.PI) / 6;
    }
    out.fire = rod(1.5, 0.1, m('fire', '#000000', { emit: '#ffb347' }), 0, 3.6, 0, 0, 0, root, 0.55);
    out.fire.setEnabled(false);
  }
  // Built a little too small: brought to the size of the real thing (REAL).
  if (type === 'plane') {
    const k = 11 / 10.1;
    for (const q of root.getChildren<TransformNode>()) {
      q.position.scaleInPlace(k);
      q.scaling.scaleInPlace(k);
    }
  }
  if (type === 'balloon')
    for (const q of root.getChildMeshes())
      if (/^ridegore/.test(q.material?.name ?? '')) {
        q.scaling.setAll(16.5 / 12.27);
        q.position.y = 3.6;
      }
  root.rotationQuaternion = new Quaternion();
  root.getChildMeshes().forEach((q) => {
    q.isPickable = false;
    q.receiveShadows = true;
  });
  return out;
}

export class Vehicle {
  declare type: RideName;
  declare T: Ride;
  declare P: { pos: Vector3 };
  declare pos: Vector3;
  declare f: Vector3;
  declare m: RideMesh;
  declare speed: number;
  declare vr: number;
  declare steer: number;
  declare lean: number;
  declare pitch: number;
  declare bank: number;
  declare throttle: number;
  declare grounded: boolean;
  declare yaw: number;
  /** The slope of the ground under it. */
  declare n: Vector3 | null;
  declare q: Quaternion;
  declare roll: number;
  declare spun: number;
  declare alt: number;
  declare on: boolean;
  declare up?: Vector3;
  declare stick?: number;
  declare nose?: number;
  declare stalled?: boolean;
  declare cad?: number;
  declare pushing?: boolean;
  constructor(scene: Scene, type: RideName, P: { pos: Vector3 }, pos: Vector3, f: Vector3) {
    Object.assign(this, {
      type,
      T: TYPES[type],
      P,
      pos,
      f,
      m: build(scene, type),
      speed: 0,
      vr: 0,
      steer: 0,
      lean: 0,
      pitch: 0,
      bank: 0,
      throttle: 0,
      grounded: true,
      yaw: 0,
      n: null,
      q: new Quaternion(),
      roll: 0,
      spun: 0,
      alt: 0,
      on: false,
    });
  }
  get meshes() {
    return this.m.root.getChildMeshes();
  }
  dispose() {
    for (const q of this.m.root.getChildMeshes()) q.dispose();
    this.m.root.dispose();
  }

  /**
   * One step. `k`: gas, turn, up (all -1..1), boost, brake, hop, mx, my (mouse, radians). `env`: stand(d, r), grav(d, r), rho(r), road(d), block(local, feet, half width).
   * Returns 'crash', 'hit', 'land', 'water', 'shore', 'thin' or nothing.
   */
  step(dt: number, k: RideInput, env: RideWorld): RideEvent {
    const { T, P } = this,
      rel = this.pos.subtract(P.pos),
      r0 = rel.length(),
      up = rel.scale(1 / r0),
      G = env.grav(up, r0),
      dens = env.rho(r0) / 1.225;
    let r = r0,
      event: RideEvent = null,
      w = 0;
    this.f = tangent(this.f, up);
    const f = this.f,
      v0 = this.speed;
    if (T.kind === 'ground') {
      const g0 = env.stand(up, r + 0.6),
        road = T.water || env.road(up);
      if (this.grounded) {
        const grip = T.mu * (road ? 1 : T.off) * G,
          top = (k.boost ? T.boost : T.max) * (road ? 1 : T.off);
        let a = 0;
        if (k.gas > 0)
          a = this.speed < top ? Math.min(T.acc * Math.max(0.12, 1 - Math.max(0, this.speed) / top), grip) : 0;
        else if (k.gas < 0)
          a =
            this.speed > 0.4 ? -Math.min(T.brake, grip) : this.speed > -T.max * 0.12 ? -Math.min(T.acc * 0.5, grip) : 0;
        if (k.brake && !T.hop) a = -Math.sign(this.speed) * Math.min(T.brake * 1.2, grip, Math.abs(this.speed) / dt);
        const slope = G * dot(g0.n, f) * (T.water ? 0 : 1);
        a += slope;
        this.speed += a * dt;
        const slow = (T.roll * G * (road ? 1 : 3) + T.drag * (T.water ? 1 : dens) * this.speed * this.speed) * dt;
        this.speed = Math.abs(this.speed) < slow ? 0 : this.speed - Math.sign(this.speed) * slow;
        if (!k.gas && Math.abs(this.speed) < 0.6 && Math.abs(slope) < grip) this.speed *= Math.exp(-6 * dt);
        this.steer += (k.turn - this.steer) * ease(7, dt);
        const s = Math.abs(this.speed);
        w = this.steer * Math.min(s / T.R, grip / Math.max(1, s), 2.4) * Math.sign(this.speed || 1);
        if (T.hop && k.hop) {
          this.vr = T.hop;
          this.grounded = false;
          event = 'hop';
        }
      }
      this.vr -= G * dt;
      this.f = turn(f, up, w * dt);
      event = this._move(dt, env, up, r0, this.speed, event);
      if (T.lean) {
        const want = T.water
          ? this.steer * 0.3 * clamp(this.speed / 12, 0, 1)
          : Math.atan((w * this.speed) / G) * T.lean;
        this.lean += (clamp(want, -0.9, 0.9) - this.lean) * ease(6, dt);
      }
      this.pitch = T.water ? -clamp(this.speed / 30, 0, 1) * 0.12 : 0;
      const lie = this.n ?? up;
      this.q = look(tangent(this.f, lie), lie).multiply(Quaternion.RotationYawPitchRoll(0, this.pitch, -this.lean));
    } else if (T.kind === 'plane') {
      // Lift grows with speed squared and air density, and has to beat this planet's gravity.
      this.throttle = clamp(this.throttle + k.gas * dt * 0.6, 0, 1);
      const lift = (this.speed / T.stall) ** 2 * dens * (9.81 / G),
        power = T.acc * this.throttle * Math.min(1, dens * 1.6),
        top = T.max / Math.sqrt(Math.max(0.05, dens));
      this.speed +=
        (power * (1 - Math.min(1, this.speed / top) ** 2) -
          G * Math.sin(this.pitch) * (this.grounded ? 0 : 0.7) -
          (this.grounded
            ? 0.02 * G + (k.gas < 0 && this.throttle <= 0 ? 0.45 * G : 0)
            : 0.00055 * dens * this.speed * this.speed * (1 - this.throttle))) *
        dt;
      this.speed = Math.max(0, this.speed);
      this.stick = clamp((this.stick ?? 0) * Math.exp(-dt * 1.6) + k.mx * 1.2, -1, 1);
      const wantBank = clamp(k.turn * 0.75 + this.stick, -1.05, 1.05);
      this.nose = clamp((this.nose ?? 0) * Math.exp(-dt * 2) + k.my * 1.1, -1, 1);
      if (this.grounded) {
        this.bank += (0 - this.bank) * ease(6, dt);
        w = (k.turn + this.stick) * clamp(this.speed / 7, 0, 0.7);
        this.pitch = clamp(this.pitch - (k.tilt * 0.5 + this.nose * 0.8) * dt, 0, 0.3);
        if (!k.tilt && Math.abs(this.nose) < 0.02) this.pitch *= Math.exp(-dt);
        if (lift > 1.05 && (this.pitch > 0.03 || lift > 1.9)) {
          this.grounded = false;
          this.vr = 1.5;
          this.pitch = Math.max(this.pitch, 0.08);
        }
      } else {
        this.bank += (wantBank - this.bank) * ease(2.6, dt);
        w = (G * Math.tan(clamp(this.bank, -1.1, 1.1))) / Math.max(15, this.speed);
        this.pitch = clamp(this.pitch - (k.tilt * 0.7 + this.nose * 1.5) * dt, -1.2, 1.0);
        if (lift < 1) this.pitch += (-0.35 - this.pitch) * ease((1 - lift) * 2, dt);
      }
      this.f = turn(f, up, w * dt);
      const goal = this.speed * Math.sin(this.pitch) - Math.max(0, 1 - lift) * G * 2.5;
      if (this.grounded) this.vr -= G * dt;
      else this.vr += clamp((goal - this.vr) * 3, -G, 3 * G) * dt;
      this.stalled = !this.grounded && lift < 1;
      if (this.throttle > 0.9 && dens < 0.02 && this.grounded) event = 'thin';
      const pitch0 = this.pitch,
        bank0 = this.bank,
        sink = -this.vr,
        air = !this.grounded;
      event = this._move(dt, env, up, r0, this.speed * Math.cos(this.pitch), event);
      if (event === 'hit' && v0 > 10) return 'crash';
      if (event === 'water') return 'crash';
      if (air && this.grounded) {
        if (sink > 6.5 || pitch0 < -0.3 || Math.abs(bank0) > 0.7) return 'crash';
        this.pitch = 0;
        event = 'land';
      }
      const lie = this.grounded ? (this.n ?? up) : up;
      this.q = look(tangent(this.f, lie), lie).multiply(Quaternion.RotationYawPitchRoll(0, -this.pitch, -this.bank));
    } else {
      const can =
        T.climb > 5 ? clamp(((dens * 9.81) / G - 0.32) * 3, 0, 1) : clamp(((dens * 9.81) / G - 0.3) * 3, 0, 1);
      this.steer += (k.turn - this.steer) * ease(5, dt);
      w = this.steer * T.yaw + ((k.mx * 0.9) / Math.max(dt, 0.004)) * 0.6;
      w = clamp(w, -2.2, 2.2);
      this.f = turn(f, up, w * dt);
      const go = this.grounded ? 0 : k.gas * (k.boost ? T.boost : T.max) * can;
      this.speed += (go - this.speed) * ease(T.resp, dt);
      const rise = can < 0.05 ? -99 : (k.up * T.climb + (k.up || T.climb > 5 ? 0 : -0.25)) * can;
      this.vr += clamp((rise - this.vr) * 1.6, -G, G * 1.2) * dt;
      if (can < 0.05 && this.grounded && k.up > 0) event = 'thin';
      if (this.grounded && k.up > 0 && can >= 0.05) {
        this.grounded = false;
        this.vr = Math.max(this.vr, 0.8);
      }
      const sink = -this.vr,
        air = !this.grounded;
      if (this.grounded) this.vr = -1;
      event = this._move(dt, env, up, r0, this.speed, event);
      if (event === 'hit' && Math.abs(v0) > 25) return 'crash';
      if (event === 'hit') this.speed *= -0.3;
      if (event === 'water' && T.climb > 5) return 'crash';
      if (air && this.grounded && sink > 9) return 'crash';
      const tilt = T.climb > 5 ? clamp((go - this.speed) * 0.012 + this.speed * 0.004, -0.4, 0.4) : 0;
      this.pitch += (tilt - this.pitch) * ease(3, dt);
      this.bank += (T.climb > 5 ? w * clamp(this.speed / 40, 0, 1) * 0.5 - this.bank : -this.bank) * ease(3, dt);
      const lie = this.grounded ? (this.n ?? up) : up;
      this.q = look(tangent(this.f, lie), lie).multiply(Quaternion.RotationYawPitchRoll(0, this.pitch, -this.bank));
      if (this.m.fire) this.m.fire.setEnabled(k.up > 0);
    }
    this._animate(dt, k);
    return event;
  }

  _move(dt: number, env: RideWorld, up: Vector3, r0: number, v: number, event: RideEvent): RideEvent {
    const { T, P } = this,
      fly = T.kind !== 'ground',
      from = up.scale(r0),
      local = from.add(this.f.scale(v * dt)),
      hit = env.block(local, r0, T.w);
    if (hit) {
      const into = -dot(hit, this.f) * Math.sign(v || 1);
      if (into > 0.35 && Math.abs(v) > 4) event = 'hit';
      if (!fly) this.speed *= 1 - clamp(into, 0, 1) * 0.92;
    }
    let d = local.normalizeToNew(),
      g = env.stand(d, r0 + (this.grounded ? 0.7 : 0.4)),
      r = r0 + this.vr * dt;
    // Wheels stay out of deep water, and boats stay in it.
    if (!fly && !T.water === !!g.liquid && r - g.r < 0.6) {
      const was = env.stand(up, r0 + 0.6);
      if (!was.liquid === !T.water) {
        d = up;
        g = was;
        this.speed *= -0.25;
        event = T.water ? 'shore' : 'water';
      }
    }
    if (g.tunnel && r > g.tunnel.top - 1.9) {
      r = g.tunnel.top - 1.9;
      this.vr = Math.min(0, this.vr);
    }
    this.alt = r - g.r;
    const near = this.grounded && !fly ? 0.2 : 0;
    if (r <= g.r + near) {
      if (fly && g.liquid && T.climb !== 4.5) event = 'water';
      if (!this.grounded && this.vr < -5) event ??= 'land';
      this.vr = fly ? 0 : clamp((g.r - r0) / Math.max(dt, 0.004), -25, 14);
      if (!this.grounded) this.vr = 0;
      r = g.r;
      this.grounded = true;
      this.alt = 0;
      const n = T.water ? g.n : g.liquid ? d : g.n;
      this.n = this.n ? Vector3.Lerp(this.n, n, ease(10, dt)).normalize() : n.clone();
    } else this.grounded = false;
    this.pos = P.pos.add(d.scale(r));
    this.up = d;
    return event;
  }

  _animate(dt: number, k: Pick<RideInput, 'gas'>) {
    const { m, T } = this;
    this.roll += (this.speed * dt) / (T.wheel ?? Number.NaN); // NaN for what has no wheel size
    if (T.kind !== 'hover')
      m.wheels.forEach((q) => {
        q.rotation.x = (T.wheel ? this.roll : this.roll * 4) % 6.2832;
      });
    m.front.forEach((q) => {
      q.rotation.y = this.steer * 0.45 * clamp(12 / Math.max(6, Math.abs(this.speed)), 0.25, 1);
    });
    if (m.crank && k.gas > 0) {
      this.cad = (this.cad ?? 0) + dt * (4 + this.speed * 0.5);
      m.crank.rotation.x = this.cad;
    }
    const run = this.on ? (T.kind === 'plane' ? 0.25 + this.throttle : 1) : 0;
    this.spun += (run - this.spun) * ease(1.2, dt);
    for (const [q, axis, s] of m.spin) q.rotation[axis] += s * this.spun * dt;
  }
  idle(dt: number) {
    this._animate(dt, { gas: 0 });
  }

  /** Puts the rider's arms and legs in place. Returns the seat, or null when the rider is hidden inside. */
  seat(astro: Rider, t: number) {
    const { T } = this;
    if (!T.seat) return null;
    const c = this.cad ?? 0,
      reach = (y: number) => Math.min(y, astro.size.hip * 0.98 + 0.12); // short legs: a lower saddle
    if (T.pose === 'ride')
      return astro.sit(
        [1.0, -0.28],
        [
          [0.38, -0.12],
          [0.38, -0.12],
        ],
        [1.13, 0.48],
        0.62,
      );
    if (T.pose === 'pedal') {
      const foot = (a: number): [number, number] => [0.32 + Math.cos(a) * 0.17, -0.08 + Math.sin(a) * 0.17];
      return astro.sit([reach(1.0), -0.3], [foot(c), foot(c + Math.PI)], [0.99, 0.35], 0.62);
    }
    const push = this.type === 'skate' && this.pushing ? Math.sin(t * 6) * 0.5 : 0,
      held = this.type === 'skate' ? 0 : -0.8,
      bend = this.type === 'skate' ? 0.35 : 0.05;
    astro.pose({
      legs: [0.1 - bend, -0.1 - bend + push],
      knees: [bend * 1.6, bend * 1.6],
      arms: [held, held],
      elbows: [-0.5, -0.5],
      lean: bend * 0.4,
      drop: bend * 0.12,
    });
    return new Vector3(...T.seat);
  }
}
