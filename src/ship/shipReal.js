// Drop-in replacement for buildShip in models.js: the same { root, flames, gear, canopy, hull, dark }, plus { arrays, engines, dim }.
import { buildShipHull } from './shipHull.js';
import { buildEngine } from './engines.js';

export const buildShipReal = (scene) => buildShipHull(scene, buildEngine);
