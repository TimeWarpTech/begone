// The person you play, built in code from personShape.js: a slim space suit, hands and face with skin, hair, a clear helmet and a jet pack.
import { type Material, Mesh, MeshBuilder, type Scene, TransformNode, Vector3, VertexData } from '../core/babylon.ts';
import { smooth } from '../core/math.ts';
import type { Triple } from '../core/types.ts';
import { lerp } from '../flight/math.ts';
import { grid } from '../ship/shipLayout.ts';
import { mat } from '../world/models.js';
import { merge } from './merge.ts';
import { BUILDS, bodyOf, gait, HAIR_COLOURS, HAIRS, lookOf, reach, SKINS } from './personShape.ts';
import type { Person, Pose, SavedLook } from './types.ts';

/** A ring of a limb or a body: [y, half width, half depth, z]. */
type Ring = [y: number, halfWidth: number, halfDepth: number, z?: number];

export function buildPerson(scene: Scene, choice?: SavedLook): Person {
  const look = lookOf(choice),
    B = BUILDS[look.build],
    H = look.tall / 100,
    P = bodyOf(H, B),
    node = (name: string, parent: TransformNode, x = 0, y = 0, z = 0) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(x, y, z);
      return n;
    };
  const suit = mat(scene, 'suit', '#d5d2ca', { spec: 0.025, power: 12 }),
    dark = mat(scene, 'suitDark', '#4a5260', { spec: 0.03 }),
    trim = mat(scene, 'suitTrim', '#e2622b', { spec: 0.05 });
  const skin = mat(scene, 'skin', SKINS[look.skin][1], { spec: 0.05, power: 20 }),
    hair = mat(scene, 'hair', HAIR_COLOURS[look.hairColour][1], { spec: 0.12, power: 30 }),
    white = mat(scene, 'eyeWhite', '#eeeae4', { spec: 0.3 }),
    iris = mat(scene, 'iris', '#3a2a1e', { spec: 0.5 }),
    lips = mat(scene, 'lips', SKINS[look.skin][1], { spec: 0.08 });
  lips.diffuseColor = skin.diffuseColor.multiplyByFloats(0.78, 0.55, 0.55);
  const glass = mat(scene, 'visor', '#cfe2ea', { spec: 1, power: 120, alpha: 0.22 }),
    fire = mat(scene, 'jet', '#000000', { emit: '#7fd4ff', alpha: 0.85 });
  const root = new TransformNode('astro', scene),
    rig = node('rig', root),
    trunk = node('trunk', rig, 0, P.hip, 0),
    head = node('head', trunk, 0, P.chin - P.hip, 0);
  const add = (m: Mesh, material: Material, parent: TransformNode, x = 0, y = 0, z = 0) => {
    m.material = material;
    m.parent = parent;
    m.position.set(x, y, z);
    return m;
  };
  /** A limb or a body through rings [y, half width, half depth, z]. */
  const tube = (rings: Ring[], material: Material, parent: TransformNode, n = 28) => {
    const d = grid(
      (i: number, j: number): Triple => {
        const k = i * (rings.length - 1),
          a = Math.min(rings.length - 2, Math.floor(k)),
          t = k - a,
          s = smooth(0, 1, t),
          [y0, w0, d0, z0 = 0] = rings[a],
          [y1, w1, d1, z1 = 0] = rings[a + 1],
          w = lerp(w0, w1, s),
          e = lerp(d0, d1, s),
          b = j * 2 * Math.PI;
        return [Math.cos(b) * w, lerp(y0, y1, t), lerp(z0, z1, s) + Math.sin(b) * e];
      },
      (rings.length - 1) * 4,
      n,
      (p: number[]): Triple => [p[0], 0, p[2]],
    );
    const m = new Mesh('body', scene),
      v = new VertexData();
    v.positions = d.positions;
    v.indices = d.indices;
    v.uvs = d.uvs;
    const normals: number[] = [];
    VertexData.ComputeNormals(d.positions, d.indices, normals);
    v.normals = normals;
    v.applyToMesh(m);
    const c = n + 1,
      N = m.getVerticesData('normal');
    if (!N) throw new Error('A limb without normals');
    for (let r = 0; r <= (rings.length - 1) * 4; r++)
      for (let q = 0; q < 3; q++) {
        const i = r * c * 3 + q,
          j = (r * c + n) * 3 + q,
          s = N[i] + N[j];
        N[i] = s / 2;
        N[j] = s / 2;
      }
    m.setVerticesData('normal', N); // no seam
    return add(m, material, parent);
  };
  const ball = (
    w: number,
    h: number,
    d: number,
    material: Material,
    parent: TransformNode,
    x: number,
    y: number,
    z: number,
  ) => {
    const m = add(MeshBuilder.CreateSphere('body', { diameter: 1, segments: 14 }, scene), material, parent, x, y, z);
    m.scaling.set(w, h, d);
    return m;
  };
  const box = (
    w: number,
    h: number,
    d: number,
    material: Material,
    parent: TransformNode,
    x: number,
    y: number,
    z: number,
  ) => add(MeshBuilder.CreateBox('body', { width: w, height: h, depth: d }, scene), material, parent, x, y, z);
  const ring = (d: number, t: number, material: Material, parent: TransformNode, y: number, flat = 1) => {
    const m = add(
      MeshBuilder.CreateTorus('body', { diameter: d, thickness: t, tessellation: 28 }, scene),
      material,
      parent,
      0,
      y,
      0,
    );
    m.scaling.z = flat;
    return m;
  };
  const h = (v: number) => v * H,
    y = (v: number) => v * H - P.hip; // shares of the height; y counts from the hips

  // Trunk: hips, waist, chest, shoulders, neck.
  const [cw, ww, hw] = [B.chest, B.waist, B.hips].map((v) => h(v) / 2);
  tube(
    [
      [y(0.465), hw * 0.35, h(0.04)],
      [y(0.49), hw * 0.9, h(0.058)],
      [y(0.53), hw, h(0.066)],
      [y(0.61), ww, h(0.056)],
      [y(0.72), cw, h(0.068)],
      [y(0.78), cw * 1.04, h(0.06)],
      [y(0.822), h(B.shoulder) * 0.94, h(0.04)],
      [y(0.845), h(B.neck) * 0.62, h(0.037)],
    ],
    suit,
    trunk,
  );
  if (B.id === 'woman') ball(cw * 1.75, h(0.075), h(0.062), suit, trunk, 0, y(0.735), h(0.045));
  else if (B.id === 'man') ball(cw * 1.8, h(0.08), h(0.04), suit, trunk, 0, y(0.745), h(0.045));
  ring(ww * 2.06, h(0.016), trim, trunk, y(0.6), (0.9 * h(0.056)) / ww);
  tube(
    [
      [y(0.83), h(B.neck) / 2, h(B.neck) / 2],
      [y(0.885), h(B.neck) / 2.1, h(B.neck) / 2.1],
    ],
    skin,
    trunk,
    16,
  );
  ring(h(0.115), h(0.016), dark, trunk, y(0.846));
  box(h(0.055), h(0.035), h(0.012), dark, trunk, 0, y(0.7), h(0.072));
  box(h(0.016), h(0.01), h(0.014), trim, trunk, h(0.012), y(0.705), h(0.075));

  // Head: skull and jaw, eyes, brows, nose, mouth, ears. The crown is at the chosen height.
  const top = H - P.chin,
    w = h(0.087),
    dp = h(0.108),
    up = (k: number) => top * k;
  ball(w, top * 0.78, dp, skin, head, 0, up(0.61), -h(0.002));
  tube(
    [
      [up(0.01), w * 0.16, dp * 0.12, dp * 0.2],
      [up(0.1), w * 0.33, dp * 0.33, dp * 0.06],
      [up(0.35), w * 0.46, dp * 0.44, 0],
      [up(0.6), w * 0.495, dp * 0.49, -h(0.002)],
    ],
    skin,
    head,
    24,
  );
  ball(w * 0.44, top * 0.14, dp * 0.3, skin, head, 0, up(0.065), dp * 0.19);
  for (const s of [-1, 1]) {
    const x = s * w * 0.215,
      z = dp * 0.415;
    ball(w * 0.17, top * 0.062, w * 0.13, white, head, x, up(0.51), z);
    ball(w * 0.075, top * 0.048, w * 0.06, iris, head, x, up(0.51), z + w * 0.05);
    const brow = box(w * 0.24, top * 0.02, w * 0.06, hair, head, x, up(0.6), z + w * 0.045);
    brow.rotation.z = -s * 0.08;
    ball(w * 0.07, top * 0.2, dp * 0.16, skin, head, s * w * 0.5, up(0.48), -dp * 0.03);
  }
  ball(w * 0.17, top * 0.18, dp * 0.2, skin, head, 0, up(0.4), dp * 0.47);
  ball(w * 0.24, top * 0.09, dp * 0.13, skin, head, 0, up(0.345), dp * 0.475);
  ball(w * 0.36, top * 0.05, dp * 0.09, lips, head, 0, up(0.215), dp * 0.425);
  const style = HAIRS[look.hair][1],
    locks = node('locks', head);
  if (style !== 'none') {
    const cap = add(
      MeshBuilder.CreateSphere('body', { diameter: 1, segments: 18, slice: 0.5 }, scene),
      hair,
      locks,
      0,
      up(0.62),
      -dp * 0.015,
    );
    cap.scaling.set(w * 1.1, top * 0.82, dp * 1.1);
    cap.rotation.x = -0.36;
    ball(w * 1.04, top * 0.56, dp * 0.62, hair, locks, 0, up(0.6), -dp * 0.24);
    if (style === 'long')
      tube(
        [
          [up(0.75), w * 0.5, dp * 0.3, -dp * 0.22],
          [up(0.2), w * 0.56, dp * 0.24, -dp * 0.36],
          [up(-0.45), w * 0.6, dp * 0.16, -dp * 0.5],
          [up(-0.75), w * 0.4, dp * 0.06, -dp * 0.52],
        ],
        hair,
        locks,
      );
    if (style === 'bun') ball(w * 0.55, w * 0.5, w * 0.5, hair, locks, 0, up(0.8), -dp * 0.6);
    if (style === 'curly')
      for (let i = 0; i < 46; i++) {
        const a = i * 2.4,
          k = i / 46,
          r = Math.sqrt(1 - (1 - k * 1.15) ** 2),
          Y = 1 - k * 1.15,
          Z = Math.sin(a) * r;
        if (Y < 0.35 && Z > 0.25) continue;
        const q = w * (0.3 + 0.08 * Math.sin(i * 7));
        ball(q, q, q, hair, locks, Math.cos(a) * r * w * 0.5, up(0.58) + Y * top * 0.38, Z * dp * 0.48 - dp * 0.05);
      }
  }
  const helmet = node('helmet', head, 0, up(0.5), 0);
  add(MeshBuilder.CreateSphere('visor', { diameter: P.helmet * 2, segments: 24 }, scene), glass, helmet).scaling.y =
    1.02;
  ring(h(0.135), h(0.02), trim, helmet, -P.helmet * 0.75);
  const back = add(
    MeshBuilder.CreateSphere('body', { diameter: P.helmet * 2.03, segments: 20, slice: 0.42 }, scene),
    suit,
    helmet,
  );
  back.rotation.x = -1.75;
  suit.backFaceCulling = false;

  // Jet pack.
  box(h(0.15), h(0.22), h(0.06), dark, trunk, 0, y(0.72), -h(0.1));
  for (const s of [-1, 1]) {
    const strap = box(h(0.018), h(0.17), h(0.006), dark, trunk, s * cw * 0.62, y(0.74), h(0.066));
    strap.rotation.z = -s * 0.08;
  }
  const jets = [-1, 1].map((s) => {
    add(
      MeshBuilder.CreateCapsule('body', { radius: h(0.027), height: h(0.21), tessellation: 14 }, scene),
      trim,
      trunk,
      s * h(0.047),
      y(0.715),
      -h(0.14),
    );
    return add(
      MeshBuilder.CreateCylinder('jet', { height: h(0.3), diameterTop: h(0.045), diameterBottom: 0 }, scene),
      fire,
      trunk,
      s * h(0.047),
      y(0.45),
      -h(0.14),
    );
  });

  const legs: TransformNode[] = [],
    knees: TransformNode[] = [],
    arms: TransformNode[] = [],
    elbows: TransformNode[] = [];
  for (const s of [-1, 1]) {
    const leg = node('leg', rig, s * P.legX, P.hip, 0),
      knee = node('knee', leg, 0, -P.thigh, 0),
      foot = -(P.hip - P.thigh - 0);
    tube(
      [
        [h(0.01), h(0.03), h(0.04)],
        [-h(0.03), h(0.049), h(0.056)],
        [-P.thigh * 0.6, h(0.041), h(0.046)],
        [-P.thigh, h(0.033), h(0.036)],
      ],
      suit,
      leg,
      18,
    );
    ball(h(0.066), h(0.068), h(0.074), suit, knee, 0, 0, 0);
    ball(h(0.05), h(0.06), h(0.024), dark, knee, 0, 0, h(0.029));
    tube(
      [
        [0, h(0.032), h(0.035)],
        [-P.shank * 0.35, h(0.034), h(0.039), -h(0.006)],
        [-P.shank * 0.92, h(0.024), h(0.026)],
      ],
      suit,
      knee,
      18,
    );
    tube(
      [
        [-P.shank * 0.8, h(0.03), h(0.033)],
        [-P.shank, h(0.028), h(0.036)],
        [foot + h(0.004), h(0.027), h(0.04)],
      ],
      dark,
      knee,
      16,
    );
    const boot = ball(h(0.056), h(0.06), P.foot, dark, knee, 0, foot + h(0.024), P.foot * 0.24);
    boot.scaling.y = h(0.055);
    box(h(0.05), h(0.012), P.foot * 0.92, trim, knee, 0, foot + h(0.006), P.foot * 0.24);
    const arm = node('arm', trunk, s * P.armX, P.shoulder - P.hip, 0),
      elbow = node('elbow', arm, 0, -P.upper, 0);
    arm.rotation.z = s * 0.1;
    ball(h(0.056), h(0.054), h(0.06), suit, arm, 0, -h(0.004), 0);
    tube(
      [
        [0, h(0.028), h(0.03)],
        [-P.upper * 0.4, h(0.029), h(0.032)],
        [-P.upper, h(0.023), h(0.025)],
      ],
      suit,
      arm,
      16,
    );
    ball(h(0.047), h(0.047), h(0.05), suit, elbow, 0, 0, 0);
    tube(
      [
        [0, h(0.023), h(0.025)],
        [-P.fore * 0.3, h(0.025), h(0.026)],
        [-P.fore, h(0.017), h(0.019)],
      ],
      suit,
      elbow,
      16,
    );
    const cuff = ring(h(0.042), h(0.009), trim, elbow, -P.fore * 0.95);
    cuff.scaling.y = 1.4;
    const hand = node('hand', elbow, 0, -P.fore, 0);
    ball(h(0.02), h(0.056), h(0.046), skin, hand, 0, -h(0.027), 0);
    for (let f = 0; f < 4; f++) {
      const l = h([0.037, 0.043, 0.041, 0.032][f]),
        m = add(
          MeshBuilder.CreateCapsule('body', { radius: h(0.0052), height: l, tessellation: 8 }, scene),
          skin,
          hand,
          -s * h(0.004),
          -h(0.049) - l * 0.42,
          h(0.016 - f * 0.0105),
        );
      m.rotation.z = -s * 0.16;
    }
    const thumb = add(
      MeshBuilder.CreateCapsule('body', { radius: h(0.006), height: h(0.036), tessellation: 8 }, scene),
      skin,
      hand,
      -s * h(0.006),
      -h(0.031),
      h(0.027),
    );
    thumb.rotation.x = -0.6;
    legs.push(leg);
    knees.push(knee);
    arms.push(arm);
    elbows.push(elbow);
  }
  // Pieces that always move together become one mesh.
  for (const parent of [
    trunk,
    head,
    locks,
    ...legs,
    ...knees,
    ...arms,
    ...elbows,
    ...elbows.map((e) => e.getChildren((n) => n.name === 'hand', true)[0]),
  ]) {
    const by = new Map<Material, Mesh[]>();
    for (const m of parent.getChildMeshes(true))
      if (m instanceof Mesh && m.name === 'body' && m.material) {
        const list = by.get(m.material);
        if (list) list.push(m);
        else by.set(m.material, [m]);
      }
    for (const [material, list] of by) {
      for (const m of list) {
        m.parent = null;
        m.computeWorldMatrix(true);
      }
      const m = merge(list);
      m.name = material.name;
      m.material = material;
      m.parent = parent;
      m.position.setAll(0);
    }
  }
  for (const m of root.getChildMeshes()) m.isPickable = false;

  const me: Person = {
    root,
    rig,
    trunk,
    head,
    legs,
    knees,
    arms,
    elbows,
    jets,
    look,
    size: P,
    pose({ legs: l, knees: k, arms: a, elbows: e, lean = 0, drop = 0 }: Pose) {
      for (const i of [0, 1]) {
        legs[i].rotation.x = l[i];
        knees[i].rotation.x = k[i];
        arms[i].rotation.x = a[i] - lean;
        elbows[i].rotation.x = e[i];
      }
      trunk.rotation.x = lean;
      head.rotation.x = -lean * 0.8;
      rig.position.y = -drop;
    },
    walk(phase, v, air) {
      me.pose(gait(phase, v, H, air));
    },
    /** Sits with the hips at [y, z]; feet (one each) and hands go to [y, z]. All in the frame of what is ridden. Gives where the root goes. */
    sit(hips, feet, hands, lean) {
      const L = feet.map((f) => reach(f[0] + P.ankle - hips[0], f[1] - hips[1], P.thigh, P.shank)),
        up = P.shoulder - P.hip,
        sy = hips[0] + up * Math.cos(lean),
        sz = hips[1] + up * Math.sin(lean),
        A = reach(hands[0] - sy, hands[1] - sz, P.upper, P.fore + P.hand * 0.5, -1);
      me.pose({ legs: L.map((q) => q[0]), knees: L.map((q) => q[1]), arms: [A[0], A[0]], elbows: [A[1], A[1]], lean });
      return new Vector3(0, hips[0] - P.hip, hips[1]);
    },
    /** Under the helmet hair would stick out of the glass, so only short hair stays as it is. */
    helmet(on) {
      if (helmet.isEnabled(false) !== on) helmet.setEnabled(on);
      const k = on && style !== 'short' ? 0.92 : 1;
      locks.scaling.setAll(k);
    },
    dispose() {
      const M = new Set(root.getChildMeshes().map((m) => m.material));
      root.dispose(false, false);
      for (const m of M) m?.dispose();
    },
  };
  me.walk(0, 0, false);
  me.helmet(false);
  return me;
}
