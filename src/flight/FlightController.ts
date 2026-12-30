// The pilot's keys become commands for actuators: control surfaces, nozzles, throttles, brakes. Never a position, velocity or attitude.
// Flight assist only asks the actuators for a turning rate; what they cannot give, the ship does not get.
import { add, clamp, cross, dot, len, mul, rotate, sub, unit, unrotate, vec } from './math.ts';
import type {
  Engine,
  FlightState,
  Guide,
  GuideOrder,
  KeyMemo,
  KeyReader,
  PilotInput,
  ShipConfig,
  Stick,
  SurfaceControls,
  Vec3,
  WheelCommand,
} from './types.ts';

const RATE = [0.55, 0.4, 1.2]; // rad/s asked at full stick: pitch, yaw, roll
const axisTorque = (e: Engine, com: Vec3, dir = e.dir) => cross(sub(e.pos, com), mul(dir, e.maxThrust));

export class FlightController {
  config: ShipConfig;
  declare throttle: number;
  declare flaps: number;
  declare gearDown: boolean;
  declare integral: number;
  declare trim: Vec3;
  declare guide: Guide | null;
  declare surfaces: SurfaceControls;
  constructor(config: ShipConfig) {
    this.config = config;
    this.reset();
  }
  reset() {
    this.throttle = 0;
    this.flaps = 0;
    this.gearDown = true;
    this.integral = 0;
    this.trim = [0, 0, 0];
    this.guide = null;
    this.surfaces = { elevator: 0, aileron: 0, rudder: 0, flaps: 0, airbrake: 0 };
  }

