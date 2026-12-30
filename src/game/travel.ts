// Going to a place on the Earth.
import { Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { boardDir, facing, GEAR, player, ship } from '#game/actors.ts';
import { playButton } from '#game/boot.ts';
import { mark, useAxes } from '#game/celestial.ts';
import { crystals } from '#game/crystals.ts';
import { comeHome } from '#game/deepSpace.ts';
import { root, show } from '#game/menu.ts';
import { say } from '#game/messages.ts';
import { begin } from '#game/session.ts';
import { astro, newEntry, shipModel } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { volcanoes } from '#game/surroundings.ts';
import type { Standing } from '#game/types.ts';
import { $, dot, FWD, lonLat, look, must, rot, tangent } from '#game/util.ts';
import { dropCar } from '#game/vehicles.ts';
import { city, elevation, home, pool, scenic, status, streets, tunnels, within } from '#game/worlds.ts';
import type { RideGround } from '#ship/types.ts';

/** Moves the parked ship and the player off any building or tree they were put inside. */
export function clearSpot(alone?: boolean) {
  const d0 = ship.pos.subtract(home.pos).normalize(),
    f = tangent(rot(FWD, ship.q), d0),
    best = openSpot(d0, f, 460);
  state.unsure = !streets.known(best?.d ?? d0);
  if (!best) return;
  ship.q = look(tangent(f, best.g.n), best.g.n);
  ship.pos = home.pos.add(best.d.scale(best.g.r + GEAR));
  if (alone) return;
  const u = boardDir(home),
    at = home.pos.add(u.scale(home.ground(u).r));
  Object.assign(player, { up: u, pos: at, heading: facing(at, u), face: facing(at, u) });
  state.camQ = ship.q.clone();
  state.camAbs = ship.pos.clone();
}
/** The closest place on a plate of sea ice with room for the ship, or null. */
export function plateNear(u: Vector3) {
  const e = new Vector3(-u.z, 0, u.x).normalize(),
    n = Vector3.Cross(e, u),
    at = (d: Vector3, x: number, z: number) =>
      d
        .add(e.scale(x / home.R))
        .add(n.scale(z / home.R))
        .normalize();
  for (let k = 0; k < 90; k++) {
    const a = k * 2.4,
      m = 7 * Math.sqrt(k),
      d = at(u, Math.cos(a) * m, Math.sin(a) * m);
    if (
      [
        [0, 0],
        [6, 0],
        [-6, 0],
        [0, 6],
        [0, -6],
      ].every(([x, z]) => (home.ground(at(d, x, z)) as Standing).ice)
    )
      return d;
  }
  return null;
}
/** Is there a river or a lake here, or within a few metres? */
export const soaked = (d: Vector3, m = 13) => {
  const e = new Vector3(-d.z, 0, d.x).normalize(),
    n = Vector3.Cross(e, d);
  return [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(
    ([a, b]) =>
      streets.kind(
        d
          .add(e.scale((a * m) / home.R))
          .add(n.scale((b * m) / home.R))
          .normalize(),
      ) === 2,
  );
};
/** The nearest level and dry place on Earth with room for the ship. More than 160 tries also look up to 1.5 km away, for the middle of a wide river. */
export function openSpot(d0: Vector3, f: Vector3, tries = 160) {
  const at = d0.scale(home.R),
    solid = [...home.live]
      .filter(
        (n) =>
          n.solids &&
          Vector3.Distance(must(n.C), at) < (n.rad ?? Number.NaN) + 9500 &&
          Math.acos(clamp(dot(n.dir as Vector3, d0), -1, 1)) * home.R < (n.rad ?? Number.NaN) + 400,
      )
      .flatMap((n) => {
        const o: number[][] = [],
          S = city.failed ? [...must(n.solids), ...must(n.invented)] : must(n.solids),
          C = must(n.C);
        for (let i = 0; i < S.length; i += 4) o.push([C.x + S[i], C.y + S[i + 1], C.z + S[i + 2], S[i + 3]]);
        return o;
      });
  const r = Vector3.Cross(d0, f);
  let best: { d: Vector3; g: RideGround } | null = null,
    score = -1e9;
  for (let k = 0; k < tries; k++) {
    if (k >= 160 && best) break;
    const R = k < 160 ? 11 * Math.sqrt(k) : 139 * 1.008 ** (k - 160),
      a = k * 2.4,
      d = d0
        .add(f.scale((Math.cos(a) * R) / home.R))
        .add(r.scale((Math.sin(a) * R) / home.R))
        .normalize(),
      g = home.ground(d);
    if (g.liquid || dot(g.n, d) < 0.9 || (k >= 160 && !streets.known(d)) || soaked(d)) continue;
    const p = d.scale(g.r),
      room =
        solid.reduce((m, s) => Math.min(m, Math.hypot(p.x - s[0], p.y - s[1], p.z - s[2]) - s[3]), city.room(d, 40)) -
        R * 0.02;
    if (room > score) {
      score = room;
      best = { d, g };
    }
    if (room > 22) break;
  }
  return best;
}
/** Puts the ship, the player and the Earth crystal at a real place, once its ground has loaded. */
export async function travel(s: [string, number, number, boolean?]) {
  if (playButton().disabled) return;
  pool.quiet = true;
  try {
    await trip(s);
  } catch (e) {
    console.error(e);
    $('splash').classList.add('off');
    playButton().disabled = false;
    begin();
    say('The trip did not work. Try again.');
  } finally {
    pool.quiet = false;
    pool._next();
  }
}
async function trip(s: [string, number, number, boolean?]) {
  state.going = s;
  try {
    await fly(s);
  } finally {
    state.going = null;
  }
}
async function fly(s: [string, number, number, boolean?]) {
  dropCar();
  player.chute = false;
  ship.coast = false;
  volcanoes.told.clear();
  playButton().disabled = true;
  $('splash').classList.remove('off');
  status(`Flying to ${s[0]}`, 0.15);
  show(root());
  state.view = 'ground';
  home.hold = false;
  const near = lonLat(s[1], s[2]);
  elevation.ahead(near);
  await within(elevation.spot(near, 2600), 9000);
  status(`Building ${s[0]}`, 0.5);
  if (state.sysId) comeHome();
  if (state.target?.cosmic) state.target = mark.on ? mark : home;
  if (ship.dead) {
    ship.dead = null;
    $('death').hidden = true;
    shipModel.root.setEnabled(true);
  }
  useAxes(home);
  const c = must(crystals.find((q) => q.planet === home));
  if (!c.taken) {
    c.dir = home.findSpot(near, 2500 / home.R, Math.random, 3);
    c.r = home.ground(c.dir).r;
    c.node.rotationQuaternion = look(tangent(FWD, c.dir), c.dir);
  }
  const d = home.findSpot(near, 150 / home.R, Math.random, 3),
    g = home.ground(d),
    wet = g.liquid;
  state.origin = s;
  Object.assign(ship, {
    ref: undefined,
    vel: Vector3.Zero(),
    throttle: 0,
    sx: 0,
    sy: 0,
    landed: !wet,
    auto: false,
    nav: null,
    face: null,
    drive: null,
    homing: false,
    hull: 1,
    temp: 288,
    body: home,
    pos: home.pos.add(d.scale(g.r + (wet ? 500 : GEAR))),
    q: look(tangent(scenic(home, d), g.n), g.n),
  });
  // Active volcanoes are met from the air, facing the summit.
  const sight = volcanoes.list.find((v) => v.active && dot(v.dir, near) > Math.cos(3000 / home.R));
  if (sight) {
    const t = tangent(
        near.subtract(sight.dir.scale(dot(near, sight.dir))).lengthSquared() > 1e-10 ? near.subtract(sight.dir) : FWD,
        sight.dir,
      ),
      u = sight.dir.add(t.scale(1700 / home.R)).normalize();
    let top = 0;
    for (let i = 0; i <= 8; i++) top = Math.max(top, home.ground(Vector3.Lerp(sight.dir, u, i / 8).normalize()).r);
    ship.pos = home.pos.add(u.scale(top + 420));
    ship.landed = false;
    ship.q = look(
      home.pos
        .add(sight.dir.scale(home.ground(sight.dir).r + 120))
        .subtract(ship.pos)
        .normalize(),
      u,
    );
  }
  if (wet || sight) {
    state.mode = 'ship';
    astro.root.setEnabled(false);
  } else {
    state.mode = 'foot';
    astro.root.setEnabled(true);
    const f = boardDir(home),
      at = home.pos.add(f.scale(home.ground(f).r));
    Object.assign(player, {
      planet: home,
      up: f,
      pos: at,
      v: Vector3.Zero(),
      vr: 0,
      heading: facing(at, f),
      face: facing(at, f),
      pitch: 0.06,
      grounded: true,
    });
  }
  state.cockpit = false;
  state.warp = 0;
  newEntry();
  state.camQ = ship.q.clone();
  state.blend = 1;
  state.camAbs = ship.pos.clone();
  home.finest = 0;
  const built = within(
    Promise.all([city.around(near), tunnels.around(near)]).catch(() => 0),
    8000,
  ); // only now, or the houses would be thrown away as too far
  const t0 = performance.now();
  await new Promise<void>((r) => setTimeout(r, 300));
  while (home.finest < home.terrain.maxLevel - 1 && performance.now() - t0 < 12000)
    await new Promise<void>((r) => setTimeout(r, 100));
  while (
    state.mode === 'foot' &&
    !streets.known(ship.pos.subtract(home.pos).normalize()) &&
    performance.now() - t0 < 6000
  )
    await new Promise<void>((r) => setTimeout(r, 100));
  await built;
  if (state.mode === 'foot') clearSpot();
  $('splash').classList.add('off');
  playButton().disabled = false;
  state.started = false;
  begin();
}
