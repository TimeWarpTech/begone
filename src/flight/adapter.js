// Between the game's ship object (Babylon vectors, world coordinates that move) and the simulation (doubles, counted from the body's centre).
// The game stays the owner: what it changes from outside (travel, new axes, fast travel) is taken over at the next frame.
import { sub, add, len } from './math.js';
import { FlightDynamics } from './FlightDynamics.js';

const arr = (v) => [v.x, v.y, v.z], arr4 = (q) => [q.x, q.y, q.z, q.w];
const put = (v, a) => { v.x = a[0]; v.y = a[1]; v.z = a[2]; if (a.length > 3) v.w = a[3]; };

/**
 * The game's body as the simulation wants it. turns: the game's axes turn with this world (main.js: body.def.name === turning.def.name);
 * rate: rateOf(body.def). East is +Z at longitude 0 in the game's axes, so the turn is about -Y.
 */
export const fromGame = (b, { turns = false, rate = 7.2921159e-5 } = {}) => ({
  name: b.name, R: b.R, mu: b.gravity * b.R * b.R, pos: [0, 0, 0], def: b.def, spins: true,
  omega: turns ? [0, -rate, 0] : [0, 0, 0],
  J2: b.J2 || b.def.shape?.[3] || 0,
});

export function attach(ship) {
  let flight = null;
  return {
    get flight() { return flight; },
    /**
     * body: from fromGame(). opts.centre: where that body is now in the game's world (body.pos), needed every frame because worlds move.
     * opts: { centre, ground: (p from the centre) => {r, n: [..], liquid}, environment, config }.
     */
    update(dt, input, body, opts) {
      const c = arr(opts.centre), at = () => sub(arr(ship.pos), c);
      if (flight && opts.config && flight.config !== opts.config) flight = null; // another ship
      if (!flight) flight = new FlightDynamics({ body, ground: opts.ground, environment: opts.environment, config: opts.config, thermal: opts.thermal, p: at(), v: arr(ship.vel), q: arr4(ship.q) });
      // Did someone else move it since we wrote it?
      const moved = len(sub(at(), flight.p)) > 0.05 + 1e-15 * len(c);
      const spun = arr4(ship.q).some((v, i) => Math.abs(v - flight.q[i]) > 1e-5), pushed = len(sub(arr(ship.vel), flight.v)) > 0.01;
      if (moved || spun || pushed) { flight.p = at(); flight.v = arr(ship.vel); flight.q = arr4(ship.q); flight.prev = { p: [...flight.p], q: [...flight.q] }; if (moved) flight.gear.reset(); }
      if (body.name !== flight.body.name) flight.setBody(body); else Object.assign(flight.body, { omega: body.omega, mu: body.mu });
      if (opts.ground !== undefined) flight.ground = opts.ground;
      if (opts.environment) flight.environment = opts.environment;
      flight.advance(dt, input);
      put(ship.pos, add(c, flight.p)); put(ship.vel, flight.v); put(ship.q, flight.q);
      return flight;
    },
    /** Where to draw: interpolated, from the centre of the body. */
    render() { return flight?.render(); },
  };
}
