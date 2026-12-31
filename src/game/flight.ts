// The ship in one frame: flown by forces, or by the invented drives.
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { turning } from '#core/clock.ts';
import { follow, lead, loose } from '#core/frame.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import type { Triple } from '#core/types.ts';
import { fmt } from '#core/units.ts';
import { arcadeSpeeds, arcadeStep, blendSet, capSet, handover, warpSpeed } from '#flight/arcade.ts';
import { configOf } from '#flight/config.ts';
import { fastDrive, spaceLine } from '#flight/drive.ts';
import { GEAR, restOn, ship } from '#game/actors.ts';
import { mark } from '#game/celestial.ts';
import { crystals } from '#game/crystals.ts';
import { destroy } from '#game/death.ts';
import { deep, deepRoom, OUT_LY } from '#game/deepSpace.ts';
import { FLOOR, goalOf, heatLimit, hullPhysics } from '#game/hull.ts';
import { key, opts, pressed, sound } from '#game/input.ts';
import { fmtP, say, the } from '#game/messages.ts';
import { arcade, ocean, pilot } from '#game/rig.ts';
import {
  CHARGE,
  endDrive,
  engines,
  flashNow,
  forcesAir,
  forcesGround,
  freeFall,
  fromForces,
  toForces,
} from '#game/shipDrive.ts';
import { state } from '#game/state.ts';
import { openSpot, plateNear } from '#game/travel.ts';
import type { Body, Standing } from '#game/types.ts';
import { dot, ease, FWD, flat, look, must, RIGHT, rot, tangent, UP } from '#game/util.ts';
import { visited } from '#game/walk.ts';
import { city, home, nearest, places, pullOf, radiusOf, sea, standOn, star } from '#game/worlds.ts';
import type { RideGround } from '#ship/types.ts';
import { LY, WARP_MAX } from '#space/cosmos.ts';
import { SEA_CRUISE, SEA_FAST, pressure as seaPressure } from '#water/ocean.ts';
import type { SeaGround } from '#water/types.ts';
import { digSpeed, inside as earthInside } from '#world/deep.ts';
import { rateOf } from '#world/spin.ts';
import { lonLatOf } from '#world/terrain.ts';

