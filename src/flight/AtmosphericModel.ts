// The air at a place: the game's own profiles (bodies.js) read through reentry.js, live wind, the air turning with the world, turbulence.
import { airAt, atmosphereVelocity, planetAir } from '../ship/reentry.js';
import { add, len, mul, smooth, sub, unit, vec } from './math.ts';
import type { AirSample, Vec3, WorldDef } from './types.ts';

/** What planetAir (reentry.js) tells about a world, as far as this module reads it. The rest is handed back to reentry.js. */
export interface PlanetAir {
  R: number;
}
/**
 * reentry.js is plain JavaScript and its `localWind = null` default reads as "only null". This says what it really takes;
 * written as a method so that the wider parameter is accepted.
 */
interface ReentryAir {
  velocity(cfg: PlanetAir, up: Vec3, h: number, options?: { localWind?: Vec3 | null; frame?: string }): number[];
}
const reentry: ReentryAir = { velocity: atmosphereVelocity };
interface SampleOptions {
  wind?: Vec3 | null;
  turbulence?: number;
  rotating?: boolean;
}

const VACUUM: Omit<AirSample, 'h'> = { rho: 0, P: 0, T: 3, sound: 300, velocity: [0, 0, 0], turbulence: 0 };
// Sum of waves in space and time: the same everywhere at the same moment, and no random numbers.
const WAVES = [
  [0.031, 0.011, -0.017, 1.3],
  [-0.007, 0.043, 0.019, 2.1],
  [0.013, -0.023, 0.057, 3.4],
];
const gust = (p: Vec3, t: number) =>
  vec((i) => {
    const [a, b, c, f] = WAVES[i];
    return (
      (Math.sin(p[0] * a + p[1] * b + p[2] * c + t * f) +
        0.6 * Math.sin(p[0] * c * 3 + p[2] * a * 2 + t * f * 2.7 + i)) /
      1.6
    );
  });

export class AtmosphericModel {
  cfg: PlanetAir | null;
  constructor(def?: WorldDef, over?: object) {
    this.cfg = def ? planetAir(def, over) : null;
  }
  /**
   * p: from the centre of the world, m. wind: the live wind here [m/s] in the same axes, or null for the usual profile.
   * turbulence: 0..1, how rough. Gives density, pressure, temperature, speed of sound, height and the velocity of the air.
   */
  sample(p: Vec3, time: number, { wind = null, turbulence = 0, rotating = true }: SampleOptions = {}): AirSample {
    const cfg = this.cfg;
    if (!cfg) return { ...VACUUM, h: len(p) };
    const h = len(p) - cfg.R,
      a = airAt(cfg, h);
    if (!(a.rho > 0)) return { ...VACUUM, h, T: a.T, sound: a.sound };
    const up = unit(p);
    // rotating: the frame turns with the ground, so still air is still. Otherwise the world's turn is added.
    const moving = reentry.velocity(cfg, up, h, { localWind: wind, frame: rotating ? 'ground' : 'inertial' });
    let velocity: Vec3 = vec((i) => moving[i]);
    if (turbulence > 0) {
      const strength =
        turbulence * (1.5 + 0.25 * len(wind ?? [0, 0, 0])) * (1 - smooth(9000, 16000, h)) * smooth(1, 40, h + 5);
      velocity = add(velocity, mul(gust(sub(p, mul(up, cfg.R)), time), strength));
    }
    return { rho: a.rho, P: a.P, T: a.T, sound: a.sound, h, velocity, turbulence };
  }
}
