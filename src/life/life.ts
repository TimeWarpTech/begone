import {
  type InstancedMesh,
  type Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  TransformNode,
  Vector3,
} from '../core/babylon.ts';
import type { Triple } from '../core/types.ts';
import { mat, tint } from '../world/models.js';
import { merge } from './merge.ts';
import type { Animal, Herd, LifeEvents, LivingWorld, Outfit, Quad, Spot, Surroundings, Template } from './types.ts';

const dot = Vector3.Dot,
  rnd = (a: number, b: number) => a + Math.random() * (b - a),
  pick = <T>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)];
/** A random vector, each part between -1 and 1. */
const scatter = () => new Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1));
const flat = (v: Vector3, up: Vector3) => v.subtract(up.scale(dot(v, up)));
const tangentOf = (v: Vector3, up: Vector3) => {
  const t = flat(v, up);
  return t.lengthSquared() < 1e-8 ? flat(new Vector3(up.y, up.z, up.x), up).normalize() : t.normalize();
};
const aim = (f: Vector3, u: Vector3) => {
  const z = f.normalizeToNew(),
    x = Vector3.Cross(u, z).normalize();
  return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z);
};

// Four-legged animals. L W B: body length, width and depth in metres. H: leg length. tall: real height at the shoulder, which the finished animal is brought to. neck: [length, lean]. head: [size, snout].
const QUADS = {
  Elephant: {
    tall: 3.2,
    L: 3.4,
    W: 1.9,
    B: 2,
    H: 1.5,
    t: 0.5,
    neck: [0.5, 0.9],
    head: [1.05, 0.9],
    col: '#8a8683',
    trunk: 1,
    ears: [1.1, '#7a7673'],
    speed: 1.2,
  },
  Giraffe: {
    tall: 3.0,
    L: 2.2,
    W: 0.9,
    B: 1.2,
    H: 2.2,
    t: 0.2,
    neck: [2.6, 0.3],
    head: [0.42, 0.8],
    col: '#d39a4e',
    spots: '#8a5327',
    speed: 1.4,
  },
  Zebra: {
    tall: 1.3,
    L: 1.8,
    W: 0.65,
    B: 0.85,
    H: 0.95,
    t: 0.16,
    neck: [0.8, 0.6],
    head: [0.34, 0.9],
    col: '#efeae2',
    stripes: '#26231f',
    speed: 1.6,
  },
  Lion: {
    tall: 1.1,
    L: 1.7,
    W: 0.55,
    B: 0.65,
    H: 0.7,
    t: 0.17,
    neck: [0.3, 0.8],
    head: [0.38, 0.5],
    col: '#c99a55',
    mane: '#7a4a22',
    speed: 1.1,
  },
  Camel: {
    tall: 1.9,
    L: 2.2,
    W: 0.85,
    B: 1,
    H: 1.4,
    t: 0.2,
    neck: [1.2, 0.6],
    head: [0.36, 0.9],
    col: '#c49a62',
    hump: 1,
    speed: 1,
  },
  Deer: {
    tall: 1.2,
    L: 1.5,
    W: 0.5,
    B: 0.6,
    H: 0.9,
    t: 0.12,
    neck: [0.7, 0.45],
    head: [0.27, 0.9],
    col: '#9a6a3e',
    antlers: 0.8,
    speed: 1.5,
  },
  Reindeer: {
    tall: 1.1,
    L: 1.7,
    W: 0.6,
    B: 0.75,
    H: 0.85,
    t: 0.14,
    neck: [0.6, 0.7],
    head: [0.3, 0.9],
    col: '#8d8071',
    antlers: 1.1,
    speed: 1.2,
  },
  Cow: {
    tall: 1.45,
    L: 2,
    W: 0.85,
    B: 1,
    H: 0.75,
    t: 0.18,
    neck: [0.4, 0.9],
    head: [0.42, 0.7],
    col: '#f1ece4',
    spots: '#3a2d27',
    horns: 0.25,
    speed: 0.7,
  },
  Horse: {
    tall: 1.6,
    L: 2,
    W: 0.7,
    B: 0.9,
    H: 1.1,
    t: 0.17,
    neck: [0.95, 0.55],
    head: [0.36, 1],
    col: '#7b4b2b',
    speed: 1.8,
  },
  Sheep: {
    tall: 0.8,
    L: 1.1,
    W: 0.7,
    B: 0.75,
    H: 0.45,
    t: 0.11,
    neck: [0.2, 0.8],
    head: [0.26, 0.6],
    col: '#efece4',
    face: '#3b3632',
    speed: 0.7,
  },
  Bison: {
    tall: 1.8,
    L: 2.5,
    W: 1.1,
    B: 1.3,
    H: 0.8,
    t: 0.22,
    neck: [0.3, 1.2],
    head: [0.6, 0.5],
    col: '#5b3d28',
    hump: 0.8,
    horns: 0.3,
    speed: 1,
  },
  'Brown bear': {
    tall: 1.2,
    L: 2,
    W: 0.95,
    B: 1,
    H: 0.65,
    t: 0.28,
    neck: [0.3, 0.9],
    head: [0.48, 0.6],
    col: '#65432b',
    ears: [0.2, '#523420'],
    speed: 0.9,
  },
  'Polar bear': {
    tall: 1.4,
    L: 2.2,
    W: 1,
    B: 1,
    H: 0.75,
    t: 0.3,
    neck: [0.5, 0.9],
    head: [0.44, 0.7],
    col: '#f2efe4',
    ears: [0.18, '#e2ddcc'],
    speed: 0.9,
  },
  Llama: {
    tall: 1.15,
    L: 1.2,
    W: 0.55,
    B: 0.65,
    H: 0.8,
    t: 0.14,
    neck: [0.9, 0.15],
    head: [0.26, 0.8],
    col: '#e8dcc6',
    ears: [0.2, '#cfc0a4'],
    speed: 1,
  },
  Tiger: {
    tall: 1.0,
    L: 1.8,
    W: 0.55,
    B: 0.65,
    H: 0.7,
    t: 0.18,
    neck: [0.3, 0.8],
    head: [0.38, 0.5],
    col: '#e0852f',
    stripes: '#241a14',
    speed: 1.1,
  },
  Dog: {
    tall: 0.6,
    L: 0.8,
    W: 0.28,
    B: 0.32,
    H: 0.38,
    t: 0.08,
    neck: [0.2, 0.5],
    head: [0.2, 0.8],
    col: '#a87a4a',
    ears: [0.12, '#7a5430'],
    speed: 2,
  },
} satisfies Record<string, Quad>;
type QuadName = keyof typeof QUADS;
const OTHERS = ['Kangaroo', 'Penguin', 'Whale', 'Dolphin', 'Bird', 'Human'] as const;
type Species = QuadName | (typeof OTHERS)[number];
const isQuad = (name: string): name is QuadName => Object.hasOwn(QUADS, name);
export const SPECIES: Species[] = [...Object.keys(QUADS).filter(isQuad), ...OTHERS];
const NAMES: readonly string[] = SPECIES;
const isSpecies = (name: string): name is Species => NAMES.includes(name);

