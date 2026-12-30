// Diving on foot. The suit is a space suit, so there is no limit of breath. Pure module.

/** Where your feet are, from the centre of the world, and how fast you sink (less than 0) or rise. */
export type Dive = { r: number; speed: number };
/** `float`: where the feet are when you float; `bed`: the floor of the sea. Both from the centre of the world. */
export type Water = { float: number; bed: number };

const PACE = 2.5;

/** One frame in the water. Null while you only float: then the walking decides. */
export function diveStep(at: Dive, water: Water, keys: { down: boolean; up: boolean }, dt: number): Dive | null {
  const under = at.r < water.float - 0.05;
  if (water.bed >= water.float || (!under && !keys.down)) return null;
  const aim = keys.down ? -PACE : keys.up ? PACE : 0;
  let speed = at.speed + (aim - at.speed) * Math.min(1, dt * 4);
  let r = at.r + speed * dt;
  if (r <= water.bed) {
    r = water.bed;
    speed = 0;
  }
  if (r >= water.float && !keys.down) {
    r = water.float;
    speed = 0;
  }
  return { r, speed };
}
