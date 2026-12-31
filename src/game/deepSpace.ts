// Between the stars.
import { Vector3 } from '#core/babylon.ts';
import { clock, fromStars, turning } from '#core/clock.ts';
import { leaveMatrix } from '#core/matrix.ts';
import { smooth } from '#core/noise.ts';
import type { Axes, Triple } from '#core/types.ts';
import { ship } from '#game/actors.ts';
import { turnBy } from '#game/celestial.ts';
import { placeNear } from '#game/death.ts';
import { frame } from '#game/frame.ts';
import { updateNav } from '#game/hud.ts';
import { sound, starPace } from '#game/input.ts';
import { say } from '#game/messages.ts';
import { camera, camTurn, scene } from '#game/render.ts';
import { endDrive } from '#game/shipDrive.ts';
import { state } from '#game/state.ts';
import { travel } from '#game/travel.ts';
import type { Body, Deep, Target } from '#game/types.ts';
import { dot, FWD, look, must, RIGHT, rot, tangent, UP } from '#game/util.ts';
import { dropCar } from '#game/vehicles.ts';
import { nearest, nearHole, nearStar, sky, star, systems } from '#game/worlds.ts';
import { Cosmos, EDGE as EDGE_LY, LY } from '#space/cosmos.ts';
import { Star } from '#space/space.ts';
import type { CosmicGalaxy, CosmicThing, DrawContext, PlacedDef, StarDef } from '#space/types.ts';
import { AU } from '#world/bodies.ts';
import { outOf } from '#world/spin.ts';

export let deep: Deep;
export let cosmos: Cosmos;

