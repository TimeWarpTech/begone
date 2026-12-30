import { Quaternion, Vector3 } from '#core/babylon.ts';

/** The turn that points z along `f`, with `u` as up. */
export const look = (f: Vector3, u: Vector3) => {
  const z = f.normalizeToNew(),
    x = Vector3.Cross(u, z).normalize();
  return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z);
};
