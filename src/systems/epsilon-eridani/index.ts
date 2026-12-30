// Epsilon Eridani. Source: NASA Exoplanet Archive, Planetary Systems Composite Parameters table.
// https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select%20*%20from%20pscomppars%20where%20hostname%3D%27eps%20Eri%27&format=json
// Accessed 2026-12-30. Each value names its own paper in star.ts and planets.ts.

import type { KnownSystem } from '../types.ts';
import { PLANETS } from './planets.ts';
import { STAR } from './star.ts';

export const EPSILON_ERIDANI: KnownSystem = {
  source: {
    url: 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select%20*%20from%20pscomppars%20where%20hostname%3D%27eps%20Eri%27&format=json',
    accessed: '2026-12-30',
  },
  star: STAR,
  planets: PLANETS,
};
