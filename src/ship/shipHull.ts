// The large spaceplane, built in code from shipLayout.js. Meshes are merged by material; gear, solar wings, glazing and engines stay separate.
// The engine builder is passed in, so the airframe can be looked at without the engines (tools/ship-preview.html).
import {
  Color3,
  type Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  type StandardMaterial,
  type Texture,
  TransformNode,
  Vector3,
} from '../core/babylon.ts';
import { toTriple } from '../core/triple.ts';
import { lerp, vec } from '../flight/math.ts';
import { mat } from '../world/models.js';
import { gridMesh, liftJets, mergeParts, panelTexture } from './mesh.ts';
import { plumeLight } from './plume.ts';
import {
  barrel,
  bulkhead,
  DIM,
  ENGINES,
  finPoint,
  finSurface,
  grid,
  hash,
  patch,
  plates,
  skin,
  WHEELS,
  wingPoint,
  wingSurface,
} from './shipLayout.ts';
import type { EngineHandle, Flame, GridData, Plate, ShipModel, Vec3 } from './types.ts';

type BuildEngine = (scene: Scene, kind: string, options: { detail: number }) => EngineHandle;

const PI = Math.PI,
  mix = (p: Vec3, q: Vec3, k: number) => vec((i) => lerp(p[i], q[i], k));

/** Lets an engine answer to what main.js does with the old flames: setEnabled(on), then scaling.y = thrust (about 0.35 to 4.2). `air`: pressure in atmospheres. */
export function plumeHandle(engine: EngineHandle) {
  const h = {
    air: 0,
    setEnabled(on: boolean) {
      if (!on) engine.setPlume(0);
    },
    scaling: {
      set y(v: number) {
        engine.setPlume(Math.min(1, v / 2), h.air);
      },
    },
  };
  return h;
}

