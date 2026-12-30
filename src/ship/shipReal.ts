// Drop-in replacement for buildShip in models.js: the same { root, flames, gear, canopy, hull, dark }, plus { arrays, engines, dim }.
import type { Scene } from '../core/babylon.ts';
import { buildEngine } from './engines.ts';
import { buildShipHull } from './shipHull.ts';

export const buildShipReal = (scene: Scene) => buildShipHull(scene, buildEngine);
