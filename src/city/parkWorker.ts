// Works out, in a worker, where single cars can stand: along the streets and in the car parks of the map.
import { EXT, Z } from '#world/tile.ts';
import { addTo, metresPerUnit } from './geometry.ts';
import type { Pair, ParkPlace, ParkReply, ParkRequest } from './types.ts';

type Tags = Record<string, string | undefined>;
type Element = { type: string; geometry?: { type: string; coordinates: Pair[] }; tags?: Tags };
type Kind = 'space' | 'park' | 'street';

// How much of each direction a car on a diagonal place takes: cos 45°, rounded to four places.
const DIAGONAL = 7071 / 10_000;
const N = 2 ** Z,
  WORLD = N * EXT,
  FULL = 0.78,
  CELL = 128,
  KEY = 2e6,
  at = (x: number, y: number) => Math.floor(x / CELL) * KEY + Math.floor(y / CELL),
  rnd = (a: number, b: number) => {
    const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
const HALF: Record<string, number> = {
    motorway: 6,
    trunk: 5.5,
    primary: 5.5,
    secondary: 5,
    tertiary: 4.25,
    service: 1.8,
  },
  YES = /^(yes|lane|street_side|on_kerb|half_on_kerb|shoulder|parallel|diagonal|perpendicular)$/;
const map = ([lon, lat]: Pair): Pair => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lon / 360 + 0.5) * WORLD, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD];
};
const has = (r: Pair[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0])
      hit = !hit;
  return hit;
};

