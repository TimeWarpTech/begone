// What you hear, the screen texts and the flight debug display.

import { Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import type { Sound } from '#core/sound.ts';
import type { Triple } from '#core/types.ts';
import { ship } from '#game/actors.ts';
import { engine } from '#game/boot.ts';
import { frame } from '#game/frame.ts';
import type { Here } from '#game/here.ts';
import { updateHud, updateNav } from '#game/hud.ts';
import { pressed, sound } from '#game/input.ts';
import { camera, camTurn } from '#game/render.ts';
import { flightDebug, pilot } from '#game/rig.ts';
import type { shipLooks } from '#game/shipLooks.ts';
import { state } from '#game/state.ts';
import { dot, FWD, must, RIGHT, rot, UP } from '#game/util.ts';
import { car, RIDES, vehicle } from '#game/vehicles.ts';
import { TYPES } from '#ship/vehicles.ts';

export function readouts(here: Here, looks: ReturnType<typeof shipLooks>) {
  const { body, hk } = here,
    { power, thrust, hot } = looks;
  if (!state.playing) sound.update();
  else {
    const inShip = state.mode === 'ship',
      drive = !inShip && car?.on ? car.T : null,
      v = drive ? Math.abs(must(car).speed) : 0,
      P = body.air(Math.max(0, hk * 1000)).P,
      near = P > 0 ? Math.min(1, Math.sqrt(P / 1e5)) : 0; // how much sound the air here carries: from its real pressure
    sound.update({
      thrust: clamp(Math.max(thrust / 4.2, power('lift') * 0.6), 0, 1),
      air: ship.deep > 0 && inShip ? 0.25 : clamp(near + (hot > 0 ? 0.5 * hot : 0), 0, 1),
      speed: ship.deep > 0 && inShip ? ship.vel.length() * 0.6 : inShip ? Math.min(900, ship.vel.length()) : v,
      motor: drive?.engine
        ? ([
            must(RIDES.find((k) => TYPES[k] === drive)),
            v / drive.boost,
            drive.kind === 'plane'
              ? must(vehicle()).throttle
              : clamp(v / drive.boost + (pressed.has('KeyW') ? 0.4 : 0), 0, 1),
          ] as NonNullable<Parameters<Sound['update']>[0]>['motor'])
        : null,
      roll: state.ride
        ? clamp(state.ride.t.v / 45, 0, 1) * 0.8
        : drive?.kind === 'ground' && !drive.water && must(vehicle()).grounded
          ? clamp(v / 40, 0, 1)
          : 0,
    });
  }
  if (state.playing) {
    updateHud();
    if (frame % 15 === 0) updateNav();
  }
  flightDebug.update(state.playing && state.mode === 'ship' && ship.phys ? pilot.flight : null, (v: Triple) => {
    const q = camTurn,
      p = ship.pos.add(new Vector3(v[0], v[1], v[2])).subtract(state.camAbs),
      z = dot(p, rot(FWD, q)),
      w = must(engine.getRenderingCanvas()).clientWidth,
      h = must(engine.getRenderingCanvas()).clientHeight,
      k = h / 2 / Math.tan(camera.fov / 2);
    return z > 0.1 ? [w / 2 + (dot(p, rot(RIGHT, q)) / z) * k, h / 2 - (dot(p, rot(UP, q)) / z) * k] : null;
  });
}
