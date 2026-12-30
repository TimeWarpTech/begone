// What main.js expects of every world, whether it is a planet, a gas giant, a star or a black hole.
import type { Vector3 } from '../core/babylon.ts';

export interface Air {
  T: number;
  P: number;
  rho: number;
}

export interface Ground {
  r: number;
  n: Vector3;
  liquid: boolean;
}

export interface CelestialBody {
  name: string;
  R: number;
  gravity: number;
  facts: string;
  landable: boolean;
  pos: Vector3;
  /** Direction from the body to its sun. */
  sun: Vector3;
  def: { type: string; name: string; moonOf?: string };
  /** It does not move, as between the stars. */
  still?: boolean;
  /** How it turns and moves, for worlds that do. */
  turns?: number;
  velT?: number;
  velV?: [number, number, number];
  air(h: number): Air;
  ground(dir: Vector3): Ground;
  setActive(on: boolean): void;
}
