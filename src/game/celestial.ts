// The sky as time goes by: orbits, the axes of the world you are at, stations, named places and the mark.

import { Movers } from '#city/movers.ts';
import { Mesh, MeshBuilder, Quaternion, Vector3 } from '#core/babylon.ts';
import { clock, turnFrame, turning } from '#core/clock.ts';
import { follow, glide, unturn } from '#core/frame.ts';
import type { Axes } from '#core/types.ts';
import { player, ship } from '#game/actors.ts';
import { cosmos, leaveSun, moveDeep, OUT_LY } from '#game/deepSpace.ts';
import { meteors } from '#game/events.ts';
import { the } from '#game/messages.ts';
import { scene } from '#game/render.ts';
import { state } from '#game/state.ts';
import type { Body, Mark, Target } from '#game/types.ts';
import { FWD, lonLat, look, must, tangent, UP } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { blendFrom } from '#game/view.ts';
import { home, planet, skyPos, systems } from '#game/worlds.ts';
import { LY } from '#space/cosmos.ts';
import type { SpaceCraft } from '#space/craft.ts';
import { Craft } from '#space/craft.ts';
import { FarLights } from '#space/farlights.ts';
import type { CelestialBody } from '#types/body.ts';
import { mat } from '#world/models.ts';
import { into, outOf } from '#world/spin.ts';
import { toWorld } from '#world/turned.ts';
import { WORLD_PLACES } from '#world/worldplaces.ts';

export let farLights: FarLights;
export let movers: Movers;
export let craft: Craft;
export let mark: Mark;
let markBeam: Mesh;

// Named places on other worlds. You can mark them in the list and travel there, like the cities of the Earth.
export const spotsOf = new Map<Body, Target[]>();
/** How things look after the axes changed from `old` to `now`: a direction, a rotation. */
export const turnBy = (old: Axes, now: Axes) => {
  const way = (v: Vector3) => new Vector3(...into(now, outOf(old, [v.x, v.y, v.z]))),
    q = look(way(FWD), way(UP));
  return { way, spin: (r: Quaternion) => q.multiply(r).normalize() };
};
/** Gives the game the axes of this world. Everything keeps its place among the stars, only the numbers change. */
export function useAxes(b: CelestialBody) {
  if (state.sysId || b.still || b.def.name === turning.def.name) return;
  const old = turning.axes,
    was = b.pos,
    { way, spin } = turnBy(old, turnFrame(b.def));
  for (const w of systems[0]) {
    w.pos = new Vector3(...skyPos(w.def));
    if (w.def.type !== 'sun') w.sun = w.pos.scale(-1).normalize();
  }
  const at = (p: Vector3) => way(p.subtract(was)).addInPlace(b.pos);
  ship.pos = at(ship.pos);
  ship.vel = way(ship.vel);
  ship.q = spin(ship.q);
  state.camQ = spin(state.camQ);
  state.camAbs = at(state.camAbs);
  if (state.carQ) state.carQ = spin(state.carQ);
  if (blendFrom) {
    blendFrom.rel = way(blendFrom.rel);
    blendFrom.q = spin(blendFrom.q);
  }
  player.pos = at(player.pos);
  for (const k of ['up', 'v', 'heading', 'face'] as const) if (player[k]) player[k] = way(player[k]);
  if (car) car.pos = at(car.pos);
  meteors.turn(at, way);
  craft.place();
  craft.place();
}
export function moveSky(dt: number) {
  useAxes(!state.started ? home : state.mode === 'ship' ? ship.body : player.planet);
  if (!state.sysId && ship.ref === undefined) follow(ship, ship.body);
  const from = ship.pos;
  clock.t += dt * 1000 * clock.rate;
  state.skyWait -= dt;
  if (clock.rate > 1 || state.skyWait <= 0) {
    state.skyWait = 0.5;
    const before = turning.axes,
      { way, spin } = turnBy(before, turnFrame()),
      moved = new Map<Body, Vector3>();
    for (const b of systems[0]) {
      const p = new Vector3(...skyPos(b.def)),
        d = p.subtract(b.pos);
      moved.set(b, d);
      b.pos = p;
      if (b.def.type !== 'sun') b.sun = p.scale(-1).normalize();
      if (d.lengthSquared()) meteors.shift(b, d);
    }
    if (!state.sysId) {
      // Near a planet you move along with it. Far from everything you are on your own path around the Sun.
      const old = ship.pos,
        B = ship.ref,
        d = B && moved.get(B),
        past = (clock.t - (ship.skyT ?? clock.t)) / 1000;
      if (B && B.def.name === turning.def.name) ship.pos = old.add(must(d));
      else {
        ship.pos = B ? way(old.subtract(B.pos.subtract(must(d)))).addInPlace(B.pos) : glide(ship, past, before);
        ship.vel = way(ship.vel);
        ship.q = spin(ship.q);
        state.camQ = spin(state.camQ);
      }
      const pd = moved.get(player.planet);
      if (pd) player.pos = player.pos.add(pd);
      const cd = car && moved.get(car.P as Body);
      if (cd && car) car.pos = car.pos.add(cd);
      state.camAbs = state.camAbs.add(state.mode === 'ship' ? ship.pos.subtract(old) : (pd ?? Vector3.Zero()));
    }
    ship.skyT = clock.t;
  }
  const u = !state.sysId && state.mode === 'ship' && unturn(ship, dt * clock.rate);
  if (u) {
    ship.pos = u.at(ship.pos);
    state.camAbs = u.at(state.camAbs);
    ship.vel = u.way(ship.vel);
    ship.q = u.spin(ship.q);
    state.camQ = u.spin(state.camQ);
  }
  if (state.sysId) moveDeep();
  else if (state.mode === 'ship' && !ship.landed && cosmos.ready && ship.pos.length() > OUT_LY * LY) leaveSun();
  craft.place();
  // Close to a station, share its orbit so that you can fly around it. (What the ship already moved above is taken off.)
  if (!state.sysId && !ship.landed) {
    const went = ship.pos.subtract(from),
      c = ship.nav?.craft
        ? (ship.nav as SpaceCraft)
        : craft.list.find((q) => Vector3.Distance(q.pos.subtract(q.move).add(went), ship.pos) < 20000),
      rel = c?.move.subtract(went);
    if (rel && rel.length() < 1e6) {
      ship.pos = ship.pos.add(rel);
      state.camAbs = state.camAbs.add(rel);
    }
  }
}
export function drawMark(focus: Vector3) {
  const p = mark.on && !state.sysId ? mark.pos : null,
    d = p ? Vector3.Distance(state.camAbs, p) : 1e12;
  markBeam.setEnabled(d < 4e5 && d > 25);
  if (!p || d >= 4e5) return;
  const wide = Math.max(2, d * 0.005),
    tall = Math.max(400, d * 0.35);
  markBeam.scaling.set(wide, tall, wide);
  markBeam.position = p.add(mark.dir.scale(tall / 2)).subtract(focus);
  markBeam.rotationQuaternion = look(tangent(FWD, mark.dir), mark.dir);
}

