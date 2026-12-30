// Vectors [x, y, z] and quaternions [x, y, z, w] in plain doubles, so positions stay exact at planet scale. Pure module.
import type { Axis, Quat, Vec3 } from './types.ts';

/** A vector made axis by axis. */
export const vec = (of: (axis: Axis) => number): Vec3 => [of(0), of(1), of(2)];
const mapQuat = (q: Quat, of: (v: number, i: number) => number): Quat => [
  of(q[0], 0),
  of(q[1], 1),
  of(q[2], 2),
  of(q[3], 3),
];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]),
  unit = (a: Vec3, or: Vec3 = [0, 0, 1]): Vec3 => {
    const l = len(a);
    return l > 1e-12 ? mul(a, 1 / l) : or;
  };
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const table = (rows: readonly (readonly number[])[], x: number) => {
  let i = 0;
  while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
  const a = rows[i],
    b = rows[i + 1];
  return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0])));
};

/** v turned by q (body to world). unrotate: world to body. */
export function rotate(v: Vec3, q: Quat): Vec3 {
  const [x, y, z] = v,
    [qx, qy, qz, qw] = q,
    tx = 2 * (qy * z - qz * y),
    ty = 2 * (qz * x - qx * z),
    tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}
export const unrotate = (v: Vec3, q: Quat) => rotate(v, [-q[0], -q[1], -q[2], q[3]]);
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qnorm = (q: Quat) => {
  const l = Math.hypot(...q) || 1;
  return mapQuat(q, (v) => v / l);
};
export const qaxis = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
};
/** q after turning at w (body axes, rad/s) for dt seconds. */
export const qstep = (q: Quat, w: Vec3, dt: number) => {
  const r = len(w);
  return r * dt < 1e-12 ? q : qnorm(qmul(q, qaxis(mul(w, 1 / r), r * dt)));
};
/** The attitude with the nose along `forward` and the back towards `up`. */
export function qlook(forward: Vec3, up: Vec3): Quat {
  const z = unit(forward),
    x = unit(cross(up, z), unit(cross([0, 0, 1], z), [1, 0, 0])),
    y = cross(z, x);
  const [m00, m10, m20] = x,
    [m01, m11, m21] = y,
    [m02, m12, m22] = z,
    t = m00 + m11 + m22;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}
export function slerp(a: Quat, b: Quat, k: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d *= s;
  if (d > 0.9995) return qnorm(mapQuat(a, (v, i) => lerp(v, s * b[i], k)));
  const th = Math.acos(d),
    wa = Math.sin((1 - k) * th) / Math.sin(th),
    wb = (s * Math.sin(k * th)) / Math.sin(th);
  return mapQuat(a, (v, i) => v * wa + b[i] * wb);
}
