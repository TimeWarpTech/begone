// The reef as a solid: a signed distance (positive in the water, negative in rock) made of the sea floor and of structures
// placed by the seed and the coordinates alone: mounds, shelves with overhangs, walls, arches, caves. Meshed by surface nets. Pure module.
import type { ChunkGeometry, FloorHeight, Reef, Site, SkirtedGeometry, Structure, Vec3 } from './types.ts';

export const CHUNK = 16,
  CELL = 14;

const hash = (x: number, y: number, z: number, s: number) => {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const fade = (t: number) => t * t * (3 - 2 * t),
  lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function noise(x: number, y: number, z: number, s: number): number {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z),
    u = fade(x - i),
    v = fade(y - j),
    w = fade(z - k);
  return (
    lerp(
      lerp(lerp(hash(i, j, k, s), hash(i + 1, j, k, s), u), lerp(hash(i, j + 1, k, s), hash(i + 1, j + 1, k, s), u), v),
      lerp(
        lerp(hash(i, j, k + 1, s), hash(i + 1, j, k + 1, s), u),
        lerp(hash(i, j + 1, k + 1, s), hash(i + 1, j + 1, k + 1, s), u),
        v,
      ),
      w,
    ) *
      2 -
    1
  );
}
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
  const k = Math.hypot(x / rx, y / ry, z / rz);
  return (k - 1) * Math.min(rx, ry, rz);
};
const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) => {
  const a = Math.abs(x) - hx + r,
    b = Math.abs(y) - hy + r,
    c = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};