/** Which animals live at a spot. Real ranges on Earth, simplified. */
function whoLives(body: LivingWorld, s: Spot): Species[] {
  if (body.name === 'Earth') {
    const { lat, lon, continent: c, town, sea, h } = s;
    if (sea) return s.depth > 12 ? ['Whale', 'Dolphin', 'Dolphin'] : [];
    if (c === 'Antarctica' || lat < -62) return ['Penguin'];
    if (town) return ['Human', 'Human', 'Dog'];
    if (lat > 66) return ['Polar bear', 'Reindeer'];
    if (c === 'Africa')
      return lat > 16 || (lat < -30 && lon < 20) ? ['Camel'] : ['Elephant', 'Giraffe', 'Zebra', 'Lion'];
    if (c === 'Oceania') return lon > 165 ? ['Sheep', 'Cow'] : ['Kangaroo', 'Kangaroo', 'Sheep'];
    if (c === 'Asia')
      return lat > 52
        ? ['Reindeer', 'Brown bear']
        : lon < 62 && lat < 38
          ? ['Camel']
          : lat > 38
            ? ['Horse', 'Camel', 'Sheep']
            : lat < 28
              ? ['Elephant', 'Tiger', 'Deer']
              : ['Deer', 'Cow'];
    if (c === 'South America') return h > 2200 ? ['Llama'] : ['Cow', 'Horse', 'Deer'];
    if (c === 'North America')
      return lat > 55
        ? ['Reindeer', 'Brown bear']
        : lat < 25
          ? ['Horse', 'Cow']
          : ['Bison', 'Deer', 'Horse', 'Brown bear'];
    return lat > 60 ? ['Reindeer', 'Brown bear'] : ['Deer', 'Cow', 'Sheep', 'Horse'];
  }
  return []; // nobody has found life anywhere else yet
}
const HERD: Partial<Record<Species, [least: number, most: number]>> = {
  Lion: [2, 4],
  Tiger: [1, 1],
  'Brown bear': [1, 2],
  'Polar bear': [1, 2],
  Dog: [1, 2],
  Whale: [1, 2],
  Dolphin: [3, 6],
  Penguin: [8, 14],
  Human: [3, 6],
};

