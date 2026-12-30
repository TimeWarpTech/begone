// What moves around you: meteors, stations, things that pass, animals and specks.

import { clock } from '#core/clock.ts';
import { World } from '#core/quality.ts';
import { player, ship } from '#game/actors.ts';
import { craft, drawMark, farLights, movers } from '#game/celestial.ts';
import { floaters } from '#game/detail.ts';
import type { drawWorlds } from '#game/drawWorlds.ts';
import { night } from '#game/earth.ts';
import { meteors, satellites } from '#game/events.ts';
import { frame } from '#game/frame.ts';
import type { Here } from '#game/here.ts';
import { placeOf } from '#game/places.ts';
import { camera } from '#game/render.ts';
import { weather } from '#game/rig.ts';
import { state } from '#game/state.ts';
import { life } from '#game/surroundings.ts';
import { FWD, look, rot, tangent } from '#game/util.ts';
import { home } from '#game/worlds.ts';

export function around(dt: number, here: Here, drawn: ReturnType<typeof drawWorlds>) {
  const { focus, body, up, hk, a, thick } = here,
    { ctx, onEarth, eye } = drawn;
  meteors.update(dt, {
    film: World.meteors === 2,
    time: clock.t,
    pace: clock.rate,
    limit: onEarth ? night.limit - 4 * (weather.dim ?? 0) : -9,
    active: !!World.meteors && !state.sysId && state.playing && !ship.dead && !state.warp && !ship.drive,
    body,
    focus,
    up,
    h: hk * 1000,
    vel: state.mode === 'ship' ? ship.vel : player.v,
    speed: ship.vel.length(),
    forward: ship.vel.length() > 5 ? ship.vel.normalizeToNew() : rot(FWD, ship.q),
    inShip: state.mode === 'ship',
    air: !!a,
    cam: state.camAbs,
    q: ctx.q,
  });
  farLights.update(state.bodies, state.camAbs, camera.position, eye, !state.sysId);
  craft.update(focus, !state.sysId, look);
  satellites(dt, eye, onEarth, up);
  drawMark(focus);
  {
    const e = state.camAbs.subtract(home.pos),
      l = e.length();
    movers.update(
      dt,
      e.scaleInPlace(1 / l),
      l - home.R,
      focus,
      camera.position,
      state.started && !state.sysId && !ship.dead && !state.warp && l < home.R * 1.2,
      look,
      home.sun,
    );
  }
  const on = state.playing || !state.started || !!state.dive,
    walker = state.mode === 'foot';
  life.update(on ? dt : 0, {
    on: on && !(ship.rock > 200 && state.mode === 'ship') && World.life && body === home,
    playing: state.playing,
    body,
    focus,
    up,
    alt: walker ? 0 : ship.alt + (ship.deep || 0),
    frame,
    inShip: !walker,
    landed: ship.landed,
    speed: walker ? player.v.length() : ship.vel.length(),
    forward: tangent(walker ? player.heading : ship.vel.length() > 5 ? ship.vel : rot(FWD, ship.q), up),
    place: placeOf,
  });
  floaters(focus, body, thick);
}
