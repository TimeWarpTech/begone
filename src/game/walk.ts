// On foot, and the key that gets you in and out.

import { Quaternion, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { byShip, crystalId, facing, GEAR, player, ship, shipLocal, underBelly, underHull } from '#game/actors.ts';
import { crystals } from '#game/crystals.ts';
import { keep, key, opts, pressed, sound } from '#game/input.ts';
import { fmtP, say, the } from '#game/messages.ts';
import { arcade, diving, pilot, reef } from '#game/rig.ts';
import { endDrive } from '#game/shipDrive.ts';
import { astro } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { nearStop, useStop } from '#game/surroundings.ts';
import { diveStep } from '#game/swim.ts';
import { boardTrain, leaveTrain, parked, traffic, trains } from '#game/transit.ts';
import type { Body } from '#game/types.ts';
import { dot, ease, flat, look, must, rot, tangent } from '#game/util.ts';
import { boardCar, car, leaveCar, nearCar } from '#game/vehicles.ts';
import { startBlend } from '#game/view.ts';
import { city, home, sea, solidsOf, standOn, tunnels, walls } from '#game/worlds.ts';
import { paces, stepLength } from '#life/personShape.ts';
import { DIM } from '#ship/shipLayout.ts';
import { light as seaLight, pressure as seaPressure } from '#water/ocean.ts';

export let visited: Set<Body>;

export const zoneLight = (d: number) => {
  const k = seaLight(d)[2] * 100;
  return k > 0.5 ? `${Math.round(k)}% of the light` : k > 1e-9 ? 'Almost no light' : 'No sunlight';
};
let dipped = false;
let stroke = 0;
let touched = true;
export function stir() {
  const R = sea.ripples;
  if (!R) return;
  const t = sea.t,
    from = (p: Vector3) => p.subtract(home.pos),
    foot = state.mode === 'foot';
  if (foot && car?.on && car.T.water) {
    if (car.grounded) R.craft('car', from(car.pos), car.f, Math.abs(car.speed), car.T.w * 2, t);
  }
  const swims = foot && !car?.on && player.planet === home && player.swim;
  if (swims) {
    const p = from(player.pos),
      v = player.v.length();
    if (!dipped) R.splash(p, t, 0.12, 1.4);
    R.craft('me', p, player.face, v, 0.6, t);
    if (v > 1 && t > stroke) {
      stroke = t + 0.8;
      R.splash(p.add(player.face.scale(0.6)), t, 0.03, 0.9);
    }
  }
  dipped = swims;
  if (state.mode === 'ship') {
    const p = from(ship.pos),
      r = p.length(),
      g = r - home.R < 60 ? home.ground(p.scale(1 / r)) : null,
      over = g?.liquid ? r - g.r : 1e9;
    if (ship.landed) {
      if (!touched && over < 6) R.splash(p, t, 0.3, 3);
    } else if (over < 40) R.hover('ship', p, 10, Math.max(0, over), t);
    touched = ship.landed;
  }
}
export function updatePlayer(dt: number) {
  const P = player.planet,
    rel = player.pos.subtract(P.pos);
  let r = rel.length(),
    up = rel.scale(1 / r);
  const G = must(P.pull?.(up, r));
  const ax = key('ArrowRight') - key('ArrowLeft'),
    ay = key('ArrowDown') - key('ArrowUp');
  player.heading = rot(tangent(player.heading, up), Quaternion.RotationAxis(up, state.mx * 0.0024 + ax * dt * 2));
  player.pitch = clamp(player.pitch + state.my * 0.0022 + ay * dt * 1.4, -1.5, 1.35);
  const right = Vector3.Cross(up, player.heading),
    move = player.heading.scale(key('KeyW') - key('KeyS')).add(right.scale(key('KeyD') - key('KeyA')));
  const push = Math.min(1, move.length()),
    moving = push > 0.1;
  if (moving) move.normalize();
  const run = key('ShiftLeft', 'ShiftRight'),
    go = paces(astro.size.H, arcade()),
    speed = player.swim ? go.swim : run ? go.run : go.walk;
  player.v = Vector3.Lerp(flat(player.v, up), move.scale(speed * push), ease(player.grounded ? 12 : 3, dt));
  player.jet = false;
  if (key('Space') && !(player.deep > 0)) {
    if (player.grounded && pressed.has('Space')) {
      player.vr = 3.2;
      player.grounded = false;
    } else if (!player.grounded && player.fuel > 0 && player.vr < 9) {
      player.jet = true;
      player.chute = false;
      player.vr += (G + 14) * dt;
      player.fuel = Math.max(0, player.fuel - dt * 0.35);
    }
  }
  if (player.grounded) player.fuel = Math.min(1, player.fuel + dt * 0.8);
  // Fall with this planet's gravity against this planet's air: about 200 km/h at most on Earth, without limit on the Moon.
  player.vr -= G * dt;
  {
    const slow = (player.chute ? 0.3 : 0.00265) * P.air(r - P.R).rho * player.vr * player.vr * dt;
    player.vr -= Math.sign(player.vr) * Math.min(Math.abs(player.vr) * 0.5, slow);
  }
  const local = rel.add(player.v.scale(dt));
  for (const n of P === home ? [...must(P.propTiles), ...city.groves] : must(P.propTiles))
    for (const s of solidsOf(n)) {
      const lx = local.x - must(n.C).x,
        ly = local.y - must(n.C).y,
        lz = local.z - must(n.C).z;
      for (let i = 0; i < s.length; i += 4) {
        const dx = lx - s[i],
          dy = ly - s[i + 1],
          dz = lz - s[i + 2],
          min = s[i + 3] + 0.35;
        if (dx * dx + dy * dy + dz * dz < min * min + 6) {
          const d = new Vector3(dx, dy, dz),
            t = flat(d, up),
            l = t.length();
          if (l < min && l > 1e-4 && dot(d, up) < 3.5) local.addInPlace(t.scale((min - l) / l));
        }
      }
    }
  // Only the landing legs and the ramp stand in the way; there is room to walk under the rest.
  if (ship.body === P && ship.landed && !ship.afloat) {
    const q = shipLocal(P.pos.add(local));
    if (q.y < -1 && q.y > -7 && underHull(q)) {
      let x = q.x,
        z = q.z;
      for (const w of state.craftNow.wheels) {
        const dx = x - w.at[0],
          dz = z - w.at[2],
          d = Math.hypot(dx, dz),
          min = w.r + 0.6;
        if (d < min && d > 1e-4) {
          x += (dx / d) * (min - d);
          z += (dz / d) * (min - d);
        }
      }
      if (x > -7.3 && x < -3 && Math.abs(z - DIM.board[2]) < 0.95) z = DIM.board[2] + (z < DIM.board[2] ? -0.95 : 0.95);
      local.addInPlace(rot(new Vector3(x - q.x, 0, z - q.z), ship.q));
    }
  }
  if (P === home) {
    const feet = r;
    for (let i = 0; i < 2; i++) {
      const p = walls(local, feet, feet + 0.7, feet + astro.size.H, 0.3);
      if (p) local.addInPlace(p);
    }
  }
  if (P === home) {
    const q = trains.push(local, 0.4) ?? traffic.push(local, 0.35) ?? parked.push(local, 0.35);
    if (q) local.addInPlace(q);
    const p = tunnels.hold(local, r, 0.4);
    if (p) local.addInPlace(p);
  }
  up = local.normalizeToNew();
  const g = standOn(P, up, r + 0.7, true),
    floor = g.r - (g.liquid ? astro.size.H * 0.78 : 0);
  const before = r;
  r += player.vr * dt;
  // In the sea you can go under: Shift (or C) down, Space up.
  const dive =
    P === home && g.liquid
      ? diveStep(
          { r: player.deep > 0 ? before : r, speed: player.sink },
          { float: floor, bed: bedUnder(P, up, g.r, before) },
          { down: key('ShiftLeft', 'ShiftRight', 'KeyC') > 0, up: key('Space') > 0 },
          dt,
        )
      : null;
  if (dive) {
    r = dive.r;
    player.vr = 0;
  }
  player.sink = dive?.speed ?? 0;
  player.deep = dive ? Math.max(0, floor - dive.r) : 0;
  if (g.tunnel && r > g.tunnel.top - astro.size.H - 0.12) {
    r = g.tunnel.top - astro.size.H - 0.12;
    player.vr = Math.min(0, player.vr);
  }
  if (ship.body === P && ship.landed) {
    const q = shipLocal(P.pos.add(up.scale(r))),
      head = -2.1 - astro.size.H;
    if (q.y > head && q.y < -2.6 && underBelly(q)) {
      r = Math.max(floor, r - (q.y - head));
      player.vr = Math.min(0, player.vr);
    }
  } // the belly overhead
  if (!dive && (r <= floor || (player.grounded && r - floor < 0.8))) {
    if (player.vr < -9) sound.thud();
    r = floor;
    player.vr = 0;
    player.grounded = true;
    player.chute = false;
  } else player.grounded = false;
  player.swim = g.liquid && r - floor < 0.3;
  player.pos = P.pos.add(up.scale(r));
  player.up = up;
  if (moving) player.face = Vector3.Lerp(tangent(player.face, up), move, ease(10, dt));
  player.face = tangent(player.face, up);
  astro.root.rotationQuaternion = look(player.face, up);
  const v = player.v.length();
  player.step += (v * dt * Math.PI) / stepLength(v, astro.size.H);
  astro.walk(player.step, v, !player.grounded && !player.swim);
  astro.jets.forEach((j) => {
    j.setEnabled(player.jet);
    j.scaling.y = 0.7 + Math.random() * 0.6;
  });
  gather(P);
}
/** The floor of the sea under someone in the water, from the centre of the world: the reef where it is drawn, else the map. */
function bedUnder(P: Body, up: Vector3, top: number, feet: number) {
  const on = reef.standAt(up, feet - P.R + 0.4);
  return on === null ? top - diving.depth(up) : Math.min(top, P.R + on);
}
export function gather(P: Body) {
  for (const c of crystals)
    if (!c.taken && c.planet === P && Vector3.Distance(c.pos, player.pos) < 4.5) {
      c.taken = true;
      opts.taken = crystals.filter((q) => q.taken).map(crystalId);
      keep();
      c.node.setEnabled(false);
      sound.chime();
      const left = crystals.filter((q) => !q.taken).length,
        here = crystals.filter((q) => !q.taken && q.sys === state.sysId).length;
      say(
        left ? `${P.name} crystal collected` : 'Every crystal collected',
        left
          ? here
            ? `${left} to go`
            : state.sysId
              ? `${left} left in the solar system`
              : `${left} left`
          : 'You have been all over the solar system. Now the stars',
        6000,
      );
    }
}
export function interact() {
  if (ship.dead) return;
  if (state.ride) {
    leaveTrain();
    return;
  }
  if (state.mode === 'foot' && car?.on) {
    leaveCar();
    return;
  }
  const door = state.mode === 'foot' && player.planet === home && trains.door(player.pos.subtract(home.pos));
  if (door) {
    boardTrain(door);
    return;
  }
  if (state.mode === 'foot' && car && nearCar()) {
    boardCar();
    return;
  }
  const stop = state.mode === 'foot' && !byShip(player.pos) && nearStop();
  if (stop) {
    useStop(stop);
    return;
  }
  if (state.mode === 'foot') {
    if (!byShip(player.pos)) return;
    state.mode = 'ship';
    astro.root.setEnabled(false);
    state.camQ = ship.q.clone();
    startBlend();
    sound.click();
    return;
  }
  const P = ship.body;
  if (ship.rock > 0) {
    say('Nowhere to land', 'There is only rock around you', 2500);
    return;
  }
  if (ship.landed && ship.onBed) {
    say(
      'Stay inside',
      `The water presses with ${fmtP(seaPressure(ship.deep))}. The deepest dive with air tanks was 332 m`,
      4000,
    );
    return;
  }
  if (ship.landed) {
    // Step out on a side that is level with the ship, which matters on a roof.
    const feet = Vector3.Distance(ship.pos, P.pos) - GEAR,
      sides = [
        [DIM.board[0], DIM.board[2]],
        [9, 10.2],
        [-7, 15],
        [7, 15],
        [0, 23],
        [-13, 1],
        [13, 1],
        [0, -19],
        [-9, -16],
        [9, -16],
        [-4, 2],
        [4, 2],
      ].map(([x, z]) => {
        const d = ship.pos
          .add(rot(new Vector3(x, 0, z), ship.q))
          .subtract(P.pos)
          .normalize();
        return { d, g: standOn(P, d, feet + 1) };
      }),
      { d, g } =
        sides.find((s) => Math.abs(s.g.r - feet) < 2.5 && !(P === home && city.inside(s.d, feet + 1.2))) ??
        sides.reduce((a, b) => (Math.abs(b.g.r - feet) < Math.abs(a.g.r - feet) ? b : a));
    Object.assign(player, {
      planet: P,
      pos: P.pos.add(d.scale(g.r)),
      up: d,
      v: Vector3.Zero(),
      vr: 0,
      heading: facing(P.pos.add(d.scale(g.r)), d),
      face: facing(P.pos.add(d.scale(g.r)), d),
      pitch: 0.06,
      grounded: true,
    });
    state.mode = 'foot';
    astro.root.setEnabled(true);
    state.cockpit = false;
    startBlend();
    sound.click();
  } else if (P.landable && ship.alt < P.R * 4) {
    ship.nav = ship.face = null;
    endDrive();
    ship.safety = true;
    if (!ship.auto) ship.spot = null;
    // Close and slow it comes down on the lift thrusters at once. From higher up the autopilot brings it near first.
    if (ship.phys && ship.alt < 1500 && ship.vel.length() < 200) {
      ship.off = false;
      pilot.land();
    } else ship.auto = true;
    say(`Landing on ${the(P)}`, '', 2000);
  } else say(P.landable ? 'Get closer to land' : `There is no ground to land on here`, '', 2500);
}

export function initWalk() {
  visited = new Set<Body>([home]);
}
