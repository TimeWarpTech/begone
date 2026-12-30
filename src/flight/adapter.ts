// Between the game's ship object (Babylon vectors, world coordinates that move) and the simulation (doubles, counted from the body's centre).
// The game stays the owner: what it changes from outside (travel, new axes, fast travel) is taken over at the next frame.

import type { Quaternion, Vector3 } from '../core/babylon.ts';
import { FlightDynamics } from './FlightDynamics.ts';
import { add, len, sub } from './math.ts';
import type {
  BodyInput,
  Environment,
  GameBody,
  GameShip,
  GroundAt,
  PilotInput,
  Quat,
  ShipConfig,
  Vec3,
} from './types.ts';

export interface LinkOptions {
  /** Where the body is now in the game's world. */
  centre: Vector3;
  ground?: GroundAt | null;
  environment?: Environment;
  config?: ShipConfig;
  thermal?: boolean;
}

export const arr = (v: Vector3): Vec3 => [v.x, v.y, v.z];
const arr4 = (q: Quaternion): Quat => [q.x, q.y, q.z, q.w];
const put = (v: { x: number; y: number; z: number; w?: number }, a: Vec3 | Quat) => {
  v.x = a[0];
  v.y = a[1];
  v.z = a[2];
  if (a.length === 4) v.w = a[3];
};

/**
 * The game's body as the simulation wants it. turns: the game's axes turn with this world (main.js: body.def.name === turning.def.name);
 * rate: rateOf(body.def). East is +Z at longitude 0 in the game's axes, so the turn is about -Y.
 */
export const fromGame = (b: GameBody, { turns = false, rate = 7.2921159e-5 } = {}): BodyInput => ({
  name: b.name,
  R: b.R,
  mu: b.gravity * b.R * b.R,
  pos: [0, 0, 0],
  def: b.def,
  spins: true,
  omega: turns ? [0, -rate, 0] : [0, 0, 0],
  J2: b.J2 || b.def.shape?.[3] || 0,
});

export function attach(ship: GameShip) {
  let flight: FlightDynamics | null = null;
  return {
    get flight() {
      return flight;
    },
    /**
     * body: from fromGame(). opts.centre: where that body is now in the game's world (body.pos), needed every frame because worlds move.
     * opts: { centre, ground: (p from the centre) => {r, n: [..], liquid}, environment, config }.
     */
    update(dt: number, input: PilotInput, body: BodyInput, opts: LinkOptions) {
      const c = arr(opts.centre),
        at = () => sub(arr(ship.pos), c);
      if (flight && opts.config && flight.config !== opts.config) flight = null; // another ship
      if (!flight)
        flight = new FlightDynamics({
          body,
          ground: opts.ground,
          environment: opts.environment,
          config: opts.config,
          thermal: opts.thermal,
          p: at(),
          v: arr(ship.vel),
          q: arr4(ship.q),
        });
      // Did someone else move it since we wrote it?
      const moved = len(sub(at(), flight.p)) > 0.05 + 1e-15 * len(c);
      const known = flight.q,
        spun = arr4(ship.q).some((v, i) => Math.abs(v - known[i]) > 1e-5),
        pushed = len(sub(arr(ship.vel), flight.v)) > 0.01;
      if (moved || spun || pushed) {
        flight.p = at();
        flight.v = arr(ship.vel);
        flight.q = arr4(ship.q);
        flight.prev = { p: [...flight.p], q: [...flight.q] };
        if (moved) flight.gear.reset();
      }
      if (body.name !== flight.body.name) flight.setBody(body);
      else Object.assign(flight.body, { omega: body.omega, mu: body.mu });
      if (opts.ground !== undefined) flight.ground = opts.ground;
      if (opts.environment) flight.environment = opts.environment;
      flight.advance(dt, input);
      put(ship.pos, add(c, flight.p));
      put(ship.vel, flight.v);
      put(ship.q, flight.q);
      return flight;
    },
    /** Where to draw: interpolated, from the centre of the body. */
    render() {
      return flight?.render();
    },
  };
}