/** Flight by forces: engines, wings, lift thrusters and landing gear. */
function fly6(dt: number, active: boolean, body: Body, up: Vector3, _r: number, g: RideGround) {
  toForces(body, ship.h);
  if (ship.landed) {
    // Parked, nothing is simulated. It stays on the ground while the ground takes its final shape.
    ship.afloat = !!g.liquid;
    const rest = ship.restAlt ?? restOn(g);
    if (Math.abs(ship.alt - rest) > 0.6) ship.pos = body.pos.add(up.scale(g.r + rest));
    if (g.liquid && body === home)
      ship.pos = body.pos.add(up.scale(sea.lift({ r: g.r, n: up } as SeaGround, up).r + restOn(g))); // afloat: up and down with the waves
  }
  if (ship.off && active && (key('Space') || key('KeyW'))) {
    ship.off = false;
    pilot.memo.assist = true;
  }
  body.turns ??= body.def.type === 'sun' || body.def.type === 'hole' ? 0 : rateOf(body.def);
  const step = pilot.step(dt, {
    body,
    turns: !state.sysId && body.def.name === turning.def.name,
    rate: body.turns,
    free: ship.ref === null && body === star(),
    pull: (u: Triple, d: number) => pullOf(body, new Vector3(u[0], u[1], u[2]), d),
    centre: body.pos,
    agl: ship.alt - GEAR,
    ground: body.landable ? forcesGround(body) : null,
    environment: forcesAir,
    config: configOf(state.craftNow),
    active,
    key,
    pressed,
    stick: ship,
    safety: ship.safety && !ship.off,
  });
  const f = pilot.flight;
  ship.throttle = f && !step.parked ? f.controller.throttle : 0;
  ship.boost +=
    ((active && key('ShiftLeft', 'ShiftRight') && ship.throttle > 0.05 ? 1 : 0) - ship.boost) * ease(2.5, dt);
  ship.turboK += ((active && ship.turbo && ship.boost > 0.3 ? 1 : 0) - ship.turboK) * ease(3, dt);
  ship.face = null;
  ship.homing = false;
  if (step.parked) return;
  if (ship.landed) ship.restAlt = undefined;
  for (const e of step.events) {
    const hard = e.type === 'crash';
    if (hard && !ship.safety) {
      destroy('impact', body, e.speed);
      return;
    }
    if (hard || e.speed > 2.5) {
      sound.thud();
      state.shakeAmt = Math.max(state.shakeAmt, clamp(e.speed / 25, 0.15, 0.6));
    }
    if (hard) level(body, true);
  }
  const d = ship.pos.subtract(body.pos),
    at = d.length();
  const u = d.scale(1 / at);
  // With safety on it never stays on its back.
  if (ship.safety && body.landable && must(f).onGround && ship.vel.length() < 2 && dot(rot(UP, ship.q), u) < 0.5)
    level(body, true);
  if (body === home && at - home.R < 3000 + Math.max(0, ship.alt)) {
    // Walls stop the ship. With safety off, hitting one at speed destroys it.
    const p = ship.alt < 1500 ? city.push(u, at - GEAR + 2.5, at + 3, 9) : null;
    if (p) {
      const w = p.normalizeToNew(),
        into = -dot(ship.vel, w);
      if (!ship.safety && into > 35) {
        destroy('wall', body, ship.vel.length());
        return;
      }
      ship.pos.addInPlace(p);
      if (into > 0) {
        ship.vel.addInPlace(w.scale(into));
        if (into > 12) {
          state.shakeAmt = Math.max(state.shakeAmt, 0.4);
          sound.thud();
        }
      }
    }
  }
  if (body.def.type === 'hole') {
    const k = at / body.R;
    if (k < 4) ship.vel.addInPlace(u.scale(-body.R * 0.5 * smooth(4, 1, k) * dt * 1.9));
    if (k < 1.03) {
      state.warp = 0.001;
      sound.boom();
    }
  }
  ship.afloat = !!must(f).wet;
  if (step.landed) {
    const under = standOn(body, u, at - GEAR + 1);
    ship.restAlt = at - under.r;
    ship.onBed = false;
    sound.thud();
    if (!visited.has(body)) {
      visited.add(body);
      say(`Welcome to ${the(body)}`, body.facts, 7000);
    }
  }
}
/** Stands the ship level on its gear (with safety on, after a knock that would have left it on its side). */
function level(body: Body, still: boolean) {
  const u = ship.pos.subtract(body.pos).normalize(),
    under = standOn(body, u, Vector3.Distance(ship.pos, body.pos) - GEAR + 1.5);
  ship.pos = body.pos.add(u.scale(Math.max(under.r + restOn(under), Vector3.Distance(ship.pos, body.pos))));
  ship.q = look(tangent(rot(FWD, ship.q), under.n), under.n);
  if (still) ship.vel.setAll(0);
  const landing = pilot.landing;
  pilot.reset();
  if (landing) pilot.land(); // a knock does not call off the landing
}
export function updateShip(dt: number, active: boolean) {
  if (ship.dead) return;
  const body = nearest(ship.pos),
    rel = ship.pos.subtract(body.pos),
    r = Math.max(1, rel.length()),
    up = rel.scale(1 / r),
    type = body.def.type;
  if (body !== ship.body) ship.body = body;
  if (ship.landed) ship.ref = body;
  else follow(ship, body);
  const top = body === home && r < home.R + (ship.dig ? 9000 : 500) && !ship.landed ? home.ground(up) : null;
  ship.deep =
    top && r < top.r && ((top.liquid && (!ship.phys || top.r - r > 1.2)) || (ship.deep > 0 && ocean.depth(up) > 3))
      ? top.r - r
      : ship.landed && ship.onBed && body === home
        ? Math.max(0.01, home.ground(up).r - r)
        : 0;
  // Under the ground: only with the digger on, and only here on Earth.
  const crust = top && (ship.dig || ship.rock > 0) ? (top.liquid ? ocean.floor(up).r : top.r) : 0,
    was = ship.rock > 0;
  ship.rock = r < crust ? crust - r : 0;
  if (ship.rock) ship.deep = 0;
  if (was !== ship.rock > 0 && Math.abs(r - (crust || home.R)) < 2e4) bored(was, top);
  const rock = ship.rock > 0,
    wet = ship.deep > 0,
    g: Standing = wet ? ocean.floor(up) : rock ? { r: crust, n: up, liquid: false } : standOn(body, up, r - GEAR + 1);
  ship.alt = rock ? ship.rock : r - g.r;
  ship.h = r - radiusOf(body, up);
  const thr = active ? key('KeyW') - key('KeyS') : 0,
    lift = active ? key('Space') - key('KeyC') : 0;
  if (active) {
    ship.sx = clamp(ship.sx + state.mx * 0.0022, -1, 1);
    ship.sy = clamp(ship.sy + state.my * 0.0022, -1, 1);
    const ax = key('ArrowRight') - key('ArrowLeft'),
      ay = key('ArrowDown') - key('ArrowUp');
    if (ax) ship.sx += (ax - ship.sx) * ease(4, dt);
    if (ay) ship.sy += (-ay - ship.sy) * ease(4, dt);
  }
  const back = Math.exp(-dt * 1.3);
  ship.sx *= back;
  ship.sy *= back;
  hullPhysics(dt, body, ship.h, ship.vel.length());
  if (ship.dead) return;

  // The invented drives keep their own motion. Everything else goes by forces.
  // Coming into the air faster than the forces may take over, the invented drive slows down first.
  const brisk =
      !arcade() && !ship.phys && !ship.landed && !ship.off && !state.sysId && !rock && !wet && ship.h <= spaceLine(body)
        ? handover(ship.h, heatLimit(body, ship.h))
        : Infinity,
    slowing = ship.vel.length() > brisk;
  const low = ship.alt < GEAR + 3,
    scripted =
      arcade() ||
      slowing ||
      state.sysId ||
      state.warp ||
      ship.drive ||
      ship.nav ||
      ship.face ||
      ship.auto ||
      rock ||
      wet ||
      fastDrive({ body, h: ship.h, alt: ship.alt, boost: false, off: ship.off }) ||
      (ship.dig && body === home && ship.alt < 100) ||
      (low && g.liquid && active && key('KeyC') > 0);
  if (!scripted) {
    fly6(dt, active, body, up, r, g);
    return;
  }
  if (ship.phys) {
    fromForces();
  }

  ship.held = false;
  if (ship.landed) {
    ship.heldTold = false;
    ship.afloat = !!g.liquid;
    if (Math.abs(ship.alt - restOn(g)) > 0.05) ship.pos = body.pos.add(up.scale(g.r + restOn(g)));
    ship.coast = false;
    ship.vel.setAll(0);
    ship.throttle = 0;
    ship.boost = 0;
    ship.wx = ship.wy = ship.wz = 0;
    if (lift < 0 && ship.dig && body === home && !g.liquid) {
      ship.landed = false;
      ship.vel = up.scale(-6);
      ship.pos.addInPlace(up.scale(-GEAR - 0.5));
      return;
    } // start digging straight down
    if (lift < 0 && g.liquid) {
      ship.landed = false;
      ship.vel = up.scale(-4);
      return;
    } // sink through the surface
    if (thr > 0 || lift > 0 || ship.nav) {
      ship.landed = ship.onBed = false;
      ship.vel = up.scale(9);
      ship.throttle = thr > 0 ? 0.25 : 0;
    } else return;
  }
  ship.onBed = false;
  if (ship.auto && (thr || lift > 0)) ship.auto = false;
  if (thr < 0 && ship.drive) {
    ship.throttle = 0;
    endDrive('Warp off');
  }
  if (ship.drive) {
    const t = ship.drive.t;
    ship.drive.t += dt;
    if (t < CHARGE && ship.drive.t >= CHARGE) {
      flashNow(0.8);
      state.shakeAmt = 0.6;
    }
  }
  const lit = ship.drive && ship.drive.t >= CHARGE,
    ramp = lit ? smooth(0, 1.6, must(ship.drive).t - CHARGE) : 0;
  if (ship.nav && !ship.drive && (thr < 0 || Math.abs(ship.sx) + Math.abs(ship.sy) > 0.5)) {
    ship.nav = null;
    say('Autopilot off', '', 1500);
  }
  if (thr || ship.nav || Math.abs(ship.sx) + Math.abs(ship.sy) > 0.15) ship.face = null;
  ship.throttle = clamp(ship.throttle + thr * dt * 0.75, -0.2, 1);
  if (!thr && Math.abs(ship.throttle) < 0.04) ship.throttle = 0;
  const wantBoost = ship.nav || (active && key('ShiftLeft', 'ShiftRight') && ship.throttle > 0.05) ? 1 : 0;
  ship.boost += (wantBoost - ship.boost) * ease(2.5, dt);
  const wantTurbo = ship.turbo && key('ShiftLeft', 'ShiftRight') && active && ship.throttle > 0.05 ? 1 : 0;
  ship.turboK += (wantTurbo - ship.turboK) * ease(3, dt);

  const fwd = rot(FWD, ship.q);
  let room = Math.max(
    FLOOR[type],
    type === 'rock' ? ship.alt : type === 'hole' ? Math.max(ship.h, body.R * 0.2) : Math.abs(ship.h),
  );
  const off = !ship.safety && !wet && !rock;
  // Speed grows with distance from the nearest body. With safety off it no longer drops near the ground.
  if (state.sysId) room = deepRoom(room, fwd, up);
  const top0 = state.sysId ? WARP_MAX : Infinity;
  const quick = arcade() && !wet && !rock && !state.sysId,
    limit = rock ? 260000 : wet ? SEA_FAST : off ? Infinity : heatLimit(body, ship.h) * (1 + 0.1 * ship.turboK),
    A = quick ? arcadeSpeeds({ room, limit, turbo: ship.turboK, craft: state.craftNow, off }) : null;
  const cruise = A
      ? A.cruise
      : rock
        ? digSpeed(ship.rock, false)
        : wet
          ? SEA_CRUISE
          : state.sysId
            ? Math.min(top0 / 40, room * 0.25)
            : Math.max(55, room * 0.45, off ? 1500 : 0),
    fast = A
      ? A.fast + room * 9 * ramp
      : rock
        ? digSpeed(ship.rock, true)
        : wet
          ? SEA_FAST
          : state.sysId
            ? Math.min(top0, room * (1.1 * (1 + ship.turboK) + 2.2 * ramp))
            : Math.max(130, room * 1.1, off ? 9000 : 0) * (1 + 3 * ship.turboK) + room * 9 * ramp;
  // In open space it keeps the speed you set; in arcade it still slows down near a world. Warp finds its own speed. In the air and near the ground it stays automatic, and so does the autopilot, which has to arrive.
  const own =
    opts.pace === 'manual' && !ship.nav && !lit && !wet && !rock && (state.sysId || ship.h > spaceLine(body) * 0.8)
      ? Math.min(
          state.sysId ? WARP_MAX : OUT_LY * LY * 4,
          opts.set * (1 + (2 * ship.boost + 7 * ship.turboK) * state.craftNow.top),
        )
      : 0;
  ship.own = own > 0;
  const auto = cruise + (fast - cruise) * ship.boost,
    climb0 = clamp(18 + room * 0.15, 18, limit * 0.5);
  let aim = fwd
    .scale(
      ship.throttle *
        Math.min(limit, arcade() ? capSet(auto, own) : state.sysId && own ? own : blendSet(auto, own, ship.h, body)),
    )
    .add(
      (ship.alt < body.R * 0.3 ? up : rot(UP, ship.q)).scale(
        lift * (own ? Math.min(own * 0.5, arcade() ? climb0 : limit * 0.5) : climb0),
      ),
    );
  if (ship.auto && !arcade() && body.landable && ship.alt - GEAR < 60 && !(ship.dig && body === home)) {
    ship.auto = false;
    ship.spot = null;
    ship.homing = false;
    toForces(body, ship.h);
    pilot.land();
    return;
  }
  if (ship.auto) {
    // Straight down, wherever you are. Only after an autopilot trip does it drift to the crystal.
    ship.throttle = 0;
    let down = 2.5 + ship.alt * 0.8,
      side: Vector3 | null = null;
    const c = ship.homing && !ship.spot && crystals.find((q) => q.planet === body && !q.taken);
    // Once the ground around a marked place has loaded, choose a landing spot clear of buildings.
    if (ship.spot && body === home && ship.alt < 260 && !ship.spotOk) {
      ship.spotOk = true;
      ship.spot = openSpot(ship.spot, tangent(fwd, ship.spot))?.d ?? ship.spot;
    }
    // Between broken ice it comes down on the closest plate that is big enough.
    if (!ship.spot && !ship.homing && body === home && ship.alt < 150 && sea.icy > 0.02) ship.spot = plateNear(up);
    const spot =
      ship.spot && body === home ? ship.spot : c && c.dir.add(tangent(UP, c.dir).scale(45 / body.R)).normalize();
    if (spot) {
      const to = flat(body.pos.add(spot.scale(c ? c.r : r)).subtract(ship.pos), up),
        l = to.length();
      if (l > (ship.spot ? 1.5 : 6) && l < body.R * 0.4) {
        side = to.scale(Math.min(limit * 0.7, l * 0.7, 40 + ship.alt * 1.5) / l);
        if (ship.alt < l * 0.6 + 60) down = Math.max(-20, (ship.alt - 80) * 0.5);
      }
    }
    aim = up.scale(-Math.min(limit, down));
    if (side) aim.addInPlace(side);
  }
  const overland = ship.nav?.mark && body === home && ship.h < home.R;
  if (overland) {
    // To a place on Earth: climb, follow the curve of the ground, then come down on it.
    if (ship.drive) endDrive();
    const l = Math.acos(clamp(dot(up, mark.dir), -1, 1)) * home.R,
      way = tangent(mark.dir.subtract(up), up),
      high = clamp(l * 0.4, 700, 380e3),
      climb = clamp(
        (high - ship.alt) * 0.7,
        -Math.min(limit * 0.6, 60 + ship.alt * 0.5),
        60 + ship.alt * 1.5 + l * 0.05,
      );
    const go =
      Math.min(limit * 0.8, 40 + l * 0.45, ship.alt < 250 ? 60 + ship.alt : Infinity) *
      clamp(ship.alt / (high * 0.7), 0.15, 1);
    aim = way.scale(go).add(up.scale(climb));
    ship.throttle = clamp(go / 3000, 0.3, 1);
    ship.q = Quaternion.Slerp(
      ship.q,
      look(way.scale(go + 20).add(up.scale(clamp(climb, -go * 0.5, go * 0.6))), up),
      ease(2, dt),
    );
    ship.wx = ship.wy = 0;
    if (l < 500) {
      ship.nav = null;
      ship.face = null;
      ship.auto = true;
      ship.spot = mark.dir.clone();
      ship.spotOk = false;
      say(mark.name, 'Coming in to land', 3000);
    }
  } else if (ship.nav) {
    const goal = goalOf(ship.nav),
      to = goal.subtract(ship.pos),
      dg = to.length();
    let dir = to.scale(1 / dg);
    // Steer around anything in the way.
    for (const [o, pad] of [
      [body, 1.25],
      [star(), 9],
    ] as const) {
      if ((o === ship.nav || (o.of && (o.of === ship.nav || ship.nav.galaxy))) && o.def.type !== 'rock') continue;
      if (ship.nav.mark && o === home && dot(ship.pos.subtract(home.pos).normalize(), mark.dir) > 0.75) continue;
      const p = ship.pos.subtract(o.pos),
        b = -dot(p, dir),
        miss = p.add(dir.scale(b)),
        pr = p.length();
      if (b > 0 && b < dg + (ship.nav.craft ? 0 : o.R) && miss.length() < o.R * pad && pr < o.R * Math.max(12, pad * 3))
        dir = dir
          .scale(0.25)
          .add(miss.length() > o.R * 0.02 ? miss.normalize() : tangent(UP, dir))
          .add(p.scale((smooth(1.3, 1, pr / o.R) * 1.5) / pr))
          .normalize();
    }
    if (body.landable && ship.alt < body.R * 0.02) dir = dir.add(up.scale(3)).normalize();
    ship.q = Quaternion.Slerp(
      ship.q,
      look(dir, Math.abs(dot(dir, rot(UP, ship.q))) > 0.98 ? RIGHT : rot(UP, ship.q)),
      ease(2.2, dt),
    );
    ship.wx = ship.wy = 0;
    ship.throttle = smooth(0.6, 0.97, dot(rot(FWD, ship.q), dir));
    aim = rot(FWD, ship.q).scale(Math.min(fast, dg * (0.95 + 2.6 * ramp) + 20, limit) * ship.throttle);
    if (!state.sysId && !ship.nav.craft && !ship.nav.mark && !ship.nav.body)
      aim.addInPlace(lead(ship, ship.nav as Body).scaleInPlace(ship.ref ? loose(ship.ref, r) : 1)); // match the speed of where it goes
    if (dg < (ship.nav.craft ? 12 : ship.nav.R * 0.12)) {
      const b = ship.nav;
      ship.nav = null;
      ship.throttle = 0;
      ship.face = b;
      ship.homing = true;
      endDrive();
      if (b.galaxy) ship.vel.scaleInPlace(0.1);
      say(b.name, b.facts, 9000);
    }
  }
  if (ship.face) {
    const d = ship.face.pos.subtract(ship.pos).normalize(),
      u = rot(UP, ship.q);
    ship.q = Quaternion.Slerp(ship.q, look(d, Math.abs(dot(d, u)) > 0.98 ? RIGHT : u), ease(1.6, dt));
    ship.boost = 0;
    if (dot(rot(FWD, ship.q), d) > 0.9999) ship.face = null;
  }
  if (lit && !ship.nav) {
    aim = fwd.scale(Math.min(limit, state.sysId ? fast : warpSpeed(room, state.craftNow)) * Math.max(ramp, 0.05));
    if (ship.h < body.R * (({ sun: 2.2, hole: 6 } as Record<string, number>)[type] ?? 1.4) && dot(fwd, up) < -0.2) {
      endDrive(`Dropped out of warp near ${the(body)}`);
      ship.throttle = 0.3;
    }
  }
  if (!ship.nav && (thr || Math.abs(ship.sx) + Math.abs(ship.sy) > 0.35 || lit)) ship.homing = false;
  if (ship.coast && (thr || lift || ship.nav || ship.auto || ship.drive)) engines(true);
  if (thr || lift || ship.throttle || ship.nav || ship.auto || ship.drive || ship.face) ship.carry = false;
  if (slowing && !ship.nav && !ship.auto && !ship.drive) {
    ship.carry = false;
    const l = aim.length();
    if (l > brisk * 0.9) aim.scaleInPlace((brisk * 0.9) / l);
  }
  if (ship.coast) freeFall(dt, body, up, r, limit);
  else if (ship.carry) {
    /* no power, no air: it keeps its way */
  } else if (quick && !lit && !ship.nav && !ship.auto)
    ship.vel.fromArray(arcadeStep(ship.vel.asArray(), aim.asArray(), dt, state.craftNow));
  else ship.vel = Vector3.Lerp(ship.vel, aim, ease(lit ? 14 : ship.auto || ship.nav ? 3 : 1.9, dt));
  // Never close in faster than the remaining distance allows, so high speeds cannot skip through a planet.
  if (!ship.coast && ship.h > 0 && type !== 'hole' && (ship.safety || lit) && !(state.sysId && !deep.facing)) {
    const close = -dot(ship.vel, up),
      most = Math.max(FLOOR[type] * 4, 200) + Math.max(0, type === 'rock' ? ship.alt : ship.h) * (lit ? 6 : 3);
    if (close > most) ship.vel.addInPlace(up.scale(close - most));
  }
  if (wet && ship.drive) endDrive('No warp under water');
  if (rock && ship.drive) endDrive('No warp inside the Earth');
  if (type === 'hole') {
    // Below 3 radii no orbit is stable; below 1 there is no way out.
    const k = r / body.R;
    if (k < 4) ship.vel.addInPlace(up.scale(-body.R * 0.5 * smooth(4, 1, k) * dt * 1.9));
    if (k < 1.03) {
      state.warp = 0.001;
      ship.nav = null;
      endDrive();
      sound.boom();
    }
  }
  // Tell the pilot when the air, and not the engines, sets the speed. Off again only well below the limit, so that it does not flicker.
  const push =
    quick &&
    Number.isFinite(limit) &&
    ship.h < spaceLine(body) &&
    ship.throttle > 0.5 &&
    !ship.nav &&
    !ship.auto &&
    !ship.coast;
  ship.held =
    push && ship.vel.length() > limit * (ship.held ? 0.5 : 0.55) && room * 0.45 * state.craftNow.top > limit * 0.6;
  if (ship.held && !ship.heldTold) {
    ship.heldTold = true;
    say(
      'The air limits your speed',
      'Faster than this the hull would burn. Climb: thinner air lets you go faster',
      5000,
    );
  }
  // Safety keeps the ship at a speed the hull survives, however fast it was going before.
  if (wet || (!ship.coast && ship.safety && Number.isFinite(limit))) {
    const v = ship.vel.length(),
      most = limit * 1.02;
    if (v > most)
      ship.vel.scaleInPlace(
        (!wet && ship.h > (body.def.atmo?.top ?? 0) * 1000 ? v + (most - v) * ease(4, dt) : most) / v,
      );
  } // above the air it slows down smoothly
  if (rock && !ship.coast) {
    const out = dot(ship.vel, up),
      most = 40 + ship.rock * 0.9;
    if (out > most) ship.vel.scaleInPlace(most / out);
  } // slow down before breaking out
  const vd = dot(ship.vel, up);
  if (!ship.coast && type === 'rock' && ship.safety) {
    const maxDown = 10 + Math.max(0, ship.alt) * (lit ? 5 : ship.turboK > 0.3 ? 2 : 1.2);
    if (vd < -maxDown) ship.vel.addInPlace(up.scale(-maxDown - vd));
  }

  if (!ship.nav && !ship.face) {
    const roll = active ? key('KeyA') - key('KeyD') : 0,
      k = ease(5, dt);
    const T = state.craftNow.turn;
    ship.wx += (ship.sy * 1.25 * T - ship.wx) * k;
    ship.wy += (ship.sx * 1.1 * T - ship.wy) * k;
    ship.wz += (roll * 1.9 * T - ship.sx * 0.25 - ship.wz) * k;
    ship.q = ship.q.multiply(Quaternion.RotationYawPitchRoll(ship.wy * dt, ship.wx * dt, ship.wz * dt)).normalize();
    if (ship.auto)
      ship.q = Quaternion.Slerp(
        ship.q,
        ship.alt < 60 ? look(tangent(fwd, g.n), g.n) : look(tangent(fwd, up), up),
        ease(2.4, dt),
      );
    else if (type === 'rock' && ship.alt < 30000 && !roll && Math.abs(dot(fwd, up)) < 0.85)
      ship.q = Quaternion.Slerp(ship.q, look(fwd, up), ease(1.3 * (1 - ship.alt / 30000), dt));
  }
  if (rock) {
    state.shakeAmt = Math.max(
      state.shakeAmt,
      0.1 * smooth(5, 80, ship.vel.length()) * (earthInside(ship.rock).liquid ? 0.4 : 1),
    );
    const L = earthInside(ship.rock);
    if (L.layer !== ship.layer) {
      ship.layer = L.layer;
      say(L.layer, L.about, 8000);
    }
  } else ship.layer = '';
  const gap0 = body.ringGap?.(ship.pos);
  // Between the stars one step is so long that the few metres to the camera would be lost beside it. So there the ship stays at zero and all the rest moves.
  if (state.sysId) {
    body.pos = body.pos.subtract(ship.vel.scale(dt));
    return;
  }
  ship.pos.addInPlace(ship.vel.scale(dt));
  const gap1 = body.ringGap?.(ship.pos);
  if (gap0 != null && gap1 != null && Math.sign(gap0) !== Math.sign(gap1) && ship.vel.length() > 3000 && !ship.nav) {
    destroy('ring', body, ship.vel.length());
    return;
  }

  if (!body.landable || rock) return;
  const rel2 = ship.pos.subtract(body.pos);
  let r2 = rel2.length();
  const up2 = rel2.scale(1 / r2);
  let g2: Standing = standOn(body, up2, r2 - GEAR + 1.5);
  if (
    ship.dig &&
    body === home &&
    !wet &&
    !g2.liquid &&
    !g2.roof &&
    !ship.auto &&
    r2 < g2.r + GEAR &&
    (lift < 0 || (ship.throttle > 0.05 && dot(fwd, up2) < -0.12))
  )
    return; // the digger goes through
  if (body === home && g2.liquid && !g2.roof && ocean.depth(up2) > 3) {
    // Into the water: fly down into it or hold C. A ship that hangs half in it floats up again.
    const into = -dot(ship.vel, up2),
      dives = !ship.auto && (lift < 0 || (thr >= 0 && ship.throttle > 0.05 && dot(fwd, up2) < -0.12));
    if (wet || (r2 < g2.r + GEAR && dives)) {
      const v = ship.vel.length();
      if (!wet && r2 < g2.r) {
        if (!ship.safety && (into > 60 || v > 250)) {
          destroy('impact', body, v);
          return;
        }
        sound.thud();
        state.shakeAmt = Math.max(state.shakeAmt, clamp(into / 60, 0.1, 0.5));
        if (!ship.dived) {
          ship.dived = true;
          say(
            'Under water',
            'Water carries sound but swallows light. Below 200 m it gets dark, so your lamps go on',
            7000,
          );
        }
      }
      g2 = r2 < g2.r + GEAR ? ocean.floor(up2) : g2;
      if (!g2.bed && !(lift > 0 || thr)) return;
    }
  } else if (wet && !g2.liquid && ocean.depth(up2) > 3) {
    r2 = Math.min(r2, g2.r - 3);
    ship.pos = body.pos.add(up2.scale(r2));
    ship.vel.addInPlace(up2.scale(-Math.max(0, dot(ship.vel, up2))));
    g2 = ocean.floor(up2);
  } // sea ice overhead
  if (body === home && r2 - g2.r < 1500) {
    // Walls stop the ship. With safety off, hitting one at speed destroys it.
    const p = city.push(up2, r2 - GEAR + 2.5, r2 + 3, 9);
    if (p) {
      const v = ship.vel.length(),
        w = p.normalizeToNew(),
        into = -dot(ship.vel, w);
      if (!ship.safety && into > 35) {
        destroy('wall', body, v);
        return;
      }
      ship.pos.addInPlace(p);
      if (into > 0) {
        ship.vel.addInPlace(w.scale(into));
        if (into > 12) {
          ship.throttle *= 0.3;
          state.shakeAmt = Math.max(state.shakeAmt, 0.4);
          sound.thud();
        }
      }
    }
  }
  if (r2 < g2.r + restOn(g2)) {
    const v = ship.vel.length(),
      into = -dot(ship.vel, g2.n);
    ship.pos = body.pos.add(up2.scale(g2.r + restOn(g2)));
    if (!ship.safety && (into > 35 || v > 400)) {
      destroy('impact', body, v);
      return;
    }
    if (into > 0) ship.vel.addInPlace(g2.n.scale(into));
    const level = dot(rot(UP, ship.q), g2.n);
    // Touching down anywhere lands the ship, unless you are holding the throttle to skim along.
    if (ship.auto ? level > 0.97 : !(thr > 0) && !(lift > 0)) {
      ship.throttle = 0;
      if (ship.vel.length() > 14) {
        ship.auto = true;
        ship.homing = false;
        ship.spot = null;
        return;
      }
      if (level > 0.97) {
        ship.landed = true;
        ship.afloat = !!g2.liquid;
        ship.onBed = !!g2.bed;
        if (g2.bed) say('On the sea floor', `${fmt(ship.deep)} deep, ${fmtP(seaPressure(ship.deep))}`, 5000);
        ship.auto = false;
        ship.spot = null;
        ship.vel.setAll(0);
        ship.sx = ship.sy = 0;
        ship.q = look(tangent(rot(FWD, ship.q), g2.n), g2.n);
        sound.thud();
        if (!visited.has(body)) {
          visited.add(body);
          say(`Welcome to ${the(body)}`, body.facts, 7000);
        }
      } else ship.auto = true;
    }
  }
}
/** The moment the ship goes into the ground or breaks out of it. */
function bored(out: boolean, top: RideGround | null) {
  sound.boom();
  state.shakeAmt = Math.max(state.shakeAmt, 0.5);
  if (!out) return;
  if (ship.auto) ship.auto = false;
  const d = ship.pos.subtract(home.pos).normalize(),
    [lon, lat] = lonLatOf(d.x, d.y, d.z),
    p = places.at(lon, lat);
  ship.throttle = Math.min(ship.throttle, 0.3);
  say(top?.liquid ? 'Through the sea floor' : 'Back above the ground', p?.name ? `You are in ${p.name}` : '', 4000);
}
export function digger() {
  if (ship.rock > 0) {
    say('Rock all around you', 'The digger stays on until you are out', 3000);
    return;
  }
  if (ship.body !== home) {
    say('The digger works on Earth', '', 2500);
    return;
  }
  ship.dig = !ship.dig;
  sound.click();
  say(
    ship.dig ? 'Digger on' : 'Digger off',
    ship.dig
      ? 'Fly down into the ground, or land and hold C. A shield holds the heat and the pressure, no real machine can do this'
      : '',
    6000,
  );
}
