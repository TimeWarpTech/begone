// Warp, the brake, gravity, engines on and off, and the winds.
import { Vector3 } from '#core/babylon.ts';
import { turning } from '#core/clock.ts';
import { recount } from '#core/frame.ts';
import { clamp } from '#core/math.ts';
import type { Triple } from '#core/types.ts';
import { fmt } from '#core/units.ts';
import { arcadeBrake, handover } from '#flight/arcade.ts';
import { spaceLine } from '#flight/drive.ts';
import { ship } from '#game/actors.ts';
import { engine } from '#game/boot.ts';
import { time } from '#game/frame.ts';
import { heatLimit } from '#game/hull.ts';
import { sound } from '#game/input.ts';
import { say, the } from '#game/messages.ts';
import { arcade, pilot, weather } from '#game/rig.ts';
import { state } from '#game/state.ts';
import type { Body } from '#game/types.ts';
import { $, dot, FWD, must, rot, UP } from '#game/util.ts';
import { home, pullOf, standOn, star } from '#game/worlds.ts';
import { marsWind, TITAN_FALL, titanWind } from '#space/storms.ts';
import { inside as earthInside } from '#world/deep.ts';
import { rateOf } from '#world/spin.ts';

export const CHARGE = 1.3;
export const flashNow = (o: number) => {
  $('flash').style.opacity = String(o);
  setTimeout(() => {
    $('flash').style.opacity = '0';
  }, 90);
};
export function endDrive(why?: string) {
  if (!ship.drive) return;
  const lit = ship.drive.t > CHARGE;
  ship.drive = null;
  if (lit) {
    flashNow(0.45);
    sound.warpDown();
  }
  if (why) say(why, '', 2500);
}
export function toggleDrive() {
  if (ship.drive) {
    ship.nav = null;
    ship.throttle = 0;
    endDrive('Warp off');
    return;
  }
  const b = ship.body,
    need = Math.max((b.def.atmo?.top ?? 0) * 1200, b.landable ? b.R * 0.02 : 0);
  if (ship.landed || ship.h < need) {
    say('Too low for warp', `Climb above ${fmt(need || 1000)} first`, 2800);
    return;
  }
  // Pointing roughly at the chosen destination locks onto it.
  const to = must(state.target).pos.subtract(ship.pos).normalize();
  if (!ship.nav && dot(to, rot(FWD, ship.q)) > 0.93) ship.nav = state.target;
  ship.auto = false;
  ship.face = null;
  ship.drive = { t: 0 };
  sound.warpUp();
  say(ship.nav ? `Warp to ${the(ship.nav)}` : 'Warp', '', 1600);
}
/** The brake: a dead stop at once, whatever the ship was doing. */
export function brake() {
  if (ship.landed || ship.dead || state.warp) return;
  const moving = ship.vel.length() > 5 || ship.nav || ship.drive || ship.auto;
  const rolls =
    arcade() && !((ship.drive?.t ?? 0) > CHARGE)
      ? arcadeBrake(ship.vel.length(), Math.min(engine.getDeltaTime() / 1000, 0.1), state.craftNow)
      : 0;
  endDrive();
  ship.carry = false;
  if (rolls) ship.vel.normalize().scaleInPlace(rolls);
  else ship.vel.setAll(0);
  Object.assign(ship, {
    throttle: 0,
    boost: 0,
    turbo: false,
    turboK: 0,
    nav: null,
    face: null,
    auto: false,
    sx: 0,
    sy: 0,
    wx: 0,
    wy: 0,
    wz: 0,
  });
  if (moving && !rolls) {
    sound.thud();
    state.shakeAmt = Math.max(state.shakeAmt, 0.35);
    say('Full stop', '', 1200);
  }
}
export function engines(on: boolean) {
  if (!state.sysId && !!ship.coast === on) recount(ship, on);
  ship.coast = !on;
  ship.throttle = 0;
  ship.boost = 0;
  say(
    on ? 'Engines on' : 'Engines off',
    on ? 'The engines hold you up again' : 'Gravity has you now. Fast enough sideways, you stay in orbit',
    3500,
  );
  sound.click();
}
/** Every engine off: gravity and air have the ship. */
export function enginesOff(off: boolean) {
  ship.off = off;
  const f = pilot.flight;
  if (f) {
    f.controller.throttle = 0;
    f.controller.guide = null;
  }
  pilot.cancelLanding();
  pilot.memo.hover = false;
  pilot.memo.assist = !off;
  say(
    off ? 'Engines off' : 'Engines on',
    off ? 'Gravity has you now. Fast enough sideways, you stay in orbit' : 'Press U to hover again',
    3500,
  );
  sound.click();
}
/** Nothing but gravity and air. The game's axes turn with this world, so the turning itself has to be counted too. */
export function freeFall(dt: number, body: Body, up: Vector3, r: number, limit: number) {
  const v = ship.vel,
    near = r < body.R * 30 && body.def.type !== 'sun',
    a = up.scale(!state.sysId && !ship.ref && body === star() ? 0 : -pullOf(body, up, r));
  if (body.J2) a.addInPlace(must(body.pullAside?.(up, r)));
  if (state.sysId && !near && body !== star()) {
    const s = star(),
      d = ship.pos.subtract(s.pos),
      l = d.length();
    a.addInPlace(d.scale(-pullOf(s, d, l) / l));
  }
  if (near && !state.sysId && body.def.name === turning.def.name) {
    body.turns ??= rateOf(body.def);
    const DAY = body.turns,
      p = ship.pos.subtract(body.pos);
    a.addInPlace(new Vector3(2 * DAY * v.z + DAY * DAY * p.x, 0, -2 * DAY * v.x + DAY * DAY * p.z));
  }
  if (ship.rock > 0) {
    ship.vel = v.add(up.scale(-earthInside(ship.rock).g * dt));
    return;
  } // falling through the hole
  if (ship.deep > 0) {
    const sp = v.length();
    a.scaleInPlace(-0.3);
    if (sp > 0.05) a.addInPlace(v.scale(-Math.min(0.5 / dt, 0.05 * sp)));
    ship.vel = v.add(a.scale(dt));
    return;
  } // a sealed ship is lighter than water, so it floats up
  const rho = body.air(ship.h).rho,
    sp = v.length();
  if (rho > 1e-9 && sp > 0.1) a.addInPlace(v.scale(-Math.min(0.5 / dt, 3.6e-4 * rho * sp)));
  ship.vel = v.add(a.scale(dt));
  const down = -dot(ship.vel, up);
  if (ship.safety && body.landable && ((down > 5 && ship.alt < (down * down) / 110 + down * 1.5) || sp > limit * 1.02))
    engines(true);
}
/** Takes the ship over from the invented drives. Speed above what the air and the engines could give is part of the drive, and ends with it. */
export function toForces(body: Body, h: number) {
  if (ship.coast !== true && !state.sysId && ship.vel.length() > 0.01) recount(ship, false);
  ship.coast = true;
  if (ship.phys) return;
  ship.phys = true;
  ship.wx = ship.wy = ship.wz = 0;
  ship.own = false;
  if (ship.landed) {
    pilot.reset();
    return;
  }
  const v = ship.vel.length(),
    most = handover(h, heatLimit(body, h));
  if (h > spaceLine(body)) ship.vel.setAll(0);
  else if (v > most) ship.vel.scaleInPlace(most / v);
  const down = -dot(ship.vel, ship.pos.subtract(body.pos).normalize());
  if (ship.alt < 300 && down > 10)
    ship.vel.addInPlace(
      ship.pos
        .subtract(body.pos)
        .normalize()
        .scale(down - 10),
    );
  pilot.reset();
  pilot.memo.keep = clamp(ship.throttle, 0, 1); // the power stays as it was
}
export function fromForces() {
  if (!ship.phys) return;
  ship.phys = false;
  ship.restAlt = undefined;
  if (!state.sysId) recount(ship, true);
  ship.coast = false;
  ship.off = false;
  pilot.cancelLanding();
  ship.throttle = clamp(ship.throttle, 0, 1);
  ship.carry = !arcade() && ship.throttle === 0;
}
export const forcesGround =
  (body: Body) =>
  (p: Triple): { r: number; n: Triple; liquid: boolean } => {
    const l = Math.hypot(...p),
      g = standOn(body, new Vector3(p[0] / l, p[1] / l, p[2] / l), l + 1);
    return { r: g.r, n: [g.n.x, g.n.y, g.n.z], liquid: !!g.liquid };
  };
