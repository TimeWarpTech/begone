// Drawing that the maps have in common. No DOM is touched before a function is called: the worker and Node load it.
import { clamp } from '#core/math.ts';
import { mercator } from '#world/terrain.ts';
import type { CanvasSize, MapPlaces, PictureCache, Point2 } from './types.ts';

export const TAU = Math.PI * 2;
/** The sea and the land of the flat maps. */
export const WATER = '#a9d9f5',
  LAND = '#f4f1ea';

export function context2d(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No 2D canvas');
  return g;
}

/** Makes the canvas as sharp as the screen and draws in points from here on. Null while it is not on the page. */
export function fitCanvas(c: HTMLCanvasElement, g: CanvasRenderingContext2D): CanvasSize | null {
  const W = c.clientWidth,
    H = c.clientHeight,
    r = Math.min(2, devicePixelRatio || 1);
  if (!W) return null;
  if (c.width !== Math.round(W * r) || c.height !== Math.round(H * r)) {
    c.width = Math.round(W * r);
    c.height = Math.round(H * r);
  }
  g.setTransform(r, 0, 0, r, 0, 0);
  return { W, H };
}

/** The picture of a world, loaded once. Null until it is here. */
export function worldPicture(cache: PictureCache, name: string | undefined) {
  if (!name) return null;
  if (!cache[name]) {
    cache[name] = new Image();
    cache[name].src = `/tex/s/${name}.jpg`;
  }
  return cache[name].complete && cache[name].naturalWidth ? cache[name] : null;
}

/** Adds the country shapes to the path. `span`: how wide the whole world is, so that no line runs across it. */
export function traceOutlines(
  g: CanvasRenderingContext2D,
  countries: MapPlaces['countries'],
  project: (lon: number, lat: number) => Point2,
  span: number,
) {
  for (const q of countries)
    for (const p of q.p) {
      let last: number | null = null;
      for (let i = 0; i < p.length; i += 2) {
        const [x, y] = project(p[i], p[i + 1]);
        if (last === null || Math.abs(x - last) > span / 2) g.moveTo(x, y);
        else g.lineTo(x, y);
        last = x;
      }
    }
}

/** A place on the whole map (0 to 1). Near the poles the projection runs away, so it stops short of them. */
export const mapPoint = (lon: number, lat: number): Point2 => {
  const [u, v] = mercator(lon, clamp(lat, -84.9, 84.9));
  return [u, v];
};

/** Column `x` of `n` around the world. */
export const column = (x: number, n: number) => ((x % n) + n) % n;

/** The pin that says where you are on the maps of space, its point at x, y. */
export function youPin(g: CanvasRenderingContext2D, x: number, y: number, word: string, wordX: number) {
  g.fillStyle = '#7dffe0';
  g.strokeStyle = '#04201a';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x, y - 24);
  g.lineTo(x + 7, y - 10);
  g.lineTo(x, y - 2);
  g.lineTo(x - 7, y - 10);
  g.closePath();
  g.fill();
  g.stroke();
  g.lineWidth = 3.5;
  g.strokeStyle = '#080312';
  g.strokeText(word, wordX, y - 33);
  g.fillStyle = '#7dffe0';
  g.fillText(word, wordX, y - 33);
}
