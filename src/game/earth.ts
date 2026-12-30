// What happens on the Earth each frame: evening light, lights in the sky, the sea and the weather.

import type { ShaderMaterial } from '#core/babylon.ts';
import { Vector3, Vector4 } from '#core/babylon.ts';
import { clock } from '#core/clock.ts';
import { smooth } from '#core/noise.ts';
import { World } from '#core/quality.ts';
import type { Triple } from '#core/types.ts';
import { player, ship } from '#game/actors.ts';
import { frame } from '#game/frame.ts';
import { sound } from '#game/input.ts';
import { shade } from '#game/lighting.ts';
import { say } from '#game/messages.ts';
import { weather } from '#game/rig.ts';
import { methaneRain } from '#game/shipDrive.ts';
import { state } from '#game/state.ts';
import { aurora, lights, shops, signs, stopSigns, volcanoes } from '#game/surroundings.ts';
import { clearSpot, openSpot, soaked } from '#game/travel.ts';
import type { Body, Standing } from '#game/types.ts';
import { dot, must, tangent } from '#game/util.ts';
import { car, crash } from '#game/vehicles.ts';
import { stir } from '#game/walk.ts';
import { city, home, sea, seaIce, streets, systems } from '#game/worlds.ts';
import { NightSky } from '#space/nightsky.ts';
import { sunFree } from '#world/shade.ts';
import { earthAir, setAir } from '#world/shaders.ts';
import { toLocal } from '#world/turned.ts';

export let night: NightSky;
let AMB: Triple;
let ambNow: Vector3;

