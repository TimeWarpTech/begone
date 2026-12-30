// The game's side of the flight model: what the keys ask, taking off, the autoland, parking, and the hand-over with the invented drives.
// It works on the game's `ship` object through adapter.js. Pure module.

import type { Vector3 } from '../core/babylon.ts';
import { arr, attach, fromGame } from './adapter.ts';
import { SHIP } from './config.ts';
import { fromKeys } from './FlightController.ts';
import type { FlightDynamics } from './FlightDynamics.ts';
import { dot, len, mul, sub, unit } from './math.ts';
import type {
  Environment,
  GameBody,
  GameShip,
  GroundAt,
  KeyMemo,
  KeyReader,
  PilotInput,
  ShipConfig,
  Stick,
  Vec3,
} from './types.ts';

/** The orders of one frame: what is always given, whether the pilot is at the controls or not. */
type Orders = PilotInput & Required<Pick<PilotInput, 'lift' | 'pitch' | 'yaw' | 'roll'>>;
interface PilotMemo extends KeyMemo {
  land?: boolean;
  fresh?: boolean;
  keep?: number;
  slid?: number;
}
/** The game's side of one body. */
interface BodyChoice {
  body: GameBody;
  turns?: boolean;
  rate?: number;
  /** No pull: the game counts it itself. */
  free?: boolean;
  pull?: (u: Vec3, r: number) => number;
}
export interface PilotFrame extends BodyChoice {
  centre: Vector3;
  /** Wheels above the ground. */
  agl: number;
  ground?: GroundAt | null;
  environment?: Environment;
  config?: ShipConfig;
  /** Someone is at the controls. */
  active: boolean;
  key: KeyReader;
  pressed: ReadonlySet<string>;
  stick: Stick;
  safety?: boolean;
}

const IDLE: Orders = {
  lift: 0,
  hover: false,
  flightAssist: true,
  gear: true,
  brake: 0,
  pitch: 0,
  yaw: 0,
  roll: 0,
  throttle: 0,
};

/**
 * Lets the ship find its footing on the gear before it is released: the ground under a parked ship is seldom flat, and a strut left
 * pressed into it would throw the ship over. The motion is damped away at every step, so it creeps to rest and never bounces.
 */
function settle(f: FlightDynamics) {
  f.controller.gearDown = true;
  for (let i = 0; i < 480; i++) {
    f.step({ brake: 1, gear: true, flightAssist: false, rcs: false, gimbal: false });
    f.v = mul(f.v, 0.9);
    f.w = mul(f.w, 0.9);
    if (i > 60 && len(f.v) < 0.01 && len(f.w) < 0.002) break;
  }
  f.v = [0, 0, 0];
  f.w = [0, 0, 0];
  f.events.length = 0;
  f.prev = { p: [...f.p], q: [...f.q] };
  f.debt = 0;
}

/** Too steep to stand on: the way downhill to slide, for a few seconds. Then null, and it comes down where it is. */
export function slideWay(n: Vec3, up: Vec3, slid: number) {
  const flat = sub(n, mul(up, dot(n, up)));
  return slid < 6 && len(flat) > 0.34 ? mul(unit(flat), 8) : null;
}

