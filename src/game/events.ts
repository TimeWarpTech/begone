// Things you are told about: tides, satellites, eclipses and meteors.
import { Vector3 } from '#core/babylon.ts';
import { clock, earthSun } from '#core/clock.ts';
import { clamp } from '#core/math.ts';
import { World } from '#core/quality.ts';
import { fmt, tall } from '#core/units.ts';
import { player, ship } from '#game/actors.ts';
import { craft } from '#game/celestial.ts';
import { destroy } from '#game/death.ts';
import { roofed } from '#game/earth.ts';
import { sound } from '#game/input.ts';
import { say } from '#game/messages.ts';
import { camera, scene } from '#game/render.ts';
import { weather } from '#game/rig.ts';
import { state } from '#game/state.ts';
import type { Body } from '#game/types.ts';
import { dot, must, tangent, UP } from '#game/util.ts';
import { home, planet, sea } from '#game/worlds.ts';
import type { Craft } from '#space/craft.ts';
import { Meteors } from '#space/meteors.ts';
import type { EyeView } from '#space/types.ts';
import { sunFree } from '#world/shade.ts';
import { tidal } from '#world/terrain.ts';
import { toLocal, toWorld } from '#world/turned.ts';

export let meteors: Meteors;

/** Colour of sunlight after it crosses the air to height h (km), matching the planet shader. */
let shoreAt: Vector3 | null = null;
let isShore = false;
/** Is there sea here or within 250 m? */
export function shore(d: Vector3) {
  if (shoreAt && Vector3.DistanceSquared(d, shoreAt) < (25 / home.R) ** 2) return isShore;
  shoreAt = d.clone();
  const e = tangent(UP, d),
    n = Vector3.Cross(d, e),
    wet = (q: Vector3) => {
      const h = home.terrain.height(q.x, q.y, q.z);
      return tidal(h) >= 0 || home.ground(q).liquid;
    };
  isShore =
    wet(d) ||
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([a, b]) =>
      wet(
        d
          .add(e.scale((a * 250) / home.R))
          .addInPlace(n.scale((b * 250) / home.R))
          .normalize(),
      ),
    );
  return isShore;
}
let tideTold = 0; // the Moon is only explained once per visit, where the sea moves a lot
export function tideNews(h: number) {
  const q = sea.tide;
  if (tideTold || !q?.moon || q.swing < 2 || h > 300 || !state.playing || Math.abs(must(sea.gap)[0]) > 0.05) return;
  tideTold = 1;
  const spring = q.moon.kind === 'spring',
    much = tall(q.swing, 1);
  say(
    spring ? 'Spring tide' : 'Neap tide',
    spring
      ? `${q.moon.moon === 'full Moon' ? 'Full' : 'New'} Moon: the Moon and the Sun pull together. The sea moves ${much} up and down here`
      : `Half Moon: the Moon and the Sun pull against each other. The sea moves ${much} up and down here`,
    8000,
  );
}
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
let passing: NonNullable<Craft['sats']['high']> | null | undefined = null;
export function satellites(dt: number, dim: EyeView, onEarth: boolean, up: Vector3) {
  const S = craft.sats,
    e = state.camAbs.subtract(home.pos),
    v = toLocal(home, e),
    on = !state.sysId && World.craft && e.length() < 3e7;
  S.tick(dt, state.opened && World.craft);
  S.lights(
    clock.t,
    [v.x, v.y, v.z],
    earthSun(),
    camera.position,
    dim,
    on && dim.dim > 0.02 && dim.limit > -4,
    (x: number, y: number, z: number) => toWorld(home, new Vector3(x, y, z)),
  );
  const h =
    on &&
    dim.limit > 0 &&
    onEarth &&
    state.playing &&
    state.mode === 'foot' &&
    !roofed &&
    !state.ride &&
    (weather.dim ?? 0) < 0.5
      ? S.high
      : null;
  if (h && h !== passing) {
    const d = must(byStation(h)).pos.subtract(player.pos),
      n = tangent(UP, up),
      a = Math.atan2(dot(d, Vector3.Cross(up, n)), dot(d, n));
    say(
      'Space Station',
      `It is passing over you now. Look ${COMPASS[Math.round((a / Math.PI) * 4 + 8) % 8]} for a bright moving light`,
      8000,
    );
  }
  if (!on || h || !S.high) passing = h;
}
const byStation = (s: NonNullable<Craft['sats']['high']>) => craft.list.find((c) => c.id === s.id);
// the world your eyes are used to, and the eclipse you were told about
export function eclipses(body: Body, open: number, up: Vector3, mu: number) {
  if (state.sysId || !state.playing || body !== home || (ship.alt > 100e3 && state.mode === 'ship')) return;
  const moon = planet('Moon'),
    m = moon.pos.subtract(player.planet === home && state.mode === 'foot' ? player.pos : ship.pos).normalize(),
    what = open < 0.97 && mu > 0 ? 'sun' : dot(m, up) > 0.03 && sunFree(moon, moon.pos) < 0.9 ? 'moon' : '';
  if (what === state.seenEclipse) return;
  state.seenEclipse = what;
  if (what)
    say(
      what === 'sun' ? 'Eclipse of the Sun' : 'Eclipse of the Moon',
      what === 'sun' ? 'The Moon is moving in front of the Sun' : 'The Moon is in the shadow of the Earth',
      7000,
    );
}

export function initEvents() {
  meteors = new Meteors(scene, {
    impact(d: number, size: number) {
      // Sound arrives after the flash, at 343 m/s. There is none without air.
      const air = (state.mode === 'ship' ? ship.body : player.planet).def.atmo;
      if (air)
        setTimeout(
          () => {
            sound.boom();
            state.shakeAmt = Math.max(state.shakeAmt, clamp(500 / (d + 200), 0.1, 1));
          },
          (d / 343) * 1000,
        );
      say('Meteor impact', `${fmt(d)} away`, 3000);
      if (d < size * 26) {
        ship.hull = Math.max(0.1, ship.hull - 0.4);
        if (state.mode === 'foot') {
          player.vr = 9;
          player.grounded = false;
        }
      }
    },
    collide(size: number, v: number) {
      if (size > 16) {
        destroy('meteor', ship.body, v);
        return;
      }
      ship.hull -= 0.12 + size * 0.025;
      state.shakeAmt = 1;
      sound.boom();
      if (ship.hull <= 0) destroy('meteor', ship.body, v);
      else say('Hit by a meteor', `Hull at ${Math.round(ship.hull * 100)}%`, 2500);
    },
  });
}
