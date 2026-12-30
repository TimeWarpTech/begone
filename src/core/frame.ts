// What the ship moves along with. Close to a world it is that world. Away from everything it keeps the speed of the world it left, and the Sun bends its path,
// so without engines it goes around the Sun like a planet. `ship.vel` always counts from there. `ship.ref`: the world, null: on its own path, undefined: not known yet.

import { moonAt, sunward, toEquator } from '../world/orbits.js';
import { into, outOf, rateOf } from '../world/spin.js';
import { basisOf } from '../world/turned.js';
import { Matrix, Quaternion, Vector3 } from './babylon.ts';
import { clock, turning } from './clock.ts';
import { toTriple } from './triple.ts';
import type { Axes, FrameBody, FrameShip, NavTarget, Triple, WorldDef } from './types.ts';

const SUN = 1.32712440018e20,
  REACH = 30,
  ZERO: Triple = [0, 0, 0],
  UP = Vector3.Up(),
  smooth = (a: number, b: number, x: number) => {
    x = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
const map3 = ([x, y, z]: Triple, f: (v: number, i: number) => number): Triple => [f(x, 0), f(y, 1), f(z, 2)];
const game = (v: Triple) => new Vector3(...toTriple(into(turning.axes, v))),
  stars = (v: Vector3) => toTriple(outOf(turning.axes, [v.x, v.y, v.z])),
  add = (a: Triple, b: Triple) => map3(a, (v, i) => v + b[i]);
const isWorld = (t: NavTarget): t is NavTarget & FrameBody => !t.craft && !t.mark && !t.body;
const place = (d: WorldDef, jd: number) => {
  const p = toTriple(sunward(d.moonOf ?? d.name, jd));
  return toTriple(toEquator(d.moonOf ? add(p, toTriple(moonAt(d.name, jd))) : p));
};
/** The real speed of a world around the Sun, among the stars (m/s). */
export function velocityOf(b: FrameBody): Triple {
  if (b.still || b.def.type === 'sun' || b.def.type === 'hole') return ZERO;
  if (b.velV && Math.abs(clock.t - (b.velT ?? NaN)) < 2000) return b.velV;
  const h = 30 / 86400,
    p = place(b.def, clock.jd - h),
    q = place(b.def, clock.jd + h);
  b.velT = clock.t;
  b.velV = map3(p, (v, i) => (q[i] - v) / 60);
  return b.velV;
}
/** 0 near the ground, where you turn along with it; 1 high up, where the world turns below you. */
export const loose = (b: FrameBody, r: number) =>
  b.def.type === 'sun' || b.def.type === 'hole' ? 0 : smooth(0.05, 0.5, r / b.R - 1);
/** The speed that comes from turning along with the world, at a place. */
export function turnSpeed(b: FrameBody, pos: Vector3) {
  b.turns ??= b.def.type === 'sun' || b.def.type === 'hole' ? 0 : rateOf(b.def);
  const w: number = b.turns,
    q: Vector3[] | null = basisOf(b);
  return Vector3.Cross(pos.subtract(b.pos), q ? q[1] : UP).scale(w);
}
const swing = (ship: FrameShip, b: FrameBody) =>
  turnSpeed(b, ship.pos).scale(ship.coast ? 1 : 1 - loose(b, Vector3.Distance(ship.pos, b.pos)));
const base = (ship: FrameShip): Triple => (ship.ref ? velocityOf(ship.ref) : (ship.drift ?? ZERO));
/** Finds out what the ship moves along with. On a change its real speed among the stars stays the same. */
export function follow(ship: FrameShip, body: FrameBody) {
  const nav = ship.nav,
    aimed = nav && isWorld(nav) && nav !== body && Vector3.Distance(ship.pos, nav.pos) < 1e9 ? nav : null,
    next =
      Vector3.Distance(ship.pos, body.pos) < body.R * REACH
        ? body
        : nav === body && !body.still && Vector3.Distance(ship.pos, body.pos) < 1e9
          ? body
          : aimed;
  if (body.still) {
    ship.ref = body;
    ship.drift = ZERO;
    return;
  }
  if (ship.ref === undefined) {
    ship.ref = next;
    ship.drift = velocityOf(body);
    return;
  }
  if (next === ship.ref) return;
  const old = base(ship),
    now = next ? velocityOf(next) : old;
  if (ship.ref) ship.vel = ship.vel.add(swing(ship, ship.ref));
  ship.vel = ship.vel.add(
    game(
      add(
        old,
        map3(now, (v) => -v),
      ),
    ),
  );
  if (next) ship.vel = ship.vel.subtract(swing(ship, next));
  ship.drift = now;
  ship.ref = next;
}
/** How much faster another world goes than what the ship moves along with, in the game's axes. */
export const lead = (ship: FrameShip, b: FrameBody) =>
  b.still || b === ship.ref
    ? Vector3.Zero()
    : game(
        add(
          velocityOf(b),
          map3(base(ship), (v) => -v),
        ),
      );
/** The speed around the Sun. */
export const sunSpeed = (ship: FrameShip) => Math.hypot(...add(base(ship), stars(ship.vel)));
/** Switching the engines changes how the speed is counted: falling counts from the turning ground, flying high up does not. */
export function recount(ship: FrameShip, on: boolean) {
  if (!ship.ref || ship.ref.still || ship.ref.def.name !== turning.def.name) return;
  const k = turnSpeed(ship.ref, ship.pos).scale(loose(ship.ref, Vector3.Distance(ship.pos, ship.ref.pos)));
  ship.vel = on ? ship.vel.add(k) : ship.vel.subtract(k);
}
/** The speed to show: the same with the engines on or off. */
export const shown = (ship: FrameShip) =>
  (ship.coast && ship.ref && !ship.ref.still
    ? ship.vel.add(turnSpeed(ship.ref, ship.pos).scale(loose(ship.ref, Vector3.Distance(ship.pos, ship.ref.pos))))
    : ship.vel
  ).length();
/** On its own path for `t` seconds, pulled by the Sun. `before` are the axes its place still counts in. Gives the new place. */
export function glide(ship: FrameShip, t: number, before: Axes) {
  const p = toTriple(outOf(before, [ship.pos.x, ship.pos.y, ship.pos.z])),
    pull = (q: Triple) => {
      const l = Math.hypot(...q),
        k = -SUN / Math.max(l, 6.957e8) ** 3;
      return map3(q, (v) => v * k);
    };
  if (t > 0 && t < 600) {
    const { drift } = ship;
    if (!drift) throw new Error('The ship is not on its own path yet');
    const a = pull(p),
      q = map3(p, (v, i) => v + drift[i] * t + (a[i] * t * t) / 2),
      b = pull(q);
    ship.drift = map3(drift, (v, i) => v + ((a[i] + b[i]) * t) / 2);
    return game(q);
  }
  return game(p); // after a jump of the clock it stays where it is
}
/** High above a world the ship does not turn along with it. Gives that turn for `t` seconds, or null. */
export function unturn(ship: FrameShip, t: number) {
  const b = ship.ref;
  if (!b || b.still || ship.coast || ship.landed || b.def.name !== turning.def.name) return null;
  const k = loose(b, Vector3.Distance(ship.pos, b.pos));
  if (!k) return null;
  b.turns ??= rateOf(b.def);
  const q = Quaternion.RotationAxis(UP, k * b.turns * t),
    M = new Matrix();
  q.toRotationMatrix(M);
  const way = (v: Vector3) => Vector3.TransformNormal(v, M);
  return {
    way,
    at: (p: Vector3) => way(p.subtract(b.pos)).addInPlace(b.pos),
    spin: (r: Quaternion) => q.multiply(r).normalize(),
  };
}
