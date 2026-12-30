// Makes the air tables of a world off the main thread. In: { id, name, atmo, R (km), starT, albedo, hand }. Layout: see airTables.js.
import * as air from './air.js';
import { computeTables, mediumFor } from './airTables.js';
onmessage = ({ data: { id, name, atmo, R, starT, albedo, hand } }) => {
  try {
    const { transmittance, multiple } = computeTables(mediumFor(air, name, atmo, { R, starT, albedo, hand }));
    postMessage({ id, transmittance, multiple }, [transmittance.buffer, multiple.buffer]);
  } catch (e) { postMessage({ id, error: String(e.message) }); }
};