export const galaxyNear = () => must(deep.near && 'galaxy' in deep.near ? deep.near.galaxy : null);
// Out here the ship stays at zero, and the nearest star or black hole moves around it. So nothing shakes, however far you go. The axes are those of the stars.
export const OUT_LY = 0.02;
const BACK_LY = 0.012;
const AXES: Axes = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
/** Where the ship is among the stars, in light years from the Sun. */
export const deepAt = (): Triple => {
  if (!state.sysId) return [0, 0, 0];
  const b = deep.body.pos,
    g = must(deep.guest).p;
  return [g[0] + (ship.pos.x - b.x) / LY, g[1] + (ship.pos.y - b.y) / LY, g[2] + (ship.pos.z - b.z) / LY];
};
/** From where to look at something out there: its place, and how far from it the ship stops. A galaxy is seen from above at an angle, a star from where the hull stays cool. */
export function viewOf(t: CosmicThing | Target, from: Vector3) {
  const l = from.length(),
    d = l > 0 ? from.scale(1 / l) : FWD.clone();
  if (t.kind === 'hole')
    return d
      .add(new Vector3(0, 0.22, 0))
      .normalize()
      .scale(t.R * 15);
  if (!('galaxy' in t && t.galaxy))
    return d.scale(Math.max(t.R * 5, 9.8e9 * Math.sqrt(must((t.def as Target['def']).lum))));
  const n = new Vector3(...(state.sysId ? t.galaxy.n : fromStars(t.galaxy.n))).normalize(),
    k = dot(d, n),
    side = d.subtract(n.scale(k));
  return (side.length() > 0.05 ? side.normalize() : tangent(UP, n))
    .scale(0.82)
    .add(n.scale(k < 0 ? -0.57 : 0.57))
    .normalize()
    .scale(t.R * 2);
}
/** Makes this star or black hole the one next to you. */
function host(t: CosmicThing) {
  const old = deep.guest,
    was = deep.body.pos,
    b = t.kind === 'hole' ? nearHole : nearStar;
  b.pos = old
    ? new Vector3(was.x + (t.p[0] - old.p[0]) * LY, was.y + (t.p[1] - old.p[1]) * LY, was.z + (t.p[2] - old.p[2]) * LY)
    : t.pos;
  const M = t.kind === 'hole' ? 0 : Math.min(25, Math.max(0.08, must('lum' in t.def ? t.def.lum : undefined) ** 0.286)),
    def = {
      name: t.name,
      type: t.def.type,
      R: t.R,
      gravity: t.gravity || (1.327e20 * M) / t.R ** 2,
      lum: 'lum' in t.def ? t.def.lum : undefined,
      tint: 'tint' in t.def ? t.def.tint : undefined,
      facts: t.facts,
    };
  deep.guest = t;
  deep.body = b;
  if (b instanceof Star) b.become(def as StarDef);
  else b.become(def as PlacedDef);
  (b as Body).of = t;
  systems[1].forEach((q) => {
    q.setActive(q === b);
  });
  state.bodies = [b];
  if (state.mode === 'ship') {
    ship.body = b;
    ship.ref = undefined;
  }
  if (deep.lens) {
    deep.lens = 0;
    sky.set(1);
  }
}
export function leaveSun() {
  const { way, spin } = turnBy(turning.axes, AXES),
    p = way(ship.pos),
    off = way(state.camAbs.subtract(ship.pos));
  systems[0].forEach((b) => {
    b.setActive(false);
  });
  state.sysId = 1;
  starPace(true);
  deep.guest = null;
  deep.body = nearStar;
  const sun = cosmos.thing('sun', 0);
  deep.guest = sun;
  nearStar.pos = p.scale(-1);
  host(sun);
  nearStar.pos = p.scale(-1);
  ship.pos = Vector3.Zero();
  state.camAbs = off;
  ship.vel = way(ship.vel);
  ship.q = spin(ship.q);
  state.camQ = spin(state.camQ);
  ship.ref = undefined;
  state.blend = 1;
  if (ship.nav && !ship.nav.cosmic) ship.nav = null;
  if (!state.target?.cosmic) state.target = sun;
  deep.near = null;
  deep.from = [0, 0, 0];
  deep.list = null;
  dropCar();
  sky.set(1);
  if (!deep.told) {
    deep.told = true;
    say(
      'Leaving the solar system',
      'Everything you see from here on is a real star or galaxy at its real distance. Point at one and press Q to see what it is',
      8000,
    );
  }
}
export function comeHome() {
  cosmos.enter(null);
  const { way, spin } = turnBy(AXES, turning.axes),
    off = way(state.camAbs.subtract(ship.pos)),
    p = must(deep.guest).kind === 'sun' ? way(ship.pos.subtract(deep.body.pos)) : new Vector3(AU, 0, 0);
  systems[1].forEach((b) => {
    b.setActive(false);
  });
  state.sysId = 0;
  starPace(false);
  state.bodies = systems[0];
  state.bodies.forEach((b) => {
    b.setActive(true);
  });
  sky.set(0);
  deep.lens = 0;
  ship.pos = p;
  state.camAbs = p.add(off);
  ship.vel = way(ship.vel);
  ship.q = spin(ship.q);
  state.camQ = spin(state.camQ);
  ship.ref = undefined;
  ship.skyT = clock.t;
  ship.body = nearest(ship.pos);
  if (state.target?.kind === 'sun') state.target = star();
  if (ship.nav?.kind === 'sun') ship.nav = state.target;
}
export function moveDeep() {
  state.camAbs = state.camAbs.subtract(ship.pos);
  deep.body.pos = deep.body.pos.subtract(ship.pos);
  ship.pos = Vector3.Zero();
  if (state.warp || ship.dead) return;
  const at = deepAt();
  if (!deep.near || frame % 8 === 0) {
    deep.near = cosmos.near = cosmos.nearest(at);
    if (must(deep.near.thing) !== deep.guest) host(must(deep.near.thing));
  }
  if (deep.body.pos.length() < 0.05 * LY) deep.from = at;
  if (must(deep.guest).kind === 'sun' && deep.body.pos.length() < BACK_LY * LY) comeHome();
  else if (Math.hypot(...at) > EDGE_LY) wakeUp();
}
/** How much space there is to speed up in. Near something it is the way to it. In between it grows with the way you came, and shrinks at the next galaxy. */
export function deepRoom(h: number, fwd: Vector3, up: Vector3) {
  const n = deep.near && 'galaxy' in deep.near ? deep.near : null;
  deep.facing = ship.nav ? ship.nav === deep.guest : dot(fwd, up) < -0.9995;
  if (deep.facing || !n || h < 0.05 * LY) return h;
  const at = deepAt(),
    g = n.galaxy,
    far = (p: Triple) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]);
  return Math.max(h, 0.28 * LY * Math.min(far(deep.from), Math.max(far(g.p), (g.R / LY) * 0.3)));
}
export const deepPlace = (h: number) =>
  h < 0.05 * LY
    ? ship.body.name
    : deep.near && 'galaxy' in deep.near && deep.near.inside < 1.1
      ? deep.near.galaxy.name
      : 'Between the galaxies';
