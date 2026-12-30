// One square of the OpenStreetMap map.
import type { VectorTileLayer } from '@mapbox/vector-tile';
import type { Triple } from '#core/types.ts';

export type TilePoint = { x: number; y: number };
/** A part of a line, and whether its ends were cut at the border. */
export type LinePart = { p: TilePoint[]; cut0: boolean; cut1: boolean };
export const Z = 14,
  EXT = 4096;
const N = 2 ** Z;
/** Direction from the centre of the Earth to a spot inside a square. */
export const tileDir = (tx: number, ty: number, x: number, y: number): Triple => {
  const lon = (((tx + x / EXT) / N) * 2 - 1) * Math.PI,
    lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + y / EXT)) / N))),
    c = Math.cos(lat);
  return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)];
};
/** Splits a line at the tile border. Every part remembers which of its ends were cut there. */
export function cutLine(line: TilePoint[]) {
  const parts: LinePart[] = [];
  let now: LinePart | null = null;
  const end = () => {
    if (now && now.p.length > 1) parts.push(now);
    now = null;
  };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b.x - a.x,
      dy = b.y - a.y;
    let t0 = 0,
      t1 = 1,
      out = false;
    for (const [p, q] of [
      [-dx, a.x],
      [dx, EXT - a.x],
      [-dy, a.y],
      [dy, EXT - a.y],
    ]) {
      if (p === 0) {
        if (q < 0) out = true;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (out || t0 >= t1) {
      end();
      continue;
    }
    const P = (t: number) => ({ x: a.x + dx * t, y: a.y + dy * t });
    if (!now || t0 > 0) {
      end();
      now = { p: [P(t0)], cut0: t0 > 0, cut1: false };
    }
    now.p.push(P(t1));
    if (t1 < 1) {
      now.cut1 = true;
      end();
    }
  }
  end();
  return parts;
}

/** Some raised stations are not marked as bridges, only the tracks on both sides of them are. Tells for one line of the map whether it is such a piece: raised, and joined to bridges at every end. */
export function viaducts(layer: VectorTileLayer | undefined, unit: number) {
  const L: TilePoint[][] = [],
    bridge = new Set<string>(),
    ground = new Set<string>(),
    id = (p: TilePoint) => Math.round(p.x) + ',' + Math.round(p.y),
    key = (l: TilePoint[]) => id(l[0]) + '|' + id(l[l.length - 1]) + '|' + l.length,
    out = new Set<string>();
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i),
      P = f.properties;
    if (f.type !== 2 || (P.class !== 'rail' && P.class !== 'transit') || P.subclass === 'tram') continue;
    for (const l of f.loadGeometry()) {
      const up = !P.brunnel && (P.layer as number) >= 1;
      if (up) L.push(l);
      else for (const p of [l[0], l[l.length - 1]]) (P.brunnel === 'bridge' ? bridge : ground).add(id(p));
    }
  }
  if (!L.length || !bridge.size) return () => false;
  const at = new Map<string, TilePoint[][]>(),
    seen = new Set<TilePoint[]>();
  for (const l of L)
    for (const p of [l[0], l[l.length - 1]]) {
      const k = id(p);
      const all = at.get(k);
      if (all) all.push(l);
      else at.set(k, [l]);
    }
  for (const first of L) {
    if (seen.has(first)) continue;
    const group = [first];
    seen.add(first);
    let ok = true,
      joined = 0,
      x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (const l of group)
      for (const p of [l[0], l[l.length - 1]]) {
        const k = id(p),
          all = at.get(k) ?? [],
          rim = p.x <= 0 || p.y <= 0 || p.x >= EXT || p.y >= EXT;
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
        if (bridge.has(k)) joined++;
        else if (ground.has(k) || (all.length < 2 && !rim)) ok = false;
        for (const o of all)
          if (!seen.has(o)) {
            seen.add(o);
            group.push(o);
          }
      }
    if (ok && joined > 1 && Math.hypot(x1 - x0, y1 - y0) * unit < 700) for (const l of group) out.add(key(l));
  }
  return (l: TilePoint[]) => out.size > 0 && l.length > 1 && out.has(key(l));
}
