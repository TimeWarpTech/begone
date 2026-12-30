// Under the sea near the coast: the underwater world of src/underwater, over the real bed.
// It draws the whole picture while a diving ship is under water, seen from its nose. Deeper than REEF, and elsewhere, ocean.js draws as before.
import { type Engine, Vector3 } from '../core/babylon.ts';
import { Q } from '../core/quality.ts';
import { Underwater } from '../underwater/underwater.ts';
import { tangentFrame } from './meshes.ts';
import type { NearSea } from './nearSea.ts';
import type { Ocean } from './ocean.ts';
import type { DiveEnv, SeaWorld } from './types.ts';

/** Deepest bed with a reef on it, m. */
export const REEF = 40;

export class Dive {
  declare engine: Engine;
  declare home: SeaWorld;
  declare ocean: Ocean;
  declare near: NearSea;
  declare uw: Underwater | null;
  declare on: boolean;
  declare off: boolean;
  /** The frame of the dive: straight up, east and north. */
  declare d: Vector3;
  declare e: Vector3;
  declare n: Vector3;
  declare depths: Map<number, number>;
  constructor(engine: Engine, home: SeaWorld, ocean: Ocean, near: NearSea) {
    Object.assign(this, { engine, home, ocean, near, uw: null, on: false, off: false });
    this.depths = new Map();
  }

  /** Depth of the bed below a direction: that of the sea near you where it reaches, else the map's. */
  depth(d: Vector3) {
    const made = this.near.depthAt(d);
    if (made !== null) return made;
    const map = this.ocean.depth(d);
    return map > 0 ? Math.max(8, map) : 0; // the map says 1 m where it does not know
  }
  /** Height of the bed at a place of the local frame, kept on a grid of 2 m. */
  _floor(x: number, z: number) {
    const at = (i: number, j: number) => {
      const k = i * 100000 + j;
      let v = this.depths.get(k);
      if (v === undefined) {
        v = -Math.max(
          0.6,
          this.depth(
            this.d
              .scale(this.home.R)
              .addInPlace(this.e.scale(i * 2))
              .addInPlace(this.n.scale(j * 2))
              .normalize(),
          ),
        );
        this.depths.set(k, v);
      }
      return v;
    };
    const u = x / 2,
      w = z / 2,
      i = Math.floor(u),
      j = Math.floor(w),
      a = u - i,
      b = w - j;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  }
  _enter(d: Vector3) {
    const { e, n } = tangentFrame(d);
    this.d = d.clone();
    this.e = e;
    this.n = n;
    this.depths.clear();
    this.uw?.dispose();
    const uw = new Underwater(this.engine, {
      seed: 7,
      medium: 'clear',
      depth: this.depth(d),
      floor: (x, z) => this._floor(x, z),
      state: { ...(this.near.state ?? { height: 0.9, period: 8, dir: 0.3, windSpeed: 4, windDir: 0.5 }) },
      quality: Q.name === 'ultra' ? 'high' : 'medium',
    });
    this.uw = uw;
    uw.first = 4; // the rest of the reef arrives a piece a frame: all at once stopped the game for 2.6 s
  }

  /**
   * Once a frame. eye, forward, up: of the ship, in the game's space. under: a ship of yours is under water.
   * env: { sun (direction), day 0..1, clouds 0..1, lamp }. True when this draws the picture.
   */
  update(dt: number, eye: Vector3, forward: Vector3, under: boolean, env: DiveEnv) {
    const v = eye.subtract(this.home.pos),
      l = v.length(),
      d = v.scale(1 / l);
    if (!under || this.off || Q.lite) {
      this.on = false;
      if (this.uw) {
        this.uw.dispose();
        this.uw = null;
      }
      return false;
    }
    const deep = this.depth(d);
    if (deep > REEF || deep < 1) {
      this.on = false;
      return false;
    }
    if (!this.uw || Vector3.Distance(d, this.d) * this.home.R > 600) this._enter(d);
    const uw = this.uw;
    if (!uw) return false;
    const local = (q: Vector3) => new Vector3(Vector3.Dot(q, this.e), Vector3.Dot(q, this.d), Vector3.Dot(q, this.n));
    const at = local(v);
    at.y -= this.home.R + this.home.terrain.tide.now;
    const floor = this._floor(at.x, at.z);
    at.y = Math.max(at.y, floor + 0.9);
    uw.reef.depth = -floor;
    const f = local(forward),
      s = local(env.sun),
      day = env.day;
    uw.update(dt, {
      camera: { position: at, target: at.add(f), fov: 1.1 },
      lamp: env.lamp,
      env: {
        sunDir: [s.x, s.y, s.z],
        sunColor: [3.2 * day, 3.05 * day, 2.8 * day],
        skyTop: [0.14 * day + 0.002, 0.3 * day + 0.004, 0.62 * day + 0.01],
        skyHorizon: [0.55 * day + 0.006, 0.68 * day + 0.009, 0.82 * day + 0.016],
        clouds: env.clouds,
      },
    });
    this.on = true;
    return true;
  }
  render() {
    this.uw?.render();
  }
}
