// Small things the atmosphere modules have in common. No Babylon, no DOM beyond fetch and canvas: workers and Node load it.
import type { Triple } from '../core/types.ts';

/** The coarse grid of live cloud cover: every 20° of longitude and 15° of latitude, from the south. */
export const COLS = 18,
  ROWS = 12;

export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const WAY = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** The name of a direction, in degrees from north through east. */
export const compassWord = (degrees: number) => WAY[Math.round(degrees / 45) % 8];

/** What a worker says when something went wrong. */
export const errorText = (e: unknown) => String(e instanceof Error ? e.message : e);

/** A file from the net that must arrive whole and in time. */
export async function download(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error(String(r.status));
  return r;
}

/** The red, green, blue and alpha of a picture, through a canvas of a worker. */
export function pixelsOf(picture: ImageBitmap) {
  const g = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('No 2D canvas');
  g.drawImage(picture, 0, 0);
  return g.getImageData(0, 0, g.canvas.width, g.canvas.height);
}