function templates(scene: Scene) {
  const paint = mat(scene, 'fur', '#ffffff', { spec: 0.03 }),
    cache: Record<string, Template> = {};
  const at = (m: Mesh, x: number, y: number, z: number, col: string): Mesh => {
    m.position.set(x, y, z);
    return tint(m, col);
  };
  const ball = (sx: number, sy: number, sz: number, x: number, y: number, z: number, col: string) => {
    const m = MeshBuilder.CreateSphere('p', { diameter: 1, segments: 4 }, scene);
    m.scaling.set(sx, sy, sz);
    return at(m, x, y, z, col);
  };
  const rod = (h: number, b: number, t: number, x: number, y: number, z: number, col: string, rx = 0, rz = 0) => {
    const m = MeshBuilder.CreateCylinder('p', { height: h, diameterBottom: b, diameterTop: t, tessellation: 7 }, scene);
    m.rotation.x = rx;
    m.rotation.z = rz;
    return at(m, x, y, z, col);
  };
  const done = (parts: Mesh[]) => {
    const m = merge(parts);
    m.convertToFlatShadedMesh();
    m.material = paint;
    m.isPickable = false;
    m.setEnabled(false);
    return m;
  };
  const eyes = (r: number, x: number, y: number, z: number, col = '#111111') =>
    [-1, 1].map((s) => ball(r, r, r, s * x, y, z, col));
  const legOf = (H: number, t: number, col: string) =>
    done([
      rod(H, t * 0.8, t * 1.25, 0, -H / 2, 0, col),
      ball(t * 1.1, t * 0.6, t * 1.3, 0, -H + t * 0.2, t * 0.15, col),
    ]);

  function quad(q: Quad): Template {
    const y = q.H + q.B * 0.45,
      p = [
        ball(q.W, q.B, q.L * 0.8, 0, y, -q.L * 0.12, q.col),
        ball(q.W * 0.95, q.B * 1.02, q.L * 0.6, 0, y + q.B * 0.03, q.L * 0.22, q.col),
      ];
    const [n, lean] = q.neck,
      [hs, sn] = q.head,
      face = q.face ?? q.col,
      ny = y + q.B * 0.2,
      nz = q.L * 0.4,
      hy = ny + Math.cos(lean) * n,
      hz = nz + Math.sin(lean) * n + hs * 0.2;
    p.push(
      rod(n + q.B * 0.35, Math.min(q.W, q.B) * 0.6, hs * 0.7, 0, (ny + hy) / 2, (nz + hz) / 2 - 0.05, q.col, lean),
      ball(hs * 0.85, hs * 0.9, hs, 0, hy, hz, face),
      ball(hs * 0.55, hs * 0.55, hs * sn, 0, hy - hs * 0.12, hz + hs * 0.5, face),
      ...eyes(hs * 0.14, hs * 0.36, hy + hs * 0.14, hz + hs * 0.28, q.glow ? '#fff2a0' : '#111111'),
    );
    p.push(rod(q.B * 0.7, 0.03, q.t * 0.4, 0, y, -q.L * 0.54, q.mane ?? q.col, 0.35));
    const e = q.ears ?? [hs * 0.35, q.col];
    for (const s of [-1, 1])
      p.push(
        q.trunk
          ? ball(0.14, e[0], e[0] * 0.85, s * hs * 0.55, hy, hz - hs * 0.15, e[1])
          : ball(e[0] * 0.5, e[0], e[0] * 0.25, s * hs * 0.36, hy + hs * 0.5, hz - hs * 0.1, e[1]),
      );
    if (q.trunk) {
      p.push(rod(1.7, 0.16, 0.4, 0, hy - 0.95, hz + hs * 0.62, q.col, -0.12));
      for (const s of [-1, 1]) p.push(rod(0.9, 0.12, 0.03, s * 0.28, hy - 0.42, hz + hs * 0.75, '#f4eedc', 1.2));
    }
    if (q.mane) p.push(ball(hs * 1.7, hs * 1.75, hs * 0.9, 0, hy - hs * 0.05, hz - hs * 0.28, q.mane));
    if (q.hump) p.push(ball(q.W * 0.6, q.hump * 0.9, q.L * 0.34, 0, y + q.B * 0.5, q.trunk ? 0 : q.L * 0.08, q.col));
    if (q.antlers)
      for (const s of [-1, 1])
        p.push(
          rod(
            q.antlers,
            0.05,
            0.03,
            s * 0.22,
            hy + hs * 0.4 + q.antlers * 0.42,
            hz - 0.08,
            '#cdb893',
            -0.25,
            -s * 0.45,
          ),
          rod(
            q.antlers * 0.5,
            0.04,
            0.02,
            s * 0.36,
            hy + hs * 0.4 + q.antlers * 0.6,
            hz + 0.12,
            '#cdb893',
            0.7,
            -s * 0.2,
          ),
        );
    if (q.horns)
      for (const s of [-1, 1])
        p.push(
          rod(q.horns * 1.3, 0.12, 0.02, s * (hs * 0.5 + q.horns * 0.35), hy + hs * 0.45, hz, '#d8cbb0', 0, -s * 0.9),
        );
    if (q.stripes)
      for (let i = -3; i <= 4; i++) {
        const k = Math.sqrt(Math.max(0.1, 1 - (i / 5.2) ** 2));
        p.push(ball(q.W * k * 1.03, q.B * k * 1.03, 0.07, 0, y, i * q.L * 0.115, q.stripes));
      }
    if (q.spots)
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4,
          z = (i / 13 - 0.5) * q.L * 0.75,
          k = Math.sqrt(1 - ((z / q.L) * 1.5) ** 2) * 0.47,
          sx = Math.sin(a),
          sy = Math.cos(a) * 0.75 + 0.25;
        p.push(ball(q.L * 0.13, q.L * 0.13, q.L * 0.14, sx * q.W * k, y + sy * q.B * k, z, q.spots));
      }
    const x = q.W * 0.3,
      f = q.L * 0.32,
      legs: Triple[] = [
        [-x, f, 0],
        [x, f, Math.PI],
        [-x, -f, Math.PI],
        [x, -f, 0],
      ];
    if (q.six) legs.push([-x * 1.1, 0, 1.5], [x * 1.1, 0, 4.6]);
    return {
      body: done(p),
      leg: legOf(q.H + q.B * 0.12, q.t, face),
      legs,
      H: q.H + q.B * 0.12,
      speed: q.speed,
      r: q.L * 0.6,
      k: q.tall ? q.tall / (q.H + q.B * 0.95) : 1,
    };
  }
  // Standing on two legs: people.
  function biped({
    skin,
    top,
    trousers,
    hs = 0.3,
    H = 0.85,
    tall = 0.62,
    eye = '#1b1b1b',
    es = 0.05,
    hair,
    alien,
  }: Outfit): Template {
    const s = H + tall,
      p = [
        rod(tall, 0.34, 0.46, 0, H + tall / 2, 0, top),
        rod(0.14, 0.13, 0.13, 0, s + 0.05, 0, skin),
        ball(hs * (alien ? 1.15 : 0.9), hs * 1.15, hs, 0, s + 0.1 + hs * 0.55, 0, skin),
        ...eyes(es, hs * 0.22, s + 0.14 + hs * 0.55, hs * 0.46, eye),
      ];
    for (const q of [-1, 1])
      p.push(
        rod(0.62, 0.09, 0.13, q * 0.3, H + tall * 0.55, 0, top, 0, q * 0.12),
        ball(0.11, 0.13, 0.11, q * 0.34, H + tall * 0.02, 0, skin),
      );
    if (hair) p.push(ball(hs * 0.98, hs * 0.8, hs * 1.05, 0, s + 0.17 + hs * 0.62, -0.03, hair));
    if (alien)
      for (const q of [-1, 1])
        p.push(
          rod(0.3, 0.03, 0.02, q * 0.12, s + 0.2 + hs * 1.15, 0, skin, 0, -q * 0.4),
          ball(0.08, 0.08, 0.08, q * 0.18, s + 0.35 + hs * 1.15, 0, eye),
        );
    return {
      body: done(p),
      leg: legOf(H, 0.15, trousers),
      legs: [
        [-0.11, 0, 0],
        [0.11, 0, Math.PI],
      ],
      H,
      speed: 1.2,
      r: 0.4,
      biped: true,
      k: alien ? 1 : 0.88,
    }; // 1.55 to 1.9 m tall
  }
  const make: Record<(typeof OTHERS)[number], () => Template> = {
    Human: () =>
      biped({
        ...pick([
          { top: '#c8503a', hair: '#3a2a1e' },
          { top: '#3a6ea8', hair: '#1c1613' },
          { top: '#e0b13e', hair: '#7a4a22' },
          { top: '#4c8a5a', hair: '#26201c' },
        ]),
        skin: pick(['#f0c8a4', '#c68a5e', '#8a5a3c', '#5e3b28']),
        trousers: '#36404e',
      }),
    Kangaroo: () => {
      const c = '#a8744a';
      return {
        body: done([
          ball(0.55, 0.95, 0.65, 0, 0.95, -0.05, c),
          ball(0.36, 0.6, 0.4, 0, 1.4, 0.12, c),
          ball(0.26, 0.28, 0.42, 0, 1.75, 0.28, c),
          ball(0.08, 0.34, 0.06, -0.09, 2, 0.16, c),
          ball(0.08, 0.34, 0.06, 0.09, 2, 0.16, c),
          rod(1.3, 0.24, 0.05, 0, 0.4, -0.75, c, -1.15),
          rod(0.4, 0.05, 0.09, -0.18, 1.25, 0.35, c, 1),
          rod(0.4, 0.05, 0.09, 0.18, 1.25, 0.35, c, 1),
          ...eyes(0.045, 0.1, 1.8, 0.38),
        ]),
        leg: done([rod(0.6, 0.12, 0.26, 0, -0.3, 0, c), ball(0.13, 0.1, 0.5, 0, -0.62, 0.15, c)]),
        legs: [
          [-0.2, 0, 0],
          [0.2, 0, 0],
        ],
        H: 0.66,
        speed: 3.2,
        r: 0.5,
        hop: 0.9,
      };
    },
    Penguin: () => ({
      body: done([
        ball(0.42, 0.85, 0.4, 0, 0.5, 0, '#1f2530'),
        ball(0.34, 0.72, 0.3, 0, 0.47, 0.08, '#f5f3ec'),
        ball(0.27, 0.27, 0.28, 0, 0.98, 0.02, '#1f2530'),
        rod(0.16, 0.06, 0.01, 0, 0.97, 0.2, '#e58f2f', 1.57),
        ball(0.06, 0.5, 0.18, -0.23, 0.55, 0, '#1f2530'),
        ball(0.06, 0.5, 0.18, 0.23, 0.55, 0, '#1f2530'),
        ball(0.1, 0.14, 0.05, -0.11, 0.98, 0.1, '#f2c14e'),
        ball(0.1, 0.14, 0.05, 0.11, 0.98, 0.1, '#f2c14e'),
      ]),
      leg: done([ball(0.13, 0.07, 0.22, 0, -0.07, 0.06, '#e58f2f')]),
      legs: [
        [-0.1, 0, 0],
        [0.1, 0, Math.PI],
      ],
      H: 0.1,
      speed: 0.5,
      r: 0.25,
      waddle: 0.14,
    }),
    Whale: () => ({
      body: done([
        ball(4, 3.6, 13, 0, 0, 0, '#3f5468'),
        ball(3.4, 2.4, 9, 0, -0.75, 1.5, '#b9c4cc'),
        ball(1.4, 1.2, 6, 0, 0.1, -7, '#3f5468'),
        ball(5.4, 0.35, 1.8, 0, 0.2, -9.8, '#3f5468'),
        ball(3.4, 0.3, 1.2, -2.6, -1, 2.6, '#3f5468'),
        ball(3.4, 0.3, 1.2, 2.6, -1, 2.6, '#3f5468'),
      ]),
      legs: [],
      H: 0,
      speed: 2.5,
      r: 6,
      swim: 3.4,
    }),
    Dolphin: () => ({
      body: done([
        ball(0.6, 0.65, 2.2, 0, 0, 0, '#6f8698'),
        ball(0.45, 0.4, 1.7, 0, -0.12, 0.1, '#dbe3e8'),
        ball(0.2, 0.18, 0.6, 0, -0.05, 1.2, '#6f8698'),
        ball(0.08, 0.5, 0.4, 0, 0.42, -0.15, '#6f8698'),
        ball(0.8, 0.08, 0.3, 0, 0, -1.15, '#6f8698'),
      ]),
      legs: [],
      H: 0,
      speed: 6,
      r: 1,
      swim: 1.9,
    }),
    Bird: () => ({
      body: done([ball(0.16, 0.16, 0.55, 0, 0, 0, '#e9ebee'), rod(0.12, 0.05, 0.01, 0, 0, 0.32, '#e0a03a', 1.57)]),
      leg: done([ball(0.75, 0.03, 0.22, 0.38, 0, 0, '#c9ced6')]),
      legs: [
        [0, 0, 0],
        [0, 0, Math.PI],
      ],
      H: 0,
      speed: 9,
      r: 0.3,
      fly: 1,
    }),
  };
  return (name: Species) => {
    const many = name === 'Human' ? name + Math.floor(Math.random() * 6) : name;
    cache[many] ??= isQuad(name) ? quad(QUADS[name]) : make[name]();
    return cache[many];
  };
}

