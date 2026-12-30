import { buildCity } from '#city/cityBuild.ts';
import { rng } from '#core/noise.ts';
import type { Triple } from '#core/types.ts';
import { bakeHorizon, forgetHeights } from './horizon.ts';
import { faceDir, forShader, GRID, makeTerrain, tidal } from './terrain.ts';
import type { CityResult, PropKind, TileAddress, TileAnswer, TileData, TileRequest, TileWorld } from './types.ts';

const worlds = new Map<string, TileWorld>();
const worldOf = (name: string) => {
  const w = worlds.get(name);
  if (!w) throw new Error(`Unknown world: ${name}`);
  return w;
};
const answer = (message: TileAnswer, transfer: ArrayBuffer[]) => postMessage(message, { transfer });
self.onmessage = ({ data: m }: MessageEvent<TileRequest>) => {
  if ('tileFor' in m) {
    const e = worlds.get('Earth'),
      s = e?.tiles;
    if (e && s) {
      forgetHeights(e.t);
      if (m.data) {
        if (m.flat) m.data.flat = m.flat;
        s.set(m.key, m.data);
      } else s.delete(m.key);
    }
    return;
  }
  if ('def' in m) {
    if (m.def.dem === 'earth' && m.data) m.data.tiles = new Map();
    worlds.set(m.def.name, { def: m.def, tiles: m.data?.tiles, t: makeTerrain(m.def, m.data) });
    return;
  }
  if ('demFor' in m) {
    const t = worldOf(m.demFor).t;
    t.setDem(m.dem);
    forgetHeights(t);
    return;
  }
  if (m.city) {
    let out: CityResult;
    try {
      out = buildCity(worldOf(m.body), m.city);
    } catch (e) {
      out = { error: e instanceof Error ? e.message : String(e), transfer: [] };
    }
    answer({ id: m.id, ...out }, out.transfer);
    return;
  }
  const out = build(worldOf(m.body), m);
  answer({ id: m.id, ...out }, out.transfer);
};

const V = GRID + 1,
  B = GRID + 3;