/** depth: usual depth of the sand, m. origin: where the local frame is in the planet's own metres, so the reef stays with the place. */
type ReefOptions = { depth?: number; origin?: number[]; floor?: FloorHeight | null };
export function makeReef(seed = 1, { depth = 11, origin = [0, 0], floor = null }: ReefOptions = {}): Reef {
  const [ox, oz] = origin;
  const sandY = (x: number, z: number) => {
    const y = floor ? floor(x, z) : -depth,
      calm = floor ? Math.max(0, Math.min(1, (-y - 0.6) / 5)) : 1; // no dunes that would stand out of shallow water
    return (
      y +
      calm *
        (1.3 * noise((x + ox) / 23, 0, (z + oz) / 23, seed) +
          0.45 * noise((x + ox) / 7, 3, (z + oz) / 7, seed) +
          0.07 *
            Math.sin((x + ox) * 3.1 + 2.5 * noise((x + ox) / 3, 5, (z + oz) / 3, seed)) *
            (0.6 + 0.4 * noise((x + ox) / 11, 9, (z + oz) / 11, seed)))
    );
  };
  const cells = new Map<number, Structure | null>();
  const structure = (i: number, j: number): Structure | null => {
    const key = i * 1e6 + j;
    let s = cells.get(key);
    if (s !== undefined) return s;
    const r = (n: number) => hash(i, n, j, seed + 71),
      pick = r(1);
    s =
      pick < 0.14
        ? null
        : {
            kind: pick < 0.44 ? 'mound' : pick < 0.64 ? 'shelf' : pick < 0.76 ? 'arch' : pick < 0.9 ? 'cave' : 'wall',
            x: (i + 0.25 + 0.5 * r(2)) * CELL - ox,
            z: (j + 0.25 + 0.5 * r(3)) * CELL - oz,
            size: 0.7 + 0.6 * r(4),
            turn: r(5) * Math.PI,
            y: 0,
            cos: 0,
            sin: 0,
          };
    if (s) {
      s.y = sandY(s.x, s.z);
      if (floor && s.y > -3.5) s = null;
    }
    if (s) {
      s.cos = Math.cos(s.turn);
      s.sin = Math.sin(s.turn);
    }
    cells.set(key, s);
    return s;
  };
  const shape = (s: Structure, x: number, y: number, z: number) => {
    const dx = x - s.x,
      dz = z - s.z,
      a = dx * s.cos + dz * s.sin,
      b = dz * s.cos - dx * s.sin,
      h = y - s.y,
      k = s.size,
      top = Math.min(1, ((floor ? -s.y : depth) - 2.5) / 7);
    if (s.kind === 'mound')
      return smin(
        ellipsoid(a, h - 0.6 * k, b, 3.2 * k, 2.6 * k * top, 2.6 * k),
        ellipsoid(a - 1.8 * k, h - 2.2 * k * top, b, 2 * k, 1.5 * k, 1.8 * k),
        0.8,
      );
    // a stem with a wide plate on it: ledges to hide under
    if (s.kind === 'shelf')
      return smin(
        ellipsoid(a, h - 1.2 * k, b, 1.5 * k, 2.6 * k * top, 1.4 * k),
        ellipsoid(a + 0.4, h - 3.2 * k * top, b, 3.8 * k, 0.8 * k, 3.1 * k),
        0.7,
      );
    if (s.kind === 'arch') {
      const q = Math.hypot(a, h) - 3.1 * k * top;
      return Math.hypot(q, b * 0.8) - 1.05 * k;
    }
    if (s.kind === 'cave')
      return smax(
        ellipsoid(a, h - 0.5, b, 5 * k, 4.6 * k * top, 4.2 * k),
        -Math.min(
          ellipsoid(a, h - 0.9, b, 2.8 * k, 1.9 * k * top, 2.4 * k),
          ellipsoid(a - 3 * k, h - 0.8, b, 2.8 * k, 1.25 * top + 0.25, 1.3),
        ),
        0.5,
      );
    return box(a, h - 2 * k * top, b + 0.7 * noise(a / 3, h / 2, 0, seed), 5.5 * k, 3 * k * top, 1.1, 0.7);
  };
  const lists = new Map<number, Structure[]>();
  /** The structures round a square of 4 m, a few too many. */
  const about = (x: number, z: number) => {
    const u = Math.floor(x / 4),
      w = Math.floor(z / 4),
      key = u * 1e6 + w;
    let l = lists.get(key);
    if (!l) {
      l = [];
      const i = Math.floor((u * 4 + 2 + ox) / CELL),
        j = Math.floor((w * 4 + 2 + oz) / CELL);
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++) {
          const s = structure(i + a, j + b);
          if (s && Math.abs(u * 4 + 2 - s.x) < 16 && Math.abs(w * 4 + 2 - s.z) < 16) l.push(s);
        }
      lists.set(key, l);
    }
    return l;
  };
  const column = (x: number, z: number) => {
    const sand = sandY(x, z),
      by = about(x, z).filter((s) => Math.abs(x - s.x) < 10 && Math.abs(z - s.z) < 10);
    return (y: number) => {
      let rock = 1e9;
      for (const s of by) rock = smin(rock, shape(s, x, y, z), 1);
      if (rock < 2)
        rock +=
          0.42 * noise((x + ox) * 0.9, y * 1.3, (z + oz) * 0.9, seed + 5) +
          0.17 * noise((x + ox) * 2.6, y * 2.6, (z + oz) * 2.6, seed + 6);
      return smin(y - sand, rock, 0.6);
    };
  };
  const sdf = (x: number, y: number, z: number) => column(x, z)(y);
  const rough = (x: number, y: number, z: number) => {
    let d = 1e9;
    for (const s of about(x, z)) d = smin(d, shape(s, x, y, z), 1);
    return Math.min(d, y - (floor ? floor(x, z) : -depth) + 1);
  };
  return {
    seed,
    depth,
    origin,
    floor,
    sandY,
    sdf,
    column,
    bare: (x: number, z: number) => !about(x, z).length,
    rough,
    structure,
    top: -1.2,
    noise: (x: number, y: number, z: number) => noise(x + ox, y, z + oz, seed + 9),
  };
}