  /**
   * input: pitch (+1 nose up), yaw (+1 nose right), roll (+1 left wing down), throttle (0..1 sets it) or throttleRate (-1..1), lift (-1..1, up and down),
   * brake, boost (0..1), flaps (0..1), airbrake (0..1), gear (bool), hover (bool), flightAssist (default true), assist: false = raw stick,
   * rcs, gimbal (false switches them off), limiter (holds angle of attack and G).
   * s: what the instruments read. Gives { brake, steer }.
   */
  update(dt: number, input: PilotInput, s: FlightState, engines: Engine[]): WheelCommand {
    const i = {
      pitch: 0,
      yaw: 0,
      roll: 0,
      lift: 0,
      brake: 0,
      boost: 0,
      airbrake: 0,
      flightAssist: true,
      rcs: true,
      gimbal: true,
      limiter: false,
      ...input,
    };
    if (i.assist === false) i.flightAssist = false;
    const C = this.config,
      com = C.com,
      turn = C.turn ?? 1;
    if (i.throttle !== undefined) this.throttle = clamp(i.throttle, 0, 1);
    else if (i.throttleRate) this.throttle = clamp(this.throttle + i.throttleRate * 0.6 * dt, 0, 1);
    if (i.flaps !== undefined) this.flaps = clamp(i.flaps, 0, 1);
    if (i.gear !== undefined) this.gearDown = !!i.gear;
    const brake = +i.brake;
    if (brake) this.throttle = 0;
    let stick: Vec3 = [-i.pitch, i.yaw, i.roll],
      throttle = this.throttle,
      translate: Vec3 = [0, 0, 0];
    const hover = !!i.hover && !s.noFuel;
    if (this.guide) {
      const g = this.guidance(s);
      if (g) {
        stick = g.stick ?? stick;
        throttle = g.throttle ?? throttle;
        if (g.lift !== undefined) i.lift = g.lift;
      }
    }

    // ---- how much turning the ship is asked for ----
    let demand: Vec3 | null = null;
    if (i.flightAssist) {
      let rate: Vec3 = [stick[0] * RATE[0] * turn, stick[1] * RATE[1] * turn, stick[2] * RATE[2] * turn];
      // In a hover with the stick free it stands level, and leans against the drift to stop it.
      if (hover && (!this.guide || this.guide.type === 'land')) {
        let flat = sub(s.v, mul(s.up, dot(s.v, s.up)));
        if (this.guide?.move) flat = sub(flat, this.guide.move);
        // With the main engines on, the pilot wants to go forward: only the drift to the sides is stopped.
        if (throttle > 0.05) {
          const nose = rotate([0, 0, 1], s.q),
            ahead = unit(sub(nose, mul(s.up, dot(nose, s.up))));
          flat = sub(flat, mul(ahead, Math.max(0, dot(flat, ahead))));
        }
        const most = i.brake ? 0.6 : this.guide ? 0.22 : 0.14,
          lean = mul(flat, -0.04),
          l = len(lean),
          tilt = l > most ? mul(lean, most / l) : lean;
        const want = unit(add(s.up, s.onGround ? [0, 0, 0] : tilt)),
          err = unrotate(cross(rotate([0, 1, 0], s.q), want), s.q);
        rate = [
          stick[0] * RATE[0] + (stick[0] ? 0 : err[0] * 1.4),
          rate[1],
          stick[2] * RATE[2] * 0.5 + (stick[2] ? 0 : err[2] * 1.4),
        ];
      } else if (s.q_dyn > 300) {
        // Wings: the stick asks for a rate, on top of the rate that keeps the nose on the path.
        if (i.limiter && s.aoa > 0.28) rate[0] = Math.max(rate[0], (s.aoa - 0.28) * 2.5);
        if (!stick[1]) rate[1] += clamp(s.sideslip * 1.5, -0.3, 0.3);
        // Stalled with the stick free: do not hold the nose up, let it drop towards where the ship is going.
        if (s.stall > 0.3 && !stick[0]) {
          rate[0] = clamp(s.aoa, -0.4, 0.4);
          this.trim[0] = 0;
        }
        // With the roll free the wings come level by themselves, unless the ship is on its back.
        if (!stick[2] && dot(rotate([0, 1, 0], s.q), s.up) > 0.2)
          rate[2] = clamp(unrotate(cross(rotate([0, 1, 0], s.q), s.up), s.q)[2] * 1.2, -0.6, 0.6);
      }
      const gain: Vec3 = [2.2, 2.0, 3.5];
      // The second term trims: it builds up the steady torque that holds against the air and the off-centre engines.
      demand = vec((k) => {
        const I = C.inertia[k] * (s.inertiaScale ?? 1),
          err = rate[k] - s.w[k];
        this.trim[k] = s.onGround ? 0 : clamp(this.trim[k] + err * I * gain[k] * 1.5 * dt, -0.35 * I, 0.35 * I);
        return I * gain[k] * err + this.trim[k];
      });
    }

    // ---- control surfaces first: what they can do goes with the dynamic pressure ----
    const q = s.q_dyn,
      reach = this.reach(q);
    const out = this.surfaces;
    out.flaps = this.flaps;
    out.airbrake = brake ? 1 : clamp(i.airbrake, 0, 1);
    let rest: Vec3 = [0, 0, 0];
    if (demand) {
      const use: Vec3 = [
        clamp(demand[0] / (reach[0] || Infinity), -1, 1),
        clamp(demand[1] / (reach[1] || Infinity), -1, 1),
        clamp(demand[2] / (reach[2] || Infinity), -1, 1),
      ];
      // Deflection signs: elevator + pushes the nose down, rudder + swings it left, aileron + rolls left.
      out.elevator = use[0];
      out.rudder = -use[1];
      out.aileron = use[2];
      const asked = demand;
      rest = vec((k) => asked[k] - use[k] * reach[k]);
    } else {
      out.elevator = stick[0];
      out.rudder = -stick[1];
      out.aileron = stick[2];
    }

    // ---- main engines ----
    for (const e of engines)
      if (e.group === 'main') {
        e.command = throttle;
        e.boost = 1 + 2 * clamp(i.boost);
        e.tiltCommand = [0, 0];
      }
    const mains = engines.filter((e) => e.group === 'main');
    // Nozzles turn to give the torque still missing, as far as they can.
    const thrust = mains.reduce((a, e) => a + e.thrust, 0);
    if (i.gimbal && thrust > 1e3) {
      const arm = com[2] - mains[0].pos[2],
        offset = mains.reduce((a, e) => a + e.thrust * (e.pos[1] - com[1]), 0); // the thrust line runs above the centre of mass
      const want = demand ? rest : [stick[0] * thrust * arm * 0.035, stick[1] * thrust * arm * 0.035, 0];
      const G = mains[0].gimbal;
      // Force up at the tail turns about X by +arm*F; to the right about Y by -arm*F.
      const tiltY = clamp((want[0] - (i.flightAssist ? offset : 0)) / (arm * thrust), -G, G),
        tiltX = clamp(-want[1] / (arm * thrust), -G, G);
      for (const e of mains) e.tiltCommand = [tiltY, tiltX];
      if (demand) rest = [rest[0] - tiltY * arm * thrust - offset, rest[1] + tiltX * arm * thrust, rest[2]];
    }

    // ---- lift thrusters ----
    const lifts = engines.filter((e) => e.group === 'lift');
    for (const e of lifts) {
      e.command = 0;
      e.tiltCommand = [0, 0];
    }
    if (hover) {
      const max = lifts.reduce((a, e) => a + e.maxThrust, 0),
        tilt = Math.max(0.35, dot(rotate([0, 1, 0], s.q), s.up));
      const climb = dot(s.v, s.up);
      // PID on the climb rate: the weight is fed forward, the thrusters do the rest.
      // Coming down it slows as the ground gets near, unless the assist is off.
      const floor = i.flightAssist ? -(1 + Math.max(0, s.onGround ? 0 : s.agl) * 0.2) : -8,
        want = Math.max(i.lift * (i.lift > 0 ? 12 : 8), floor),
        err = want - climb;
      const parked = s.onGround && i.lift <= 0 && s.speed < 1.5 && len(s.w) < 0.15;
      this.integral = parked ? 0 : clamp(this.integral + err * dt * 0.25, -3, 3);
      const force = parked ? 0 : (s.mass * (s.weight / s.mass + 1.6 * err + this.integral) - s.liftForce) / tilt;
      const c = clamp(force / max, 0, 1);
      // Pitch and roll by giving some thrusters more than others.
      const torques = lifts.map((e) => axisTorque(e, com)),
        sums = ([0, 2] as const).map((k) => torques.reduce((a, t) => a + t[k] ** 2, 0));
      lifts.forEach((e, n) => {
        const d = parked
          ? 0
          : demand
            ? (rest[0] * torques[n][0]) / sums[0] + (rest[2] * torques[n][2]) / sums[1]
            : (stick[0] * torques[n][0]) / (e.maxThrust * 40) + (stick[2] * torques[n][2]) / (e.maxThrust * 40);
        e.command = clamp(c + d, 0, 1);
        e.tiltCommand = [0, clamp(e.pos[2] > com[2] ? stick[1] * 0.12 : -stick[1] * 0.12, -e.gimbal, e.gimbal)];
      });
      if (demand && !parked) {
        const got = lifts.reduce<Vec3>((a, e, n) => add(a, mul(torques[n], e.command - c)), [0, 0, 0]);
        rest = [rest[0] - got[0], rest[1], rest[2] - got[2]];
      }
    } else this.integral = 0;

    // ---- reaction jets: whatever is left, and pushing the ship about ----
    translate = [0, hover ? 0 : i.lift, 0];
    if (brake && i.flightAssist && !s.onGround && s.rho < 0.01 && s.speed > 1 && this.guide?.type !== 'retro')
      translate = unrotate(mul(unit(s.v), -1), s.q);
    const jets = engines.filter((e) => e.group === 'rcs');
    const torques = jets.map((e) => axisTorque(e, com)),
      sums = ([0, 1, 2] as const).map((k) => torques.reduce((a, t) => a + Math.max(0, t[k]) ** 2, 0));
    jets.forEach((e, n) => {
      let u = 0;
      if (i.rcs && !s.onGround) {
        for (const k of [0, 1, 2] as const) {
          if (demand) {
            const t = Math.abs(rest[k]) > 2e3 ? rest[k] : 0;
            if (t * torques[n][k] > 0)
              u +=
                (t * torques[n][k]) /
                (Math.sign(t) > 0 ? sums[k] : torques.reduce((a, x) => a + Math.min(0, x[k]) ** 2, 0));
          } else if (stick[k] * torques[n][k] > 0 && Math.abs(torques[n][k]) > 2e4) u += Math.abs(stick[k]);
        }
        u += Math.max(0, dot(e.dir, translate));
      }
      e.command = clamp(u, 0, 1);
    });
    return {
      brake: brake || (s.onGround && throttle === 0 && s.speed < 0.5 && !hover ? 1 : 0),
      steer: s.onGround ? i.yaw : 0,
    };
  }

