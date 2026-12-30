// One step of the game.

import { Quaternion, Vector3 } from '#core/babylon.ts';
import { chute, player, ship } from '#game/actors.ts';
import { around } from '#game/around.ts';
import { moveSky } from '#game/celestial.ts';
import { controls } from '#game/controls.ts';
import { drawWorlds } from '#game/drawWorlds.ts';
import { measure } from '#game/here.ts';
import { pressed } from '#game/input.ts';
import { lightScene } from '#game/lighting.ts';
import { readouts } from '#game/readouts.ts';
import { camera } from '#game/render.ts';
import { flightDebug } from '#game/rig.ts';
import { astro, shipModel } from '#game/shipFx.ts';
import { shipLooks } from '#game/shipLooks.ts';
import { skyOfDate } from '#game/sights.ts';
import { state } from '#game/state.ts';
import { impostors, parked, realCars, traffic, trains } from '#game/transit.ts';
import { underWater } from '#game/underWater.ts';
import { look, rot, UP } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { updateCamera } from '#game/view.ts';
import { needsHelmet } from '#game/wardrobe.ts';

export let time = 0;
export let frame = 0;
export function step(dt: number) {
  time += dt;
  frame++;
  moveSky(dt);
  if (frame % 30 === 7) skyOfDate();
  controls(dt);
  const debugKey = pressed.has('Backquote');
  state.mx = state.my = 0;
  pressed.clear();
  if (debugKey) flightDebug.toggle();
  updateCamera(dt);

  // Floating origin: the focus is always drawn at (0,0,0), so precision stays high anywhere.
  const focus = state.mode === 'ship' ? ship.pos : player.pos,
    body = state.mode === 'ship' ? ship.body : player.planet;
  camera.position = state.camAbs.subtract(focus);
  shipModel.root.position = ship.pos.subtract(focus);
  shipModel.root.rotationQuaternion = ship.q;
  astro.root.position = player.pos.subtract(focus);
  if (frame % 10 === 0) astro.helmet(needsHelmet());
  if (car) {
    car.m.root.position = car.pos.subtract(focus);
    car.m.root.rotationQuaternion = car.q;
    car.m.root.setEnabled(car.P === body || Vector3.Distance(car.pos, focus) < 5000);
    if (car.on && state.mode === 'foot') {
      const s = car.seat(astro, time);
      astro.root.setEnabled(!!s);
      if (s) {
        astro.root.position = car.m.root.position.add(rot(s, car.q));
        astro.root.rotationQuaternion = car.type === 'skate' ? car.q.multiply(Quaternion.RotationAxis(UP, 1.2)) : car.q;
      }
    }
  }
  trains.draw(focus);
  realCars.ride = car?.type === 'sedan' ? car.m : null;
  realCars.update(focus, traffic.list, parked.list);
  traffic.draw(focus);
  parked.draw(focus);
  impostors.update();
  chute.setEnabled(state.mode === 'foot' && !!player.chute);
  if (player.chute) {
    chute.position = astro.root.position.add(player.up.scale(6.2));
    chute.rotationQuaternion = look(player.face, player.up);
  }
  const here = measure(focus, body),
    lit = lightScene(dt, here),
    drawn = drawWorlds(dt, here, lit);
  underWater(dt, here, lit);
  const looks = shipLooks(dt, here, drawn.ctx);
  around(dt, here, drawn);
  readouts(here, looks);
}
