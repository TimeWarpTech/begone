// The star systems we know, as data. Nothing here is wired into the game yet.

import { PEGASI_51 } from './51-pegasi/index.ts';
import { BARNARDS_STAR } from './barnards-star/index.ts';
import { EPSILON_ERIDANI } from './epsilon-eridani/index.ts';
import { KEPLER_186 } from './kepler-186/index.ts';
import { PROXIMA_CENTAURI } from './proxima-centauri/index.ts';
import { TAU_CETI } from './tau-ceti/index.ts';
import { TOI_700 } from './toi-700/index.ts';
import { TRAPPIST_1 } from './trappist-1/index.ts';
import type { KnownSystem } from './types.ts';

export * from './types.ts';
export { BARNARDS_STAR, EPSILON_ERIDANI, KEPLER_186, PEGASI_51, PROXIMA_CENTAURI, TAU_CETI, TOI_700, TRAPPIST_1 };

/** Nearest first. */
export const KNOWN_SYSTEMS: readonly KnownSystem[] = [
  PROXIMA_CENTAURI,
  BARNARDS_STAR,
  EPSILON_ERIDANI,
  TAU_CETI,
  TRAPPIST_1,
  PEGASI_51,
  TOI_700,
  KEPLER_186,
];
