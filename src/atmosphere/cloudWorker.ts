// Makes the two noise volumes of the clouds once, off the main thread.
import { buildBase, buildDetail } from './cloudMath.ts';
import { errorText } from './shared.ts';
import type { CloudNoise, CloudNoiseRequest } from './types.ts';

self.onmessage = ({ data: { id, n } }: MessageEvent<CloudNoiseRequest & { id: number }>) => {
  try {
    const answer: CloudNoise = { base: buildBase(n), detail: buildDetail(32) };
    postMessage({ id, ...answer }, { transfer: [answer.base.buffer, answer.detail.buffer] });
  } catch (e) {
    postMessage({ id, error: errorText(e) });
  }
};
