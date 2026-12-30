// The ship and the person as they are seen, the air of an entry and the haze of the engines.
import { EnvProbe } from '#atmosphere/envProbe.ts';
import type { Mesh, StandardMaterial, TransformNode } from '#core/babylon.ts';
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { loose, turnSpeed } from '#core/frame.ts';
import type { Triple } from '#core/types.ts';
import { ship } from '#game/actors.ts';
import { saved } from '#game/boot.ts';
import { opts } from '#game/input.ts';
import { camera, pipe, scene } from '#game/render.ts';
import { weather } from '#game/rig.ts';
import { airMoves } from '#game/shipDrive.ts';
import { state } from '#game/state.ts';
import type { AnyMesh, Body } from '#game/types.ts';
import { must } from '#game/util.ts';
import { home, radiusOf } from '#game/worlds.ts';
import { buildPerson } from '#life/person.ts';
import { shipOf } from '#ship/fleet.ts';
import { plumeHaze } from '#ship/plume.ts';
import { atmosphereVelocity, planetAir, ReentrySim } from '#ship/reentry.ts';
import { ReentryFx } from '#ship/reentryFx.ts';
import { buildFleet } from '#ship/shipModels.ts';

export let shipModel: {
  root: TransformNode;
  readonly id: string | undefined;
  readonly model: import('#ship/types.ts').ShipModel;
  readonly flames: import('#ship/types.ts').Flame[];
  readonly gear: TransformNode;
  readonly canopy: Mesh | null;
  readonly hull: StandardMaterial;
  readonly dark: StandardMaterial;
  readonly vtol: TransformNode[];
  readonly engines: import('#ship/types.ts').EngineHandle[];
  readonly stow: (k: number) => void;
  use(k: string): import('#ship/types.ts').ShipModel;
};
export let astro: import('#life/types.ts').Person;
export let probe: EnvProbe;
export let worn: WeakSet<object>;
let reentry: ReentrySim;
export let reentryFx: ReentryFx;
let haze: import('@babylonjs/core').PostProcess;

export const casters: AnyMesh[] = [];
export const castFrom = (root: TransformNode) => {
  for (const m of root.getChildMeshes())
    if (!['flame', 'jet', 'noz'].includes(m.name)) {
      casters.push(m);
      m.receiveShadows = !['canopy', 'visor'].includes(m.name);
    }
};
const airs = new Map<string, ReturnType<typeof planetAir> | null>();
export const airOf = (def: Body['def']) => {
  if (!airs.has(def.name)) airs.set(def.name, def.type === 'sun' || def.type === 'hole' ? null : planetAir(def));
  return airs.get(def.name);
};
export const newEntry = () => {
  reentry.reset();
  reentryFx.reset();
};
/** The air flow round the ship. Under water, under ground and in warp there is none. */
export function entry(dt: number, _focus: Vector3) {
  const b = ship.body,
    rel = ship.pos.subtract(b.pos),
    h = rel.length() - radiusOf(b, rel.normalizeToNew()),
    away = state.sysId || state.warp || ship.drive || ship.rock > 0 || ship.deep > 0,
    cfg = away ? null : (airOf(b.def) ?? null);
  // With the engines on high up, ship.vel is not counted from the turning ground (frame.js): taken off, or turning alone would look like speed.
  const v =
    !ship.coast && ship.ref && !ship.ref.still
      ? ship.vel.subtract(
          turnSpeed(ship.ref, ship.pos).scaleInPlace(loose(ship.ref, Vector3.Distance(ship.pos, ship.ref.pos))),
        )
      : ship.vel;
  const wind: Triple = cfg
    ? atmosphereVelocity(cfg, rel.normalizeToNew().asArray(), h, {
        localWind: b === home ? weather.blow(h).asArray() : airMoves(b, rel.asArray(), h),
      })
    : [0, 0, 0];
  reentry.step(state.playing ? dt : 0, { cfg, h, velocity: cfg ? v.asArray() : [0, 0, 0], wind, q: ship.q });
  reentryFx.update(state.playing ? dt : 0, {
    shipRender: shipModel.root.position,
    shipRel: rel,
    q: ship.q,
    visible: !ship.dead && !state.warp && !(ship.rock > 0 || ship.deep > 0),
  });
  pipe.imageProcessing.imageProcessingConfiguration['_exposure'] = 1.15 * opts.look.bright * reentryFx.exposure + 1e-6; // written past the setter: that one makes the library check every material again, 25 ms for each small step. It must never be exactly 1, or the step is left out
}
export let hazy = false;
export let heated = false;
// The hot air of an entry first, the plume haze last.
export const showHaze = (on: boolean, hot = heated) => {
  if (heated) camera.detachPostProcess(must(reentryFx.haze));
  if (hazy) camera.detachPostProcess(haze);
  heated = hot;
  hazy = on;
  if (hot) camera.attachPostProcess(must(reentryFx.haze));
  if (on) camera.attachPostProcess(haze);
};
export const restack = () => {
  if (hazy || heated) showHaze(hazy);
}; // after the film effects changed

export function initShipFx() {
  shipModel = buildFleet(scene, saved.ship as string);
  astro = buildPerson(scene, saved.person);
  shipModel.root.rotationQuaternion = new Quaternion();
  astro.root.rotationQuaternion = new Quaternion();
  castFrom(shipModel.root);
  castFrom(astro.root);
  /** What the ship in use is like: how it flies, where the pilot sits (fleet.js). */
  state.craftNow = shipOf(must(shipModel.id));
  probe = new EnvProbe(scene);
  worn = new WeakSet(); // the sky seen in hulls, glass, the visor and paint
  // Entry into air: the bow shock, plasma, glowing hull and trail (reentry.js). Only looks: heat and damage stay with hullPhysics.
  reentry = new ReentrySim();
  reentryFx = new ReentryFx(scene, camera, {
    sim: reentry,
    shipRoot: shipModel.root,
    hullRoot: shipModel.model.root,
    quality: { field: 48 },
  });
  reentryFx.receive(astro.root.getChildMeshes());
  if (reentryFx.haze) camera.detachPostProcess(reentryFx.haze);
  // The exhaust bends the picture behind it. That pass has to come after the film effects, and only runs while the engines burn.
  haze = plumeHaze(scene, camera);
  camera.detachPostProcess(haze);
}