  /** Torque each set of surfaces can give at this dynamic pressure, N m. */
  reach(q: number) {
    const C = this.config,
      sum: Vec3 = [0, 0, 0];
    for (const s of C.surfaces) {
      if (!s.control || s.control === 'flaps') continue;
      const f = mul(s.normal, (q * s.area * s.slope * s.tau * s.limit * Math.PI) / 180),
        t = cross(sub(s.pos, C.com), f);
      const k = s.control === 'elevator' ? 0 : s.control === 'rudder' ? 1 : 2;
      sum[k] += Math.abs(t[k]);
    }
    return sum;
  }

  /** Simple autopilot: { type: 'point', dir } turns the nose; 'retro' points against the motion and burns to stop; 'land' comes straight down on the lift thrusters. */
  guidance(s: FlightState): GuideOrder | null {
    const g = this.guide,
      aim = (dir: Vec3): { stick: Vec3; off: number } => {
        const want = unrotate(unit(dir), s.q),
          e: Vec3 = [-Math.atan2(want[1], Math.hypot(want[0], want[2])), Math.atan2(want[0], want[2]), 0];
        return {
          stick: [clamp(e[0] * 1.5, -1, 1), clamp(e[1] * 1.5, -1, 1), clamp(-s.w[2], -1, 1) * 0.2],
          off: Math.acos(clamp(want[2], -1, 1)),
        };
      };
    if (!g) return null;
    if (g.type === 'point') {
      const a = aim(g.dir);
      return { stick: a.stick };
    }
    if (g.type === 'retro') {
      if (s.speed < 2) {
        this.guide = null;
        return { throttle: 0 };
      }
      const a = aim(mul(s.v, -1));
      return { stick: a.stick, throttle: a.off < 0.06 ? clamp((s.speed * s.mass) / 1.2e6 / 2) : 0 };
    }
    if (g.type === 'land') {
      const drift = len(sub(s.v, mul(s.up, dot(s.v, s.up)))),
        sink = s.onGround
          ? 1
          : (g.move && s.agl < 60) || (drift > 4 && s.agl < 40)
            ? 0
            : Math.min(30, 0.8 + s.agl * 0.12);
      return { lift: -sink / 8, throttle: 0, stick: [0, 0, 0] };
    }
    return null;
  }
}

