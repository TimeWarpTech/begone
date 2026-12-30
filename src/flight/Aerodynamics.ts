// Forces of the air on each surface and on the body. Everything comes from the speed of that point against the air. Pure module.
import { add, clamp, cross, dot, len, lerp, mul, smooth, table, unit, vec } from './math.ts';
import type { AirSample, ShipConfig, Surface, SurfaceControls, Vec3 } from './types.ts';

/** The air as the surfaces feel it. */
type Flow = Pick<AirSample, 'rho' | 'sound'>;

// Against Mach: how steep the lift curve is, and the extra drag of the shock waves. All continuous: no wall at the speed of sound.
const SLOPE = [
  [0, 1],
  [0.6, 1.05],
  [0.9, 1.18],
  [1.05, 1.1],
  [1.3, 0.92],
  [2, 0.7],
  [3, 0.52],
  [5, 0.38],
  [30, 0.3],
];
const WAVE = [
  [0, 0],
  [0.8, 0],
  [0.95, 0.016],
  [1.1, 0.04],
  [1.4, 0.032],
  [2, 0.022],
  [3, 0.017],
  [5, 0.012],
  [30, 0.01],
];
const BODYWAVE = [
  [0, 1],
  [0.8, 1],
  [1.1, 2.1],
  [2, 1.7],
  [5, 1.4],
  [30, 1.35],
];
export const regime = (M: number) =>
  M < 0.8 ? 'subsonic' : M < 1.2 ? 'transonic' : M < 5 ? 'supersonic' : 'hypersonic';

/** CL, CD, CM of a surface at angle of attack `alpha` (rad) and Mach M. `extra`: angle added by a control surface. */
export function coefficientsAt(s: Surface, alpha: number, M: number, extra = 0) {
  const a = alpha + s.incidence + extra,
    stallAt = (s.stall * Math.PI) / 180;
  const off = Math.abs(Math.atan2(Math.sin(alpha + s.incidence), Math.cos(alpha + s.incidence))); // the flow leaves the surface by its own angle, not the flap's
  const stalled = smooth(stallAt - 0.03, stallAt + 0.09, off);
  const sin = Math.sin(a),
    cos = Math.cos(a);
  const attached = s.slope * table(SLOPE, M) * clamp(a, -stallAt - 0.12, stallAt + 0.12);
  const plate = 1.1 * sin * cos; // separated flow
  const newton = 2 * sin * Math.abs(sin) * cos,
    hyper = smooth(4, 8, M);
  const cl = lerp(lerp(attached, plate, stalled), newton, hyper);
  const cdAttached = s.cd0 + (s.induced * attached * attached) / Math.max(1, table(SLOPE, M) ** -1);
  const cdPlate = s.cd0 + 1.8 * sin * sin;
  const cd = lerp(lerp(cdAttached, cdPlate, stalled), s.cd0 + 2 * Math.abs(sin) ** 3, hyper) + table(WAVE, M);
  return { cl, cd, cm: s.cm0 - 0.03 * stalled * Math.sign(sin), stalled };
}

const zero = (): Vec3 => [0, 0, 0];
/** Lift, drag (body axes, N) and pitching moment of one surface. `v`: its velocity against the air, body axes. */
export function surfaceForce(s: Surface, v: Vec3, air: Flow, deflection = 0, effect = 1) {
  const vc = dot(v, s.chord),
    vn = dot(v, s.normal),
    speed = Math.hypot(vc, vn),
    q = 0.5 * air.rho * speed * speed;
  if (q <= 1e-9) return { lift: zero(), drag: zero(), moment: zero(), alpha: 0, stalled: 0 };
  const alpha = Math.atan2(-vn, vc),
    M = speed / air.sound;
  const c = coefficientsAt(s, alpha, M, deflection * s.tau * effect);
  const flow = vec((i) => (s.chord[i] * vc + s.normal[i] * vn) / speed); // where the surface goes
  const up = vec((i) => (s.normal[i] * vc - s.chord[i] * vn) / speed); // across the flow, to the side of `normal`
  return {
    lift: mul(up, c.cl * q * s.area),
    drag: mul(flow, -c.cd * q * s.area),
    moment: mul(cross(s.chord, s.normal), -c.cm * q * s.area * Math.sqrt(s.area)),
    alpha,
    stalled: c.stalled,
  };
}

