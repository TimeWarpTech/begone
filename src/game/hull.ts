// Heat and pressure on the hull, and the speed that the air allows.
import { Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import { ship } from '#game/actors.ts';
import { crystals } from '#game/crystals.ts';
import { destroy, HULL_MAX } from '#game/death.ts';
import { viewOf } from '#game/deepSpace.ts';
import { arcade, ocean } from '#game/rig.ts';
import { state } from '#game/state.ts';
import type { Body, DeathKind, Target } from '#game/types.ts';
import { dot, ease, must, tangent, UP } from '#game/util.ts';
import { home, star } from '#game/worlds.ts';
import { pressure as seaPressure, warmth as seaWarmth } from '#water/ocean.ts';
import { AU } from '#world/bodies.ts';
import { inside as earthInside } from '#world/deep.ts';
import { toWorld } from '#world/turned.ts';

export function hullPhysics(dt: number, body: Body, h: number, v: number) {
  const wet = ship.deep > 0,
    rock = ship.rock > 0 && earthInside(ship.rock),
    a = rock
      ? { P: rock.P, T: rock.T, rho: 0 }
      : wet
        ? {
            P: seaPressure(ship.deep),
            T: seaWarmth(ship.deep, ocean.top(ship.pos.subtract(body.pos).normalize())),
            rho: 0,
          }
        : body.air(h),
    s = star(),
    ds = Vector3.Distance(ship.pos, s.pos),
    solar = 278 * (s.def.lum ?? 1) ** 0.25 * Math.sqrt(AU / Math.max(ds, s.R));
  const q = 1.83e-4 * v ** 3 * Math.sqrt(a.rho),
    stag = (q / 4.8e-8) ** 0.25,
    base =
      a.P > 200
        ? a.T
        : body.def.surfaceT && h < 1e5
          ? dot(ship.pos.subtract(body.pos).normalize(), body.sun) > 0
            ? body.def.surfaceT[1]
            : body.def.surfaceT[0]
          : solar;
  const goal = Math.max(base, solar > 700 ? solar : 0, stag);
  ship.temp += (goal - ship.temp) * ease(goal > ship.temp ? 0.7 : 0.35, dt);
  ship.airNow = a;
  ship.outside = base;
  ship.glow = smooth(900, 2800, Math.max(ship.temp * 0.96, stag > 900 ? stag : 0));
  ship.stag = stag;
  // With safety on, a shield switches itself on near a star and lets the ship go right inside.
  const inStar = body.def.type === 'sun',
    shielded = ship.safety && (solar > 900 || (inStar && h < 0) || (rock && rock.T > 420));
  ship.shield += ((shielded ? 1 : 0) - ship.shield) * ease(3, dt);
  if (shielded) {
    ship.temp = Math.min(ship.temp, 1150);
    ship.glow = 0;
    ship.warn = null;
    ship.hull = clamp(ship.hull + 0.05 * dt, 0, 1);
    return;
  }
  let harm = 0,
    why: DeathKind | null = null;
  if (ship.temp > HULL_MAX && !(ship.phys && ship.safety && solar < 1500)) {
    harm = 0.06 + (ship.temp - HULL_MAX) / 2600;
    why = solar > 1500 ? 'star' : 'burn';
  }
  if (rock && !ship.safety && rock.T > 420) {
    harm = 0.12;
    why = 'melt';
  } else if (a.P > 1.0e7 && !inStar && !((wet || rock) && ship.safety)) {
    const k = 0.06 + (a.P / 1e7 - 1) * 0.5;
    if (k > harm) {
      harm = k;
      why = rock ? 'melt' : wet ? 'sea' : 'crush';
    }
  }
  if (!why && !rock && a.T > 600 && a.P > 1e6) {
    harm = 0.008;
    why = 'venus';
  }
  ship.warn = why;
  ship.hull = clamp(ship.hull + (harm ? -harm * state.craftNow.armour * (arcade() ? 0.5 : 1) : 0.05) * dt, 0, 1);
  if (harm) state.shakeAmt = Math.max(state.shakeAmt, harm > 0.02 ? 0.25 : 0);
  if (ship.hull <= 0) destroy(must(why), body.def.type === 'sun' || why !== 'star' ? body : s, v);
}
export const FLOOR: Record<string, number> = { rock: 0, giant: 3500, sun: 3e6, hole: 0 };
/** Fastest speed at which the hull stays within its heat limit in air of this density. */
export const heatLimit = (body: Body, h: number) => {
  const top = (body.def.atmo?.top ?? 0) * 1000;
  if (!top) return Infinity;
  // Above the air, slow down in time to enter it at a survivable speed.
  const at = (z: number) => Math.cbrt(9e5 / (1.83e-4 * Math.sqrt(Math.max(1e-60, body.air(z).rho))));
  return h > top
    ? dot(ship.vel, ship.pos.subtract(body.pos)) > 0
      ? at(h)
      : Math.min(at(h), at(top) + (h - top) * (ship.drive ? 5 : ship.turboK > 0.3 && h > body.R * 0.5 ? 2 : 0.7))
    : at(h);
};
export function goalOf(b: Target) {
  if (b.cosmic) return b.pos.add(viewOf(b, ship.pos.subtract(b.pos)));
  const from = ship.pos.subtract(b.pos).normalize();
  if (b.def.type === 'sun') return b.pos.add(from.scale(b.R * 14));
  if (b.body) return b.pos.add(toWorld(b.body, must(b.dir)).scale(1500));
  if (b.mark) return home.pos.add(toWorld(home, must(b.dir)).scale(home.R * 1.4));
  if (b.craft) return b.pos.add(from.scale(b.R * 1.5 + 25));
  if (b.def.type === 'hole')
    return b.pos.add(
      from
        .add(new Vector3(0, 0.22, 0))
        .normalize()
        .scale(b.R * 15),
    );
  const c = crystals.find((q) => q.planet === b && !q.taken),
    w = b as Body,
    side = tangent(new Vector3(0.2, 1, 0.3), w.sun);
  const dir = c
    ? toWorld(w, c.dir.add(tangent(UP, c.dir).scale(45 / w.R)).normalize())
    : w.sun.scale(0.8).add(side.scale(0.6)).normalize();
  return b.pos.add(dir.scale(b.R * (w.def.ring ? 4.2 : 2.6)));
}