/** What the game's keys mean. `key(code...)` gives 0..1, `pressed` is a set of codes hit this frame, `stick` the game's ship.sx, sy. State lives in `memo`. */
export function fromKeys(key: KeyReader, pressed: ReadonlySet<string>, stick: Stick, memo: KeyMemo, airSpeed = 0) {
  if (pressed.has('KeyU')) memo.hover = !memo.hover;
  if (pressed.has('KeyI')) memo.assist = !(memo.assist ?? true);
  if (pressed.has('KeyY')) memo.flaps = ((memo.flaps ?? 0) + 0.5) % 1.5;
  if (pressed.has('KeyL')) memo.gear = !(memo.gear ?? memo.gearNow ?? true);
  const still = (x: number) => (Math.abs(x) < 0.04 ? 0 : x),
    sx = still(stick.sx),
    sy = still(stick.sy);
  const lift = key('Space') - key('KeyC'),
    w = key('KeyW'),
    s = key('KeyS');
  // Space on a slow ship starts the lift thrusters; once the wings carry it, the hover assist lets go by itself.
  if (lift > 0 && airSpeed < 60) memo.hover = true;
  if (airSpeed > 150) memo.hover = false;
  return {
    throttleRate: w - s,
    airbrake: s && !w ? 1 : 0,
    lift,
    hover: !!memo.hover,
    flightAssist: memo.assist ?? true,
    // The game's stick: sy > 0 is nose down, sx > 0 is right. A and D roll. It decays towards zero without reaching it: the last bit is nothing.
    pitch: -sy,
    yaw: sx,
    roll: clamp(key('KeyA') - key('KeyD') - sx * 0.35, -1, 1),
    brake: key('KeyB'),
    boost: key('ShiftLeft', 'ShiftRight') ? (stick.turbo ? 1 : 0.6) : 0,
    flaps: memo.flaps ?? 0,
    gear: memo.gear ?? memo.gearNow ?? true,
    limiter: stick.safety ?? true,
  };
}
