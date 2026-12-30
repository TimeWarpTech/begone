// Engines: where they sit, where they push, how fast they answer, what they burn. Pure module.
import { add, clamp, mul, unit } from './math.ts';
import type { Engine, EngineConfig, EngineGroup, Vec3 } from './types.ts';

const G0 = 9.80665;
export class PropulsionSystem {
  engines: Engine[];
  byId: Map<string, Engine>;
  constructor(engines: EngineConfig[]) {
    this.engines = engines.map(
      (e): Engine => ({ ...e, command: 0, throttle: 0, boost: 1, tilt: [0, 0], tiltCommand: [0, 0], thrust: 0 }),
    );
    this.byId = new Map(this.engines.map((e) => [e.id, e]));
  }
  get(id: string) {
    return this.byId.get(id);
  }
  reset() {
    for (const e of this.engines)
      Object.assign<Engine, Partial<Engine>>(e, {
        command: 0,
        throttle: 0,
        boost: 1,
        tilt: [0, 0],
        tiltCommand: [0, 0],
        thrust: 0,
      });
  }
  /** The direction of thrust with the nozzle turned: tilt[0] towards +Z (main: +Y), tilt[1] towards +X. */
  direction(e: Engine, tilt = e.tilt): Vec3 {
    if (!e.gimbal) return e.dir;
    const a = Math.tan(tilt[0]),
      b = Math.tan(tilt[1]);
    return unit(e.dir[1] ? [b, e.dir[1], a] : [b, a, e.dir[2]]);
  }
  /** Runs the engines for dt. `pressure` Pa. `apply(force, point)`. Gives the fuel burnt (kg) and the sum of the forces. */
  step(dt: number, fuel: number, pressure: number, apply: (force: Vec3, point: Vec3) => void) {
    let burnt = 0,
      total: Vec3 = [0, 0, 0];
    for (const e of this.engines) {
      const want = fuel > 0 ? clamp(e.command, 0, 1) : 0;
      // Spool: first order with a limit on how fast the throttle may move.
      e.throttle += clamp((want - e.throttle) * (1 - Math.exp(-dt / e.tau)), -e.rate * dt, e.rate * dt);
      if (fuel <= 0 || (want === 0 && e.throttle < 1e-3)) e.throttle = 0;
      for (const i of [0, 1] as const)
        e.tilt[i] += clamp(clamp(e.tiltCommand[i], -e.gimbal, e.gimbal) - e.tilt[i], -1.0 * dt, 1.0 * dt);
      e.thrust = e.throttle * e.maxThrust * e.boost * (1 - 0.08 * clamp(pressure / 101325, 0, 1));
      if (!e.thrust) continue;
      const f = mul(this.direction(e), e.thrust);
      apply(f, e.pos);
      total = add(total, f);
      burnt += (e.thrust / (e.isp * G0)) * dt;
    }
    return { burnt: Math.min(burnt, Math.max(fuel, 0)), total };
  }
  maxThrust(group: EngineGroup) {
    return this.engines.reduce((s, e) => (e.group === group ? s + e.maxThrust : s), 0);
  }
}