function build({ def, t }: TileWorld, { f, l, i, j }: TileAddress): TileData {
  t.usedDem();
  const S = 2 ** l,
    R = def.R,
    cell = (R * Math.PI) / 2 / S / GRID,
    wave = l >= t.maxLevel ? 5 : cell * 1.9;
  const at = (a: number, b: number) => faceDir(f, ((i + a / GRID) / S) * 2 - 1, ((j + b / GRID) / S) * 2 - 1);
  const c = at(GRID / 2, GRID / 2),
    hc = t.lim(t.height(c[0], c[1], c[2], wave)),
    C: Triple = [c[0] * (R + hc), c[1] * (R + hc), c[2] * (R + hc)];
  // Heights on a grid with a one-cell border, for seamless normals.
  const P = new Float64Array(B * B * 3),
    Hs = new Float64Array(B * B),
    D = new Array<Triple>(B * B);
  let hi = -1e9;
  for (let a = 0; a < B; a++)
    for (let b = 0; b < B; b++) {
      const d = at(a - 1, b - 1),
        h = t.height(d[0], d[1], d[2], wave),
        r = R + t.lim(h),
        k = a * B + b;
      D[k] = d;
      Hs[k] = h;
      P[k * 3] = d[0] * r - C[0];
      P[k * 3 + 1] = d[1] * r - C[1];
      P[k * 3 + 2] = d[2] * r - C[2];
      if (h > hi) hi = h;
    }
  const total = V * V + 4 * V,
    pos = new Float32Array(total * 3),
    nor = new Float32Array(total * 3),
    col = new Float32Array(total * 4),
    dp = new Float32Array(total * 3);
  const m = C.map((q) => q - Math.floor(q / 4096) * 4096);
  let rad = 0;
  for (let a = 0; a < V; a++)
    for (let b = 0; b < V; b++) {
      const k = (a + 1) * B + b + 1,
        o = a * V + b,
        u = (k + B) * 3,
        d = (k - B) * 3,
        r = (k + 1) * 3,
        e = (k - 1) * 3,
        q = D[k];
      const ax = P[u] - P[d],
        ay = P[u + 1] - P[d + 1],
        az = P[u + 2] - P[d + 2],
        bx = P[r] - P[e],
        by = P[r + 1] - P[e + 1],
        bz = P[r + 2] - P[e + 2];
      let nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx,
        s = 1 / Math.hypot(nx, ny, nz);
      if (nx * q[0] + ny * q[1] + nz * q[2] < 0) s = -s;
      nx *= s;
      ny *= s;
      nz *= s;
      nor[o * 3] = nx;
      nor[o * 3 + 1] = ny;
      nor[o * 3 + 2] = nz;
      for (let x = 0; x < 3; x++) {
        pos[o * 3 + x] = P[k * 3 + x];
        dp[o * 3 + x] = P[k * 3 + x] + m[x];
      }
      rad = Math.max(rad, Math.hypot(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]));
      const cc = t.color(Hs[k], 1 - (nx * q[0] + ny * q[1] + nz * q[2]), q[0], q[1], q[2]);
      col[o * 4] = cc[0];
      col[o * 4 + 1] = cc[1];
      col[o * 4 + 2] = cc[2];
      col[o * 4 + 3] = def.liquid ? forShader(Hs[k]) : Hs[k];
      if (def.dem === 'earth') {
        const q = tidal(Hs[k]);
        if (q >= 0) col[o * 4 + 1] = 2 + q;
      } // green says where a mud flat lies between low and high tide
    }
  // Skirts hide the small cracks between tiles of different detail.
  const drop = cell * 1.6 + cell * GRID * 0.012;
  for (let e = 0; e < 4; e++)
    for (let q = 0; q < V; q++) {
      const src = e === 0 ? q : e === 1 ? GRID * V + q : e === 2 ? q * V : q * V + GRID,
        o = V * V + e * V + q;
      for (let x = 0; x < 3; x++) {
        pos[o * 3 + x] = pos[src * 3 + x] - c[x] * drop;
        nor[o * 3 + x] = nor[src * 3 + x];
        dp[o * 3 + x] = dp[src * 3 + x];
      }
      for (let x = 0; x < 4; x++) col[o * 4 + x] = col[src * 4 + x];
      if (def.dem === 'earth') col[o * 4] += drop * 100; // red also says how deep the skirt is, so the shader can cut it above a tunnel
    }
  const { hz0, hz1 } = bakeHorizon(t, R, f, l, i, j, D, Hs); // how high the hills around stand, for their shadows
  const transfer: ArrayBuffer[] = [pos.buffer, nor.buffer, col.buffer, dp.buffer, hz0.buffer, hz1.buffer];
  if (l === t.propLevel) {
    const r = rng(f * 9973 + i * 7919 + j * 104729 + def.seed),
      solids: number[] = [],
      invented: number[] = [],
      grown: Partial<Record<PropKind, number[]>> = {};
    for (let k = 0; k < 900; k++) {
      const a = r(),
        b = r(),
        pick = r(),
        yaw = r() * 6.283,
        sz = r(),
        tall = r();
      const d = at(a * GRID, b * GRID),
        h = t.height(d[0], d[1], d[2]);
      if (def.liquid && forShader(h) < 1.5) continue;
      let acc = 0,
        kind: PropKind | null = null;
      for (const [n, p] of t.flora(d[0], d[1], d[2], h)) {
        acc += p;
        if (pick < acc) {
          kind = n;
          break;
        }
      }
      if (!kind) continue;
      const g = t.ground(d[0], d[1], d[2]),
        slope = g.n[0] * d[0] + g.n[1] * d[1] + g.n[2] * d[2];
      if (slope < (kind === 'rock' ? 0.7 : 0.84)) continue;
      const built = kind === 'house' || kind === 'tower',
        s =
          kind === 'rock'
            ? 0.3 + sz * sz * sz * 3
            : built
              ? kind === 'tower'
                ? 14 + sz * 16
                : 8 + sz * 9
              : 1 + sz * 1.3,
        sy =
          kind === 'tower' ? 25 + tall * tall * tall * 190 : kind === 'house' ? 5 + tall * 9 : s * (0.85 + tall * 0.4);
      // Basis: up = d, plus two tangents turned by yaw.
      let tx = d[1],
        ty = -d[0],
        tz = 0;
      if (Math.abs(d[2]) > 0.9) {
        tx = 0;
        ty = d[2];
        tz = -d[1];
      }
      const q = 1 / Math.hypot(tx, ty, tz);
      tx *= q;
      ty *= q;
      tz *= q;
      const ux = d[1] * tz - d[2] * ty,
        uy = d[2] * tx - d[0] * tz,
        uz = d[0] * ty - d[1] * tx,
        cs = Math.cos(yaw),
        sn = Math.sin(yaw);
      const xx = [tx * cs + ux * sn, ty * cs + uy * sn, tz * cs + uz * sn],
        zz = [ux * cs - tx * sn, uy * cs - ty * sn, uz * cs - tz * sn];
      const X = d[0] * g.r - C[0],
        Y = d[1] * g.r - C[1],
        Z = d[2] * g.r - C[2];
      const list = grown[kind] ?? [];
      grown[kind] = list;
      list.push(
        xx[0] * s,
        xx[1] * s,
        xx[2] * s,
        0,
        d[0] * sy,
        d[1] * sy,
        d[2] * sy,
        0,
        zz[0] * s,
        zz[1] * s,
        zz[2] * s,
        0,
        X,
        Y,
        Z,
        1,
      );
      (built ? invented : solids).push(X, Y, Z, s * (kind === 'rock' ? 1.2 : built ? 0.6 : 0.55));
    }
    const props: NonNullable<TileData['props']> = {};
    for (const [k, list] of Object.entries(grown) as [PropKind, number[]][]) {
      const a = new Float32Array(list);
      props[k] = a;
      transfer.push(a.buffer);
    }
    return {
      dem: t.usedDem(),
      maps: t.maps,
      pos,
      nor,
      col,
      dp,
      hz0,
      hz1,
      C,
      rad: rad + drop,
      hi,
      props,
      solids,
      invented,
      transfer,
    };
  }
  return { dem: t.usedDem(), maps: t.maps, pos, nor, col, dp, hz0, hz1, C, rad: rad + drop, hi, transfer };
}
