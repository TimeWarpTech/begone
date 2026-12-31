// Under water and under ground: what is drawn and how dark it gets, and the sea near you.

import { Vector3 } from '#core/babylon.ts';
import { smooth } from '#core/noise.ts';
import { toTriple } from '#core/triple.ts';
import { player, ship } from '#game/actors.ts';
import type { Here } from '#game/here.ts';
import type { Lighting } from '#game/lighting.ts';
import { ambient, camera, sunLight, torch } from '#game/render.ts';
import { bore, DRYEYE, ocean, waterView } from '#game/rig.ts';
import { state } from '#game/state.ts';
import { undersea } from '#game/undersea.ts';
import { dot, FWD, RIGHT, rot, UP } from '#game/util.ts';
import { home, nearSea } from '#game/worlds.ts';
import { DIM } from '#ship/shipLayout.ts';
import { glowOf, liquid, opening } from '#water/liquid.ts';
import { light as seaLight, WET } from '#water/ocean.ts';
import { inside as earthInside } from '#world/deep.ts';

export function underWater(dt: number, here: Here, lit: Lighting) {
  const { focus, body, up, mu, sunDir, open, seen, amb } = here,
    { dull, lamp, nose } = lit;
  // As the ground shader lights the sea: before the water takes its part.
  const sunlight = new Vector3(sunLight.diffuse.r, sunLight.diffuse.g, sunLight.diffuse.b).scaleInPlace(
      sunLight.intensity * 1.45,
    ),
    skylight = new Vector3(...amb).scaleInPlace(smooth(-0.14, 0.4, mu)).addInPlaceFromFloats(0.0025, 0.003, 0.0045);
  const eyeAt = state.camAbs.subtract(home.pos),
    eyeDeep = home.R + home.terrain.tide.now - eyeAt.length(), // less than 0 in the air
    bed = body === home && !state.sysId ? ocean.depth(eyeAt.normalizeToNew()) : 0,
    water = liquid(bed);
  // Under water: only what is in the water is drawn, and the light of the Sun fades with depth.
  {
    const onFoot = state.mode === 'foot',
      deep = onFoot ? player.deep : ship.deep || 0,
      sunk = deep > 0,
      day0 = new Vector3(sunLight.diffuse.r, sunLight.diffuse.g, sunLight.diffuse.b)
        .scaleInPlace(sunLight.intensity * Math.max(0, mu > 0 ? 0.25 + 0.75 * mu : 0))
        .addInPlaceFromFloats(ambient.diffuse.r * 0.5, ambient.diffuse.g * 0.5, ambient.diffuse.b * 0.5),
      dark = smooth(60, 220, deep),
      eye = sunk ? opening(eyeDeep, seaLight(eyeDeep)[2]) : 1,
      lampOn = sunk ? Math.max(dark, lamp) : 0;
    const day = toTriple(day0.scaleInPlace(eye).asArray()),
      all = toTriple(
        sunlight
          .scale(Math.max(0, dot(seen, up)))
          .addInPlace(skylight)
          .scaleInPlace(eye)
          .asArray(),
      ),
      glow = glowOf(bed, day, all, waterView.veilDeep);
    const lp = onFoot
        ? player.pos.add(player.up.scale(1.6)).subtract(focus)
        : rot(new Vector3(0, -0.5, DIM.nose + 0.5), ship.q),
      lampTo = { on: lampOn, pos: lp, dir: nose.subtract(up.scale(smooth(70, 15, ship.alt) * 0.4)).normalize() },
      wetEye = ocean.update(
        state.camAbs,
        focus,
        body === home && !state.sysId && sunk,
        {
          dir: sunDir,
          light: day0,
          sky: new Vector3(ambient.diffuse.r, ambient.diffuse.g, ambient.diffuse.b).scaleInPlace(0.8),
          clear: open * (1 - dull),
          ...water,
          glow,
          open: eye,
        },
        lampTo,
      );
    if (sunk) {
      const f = water.K.map((k) => Math.exp(-k * deep) * eye),
        k = smooth(0, 2, deep); // no jump at the surface
      sunLight.diffuse.r *= f[0];
      sunLight.diffuse.g *= f[1];
      sunLight.diffuse.b *= f[2];
      sunLight.intensity *= 1 - 0.4 * k;
      ambient.diffuse.set(
        ambient.diffuse.r * f[0] + 0.05 * k + lampOn * 0.12,
        ambient.diffuse.g * f[1] + 0.055 * k + lampOn * 0.14,
        ambient.diffuse.b * f[2] + 0.06 * k + lampOn * 0.15,
      );
      ambient.groundColor = ambient.diffuse.scale(0.5);
      torch.intensity = lampOn;
    }
    const eye0 = state.camAbs.subtract(home.pos),
      el = eye0.length(),
      rocky =
        sunk || !(ship.rock > 0) || state.mode !== 'ship'
          ? false
          : ship.rock > 40 || el < home.ground(eye0.scale(1 / el)).r - 0.5,
      go = ship.vel.length() > 3 ? ship.vel.normalizeToNew() : nose;
    bore.update(
      dt,
      rocky && !wetEye,
      camera.position,
      go,
      Math.abs(dot(go, rot(UP, ship.q))) > 0.95 ? rot(RIGHT, ship.q) : rot(UP, ship.q),
      ship.vel.length(),
      ship.rock || 0,
    );
    if (rocky) {
      const h = smooth(900, 4500, earthInside(ship.rock).T);
      sunLight.intensity = 0;
      ambient.diffuse.set(0.45 + h * 0.8, 0.36 + h * 0.5, 0.3 + h * 0.25);
      ambient.groundColor = ambient.diffuse;
      ambient.intensity = 1;
      torch.intensity = 0;
    }
    camera.layerMask = wetEye || rocky ? WET : DRYEYE;
    const sky2 = ambient.diffuse,
      s = sunLight.intensity * 2.2;
    nearSea.update(
      state.playing || !state.started ? dt : 0,
      state.camAbs,
      focus,
      body === home && !state.sysId && !rocky,
      {
        sun: seen,
        sunColor: [sunLight.diffuse.r * s, sunLight.diffuse.g * s, sunLight.diffuse.b * s],
        skyTop: [sky2.r * 0.25, sky2.g * 0.45, sky2.b * 0.9],
        skyHorizon: [sky2.r * 0.7, sky2.g * 0.85, sky2.b * 1.1],
      },
      wetEye,
    );
    undersea(dt, focus, up, eyeDeep, wetEye, smooth(-0.1, 0.35, mu), {
      sun: seen,
      sunlight: toTriple(sunlight.asArray()),
      sky: toTriple(skylight.asArray()),
      ...water,
      glow,
      open: eye,
      lamp: lampTo,
    });
  }
}
