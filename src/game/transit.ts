// Trains, road traffic and riding along.
import { LiveTrains } from '#city/liveTrains.ts';
import { Parked } from '#city/parked.ts';
import { Rails } from '#city/rails.ts';
import { RealCars } from '#city/realCars.ts';
import { Traffic } from '#city/traffic.ts';
import type { Train } from '#city/trains.ts';
import { RIDE, Trains } from '#city/trains.ts';
import { Vector3 } from '#core/babylon.ts';
import { clock } from '#core/clock.ts';
import { clamp } from '#core/math.ts';
import { World } from '#core/quality.ts';
import { player, ship } from '#game/actors.ts';
import { frame } from '#game/frame.ts';
import { key, sound } from '#game/input.ts';
import { say } from '#game/messages.ts';
import { ambient, camTurn, scene, sunLight } from '#game/render.ts';
import { astro } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { dot, FWD, look, must, rot, tangent } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { startBlend } from '#game/view.ts';
import { city, home, hourAt, places, standOn, streets, tunnels } from '#game/worlds.ts';
import { Impostors } from '#world/impostor.ts';
import { lonLatOf } from '#world/terrain.ts';
import { RealTrees } from '#world/trees.ts';

export let rails: Rails;
export let trains: Trains;
export let traffic: Traffic;
export let parked: Parked;
export let impostors: Impostors;
export let realCars: RealCars;
export let realTrees: RealTrees;