/** Herds that appear around you near the ground, wander, and run off when you rush at them. */
export class Life {
  scene: Scene;
  on: LifeEvents<Species>;
  t: (name: Species) => Template;
  groups: Herd<Species>[] = [];
  wait = 0;
  seen: Set<Species>;
  time = 0;

  constructor(scene: Scene, on: LifeEvents<Species>) {
    this.scene = scene;
    this.on = on;
    this.t = templates(scene);
    this.seen = new Set([...(on.saved ?? [])].filter(isSpecies));
  }

  _one(name: Species, body: LivingWorld, dir: Vector3): Animal<Species> {
    const t = this.t(name),
      root = new TransformNode(name, this.scene),
      b = t.body.createInstance('b');
    b.parent = root;
    b.isPickable = false;
    if (t.swim) b.layerMask = 0x1fffffff;
    root.rotationQuaternion = new Quaternion();
    const legs: { l: InstancedMesh; ph: number }[] = [],
      leg = t.leg;
    if (leg)
      for (const [x, z, ph] of t.legs) {
        const l = leg.createInstance('l');
        l.parent = root;
        l.position.set(x, t.H, z);
        l.isPickable = false;
        if (t.fly && ph) l.rotation.y = Math.PI;
        legs.push({ l, ph });
      }
    const g = body.ground(dir);
    return {
      t,
      name,
      root,
      b,
      legs,
      dir,
      r: g.r,
      n: g.n,
      liquid: g.liquid,
      head: flat(scatter(), dir).normalize(),
      v: 0,
      goal: 0,
      wait: rnd(0, 4),
      ph: rnd(0, 6),
      size: rnd(0.9, 1.1) * (t.k ?? 1),
      alt: 0,
    };
  }

