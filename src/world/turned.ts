// The game's axes belong to the world you are at. Every other world has its own angle, so it is drawn from its own axes and turned on the graphics card.
import { Matrix, type ShaderMaterial, Vector3 } from '#core/babylon.ts';
import { clock, turning } from '#core/clock.ts';
import type { Triple } from '#core/types.ts';
import { shadeFor } from './shade.ts';
import { axesOf, into } from './spin.ts';
import type { Basis, BasisOwner, TurnedBody, ViewContext } from './types.ts';

const UNTURNED = Matrix.Identity(),
  PLAIN = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)],
  dot = Vector3.Dot;
/** The axes of a world inside the game's axes: longitude 0, the pole and 90° east. Null when they are the same. */
export function basisOf(b: BasisOwner): Basis | null {
  if (b.still || b.def.name === turning.def.name) return null;
  if (b.basisN === turning.n && b.basis) return b.basis;
  b.basisN = turning.n;
  const axis = (a: Triple) => new Vector3(...into(turning.axes, a)),
    [X, Y, Z] = axesOf(b.def, clock.jd, clock.spin);
  b.basis = [axis(X), axis(Z), axis(Y)];
  return b.basis;
}
/** From the world's own axes to the game's axes, and back. */
export function toWorld(b: BasisOwner, d: Vector3) {
  const q = basisOf(b);
  return q ? q[0].scale(d.x).addInPlace(q[1].scale(d.y)).addInPlace(q[2].scale(d.z)) : d;
}
export function toLocal(b: BasisOwner, d: Vector3) {
  const q = basisOf(b);
  return q ? new Vector3(dot(d, q[0]), dot(d, q[1]), dot(d, q[2])) : d;
}
/** Prepares a world for drawing: returns the camera and the centre of the picture in the world's own axes. */
export function turned<C extends ViewContext>(b: TurnedBody, ctx: C, materials: ShaderMaterial[]): C {
  const q = basisOf(b);
  b.light = toLocal(b, b.sun);
  shadeFor(b, materials, (v) => toLocal(b, v));
  if (!q) {
    if (b.wasTurned !== false) {
      b.wasTurned = false;
      for (const m of materials) m.setMatrix('uTurn', UNTURNED);
    }
    return ctx;
  }
  b.wasTurned = true;
  const [X, P, E] = q,
    M = Matrix.FromValues(X.x, X.y, X.z, 0, P.x, P.y, P.z, 0, E.x, E.y, E.z, 0, 0, 0, 0, 1),
    eye = toLocal(b, ctx.cam.subtract(ctx.focus)),
    f = toLocal(b, ctx.view.f);
  for (const m of materials) {
    m.setMatrix('uTurn', M);
    m.setVector3('uCam', eye);
    m.setVector3('uFwd', f);
  }
  return {
    ...ctx,
    cam: b.pos.add(toLocal(b, ctx.cam.subtract(b.pos))),
    focus: b.pos.add(toLocal(b, ctx.focus.subtract(b.pos))),
    view: { ...ctx.view, f },
  };
}
/** From the game's axes to the axes of the stars, for the sky pictures. */
export function starTurn(plain: boolean) {
  const stars: Triple[] = [
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    s = plain ? PLAIN : stars.map((a) => new Vector3(...into(turning.axes, a)));
  return Matrix.FromValues(s[0].x, s[1].x, s[2].x, 0, s[0].y, s[1].y, s[2].y, 0, s[0].z, s[1].z, s[2].z, 0, 0, 0, 0, 1);
}