/** A place among the stars of a galaxy, from its middle, in metres. The game's axes are those of the stars here. */
function among(g: CosmicGalaxy['galaxy']) {
  const n = new Vector3(...g.n).normalize(),
    side = tangent(Math.abs(n.y) < 0.9 ? UP : RIGHT, n);
  return side.scale(g.R * 0.42 * LY).add(n.scale(g.R * (g.t === 0 ? 0.1 : 0.009) * LY));
}
/** Puts the ship in front of a star, a black hole or a galaxy. `inside`: among the stars of the galaxy, half way out in its disc and a little above it, with its middle ahead. */
export function deepTo(t: CosmicThing, inside = false) {
  if (t.kind === 'sun') {
    comeHome();
    placeNear(star(), 14);
    return;
  }
  const v = inside ? among(must('galaxy' in t ? t.galaxy : undefined)) : viewOf(t, ship.pos.subtract(t.pos)),
    dest: Triple = [t.p[0] + v.x / LY, t.p[1] + v.y / LY, t.p[2] + v.z / LY],
    n = 'galaxy' in t && t.galaxy ? cosmos.nearest(dest) : { thing: t };
  host(must(n.thing));
  ship.pos = Vector3.Zero();
  deep.body.pos =
    'galaxy' in t && t.galaxy ? new Vector3(...must(n.thing).p.map((q, i) => (q - dest[i]) * LY)) : v.scale(-1);
  deep.near = null;
  deep.from = dest;
  deep.list = null;
  const d = v.scale(-1 / v.length());
  ship.q = look(d, Math.abs(d.y) > 0.98 ? RIGHT : UP);
  state.camQ = ship.q.clone();
  state.camAbs = Vector3.Zero();
  state.blend = 1;
  ship.vel.setAll(0);
  Object.assign(ship, {
    ref: undefined,
    landed: false,
    auto: false,
    nav: null,
    face: null,
    homing: false,
    drive: null,
    throttle: 0,
    boost: 0,
    hull: 1,
    temp: 280,
    sx: 0,
    sy: 0,
  });
}
/** The names of what you see: tells what is in the middle of the view and marks it, so that you can fly there. */
export function lookAtIt() {
  const f = rot(FWD, camTurn),
    v = state.sysId
      ? ([f.x, f.y, f.z] as Triple)
      : ((q) => [q[0], q[2], q[1]] as Triple)(outOf(turning.axes, [f.x, f.y, f.z])),
    near = state.bodies
      .filter((b) => !state.sysId && b !== ship.body && dot(b.pos.subtract(state.camAbs).normalize(), f) > 0.999)
      .sort((a, b) => b.R / Vector3.Distance(b.pos, state.camAbs) - a.R / Vector3.Distance(a.pos, state.camAbs))[0],
    t: Target | null = near ?? (cosmos.ready ? cosmos.pick(v, deepAt(), !!state.sysId) : null);
  sound.click();
  if (!t) {
    say('Nothing here with a name', 'Point the middle of the screen at a star or a galaxy', 2500);
    return;
  }
  state.target = t;
  if (ship.nav) ship.nav = null;
  say(t.name, t.facts, 8000);
  updateNav();
}
/** Draws the stars and galaxies. Close to a black hole they are painted into one picture first, which its gravity can bend. Returns how bright the painted sky is. */
export function drawDeep(ctx: DrawContext, dim: number) {
  const h = deep.guest?.kind === 'hole' && state.sysId ? deep.body.pos.subtract(ship.pos).length() / deep.guest.R : 1e9;
  if (deep.lens && h > 4000) {
    deep.lens = 0;
    sky.set(1);
  }
  if (deep.lens === 1 && !sky.wait) deep.lens = 2;
  const band = cosmos.update(
    state.sysId ? deepAt() : [0, 0, 0],
    camera.position,
    ctx.stars.transpose(),
    dim,
    !!state.sysId,
    deep.lens === 2,
  );
  if (state.sysId && !deep.lens && h < 3000 && cosmos.near) {
    deep.lens = 1;
    sky.set(1, cosmos.drawn, band);
  }
  nearStar.fade = state.sysId ? 1 - smooth(0.03, 0.06, deep.body.pos.length() / LY) : 1;
  return deep.lens === 1 ? 0 : band;
}
export let dreaming = false;
/** The far edge. Nobody gets here by accident. */
function wakeUp() {
  if (dreaming) return;
  dreaming = true;
  endDrive();
  ship.vel.setAll(0);
  ship.nav = null;
  ship.throttle = 0;
  state.warp = 1e-9;
  sound.boom();
  leaveMatrix(
    [
      'You flew 46.5 billion light years.',
      'Light from here never had the time to reach home.',
      'So nobody ever wrote what comes next.',
      'There is no sky here. There is only the program.',
      'Wake up.',
    ],
    () => {
      state.warp = 0;
      dreaming = false;
      travel(state.origin);
    },
  );
}

export function initDeepSpace() {
  deep = { guest: null, body: nearStar, near: null, from: [0, 0, 0], facing: false, lens: 0, list: null, listAt: 0 };
  cosmos = new Cosmos(scene, (p: Triple) =>
    state.sysId
      ? new Vector3(
          (p[0] - must(deep.guest).p[0]) * LY,
          (p[1] - must(deep.guest).p[1]) * LY,
          (p[2] - must(deep.guest).p[2]) * LY,
        ).addInPlace(deep.body.pos)
      : new Vector3(...fromStars(p)).scaleInPlace(LY),
  );
  cosmos
    .load()
    .then(() => state.finder?.forget())
    .catch((e) => console.warn('Galaxies', e));
}