// Trains keep left in these countries, and in some of them only the metro keeps right.
const LEFT = new Set([
  'United Kingdom',
  'Ireland',
  'France',
  'Belgium',
  'Italy',
  'Switzerland',
  'Sweden',
  'Portugal',
  'Japan',
  'India',
  'China',
  'Taiwan',
  'Australia',
  'New Zealand',
  'South Africa',
  'Thailand',
  'Indonesia',
  'Malaysia',
  'Pakistan',
  'Bangladesh',
  'Sri Lanka',
  'Egypt',
  'Israel',
  'Argentina',
]);
const LEFT_METRO = new Set(['United Kingdom', 'Japan', 'India', 'Australia', 'Thailand', 'Malaysia', 'Argentina']);
const LEFT_ROAD = new Set([
  'United Kingdom',
  'Ireland',
  'Malta',
  'Cyprus',
  'Northern Cyprus',
  'N. Cyprus',
  'Isle of Man',
  'Jersey',
  'Guernsey',
  'Japan',
  'Hong Kong',
  'Hong Kong S.A.R.',
  'Macao',
  'Macau',
  'Macao S.A.R',
  'India',
  'Pakistan',
  'Bangladesh',
  'Sri Lanka',
  'Nepal',
  'Bhutan',
  'Maldives',
  'Thailand',
  'Malaysia',
  'Singapore',
  'Brunei',
  'Indonesia',
  'Timor-Leste',
  'East Timor',
  'Australia',
  'New Zealand',
  'Fiji',
  'Papua New Guinea',
  'Solomon Islands',
  'Samoa',
  'Tonga',
  'Tuvalu',
  'Kiribati',
  'Nauru',
  'Cook Islands',
  'Niue',
  'Norfolk Island',
  'Kenya',
  'Uganda',
  'Tanzania',
  'United Republic of Tanzania',
  'Zambia',
  'Zimbabwe',
  'Malawi',
  'Mozambique',
  'Botswana',
  'Namibia',
  'South Africa',
  'Lesotho',
  'Eswatini',
  'eSwatini',
  'Kingdom of eSwatini',
  'Swaziland',
  'Mauritius',
  'Seychelles',
  'Saint Helena',
  'Jamaica',
  'Bahamas',
  'The Bahamas',
  'Barbados',
  'Trinidad and Tobago',
  'Guyana',
  'Suriname',
  'Grenada',
  'Dominica',
  'Saint Lucia',
  'Saint Vincent and the Grenadines',
  'Saint Kitts and Nevis',
  'Antigua and Barbuda',
  'Bermuda',
  'Cayman Islands',
  'British Virgin Islands',
  'United States Virgin Islands',
  'Anguilla',
  'Montserrat',
  'Turks and Caicos Islands',
  'Falkland Islands',
  'Falkland Islands / Malvinas',
  'Brunei Darussalam',
]);
export function moveTraffic(dt: number) {
  const foot = state.mode === 'foot';
  if ((foot ? player.planet : ship.body) !== home || state.sysId || state.warp || (!foot && ship.vel.length() > 300)) {
    traffic.clear();
    parked.clear();
    return;
  }
  if (!World.cars && !World.parked) return;
  const v = (foot ? player.pos : ship.pos).subtract(home.pos),
    l = v.length(),
    d = v.scale(1 / l),
    g = home.ground(d),
    alt = l - Math.max(g.r, home.R);
  if (alt > 900) {
    traffic.clear();
    parked.clear();
    return;
  }
  const [lon] = lonLatOf(d.x, d.y, d.z),
    day = new Date(clock.t + lon * 240000).getUTCDay(),
    t = alt < -3 ? tunnels.at(d, l + 0.6) : null,
    things = state.ride ? [] : [v];
  if (car && car.P === home) things.push(car.pos.subtract(home.pos));
  if (ship.body === home && ship.landed && foot) things.push(ship.pos.subtract(home.pos));
  traffic.update(
    dt,
    v,
    alt,
    (!!state.ride && !state.ride.t.cars[state.ride.i].out) || !!t?.seg.road.rail,
    hourAt(lon),
    day === 0 || day === 6,
    things,
    { p: state.camAbs.subtract(home.pos), f: rot(FWD, camTurn) },
    frame,
  );
  parked.update(
    dt,
    v,
    alt,
    alt < -3,
    [
      ship.body === home ? ([ship.pos.subtract(home.pos), 17] as [Vector3, number]) : null,
      car && car.P === home ? ([car.pos.subtract(home.pos), 3] as [Vector3, number]) : null,
    ].filter((q) => q !== null),
    frame,
  );
}
export function boardTrain({ t, i, z }: { t: Train; i: number; z: number }) {
  const c = t.cars[i],
    f = tangent(player.heading, c.u);
  state.ride = { t, i, x: 0, z, yaw: Math.atan2(dot(f, c.r), dot(f, c.f)), at: player.pos.subtract(home.pos) };
  player.v.setAll(0);
  player.vr = 0;
  player.grounded = true;
  astro.jets.forEach((j) => {
    j.setEnabled(false);
  });
  startBlend();
  sound.click();
  const n = trains.coming(t);
  say(
    t.real ? must(t.name) : n ? `Next: ${n}` : must(t.stop).h.name,
    t.real && n ? `Next: ${n}. Walk around, or wait and press E` : 'Walk around, or wait for a station and press E',
    4500,
  );
}
export function leaveTrain() {
  const { t, i, z } = must(state.ride);
  if (!t.stop || t.stop.shut) {
    say('Wait for the next station', '', 1800);
    return;
  }
  // The closest door with a floor outside it: first on the platform side, then on the other one, then from the next carriages.
  let d: Vector3 | null = null,
    g: { r: number } | null = null,
    c: Train['cars'][number] | null = null;
  const door = Math.abs(z - 4) < Math.abs(z + 4) ? 4 : -4;
  for (const k of [i, i + 1, i - 1, i + 2, i - 2, i + 3, i - 3, i + 4, i - 4, i + 5, i - 5])
    for (const x of [t.stop.side * 2.5, t.stop.side * 1.9, -t.stop.side * 2.5])
      for (const q of [door, -door]) {
        if (g || !t.cars[k]) continue;
        const p = trains.world(t.cars[k], x, 0.2, q),
          l = p.length(),
          u = p.normalizeToNew(),
          at: { r: number; liquid?: boolean } | false | null = t.cars[k].out
            ? !city.inside(u, l + 1) && standOn(home, u, l + 0.8, true)
            : tunnels.at(u, l + 0.8);
        if (at && !at.liquid && Math.abs(at.r - l) < (t.cars[k].out ? 2.2 : 1.5)) {
          d = u;
          g = at;
          c = t.cars[k];
        }
      }
  if (!g) {
    say('No platform here', 'Stay on until the next station', 2500);
    return;
  }
  t.left = true;
  state.ride = null;
  d = must(d);
  const f = tangent(must(c).f, d);
  Object.assign(player, {
    up: d,
    pos: home.pos.add(d.scale(g.r)),
    v: Vector3.Zero(),
    vr: 0,
    heading: f,
    face: f,
    grounded: true,
  });
  startBlend();
  sound.click();
}
/** Moves you along with the train. Anything that takes you somewhere else, like fast travel, ends the ride. */
export function updateRide(dt: number) {
  const r = must(state.ride);
  if (Vector3.Distance(player.pos.subtract(home.pos), r.at) > 30 || !trains.list.includes(r.t)) {
    state.ride = null;
    return false;
  }
  r.yaw += state.mx * 0.0024 + (key('ArrowRight') - key('ArrowLeft')) * dt * 2;
  player.pitch = clamp(player.pitch + state.my * 0.0022 + (key('ArrowDown') - key('ArrowUp')) * dt * 1.4, -1.2, 1.35);
  const fw = key('KeyW') - key('KeyS'),
    sd = key('KeyD') - key('KeyA'),
    l = Math.hypot(fw, sd) || 1,
    s = Math.sin(r.yaw),
    k = Math.cos(r.yaw),
    dx = ((s * fw + k * sd) / l) * 2.6 * dt,
    dz = ((k * fw - s * sd) / l) * 2.6 * dt;
  r.x = clamp(r.x + dx, -RIDE.x, RIDE.x);
  r.z = clamp(r.z + dz, -RIDE.z, RIDE.z);
  const c = r.t.cars[r.i];
  r.at = trains.world(c, r.x, RIDE.floor, r.z);
  player.pos = home.pos.add(r.at);
  player.up = c.u;
  player.heading = tangent(c.f.scale(k).add(c.r.scale(s)), c.u);
  if (fw || sd) r.face = Math.atan2(dx, dz);
  const a = r.face ?? r.yaw;
  player.face = c.f.scale(Math.cos(a)).add(c.r.scale(Math.sin(a)));
  player.step += fw || sd ? dt * 4 : 0;
  astro.walk(player.step, fw || sd ? 1.4 : 0);
  astro.root.rotationQuaternion = look(player.face, player.up);
  return true;
}
/** Metro trains run while you are below ground, the others while you are outside. */
export function moveTrains(dt: number) {
  const foot = state.mode === 'foot';
  if (!foot) state.ride = null;
  if ((foot ? player.planet : ship.body) !== home || state.sysId || state.warp) {
    state.ride = null;
    trains.clear();
    return;
  }
  const v = (foot ? player.pos : ship.pos).subtract(home.pos),
    l = v.length(),
    things = [v];
  if (l > home.R + 11000 || (!foot && ship.vel.length() > 600)) {
    trains.clear();
    return;
  }
  rails.update(v.scale(1 / l), l - home.R - Math.max(0, home.ground(v.scale(1 / l)).r - home.R), dt, frame);
  if (car && car.P === home) things.push(car.pos.subtract(home.pos));
  trains.update(dt, v, l < home.R + 9000 && home.ground(v.scale(1 / l)).r - l > 3, things, state.ride);
}