  spawn(name: Species, body: LivingWorld, centre: Vector3, n: number) {
    const all: Animal<Species>[] = [],
      sky = this.t(name).fly || this.t(name).float;
    for (let i = 0; i < n; i++) {
      const t = this.t(name),
        d = centre.add(flat(scatter(), centre).scale(((3 + t.r * 3) * Math.sqrt(n)) / body.R)).normalize(),
        g = body.ground(d);
      if (!sky && body.blocked?.(d)) continue;
      if (!!g.liquid !== !!t.swim && !t.fly && !t.float) continue;
      if (!t.swim && !t.fly && !t.float && dot(g.n, d) < 0.8) continue;
      all.push(this._one(name, body, d));
    }
    if (!all.length) return null;
    const G: Herd<Species> = { name, body, all, centre, t: 0, alt: 0 };
    this.groups.push(G);
    return G;
  }

  _drop(G: Herd<Species>) {
    for (const a of G.all) a.root.dispose();
  }

  _populate(s: Surroundings) {
    const { body, up } = s,
      herds = this.groups.filter((g) => g.name !== 'Bird'),
      want = s.playerRun ? 3 : 4;
    if (herds.length < want) {
      const a = rnd(-1.1, 1.1),
        f = s.forward.scale(Math.cos(a)).add(Vector3.Cross(up, s.forward).scale(Math.sin(a))),
        first = !herds.length,
        d = up.add(f.scale((first ? rnd(28, 45) : rnd(60, 190)) / body.R)).normalize(),
        g = body.ground(d);
      const names = whoLives(body, { ...s.place(d), sea: g.liquid, depth: g.liquid ? 30 : 0, h: g.r - body.R }),
        name = names.length && pick(names);
      if (name) {
        const [lo, hi] = HERD[name] ?? [3, 6];
        this.spawn(name, body, d, Math.round(rnd(lo, hi)));
      }
    }
    if (body.name === 'Earth' && !this.groups.some((g) => g.name === 'Bird')) {
      const G = this.spawn('Bird', body, up, 9);
      if (G) G.alt = rnd(16, 34);
    }
  }

