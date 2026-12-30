// What the keys do in one step, and who moves.
import { Quaternion } from '#core/babylon.ts';
import { clock } from '#core/clock.ts';
import { player, ship } from '#game/actors.ts';
import { destroy, respawn } from '#game/death.ts';
import { dreaming, lookAtIt } from '#game/deepSpace.ts';
import { digger, updateShip } from '#game/flight.ts';
import { fastTravel, listed, pickSpot } from '#game/hud.ts';
import { key, paceRun, pressed, sound } from '#game/input.ts';
import { openMap } from '#game/mapScreen.ts';
import { show } from '#game/menu.ts';
import { say } from '#game/messages.ts';
import { tunnel } from '#game/rig.ts';
import { pause } from '#game/session.ts';
import { brake, endDrive, engines, enginesOff, toggleDrive } from '#game/shipDrive.ts';
import { astro } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { moveTraffic, moveTrains, updateRide } from '#game/transit.ts';
import type { Target } from '#game/types.ts';
import { look, rot, tangent } from '#game/util.ts';
import { car, updateCar } from '#game/vehicles.ts';
import { startBlend } from '#game/view.ts';
import { interact, updatePlayer } from '#game/walk.ts';

export function controls(dt: number) {
  if (state.playing) {
    if (ship.dead) {
      ship.dead.t += dt;
      if (ship.dead.t > 0.8 && (pressed.has('Space') || pressed.has('Enter'))) respawn();
    }
    if (state.warp > 0 && !dreaming) {
      state.warp = Math.min(1, state.warp + dt / 5.5);
      ship.vel.setAll(0);
      if (state.warp >= 1) {
        state.warp = 0;
        tunnel.setEnabled(false);
        destroy('hole', ship.body, 0);
      }
    }
    paceRun(dt);
    if (pressed.has('KeyT')) {
      clock.rate =
        new Map([
          [1, 60],
          [60, 600],
          [600, 3600],
        ]).get(clock.rate) ?? 1;
      say(clock.rate > 1 ? `Time ${clock.rate.toLocaleString('en')}× faster` : 'Normal time', '', 1800);
    }
    if (pressed.has('KeyM')) openMap();
    if (pressed.has('KeyG')) {
      pause();
      show('garage');
    }
    for (let i = 0; i < 9; i++) if (pressed.has(`Digit${i + 1}`)) pickSpot(i);
    if (pressed.has('KeyJ')) fastTravel();
    if (pressed.has('KeyH')) state.helpUntil = performance.now() < state.helpUntil ? 0 : performance.now() + 1e9;
    if (pressed.has('KeyE')) interact();
    if (state.mode === 'ship' && !ship.dead) {
      if (pressed.has('KeyV')) {
        state.cockpit = !state.cockpit;
        startBlend();
      }
      if (pressed.has('Tab')) {
        const l = listed();
        state.target =
          l[(l.indexOf(state.target as Target) + (key('ShiftLeft', 'ShiftRight') ? l.length - 1 : 1)) % l.length];
        sound.click();
      }
      if (pressed.has('KeyZ') && !ship.landed) {
        if (ship.phys) enginesOff(!ship.off);
        else engines(!!ship.coast);
      }
      if ((key('KeyB') || pressed.has('KeyB')) && !ship.phys) {
        ship.coast = false;
        brake();
      }
      if (pressed.has('KeyR') && !key('KeyB')) toggleDrive();
      if (pressed.has('KeyN')) digger();
      if (pressed.has('KeyQ')) lookAtIt();
      if (pressed.has('KeyF')) {
        endDrive();
        ship.auto = false;
        ship.nav = ship.nav ? null : state.target;
        ship.safety = true;
        sound.click();
      }
      if (pressed.has('KeyX')) {
        ship.safety = !ship.safety;
        say(
          ship.safety ? 'Safety on' : 'Safety off',
          ship.safety ? 'The ship slows for air and ground' : 'You can now burn up and crash',
          3000,
        );
      }
    }
    if (!state.warp) updateShip(dt, state.mode === 'ship');
    moveTrains(dt);
    moveTraffic(dt);
    if (state.mode === 'foot') {
      if (!(state.ride && updateRide(dt))) {
        if (car?.on) updateCar(dt);
        else {
          updatePlayer(dt);
          car?.idle(dt);
        }
      }
    }
  } else {
    if (!state.started)
      player.heading = rot(tangent(player.heading, player.up), Quaternion.RotationAxis(player.up, dt * 0.06));
    astro.root.rotationQuaternion = look(player.face, player.up);
    astro.jets.forEach((j) => {
      j.setEnabled(false);
    });
  }
}