export function createPilot(ship: GameShip) {
  const link = attach(ship),
    memo: PilotMemo = {};
  let still = 0;
  const halt = () => {
    ship.vel.x = ship.vel.y = ship.vel.z = 0;
  };
  const pilot = {
    memo,
    get flight() {
      return link.flight;
    },
    get landing() {
      return !!memo.land;
    },
    /** The ship was put somewhere else: nothing of the old flight carries over. */
    reset() {
      memo.fresh = true;
      memo.land = false;
      memo.keep = undefined;
    },
    /** Comes down where it is, on the lift thrusters and the gear. */
    land() {
      memo.land = true;
      memo.hover = true;
      memo.slid = 0;
    },
    cancelLanding() {
      memo.land = false;
      if (link.flight?.controller.guide?.type === 'land') link.flight.controller.guide = null;
    },
    /**
     * o: { body (the game's), turns, rate, free (no pull: the game counts it itself), pull(u, r), centre, agl (wheels above the ground),
     * ground, environment, config (the ship's, config.js), active (someone is at the controls), key, pressed, stick, safety }.
     * Gives { parked, events, landed (it has just come to rest) }.
     */
    step(dt: number, o: PilotFrame) {
      let f = link.flight;
      const rel = sub(arr(ship.pos), arr(o.centre)),
        speed = len(arr(ship.vel));
      if (!f || memo.fresh || len(sub(rel, f.p)) > 100 + speed * dt * 3) {
        f?.resume({});
        memo.fresh = false;
        memo.hover = !ship.landed && speed < 150;
        memo.gear = undefined;
        memo.assist = true;
        still = 0;
      }
      memo.gearNow = o.agl < 120 || (speed < 90 && o.agl < 400);
      const input: Orders = o.active ? fromKeys(o.key, o.pressed, o.stick, memo, speed) : { ...IDLE };
      const up = unit(rel);
      if (
        memo.land &&
        o.active &&
        (input.lift > 0 || (input.throttleRate ?? 0) > 0 || Math.abs(o.stick.sx) + Math.abs(o.stick.sy) > 0.5)
      )
        pilot.cancelLanding();
      const asked = () => o.active && (input.lift > 0 || (input.throttleRate ?? 0) > 0);
      if (ship.landed) {
        if (!asked() && !memo.land) {
          halt();
          return { parked: true, events: [], landed: false };
        }
        ship.landed = false;
        still = 0;
        memo.gear = undefined;
        f = link.update(0, IDLE, pilot.bodyOf(o), {
          centre: o.centre,
          ground: o.ground ?? null,
          environment: o.environment,
          config: o.config,
          thermal: false,
        });
        f.resume({});
        f.ground = o.ground ?? null;
        settle(f);
        const d = sub(f.p, sub(arr(ship.pos), arr(o.centre)));
        ship.pos.x += d[0];
        ship.pos.y += d[1];
        ship.pos.z += d[2];
        [ship.q.x, ship.q.y, ship.q.z, ship.q.w] = f.q;
      }
      // With safety on, a fast fall near the ground starts the lift thrusters.
      const sink = -dot(arr(ship.vel), up);
      if (o.safety && !memo.hover && speed < 220 && sink > 8 && o.agl < (sink * sink) / 7 + 30) {
        memo.hover = true;
        input.hover = true;
      }
      if (memo.land) input.hover = true;
      // Held brake in slow flight ends in a hover, standing still.
      if (input.brake && speed < 150 && f && !f.onGround && f.air.rho > 0.01) {
        memo.hover = true;
        input.hover = true;
      }
      if (f) {
        const c = f.controller;
        if (memo.land && c.guide?.type !== 'land') {
          c.guide = { type: 'land' };
          c.throttle = 0;
        }
        // Too steep to stand on: it slides off downhill before coming down.
        if (memo.land && !f.onGround && c.guide?.type === 'land') {
          const n = o.ground?.(rel)?.n;
          c.guide.move = n ? slideWay(n, up, memo.slid ?? 0) : null;
          if (c.guide.move) memo.slid = (memo.slid ?? 0) + dt;
        }
        // Out of the air the brake turns the ship round and burns with the main engines: the jets alone would take an hour.
        if (input.brake && f.air.rho < 0.01 && speed > (c.guide?.type === 'retro' ? 2 : 20) && !f.onGround) {
          c.guide = { type: 'retro' };
          input.hover = false;
          memo.hover = false;
        } else if (c.guide?.type === 'retro') c.guide = null;
        // On the ground with no power it holds, so it does not roll away down a slope.
        if (f.onGround && c.throttle < 0.02 && !((input.throttleRate ?? 0) > 0) && speed < 8) input.brake = 1;
      }
      f = link.update(dt, input, pilot.bodyOf(o), {
        centre: o.centre,
        ground: o.ground ?? null,
        environment: o.environment,
        config: o.config,
        thermal: false,
      });
      f.ground = o.ground ?? null;
      Object.assign(f.body, { mu: o.free ? 0 : f.body.mu, accel: pilot.bodyOf(o).accel });
      if (memo.keep !== undefined) {
        f.controller.throttle = memo.land ? 0 : memo.keep;
        memo.keep = undefined;
      }
      const events = f.events.splice(0);
      let landed = false;
      if (f.onGround && len(f.v) < 0.5 && !asked() && !(input.lift > 0) && f.controller.throttle < 0.02) still += dt;
      else still = 0;
      if (still > 0.7) {
        ship.landed = true;
        halt();
        landed = true;
        still = 0;
        memo.land = false;
        memo.hover = false;
        memo.gear = undefined;
        memo.assist = true;
        f.controller.guide = null;
        f.fuel = SHIP.fuelMass;
      }
      return { parked: false, events, landed };
    },
    bodyOf(o: BodyChoice) {
      const b = fromGame(o.body, { turns: o.turns, rate: o.rate }),
        type = o.body.def.type;
      if (type === 'sun' || type === 'hole') b.def = undefined; // no air to fly in
      if (o.free) b.mu = 0;
      const pull = o.pull;
      b.accel =
        o.free || !pull
          ? undefined
          : (p) => {
              const u = unit(p);
              return mul(u, -pull(u, len(p)));
            };
      return b;
    },
  };
  return pilot;
}