export function normalAt(reef: Pick<Reef, 'sdf'>, x: number, y: number, z: number, e = 0.15): Vec3 {
  const n = [
      reef.sdf(x + e, y, z) - reef.sdf(x - e, y, z),
      reef.sdf(x, y + e, z) - reef.sdf(x, y - e, z),
      reef.sdf(x, y, z + e) - reef.sdf(x, y, z - e),
    ],
    l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
const DIRS: Vec3[] = [
  [0, 1, 0],
  [0.7, 0.7, 0],
  [-0.7, 0.7, 0],
  [0, 0.7, 0.7],
  [0, 0.7, -0.7],
  [0.5, 0.85, 0.2],
];
/** Part of the light of the sky that gets to a place with normal n: rays upward through the distance field. 0 in a closed cave. */
export function skyVisibility(
  reef: Pick<Reef, 'sdf' | 'top'>,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
): number {
  let sum = 0,
    weight = 0;
  for (const [dx, dy, dz] of DIRS) {
    const w = Math.max(0.12, dx * nx + dy * ny + dz * nz);
    let t = 0.3,
      v = 1;
    const px = x + nx * 0.25,
      py = y + ny * 0.25,
      pz = z + nz * 0.25;
    for (let i = 0; i < 16 && py + dy * t < reef.top; i++) {
      const d = reef.sdf(px + dx * t, py + dy * t, pz + dz * t);
      v = Math.min(v, Math.max(0, d / (0.35 * t)));
      if (v <= 0.02) {
        v = 0;
        break;
      }
      if (d > 4) break; // out in the open
      t += Math.max(0.35, d);
    }
    sum += w * v;
    weight += w;
  }
  return sum / weight;
}

/**
 * Surface nets of one chunk. step: size of a cell, m (the level of detail). size: of the chunk, m, whole cells of it. top: nothing is made higher up.
 * Returns positions, normals, colors (rgb, sky visibility), indices.
 */
export function meshChunk(reef: Reef, cx: number, cz: number, step = 0.4, size = CHUNK, top = -1): ChunkGeometry {
  const n = Math.round(size / step),
    x0 = cx * size,
    z0 = cz * size;
  // over a real bed each chunk reaches from a little under its lowest sand to what grows over its highest
  let lo = -reef.depth,
    hi = -reef.depth;
  if (reef.floor) {
    lo = 0;
    hi = -1e9;
    for (let i = -1; i <= 9; i++)
      for (let k = -1; k <= 9; k++) {
        const y = reef.sandY(x0 + (i * size) / 8, z0 + (k * size) / 8);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
  }
  const y0 = lo - 2.4,
    ny = Math.ceil(((reef.floor ? Math.min(top, hi + 8) : top) - y0) / step);
  const nx = n + 3,
    nz = n + 3,
    D = new Float32Array(nx * (ny + 1) * nz),
    at = (i: number, j: number, k: number) => (k * (ny + 1) + j) * nx + i; // one cell of margin so that chunks meet
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const down = reef.column(x0 + (i - 1) * step, z0 + (k - 1) * step);
      for (let j = 0; j <= ny; ) {
        const d = down(y0 + j * step);
        // far from any surface the next cells are on the same side of it
        for (let far = 1 + Math.floor((Math.abs(d) * 0.4) / step); far > 0 && j <= ny; far--) D[at(i, j++, k)] = d;
      }
    }
  const index = new Int32Array(D.length).fill(-1),
    P: number[] = [],
    I: number[] = [];
  const C = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ],
    E = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ],
    v = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx - 1; i++) {
        let m = 0;
        for (let c = 0; c < 8; c++) {
          v[c] = D[at(i + C[c][0], j + C[c][1], k + C[c][2])];
          if (v[c] < 0) m |= 1 << c;
        }
        if (m === 0 || m === 255) continue;
        let x = 0,
          y = 0,
          z = 0,
          q = 0;
        for (const [a, b] of E)
          if (v[a] < 0 !== v[b] < 0) {
            const t = v[a] / (v[a] - v[b]);
            x += C[a][0] + (C[b][0] - C[a][0]) * t;
            y += C[a][1] + (C[b][1] - C[a][1]) * t;
            z += C[a][2] + (C[b][2] - C[a][2]) * t;
            q++;
          }
        index[at(i, j, k)] = P.length / 3;
        P.push(x0 + (i - 1 + x / q) * step, y0 + (j + y / q) * step, z0 + (k - 1 + z / q) * step);
      }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) I.push(a, b, c, a, c, d);
    else I.push(a, c, b, a, d, c);
  };
  for (let k = 1; k <= n; k++)
    for (let j = 1; j < ny; j++)
      for (let i = 1; i <= n; i++) {
        const s = D[at(i, j, k)] < 0;
        if (s !== D[at(i + 1, j, k)] < 0)
          quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)], s);
        if (s !== D[at(i, j + 1, k)] < 0)
          quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)], s);
        if (s !== D[at(i, j, k + 1)] < 0)
          quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)], s);
      }
  const positions = new Float32Array(P),
    normals = new Float32Array(P.length),
    colors = new Float32Array((P.length / 3) * 4);
  const used = new Uint8Array(P.length / 3);
  for (const i of I) used[i] = 1;
  for (let i = 0; i < used.length; i++) {
    if (!used[i]) continue;
    const x = P[i * 3],
      y = P[i * 3 + 1],
      z = P[i * 3 + 2],
      nn = normalAt(reef, x, y, z);
    normals.set(nn, i * 3);
    const above = y - reef.sandY(x, z),
      sand = Math.max(0, Math.min(1, (0.55 - above) * 2.5)) * Math.max(0, Math.min(1, (nn[1] - 0.55) * 4));
    // r: sand, g: growth of pink and green crusts on the rock, b: rubble
    colors.set(
      [
        sand,
        reef.noise(x * 0.55, y * 0.55, z * 0.55),
        Math.max(0, reef.noise(x * 0.3, 0, z * 0.3)),
        reef.bare(x, z) ? 1 : skyVisibility({ sdf: reef.rough, top: reef.top }, x, y, z, ...nn),
      ],
      i * 4,
    );
  }
  return { ...skirted(positions, normals, colors, I, step, x0, z0, size), step };
}

