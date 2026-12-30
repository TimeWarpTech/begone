// Barnard's Star. Source: NASA Exoplanet Archive, Planetary Systems Composite Parameters table.
// https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select%20*%20from%20pscomppars%20where%20hostname%3D%27Barnard%27%27s%20star%27&format=json
// Accessed 2026-12-30. Each value names its own paper in star.ts and planets.ts.

import type { KnownSystem } from '../types.ts';
import { PLANETS } from './planets.ts';
import { STAR } from './star.ts';

export const BARNARDS_STAR: KnownSystem = {
  source: {
    url: 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select%20*%20from%20pscomppars%20where%20hostname%3D%27Barnard%27%27s%20star%27&format=json',
    accessed: '2026-12-30',
  },
  star: STAR,
  planets: PLANETS,
};