export function initTransit() {
  rails = new Rails(home, city, tunnels, streets);
  trains = new Trains(scene, home, tunnels, rails, {
    doors: (t: Train, open: boolean) => {
      if (t.cars.some((c) => (c.near ?? Infinity) < 60)) {
        if (open) sound.tone(660, 0, 0.35, 0.12, 'sine', 520);
        else
          [880, 700, 880].forEach((f, i) => {
            sound.tone(f, i * 0.16, 0.14, 0.1, 'square');
          });
      }
      if (state.ride?.t === t) {
        if (open) say(must(t.stop).h.name, 'E to get off', 5000);
        else {
          const n = trains.coming(t);
          if (n) say(`Next: ${n}`, '', 3000);
        }
      } else if (open && t.real && state.mode === 'foot' && t.cars.some((c) => (c.near ?? Infinity) < 45))
        say(must(t.name), 'E to get on', 5000);
    },
    turned: (t: Train) => {
      if (state.ride?.t !== t) return;
      Object.assign(state.ride, {
        i: t.cars.length - 1 - state.ride.i,
        x: -state.ride.x,
        z: -state.ride.z,
        yaw: state.ride.yaw + Math.PI,
        face: state.ride.face === undefined ? undefined : state.ride.face + Math.PI,
      });
      say('End of the line', 'The train goes back', 3500);
    },
  });
  trains.live = new LiveTrains((lon, lat) => places.at(lon, lat).name === 'Finland');
  trains.left = (q) => {
    const [lon, lat] = lonLatOf(...q.a.d);
    return (q.road.metro ? LEFT_METRO : LEFT).has(places.at(lon, lat).name);
  };
  traffic = new Traffic(scene, home, city, tunnels, rails, trains, {
    left: (n) => {
      const [lon, lat] = lonLatOf(...n.d());
      return (
        LEFT_ROAD.has(places.at(lon, lat).name) ||
        (lon > 113.8 && lon < 114.45 && lat > 22.13 && lat < 22.51) ||
        (lon > 113.52 && lon < 113.6 && lat > 22.1 && lat < 22.22)
      );
    }, // Hong Kong and Macau belong to China but drive on the left
    honk: (c) => {
      sound.tone(c.big ? 270 : 390, 0, 0.35, 0.12, 'sawtooth');
      sound.tone(c.big ? 340 : 490, 0, 0.35, 0.1, 'sawtooth');
    },
  });
  trains.traffic = traffic;
  parked = new Parked(scene, home, city, traffic, rails, streets);
  // Far cars and trees are drawn as flat pictures of themselves, lit like the real ones.
  impostors = new Impostors(scene, { sun: sunLight, sky: ambient });
  traffic.pictures = parked.pictures = home.pictures = impostors;
  // The real models are downloaded only when you are near something that is drawn with them.
  realCars = new RealCars(scene, home);
  realTrees = new RealTrees(scene);
  realCars.pictures = realTrees.pictures = impostors;
  traffic.real = parked.real = realCars;
  home.leafy = realTrees;
}
