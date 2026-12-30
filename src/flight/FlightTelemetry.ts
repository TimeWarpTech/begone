// The numbers of the development panel and the arrows drawn on the ship. Pure module.

import { regime } from './Aerodynamics.ts';
import type { FlightDynamics } from './FlightDynamics.ts';
import { dot, len, mul, rotate, sub, unit } from './math.ts';

export function telemetry(f: FlightDynamics) {
  const up = unit(f.p),
    air = f.air,
    rel = sub(f.v, air.velocity),
    weight = len(f.forces.gravity),
    thrust = len(f.forces.thrust),
    m = f.mass;
  return {
    mass: m,
    fuel: f.fuel,
    groundSpeed: len(sub(f.v, mul(up, dot(f.v, up)))),
    airSpeed: air.rho > 0 ? len(rel) : 0,
    speed: len(f.v),
    verticalSpeed: dot(f.v, up),
    altitude: len(f.p) - f.body.R,
    agl: f.agl,
    density: air.rho,
    mach: f.mach,
    regime: air.rho > 0 ? regime(f.mach) : 'vacuum',
    aoa: f.aoa,
    sideslip: f.sideslip,
    stall: f.stall,
    lift: len(f.forces.lift),
    drag: len(f.forces.drag),
    weight,
    thrust,
    twr: weight > 0 ? thrust / weight : 0,
    maxTwr: weight > 0 ? f.propulsion.maxThrust('main') / weight : 0,
    vtolTwr: weight > 0 ? f.propulsion.maxThrust('lift') / weight : 0,
    q: f.q_dyn,
    g: f.load,
    angularSpeed: len(f.w),
    hullT: f.thermal ? f.thermal.max : 0,
    onGround: f.onGround,
  };
}

export const COLOURS: Record<string, string> = {
  lift: '#2ecc40',
  drag: '#ff4136',
  thrust: '#2b7bff',
  gravity: '#ffdc00',
  velocity: '#b10dc9',
  torque: '#ff851b',
};
/** Arrows in world axes from the centre of mass, scaled so that the ship's own weight at 1 g is `size` metres long. */
export function vectors(f: FlightDynamics, size = 14) {
  const k = size / (f.mass * 9.81),
    rel = sub(f.v, f.air.velocity);
  return {
    lift: mul(f.forces.lift, k),
    drag: mul(f.forces.drag, k),
    thrust: mul(f.forces.thrust, k),
    gravity: mul(f.forces.gravity, k),
    velocity: mul(unit(rel, [0, 0, 0]), Math.min(size * 1.5, Math.sqrt(len(rel)))),
    torque: mul(rotate(f.torque, f.q), k / 6),
  };
}
