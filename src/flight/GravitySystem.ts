// Gravity towards the centre of every body, plus what a frame that turns or falls adds. Pure module.
import { add, cross, dot, len, mul, sub } from './math.ts';
import type { GravityBody, Vec3 } from './types.ts';

/**
 * Acceleration at `p` in the frame the ship is counted in.
 * bodies: [{ pos, mu, R, omega?, axis?, J2?, accel?(p) }]. The first is the primary; its `omega` (rad/s vector) is the turn of the frame,
 * about the primary's centre. `frameAccel`: the acceleration of the frame's origin (subtracted), for worlds that orbit.
 */
export function gravityOf(bodies: GravityBody[], p: Vec3, v: Vec3 = [0, 0, 0], frameAccel: Vec3 | null = null): Vec3 {
  let a: Vec3 = [0, 0, 0];
  for (const b of bodies) {
    if (b.accel) {
      a = add(a, b.accel(p));
      continue;
    }
    const d = sub(p, b.pos),
      r = Math.max(len(d), 1),
      inside = r < b.R ? (r / b.R) ** 3 : 1; // inside a world only the mass below pulls
    a = add(a, mul(d, (-b.mu * inside) / r ** 3));
    if (b.J2) {
      // the bulge of a flattened world
      const n: Vec3 = b.axis ?? [0, 1, 0],
        s = dot(d, n) / r,
        k = (-1.5 * b.J2 * b.mu * b.R * b.R) / r ** 4;
      a = add(a, add(mul(d, (k / r) * (1 - 5 * s * s)), mul(n, 2 * k * s)));
    }
  }
  const b = bodies[0],
    w = b?.omega;
  if (w && (w[0] || w[1] || w[2])) a = sub(a, add(mul(cross(w, v), 2), cross(w, cross(w, sub(p, b.pos)))));
  return frameAccel ? sub(a, frameAccel) : a;
}
