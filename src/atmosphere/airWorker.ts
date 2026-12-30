// Makes the air tables of a world off the main thread. In: AirRequest (R in km). Layout: see airTables.js.
import * as air from './air.ts';
import { computeTables, mediumFor } from './airTables.ts';
import { errorText } from './shared.ts';
import type { AirAnswer, AirRequest } from './types.ts';

self.onmessage = ({ data: { id, name, atmo, R, starT, albedo, hand } }: MessageEvent<AirRequest>) => {
  try {
    const { transmittance, multiple } = computeTables(mediumFor(air, name, atmo, { R, starT, albedo, hand }));
    const answer: AirAnswer = { id, transmittance, multiple };
    postMessage(answer, { transfer: [transmittance.buffer, multiple.buffer] });
  } catch (e) {
    postMessage({ id, error: errorText(e) } satisfies AirAnswer);
  }
};
