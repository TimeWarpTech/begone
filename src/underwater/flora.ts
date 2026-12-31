// Shapes of what grows and swims, made from a seed. Base at y = 0, growing up +y. Each vertex has `flex` (metres of give:
// 0 = stone) and `along` (0 at the root, 1 at the tip, for the lag of the movement). Pure module.
import type { Random, ShapeGeometry, Vec3 } from './types.ts';

const TAU = 2 * Math.PI;
export function random(seed: number): Random {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type PathPoint = { p: Vec3; r: number; flex?: number; along?: number };
/** x, y, z, flex, along. */
type SheetVertex = [number, number, number, number?, number?];
type Sheet = (u: number, v: number) => SheetVertex;

class Geo {
  declare p: number[];
  declare i: number[];
  declare f: number[];
  declare a: number[];
  /** For far away: thin tubes with three sides, few points and none of the small things. */
  readonly plain: boolean;
  constructor(plain = false) {
    this.plain = plain;
    this.p = [];
    this.i = [];
    this.f = [];
    this.a = [];
  }
  v(x: number, y: number, z: number, flex = 0, along = 0): number {
    this.p.push(x, y, z);
    this.f.push(flex);
    this.a.push(along);
    return this.f.length - 1;
  }
  /** A tube along points [{ p, r, flex, along }], closed at the tip. */
  tube(path: PathPoint[], sides = 6): void {
    if (this.plain) {
      sides = 3;
      path = path.filter((_, i) => i % 3 === 0 || i === path.length - 1);
    }
    let ring: number[] = [];
    path.forEach((q, n) => {
      const a = path[Math.max(0, n - 1)].p,
        b = path[Math.min(path.length - 1, n + 1)].p,
        d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]),
        s = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
        u = cross(s, d);
      const next = Array.from({ length: sides }, (_, k) => {
        const c = Math.cos((k / sides) * TAU) * q.r,
          w = Math.sin((k / sides) * TAU) * q.r;
        return this.v(
          q.p[0] + s[0] * c + u[0] * w,
          q.p[1] + s[1] * c + u[1] * w,
          q.p[2] + s[2] * c + u[2] * w,
          q.flex ?? 0,
          q.along ?? 0,
        );
      });
      if (n)
        for (let k = 0; k < sides; k++) {
          const l = (k + 1) % sides;
          this.i.push(ring[k], next[k], ring[l], ring[l], next[k], next[l]);
        }
      ring = next;
    });
    const t = path[path.length - 1],
      tip = this.v(...t.p, t.flex ?? 0, t.along ?? 0);
    for (let k = 0; k < sides; k++) this.i.push(ring[k], tip, ring[(k + 1) % sides]);
  }
  /** A sheet from f(u, v) -> [x, y, z, flex, along]. */
  grid(nu: number, nv: number, f: Sheet): void {
    const base = this.f.length;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) this.v(...f(i / nu, j / nv));
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const q = base + j * (nu + 1) + i;
        this.i.push(q, q + nu + 1, q + 1, q + 1, q + nu + 1, q + nu + 2);
      }
  }
  done(): ShapeGeometry {
    const P = new Float32Array(this.p),
      N = new Float32Array(P.length),
      I = new Uint32Array(this.i);
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3],
        n = cross(
          [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]],
          [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]],
        );
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v + k] += n[k];
    }
    for (let v = 0; v < N.length; v += 3) {
      const l = Math.hypot(N[v], N[v + 1], N[v + 2]);
      if (!l) {
        N[v + 1] = 1; // a corner of triangles without a surface, at the pole of a ball
        continue;
      }
      N[v] /= l;
      N[v + 1] /= l;
      N[v + 2] /= l;
    }
    return { positions: P, normals: N, indices: I, flex: new Float32Array(this.f), along: new Float32Array(this.a) };
  }
}
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// Space colonisation: tips grow towards empty places around them (Runions et al. 2007).
function colonise(g: Geo, rnd: Random): void {
  const R = 0.55,
    goals = Array.from({ length: 70 }, (): Vec3 => {
      const a = rnd() * TAU,
        c = 0.15 + 0.85 * rnd(),
        s = Math.sqrt(1 - c * c),
        r = R * (0.55 + 0.45 * rnd());
      return [Math.cos(a) * s * r, 0.1 + c * r * 1.1, Math.sin(a) * s * r];
    });
  const nodes: { p: Vec3; up: number; kids: number }[] = [
      { p: [0, -0.04, 0], up: -1, kids: 0 },
      { p: [0, 0.08, 0], up: 0, kids: 0 },
    ],
    STEP = 0.075;
  for (let it = 0; it < 18 && goals.length; it++) {
    const pull = new Map<number, Vec3>();
    for (let q = goals.length - 1; q >= 0; q--) {
      let best = -1,
        d = 0.4;
      nodes.forEach((n, i) => {
        if (!i) return;
        const l = Math.hypot(goals[q][0] - n.p[0], goals[q][1] - n.p[1], goals[q][2] - n.p[2]);
        if (l < d) {
          d = l;
          best = i;
        }
      });
      if (best < 0) continue;
      if (d < STEP * 1.5) {
        goals.splice(q, 1);
        continue;
      }
      const s: Vec3 = pull.get(best) ?? [0, 0, 0],
        u = norm([goals[q][0] - nodes[best].p[0], goals[q][1] - nodes[best].p[1], goals[q][2] - nodes[best].p[2]]);
      pull.set(best, [s[0] + u[0], s[1] + u[1], s[2] + u[2]]);
    }
    for (const [i, s] of pull) {
      if (nodes[i].kids > 2) continue;
      const u = norm([s[0], s[1] + 0.35, s[2]]),
        a = nodes[i].p;
      nodes[i].kids++;
      nodes.push({ p: [a[0] + u[0] * STEP, a[1] + u[1] * STEP, a[2] + u[2] * STEP], up: i, kids: 0 });
    }
  }
  const weight = nodes.map((n) => (n.kids ? 0 : 1));
  for (let i = nodes.length - 1; i > 0; i--) weight[nodes[i].up] += weight[i];
  const radius = (i: number) => 0.014 * Math.max(1, weight[i]) ** 0.42;
  const kids = nodes.map((): number[] => []);
  nodes.forEach((n, i) => {
    if (i) kids[n.up].push(i);
  });
  const walk = (from: number, i: number): void => {
    const path: PathPoint[] = [{ p: nodes[from].p, r: radius(i) * 1.05 }];
    for (;;) {
      path.push({ p: nodes[i].p, r: radius(i) });
      const next = kids[i];
      if (!next.length) break;
      for (const k of next.slice(1)) walk(i, k);
      i = next[0];
    }
    g.tube(path, 5);
  };
  walk(0, 1);
}
// Gray-Scott reaction and diffusion on a small torus: the folds of a brain coral.
function folds(rnd: Random, n = 48): (u: number, v: number) => number {
  let U = new Float32Array(n * n).fill(1),
    V = new Float32Array(n * n),
    U2 = new Float32Array(n * n),
    V2 = new Float32Array(n * n);
  for (let k = 0; k < 40; k++) {
    const x = (rnd() * n) | 0,
      y = (rnd() * n) | 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) V[((y + a) % n) * n + ((x + b) % n)] = 0.5;
  }
  for (let it = 0; it < 1400; it++) {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = y * n + x,
          l = y * n + ((x + n - 1) % n),
          r = y * n + ((x + 1) % n),
          d = ((y + n - 1) % n) * n + x,
          u = ((y + 1) % n) * n + x,
          uvv = U[i] * V[i] * V[i];
        U2[i] = U[i] + 0.2 * (U[l] + U[r] + U[d] + U[u] - 4 * U[i]) - uvv + 0.029 * (1 - U[i]);
        V2[i] = V[i] + 0.1 * (V[l] + V[r] + V[d] + V[u] - 4 * V[i]) + uvv - 0.086 * V[i];
      }
    [U, U2] = [U2, U];
    [V, V2] = [V2, V];
  }
  return (u: number, v: number) => V[(((Math.floor(v * n) % n) + n) % n) * n + (((Math.floor(u * n) % n) + n) % n)];
}
const MAKE: Record<string, (g: Geo, rnd: Random) => void> = {
  branch: (g, rnd) => colonise(g, rnd),
  brain: (g, rnd) => {
    const f = g.plain ? () => 0.15 : folds(rnd),
      R = 0.42,
      squat = 0.65 + 0.3 * rnd();
    g.grid(g.plain ? 9 : 48, g.plain ? 5 : 22, (u, v) => {
      const a = u * TAU,
        b = v * 1.75,
        h = f(Math.cos(a) * Math.sin(b) * 0.9 + 0.5, Math.sin(a) * Math.sin(b) * 0.9 + 0.5),
        r = R * (1 + 0.2 * Math.min(0.4, h)) * (v > 0.95 ? 0.85 : 1);
      return [
        Math.cos(a) * Math.sin(b) * r,
        Math.max(-0.05, Math.cos(b) * r * squat + 0.05),
        Math.sin(a) * Math.sin(b) * r,
        0,
        h * 2.5,
      ];
    });
  },
  table: (g, rnd) => {
    const R = 0.75 + 0.2 * rnd(),
      p1 = rnd() * TAU,
      lean = 0.1 * (rnd() - 0.5);
    g.tube(
      [
        { p: [0, -0.05, 0], r: 0.13 },
        { p: [lean, 0.2, 0], r: 0.07 },
        { p: [lean * 2, 0.36, 0], r: 0.11 },
      ],
      8,
    );
    for (const [dy, top] of [
      [0.04, 1],
      [-0.02, 0],
    ])
      g.grid(g.plain ? 12 : 48, g.plain ? 1 : 8, (u, v) => {
        const a = (top ? u : -u) * TAU,
          r = R * v * (1 + 0.14 * Math.sin(3 * a + p1) + 0.07 * Math.sin(11 * a));
        return [
          lean * 2 + Math.cos(a) * r,
          0.38 + dy * (1.2 - v) + 0.12 * v * v + 0.015 * Math.sin(r * 40) * top + 0.02 * Math.sin(a * 17) * v,
          Math.sin(a) * r,
          0,
          v,
        ];
      });
    for (let k = 0; k < (g.plain ? 0 : 90); k++) {
      const a = rnd() * TAU,
        r = Math.sqrt(rnd()) * R * 0.9,
        v = r / R,
        y = 0.38 + 0.04 * (1.2 - v) + 0.12 * v * v,
        x = lean * 2 + Math.cos(a) * r,
        z = Math.sin(a) * r;
      g.tube(
        [
          { p: [x, y - 0.01, z], r: 0.022 },
          { p: [x + 0.02 * Math.cos(a), y + 0.05 + 0.04 * rnd(), z + 0.02 * Math.sin(a)], r: 0.012, along: 1 },
        ],
        5,
      );
    }
  },
  crust: (g, rnd) => {
    const p = [rnd() * TAU, rnd() * TAU];
    g.grid(28, 7, (u, v) => {
      const a = u * TAU,
        r = v * 0.5 * (1 + 0.3 * Math.sin(3 * a + p[0]) + 0.2 * Math.sin(5 * a + p[1]));
      return [
        Math.cos(a) * r,
        0.07 * (1 - v * v) * (1 + 0.5 * Math.sin(r * 31 + a * 4)) - 0.04 * v * v * v,
        Math.sin(a) * r,
        0,
        v,
      ];
    });
  },
  fan: (g, rnd) => {
    const grow = (x: number, y: number, a: number, len: number, r: number, depth: number): void => {
      const b = a + (rnd() - 0.5) * 0.35,
        mx = x + Math.sin(a) * len * 0.5,
        my = y + Math.cos(a) * len * 0.5,
        ex = mx + Math.sin(b) * len * 0.5,
        ey = my + Math.cos(b) * len * 0.5,
        f = (h: number) => 0.16 * Math.max(0, h) ** 2;
      g.tube(
        [
          [x, y, r],
          [mx, my, r * 0.85],
          [ex, ey, r * 0.7],
        ].map(([px, py, pr]) => ({
          p: [px, py, 0.02 * Math.sin(px * 17 + py * 11)],
          r: pr,
          flex: f(py),
          along: Math.min(1, py),
        })),
        3,
      );
      if (depth > 0)
        for (const s of [-1, 1])
          grow(ex, ey, b * 0.8 + s * (0.34 + 0.25 * rnd()), len * (0.72 + 0.12 * rnd()), r * 0.68, depth - 1);
    };
    grow(0, -0.03, 0, 0.32, g.plain ? 0.04 : 0.028, g.plain ? 3 : 5);
  },
  kelp: (g, rnd) => {
    const H = 3.6 + 2.4 * rnd(),
      at = (s: number): Vec3 => [0.12 * Math.sin(s * 5 + 1), s * H - 0.05, 0.12 * Math.cos(s * 4)];
    g.tube(
      Array.from({ length: 24 }, (_, i) => {
        const s = i / 23;
        return { p: at(s), r: 0.035 - 0.02 * s, flex: s * s * 2.2, along: s };
      }),
      5,
    );
    for (let k = 1; k < 20; k += g.plain ? 2 : 1) {
      const s = k / 20,
        a = k * 2.4 + rnd(),
        len = 0.55 + 0.45 * rnd(),
        o = at(s);
      g.grid(g.plain ? 1 : 2, g.plain ? 2 : 6, (u, v) => {
        const w = (g.plain ? 0.22 : 0.14) * Math.sin(Math.PI * Math.min(1, v * 0.92 + 0.04)) * (u - 0.5) * 2,
          r = v * len;
        return [
          o[0] + Math.cos(a) * r - Math.sin(a) * w,
          o[1] + r * 0.45 - v * v * 0.25 + 0.015 * Math.sin(v * 25 + u * 9),
          o[2] + Math.sin(a) * r + Math.cos(a) * w,
          s * s * 2.2 + v * 0.3,
          s + v * 0.25,
        ];
      });
    }
  },
  anemone: (g, rnd) => {
    g.tube(
      [
        { p: [0, -0.04, 0], r: 0.14 },
        { p: [0, 0.05, 0], r: 0.12 },
        { p: [0, 0.1, 0], r: 0.15 },
      ],
      10,
    );
    for (let k = 0; k < 55; k++) {
      const a = k * 2.399963,
        r = 0.14 * Math.sqrt((k + 0.5) / 55),
        x = Math.cos(a) * r,
        z = Math.sin(a) * r,
        len = 0.16 + 0.14 * rnd(),
        out = r * 2.2;
      g.tube(
        Array.from({ length: 6 }, (_, i) => {
          const s = i / 5;
          return {
            p: [
              x + Math.cos(a) * out * s * s * len * 2,
              0.09 + len * s * (1 - 0.25 * out * s),
              z + Math.sin(a) * out * s * s * len * 2,
            ],
            r: 0.012 * (1 - 0.5 * s),
            flex: 0.14 * s * s,
            along: s,
          };
        }),
        4,
      );
    }
  },
  rubble: (g, rnd) => {
    const q = [rnd() * 9, rnd() * 9];
    g.grid(10, 7, (u, v) => {
      const a = u * TAU,
        b = v * Math.PI,
        r = 0.16 * (1 + 0.35 * Math.sin(a * 3 + q[0]) * Math.sin(b * 4 + q[1]));
      return [Math.cos(a) * Math.sin(b) * r, Math.cos(b) * r * 0.55 + 0.035, Math.sin(a) * Math.sin(b) * r * 0.8];
    });
  },
  // a jellyfish: bell at the top, tentacles hanging; along runs down them so they trail behind the bell
  jelly: (g, rnd) => {
    g.grid(20, 8, (u, v) => {
      const a = u * TAU,
        b = v * 1.75;
      return [Math.cos(a) * Math.sin(b) * 0.22, Math.cos(b) * 0.17, Math.sin(a) * Math.sin(b) * 0.22, 0, v * 0.2];
    });
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU,
        r = 0.19;
      g.tube(
        Array.from({ length: 12 }, (_, i) => {
          const s = i / 11;
          return {
            p: [Math.cos(a) * r * (1 - 0.4 * s), -0.03 - s * (0.5 + 0.3 * rnd()), Math.sin(a) * r * (1 - 0.4 * s)],
            r: 0.006 * (1 - 0.6 * s),
            flex: 0.5 * s * s,
            along: 0.3 + s,
          };
        }),
        3,
      );
    }
  },
};
export function coral(kind: string, seed = 1, plain = false): ShapeGeometry {
  const g = new Geo(plain);
  MAKE[kind](g, random(seed * 131 + kind.length));
  return g.done();
}

