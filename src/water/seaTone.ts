// The colour of deep water where you are, from the picture from space that the far sea is painted with.
import type { Triple } from '#core/types.ts';
import { toneOf, VEIL_DEEP } from './liquid.ts';

/** Zoom of the pictures, and pixels along their side. */
const ZOOM = 14,
  SIDE = 256;
type Pixels = (x: number, y: number) => Promise<ArrayLike<number> | null>;

/** Tile and pixel of the picture that shows a direction (y to the north pole, x to longitude 0). */
export function pixelOf([x, y, z]: Triple) {
  const n = 2 ** ZOOM,
    u = (Math.atan2(z, x) / (2 * Math.PI) + 0.5) * n,
    v = (0.5 - Math.atanh(Math.min(0.9962, Math.max(-0.9962, y))) / (2 * Math.PI)) * n,
    tx = Math.floor(u),
    ty = Math.floor(v);
  return { x: tx, y: ty, i: 4 * (Math.floor((v - ty) * SIDE) * SIDE + Math.floor((u - tx) * SIDE)) };
}

export class SeaTone {
  /** Glides to the colour of the place. */
  readonly now: Triple = [...VEIL_DEEP];
  private aim: Triple = VEIL_DEEP;
  private wait = 0;
  private readonly pixels: Pixels;
  constructor(pixels: Pixels) {
    this.pixels = pixels;
  }
  /** Once a frame near the sea. d: straight up. */
  update(dt: number, d: Triple) {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 1;
      const p = pixelOf(d);
      this.pixels(p.x, p.y).then((a) => {
        if (a && a.length > p.i + 2) this.aim = toneOf(a[p.i] / 255, a[p.i + 1] / 255, a[p.i + 2] / 255);
      });
    }
    const k = 1 - Math.exp(-dt * 1.5);
    for (const i of [0, 1, 2] as const) this.now[i] += (this.aim[i] - this.now[i]) * k;
    return this.now;
  }
}
