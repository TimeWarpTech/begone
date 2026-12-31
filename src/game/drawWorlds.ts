// Draws the worlds, the city, the tunnels, the far sky and the crystals.

import { Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import { Q } from '#core/quality.ts';
import { ship } from '#game/actors.ts';
import { canvas, engine } from '#game/boot.ts';
import { crystals } from '#game/crystals.ts';
import { drawDeep } from '#game/deepSpace.ts';
import { nearMaps } from '#game/detail.ts';
import { night, updateEarth } from '#game/earth.ts';
import { frame, time } from '#game/frame.ts';
import type { Here } from '#game/here.ts';
import { rockLight } from '#game/here.ts';
import type { Lighting } from '#game/lighting.ts';
import { shade } from '#game/lighting.ts';
import { camera, camTurn, scene, shadows, torch } from '#game/render.ts';
import { ocean } from '#game/rig.ts';
import { casters, probe, worn } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { parked, realCars, realTrees, traffic } from '#game/transit.ts';
import { FWD, must, rot } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { city, elevation, home, photoMats, photos, sky, streets, tunnels } from '#game/worlds.ts';
import { SPACE } from '#space/nightsky.ts';
import type { AirView, DrawContext, EyeView } from '#space/types.ts';
import { dress as wear } from '#world/materials.ts';
import { starRGB } from '#world/shade.ts';
import { live } from '#world/shaders.ts';
import { starTurn } from '#world/turned.ts';

const eh0 = (p: Vector3) => Vector3.Distance(p, home.pos) - home.R;
export function drawWorlds(dt: number, here: Here, lit: Lighting) {
  const { focus, body, up, hk, mu, a, thick, day, over, sc, open, used, total, deep, hue, seen } = here,
    { nearGround, lamp } = lit;
  const camF = rot(FWD, camTurn),
    ctx = {
      free: open,
      eye: used,
      cam: state.camAbs,
      focus,
      q: camTurn.clone(),
      stars: starTurn(!!state.sysId),
    } as DrawContext;
  if (a && !state.sysId) {
    const m = Math.max(...sc, 1e-4);
    ctx.tint = Vector3.Lerp(Vector3.OneReadOnly, new Vector3(sc[0] / m, sc[1] / m, sc[2] / m), thick);
  }
  if (!state.sysId) {
    ctx.tint = (ctx.tint ?? Vector3.OneReadOnly).multiplyByFloats(...starRGB);
    if (body.def.bend)
      ctx.sky = {
        def: body.def as AirView['def'],
        up,
        h: Math.max(-1, hk),
        boost: 1 / clamp((sc[0] + sc[1] + sc[2]) / 3, 0.2, 1),
      };
  }
  for (const m of live) {
    m.setVector3('uCam', camera.position);
    m.setVector3('uFwd', camF);
    m.setFloat('uTime', time % 3600);
  }
  if (!state.sysId) {
    const e = state.camAbs.subtract(home.pos),
      l = e.length(),
      eh = l - home.R,
      d = e.scale(1 / l);
    if (eh < 6e6 && eh > -3000) photos.update(d, Math.max(0, eh), photoMats);
    if (eh > -3000)
      streets.update(d, eh, state.mode === 'ship' ? ship.vel.length() : car?.on ? Math.abs(car.speed) : 0);
    // Keep the exact ground under the ship and the player loaded.
    if (eh < 150e3 && eh > -20e3 && frame % 15 === 0) {
      elevation.region(d);
      if (state.mode === 'ship') elevation.region(ship.pos.add(ship.vel.scale(3)).subtract(home.pos).normalize());
    }
  }
  {
    const a = Math.atan(Math.tan(camera.fov / 2) * Math.hypot(1, engine.getAspectRatio(camera)));
    // From inside the water the surface shows all that stands around, also what is behind you.
    ctx.view = ocean.under ? { f: camF, c: -1, s: 0 } : { f: camF, c: Math.cos(a), s: Math.sin(a) };
  }
  if (!state.sysId && body === home && eh0(focus) < 20000 && eh0(focus) > -3000)
    city.update(
      up,
      state.mode === 'ship' ? ship.alt : car?.on ? car.alt : 0,
      state.mode === 'ship' ? ship.vel.length() : 0,
      focus,
      camera.position,
      frame,
    );
  else city.hide();
  if (!state.sysId && body === home && !(ship.rock > 3000 && state.mode === 'ship'))
    tunnels.update(
      up,
      eh0(focus),
      state.mode === 'ship' ? ship.vel.length() : 0,
      focus,
      frame,
      state.camAbs.subtract(home.pos).normalize(),
    );
  else tunnels.hide();
  const onEarth = body === home && !state.sysId,
    veil = onEarth && thick > 0.001 ? 1 - smooth(22, 110, hk) : 0; // 1 on the ground, 0 in space
  realTrees.town = city.town;
  for (const b of state.bodies) b.update(ctx);
  realTrees.update(dt, home.pos.subtract(focus));
  if (frame % 30 === 1) nearMaps();
  if (frame % 30 === 2) {
    const fresh = scene.materials.filter((m) => !worn.has(m));
    for (const m of fresh) worn.add(m);
    wear(fresh, probe);
  } // things made since the last look get the glint and sky of what they are made of
  if (frame % 4 === 0)
    probe.update({
      up: [up.x, up.y, up.z],
      sunDir: [seen.x, seen.y, seen.z],
      h: Math.max(0, hk),
      R: body.def.type === 'sun' || body.def.type === 'hole' ? 0 : body.R / 1000,
      air: a?.amb ?? null,
      thick,
      sun: sc,
      star: hue,
      open: open * (1 - deep),
      over,
      ground: rockLight(body),
      dim: (1 - shade * 0.9) * (ship.deep > 0 && state.mode === 'ship' ? 0.2 : 1),
    });
  state.hidden = total;
  updateEarth(dt, focus, body);
  for (const m of body.materials ?? []) {
    m.setFloat('uLamp', lamp * 0.9);
    m.setVector3('uLampP', torch.position);
    m.setVector3('uLampD', torch.direction);
    m.setTexture('uShadow', must(shadows.getShadowMap()));
    m.setMatrix('uShadowM', shadows.getTransformMatrix());
    m.setFloat('uShadowOn', Q.shadow && (nearGround || ship.alt < 300) ? 1 : 0);
  }
  const starlight = onEarth
    ? night.deep * 0.5
    : 1 - 0.985 * thick * smooth(-0.22, 0.05, mu) - 0.35 * (a ? 0 : body.landable && hk < 50 ? day : 0);
  const eye: EyeView = {
    limit: onEarth ? night.limit : SPACE,
    air: veil,
    up,
    dim: onEarth ? 1 : starlight,
    px: (2 * Math.tan(camera.fov / 2)) / canvas.clientHeight,
  };
  {
    const band = drawDeep(ctx, starlight);
    sky.update(camera.position, starlight * band, ctx.stars, eye);
  }
  if (frame % 20 === 1)
    must(shadows.getShadowMap()).renderList = [
      ...casters,
      ...(car?.meshes ?? []),
      ...(city.casters ?? []),
      ...(Q.casters ? [...traffic.meshes, ...parked.meshes, ...realCars.meshes, ...realTrees.casters] : []),
      ...(Q.casters ? (body.propTiles ?? []).flatMap((n) => n.props ?? []) : []),
    ];

  for (const c of crystals) {
    const on = !c.taken && c.sys === state.sysId && c.planet === body && hk < (body.R / 1000) * 4;
    c.node.setEnabled(on);
    if (!on) continue;
    c.node.position = c.pos.subtract(focus);
    c.gem.rotation.y = time * 1.4;
    c.gem.position.y = 2 + Math.sin(time * 2) * 0.25;
    const d = Vector3.Distance(state.camAbs, c.pos),
      wide = Math.max(1.6, d * 0.004),
      tall = Math.max(260, Math.min(d * 0.5, body.R * 0.25));
    c.beam.scaling.set(wide, tall, wide);
    c.beam.position.y = tall / 2;
  }
  return { ctx, onEarth, eye };
}
