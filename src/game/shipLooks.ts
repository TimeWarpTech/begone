// How the ship looks this step: engines, gear, heat, warp and shield.

import type { ShaderMaterial } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import { Q } from '#core/quality.ts';
import { ship } from '#game/actors.ts';
import { dreaming } from '#game/deepSpace.ts';
import type { Here } from '#game/here.ts';
import { camera, sunLight } from '#game/render.ts';
import { pilot, shieldMesh, streaks, tunnel } from '#game/rig.ts';
import { CHARGE } from '#game/shipDrive.ts';
import { airOf, entry, hazy, heated, reentryFx, shipModel, showHaze } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { $, ease, FWD, must, rot } from '#game/util.ts';
import { sky } from '#game/worlds.ts';
import type { DrawContext } from '#space/types.ts';

let stowed = 1;
export function shipLooks(dt: number, here: Here, ctx: DrawContext) {
  const { focus, body, hk } = here;
  const forces = ship.phys ? pilot.flight : null,
    power = (group: 'main' | 'lift') =>
      forces
        ? forces.engines.reduce((a, e) => (e.group === group ? a + e.throttle : a), 0) / (group === 'main' ? 3 : 4)
        : 0,
    mains = power('main');
  const thrust =
    state.mode !== 'ship' || ship.landed || ship.dead
      ? 0
      : !forces
        ? 0.35 + Math.abs(ship.throttle) * 1.6 + ship.boost * 2.2
        : mains > 0.01
          ? 0.35 + mains * 1.6 + ship.boost * 2.2
          : 0;
  shipModel.vtol.forEach((n, i) => {
    const t = ship.landed || ship.dead || !forces ? 0 : forces.engines.filter((e) => e.group === 'lift')[i].throttle;
    n.setEnabled(t > 0.02);
    n.scaling.y = 0.4 + t * 4 * (0.9 + Math.random() * 0.2);
  });
  // Solar wings and radiators are for space: in air they fold away.
  stowed += (((ship.airNow?.rho ?? 0) > 1e-4 || ship.deep > 0 || ship.rock > 0 ? 1 : 0) - stowed) * ease(1.4, dt);
  shipModel.stow(stowed > 0.995 ? 1 : stowed < 0.005 ? 0 : stowed);
  entry(dt, focus);
  const burns = thrust > 0 && !Q.lite,
    shimmer = reentryFx.hazeOn && !Q.lite;
  if (burns !== hazy || shimmer !== heated) showHaze(burns, shimmer);
  shipModel.flames.forEach((f) => {
    f.air = clamp((ship.airNow?.P ?? 0) / 101325, 0, 1);
    f.setEnabled(thrust > 0 && !ship.dead);
    f.scaling.y = thrust * (0.85 + Math.random() * 0.3);
  });
  shipModel.gear.setEnabled(
    ship.landed ||
      (forces
        ? forces.controller.gearDown
        : (ship.auto && ship.alt < 400) || (ship.body.landable && ship.alt < 18 && !(ship.rock > 0))),
  );
  if (ship.landed && ship.afloat) shipModel.gear.setEnabled(false);
  must(shipModel.canopy).setEnabled(!(state.cockpit && state.blend >= 1));
  const gl =
    ship.dead || ((ship.airNow?.rho ?? 0) > 0 && !(ship.rock > 0) && airOf(ship.body.def)) ? 0 : (ship.glow ?? 0);
  shipModel.hull.emissiveColor.set(gl * 1.1, gl * 0.34, gl * 0.06);
  shipModel.dark.emissiveColor.set(gl * 0.8, gl * 0.18, 0.02 * gl);
  const hot = !ship.dead && ship.stag > 1100 ? smooth(1100, 2600, ship.stag) : 0;
  $('heat').style.opacity = String(
    clamp(state.mode === 'ship' ? Math.max(hot * 0.8, smooth(2000, 3400, ship.temp)) : 0, 0, 1),
  );
  if (state.warp > 0 && !dreaming) {
    tunnel.setEnabled(true);
    tunnel.position = camera.position;
    (tunnel.material as ShaderMaterial).setFloat('uK', state.warp);
  }
  const lit = (ship.drive?.t ?? 0) >= CHARGE && !ship.dead;
  ship.driveK += ((lit ? 1 : 0) - ship.driveK) * ease(lit ? 4 : 5, dt);
  streaks.setEnabled(ship.driveK > 0.02 && state.mode === 'ship');
  if (ship.driveK > 0.02) {
    streaks.position = camera.position;
    const sv = ship.vel.length() > 1 ? ship.vel.normalizeToNew() : rot(FWD, ship.q);
    (streaks.material as ShaderMaterial).setVector3('uDir', sv);
    (streaks.material as ShaderMaterial).setFloat('uAmt', ship.driveK);
  }
  const sh = Math.max(ship.shield, 0) * (ship.dead ? 0 : 1);
  shieldMesh.setEnabled(sh > 0.02 && !state.cockpit);
  (shieldMesh.material as ShaderMaterial).setFloat('uAmt', sh);
  if (body.def.type === 'sun' && hk < 0) sky.update(camera.position, 0, ctx.stars);
  if (body.def.type === 'sun') sunLight.intensity *= hk < 0 ? 0.5 : 1;
  return { power, thrust, hot };
}
