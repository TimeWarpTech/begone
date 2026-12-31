// What automated tests can reach, in development only.

import { Vector3 } from '#core/babylon.ts';
import { clock, turning } from '#core/clock.ts';
import { Q, World } from '#core/quality.ts';
import { player, ship } from '#game/actors.ts';
import { engine } from '#game/boot.ts';
import { craft, farLights, mark, movers, spotsOf, useAxes } from '#game/celestial.ts';
import { crystals } from '#game/crystals.ts';
import { placeNear } from '#game/death.ts';
import { cosmos, deep, deepAt, deepTo } from '#game/deepSpace.ts';
import { night } from '#game/earth.ts';
import { meteors } from '#game/events.ts';
import { applyQuality } from '#game/graphics.ts';
import { listed } from '#game/hud.ts';
import { keys, opts } from '#game/input.ts';
import { test } from '#game/loop.ts';
import { flatMap, jump, mini, spaceMap } from '#game/mapScreen.ts';
import { camera, flocks, lit, pipe, scene, sunLight } from '#game/render.ts';
import { dryView, flightDebug, floating, ocean, pilot, reef, seaLife, waterView, weather } from '#game/rig.ts';
import { pause } from '#game/session.ts';
import { astro } from '#game/shipFx.ts';
import { lightsNow } from '#game/sights.ts';
import { state } from '#game/state.ts';
import { aurora, life, lights, shops, signs, stopSigns, stopSpot, volcanoes } from '#game/surroundings.ts';
import { parked, rails, realCars, realTrees, traffic, trains } from '#game/transit.ts';
import { openSpot, travel } from '#game/travel.ts';
import type { Target } from '#game/types.ts';
import { lonLat, look, must, tangent } from '#game/util.ts';
import { callShip, car, getIn } from '#game/vehicles.ts';
import {
  byName,
  city,
  elevation,
  home,
  hourAt,
  nearSea,
  photos,
  places,
  pool,
  STARTS,
  sea,
  seaIce,
  sky,
  store,
  streets,
  systems,
  tunnels,
} from '#game/worlds.ts';
import { LY } from '#space/cosmos.ts';
import { sunFree } from '#world/shade.ts';
import { live } from '#world/shaders.ts';
import { toWorld } from '#world/turned.ts';

export function initDevHooks() {
  if (import.meta.env.DEV)
    (window as Window & { __game?: object }).__game = {
      reef,
      seaLife,
      floating,
      dryView,
      waterView,
      nearSea,
      pilot,
      flightDebug,
      night,
      flocks,
      lit,
      cosmos,
      deep,
      deepAt,
      deepTo,
      jump,
      moveDeepTo: (p: number[]) => {
        const g = must(deep.guest).p;
        deep.body.pos = new Vector3(...p.map((v: number, i: number) => (g[i] - v) * LY)).addInPlace(ship.pos);
        deep.near = null;
      },
      ocean,
      sunFree,
      systems,
      turning,
      toWorld,
      useAxes,
      farLights,
      Q,
      World,
      opts,
      applyQuality,
      pipe,
      sunLight,
      ice: seaIce,
      movers,
      get nearNow() {
        return state.nearNow;
      },
      astro,
      meteors,
      test,
      sky,
      life,
      craft,
      clock,
      elevation,
      photos,
      places,
      store,
      travel,
      pause,
      mark,
      flatMap,
      mini,
      openSpot,
      city,
      streets,
      volcanoes,
      aurora,
      lights,
      lightsNow,
      sea,
      signs,
      shops,
      tunnels,
      rails,
      trains,
      traffic,
      parked,
      realCars,
      realTrees,
      weather,
      get ride() {
        return state.ride;
      },
      stopSpot,
      stopSigns,
      getIn,
      spaceMap,
      callShip,
      get car() {
        return car;
      },
      get diving() {
        return !!state.dive;
      },
      get started() {
        return state.started;
      },
      hourAt,
      STARTS,
      ship,
      player,
      crystals,
      scene,
      engine,
      camera,
      keys,
      look,
      tangent,
      Vector3,
      pool,
      live,
      byName,
      placeNear,
      lonLat,
      get bodies() {
        return state.bodies;
      },
      get mode() {
        return state.mode;
      },
      get warp() {
        return state.warp;
      },
      set target(t: string) {
        state.target =
          byName(t) ?? listed().find((b) => b.name === t) ?? [...spotsOf.values()].flat().find((b) => b.name === t);
      },
      get target(): Target | undefined {
        return state.target;
      },
      ready: () => home.finest,
    };
}
