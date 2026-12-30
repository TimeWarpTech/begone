// Where the eye is, and what the Sun and the air are like there.
import { starColor } from '#atmosphere/air.ts';
import { bent, tableT } from '#atmosphere/skytables.ts';
import { Color3, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import type { Triple } from '#core/types.ts';
import { eclipses } from '#game/events.ts';
import { state } from '#game/state.ts';
import type { BendingDef, Body, Target } from '#game/types.ts';
import { dot, must } from '#game/util.ts';
import { home, radiusOf, star } from '#game/worlds.ts';
import { AU } from '#world/bodies.ts';
import { daylight, free, starRGB, sunFree } from '#world/shade.ts';

export const rockLight = (b: Body): Triple => {
  const c = Color3.FromHexString(b.def.rock ?? '#8a8a8a');
  return [c.r * 0.5, c.g * 0.5, c.b * 0.5];
};
const hues = new Map<number, ReturnType<typeof starColor>>();
const hueOf = (def: Body['def']) => {
  const T = def.T ?? 5772;
  if (!hues.has(T)) hues.set(T, starColor(T));
  return must(hues.get(T));
};
export function sunColor(def: Body['def'], h: number, mu: number): Triple {
  mu = bent(def as BendingDef, h, mu);
  const a = def.atmo,
    R = def.R / 1000,
    s = Math.sqrt(1 - mu * mu),
    tan = mu < 0 ? h - (R + h) * (1 - s) : 1e3,
    open = smooth(-0.0012 * R, 0.0004 * R, tan);
  if (!a || (!a.ext && !a.ray)) return [open, open, open];
  const chap = (X: number) => {
    const c = Math.sqrt(1.5708 * X);
    return mu >= 0 ? c / ((c - 1) * mu + 1) : 2 * c * Math.exp(Math.min(60, X * (1 - s))) - c / ((c - 1) * -mu + 1);
  };
  const T = tableT(def, h, mu);
  if (T) return [open * T[0], open * T[1], open * T[2]];
  const r = a.HR * Math.exp(-h / a.HR) * chap((R + h) / a.HR),
    m = a.HM ? a.HM * Math.exp(-h / a.HM) * chap((R + h) / a.HM) : 0;
  const at = (i: number) => open * Math.exp(-must(a.ray)[i] * r - (a.ext?.[i] ?? 0) * m);
  return [at(0), at(1), at(2)];
}

export type Here = ReturnType<typeof measure>;
export function measure(focus: Vector3, body: Body) {
  const rel = focus.subtract(body.pos),
    r = rel.length(),
    up = rel.scale(1 / r),
    hk = (r - radiusOf(body, up)) / 1000,
    S = star(),
    toSun = S.pos.subtract(focus),
    ds = toSun.length(),
    sunDir = toSun.scale(1 / ds),
    mu = dot(up, sunDir),
    a = body.def.atmo;
  const thick = a
      ? Math.exp(
          -Math.max(
            0,
            hk,
            !state.started || state.dive ? (Vector3.Distance(state.camAbs, home.pos) - home.R) / 1000 - 3 : 0,
          ) /
            (a.HR * 2.2),
        )
      : 0,
    day = smooth(-0.14, 0.35, mu),
    over = body.def.clouds?.cover && hk < body.def.clouds.alt ? 1 : 0,
    sc: Triple = body.def.type === 'rock' ? sunColor(body.def, Math.max(0, hk), mu) : [1, 1, 1],
    amb: Triple = a?.amb ?? [0.02, 0.02, 0.022];
  // How much of the Sun is free here, and how far the eye has opened to make up for it.
  const open = body.still
      ? 1
      : sunFree(body, focus) * (body.def.type === 'rock' ? 1 : free(focus, body.pos, radiusOf(body, up))),
    used = body.still ? 1 : 1 + (Math.min(7, Math.max(open, 1e-3) ** -0.65) - 1) * (a ? thick : hk < 50 ? 1 : 0),
    light =
      daylight(body) *
      used *
      (state.sysId ? clamp((30 * AU * Math.sqrt(must((S.def as Target['def']).lum))) / ds, 0.25, 1) : 1),
    total = body === home ? smooth(0.03, 0, open) * thick : 0;
  if (state.eyes !== body) {
    if (state.eyes) state.eyes.gain = 1;
    state.eyes = body;
  }
  body.gain = used;
  eclipses(body, open, up, mu);
  const deep = body.def.type === 'giant' ? smooth(20, -150, hk) : 0;
  // The colour of the star, and where its disc is seen: air bends the light up near the horizon.
  const hue = state.sysId ? hueOf(S.def) : starRGB,
    lift = bent(body.def as BendingDef, Math.max(-1, hk), mu) - mu,
    seen = lift ? sunDir.add(up.scale(lift)).normalize() : sunDir;
  return {
    focus,
    body,
    up,
    r,
    hk,
    S,
    ds,
    sunDir,
    mu,
    a,
    thick,
    day,
    over,
    sc,
    amb,
    open,
    used,
    light,
    total,
    deep,
    hue,
    seen,
  };
}