// A rim turned down into the rock along every open edge: neighbours of another level of detail leave no crack to see through.
function skirted(
  P: Float32Array,
  N: Float32Array,
  C: Float32Array,
  I: number[],
  step: number,
  x0: number,
  z0: number,
  size: number,
): SkirtedGeometry {
  const edges = new Map<number, [number, number]>(),
    n = P.length / 3;
  for (let t = 0; t < I.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = I[t + e],
        b = I[t + ((e + 1) % 3)],
        key = a < b ? a * n + b : b * n + a;
      if (edges.has(key)) edges.delete(key);
      else edges.set(key, [a, b]);
    }
  const p = Array.from(P),
    q = Array.from(N),
    c = Array.from(C),
    ind = Array.from(I),
    low = new Map<number, number>();
  const down = (i: number) => {
    let j = low.get(i);
    if (j === undefined) {
      j = p.length / 3;
      low.set(i, j); // a flap: out over the neighbour's edge and a little into the rock
      const out = (v: number, v0: number) => (v < v0 ? -1 : v > v0 + size - step ? 1 : 0),
        o = [out(P[i * 3], x0), 0, out(P[i * 3 + 2], z0)];
      for (let k = 0; k < 3; k++) {
        p.push(P[i * 3 + k] + o[k] * step * 0.75 - N[i * 3 + k] * step * 0.3);
        q.push(N[i * 3 + k]);
      }
      for (let k = 0; k < 4; k++) c.push(C[i * 4 + k]);
    }
    return j;
  };
  // the flap begins a finger under the edge, or the two would fight for the same pixels
  const under = new Map<number, number>(),
    inner = (i: number) => {
      let j = under.get(i);
      if (j === undefined) {
        j = p.length / 3;
        under.set(i, j);
        for (let k = 0; k < 3; k++) {
          p.push(P[i * 3 + k] - N[i * 3 + k] * 0.025);
          q.push(N[i * 3 + k]);
        }
        for (let k = 0; k < 4; k++) c.push(C[i * 4 + k]);
      }
      return j;
    };
  for (const [a, b] of edges.values()) {
    const x = down(a),
      y = down(b),
      u = inner(a),
      v = inner(b);
    ind.push(v, u, x, v, x, y);
  }
  return {
    positions: new Float32Array(p),
    normals: new Float32Array(q),
    colors: new Float32Array(c),
    indices: new Uint32Array(ind),
    surface: n,
  };
}

/** Places to grow on, taken from a chunk's mesh, the same for the same reef. */
type ChunkSurface = Pick<SkirtedGeometry, 'positions' | 'normals' | 'colors'> & { surface?: number };
export function sites(reef: Reef, mesh: ChunkSurface, cx: number, cz: number, spacing = 0.55, size = CHUNK): Site[] {
  const out: Site[] = [],
    taken = new Set<string>(),
    { positions: P, normals: N, colors: C } = mesh;
  for (let i = 0; i < (mesh.surface ?? P.length / 3); i++) {
    const x = P[i * 3],
      y = P[i * 3 + 1],
      z = P[i * 3 + 2];
    if (x < cx * size || x >= (cx + 1) * size || z < cz * size || z >= (cz + 1) * size) continue;
    const key = `${Math.floor(x / spacing)},${Math.floor(y / spacing)},${Math.floor(z / spacing)}`;
    if (taken.has(key)) continue;
    taken.add(key);
    out.push({
      x,
      y,
      z,
      nx: N[i * 3],
      ny: N[i * 3 + 1],
      nz: N[i * 3 + 2],
      sand: C[i * 4],
      sky: C[i * 4 + 3],
      r: hash(Math.round(x * 37), Math.round(y * 37), Math.round(z * 37), reef.seed),
      r2: hash(Math.round(z * 41), Math.round(x * 41), Math.round(y * 41), reef.seed + 3),
      bed: reef.sandY(x, z),
    });
  }
  return out;
}
