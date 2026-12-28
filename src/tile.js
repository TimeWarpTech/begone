// One square of the OpenStreetMap map.
export const Z = 14, EXT = 4096;
const N = 2 ** Z;
/** Direction from the centre of the Earth to a spot inside a square. */
export const tileDir = (tx, ty, x, y) => { const lon = ((tx + x / EXT) / N * 2 - 1) * Math.PI, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + y / EXT) / N))), c = Math.cos(lat); return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)]; };
/** Splits a line at the tile border. Every part remembers which of its ends were cut there. */
export function cutLine(line) {
  const parts = []; let now = null; const end = () => { if (now && now.p.length > 1) parts.push(now); now = null; };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y; let t0 = 0, t1 = 1, out = false;
    for (const [p, q] of [[-dx, a.x], [dx, EXT - a.x], [-dy, a.y], [dy, EXT - a.y]]) { if (p === 0) { if (q < 0) out = true; } else { const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } }
    if (out || t0 >= t1) { end(); continue; } const P = (t) => ({ x: a.x + dx * t, y: a.y + dy * t }); if (!now || t0 > 0) { end(); now = { p: [P(t0)], cut0: t0 > 0, cut1: false }; } now.p.push(P(t1)); if (t1 < 1) { now.cut1 = true; end(); }
  }
  end(); return parts;
}
