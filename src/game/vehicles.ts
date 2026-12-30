// Cars, boats and planes, and calling the ship.
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { fmt } from '#core/units.ts';
import { GEAR, player, ship, shipLocal } from '#game/actors.ts';
import { key, pressed, sound } from '#game/input.ts';
import { say } from '#game/messages.ts';
import { scene } from '#game/render.ts';
import { begin } from '#game/session.ts';
import { astro } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { parked, traffic, trains } from '#game/transit.ts';
import { openSpot } from '#game/travel.ts';
import type { Body } from '#game/types.ts';
import { dot, FWD, flat, look, must, rot, tangent } from '#game/util.ts';
import { startBlend } from '#game/view.ts';
import { gather, interact } from '#game/walk.ts';
import { city, home, sea, solidsOf, standOn, streets, tunnels, walkable, walls } from '#game/worlds.ts';
import type { RideGround, RideName } from '#ship/types.ts';
import { TYPES, Vehicle } from '#ship/vehicles.ts';

export const RIDES = Object.keys(TYPES) as RideName[];
export const vehicle = () => car;
export let car: Vehicle | null = null;
let look2 = 0;
export const carGap = (): number => (car && car.P === player.planet ? Vector3.Distance(player.pos, car.pos) : 1e12);
export const nearCar = () => carGap() < must(car).T.len * 0.6 + 3 && carGap() < Vector3.Distance(player.pos, ship.pos);
export const dropCar = () => {
  if (car) {
    car.dispose();
    car = null;
    look2 = 0;
  }
};
export function boardCar() {
  const c = must(car);
  c.on = true;
  look2 = 0;
  player.pitch = 0.12;
  player.v.setAll(0);
  c.grounded = true;
  astro.jets.forEach((j) => {
    j.setEnabled(false);
  });
  startBlend();
  sound.click();
}
export function leaveCar() {
  const c = must(car),
    P = c.P as Body,
    high = c.alt > 4,
    up = c.pos.subtract(P.pos).normalize(),
    right = Vector3.Cross(up, c.f),
    r = Vector3.Distance(c.pos, P.pos);
  let d = up;
  if (!high)
    for (const s of [1, -1, 1.8, -1.8]) {
      d = c.pos
        .add(right.scale(s * (c.T.w + 1)))
        .subtract(P.pos)
        .normalize();
      if (!(P === home && city.inside(d, r + 1))) break;
    }
  if (P === home && !high) {
    const p = tunnels.hold(d.scale(r), r, 0.4);
    if (p) d = d.scale(r).add(p).normalize();
  }
  const g = standOn(P, d, r + 1.2, true);
  Object.assign(player, {
    planet: P,
    up: d,
    pos: P.pos.add(d.scale(high ? r : Math.max(g.r, g.r))),
    v: high ? c.f.scale(Math.min(30, c.speed)) : Vector3.Zero(),
    vr: high ? c.vr : 0,
    heading: c.f.clone(),
    face: c.f.clone(),
    pitch: 0.1,
    grounded: !high,
    chute: high && P.air(r - P.R).rho > 0.01,
  });
  astro.root.setEnabled(true);
  c.on = false;
  c.speed = 0;
  c.throttle = 0;
  startBlend();
  sound.click();
  if (high) {
    dropCar();
    say(
      player.chute ? 'Parachute open' : 'Falling',
      player.chute ? '' : 'There is no air to slow you down. Use the jetpack',
      3000,
    );
  }
}
export function crash(why = 'Try again: press G for another one') {
  const name = must(car).T.name;
  must(car).alt = 0;
  leaveCar();
  dropCar();
  player.vr = 5;
  player.grounded = false;
  sound.boom();
  state.shakeAmt = 0.9;
  say(`${name} wrecked`, why, 4000);
}
/** Pushes something out of trees, walls and the parked ship. Returns the direction it was pushed, or null. */
function bump(P: Body, local: Vector3, r: number, w: number) {
  const up = local.normalizeToNew(),
    start = local.clone(),
    half = Math.min(w, 2.2);
  for (const n of P === home ? [...must(P.propTiles), ...city.groves] : must(P.propTiles))
    for (const s of solidsOf(n)) {
      const lx = local.x - must(n.C).x,
        ly = local.y - must(n.C).y,
        lz = local.z - must(n.C).z;
      for (let i = 0; i < s.length; i += 4) {
        const dx = lx - s[i],
          dy = ly - s[i + 1],
          dz = lz - s[i + 2],
          min = s[i + 3] + half * 0.8;
        if (dx * dx + dy * dy + dz * dz < min * min + 9) {
          const d = new Vector3(dx, dy, dz),
            t = flat(d, up),
            l = t.length();
          if (l < min && l > 1e-4 && dot(d, up) < 4) local.addInPlace(t.scale((min - l) / l));
        }
      }
    }
  if (ship.body === P) {
    const q = shipLocal(P.pos.add(local));
    if (Math.abs(q.y) < 8) {
      const dz = q.z - clamp(q.z, -10, 15),
        d = Math.hypot(q.x, dz),
        min = 3.5 + half;
      if (d < min && d > 1e-4) local.addInPlace(rot(new Vector3(q.x, 0, dz).scale((min - d) / d), ship.q));
    }
  }
  if (P === home)
    for (let i = 0; i < 2; i++) {
      const p = walls(local, r, r + 0.9, r + 1.7, half);
      if (p) local.addInPlace(p);
    }
  if (P === home) {
    const q = trains.push(local, half) ?? traffic.push(local, half) ?? parked.push(local, half);
    if (q) local.addInPlace(q);
    const p = tunnels.hold(local, r, half);
    if (p) local.addInPlace(p);
  }
  const d = local.subtract(start);
  return d.lengthSquared() > 1e-8 ? d.normalize() : null;
}
export function updateCar(dt: number) {
  const car = must(vehicle()),
    P = car.P as Body,
    T = car.T,
    air = T.kind !== 'ground',
    side = key('KeyD') - key('KeyA') || key('ArrowRight') - key('ArrowLeft');
  car.pushing = key('KeyW') > 0;
  const k = {
    gas: key('KeyW') - key('KeyS'),
    turn: side,
    up: key('Space') - key('KeyC'),
    tilt: key('ArrowUp') - key('ArrowDown') - key('Space') + key('KeyC'),
    boost: key('ShiftLeft', 'ShiftRight') > 0,
    brake: key('Space') > 0,
    hop: pressed.has('Space'),
    mx: state.mx * 0.0024,
    my: state.my * 0.0022,
  };
  const event = car.step(dt, k, {
    stand: (d: Vector3, r: number) => standOn(P, d, r, T.kind !== 'plane' && !T.water),
    grav: (d: Vector3, r: number) => must(P.pull?.(d, r)),
    rho: (r: number) => P.air(r - P.R).rho,
    road: (d: Vector3) =>
      P === home &&
      (streets.kind(d) === 1 ||
        !!tunnels.at(d, Vector3.Distance(car.pos, P.pos) + 1) ||
        city.deck(d, Vector3.Distance(car.pos, P.pos) + 1) > 0),
    block: (local: Vector3, r: number, w: number) => bump(P, local, r, w),
  });
  player.pos = car.pos;
  player.up = car.pos.subtract(P.pos).normalize();
  player.grounded = car.grounded;
  player.planet = P;
  if (!air) {
    look2 += state.mx * 0.0024;
    if (!state.mx && Math.abs(car.speed) > 3) look2 *= Math.exp(-dt * 1.4);
    look2 = Math.atan2(Math.sin(look2), Math.cos(look2));
    player.pitch = clamp(player.pitch + state.my * 0.0022, -0.3, 1.2);
  } else look2 = 0;
  player.heading = rot(tangent(car.f, player.up), Quaternion.RotationAxis(player.up, look2));
  player.face = car.f;
  if (event === 'crash') {
    crash();
    return;
  }
  if (event === 'hit' || event === 'land') {
    sound.thud();
    state.shakeAmt = Math.max(state.shakeAmt, 0.35);
  }
  if (event === 'hop') sound.click();
  if (event === 'water' && !air) say('Too deep', 'Take the boat, or look for a bridge', 1800);
  if (event === 'shore')
    say(sea.icy > 0.02 ? 'Ice in the way' : 'Too shallow', sea.icy > 0.02 ? 'Look for open water' : '', 1500);
  if (event === 'thin')
    say('The air is too thin', `${T.kind === 'plane' ? 'Wings' : 'This'} cannot lift off here`, 2500);
  gather(P);
}
const buried = () => {
  if (state.mode !== 'foot' || player.planet !== home) return false;
  const v = player.pos.subtract(home.pos),
    l = v.length(),
    t = tunnels.at(v.scale(1 / l), l + 0.5);
  if (!t || t.g - l < 1) return false;
  say('No room down here', 'Leave the tunnel first', 2500);
  return true;
};
export function getIn(type: RideName) {
  begin();
  if (buried()) return;
  if (ship.dead || state.warp) return;
  const T = TYPES[type];
  if (state.mode === 'ship') {
    if (
      T.water &&
      !ship.landed &&
      ship.body === home &&
      ship.alt < 3000 &&
      home.ground(ship.pos.subtract(home.pos).normalize()).liquid
    ) {
      const u = ship.pos.subtract(home.pos).normalize(),
        f = tangent(rot(FWD, ship.q), u);
      Object.assign(ship, { vel: Vector3.Zero(), throttle: 0, coast: false, nav: null, auto: false });
      state.mode = 'foot';
      Object.assign(player, {
        planet: home,
        up: u,
        pos: home.pos.add(u.scale(home.ground(u).r)),
        v: Vector3.Zero(),
        vr: 0,
        heading: f,
        face: f,
        grounded: true,
        chute: false,
      });
      state.cockpit = false;
    } else if (!ship.landed) {
      say('Land first', 'Press E to land', 2500);
      return;
    } else interact();
  }
  if (car?.on) {
    if (car.alt > 4) {
      say('Land first', '', 2000);
      return;
    }
    leaveCar();
  }
  const P = player.planet,
    r = Vector3.Distance(player.pos, P.pos),
    up = player.up,
    f = tangent(player.heading, up),
    right = Vector3.Cross(up, f),
    off = (a: number, m: number) =>
      player.pos
        .subtract(P.pos)
        .add(f.scale(Math.cos(a) * m))
        .add(right.scale(Math.sin(a) * m))
        .normalize();
  if (T.kind !== 'ground' && P.air(r - P.R).rho < 0.003) {
    say('No air here', `A ${T.name.toLowerCase()} needs air to fly`, 3500);
    return;
  }
  let spot: { d: Vector3; g: RideGround } | null = null;
  for (let i = 0; i < 260 && !spot; i++) {
    const m = T.water ? 6 * 1.026 ** i : 4 + T.len * 0.4 + i * 0.16,
      d = off(i * 2.4 * (i ? 1 : 0), m),
      g = standOn(P, d, r + 1.5);
    if (T.water) {
      const q = [0, 1.57, 3.14, 4.71].every(
        (a) =>
          standOn(
            P,
            d
              .add(f.scale((Math.cos(a) * 7) / P.R))
              .add(right.scale((Math.sin(a) * 7) / P.R))
              .normalize(),
            1e9,
          ).liquid,
      );
      if (g.liquid && q) spot = { d, g };
    } else if (
      !g.liquid &&
      dot(g.n, d) > 0.82 &&
      (P !== home || city.room(d, 8) > Math.min(T.w, 4.5) + 0.6) &&
      Math.abs(g.r - r) < 6 &&
      (ship.body !== P || Vector3.Distance(P.pos.add(d.scale(g.r)), ship.pos) > 22 + T.len)
    )
      spot = { d, g };
  }
  if (!spot) {
    say(
      T.water ? 'No water nearby' : 'No room here',
      T.water ? 'Go closer to the sea, a lake or a river' : 'Find a more open place',
      3500,
    );
    return;
  }
  dropCar();
  car = new Vehicle(scene, type, P, P.pos.add(spot.d.scale(spot.g.r)), tangent(f, spot.d));
  car.n = spot.g.n.clone();
  boardCar();
  say(
    T.name,
    {
      ground: T.water ? 'W and S to go, A and D to steer' : 'W and S to go, A and D to steer, Shift for more speed',
      plane: 'Hold W for power, then Space to lift the nose',
      hover: 'Space goes up, C goes down, W goes forward',
    }[T.kind],
    4500,
  );
}
/** The ship flies itself to a free spot beside you. */
export function callShip() {
  begin();
  if (buried()) return;
  if (state.mode === 'ship' || ship.dead) return;
  const P = player.planet,
    d0 = player.pos.add(player.heading.scale(34)).subtract(P.pos).normalize(),
    s = P === home ? openSpot(d0, player.heading) : { d: walkable(P).findSpot(d0, 25 / P.R, Math.random, -1e9) };
  const g = s && P.ground(s.d);
  // At sea the ship hovers and takes you on board.
  if (!g || g.liquid) {
    dropCar();
    player.chute = false;
    state.mode = 'ship';
    astro.root.setEnabled(false);
    const u = player.up;
    Object.assign(ship, {
      ref: undefined,
      pos: P.pos.add(u.scale(P.ground(u).r + 70)),
      vel: Vector3.Zero(),
      q: look(tangent(player.heading, u), u),
      landed: false,
      coast: false,
      auto: false,
      nav: null,
      face: null,
      drive: null,
      throttle: 0,
      body: P,
      hull: 1,
    });
    state.camQ = ship.q.clone();
    startBlend();
    say('Your ship picked you up', '', 2500);
    return;
  }
  Object.assign(ship, {
    ref: undefined,
    pos: P.pos.add(must(s).d.scale(g.r + GEAR)),
    vel: Vector3.Zero(),
    q: look(tangent(player.heading, g.n), g.n),
    landed: true,
    coast: false,
    auto: false,
    nav: null,
    face: null,
    drive: null,
    throttle: 0,
    body: P,
    hull: 1,
  });
  sound.warpDown();
  say('Your ship is here', fmt(Vector3.Distance(ship.pos, player.pos)) + ' away', 2500);
}
