// Types shared inside src/core.
import type { CelestialBody } from '../types/body.ts';
import type { Vector3 } from './babylon.ts';

export type Triple = [number, number, number];
/** Longitude 0, 90° east and the north pole of a world, among the stars. */
export type Axes = [Triple, Triple, Triple];
export type TurningDef = { name: string; moonOf?: string };
export type WorldDef = CelestialBody['def'] & TurningDef;

/** A world as the ship moves along with it. `still` ones do not turn; `velT`, `velV` and `turns` are remembered here. */
export type FrameBody = Pick<CelestialBody, 'R' | 'pos'> & {
  def: WorldDef;
  still?: boolean;
  velT?: number;
  velV?: Triple;
  turns?: number;
};
/** What the ship flies to. A world has none of `craft`, `mark` and `body`. */
export type NavTarget = { pos: Vector3; craft?: unknown; mark?: unknown; body?: unknown };
export type FrameShip = {
  pos: Vector3;
  vel: Vector3;
  ref?: FrameBody | null;
  drift?: Triple;
  nav?: NavTarget | null;
  coast?: boolean;
  landed?: boolean;
};

/** An element or text that remembers what was last written into it. */
export type PutTarget = Node & { en?: string };