/** Turns the answer of the map into places for single cars: [x, y, way it looks]. `left` says if this country drives on the left. */
function places(list: Element[], tx: number, ty: number, left: boolean) {
  const unit = metresPerUnit(ty),
    out: ParkPlace[] = [],
    grid = new Map<number, ParkPlace[]>();
  let lot = false;
  const put = (x: number, y: number, dx: number, dy: number, gap: number) => {
    if (Math.floor(x / EXT) !== tx || Math.floor(y / EXT) !== ty) return;
    const c = at(x, y),
      a = Math.round(x),
      b = Math.round(y);
    if (rnd(a, b) > FULL) return;
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (const o of grid.get(c + i * KEY + j) ?? []) if (Math.hypot(o.x - x, o.y - y) * unit < gap) return;
    const q = rnd(b, a),
      k = [0, 0, 0, 1, 1, 1, 2, 2, 3][(q * 9) | 0],
      s = { x, y, dx, dy, k, tone: rnd(a + 7, b + 3), lot };
    out.push(s);
    addTo(grid, c, s);
  };
  const area = (r: Pair[], orient: string | undefined, one: boolean) => {
    let ax = 1,
      ay = 0,
      long = 0;
    for (let i = 1; i < r.length; i++) {
      const l = Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
      if (l > long) {
        long = l;
        ax = (r[i][0] - r[i - 1][0]) / l;
        ay = (r[i][1] - r[i - 1][1]) / l;
      }
    }
    let u0 = 1e12,
      u1 = -1e12,
      v0 = 1e12,
      v1 = -1e12;
    for (const [x, y] of r) {
      const u = x * ax + y * ay,
        v = -x * ay + y * ax;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const L = (u1 - u0) * unit,
      H = (v1 - v0) * unit,
      spot = (u: number, v: number): Pair => [
        (u0 + u / unit) * ax - (v0 + v / unit) * ay,
        (u0 + u / unit) * ay + (v0 + v / unit) * ax,
      ];
    if (L > 900 || H > 900) return;
    if (one && L * H < 32) {
      const [x, y] = spot(L / 2, H / 2),
        s = rnd(x, y) < 0.5 ? 1 : -1;
      if (L > 3.8 && H > 1.6) put(x, y, ax * s, ay * s, 2.1);
      return;
    }
    const along = H < 3.6 || (orient === 'parallel' && H < 6),
      thin = H < 9,
      pitch = along ? 5.9 : 2.6,
      n = Math.floor((L - 0.6) / pitch),
      from = (L - n * pitch) / 2,
      rows: number[] = [];
    if (H < 1.5) return;
    lot = !thin;
    if (thin) rows.push(H / 2);
    else for (let v = 0; v < H; v += 16.2) rows.push(v + 2.7, v + 13.7);
    for (const v of rows)
      for (let i = 0; i < n; i++) {
        const u = from + (i + 0.5) * pitch,
          [x, y] = spot(u, v),
          s = rnd(x + 5, y) < (along ? 0.95 : 0.6) ? 1 : -1,
          a = along ? 2.3 : 0.9,
          b = along ? 0.3 : thin ? 0.8 : 2.3;
        if (
          ![
            [a, b],
            [-a, b],
            [a, -b],
            [-a, -b],
          ].every(([p, q]) => has(r, ...spot(u + p, v + q)))
        )
          continue;
        put(x, y, (along ? ax : -ay) * s, (along ? ay : ax) * s, 2.3);
      }
  };
  const rings: Record<Kind, [Pair[], Tags][]> = { space: [], park: [], street: [] };
  for (const e of list) {
    const g = e.geometry,
      found = rings[e.type as Kind];
    if (g?.type === 'LineString' && found) found.push([g.coordinates.map(map), e.tags ?? {}]);
  }
  for (const [r] of rings.space) area(r, '', true);
  const single = out.slice();
  for (const [r, t] of rings.park) {
    const [a, b] = r[0],
      [c, d] = r[r.length - 1];
    if (r.length < 4 || Math.hypot(a - c, b - d) > 1 || single.some((s) => has(r, s.x, s.y))) continue;
    area(r, t.o, false);
  }
  lot = false;
  for (const [p, t] of rings.street) {
    const h = (t.h ?? '').replace('_link', ''),
      half = HALF[h] ?? 3.25,
      run = [0];
    for (let i = 1; i < p.length; i++)
      run.push(run[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * unit);
    const len = run[run.length - 1];
    for (const [k, z] of [
      ['r', 1],
      ['l', -1],
    ] as const) {
      const v = [t[k], t.b, t[`${k}l`], t.bl].find(Boolean);
      if (!YES.test(v ?? '')) continue;
      const o = [t[`${k}o`], t.bo, v].find((q) => /^(parallel|diagonal|perpendicular)$/.test(q ?? '')) ?? 'parallel',
        step = o === 'parallel' ? 6 : o === 'diagonal' ? 3.5 : 2.6,
        off = (half + (o === 'parallel' ? 1.05 : o === 'diagonal' ? 2.4 : 2.55)) / unit;
      let i = 1;
      for (let s = 7; s < len - 7; s += step) {
        while (run[i] < s) i++;
        const f = (s - run[i - 1]) / (run[i] - run[i - 1] || 1),
          l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) || 1,
          dx = (p[i][0] - p[i - 1][0]) / l,
          dy = (p[i][1] - p[i - 1][1]) / l,
          x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f - dy * off * z,
          y = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f + dx * off * z,
          w = z * (left ? -1 : 1),
          b = rnd(x, y + 9) < 0.7 ? z : -z;
        if (o === 'parallel') put(x, y, dx * w, dy * w, 3.4);
        else if (o === 'diagonal') put(x, y, (dx - dy * z) * DIAGONAL, (dy + dx * z) * DIAGONAL, 2.3);
        else put(x, y, -dy * b, dx * b, 2.3);
      }
    }
  }
  return out;
}
self.onmessage = ({ data: q }: MessageEvent<ParkRequest & { id: number }>) => {
  try {
    const answer: ParkReply = { spots: places(JSON.parse(q.text).elements, q.x, q.y, q.left) };
    postMessage({ id: q.id, ...answer });
  } catch (e) {
    postMessage({ id: q.id, error: String((e as Error).message) });
  }
};