  update(dt: number, s: Surroundings) {
    this.time += dt;
    const { body, focus, up } = s,
      near = body.landable && s.alt < 700 && s.on;
    this.groups = this.groups.filter((G) => {
      const far = Vector3.Distance(G.centre, up) * body.R;
      if (near && G.body === body && far < 420 && !G.over) return true;
      this._drop(G);
      return false;
    });
    if (!near) return;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.5;
      this._populate(s);
    }
    for (const G of this.groups) {
      G.t += dt;
      let i = 0;
      for (const a of G.all) {
        const { t } = a;
        i++;
        let bob = 0;
        if (t.fly) {
          const w = this.time * 0.32 + i * 0.35,
            R = 26 + (i % 3) * 9,
            e = tangentOf(new Vector3(0.3, 1, 0.2), up),
            f = Vector3.Cross(up, e);
          a.dir = G.centre
            .add(e.scale((Math.cos(w) * R) / body.R))
            .add(f.scale((Math.sin(w) * R) / body.R))
            .normalize();
          a.head = tangentOf(f.scale(Math.cos(w)).subtract(e.scale(Math.sin(w))), a.dir);
          if (!((i + s.frame) & 15)) a.r = Math.max(body.R, body.ground(a.dir).r);
          a.alt += (G.alt + (i % 4) * 2.2 - a.alt) * Math.min(1, dt);
          for (const { l, ph } of a.legs)
            l.rotation.z = (ph ? -1 : 1) * Math.sin(this.time * 9 + i) * 0.55 * (ph ? -1 : 1);
        } else {
          const me = flat(up.subtract(a.dir).scale(body.R), a.dir),
            d = me.length();
          if (d < 25 && !this.seen.has(G.name) && s.playing) {
            this.seen.add(G.name);
            this.on.found(G.name, this.seen.size);
          }
          const friend = t.biped && !s.inShip && d < 22,
            scared =
              (!t.biped && !t.swim && !t.float && !s.inShip && d < 9 && s.speed > 6) ||
              (!t.swim && s.inShip && d < 40 && !s.landed);
          if (friend) {
            a.goal = d > 4 && G.name !== 'Human' ? 0.9 : 0;
            a.head = Vector3.Lerp(a.head, me.normalizeToNew(), Math.min(1, dt * 3));
            if (G.name !== 'Human' && d < 12) this.on.contact(G.name);
          } else if (scared) {
            a.goal = t.speed * 3.5;
            a.wait = 2;
            a.head = Vector3.Lerp(a.head, me.scale(-1 / Math.max(0.1, d)), Math.min(1, dt * 5));
          } else {
            a.wait -= dt;
            if (a.wait <= 0) {
              a.wait = rnd(2, 8);
              a.goal = t.swim || t.float ? t.speed : Math.random() < 0.55 ? 0 : t.speed;
              const back = flat(G.centre.subtract(a.dir).scale(body.R), a.dir);
              a.turn = back.length() > 45 ? back.normalize() : tangentOf(a.head.add(scatter()), a.dir);
            }
          }
          if (a.turn && !friend && !scared) a.head = Vector3.Lerp(a.head, a.turn, Math.min(1, dt * 1.4));
          a.head = tangentOf(a.head, a.dir);
          a.v += (a.goal - a.v) * Math.min(1, dt * 3);
          if (a.v > 0.03) {
            const nd = a.dir.add(a.head.scale((a.v * dt) / body.R)).normalize(),
              g = body.ground(nd);
            if (
              (!!g.liquid === !!t.swim || t.float) &&
              (t.swim || t.float || dot(g.n, nd) > 0.74) &&
              !(!t.swim && !t.float && body.blocked?.(nd))
            ) {
              a.dir = nd;
              a.r = g.r;
              a.n = g.n;
            } else {
              a.turn = a.head.scale(-1);
              a.wait = 3;
              a.v = 0;
            }
          } else if (!((i * 7 + s.frame) & 63)) a.r = body.ground(a.dir).r;
          a.ph += dt * (2.2 + (a.v / Math.max(0.35, t.H)) * 2.4);
          const sw = Math.min(0.6, a.v * 0.45);
          if (t.hop) {
            bob = Math.max(0, Math.sin(a.ph * 1.2)) * t.hop * Math.min(1, a.v);
            for (const { l } of a.legs) l.rotation.x = -bob * 0.8;
          } else for (const { l, ph } of a.legs) l.rotation.x = Math.sin(a.ph + ph) * sw;
          if (t.waddle) a.b.rotation.z = Math.sin(a.ph) * t.waddle * Math.min(1, a.v * 2);
          if (t.float) bob = 5 + i * 0.7 + Math.sin(this.time * 0.8 + i) * 0.8;
          if (t.swim) {
            const w = this.time * (G.name === 'Whale' ? 0.35 : 1.5) + i * 1.7;
            bob = Math.sin(w) * t.swim * 0.9 - t.swim * (G.name === 'Whale' ? 0.15 : 0.2);
            a.b.rotation.x = -Math.cos(w) * (G.name === 'Whale' ? 0.18 : 0.6);
            a.r = body.R;
          }
        }
        a.root.position = a.dir
          .scale(a.r + a.alt + bob)
          .add(body.pos)
          .subtractInPlace(focus);
        a.root.scaling.setAll(a.size);
        const tilt = t.legs.length > 3 && a.n ? Vector3.Lerp(a.dir, a.n, 0.7).normalize() : a.dir;
        a.root.rotationQuaternion = aim(tangentOf(a.head, tilt), tilt);
      }
    }
  }
}