export function initCelestial() {
  farLights = new FarLights(scene);
  movers = new Movers(scene, home);
  craft = new Craft(scene, home);
  craft.site(
    'Apollo 11',
    'lander',
    planet('Moon'),
    lonLat(23.473, 0.674),
    'The first people on the Moon landed here on 20 July 1969.',
  );
  craft.site(
    'Perseverance',
    'rover',
    planet('Mars'),
    lonLat(77.451, 18.445),
    'This rover has been looking for signs of ancient life since 2021.',
  );
  for (const [n, l] of Object.entries(WORLD_PLACES)) {
    const b = systems[0].find((q) => q.name === n);
    if (b)
      spotsOf.set(
        b,
        (l as [string, number, number][]).map(([name, lon, lat]) => ({
          name,
          body: b,
          dir: lonLat(lon, lat),
          facts: `A real place on ${the(b)}`,
          get pos(): Vector3 {
            return b.pos.add(toWorld(b, this.dir).scale(b.ground(this.dir).r));
          },
          R: 1500,
          def: { type: 'place' },
        })),
      );
  }
  for (const q of craft.sites)
    spotsOf.set(q.body as Body, [
      Object.assign(q, { R: 1500, def: { type: 'place' } }),
      ...(spotsOf.get(q.body as Body) ?? []),
    ]);
  // The place marked on the map. The autopilot can fly to it like to a planet.
  mark = {
    name: '',
    mark: true,
    on: false,
    lon: 0,
    lat: 0,
    dir: UP.clone(),
    R: 0,
    def: { type: 'mark' },
    landable: false,
    facts: '',
    get pos(): Vector3 {
      return home.pos.add(toWorld(home, this.dir).scale(Math.max(home.R, home.ground(this.dir).r)));
    },
  };
  markBeam = MeshBuilder.CreateCylinder(
    'markBeam',
    { height: 1, diameterTop: 1, diameterBottom: 0.3, tessellation: 12, cap: Mesh.NO_CAP },
    scene,
  );
  markBeam.material = mat(scene, 'markBeam', '#000000', { emit: '#ff9a3c', alpha: 0.3 });
  markBeam.rotationQuaternion = new Quaternion();
  markBeam.setEnabled(false);
}
