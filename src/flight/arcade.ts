// How the ship gains and loses speed in arcade flying, and the speeds at which the invented drive and the forces hand over. Pure module.
// `craft` is a ship of fleet.js: accel, top, turn and brake are times what the Atlas does.
import { type Reach, spaceLine } from './drive.ts';
import { vec } from './math.ts';
import type { ShipTraits, Vec3 } from './types.ts';

type Craft = Pick<ShipTraits, 'accel' | 'top' | 'brake'>;
interface SpeedSetting {
  room: number;
  limit?: number;
  turbo?: number;
  craft: Craft;
  off?: boolean;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)),
  smooth = (a: number, b: number, x: number) => {
    const k = clamp((x - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };
const len = (v: Vec3) => Math.hypot(...v),
  ease = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/**
 * Speeds in m/s at full power. room: distance to the nearest ground; limit: what the hull survives here; off: safety off.
 * Cruise and boost stay below the limit, so that boost and turbo always add something.
 */
export function arcadeSpeeds({ room, limit = Infinity, turbo = 0, craft, off = false }: SpeedSetting) {
  const cruise = Math.max(250 * craft.top, room * 0.45 * craft.top, off ? 1500 : 0),
    fast = Math.max(700 * craft.top, room * 1.1 * craft.top, off ? 9000 : 0) * (1 + turbo);
  return { cruise: Math.min(cruise, limit * 0.6), fast: Math.min(fast, limit * (0.85 + 0.15 * turbo)) };
}
/** The next velocity on the way to `aim`. Quick off the mark, then faster and faster; the same at every frame rate. */
export function arcadeStep(vel: Vec3, aim: Vec3, dt: number, craft: Craft): Vec3 {
  const v = len(vel),
    up = len(aim) > v,
    k = ease(up ? 2.2 * craft.accel : 3 * craft.brake, dt),
    n = vec((i) => vel[i] + (aim[i] - vel[i]) * k),
    l = len(n);
  const cap = v * Math.exp(2.2 * craft.accel * dt) + 180 * craft.accel * dt;
  return up && l > cap ? vec((i) => (n[i] * cap) / l) : n;
}
/** What is left of the speed after braking for dt. Below 5 m/s it stands. */
export const arcadeBrake = (speed: number, dt: number, craft: Craft) => {
  const v = speed * Math.exp(-6 * craft.brake * dt);
  return v < 5 ? 0 : v;
};
/** From the automatic speed near a world to the speed the pilot has set in open space, without a jump. */
export const blendSet = (base: number, own: number, h: number, body: Reach) =>
  own ? base * (own / base) ** smooth(0.8, 2, h / spaceLine(body)) : base;
/** Fastest speed at which the forces take over from the invented drive at height h: above it, that drive slows down first. */
export const handover = (h: number, limit = Infinity) => Math.min(250 + Math.max(0, h) * 0.05, 0.6 * limit);