export function buildShipHull(scene: Scene, buildEngine?: BuildEngine | null, { engineKind = 'rs25' } = {}) {
  const root = new TransformNode('ship', scene);
  const gear = new TransformNode('gear', scene),
    arrays = new TransformNode('arrays', scene);
  gear.parent = arrays.parent = root;
  // The radiators fold flat over the tanks in the air: one hinge along each side of the back.
  const radiators = [-1, 1].map((s) => {
    const n = new TransformNode('radiator', scene);
    n.parent = root;
    n.position.set(s * 1.15, 3.05, 0);
    return n;
  });
  const panels = (step: number, seam: number, spread: number) => panelTexture(scene, step, seam, spread);
  const skinTex = panels(64, 0.7, 0.08),
    tileTex = panels(32, 0.55, 0.3),
    cellTex = panels(32, 1, 0.35),
    quilt = panels(32, 0.6, 0.18);
  const M = (name: string, color: string, o: { spec?: number; power?: number; emit?: string }, tex?: Texture) => {
    const m = mat(scene, name, color, o);
    if (tex) m.diffuseTexture = tex;
    return m;
  };
  const hull = M('hull', '#e4e2dc', { spec: 0.35 }, skinTex),
    wing = M('wingMat', '#e4e2dc', { spec: 0.35 }, skinTex);
  const dark = M('hullDark', '#39414d', { spec: 0.25 }, tileTex),
    trim = M('trim', '#e2622b', { spec: 0.2 });
  const rcc = M('rcc', '#565c66', { spec: 0.3 }),
    glass = M('glass', '#123248', { spec: 1, power: 120 }),
    pane = M('window', '#123248', { spec: 1, power: 120 });
  const steel = M('steel', '#9aa0a8', { spec: 0.6 }),
    foil = M('foil', '#c9a14e', { spec: 0.8 }, quilt),
    solar = M('solar', '#2a4c99', { spec: 0.7 }, cellTex);
  const radiator = M('radiator', '#cfd6de', { spec: 0.6 }, skinTex),
    tyre = M('tyre', '#1b1d20', { spec: 0.06 });

  // Every piece goes into a bin (body, gear, arrays) under its material; each bin is merged once at the end.
  const bins = new Map([root, gear, arrays, ...radiators].map((n) => [n, new Map<StandardMaterial, Mesh[]>()]));
  const add = (m: Mesh, material: StandardMaterial, bin = root) => {
    const b = bins.get(bin),
      list = b?.get(material) ?? [];
    list.push(m);
    b?.set(material, list);
    return m;
  };
  const shape = (d: GridData, material: StandardMaterial, bin?: TransformNode) =>
    add(gridMesh(scene, d), material, bin);
  const V = (p: Vec3) => new Vector3(p[0], p[1], p[2]);
  const put = (m: Mesh, material: StandardMaterial, p: Vec3, bin?: TransformNode) => {
    m.position.copyFrom(V(p));
    return add(m, material, bin);
  };
  const box = (w: number, h: number, d: number, material: StandardMaterial, p: Vec3, bin?: TransformNode) =>
    put(MeshBuilder.CreateBox('part', { width: w, height: h, depth: d }, scene), material, p, bin);
  const aim = (m: Mesh, dir: Vector3) => {
    m.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir.normalize(), new Quaternion());
    return m;
  };
  /** A rod or cone from a to b. */
  const rod = (a: Vec3, b: Vec3, d0: number, material: StandardMaterial, bin?: TransformNode, d1 = d0, tess = 8) => {
    const A = V(a),
      B = V(b),
      dir = B.subtract(A),
      m = MeshBuilder.CreateCylinder(
        'part',
        { height: dir.length(), diameterBottom: d0, diameterTop: d1, tessellation: tess },
        scene,
      );
    m.position.copyFrom(A.add(B).scale(0.5));
    aim(m, dir);
    return add(m, material, bin);
  };
  const ball = (d: number, material: StandardMaterial, p: Vec3, bin?: TransformNode) =>
    put(MeshBuilder.CreateSphere('part', { diameter: d, segments: 10 }, scene), material, p, bin);
  /** A box standing on the fuselage skin at (z, a): `w` round the section, `h` outwards, `d` along the ship. */
  const module = (z: number, a: number, w: number, h: number, d: number, material: StandardMaterial) => {
    const p = skin(z, a, -0.02),
      q = skin(z, a, 0.4),
      n = V([q[0] - p[0], q[1] - p[1], 0]).normalize();
    const m = MeshBuilder.CreateBox('part', { width: w, height: h, depth: d }, scene);
    m.position.copyFrom(V(p).add(n.scale(h / 2)));
    aim(m, n);
    add(m, material);
    return {
      at: (side: number, up: number, fwd: number) =>
        toTriple(
          V(p)
            .add(new Vector3(n.y * side + n.x * up, -n.x * side + n.y * up, fwd))
            .asArray(),
        ),
    };
  };

  // ---- fuselage: pale back, tiled belly, carbon nose cap ----
  shape(barrel(0, PI), hull);
  shape(barrel(PI, 2 * PI), dark);
  shape(bulkhead(), dark);
  shape(patch(17.1, 18, 0, 2 * PI, 0.02, 6, 24), rcc);
  // Heat shield tiles and skin plates as separate blocks, so their edges catch the light.
  const blocks = (list: Plate[], material: StandardMaterial) => {
    for (const q of list) shape(patch(q.z0, q.z1, q.a0, q.a1, q.lift, 1, 2), material);
  };
  blocks(plates(-12.6, 16.6, 1.14 * PI, 1.86 * PI, 34, 14, { gap: 0.1, rise: 0.025 }), dark);
  blocks(plates(-9.6, 8.8, 0.13 * PI, 0.25 * PI, 11, 2, { gap: 0.07, seed: 7 }), hull);
  blocks(plates(-9.6, 8.8, 0.75 * PI, 0.87 * PI, 11, 2, { gap: 0.07, seed: 13 }), hull);
  blocks(plates(-5.8, 8.2, 0.28 * PI, 0.72 * PI, 8, 5, { gap: 0.04, seed: 23 }), hull); // cargo bay doors
  blocks(plates(-12.6, -6.4, 0.3 * PI, 0.7 * PI, 5, 4, { gap: 0.08, rise: 0.035, seed: 31 }), hull);
  for (const [a0, a1] of [
    [0.03, 0.11],
    [PI - 0.11, PI - 0.03],
  ])
    shape(patch(-8.5, 8.2, a0, a1, 0.035, 20, 2), trim);
  // Doors of the cargo bay and their hinges.
  for (const a of [PI / 2, 0.27 * PI, 0.73 * PI]) shape(patch(-5.8, 8.2, a - 0.008, a + 0.008, 0.04, 16, 1), dark);
  for (const z of [-5.8, -1.2, 3.5, 8.2]) shape(patch(z - 0.05, z + 0.05, 0.27 * PI, 0.73 * PI, 0.045, 1, 16), rcc);
  for (const a of [0.265 * PI, 0.735 * PI])
    for (let z = -5.2; z < 8; z += 1.3) {
      const p = skin(z, a, 0.06),
        q = skin(z + 0.55, a, 0.06);
      rod(p, q, 0.16, steel);
    }

  // Equipment modules: housings, vents, access covers and antenna blades.
  for (const s of [-1, 1]) {
    const A = (a: number) => (s > 0 ? a * PI : PI - a * PI);
    for (let k = 0; k < 14; k++) {
      const z = -9 + k * 1.28,
        a = A(0.085 + 0.02 * hash(k, s + 2)),
        w = 0.3 + 0.35 * hash(k, 5),
        d = 0.4 + 0.6 * hash(k, 9);
      if (z > 9.2 && s < 0) continue;
      const m = module(z, a, w, 0.07 + 0.08 * hash(k, 3), d, k % 4 === 1 ? steel : k % 4 === 3 ? rcc : hull);
      if (k % 3 === 0) for (let v = -2; v <= 2; v++) box(0.05, 0.05, 0.05, rcc, m.at(0, 0.14, v * d * 0.17));
      if (k % 5 === 2) rod(m.at(0, 0.1, -0.1), m.at(0, 0.6, -0.35), 0.09, rcc, root, 0.02, 4);
    }
    // Handrails for spacewalks, on little posts.
    for (const [z0, z1, a] of [
      [-4.5, 1.5, 0.2],
      [2.5, 8.5, 0.2],
      [8.9, 11.4, 0.34],
    ]) {
      const n = 8,
        pts = Array.from({ length: n + 1 }, (_, i) => skin(lerp(z0, z1, i / n), A(a), 0.17));
      for (let i = 0; i < n; i++) rod(pts[i], pts[i + 1], 0.045, trim);
      for (let i = 0; i <= n; i += 2) rod(skin(lerp(z0, z1, i / n), A(a)), pts[i], 0.045, steel);
    }
    // Umbilical and service covers on the lower flank.
    for (const [z, a, w, d] of [
      [-8.6, -0.11, 0.7, 1.1],
      [-7.2, -0.11, 0.5, 0.6],
      [6.2, -0.1, 0.45, 0.45],
      [12.2, -0.12, 0.4, 0.7],
    ]) {
      const m = module(z, A(a), w, 0.05, d, rcc);
      for (const u of [-1, 1])
        for (const v of [-1, 1]) box(0.07, 0.07, 0.07, steel, m.at(u * w * 0.36, 0.06, v * d * 0.38));
    }
  }

  // ---- flight deck: a dark surround with panes set into it ----
  shape(patch(11.7, 14.75, 0.13 * PI, 0.87 * PI, 0.015, 8, 24), dark);
  const panes = [
    [13.05, 14.45, 0.385, 0.495],
    [13.05, 14.45, 0.505, 0.615],
    [12.7, 14.05, 0.265, 0.37],
    [12.7, 14.05, 0.63, 0.735],
    [12.0, 13.2, 0.165, 0.25],
    [12.0, 13.2, 0.75, 0.835],
  ].map(([z0, z1, a0, a1]) => shape(patch(z0, z1, a0 * PI, a1 * PI, 0.05, 6, 5), glass));
  // Two overhead windows aft of the pilots, used for docking.
  for (const s of [-1, 1]) shape(patch(10.4, 11.3, PI / 2 + s * 0.05, PI / 2 + s * 0.3, 0.035, 3, 3), pane);

  // ---- airlock on the left side ----
  shape(patch(9.4, 11.0, PI - 0.4, PI + 0.44, 0.03, 4, 8), trim);
  shape(patch(9.55, 10.85, PI - 0.34, PI + 0.38, 0.055, 4, 8), hull);
  shape(patch(9.95, 10.45, PI - 0.24, PI - 0.08, 0.075, 2, 2), pane);
  rod(skin(9.7, PI, 0.1), skin(10.05, PI, 0.1), 0.07, steel);
  for (const z of [9.6, 10.8]) for (const a of [PI - 0.28, PI, PI + 0.3]) ball(0.11, steel, skin(z, a, 0.06));

  // ---- wings ----
  for (const s of [-1, 1]) {
    shape(wingSurface(1, s), wing);
    shape(wingSurface(-1, s), dark);
    for (const f of [-1, 1])
      for (let x = 3.7; x < 11.5; x += 0.8) shape(wingSurface(f, s, 0, 0.06, 0.025, x, Math.min(11.6, x + 0.74)), rcc); // leading edge in separate panels
    shape(wingSurface(1, s, 0, 0.055, 0.01), rcc);
    shape(wingSurface(-1, s, 0, 0.055, 0.01), rcc);
    shape(
      grid(
        (i, j) => mix(wingPoint(DIM.halfSpan, i, 1, s), wingPoint(DIM.halfSpan, i, -1, s), j),
        10,
        1,
        () => [s, 0, 0],
      ),
      rcc,
    );
    shape(wingSurface(1, s, 0.775, 0.79, 0.02, 3.6, 11.3), dark); // elevon hinge
    shape(wingSurface(1, s, 0.07, 0.76, 0.025, 9.9, 10.7), trim);
    for (const x of [3.6, 7.4, 11.3]) shape(wingSurface(1, s, 0.79, 0.995, 0.02, x - 0.03, x + 0.03), dark);
    // Skin plates, actuator fairings under the elevons and hinge barrels.
    for (let k = 0; k < 7; k++)
      for (let j = 0; j < 4; j++) {
        const x0 = 3.5 + k * 0.9,
          u0 = 0.1 + j * 0.165;
        if (x0 < 9.7 || x0 > 10.7)
          shape(wingSurface(1, s, u0, u0 + 0.15, 0.012 + 0.014 * hash(k, j), x0, x0 + 0.82), wing);
        shape(wingSurface(-1, s, u0, u0 + 0.15, 0.012 + 0.014 * hash(j, k), x0, x0 + 0.82), dark);
      }
    for (const x of [4.4, 6.2, 8.4, 10.2]) {
      const a = wingPoint(x, 0.7, -1, s),
        b = wingPoint(x, 0.95, -1, s);
      rod([a[0], a[1] - 0.02, a[2]], [b[0], b[1] - 0.06, b[2]], 0.34, dark, root, 0.1, 10);
      const h = wingPoint(x, 0.782, 1, s);
      rod([h[0] - 0.3, h[1] + 0.03, h[2]], [h[0] + 0.3, h[1] + 0.03, h[2]], 0.13, steel);
    }
    ball(0.22, M(s < 0 ? 'navRed' : 'navGreen', '#000000', { emit: s < 0 ? '#ff3b30' : '#30ff6a' }), [
      s * (DIM.halfSpan + 0.05),
      -0.86,
      -10.4,
    ]);
  }
  // Body flap below the engines, in segments: shields them on the way down.
  for (let k = -2; k <= 2; k++) {
    box(0.86, 0.24, 1.9, dark, [k * 0.92, -1.62, DIM.tail - 0.8]);
    rod([k * 0.92 - 0.3, -1.55, DIM.tail + 0.1], [k * 0.92 + 0.3, -1.55, DIM.tail + 0.1], 0.24, steel);
  }

  // ---- fins ----
  for (const s of [-1, 1]) {
    for (const f of [-1, 1]) {
      shape(finSurface(f, s), hull);
      const lift = (p: Vec3, by = 0.03): Vec3 => [p[0] + f * s * by, p[1], p[2]];
      shape(
        grid(
          (i, j) => lift(finPoint(lerp(0.74, 0.9, i), lerp(0.1, 0.96, j), f, s), 0.05),
          2,
          8,
          () => [f * s, 0, 0],
        ),
        trim,
      );
      shape(
        grid(
          (i, j) => lift(finPoint(i, lerp(0.64, 0.66, j), f, s)),
          6,
          1,
          () => [f * s, 0, 0],
        ),
        dark,
      ); // rudder hinge
      for (let k = 0; k < 4; k++)
        for (let c = 0; c < 3; c++) {
          const u0 = 0.09 + c * 0.18;
          shape(
            grid(
              (i, j) => lift(finPoint(0.02 + k * 0.175 + i * 0.16, u0 + j * 0.16, f, s), 0.015 + 0.015 * hash(k, c)),
              1,
              3,
              () => [f * s, 0, 0],
            ),
            hull,
          );
        }
      shape(finSurface(f, s, 0, 0.07), rcc);
    }
    rod(finPoint(1, 0.2, 1, s), finPoint(1, 0.95, 1, s), 0.24, rcc, root, 0.16); // tip pod
  }

  // ---- saddle tanks for propellant, wrapped in insulation, with their straps, saddles and feed lines ----
  for (const s of [-1, 1]) {
    const x = s * 2.2,
      y = 2.12;
    const tank = MeshBuilder.CreateCapsule(
      'part',
      { radius: 0.74, height: 7.2, tessellation: 20, subdivisions: 4, capSubdivisions: 8 },
      scene,
    );
    tank.rotation.x = PI / 2;
    put(tank, foil, [x, y, -2.4]);
    for (const z of [-4.6, -2.4, -0.2]) {
      const t = MeshBuilder.CreateTorus('part', { diameter: 1.5, thickness: 0.1, tessellation: 24 }, scene);
      t.rotation.x = PI / 2;
      put(t, steel, [x, y, z]);
      box(0.5, 0.55, 0.34, rcc, [x, y - 0.66, z]);
      box(0.22, 0.16, 0.22, steel, [x, y + 0.77, z]);
    }
    rod([s * 2.55, 2.55, -5.5], [s * 2.55, 2.0, -9.2], 0.14, steel);
    rod([s * 2.2, 2.86, -4.4], [s * 2.2, 2.86, 0.2], 0.09, steel);
    for (let k = 0; k < 4; k++)
      ball(0.62, k % 2 ? steel : foil, [s * (1.0 + 0.1 * k), 2.55 - 0.05 * k, -7.2 - k * 0.75]); // pressurant bottles
  }

  // ---- orbital manoeuvring pods and thruster blocks ----
  const jet = (p: Vec3, dir: Vec3) => {
    const d = V(dir).normalize(),
      a = V(p);
    rod(toTriple(a.asArray()), toTriple(a.add(d.scale(0.2)).asArray()), 0.17, rcc, root, 0.3, 10);
  };
  for (const s of [-1, 1]) {
    const pod = MeshBuilder.CreateCapsule(
      'part',
      { radius: 0.82, height: 4.6, tessellation: 20, subdivisions: 2, capSubdivisions: 8 },
      scene,
    );
    pod.rotation.x = PI / 2;
    pod.scaling.set(1, 1, 0.9);
    put(pod, hull, [s * 2.85, 1.15, -10.9]); // local Z is up after the turn
    for (const z of [-12.3, -9.4]) {
      const t = MeshBuilder.CreateTorus('part', { diameter: 1.62, thickness: 0.08, tessellation: 24 }, scene);
      t.rotation.x = PI / 2;
      t.scaling.z = 0.9;
      put(t, steel, [s * 2.85, 1.15, z]);
    }
    box(0.2, 0.9, 1.9, rcc, [s * 3.62, 1.15, -11.6]);
    box(0.9, 0.2, 1.9, rcc, [s * 2.85, 1.87, -11.6]);
    for (const z of [-12.2, -11.6, -11.0]) {
      jet([s * 3.72, 1.32, z], [s, 0, 0]);
      jet([s * 3.72, 0.98, z], [s, 0, 0]);
      jet([s * 3.05, 1.97, z], [0, 1, 0]);
      jet([s * 2.65, 1.97, z], [0, 1, 0]);
    }
    rod([s * 2.85, 1.15, -12.9], [s * 2.85, 1.15, -13.75], 0.55, rcc, root, 0.95, 16); // orbit engine
    rod([s * 2.85, 1.15, -12.95], [s * 2.85, 1.15, -13.2], 0.8, steel, root, 0.6, 16);
    // Forward thrusters, set into the nose.
    shape(patch(15.2, 16.6, s > 0 ? -0.02 * PI : 0.66 * PI, s > 0 ? 0.34 * PI : 1.02 * PI, 0.03, 4, 6), rcc);
    for (const [z, a] of [
      [15.5, 0.3],
      [15.9, 0.3],
      [16.3, 0.3],
      [15.6, 0.07],
      [16.0, 0.07],
    ]) {
      const ang = s > 0 ? a * PI : PI - a * PI,
        p = skin(z, ang, -0.04),
        q = skin(z, ang, 0.5);
      jet(p, [q[0] - p[0], q[1] - p[1], 0]);
    }
  }

  // ---- engine bay: frames, plumbing and boxes round the bells ----
  for (const x of [-2.5, -0.8, 0.8, 2.5]) box(0.16, 3.2, 0.14, steel, [x, 0.3, DIM.tail - 0.05]);
  for (const y of [-1.25, 0.45, 2.0]) box(4.9, 0.14, 0.14, steel, [0, y, DIM.tail - 0.06]);
  for (let i = 0; i < 26; i++) {
    const x = -2.4 + 4.8 * hash(i, 41),
      y = -1.2 + 3.1 * hash(i, 43);
    if (ENGINES.some((e) => Math.hypot(x - e.at[0], y - e.at[1]) < e.radius * 0.85)) continue;
    const w = 0.2 + 0.35 * hash(i, 47),
      d = 0.12 + 0.3 * hash(i, 53);
    box(w, w * 0.8, d, i % 3 ? rcc : foil, [x, y, DIM.tail - d / 2]);
    if (i % 2) rod([x, y, DIM.tail - d], [x * 0.55, y * 0.4 + 0.3, DIM.tail - 0.1], 0.07, steel);
  }

  // ---- radiators, hinged open along the back like bay doors ----
  for (const s of [-1, 1]) {
    const at = (i: number, j: number, lift: number): Vec3 => [
        s * (1.15 + i * 2.9),
        3.05 + i * 1.45 + lift,
        lerp(-3.6, 7.2, j),
      ],
      bin = radiators[s < 0 ? 0 : 1];
    for (let k = 0; k < 6; k++)
      shape(
        grid(
          (i, j) => at(i, (k + 0.02 + j * 0.96) / 6, 0.05),
          2,
          1,
          () => [0, 1, 0],
          2,
        ),
        radiator,
        bin,
      );
    shape(
      grid(
        (i, j) => at(i, j, -0.03),
        2,
        8,
        () => [0, -1, 0],
      ),
      hull,
      bin,
    );
    for (const i of [0, 0.5, 1]) rod(at(i, 0, 0.02), at(i, 1, 0.02), 0.12, steel, bin);
    for (let k = 0; k <= 6; k++) rod(at(0, k / 6, 0.07), at(1, k / 6, 0.07), 0.05, steel, bin);
    for (const j of [0.12, 0.5, 0.88])
      rod([s * 0.5, 2.7, lerp(-3.6, 7.2, j)], [s * 1.15, 3.02, lerp(-3.6, 7.2, j)], 0.11, steel);
  }

  // ---- lift thrusters: two under the forward fuselage, two in fairings under the wing roots, nozzles down ----
  // Where flight/config.js puts their force.
  for (const [x, y, z] of [
    [-2.4, -1.8, 4.0],
    [2.4, -1.8, 4.0],
    [-4.5, -1.5, -10.4],
    [4.5, -1.5, -10.4],
  ]) {
    rod([x, -1.2, z], [x, y - 0.12, z], 1.2, dark, root, 1.5, 20); // fairing up into the hull
    rod([x, y - 0.12, z], [x, y - 0.42, z], 1.0, rcc, root, 1.3, 20); // nozzle
    const t = MeshBuilder.CreateTorus('part', { diameter: 1.3, thickness: 0.1, tessellation: 24 }, scene);
    put(t, steel, [x, y - 0.42, z]);
    for (const k of [-0.3, 0, 0.3]) box(1.1 - Math.abs(k), 0.04, 0.08, steel, [x, y - 0.4, z + k]); // vanes
  }

  // ---- solar wings on short booms ----
  for (const s of [-1, 1]) {
    rod([s * 2.3, 2.6, -5.4], [s * 4.3, 3.0, -5.4], 0.2, steel, arrays);
    for (let k = 0; k < 3; k++) {
      const x0 = 4.3 + k * 2.25,
        x1 = x0 + 2.1,
        at = (i: number, j: number, lift: number): Vec3 => [s * lerp(x0, x1, i), 3.0 + lift, lerp(-6.9, -3.9, j)];
      for (let c = 0; c < 4; c++)
        shape(
          grid(
            (i, j) => at(i, (c + 0.02 + j * 0.96) / 4, 0.04),
            1,
            1,
            () => [0, 1, 0],
            2,
          ),
          solar,
          arrays,
        );
      shape(
        grid(
          (i, j) => at(i, j, -0.02),
          1,
          1,
          () => [0, -1, 0],
        ),
        foil,
        arrays,
      );
      for (const j of [0, 1]) rod(at(0, j, 0.01), at(1, j, 0.01), 0.08, steel, arrays);
      for (const i of [0, 1]) rod(at(i, 0, 0.01), at(i, 1, 0.01), 0.08, steel, arrays);
      box(0.2, 0.18, 0.3, rcc, [s * (x1 + 0.07), 3.0, -5.4], arrays);
    }
    rod([s * 4.3, 3.0, -5.4], [s * 10.9, 3.0, -5.4], 0.09, steel, arrays);
  }

  // Docking port, antennae, dish, star trackers and beacon on the back.
  const ring = MeshBuilder.CreateTorus('part', { diameter: 1.5, thickness: 0.22, tessellation: 24 }, scene);
  put(ring, steel, [0, 2.86, 9.4]);
  box(1.1, 0.06, 1.1, rcc, [0, 2.79, 9.4]);
  for (let k = 0; k < 8; k++)
    box(0.14, 0.24, 0.14, rcc, [Math.cos((k * PI) / 4) * 0.75, 2.94, 9.4 + Math.sin((k * PI) / 4) * 0.75]);
  rod([0, 2.7, -7], [0, 3.7, -7.5], 0.08, steel);
  ball(0.2, M('beacon', '#000000', { emit: '#fff4d0' }), [0, 3.74, -7.52]);
  rod([0.55, 2.7, -8.4], [0.55, 3.25, -8.4], 0.1, steel);
  rod([0.55, 3.25, -8.4], [0.55, 3.45, -8.25], 0.1, hull, root, 1.1, 20);
  for (const s of [-1, 1]) {
    box(0.32, 0.22, 0.4, rcc, [s * 0.45, 2.78, 11.2]);
    rod([s * 0.45, 2.85, 11.3], [s * 0.6, 3.05, 11.5], 0.16, steel);
  }

  // ---- landing gear and the airlock ramp ----
  for (const w of WHEELS) {
    const [x, y, z] = w.at,
      axle: Vec3 = [x, y + w.r, z];
    rod(w.top, mix(w.top, axle, 0.55), 0.34, steel, gear);
    rod(mix(w.top, axle, 0.5), axle, 0.2, hull, gear);
    rod([w.top[0], w.top[1], w.top[2] - 1.3], [x, y + w.r + 0.6, z], 0.13, steel, gear);
    const k0 = mix(w.top, axle, 0.5),
      k1: Vec3 = [x, lerp(w.top[1], axle[1], 0.72), z + 0.42];
    rod(k0, k1, 0.08, rcc, gear);
    rod(k1, mix(w.top, axle, 0.94), 0.08, rcc, gear); // torque link
    rod([x - 0.5, axle[1], z], [x + 0.5, axle[1], z], 0.18, steel, gear);
    for (const s of [-1, 1]) {
      rod([x + s * 0.2, axle[1], z], [x + s * 0.56, axle[1], z], w.r * 2, tyre, gear, w.r * 2, 20);
      rod([x + s * 0.54, axle[1], z], [x + s * 0.6, axle[1], z], w.r, steel, gear, w.r, 12);
      for (let b = 0; b < 6; b++)
        box(
          0.05,
          0.08,
          0.08,
          rcc,
          [x + s * 0.62, axle[1] + Math.sin((b * PI) / 3) * w.r * 0.3, z + Math.cos((b * PI) / 3) * w.r * 0.3],
          gear,
        );
      box(0.08, 1.0, w.r * 3, dark, [w.top[0] + s * (w.r + 0.15), w.top[1] - 0.75, w.top[2]], gear);
    }
  }
  const sill: Vec3 = [-2.7, -1.45, 10.2],
    foot: Vec3 = [-7.6, -DIM.gear + 0.08, 10.2];
  for (const dz of [-0.62, 0.62]) {
    const a: Vec3 = [sill[0], sill[1], sill[2] + dz],
      b: Vec3 = [foot[0], foot[1], foot[2] + dz];
    rod(a, b, 0.14, steel, gear);
    rod([a[0], a[1] + 0.95, a[2]], [b[0], b[1] + 0.95, b[2]], 0.07, trim, gear);
    for (const k of [0, 0.5, 1]) {
      const p = mix(a, b, k);
      rod(p, [p[0], p[1] + 0.95, p[2]], 0.07, steel, gear);
    }
  }
  for (let i = 0; i <= 11; i++) box(0.34, 0.07, 1.24, rcc, mix(sill, foot, i / 11), gear);

  // ---- main engines ----
  const flames: Flame[] = [],
    engines: EngineHandle[] = [];
  for (const e of ENGINES) {
    const collar = MeshBuilder.CreateTorus(
      'part',
      { diameter: e.radius * 1.5, thickness: 0.3, tessellation: 24 },
      scene,
    );
    collar.rotation.x = PI / 2;
    put(collar, steel, e.at);
    if (!buildEngine) continue;
    const eng = buildEngine(scene, engineKind, { detail: 0.7 });
    eng.root.parent = root;
    eng.root.position.copyFrom(V(e.at));
    eng.root.scaling.setAll(e.radius / eng.exitRadius);
    engines.push(eng);
    flames.push(plumeHandle(eng));
  }
  // One light for the whole cluster, a little aft of the bells.
  if (engines.length)
    plumeLight(
      scene,
      root,
      new Vector3(0, 0, DIM.tail - 9),
      engines.flatMap((e) => e.plumes),
    );

  const merge = (parent: TransformNode, material: StandardMaterial, list: Mesh[]) => {
    const m = mergeParts(list);
    m.name = material.name;
    m.material = material;
    m.parent = parent;
    return m;
  };
  // Their jets: a faint cone under each nozzle, as long as the thrust. In the order of config.js: FL, FR, RL, RR.
  const vtol = liftJets(scene, root, [
    [-2.4, -2.25, 4.0],
    [2.4, -2.25, 4.0],
    [-4.5, -1.95, -10.4],
    [4.5, -1.95, -10.4],
  ]);
  for (const [parent, byMaterial] of bins)
    for (const [material, list] of byMaterial)
      if (material !== glass) {
        const m = merge(parent, material, list);
        if (radiators.includes(parent)) m.position.copyFrom(parent.position).scaleInPlace(-1);
      }
  const canopy = merge(root, glass, panes);
  canopy.name = 'canopy';
  glass.emissiveColor = new Color3(0.01, 0.025, 0.04); // so the panes read against the dark surround at night

  /** 0: solar wings and radiators open, 1: folded away for flight in air. */
  const stow = (k: number) => {
    arrays.scaling.x = 1 - 0.76 * k;
    arrays.setEnabled(k < 0.99);
    radiators.forEach((n, i) => {
      n.rotation.z = -(i ? 1 : -1) * Math.atan2(1.45, 2.9) * k;
    });
  };
  const ship: ShipModel & { arrays: TransformNode; radiators: TransformNode[]; dim: typeof DIM } = {
    root,
    flames,
    gear,
    canopy,
    hull,
    dark,
    arrays,
    radiators,
    vtol,
    stow,
    engines,
    dim: DIM,
  };
  return ship;
}
