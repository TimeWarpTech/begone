// What grows on the reef and where, from the place alone: the same coral stands there every time. Pure module.
import type { PlantKind, Reef, Site, Vec3 } from './types.ts';

const PIGMENTS = [
  [0.36, 0.2, 0.07],
  [0.55, 0.3, 0.1],
  [0.12, 0.26, 0.09],
  [0.4, 0.12, 0.28],
  [0.1, 0.18, 0.4],
  [0.55, 0.45, 0.14],
  [0.45, 0.08, 0.05],
];
/** wide: big enough to be seen from far away, in a plain shape. far: where the others end, m. */
export const KINDS: Record<PlantKind, { wide: boolean; far: number }> = {
  branch: { wide: true, far: 0 },
  brain: { wide: true, far: 0 },
  table: { wide: true, far: 0 },
  crust: { wide: false, far: 24 },
  fan: { wide: true, far: 0 },
  kelp: { wide: true, far: 0 },
  anemone: { wide: false, far: 24 },
  rubble: { wide: false, far: 22 },
};
/** Shapes of each kind. */
export const VARIANTS = 3;
/** One thing that grows: its matrix, and its colour with how much sky it sees (whole part, of 15) and its health. */
export type Growth = { m: number[]; d: number[] };

/** Which thing grows at a site, if any. */
function choose(reef: Reef, s: Site): [PlantKind, number] | null {
  const { r, r2, ny, sand } = s,
    patch = reef.noise(s.x * 0.13, 0, s.z * 0.13);
  // corals with algae in them and kelp need light: deeper there are only fans and crusts, few and far between
  if (s.y < -60)
    return r > 0.12 || sand > 0.6 ? null : ny > 0.25 && r < 0.04 ? ['fan', 0.4 + 0.8 * r2] : ['crust', 0.3 + 0.6 * r2];
  if (sand > 0.6) {
    if (patch > 0.35 && r < 0.28) return ['kelp', 0.7 + 0.6 * r2];
    return r < 0.035 ? ['rubble', 0.3 + r2] : r < 0.037 ? ['brain', 0.6 + 0.5 * r2] : null;
  }
  if (s.sky < 0.12) return r < 0.12 ? ['crust', 0.35 + 0.4 * r2] : null;
  if (ny > 0.7)
    return r < 0.2
      ? ['branch', 0.45 + 0.9 * r2 * r2]
      : r < 0.29
        ? ['brain', 0.4 + 1.1 * r2 * r2]
        : r < 0.34 && s.y < -3
          ? ['table', 0.5 + 0.8 * r2]
          : r < 0.38
            ? ['anemone', 0.6 + 0.8 * r2]
            : r < 0.55
              ? ['crust', 0.35 + 0.5 * r2]
              : r < 0.6
                ? ['rubble', 0.3 + 0.6 * r2]
                : null;
  if (ny > 0.25)
    return r < 0.14
      ? ['fan', 0.45 + 0.8 * r2]
      : r < 0.34
        ? ['branch', 0.3 + 0.7 * r2]
        : r < 0.6
          ? ['crust', 0.35 + 0.5 * r2]
          : null;
  return r < 0.09 ? ['fan', 0.4 + 0.6 * r2] : r < 0.4 ? ['crust', 0.35 + 0.5 * r2] : null;
}
const unit = (a: Vec3): Vec3 => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function placement(kind: PlantKind, s: Site, size: number): number[] {
  const lean = kind === 'crust' || kind === 'rubble' ? 0 : kind === 'kelp' ? 1 : kind === 'fan' ? 0.55 : 0.4;
  const y = unit([s.nx * (1 - lean), s.ny * (1 - lean) + lean, s.nz * (1 - lean)]),
    x = unit(cross(y, Math.abs(y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1])),
    z = cross(x, y);
  const a = s.r2 * 43,
    c = Math.cos(a) * size,
    d = Math.sin(a) * size,
    sink = (kind === 'table' || kind === 'branch' ? 0.07 : kind === 'crust' ? 0.08 : 0.04) * size;
  return [
    x[0] * c + z[0] * d,
    x[1] * c + z[1] * d,
    x[2] * c + z[2] * d,
    0,
    y[0] * size,
    y[1] * size,
    y[2] * size,
    0,
    z[0] * c - x[0] * d,
    z[1] * c - x[1] * d,
    z[2] * c - x[2] * d,
    0,
    s.x - s.nx * sink,
    s.y - s.ny * sink,
    s.z - s.nz * sink,
    1,
  ];
}

/** Largest size of a plant whose foot is at the height y: nothing grows out of the water, whose level is 0. */
export const roomFor = (kind: PlantKind, y: number) => (-y - 0.6) / (kind === 'kelp' ? 6.2 : 1.2);
/** Everything that grows at these sites, by kind and shape ('kelp0', 'kelp1', ...). */
export function grow(reef: Reef, places: Site[]): Record<string, Growth[]> {
  const grown: Record<string, Growth[]> = {};
  for (const s of places) {
    const c = choose(reef, s);
    if (!c) continue;
    const kind = c[0],
      size = Math.min(c[1], roomFor(kind, s.y)),
      v = Math.floor(s.r * 997) % VARIANTS;
    if (size < 0.15) continue;
    const pig =
      PIGMENTS[
        Math.floor((reef.noise(s.x * 0.45, s.y * 0.45, s.z * 0.45) * 1.6 + 1.6 + s.r2 * 0.9) * 2.3) % PIGMENTS.length
      ];
    const tint =
      kind === 'kelp'
        ? [0.16, 0.2, 0.04]
        : kind === 'rubble'
          ? [0.3, 0.26, 0.2]
          : kind === 'anemone'
            ? s.r2 < 0.5
              ? [0.5, 0.18, 0.22]
              : [0.2, 0.4, 0.2]
            : pig;
    const health =
      kind === 'kelp' || kind === 'rubble' || kind === 'anemone'
        ? 0
        : Math.max(0.001, Math.min(1, reef.noise(s.x * 0.08, 2, s.z * 0.08) + s.r2 * 0.2));
    grown[kind + v] ??= [];
    grown[kind + v].push({ m: placement(kind, s, size), d: [...tint, Math.round(s.sky * 15) + health * 0.99] });
  }
  return grown;
}
