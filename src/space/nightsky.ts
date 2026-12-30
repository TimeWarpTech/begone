// What the eye can still see in the sky. All light of the night counts together: the last daylight, the Moon and the cities. It becomes one number, the faintest star that shows.
import { Vector4 } from '#core/babylon.ts';
import { clamp, smooth } from '#core/math.ts';
import { type Picture, readPng } from '#core/png.ts';
import type { Triple } from '#core/types.ts';
import { lonLatOf } from '#world/terrain.ts';

const DEG = 180 / Math.PI;
/** The faintest star (magnitude) for a sky that is `x` times brighter than the natural one, 22 magnitudes per square arcsecond (Schaefer). And the other way round. */
export const faintest = (x: number) => 7.93 - 5 * Math.log10(10 ** (4.316 - (22 - 2.5 * Math.log10(x)) / 5) + 1);
const brightness = (m: number) => 10 ** (0.4 * (22 - 5 * (4.316 - Math.log10(10 ** ((7.93 - m) / 5) - 1))));
// The faintest star by the height of the Sun, in degrees.
const DUSK = [
  [-18, 6.6],
  [-15, 6.1],
  [-12, 5],
  [-9, 3],
  [-6, 1],
  [-3, -1.5],
  [0, -3.5],
  [8, -4.6],
];
const byDusk = (a: number) => {
  if (a <= -18) return 6.6;
  for (let i = 1; i < DUSK.length; i++)
    if (a < DUSK[i][0]) {
      const [p, q] = [DUSK[i - 1], DUSK[i]];
      return p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0]);
    }
  return -4.6;
};
export const DARK = faintest(1),
  SPACE = 9;

export class NightSky {
  /** The faintest star that shows. */
  declare limit: number;
  declare city: number;
  declare want: number;
  /** The glow of the cities for the shaders: its direction and strength. */
  declare light: Vector4;
  declare to: Triple;
  declare map: Promise<void> | null;
  declare wait: number;
  declare top: number;
  declare high?: number;
  /** The picture of the city lights, once it has come. */
  declare v?: Uint8Array;
  declare W: number;
  declare H: number;

  constructor() {
    Object.assign(this, {
      limit: SPACE,
      city: 0,
      want: 0,
      light: new Vector4(0, 1, 0, 0),
      to: [0, 0, 0],
      map: null,
      wait: 0,
    });
  }
  /** How much the cities brighten the sky everywhere (tools/pack-glow.mjs, from NASA's picture of the Earth at night). */
  load() {
    this.map ??= fetch('/data/glow.png')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then(readPng)
      .then((picture) => {
        // A picture that cannot be read ends up in `catch`, as one that did not come.
        const { data, width, height } = picture as Picture;
        const v = new Uint8Array(width * height);
        for (let i = 0; i < v.length; i++) v[i] = data[i * 4];
        this.W = width;
        this.H = height;
        this.v = v;
      })
      .catch(() => {
        this.map = null;
        this.wait = 1200;
      });
  }
  /** City light here, compared with the light of the natural sky. */
  glow(lon: number, lat: number) {
    if (!this.v) return 0;
    const { W, H, v } = this,
      x = ((lon + 180) / 360) * W - 0.5,
      y = clamp(((90 - lat) / 180) * H - 0.5, 0, H - 1.001),
      i = Math.floor(x),
      j = Math.floor(y),
      a = x - i,
      b = y - j,
      q = (p: number, r: number) => v[r * W + (((p % W) + W) % W)];
    return (
      2 **
        (((q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b) / 36) -
      1
    );
  }
  /** `u`: straight up, `h`: height in metres, `sun`: sine of the height of the Sun, `moon`: moonlight (1 = full Moon, high up), `hidden`: how much of an eclipse is total. */
  update(
    dt: number,
    u: { x: number; y: number; z: number },
    h: number,
    sun: number,
    moon: number,
    hidden: number,
    cities: boolean,
  ) {
    if (this.wait-- <= 0) {
      this.wait = 40;
      if (cities) this.load();
      const [lon, lat] = lonLatOf(u.x, u.y, u.z),
        c = Math.max(0.1, Math.cos(lat / DEG)),
        e = this.to;
      this.want = cities ? this.glow(lon, lat) : 0;
      let E = 0,
        N = 0,
        top = this.want;
      if (cities && this.v)
        for (let k = 0; k < 8; k++) {
          const s = Math.sin((k * Math.PI) / 4),
            t = Math.cos((k * Math.PI) / 4),
            g = this.glow(lon + (s * 0.4) / c, lat + t * 0.4);
          E += s * g;
          N += t * g;
          top = Math.max(top, g * 0.3);
        } // towards the next city it is brighter
      const l = Math.hypot(E, N),
        k = l > 1e-6 ? Math.min(0.95, l / (6 * this.want + 0.05)) / l : 0,
        a = lon / DEG,
        b = lat / DEG;
      E *= k;
      N *= k; // east and north as directions in the game
      e[0] = -Math.sin(a) * E - Math.sin(b) * Math.cos(a) * N;
      e[1] = Math.cos(b) * N;
      e[2] = Math.cos(a) * E - Math.sin(b) * Math.sin(a) * N;
      this.top = top;
    }
    const f = 1 - Math.exp(-dt * 1.5);
    this.city += (this.want - this.city) * f;
    this.high = (this.high ?? 0) + ((cities ? this.top : 0) - (this.high ?? 0)) * f;
    const a = Math.asin(clamp(sun, -1, 1)) * DEG,
      m = byDusk(a),
      day = brightness(m + (Math.max(m, 1) - m) * hidden) - 1,
      air = Math.exp(-Math.max(0, h) / 8000);
    this.limit = h > 1.5e5 ? SPACE : faintest(1 + Math.max(0, day + 35 * moon + this.city) * air);
    if (h > 6e4) this.limit += (SPACE - this.limit) * smooth(6e4, 1.5e5, h);
    const w = 0.0045 * this.high ** 0.65 * smooth(-0.03, -0.2, sun) * Math.exp(-Math.max(0, h) / 6000);
    this.light.set(this.to[0], this.to[1], this.to[2], w);
  }
  /** The Milky Way and other galaxies need a really dark sky. */
  get deep() {
    return smooth(4.9, 6.5, this.limit);
  }
}
/** How well a light of magnitude `m` shows: 0 not at all, 1 fully. `sin`: sine of its height; low in the sky it has to come through more air. */
export const seen = (m: number, limit: number, sin = 1, air = 1) =>
  smooth(-0.1, 1, limit - m - air * 0.2 * (1 / (Math.max(0, sin) + 0.05) - 0.95));
