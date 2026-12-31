// The light of the Sun, the sky and the torch on the ship, the player and scenery.

import { Vector3 } from '#core/babylon.ts';
import { smooth } from '#core/noise.ts';
import { player, ship } from '#game/actors.ts';
import { dusk, moonDir, moonK } from '#game/earth.ts';
import type { Here } from '#game/here.ts';
import { ambient, sunLight, torch } from '#game/render.ts';
import { weather } from '#game/rig.ts';
import { state } from '#game/state.ts';
import { ease, FWD, rot } from '#game/util.ts';
import { home, tunnels } from '#game/worlds.ts';
import { DIM } from '#ship/shipLayout.ts';

export let shade = 0;
export type Lighting = ReturnType<typeof lightScene>;
export function lightScene(dt: number, here: Here) {
  const { body, up, r, hk, mu, thick, day, over, sc, amb, open, light, deep, hue, seen } = here;
  sunLight.direction = seen.scale(-1);
  sunLight.position = seen.scale(250);
  sunLight.diffuse.set(sc[0] * hue[0], sc[1] * 0.97 * hue[1], sc[2] * 0.92 * hue[2]);
  sunLight.specular = sunLight.diffuse;
  const dull = body === home && hk < 14 ? (weather.dim ?? 0) : body.rain && hk < 20 ? body.rain * 0.7 : 0;
  sunLight.intensity = 1.1 * light * open * (1 - over) * (1 - dull) * (1 - deep * 0.95);
  if (body === home && !state.sysId && moonK > 0.01 && mu < -0.03) {
    sunLight.direction = moonDir.scale(-1);
    sunLight.position = moonDir.scale(250);
    sunLight.diffuse.set(0.55 * hue[0], 0.68 * hue[1], hue[2]);
    sunLight.intensity = 0.09 * moonK * (1 - dull * 0.9);
  } // moonlight, with its own shadows
  const inside = state.mode === 'foot' && body === home ? tunnels.at(up, r + 0.5) : null,
    dark = inside
      ? !inside.open && r < inside.g - 2
      : state.mode === 'foot' && body === home && !(player.deep > 0) && r < home.ground(up).r - 3; // under water the sea itself takes the light
  shade += ((dark ? 1 : 0) - shade) * ease(5, dt);
  sunLight.intensity *= 1 - shade;
  ambient.direction = up;
  ambient.intensity = 1 - shade * 0.45 + (body === home ? weather.flash * (1 - shade) * 0.5 : 0);
  const k =
    light * (open * 0.97 + 0.03) * thick * day * (1 + over * 1.4 + dull * 0.5) * (body === home ? 1 + dusk * 1.3 : 1);
  ambient.diffuse.set(
    0.07 + (amb[0] * 1.1 + 0.12) * k * hue[0],
    0.07 + (amb[1] * 1.1 + 0.1) * k * hue[1],
    0.08 + (amb[2] * 1.1 + 0.03) * k * hue[2],
  );
  if (state.sysId)
    ambient.diffuse.set(
      Math.max(0.24, ambient.diffuse.r),
      Math.max(0.27, ambient.diffuse.g),
      Math.max(0.36, ambient.diffuse.b),
    );
  ambient.groundColor = ambient.diffuse.scale(0.5); // the glow of the galaxies, so that you can see your ship
  const nearGround = body.landable && (state.mode === 'foot' || ship.alt < 200),
    lamp = nearGround ? Math.max(shade * 0.5, 1 - smooth(-0.1, 0.12, mu)) : 0,
    nose = state.mode === 'ship' ? rot(FWD, ship.q) : player.heading;
  torch.intensity = lamp;
  torch.position = state.mode === 'ship' ? rot(new Vector3(0, -0.9, DIM.nose - 0.3), ship.q) : up.scale(2.2);
  torch.direction = nose.subtract(up.scale(0.18)).normalize();
  return { dull, nearGround, lamp, nose };
}