export let roofed = false; // under a bridge it stays dry
// The eye gets used to the dark, and the Moon lights the night as much as its shape and height allow.
export const moonDir = new Vector3();
const moonU = new Vector4();
const shine = new Vector4();
let shining = false;
export let dusk = 0;
let moonGain = 0;
export let moonK = 0;
let eveningSet = 0;
/** Asked a few times a second only. */
function underBridge(foot: boolean) {
  if (!(frame % 12)) roofed = foot && city.roof(player.up, 1e9) > Vector3.Distance(player.pos, home.pos) + 2.5;
  return roofed;
}
function evening(u: Vector3, h: number, _dt: number) {
  const s = dot(u, home.sun),
    air = Math.exp(-Math.max(0, h) / 25000),
    moon = must(systems[0].find((b) => b.name === 'Moon'));
  dusk = smooth(0.12, -0.1, s) * air;
  moonDir.copyFrom(moon.pos).subtractInPlace(state.camAbs).normalize();
  const full = (1 - dot(moonDir, home.sun)) / 2;
  moonK =
    full ** 3.5 *
    smooth(-0.01, 0.2, dot(u, moonDir)) *
    smooth(-0.03, -0.16, s) *
    air *
    (0.03 + 0.97 * sunFree(moon, moon.pos));
  moon.gain = 1 + 5 * (1 - sunFree(moon, moon.pos)) * smooth(-0.03, -0.16, s) * air;
  moonU.set(moonDir.x, moonDir.y, moonDir.z, moonK * 0.085);
  ambNow.set(...AMB).scaleInPlace(1 + dusk * 1.3);
  if (eveningSet !== earthAir.length) {
    eveningSet = earthAir.length;
    for (const m of earthAir) {
      m.setVector4('uMoon', moonU);
      m.setVector4('uCity', night.light);
      m.setVector3('uAmb', ambNow);
    }
  }
  for (const m of earthAir) m.setFloat('uE', 9 * (1 + dusk * 4));
  // Sunlight that the Earth throws on the dark part of the Moon: strongest at a thin crescent, when the Moon sees a nearly full Earth.
  {
    const e = toLocal(moon, home.pos.subtract(moon.pos).normalize()),
      lit = (1 + dot(home.sun, moon.pos.subtract(home.pos).normalize())) / 2;
    shine.set(e.x, e.y, e.z, 0.028 * lit ** 1.5);
    if (!shining) {
      shining = true;
      for (const m of must(moon.materials)) m.setVector4('uMoon', shine);
    }
  }
  const g = 0.85 * (1 + 3 * smooth(0.02, -0.12, s) * air);
  if (Math.abs(g - moonGain) > 0.01) {
    moonGain = g;
    for (const m of must(moon.materials)) m.setVector4('uLook', { x: 1, y: moon.def.sat as number, z: g, w: 0 });
  } // a dark-adapted eye sees the Moon dazzling white
}
// the ship was parked before the map of rivers had arrived
let walled = 0; // seconds inside a building that arrived late, on top of you
// how total an eclipse of the Sun is
export function updateEarth(dt: number, focus: Vector3, body: Body) {
  if (state.playing && state.mode === 'foot' && body === home && !state.sysId && !car?.on && !state.ride) {
    const v = player.pos.subtract(home.pos),
      r = v.length(),
      d = v.scale(1 / r);
    walled = city.inside(d, r + 1) ? walled + dt : 0;
    if (walled > 0.12) {
      walled = 0;
      const s = openSpot(d, player.heading);
      if (s) {
        player.up = s.d;
        player.pos = home.pos.add(s.d.scale(s.g.r));
        player.heading = tangent(player.heading, s.d);
        player.vr = 0;
      }
    }
  }
  if (state.unsure && state.playing && !state.dive) {
    const d = ship.pos.subtract(home.pos).normalize();
    if (!ship.landed || ship.body !== home) state.unsure = false;
    else if (streets.known(d)) {
      state.unsure = false;
      if (soaked(d)) {
        clearSpot(state.mode === 'foot' && (car?.on || !!state.ride || Vector3.Distance(player.pos, ship.pos) > 60));
        say('Moved to dry land', 'The map of the river arrived late', 3500);
      }
    }
  }
  const e = state.camAbs.subtract(home.pos),
    l = e.length(),
    u = e.scale(1 / l),
    h = l - home.R,
    on = !state.sysId && !ship.dead && !state.warp;
  const show =
    World.aurora && on && l < home.R * 14 && lights.on && (h > 340e3 || (dot(u, home.sun) < 0.12 && lights.near(u)));
  if (on) lights.update(dt);
  seaIce.update(dt, on);
  if (on && state.playing && body === home) stir();
  sea.update(state.playing ? dt : 0, state.camAbs, focus, on && body === home, clock.t);
  aurora.setEnabled(show);
  if (show) {
    aurora.position = home.pos.subtract(focus);
    setAir(aurora.material as ShaderMaterial, home, u, h);
  }
  {
    if (!state.opened) weather.map = 0.5;
    const live = on && body === home,
      foot = state.mode === 'foot',
      here = live && state.playing;
    weather.update(
      dt,
      u,
      h,
      focus,
      foot ? player.up : u,
      smooth(-0.14, 0.3, dot(u, home.sun)),
      on,
      here,
      shade > 0.4 || !!state.ride || underBridge(foot),
      home.sun,
    );
    methaneRain(dt, body, focus, on && state.playing);
    evening(u, h, dt);
    night.update(dt, u, h, dot(u, home.sun), moonK, state.hidden, World.cityGlow);
    if (
      here &&
      foot &&
      !state.ride &&
      sea.flow.lengthSquared() > 1e-4 &&
      (car?.on ? car.T.water && car.grounded : player.swim)
    ) {
      // the current carries boats and swimmers, but not onto land
      const v = sea.flow.scale(dt),
        to = player.pos.add(v).subtractInPlace(home.pos).normalize();
      if (home.ground(to).liquid) {
        player.pos.addInPlace(v);
        if (car?.on && car.pos !== player.pos) car.pos.addInPlace(v);
      }
    }
    if (here && sea.icy > 0.02 && !state.ride)
      for (const p of new Set([
        foot && (!car?.on || car.grounded) ? player.pos : null,
        car && (!car.on || car.grounded) ? car.pos : null,
        ship.landed ? ship.pos : null,
      ])) {
        if (!p) continue;
        const q = p.subtract(home.pos),
          l = q.length(),
          g = home.ground(q.scale(1 / l)) as Standing;
        if (g.ice && l - g.r < 4) p.addInPlace(seaIce.move.scale(dt));
      } // whatever stands on the ice goes with it
    if (here && ship.landed && sea.flow.lengthSquared() > 1e-4) {
      const q = ship.pos.subtract(home.pos),
        l = q.length(),
        v = sea.flow.scale(dt),
        g = home.ground(q.scale(1 / l));
      if (g.liquid && l - g.r < 4 && home.ground(q.addInPlace(v).normalize()).liquid) ship.pos.addInPlace(v);
    } // a ship on the water goes with the current
    if (here && foot) {
      const r = Vector3.Distance(player.pos, home.pos),
        v = weather.blow(r - home.ground(player.up).r).scale(dt);
      if (player.chute) player.pos.addInPlace(v);
      else if (car?.on && !car.grounded && ['balloon', 'plane'].includes(car.type)) {
        car.pos.addInPlace(v);
        if (car.pos !== player.pos) player.pos.addInPlace(v);
      }
    }
  }
  volcanoes.update(dt, state.camAbs, focus, World.volcanoes && on && state.playing);
  const names = World.signs && on && h < 1200 && body === home;
  signs.update(u, focus, frame, names);
  stopSigns.update(u, focus, frame, names);
  shops.update(u, Vector3.Distance(state.camAbs, home.pos), focus, frame, names);
  if (
    state.playing &&
    state.mode === 'foot' &&
    body === home &&
    volcanoes.hot(player.pos.subtract(home.pos)) &&
    (player.grounded || (car?.on && car.alt < 2))
  ) {
    if (car?.on) crash('Lava is about 1,100 °C. Nothing drives through that');
    else {
      player.vr = 8;
      player.grounded = false;
      sound.thud();
      say('Lava!', 'About 1,100 °C. Your boots say no', 2500);
    }
  }
}

export function initEarth() {
  night = new NightSky();
  AMB = must(must(home.def.atmo).amb);
  ambNow = new Vector3(...AMB);
}