/**
 * All the air does to the ship. state: { v (body, against the air), w, com }, air: { rho, sound }, controls: { elevator, aileron, rudder (-1..1), flaps, airbrake (0..1) }, gearDown.
 * `apply(force, point)` and `couple(torque)` receive the result. Gives totals for the instruments.
 */
export function aerodynamics(
  config: ShipConfig,
  { v, w, com }: { v: Vec3; w: Vec3; com: Vec3 },
  air: Flow,
  controls: SurfaceControls,
  gearDown: boolean,
  apply: (force: Vec3, point: Vec3) => void,
  couple: (torque: Vec3) => void,
) {
  const out = { lift: zero(), drag: zero(), aoa: 0, sideslip: 0, stall: 0, mach: 0, q: 0 };
  const speed = len(v);
  out.mach = air.rho > 0 ? speed / air.sound : 0;
  out.q = 0.5 * air.rho * speed * speed;
  if (speed > 1) {
    out.aoa = Math.atan2(-v[1], v[2]);
    out.sideslip = Math.asin(clamp(v[0] / speed, -1, 1));
  }
  if (!(air.rho > 0) || speed < 0.01) return out;
  const local = (pos: Vec3) => add(v, cross(w, [pos[0] - com[0], pos[1] - com[1], pos[2] - com[2]]));
  let stallSum = 0,
    wings = 0;
  for (const s of config.surfaces)
    if (s.id.startsWith('wing')) {
      const f = surfaceForce(s, local(s.pos), air);
      stallSum += f.stalled;
      wings++;
    }
  out.stall = wings && speed > 15 ? stallSum / wings : 0;
  for (const s of config.surfaces) {
    const c = s.control;
    const d =
      c === 'flaps'
        ? controls.flaps
        : c === 'aileron'
          ? controls.aileron * (s.sign ?? 0)
          : c === 'elevator'
            ? controls.elevator
            : c === 'rudder'
              ? controls.rudder * (s.sign ?? 0)
              : 0;
    // A stalled wing throws its dirty wake over what lies behind it.
    const f = surfaceForce(s, local(s.pos), air, ((d || 0) * s.limit * Math.PI) / 180, 1 - s.wake * out.stall);
    if (c === 'flaps') {
      const sp = len(local(s.pos));
      f.drag = add(f.drag, mul(unit(local(s.pos)), -0.5 * air.rho * sp * sp * s.area * 0.12 * (controls.flaps || 0)));
    }
    apply(add(f.lift, f.drag), s.pos);
    couple(f.moment);
    out.lift = add(out.lift, f.lift);
    out.drag = add(out.drag, f.drag);
  }
  // The body: flow along each axis meets its own area (pressure and side drag), and across it the body lifts a little.
  const F = config.fuselage,
    u = local(F.pos),
    M = len(u) / air.sound,
    wave = table(BODYWAVE, M),
    half = 0.5 * air.rho;
  const cd = [1.0, 1.15, 0.12];
  const press = vec((i) => -half * u[i] * Math.abs(u[i]) * F.areas[i] * cd[i] * wave);
  const along = Math.abs(u[2]),
    bodyLift: Vec3 = [
      0,
      -half *
        u[1] *
        along *
        F.lift *
        table(SLOPE, M) *
        smooth(30, 8, (Math.abs(Math.atan2(u[1], along)) * 180) / Math.PI),
      0,
    ];
  apply(add(press, bodyLift), F.pos);
  const flow = unit(u),
    alongFlow = dot(press, flow);
  out.drag = add(out.drag, mul(flow, alongFlow));
  out.lift = add(out.lift, add(bodyLift, add(press, mul(flow, -alongFlow))));
  const sp = len(u),
    q = half * sp * sp;
  const extraDrag: [number, Vec3][] = [
    [F.airbrake.area * F.airbrake.cd * (controls.airbrake || 0), F.airbrake.pos],
    [gearDown ? F.gearDrag : 0, [com[0], -2.8, com[2]]],
  ];
  for (const [area, pos] of extraDrag)
    if (area > 0) {
      const d = mul(flow, -q * area);
      apply(d, pos);
      out.drag = add(out.drag, d);
    }
  // Skin and wake resist turning; it goes with the density, so in vacuum there is none.
  couple(vec((i) => -F.damping[i] * air.rho * w[i] * (speed + 20)));
  return out;
}