/** A fish one metre long, nose at +x... along runs 0 (nose) to 1 (tail tip), flex marks the fins that flutter. */
export function fishShape(deep = 0.3, wide = 0.14, detail = 1): ShapeGeometry {
  const g = new Geo(),
    prof = (s: number) =>
      s < 0.82 ? Math.sin(Math.PI * Math.min(1, s / 0.9) ** 0.62) * 0.93 + 0.07 : 0.3 - (s - 0.82) * 0.9;
  g.grid(Math.round(16 * detail), Math.round(18 * detail), (u, v) => {
    const a = u * TAU,
      s = v * 0.9,
      r = Math.max(0.02, prof(s));
    return [0.5 - s, (Math.sin(a) * r * deep) / 2, (Math.cos(a) * r * wide) / 2, 0, s];
  });
  const fin = (f: Sheet, nu = 4, nv = 3) => g.grid(nu, nv, f);
  fin(
    (u, v) => {
      const h = (u - 0.5) * 2,
        x = -0.36 - v * (0.14 - 0.06 * (1 - Math.abs(h)));
      return [x, h * (0.04 + v * deep * 0.52), 0, v * 0.3, 0.5 - x];
    },
    8,
    3,
  ); // tail
  fin((u, v) => [
    0.14 - u * 0.4 - v * 0.08,
    deep * 0.45 + v * deep * 0.28 * Math.sin(Math.PI * (u * 0.85 + 0.1)),
    0,
    v * 0.4,
    0.36 + u * 0.4,
  ]); // back
  fin((u, v) => [
    -0.05 - u * 0.22 - v * 0.07,
    -deep * 0.42 - v * deep * 0.2 * (1 - u * 0.6),
    0,
    v * 0.4,
    0.55 + u * 0.22,
  ]);
  for (const side of [-1, 1])
    fin(
      (u, v) => [
        0.18 - v * 0.14 - u * 0.04,
        -deep * 0.12 - v * 0.05 + (u - 0.5) * 0.08 * v,
        side * (wide * 0.45 + v * 0.09),
        v * 1.4,
        0.32 + v * 0.1,
      ],
      3,
      3,
    );
  return g.done();
}
