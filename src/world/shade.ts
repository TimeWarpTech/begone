// Sunlight: weaker far from the Sun, and hidden where a moon or a planet stands in front of it.
import { type ShaderMaterial, Vector3 } from '#core/babylon.ts';
import { turning } from '#core/clock.ts';
import { smooth } from '#core/math.ts';
import type { Triple } from '#core/types.ts';
import type { CelestialBody } from '#types/body.ts';
import { AU } from './orbits.ts';
import type { ShadedBody } from './types.ts';

const SUN = 695700000,
  dot = Vector3.Dot;
let worlds: ShadedBody[] = [];
export const shadeWorlds = (l: ShadedBody[]) => {
  worlds = l;
};
/** The colour of the star of these worlds against the Sun (air.js starColor). */
export const starRGB: Triple = [1, 1, 1];
export const setStar = (c: Triple) =>
  c.forEach((x, i) => {
    starRGB[i] = x;
  });
/** How bright daylight looks. Real sunlight falls with the square of the distance, 1,200 times weaker at Pluto, but eyes get used to most of that. */
export const daylight = (b: Pick<CelestialBody, 'pos' | 'still'>) => (b.still ? 1 : (AU / b.pos.length()) ** 0.3);
/** The part of the Sun that is free at a place, when a ball of radius R stands at `at`. The same formula is in shaders.js (`ecl`). */
export function free(p: Vector3, at: Vector3, R: number) {
  const q = at.subtract(p),
    l = q.length(),
    D = p.length(),
    s = p.scale(-1 / D);
  if (dot(q, s) <= 0 || l > D) return 1;
  const a = SUN / D,
    b = R / l,
    sep = Vector3.Cross(q, s).length() / l,
    k = Math.abs(a - b);
  if (sep >= a + b) return 1;
  const least = b >= a ? 0 : 1 - (b * b) / (a * a);
  return least + (1 - least) * smooth(0, 1, (sep - k) / Math.max(1e-9, a + b - k));
}
const family = (b: ShadedBody) => {
  const top = b.def.moonOf ?? b.name;
  b.kin ??= worlds.filter((w) => w !== b && !w.still && (w.name === top || w.def.moonOf === top));
  return b.kin;
};
/** The two largest worlds whose shadow touches this one now. */
export function shadows(b: ShadedBody): ShadedBody[] {
  if (b.still) return [];
  if (b.shadeN === turning.n && b.shades) return b.shades;
  b.shadeN = turning.n;
  const D = b.pos.length(),
    s = b.pos.scale(-1 / D);
  b.shades = family(b)
    .filter((w) => {
      const q = w.pos.subtract(b.pos),
        z = dot(q, s);
      return z > 0 && Vector3.Cross(q, s).length() < b.R + w.R + ((z * SUN) / D) * 1.05;
    })
    .sort((p, q) => q.R / q.pos.subtract(b.pos).length() - p.R / p.pos.subtract(b.pos).length())
    .slice(0, 2);
  return b.shades;
}
/** The free part of the Sun at a place near this world. */
export const sunFree = (b: ShadedBody, p: Vector3) => shadows(b).reduce((k, w) => k * free(p, w.pos, w.R), 1);
/** Tells the graphics card. `local` turns a direction into the axes of the world. */
export function shadeFor(b: ShadedBody, materials: ShaderMaterial[], local: (d: Vector3) => Vector3) {
  const lit = daylight(b) * (b.gain ?? 1);
  if (b.toldN === turning.n && b.toldLit !== undefined && Math.abs(b.toldLit - lit) < 0.002 * lit) return;
  b.toldN = turning.n;
  b.toldLit = lit;
  const S = shadows(b),
    D = b.pos.length(),
    v = [0, 1].map((i) => {
      const w = S[i];
      if (!w) return { x: 0, y: 0, z: 0, w: 0 };
      const q = local(w.pos.subtract(b.pos)).scale(0.001);
      return { x: q.x, y: q.y, z: q.z, w: w.R / 1000 };
    });
  const own = { x: lit * starRGB[0], y: lit * starRGB[1], z: lit * starRGB[2] };
  for (const m of materials) {
    m.setVector3('uLit', own);
    m.setVector4('uEcA', v[0]);
    m.setVector4('uEcB', v[1]);
    m.setVector4('uEs', {
      x: b.still ? 0 : SUN / D,
      y: b.still ? 0 : 1000 / D,
      z: S[0]?.name === 'Earth' ? 1 : 0,
      w: 0,
    });
  }
}
