// The ship and the player: what they are, and places measured from the ship.
import { Mesh, MeshBuilder, Quaternion, Vector3 } from '#core/babylon.ts';
import { rng } from '#core/noise.ts';
import { scene } from '#game/render.ts';
import { state } from '#game/state.ts';
import type { Body, Crystal, Player, Ship } from '#game/types.ts';
import { FWD, look, must, rot, tangent, UP } from '#game/util.ts';
import { byName, home, START, scenic } from '#game/worlds.ts';
import { DIM } from '#ship/shipLayout.ts';
import { mat } from '#world/models.ts';

export let GEAR: number;
export let chute: Mesh;
export let ship: Ship;
export let player: Player;

export const crystalId = (c: Crystal) => `${c.sys}:${c.planet.name}`;
const KEEL = 2.1; // height of the ship's origin over the ground on its wheels, and over water on its belly
export const restOn = (g: { liquid: boolean }) => (g.liquid ? KEEL : GEAR);
/** A place in the ship's own frame: x to the right, y up, z to the nose. */
export const shipLocal = (p: Vector3) => rot(p.subtract(ship.pos), Quaternion.Inverse(ship.q));
const fromShip = (x: number, y: number, z: number) => ship.pos.add(rot(new Vector3(x, y, z), ship.q));
export const underHull = (l: Vector3) => Math.abs(l.x) < 9 && l.z > -15 && l.z < 19; // close enough to board
export const underBelly = (l: Vector3) =>
  (Math.abs(l.x) < 3 && l.z > -13 && l.z < 14) || (Math.abs(l.x) < 10 && l.z > -11 && l.z < 1); // fuselage or wing overhead
/** Inside the airframe or the engine bells, where a camera has no business. */
export const inHull = (l: Vector3) =>
  (underBelly(l) && l.y > -2.2 && l.y < 2.8) ||
  (Math.abs(l.x) < 2.8 && l.z > -16.6 && l.z <= -13 && l.y > -1.6 && l.y < 2.6);
/** Can someone standing here get in? Anywhere under the ship, or at the foot of the ramp. */
export const byShip = (pos: Vector3) => {
  const l = shipLocal(pos);
  return l.y < 3 && l.y > -9 && (underHull(l) || Math.hypot(l.x - DIM.board[0], l.z - DIM.board[2]) < 6);
};
/** The place at the foot of the ramp, and the way towards the ship from a place beside it. */
export const boardDir = (P: Body) => fromShip(DIM.board[0], 0, DIM.board[2]).subtract(P.pos).normalize();
export const facing = (pos: Vector3, up: Vector3) => tangent(ship.pos.subtract(pos), up);

export function initActors() {
  GEAR = DIM.gear;
  chute = MeshBuilder.CreateSphere(
    'chute',
    { diameter: 6, segments: 10, slice: 0.4, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  chute.scaling.y = 0.75;
  chute.material = mat(scene, 'chute', '#ff8a1e');
  must(chute.material).backFaceCulling = false;
  chute.setEnabled(false);
  const spot = home.findSpot(START, 150 / home.R, rng(12), 3);
  const shipG = home.ground(spot);
  ship = {
    pos: home.pos.add(spot.scale(shipG.r + GEAR)),
    vel: Vector3.Zero(),
    q: look(tangent(scenic(home, spot), shipG.n), shipG.n),
    rock: 0,
    deep: 0,
    stag: 0,
    phys: false,
    off: false,
    throttle: 0,
    sx: 0,
    sy: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    landed: true,
    auto: false,
    nav: null,
    face: null,
    boost: 0,
    alt: 0,
    h: 0,
    body: home,
    hull: 1,
    temp: 288,
    safety: true,
    dead: null,
    turbo: false,
    turboK: 0,
    drive: null,
    driveK: 0,
    homing: false,
    shield: 0,
  };
  player = {
    up: UP,
    pos: Vector3.Zero(),
    v: Vector3.Zero(),
    vr: 0,
    heading: rot(FWD, ship.q),
    pitch: 0.06,
    grounded: true,
    fuel: 1,
    face: rot(FWD, ship.q),
    step: 0,
    planet: home,
    jet: false,
    swim: false,
    deep: 0,
    sink: 0,
  };
  {
    const d = boardDir(home);
    player.pos = home.pos.add(d.scale(home.ground(d).r));
    player.up = d;
    player.heading = facing(player.pos, d);
    player.face = player.heading.clone();
  }
  state.target = byName('Moon');
}
