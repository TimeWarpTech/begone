// How it can end, and starting again.
import { Vector3 } from '#core/babylon.ts';
import { degC, fmtV, words } from '#core/units.ts';
import { ship } from '#game/actors.ts';
import { useAxes } from '#game/celestial.ts';
import { crystals } from '#game/crystals.ts';
import { deep, deepTo } from '#game/deepSpace.ts';
import { sound } from '#game/input.ts';
import { fmtP, the } from '#game/messages.ts';
import { endDrive } from '#game/shipDrive.ts';
import { newEntry, shipModel } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import type { Body, DeathKind } from '#game/types.ts';
import { $, look, must, tangent, UP } from '#game/util.ts';
import { pressure as seaPressure } from '#water/ocean.ts';
import { inside as earthInside } from '#world/deep.ts';

const DEATHS: Record<DeathKind, (b: Body, v: number) => [string, string]> = {
  impact: (b, v) => [
    'Crashed into ' + the(b),
    `You hit the ground at ${fmtV(v)}. At that speed the ship is destroyed instantly.`,
  ],
  burn: (b) => [
    'Burned up over ' + the(b),
    'Air could not move out of the way fast enough. It was squeezed into plasma hotter than the hull could take. Real capsules survive by slowing down high up, where the air is thin.',
  ],
  wall: (_b, v) => [
    'Crashed into a building',
    `You hit the wall at ${fmtV(v)}. Turn safety on with X to bounce off instead.`,
  ],
  star: (b) => [
    `Vaporised by the ${b.name === 'Sun' ? 'Sun' : 'star'}`,
    'Sunlight alone heated the hull past melting point, long before you reached the surface. The Parker Solar Probe, the closest ever, stays 6 million km away.',
  ],
  melt: () => [
    'Lost inside the Earth',
    `${degC(earthInside(ship.rock).T)} and ${fmtP(earthInside(ship.rock).P)}. Nothing people can build lasts here. In Russia the deepest drill hole stopped at 12.3 km, because at 180 °C the rock turned soft like plastic.`,
  ],
  sea: () => [
    'Crushed by the sea',
    `The water pressed with ${fmtP(seaPressure(ship.deep))}. Navy submarines give way somewhere below 500 m. Only a few vessels ever reached the deepest place, 10,935 m down.`,
  ],
  crush: (b) => [
    'Crushed inside ' + b.name,
    `The pressure passed 100 times Earth’s. The ${b.name === 'Jupiter' ? 'real Galileo probe lasted 58 minutes here before it was lost' : 'gas only gets denser below, and there is never a surface to land on'}.`,
  ],
  hole: () => [
    'Gone',
    'Nothing comes back from inside a black hole, not even light. What is really in there nobody knows. Close to a small one the tides tear you apart first. The largest ones you cross without feeling it.',
  ],
  venus: () => [
    'Failed on Venus',
    'Heat of 460 °C soaked through the hull. The toughest real lander, Venera 13, lasted about two hours.',
  ],
  meteor: () => [
    'Hit by an asteroid',
    'Space rocks close in at hundreds of metres per second or more. One this size carries far more energy than the hull can absorb.',
  ],
  ring: (b) => [
    `Shredded in the rings of ${b.name}`,
    'The rings are countless pieces of ice, from dust to house-sized. At this speed even a pebble hits like a bomb.',
  ],
};
export const HULL_MAX = 2600; // kelvin, about what the best heat-shield ceramics survive
export function destroy(kind: DeathKind, body: Body, v: number) {
  if (ship.dead) return;
  const [t, why] = DEATHS[kind](body, v);
  ship.dead = { body, kind, t: 0 };
  endDrive();
  ship.nav = null;
  ship.auto = false;
  ship.vel.setAll(0);
  ship.throttle = 0;
  sound.boom();
  state.shakeAmt = 1;
  shipModel.root.setEnabled(false);
  $('deathTitle').textContent = t;
  $('deathWhy').textContent = words(why);
  $('flash').style.opacity = '1';
  setTimeout(() => {
    $('flash').style.opacity = '0';
    $('death').hidden = false;
  }, 260);
}
export function placeNear(b: Body, mult = 3) {
  useAxes(b);
  const side = tangent(new Vector3(0.3, 1, 0.2), b.sun),
    c = crystals.find((q) => q.planet === b && !q.taken),
    dir = c
      ? c.dir.add(tangent(UP, c.dir).scale(45 / b.R)).normalize()
      : b.sun.scale(0.8).add(side.scale(0.6)).normalize();
  ship.pos = b.pos.add(dir.scale(b.R * mult));
  ship.ref = undefined;
  ship.vel.setAll(0);
  ship.q = look(dir.scale(-1), tangent(UP, dir));
  state.camQ = ship.q.clone();
  state.blend = 1;
  Object.assign(ship, {
    landed: false,
    auto: false,
    nav: null,
    face: null,
    homing: true,
    drive: null,
    throttle: 0,
    boost: 0,
    hull: 1,
    temp: 280,
    sx: 0,
    sy: 0,
    body: b,
  });
}
export function respawn() {
  const b = must(ship.dead).body;
  ship.dead = null;
  newEntry();
  $('death').hidden = true;
  shipModel.root.setEnabled(true);
  if (state.sysId) {
    deepTo(must(deep.guest));
    return;
  }
  placeNear(b, b.def.type === 'sun' ? 14 : b.def.type === 'hole' ? 14 : 3);
}
