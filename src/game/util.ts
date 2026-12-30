// The small helpers of the game's glue: elements of the page, and vectors on a round world.
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { put } from '#core/i18n.ts';

/** The element of the page with this id. The page has them all: a missing one is a mistake in index.html. */
export function $(id: string): HTMLElement {
  return must(document.getElementById(id), `element #${id}`);
}
/** The same for a control, which has more to it than any element. */
export function field<T extends HTMLElement>(id: string, kind: new () => T): T {
  const e = $(id);
  if (!(e instanceof kind)) throw new TypeError(`#${id} is not a ${kind.name}`);
  return e;
}
/** A value that has to be there. */
export function must<T>(value: T | null | undefined, what = 'a value'): T {
  if (value === null || value === undefined) throw new TypeError(`Missing ${what}`);
  return value;
}
export const write = (id: string, text: unknown) => put($(id), text);
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
export const UP = Vector3.Up(),
  FWD = Vector3.Forward(),
  RIGHT = Vector3.Right(),
  dot = Vector3.Dot;
export const rot = (v: Vector3, q: Quaternion) => v.applyRotationQuaternion(q);
/** Rotation whose +Z points along `f` and whose +Y is as close to `u` as possible. */
export const look = (f: Vector3, u: Vector3) => {
  const z = f.normalizeToNew(),
    x = Vector3.Cross(u, z).normalize();
  return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z);
};
export const flat = (v: Vector3, up: Vector3) => v.subtract(up.scale(dot(v, up)));
export const tangent = (v: Vector3, up: Vector3): Vector3 => {
  const t = flat(v, up);
  return t.lengthSquared() < 1e-8 ? tangent(Math.abs(up.y) < 0.9 ? UP : RIGHT, up) : t.normalize();
};
export const lonLat = (lon: number, lat: number) => {
  const a = (lon * Math.PI) / 180,
    b = (lat * Math.PI) / 180;
  return new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a));
};