export const forcesAir = { wind: (p: Triple, h: number) => airMoves(ship.body, p, h) };
/** The methane rain of Titan falls around the camera, under the open sky below the clouds (some 20 km up). */
export function methaneRain(dt: number, b: Body, focus: Vector3, on: boolean) {
  const q = b.name === 'Titan' && on ? state.camAbs.subtract(b.pos) : null,
    h = q ? q.length() - b.R : 1e9,
    k = q && h < 20000 && !(ship.rock > 0) ? (b.rain ?? 0) : 0,
    up = k ? must(q).normalizeToNew() : UP;
  if (!k && !weather.beads.m.isEnabled()) return;
  weather.methane(
    dt,
    k,
    state.camAbs,
    focus,
    up,
    k ? new Vector3(...(airMoves(b, must(q).asArray(), h) ?? [0, 0, 0])) : Vector3.Zero(),
    TITAN_FALL,
  );
  if (k) sound.weather(k * 0.35, titanWind(k) / 25);
}
/** The wind near the ground: live on the Earth, by the dust in the air on Mars (from the west, with gusts). Null: only the high winds of the planet. */
export function airMoves(b: Body, p: number[], h: number): Triple | null {
  if (b === home) return weather.live ? weather.blow(h).asArray() : null;
  if ((b.name !== 'Mars' && b.name !== 'Titan') || (!b.dust && b.rain === undefined)) return null;
  const l = Math.hypot(p[0], p[2]) || 1,
    v =
      (b.name === 'Titan' ? titanWind(b.rain as number) : marsWind(b.dust as number)) *
      (1 + 0.3 * Math.sin(time * 0.8) * Math.sin(time * 0.37 + 2));
  return [(-p[2] / l) * v, 0, (p[0] / l) * v];
}
