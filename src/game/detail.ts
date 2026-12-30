// What is loaded near you, and the specks around the ship.
import { Matrix, Quaternion, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import { Q } from '#core/quality.ts';
import { player, ship } from '#game/actors.ts';
import { crystals } from '#game/crystals.ts';
import { time } from '#game/frame.ts';
import { scene } from '#game/render.ts';
import { dust, ice, ocean } from '#game/rig.ts';
import { state } from '#game/state.ts';
import type { Body, Motes } from '#game/types.ts';
import { dot, look, must, RIGHT, UP } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { dem, earthDem, home, pool, systems } from '#game/worlds.ts';
import { Planet } from '#world/planet.ts';
import { Relief, reliefWanted } from '#world/relief.ts';
import { wantMap } from '#world/shaders.ts';

let relief: Relief;

export const nearOf = (m: object) => (m as { near?: number }).near ?? 0;
/** Loads the pictures and the exact ground of the worlds you are near, and frees those far behind. */
const needs = new Map<string, number>();
// the big pictures wait until the menu is there
/** Gives a world another height map; what stands on it keeps its height above the ground. */
function shapeWorld(n: string, d: Int16Array) {
  const b = must(systems[0].find((q): q is Planet => q instanceof Planet && q.def.dem === n));
  const mine = (
    [
      [ship.pos, ship.body === b && (ship.landed || (b !== home && ship.alt < 1e5))],
      [player.pos, player.planet === b && state.mode === 'foot'],
      [car?.pos, car?.P === b],
    ] as [Vector3 | undefined, boolean][]
  )
    .filter((q): q is [Vector3, boolean] => !!q[0] && q[1])
    .map(([p]): [Vector3, Vector3, number] => {
      const v = p.subtract(b.pos).normalize();
      return [p, v, b.ground(v).r];
    });
  b.refine(d);
  for (const [p, v, r] of new Map(mine.map((q) => [q[0], q])).values()) p.addInPlace(v.scale(b.ground(v).r - r)); // you keep your height above the ground when it changes
  for (const c of crystals) if (c.planet === b) c.r = b.ground(c.dir).r;
}
export function nearMaps() {
  needs.clear();
  for (const s of systems)
    for (const b of s) {
      const near = state.bodies === s,
        k = near ? b.R / Vector3.Distance(b.pos, state.camAbs) : 0,
        level =
          b === state.target && near && ship.nav
            ? 1
            : k > 0.02
              ? Q.tex > 1 && state.opened && !pool.quiet && performance.now() - state.openedAt > 2500
                ? 2
                : 1
              : k > 0.0015
                ? 1
                : k > 0.0006
                  ? 0.5
                  : 0;
      for (const n of [b.def.map, b.def.night, b.def.clouds?.live ? null : b.def.clouds?.map])
        if (n) needs.set(n, Math.max(level, needs.get(n) ?? 0));
      const n = b.def.dem;
      if (n && state.opened && !(b === home && (pool.quiet || performance.now() - state.openedAt < 2500)))
        relief.want(n, reliefWanted(k, near && ship.nav === b, relief.has(n)));
    }
  for (const [n, l] of needs) if (l !== 0.5 && (state.opened || n.startsWith('earth'))) wantMap(scene, n, l); // 0.5: keep what is there
}
const drift = new Vector3(); // out between the stars the ship stands at zero, so the passing dust gets its own way
export function floaters(focus: Vector3, body: Body, thick: number) {
  const M = new Matrix(),
    at = new Vector3(),
    sc = new Vector3(),
    v = ship.vel,
    sp = v.length();
  if (state.sysId && sp > 0) {
    drift.addInPlace(v.scale(Math.min(sp, 700) / sp / 60));
    for (const k of ['x', 'y', 'z'] as const) drift[k] %= 260 * 60;
    focus = drift;
  }
  const fill = (set: Motes, S: number, scaleOf: (p: number[], at: Vector3) => void, q: Quaternion) => {
    const o = [focus.x % S, focus.y % S, focus.z % S];
    set.pts.forEach((p, i) => {
      const w = (a: number, b: number) => {
        const x = a * S - b;
        return x - Math.floor(x / S) * S - S / 2;
      };
      at.set(w(p[0], o[0]), w(p[1], o[1]), w(p[2], o[2]));
      scaleOf(p, at);
      Matrix.ComposeToRef(sc, q, at, M);
      M.copyToArray(set.buf, i * 16);
    });
    set.m.thinInstanceBufferUpdated('matrix');
  };
  const on =
    state.mode === 'ship' && !ship.landed && !ship.dead && !state.warp && !ship.drive && sp > 15 && ship.h > -1000;
  dust.m.setEnabled(on);
  if (on) {
    const d = v.scale(1 / sp),
      l = clamp(sp * 0.02, 0.3, 30);
    sc.set(0.08, 0.08, l);
    fill(dust, 260, () => {}, look(d, Math.abs(d.y) < 0.9 ? UP : RIGHT));
    must(dust.m.material).alpha = 0.45 * (1 - thick * 0.8);
  }
  if (ship.rock > 0 && state.mode === 'ship') dust.m.setEnabled(false);
  if (ocean.under && !state.warp) {
    dust.m.setEnabled(true);
    fill(dust, 60, (p) => sc.setAll(0.02 + p[3] * 0.05), Quaternion.Identity());
    must(dust.m.material).alpha = 0.35;
  } // flakes of dead plankton sink everywhere in the sea
  const gap = body.ringGap?.(focus),
    near = gap != null && Math.abs(gap) < 2500;
  ice.m.setEnabled(near);
  if (near)
    fill(
      ice,
      900,
      (p, a) => {
        const h = Math.abs(must(gap) + dot(a, must(body.ringN))),
          s = (0.6 + p[3] ** 4 * 26) * smooth(260, 120, h);
        sc.set(s, s * 0.8, s * 0.9);
      },
      Quaternion.RotationAxis(UP, time * 0.05),
    );
}

export function initDetail() {
  relief = new Relief({ load: dem, apply: shapeWorld, base: { earth: earthDem } });
}
