// Engines: where they sit, where they push, how fast they answer, what they burn. Pure module.
import { add, mul, unit, clamp } from './math.js';

const G0 = 9.80665;
export class PropulsionSystem {
  constructor(engines) {
    this.engines = engines.map((e) => ({ ...e, command: 0, throttle: 0, boost: 1, tilt: [0, 0], tiltCommand: [0, 0], thrust: 0 }));
    this.byId = new Map(this.engines.map((e) => [e.id, e]));
  }
  get(id) { return this.byId.get(id); }
  reset() { for (const e of this.engines) Object.assign(e, { command: 0, throttle: 0, boost: 1, tilt: [0, 0], tiltCommand: [0, 0], thrust: 0 }); }
  /** The direction of thrust with the nozzle turned: tilt[0] towards +Z (main: +Y), tilt[1] towards +X. */
  direction(e, tilt = e.tilt) {
    if (!e.gimbal) return e.dir;
    const [a, b] = tilt.map((t) => Math.tan(t));
    return unit(e.dir[1] ? [b, e.dir[1], a] : [b, a, e.dir[2]]);
  }
  /** Runs the engines for dt. `pressure` Pa. `apply(force, point)`. Gives the fuel burnt (kg) and the sum of the forces. */
  step(dt, fuel, pressure, apply) {
    let burnt = 0, total = [0, 0, 0];
    for (const e of this.engines) {
      const want = fuel > 0 ? clamp(e.command, 0, 1) : 0;
      // Spool: first order with a limit on how fast the throttle may move.
      e.throttle += clamp((want - e.throttle) * (1 - Math.exp(-dt / e.tau)), -e.rate * dt, e.rate * dt);
      if (fuel <= 0 || (want === 0 && e.throttle < 1e-3)) e.throttle = 0;
      for (const i of [0, 1]) e.tilt[i] += clamp(clamp(e.tiltCommand[i], -e.gimbal, e.gimbal) - e.tilt[i], -1.0 * dt, 1.0 * dt);
      e.thrust = e.throttle * e.maxThrust * e.boost * (1 - 0.08 * clamp(pressure / 101325, 0, 1));
      if (!e.thrust) continue;
      const f = mul(this.direction(e), e.thrust);
      apply(f, e.pos); total = add(total, f);
      burnt += e.thrust / (e.isp * G0) * dt;
    }
    return { burnt: Math.min(burnt, Math.max(fuel, 0)), total };
  }
  maxThrust(group) { return this.engines.reduce((s, e) => (e.group === group ? s + e.maxThrust : s), 0); }
}
