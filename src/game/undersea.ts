// The sea floor, what lives over it, and the views through the surface: gathers what the drawing in src/water needs from the game.
import type { Vector3 } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { toTriple } from '#core/triple.ts';
import type { Triple } from '#core/types.ts';
import { player, ship } from '#game/actors.ts';
import { camera } from '#game/render.ts';
import { dryView, floating, reef, seaLife, seaTone, waterView, weather } from '#game/rig.ts';
import { state } from '#game/state.ts';
import { dot } from '#game/util.ts';
import { home } from '#game/worlds.ts';
import { sunBelow } from '#water/liquid.ts';

/** How near the surface an eye over the water is when the view from inside is kept ready, m. */
const SOON = 4;
type Light = {
  /** Towards the Sun, and its light and that of the sky on the sea, as the ground has them. */
  sun: Vector3;
  sunlight: Triple;
  sky: Triple;
  /** The liquid (liquid.ts), the light it sends, and the opening of the eye. */
  K: Triple;
  C: Triple;
  glow: Triple;
  open: number;
  lamp: { on: number; pos: Vector3; dir: Vector3 };
};
const times = (c: Triple, k: number): Triple => [c[0] * k, c[1] * k, c[2] * k];

/** A place of the game's space in the frame of the reef. */
function inReef(p: Vector3): Triple {
  const v = p.subtract(home.pos),
    k = home.R / v.length(),
    { east, north } = waterView,
    side = (a: Triple) => (v.x * a[0] + v.y * a[1] + v.z * a[2]) * k;
  return [side(east), v.length() - home.R, side(north)];
}

/** Once a frame, after nearSea. up: over the eye. depth: of the eye, less than 0 in the air. wet: it is in the water. day: 0 at night to 1. */
export function undersea(
  dt: number,
  focus: Vector3,
  up: Vector3,
  depth: number,
  wet: boolean,
  day: number,
  light: Light,
) {
  const V = waterView,
    open = wet ? light.open : 1;
  V.under = wet;
  V.depth = Math.max(0, depth);
  V.sun = toTriple(light.sun.asArray());
  V.sunlight = times(light.sunlight, open);
  V.sky = times(light.sky, open);
  V.K = light.K;
  V.C = light.C;
  V.glow = light.glow;
  V.lamp = light.lamp;
  reef.update(dt, state.camAbs, focus);
  if (reef.on) V.veilDeep = seaTone.update(dt, V.up);
  const moving = state.playing ? dt : 0,
    onFoot = state.mode === 'foot',
    deep = onFoot ? player.deep : (ship.deep ?? 0),
    diver = reef.on && deep > 0 ? inReef(onFoot ? player.pos.add(player.up.scale(1)) : ship.pos) : null;
  seaLife.update(moving, home.terrain.tide.now, diver);
  const clear = 1 - (weather.dim ?? 0),
    high = Math.max(0, dot(light.sun, up)),
    shine = times(V.sunlight, clear * clear * Math.min(1, high * 3));
  floating.update(moving, diver, sunBelow(V.sun, V.up), shine, 1 - day);
  dryView.update(
    camera.position.add(up.scale(Math.max(0, depth) + 1.2)),
    up,
    Q.lite || depth > 40 ? 0 : wet ? 1 : (player.swim || deep > 0) && depth > -SOON ? 10 : 0,
  );
}
