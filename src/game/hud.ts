// Labels, the list of places, the speedometer and the texts of the screen.

import { Vector3 } from '#core/babylon.ts';
import { shown, sunSpeed } from '#core/frame.ts';
import { put } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { Q } from '#core/quality.ts';
import { touch } from '#core/touch.ts';
import { degC, fmt, fmtV, shipDial, speedUnit } from '#core/units.ts';
import { byShip, GEAR, player, ship } from '#game/actors.ts';
import { craft, mark, movers, spotsOf } from '#game/celestial.ts';
import { crystals } from '#game/crystals.ts';
import { cosmos, deep, deepAt, deepPlace, galaxyNear } from '#game/deepSpace.ts';
import { shore, tideNews } from '#game/events.ts';
import { frame } from '#game/frame.ts';
import { bySelf, opts, sound } from '#game/input.ts';
import { drawMini, jump, setMark } from '#game/mapScreen.ts';
import { fmtP, the } from '#game/messages.ts';
import { updatePlaces } from '#game/places.ts';
import { camera, camTurn } from '#game/render.ts';
import { ocean, pilot, weather } from '#game/rig.ts';
import { pause } from '#game/session.ts';
import { CHARGE } from '#game/shipDrive.ts';
import { state } from '#game/state.ts';
import { life, lights, nearStop, volcanoes } from '#game/surroundings.ts';
import { trains } from '#game/transit.ts';
import { travel } from '#game/travel.ts';
import type { Body, DeathKind, Label, Spot, Target } from '#game/types.ts';
import { $, dot, FWD, must, RIGHT, rot, UP, write } from '#game/util.ts';
import { car, carGap, nearCar, vehicle } from '#game/vehicles.ts';
import { zoneLight } from '#game/walk.ts';
import { byName, home, places, pullOf, radiusOf, sea, star, systems } from '#game/worlds.ts';
import { SPECIES } from '#life/life.ts';
import { LY } from '#space/cosmos.ts';
import type { PickedPlace } from '#ui/types.ts';
import { pressure as seaPressure, warmth as seaWarmth, zone as seaZone } from '#water/ocean.ts';
import { C } from '#world/bodies.ts';
import { inside as earthInside } from '#world/deep.ts';
import { lonLatOf } from '#world/terrain.ts';
import { toLocal } from '#world/turned.ts';
import type { Volcano } from '#world/volcano.ts';

let labels: Label[];
let farLabel: Label;

const FAMOUS = [
  'Proxima Centauri',
  'Sirius',
  'Vega',
  'Betelgeuse',
  'Milky Way',
  'Large Magellanic Cloud',
  'Andromeda Galaxy',
  'Whirlpool Galaxy',
  'Messier 87',
];
export const listed = (): Target[] => {
  if (state.sysId) {
    if (!deep.list || frame - deep.listAt > 90 || (state.target?.cosmic && !deep.list.includes(state.target))) {
      deep.listAt = frame;
      deep.list = cosmos.around(deepAt());
      if (state.target?.cosmic && !deep.list.includes(state.target)) deep.list.splice(1, 0, state.target);
    }
    return deep.list;
  }
  const s = star(),
    far = (b: Body): number => {
      const P = b.def.moonOf && byName(b.def.moonOf);
      return P ? far(P) + Vector3.Distance(b.pos, P.pos) / 1e6 : Vector3.Distance(b.pos, s.pos);
    };
  return state.bodies
    .filter((b) => b !== s)
    .map((b): [number, Body] => [far(b), b])
    .sort((a, b) => a[0] - b[0])
    .map((q): Target => q[1])
    .concat(
      s,
      mark.on ? [mark] : [],
      craft.list.filter((c) => !c.minor),
      cosmos.ready ? FAMOUS.map((n) => cosmos.named(n)).filter((t) => !!t) : [],
      state.target?.cosmic && !FAMOUS.includes(state.target.name) ? [state.target] : [],
    );
};
export function updateNav() {
  const list = listed(),
    near = state.mode === 'ship' ? ship.body : player.planet;
  if (!list.includes(state.target as Target) && !state.target?.cosmic && state.target?.body !== near)
    state.target = near === home || !list.includes(near) ? list[0] : near;
  const pos = state.mode === 'ship' ? ship.pos : player.pos,
    far = (b: Target) => fmt(Math.max(0, Vector3.Distance(b.pos, pos) - (b.galaxy ? 0 : b.R))),
    here = state.mode === 'ship' ? ship.body : player.planet,
    up = pos.subtract(home.pos),
    hh = up.length() - home.R;
  // Near the ground: real places around you. In space: planets, stars and stations.
  if (here === home && hh < 4e5) {
    const d = up.normalize(),
      [lon, lat] = lonLatOf(d.x, d.y, d.z),
      arc = (dir: Vector3) => Math.acos(clamp(dot(dir, d), -1, 1)) * home.R,
      v =
        volcanoes.near?.v ??
        volcanoes.list.reduce(
          (a: Volcano | null, b) => (b.h > 0 && dot(b.dir, d) > (a ? dot(a.dir, d) : -2) ? b : a),
          null,
        );
    spots = (
      [
        mark.on && { name: mark.name, go: mark, far: fmt(arc(mark.dir)), kind: 'mark' },
        ...places
          .near(lon, lat, 2500, 14)
          .filter((q) => !(mark.on && q.name === mark.name))
          .slice(0, mark.on ? 3 : 4)
          .map((q) => ({ name: q.name, lon: q.lon, lat: q.lat, far: fmt(q.d * 1000), kind: 'city' })),
        v &&
          !(mark.on && v.name === mark.name) && {
            name: v.name,
            lon: v.lon,
            lat: v.lat,
            far: fmt(arc(v.dir)),
            kind: 'volcano',
          },
        ...['Moon', 'Space Station']
          .map((n) => list.find((b) => b.name === n))
          .filter((b) => !!b)
          .map((b) => ({ name: b.name, go: b, far: far(b), kind: b.craft ? 'craft' : 'world' })),
      ] satisfies (Spot | false | null)[]
    ).filter((q) => !!q);
  } else if (spotsOf.has(here) && Vector3.Distance(here.pos, pos) - here.R < Math.min(4e5, here.R)) {
    const d = toLocal(here, pos.subtract(here.pos).normalize()),
      all = must(spotsOf.get(here))
        .map((q) => ({ q, a: Math.acos(clamp(dot(must(q.dir), d), -1, 1)) * here.R }))
        .sort((a, b) => a.a - b.a),
      l = all.slice(0, 6),
      c = crystals.find((q) => q.planet === here && !q.taken);
    if (state.target?.body === here && !l.some((q) => q.q === state.target))
      l[5] = must(all.find((q) => q.q === state.target));
    spots = [
      ...l.map(({ q, a }) => ({ name: q.name, go: q, far: fmt(a), kind: 'city' })),
      ...[here, here.def.moonOf ? byName(here.def.moonOf) : null, here.def.moonOf === 'Earth' ? null : home]
        .filter((b) => !!b)
        .map((b) => ({ name: b.name, go: b, far: far(b), kind: 'world', gem: b === here && !!c })),
    ];
  } else {
    const l = list.indexOf(state.target as Target),
      from = Math.floor(l / 9) * 9;
    spots = list.slice(from, from + 9).map((b) => ({
      name: b.name,
      go: b,
      far: far(b),
      kind: b.mark ? 'mark' : b.craft ? 'craft' : b.def.type === 'sun' || b.galaxy ? 'star' : 'world',
      gem: crystals.some((q) => q.planet === b && !q.taken),
    }));
  }
  $('nav').replaceChildren(
    ...spots.map((q, i) => {
      const e = document.createElement('div'),
        n = document.createElement('kbd'),
        t = document.createElement('b'),
        s = document.createElement('span');
      e.className = `${q.kind}${q.go && q.go === state.target ? ' on' : ''}`;
      n.textContent = String(i + 1);
      t.textContent = q.name + (q.gem ? ' ◆' : '');
      s.textContent = q.far;
      e.append(n, t, s);
      return e;
    }),
  );
  $('navkeys').innerHTML =
    state.target && touch.on
      ? `<button data-code="KeyJ">Fast travel</button>${state.mode === 'ship' ? '<button data-code="KeyF">Fly there</button>' : ''}`
      : state.target
        ? '<kbd>J</kbd> Fast travel' + (state.mode === 'ship' ? ' <kbd>F</kbd> Fly there' : '')
        : '';
}
let spots: Spot[] = [];
export function pickSpot(i: number) {
  const q = spots[i];
  if (!q) return;
  if (q.go) state.target = q.go;
  else setMark(q as PickedPlace);
  sound.click();
  updateNav();
}
export function fastTravel() {
  if (state.warp || !state.target) return;
  if (state.target === mark) {
    if (mark.on) {
      pause();
      travel([mark.name, mark.lon, mark.lat]);
    }
  } else jump(state.target);
}
// The speedometer. Cars and planes have an even scale; the ship's grows by a factor of a hundred per step, from walking pace to light speed.
let dialKey = '';
const DIAL = 270;
function drawDial(marks: (string | number)[]) {
  const k = marks.join();
  if (k === dialKey) return;
  dialKey = k;
  const n = marks.length - 1;
  let h = '';
  for (let i = 0; i <= n * 4; i++) {
    const a = ((-225 + (DIAL * i) / n / 4) * Math.PI) / 180,
      big = i % 4 === 0,
      c = Math.cos(a),
      s = Math.sin(a);
    h += `<line x1="${100 + c * (big ? 60 : 66)}" y1="${100 + s * (big ? 60 : 66)}" x2="${100 + c * 71}" y2="${100 + s * 71}" class="${big ? 'big' : ''}"/>`;
    if (big) h += `<text x="${100 + c * 48}" y="${104 + s * 48}">${marks[i / 4]}</text>`;
  }
  $('ticks').innerHTML = h;
}
function dial(value: string | number, unit: string, k: number, marks: (string | number)[]) {
  drawDial(marks);
  needleTo = clamp(k, 0, 1);
  write('speed', value);
  write('unit', unit);
}
/** The needle glides in every frame, the numbers change less often. */
function swing() {
  if (Math.abs(needleTo - needle) < 1e-4) return;
  needle += (needleTo - needle) * 0.25;
  $('needle').style.transform = `rotate(${-135 + DIAL * needle}deg)`;
  $('arc').style.strokeDashoffset = String(100 - needle * 100);
  $('flight').classList.toggle('fast', needle > 0.8);
}
let hudAt = 0;
let hudKey = '';
let needle = 0.01;
let needleTo = 0;
let helpFor = '';
// The doors and the stops are looked for a few times a second only.
function doorAhead() {
  if (!(frame % 6)) state.doorNow = trains.door(player.pos.subtract(home.pos));
  return state.doorNow;
}
function stopHere() {
  if (!(frame % 6)) state.stopNow = nearStop();
  return state.stopNow;
}
export function updateHud() {
  const inShip = state.mode === 'ship',
    q = camTurn,
    Fw = rot(FWD, q),
    U = rot(UP, q),
    R = rot(RIGHT, q),
    w = innerWidth,
    h = innerHeight,
    f = h / 2 / Math.tan(camera.fov / 2),
    here = inShip ? ship.body : player.planet,
    low = !inShip || ship.alt < here.R;
  const crystal = crystals.find((c) => !c.taken && c.planet === here),
    goal =
      ship.nav && inShip
        ? state.target
        : state.target === mark && mark.on && here === home
          ? mark
          : low && crystal
            ? crystal
            : inShip
              ? state.target
              : null;
  farLabel.b = state.target?.cosmic && inShip ? state.target : null;
  for (const L of labels) {
    const { b } = L,
      cry = b?.crystal;
    if (!b || (b !== goal && (cry ? b !== crystal : b.body ? b.body !== here : b.mark ? !b.on : b.craft && !inShip))) {
      L.hide();
      continue;
    } // asked first, because where a place on the ground is takes long to work out
    const d = b.pos.subtract(state.camAbs),
      z = dot(d, Fw),
      len = d.length(),
      hid = ship.dead || state.warp > 0;
    let show =
      !hid &&
      (b.cosmic
        ? true
        : b.of && b.of === state.target
          ? false
          : b.mark
            ? b.on && !state.sysId && (here === home || (inShip && b === state.target))
            : cry
              ? b === crystal && len < here.R * 4
              : (b.craft
                  ? !state.sysId && inShip && (b === state.target || len < (b.minor ? 4e5 : 3e6))
                  : b.body
                    ? b.body === here && len < 4e5
                    : (state.bodies as Target[]).includes(b) &&
                      inShip &&
                      (!b.def.small || b === state.target || b.R / len > 4e-4)) &&
                !(b === here && len < b.R * 2.2) &&
                !(state.sysId && b === here && len > 0.05 * LY)) &&
      (z > 0 || b === goal);
    if (show && b !== goal && !cry && !b.mark && b !== here) {
      const o = here.pos.subtract(state.camAbs),
        t = dot(o, d) / len;
      if (t > 0 && t < len && o.lengthSquared() - t * t < here.R * here.R) show = false;
    }
    if (show && !cry && b.name === 'Moon' && b !== goal && len > 5e10) show = false;
    if (!show) {
      L.hide();
      continue;
    }
    let x = w / 2 + (dot(d, R) / z) * f,
      y = h / 2 - (dot(d, U) / z) * f;
    if (z <= 0 || x < 30 || x > w - 190 || y < 80 || y > h - 140) {
      if (b !== goal) {
        L.hide();
        continue;
      }
      let dx = dot(d, R),
        dy = -dot(d, U);
      const m = Math.hypot(dx, dy) || 1;
      dx /= m;
      dy /= m;
      const k = Math.min((w / 2 - 250) / Math.max(1e-3, Math.abs(dx)), (h / 2 - 150) / Math.max(1e-3, Math.abs(dy)));
      x = w / 2 + dx * k;
      y = h / 2 + dy * k;
    }
    if (L.off) {
      L.off = false;
      L.el.style.display = '';
    }
    L.el.style.transform = `translate(${x + 12}px,${y - 10}px)`;
    const text = `${b.name} ${fmt(cry ? len : Math.max(0, len - (b.craft || b.body || b.galaxy ? 0 : b.R)))}`;
    put(L.el, text);
    L.el.classList.toggle('goal', b === goal);
  }
  movers.label(
    (p: Vector3) => {
      const d = p.subtract(state.camAbs),
        z = dot(d, Fw);
      if (z <= 0) return null;
      const o = home.pos.subtract(state.camAbs),
        n = d.length(),
        t = dot(o, d) / n;
      if (t > 0 && t < n && o.lengthSquared() - t * t < home.R * home.R) return null;
      const x = w / 2 + (dot(d, R) / z) * f,
        y = h / 2 - (dot(d, U) / z) * f;
      return x < 30 || x > w - 230 || y < 60 || y > h - 120 ? null : [x, y];
    },
    !state.sysId && !ship.dead && !(state.warp > 0) && !state.ride,
  );
  const pos = inShip ? ship.pos : player.pos,
    off = pos.subtract(here.pos),
    out = off.length(),
    hh = out - radiusOf(here, off.scale(1 / out)),
    a = here.air(hh),
    far = hh > here.R * 1.2;
  state.drawnMark = mark.on ? mark.name : null;
  updatePlaces(here, pos, hh, { w, h, f, Fw, U, R });
  if (frame % (Q.lite ? 12 : 6) === 0) drawMini(here, pos, hh);
  if (inShip)
    (must($('reticle').firstElementChild) as HTMLElement).style.transform =
      `translate(${ship.sx * 55}px,${ship.sy * 55}px)`;
  swing();
  // The texts: about 16 times a second, at once when you do something else.
  const now = performance.now(),
    key = `${state.mode}${ship.landed}${ship.dead}${!!ship.nav}${ship.auto}${!!car?.on}${!!state.ride}${state.warp > 0}${ship.warn}${here.name}`;
  if (key === hudKey && now - hudAt < 60) return;
  hudKey = key;
  hudAt = now;
  write('life', `${life.seen.size}/${SPECIES.length - 1}`);
  write(
    'place',
    far ? (state.sysId ? deepPlace(hh) : 'Solar system') : here.name + (here.layer ? `, ${here.layer(hh)}` : ''),
  );
  const T = a.P > 1 ? a.T : inShip ? ship.outside : (here.def.surfaceT?.[1] ?? 250);
  const wx = here === home && !far ? weather.air(hh) : null;
  let env =
    inShip && ship.rock > 0
      ? (({ P, T, g, rho }: ReturnType<typeof earthInside>) =>
          `${earthInside(ship.rock).liquid ? 'Liquid iron' : ship.rock > 5.15e6 ? 'Solid iron' : 'Rock'} · ${fmtP(P)} · ${degC(T)} · ${(rho / 1000).toFixed(1)} × water · ${g.toFixed(2)} m/s² gravity`)(
          earthInside(ship.rock),
        )
      : inShip && ship.deep > 0
        ? `Sea water · ${fmtP(seaPressure(ship.deep))} · ${degC(seaWarmth(ship.deep, ocean.top(off.scale(1 / out))))} · ${zoneLight(ship.deep)}`
        : far
          ? 'Vacuum'
          : `${wx ? weather.text + ' · ' : (here.dust ?? 0) > 1.5 ? 'Dust storm · ' : (here.rain ?? 0) > 0.1 && hh < 20000 ? 'Methane rain · ' : ''}${fmtP(wx ? wx.pressure * 100 : a.P)} · ${degC(wx ? wx.temp + 273.15 : (T ?? 250))} · ${(here.felt && a.P > 1 ? here.felt(off.scale(1 / out), out) : pullOf(here, off.scale(1 / out), out)).toFixed(2)} m/s² gravity`;
  if (here === home && !far) {
    const d = pos.subtract(home.pos).normalize(),
      c = lights.on ? lights.chance(d) : 0;
    if (c > 2) env += ` · ${d.y > 0 ? 'Northern' : 'Southern'} lights ${c}%`;
    if (hh < 3000 && sea.text && !(inShip && (ship.deep > 0 || ship.rock > 0)) && shore(d)) {
      env += ` · ${sea.text}`;
      tideNews(hh);
    }
  }
  write('env', env);
  write('crystals', `${crystals.filter((c) => c.taken).length}/${crystals.length}`);
  const riding = !inShip && car?.on;
  $('flight').hidden = !inShip && !riding;
  $('flight').classList.toggle('ride', !!riding);
  if (riding) {
    const car = must(vehicle()),
      [per, unit] = speedUnit('kmh'),
      top = car.T.boost * per,
      step = [2, 5, 10, 20, 25, 50, 100].find((s) => top / s <= 7) ?? 100,
      n = Math.ceil(top / step),
      v = Math.abs(car.speed) * per;
    dial(
      Math.round(v),
      unit,
      v / (n * step),
      Array.from({ length: n + 1 }, (_, i) => `${i * step}`),
    );
    write(
      'alt',
      car.T.name + (car.alt > 2 ? ` · ${fmt(car.alt)} up` : '') + (car.stalled ? ' · Too slow, stalling' : ''),
    );
    $('thr').style.width =
      (car.T.kind === 'plane' ? car.throttle : clamp(Math.abs(car.speed) / car.T.boost, 0, 1)) * 100 + '%';
  }
  $('reticle').hidden = !inShip || ship.landed || !!ship.nav;
  $('fuel').style.opacity = !inShip && player.fuel < 0.99 ? '1' : '0';
  $('fuelbar').style.width = player.fuel * 100 + '%';
  if (inShip) {
    const sp = state.sysId ? ship.vel.length() : shown(ship),
      [num, ...unit] = fmtV(sp).split(' '),
      [lg, STEPS] = shipDial(sp);
    if (ship.drive && (ship.drive.t < CHARGE || sp < 0.1 * LY))
      dial(
        ship.drive.t < CHARGE ? '…' : Math.cbrt(sp / C).toFixed(1),
        ship.drive.t < CHARGE ? 'charging' : 'warp',
        lg,
        STEPS,
      );
    else dial(num, unit.join(' '), lg, STEPS);
    write(
      'alt',
      state.warp
        ? 'Inside the event horizon'
        : ship.rock > 0
          ? `${fmt(ship.rock)} under ground`
          : ship.deep > 0
            ? `${fmt(ship.deep)} deep`
            : here.landable && ship.h < 1e9
              ? `${fmt(Math.max(0, ship.alt - GEAR))} above ground`
              : ship.h < 0
                ? `${fmt(-ship.h)} below the ${here.layer ? 'surface' : 'cloud tops'}`
                : state.sysId
                  ? ship.h > 0.05 * LY &&
                    (deep.near && 'galaxy' in deep.near ? deep.near.inside : Infinity) < 9 &&
                    Math.hypot(...deepAt()) > 3e4
                    ? `${fmt(Vector3.Distance(galaxyNear().pos, ship.pos))} from the middle of ${the(galaxyNear())}`
                    : `${fmt(ship.h)} from ${the(here)}`
                  : `${fmt(ship.h)} away`,
    );
    $('thr').style.width = Math.abs(ship.throttle) * 100 + '%';
    const mine = bySelf();
    $('pace').hidden = !mine;
    if (mine) write('paceText', fmtV(opts.set));
    $('hull').style.width = ship.hull * 100 + '%';
    $('hull').style.background = ship.hull < 0.5 ? '#ff5a3c' : '#8fd6a0';
    let info = `${ship.rock > 0 ? `${earthInside(ship.rock).layer} · ${dot(ship.vel, off) > 1 ? '' : `${fmt(home.R * 2 - ship.rock)} to the other side · `}` : ship.dig ? 'Digger on · ' : ''}${ship.deep > 0 ? `${seaZone(ship.deep)}${ship.landed ? '' : ` · floor ${fmt(Math.max(0, ship.alt - GEAR))} below`} · ` : ''}${degC(ship.temp)}${ship.shield > 0.5 ? ' · Shield on' : ''}${ship.turboK > 0.5 ? ' · Turbo' : ''}${ship.held && !ship.phys ? ' · Speed limited by air' : ''}${ship.safety ? '' : ' · Safety off'}`;
    if (ship.phys)
      info += `${ship.off ? ' · Engines off' : ''}${pilot.memo.hover ? ' · Hover' : ''}${pilot.memo.assist === false ? ' · Assist off' : ''}${pilot.memo.flaps ? ' · Flaps' : ''}${pilot.flight && pilot.flight.fuel < 27000 ? ` · Fuel ${Math.round(pilot.flight.fuel / 300)}%` : ''}`;
    else if (ship.coast && ship.rock > 0) info += ' · Engines off, falling';
    else if (ship.coast && ship.deep > 0) info += ' · Engines off, floating up';
    else if (ship.coast) {
      const R = Math.max(here.R * 0.9, out),
        G = pullOf(here, off.scale(1 / out), R);
      info += ` · Engines off, falling at ${G.toFixed(2)} m/s² · orbit here needs ${fmtV(Math.sqrt(G * R))}`;
    }
    if (!state.sysId && ship.ref === null && !ship.drive) info += ` · Around the Sun at ${fmtV(sunSpeed(ship))}`;
    if (here.def.type === 'hole' && ship.h < here.R * 40)
      info += ` · Time runs ${(1 / Math.sqrt(Math.max(1e-4, 1 - here.R / Math.max(here.R * 1.0001, here.R + ship.h)))).toFixed(2)}× slower`;
    write('hullText', info);
  }
  const warn =
    ship.warn && inShip
      ? (
          {
            star: 'Hull overheating. Turn away from the star',
            burn: 'Hull overheating. Slow down',
            crush: 'Pressure too high. Climb now',
            sea: 'The water is crushing the hull. Go up',
            melt: 'The hull is melting. Turn safety on with X',
            venus: 'Heat is soaking into the hull',
          } as Partial<Record<DeathKind, string>>
        )[ship.warn]
      : '';
  const ask =
    ship.dead || state.warp
      ? ''
      : warn ||
        (inShip
          ? ship.landed
            ? state.target === mark
              ? `F to fly to ${mark.name}, E to get out`
              : ship.onBed
                ? 'W to go'
                : home === here && home.ground(off.scale(1 / out)).liquid
                  ? 'E to get out, Space to take off, C to dive'
                  : 'Click or press E to get out, Space to take off'
            : ship.nav
              ? `Flying to ${the(ship.nav)}. S to cancel`
              : ship.rock > 0
                ? ''
                : ship.auto || pilot.landing
                  ? 'Landing. W to cancel'
                  : ship.deep > 0
                    ? 'E to rest on the sea floor, Space to go up'
                    : here.landable && ship.alt < here.R * 4
                      ? state.target === mark
                        ? `F to fly to ${mark.name}, E to land`
                        : 'E to land'
                      : `F to fly to ${the(must(state.target))}, R for warp`
          : state.ride
            ? state.ride.t.stop && !state.ride.t.stop.shut
              ? `E to get off at ${state.ride.t.stop.h.name}`
              : trains.coming(state.ride.t)
                ? `Next stop: ${trains.coming(state.ride.t)}`
                : ''
            : car?.on
              ? Math.abs(car.speed) < 3 || car.alt > 4
                ? car.alt > 4
                  ? 'E to jump out'
                  : 'E to get out'
                : ''
              : player.planet === home && doorAhead()
                ? `E to get on the ${must(state.doorNow).t.tram ? 'tram' : 'train'}${trains.coming(must(state.doorNow).t) ? ` to ${trains.coming(must(state.doorNow).t)}` : ''}`
                : car && nearCar()
                  ? `E to get on the ${car.T.name.toLowerCase()}`
                  : byShip(player.pos)
                    ? 'Click or press E to board'
                    : player.swim
                      ? 'Shift to dive, Space to come up'
                      : stopHere()
                        ? must(state.stopNow).below
                          ? `E to go ${must(state.stopNow).s.out ? 'down' : 'up'} to the street`
                          : `E to go ${must(state.stopNow).s.out ? 'up' : 'down'} to ${must(state.stopNow).s.name}`
                        : '');
  touch.set(
    ship.dead
      ? 'dead'
      : inShip
        ? ship.landed
          ? 'landed'
          : 'fly'
        : state.ride
          ? 'ride'
          : car?.on
            ? car.T.kind === 'ground'
              ? 'drive'
              : car.T.kind === 'plane'
                ? 'plane'
                : 'hover'
            : 'foot',
  );
  if (touch.on) touch.prompt($('prompt'), ask);
  else write('prompt', ask);
  $('prompt').classList.toggle('bad', !!warn);
  const set = inShip
    ? ship.rock > 0
      ? 'W S Speed,Space Up,C Down,B Brake,Shift Boost,Z Engines off,M Map,H Keys'
      : ship.deep > 0
        ? 'W S Speed,Space Up,C Down,B Brake,Shift Boost,E Rest on floor,Z Engines off,M Map,H Keys'
        : ship.landed
          ? 'Space Take off,E Get out,F Fly to place,M Map,H Keys'
          : ship.phys && !state.sysId
            ? 'W S Power,A D Roll,Space Up,C Down,U Hover,B Brake,Shift Boost,I Assist,Y Flaps,L Gear,R Warp,F Fly there,E Land,Z Engines off,H Keys'
            : `W S ${opts.pace === 'manual' ? 'Go,+ - Speed' : 'Speed'},A D Turn,B Brake,Shift Boost,R Warp,Q What is that,N Digger,E Land,Z Engines off,M Map,T Time,H Keys`
    : car?.on
      ? {
          ground: `W S Go,A D Steer,Shift Faster,Space ${car.T.kind === 'ground' && car.T.hop ? 'Hop' : 'Brake'}`,
          plane: 'W S Power,A D Turn,Space Nose up,C Nose down',
          hover: 'Space Up,C Down,W S Move,A D Turn',
        }[car.T.kind] + ',E Get out,G Vehicles,H Keys'
      : player.swim
        ? 'WASD Swim,Shift Down,Space Up,G Vehicles,M Map,T Time,H Keys'
        : 'WASD Walk,Shift Run,Space Jump,G Vehicles,M Map,T Time,H Keys';
  if (set !== helpFor) {
    helpFor = set;
    if (state.helpUntil < 1e12 && state.helpUntil - performance.now() < 1e8)
      state.helpUntil = performance.now() + 14000;
    $('help').replaceChildren(
      ...set.split(',').map((q) => {
        const w = q.split(' '),
          n = q.startsWith('W S') || q.startsWith('A D') || q.startsWith('+ -') ? 2 : 1,
          d = document.createElement('div');
        for (const c of w.slice(0, n)) {
          const e = document.createElement('kbd');
          e.textContent = c;
          d.append(e);
        }
        d.append(w.slice(n).join(' '));
        return d;
      }),
    );
  }
  $('help').classList.toggle('off', performance.now() > state.helpUntil);
  $('help').classList.toggle('all', state.helpUntil - performance.now() > 1e8);
  write(
    'back',
    inShip
      ? ''
      : [
          car && !car.on && carGap() > 25 && carGap() < 1e6 ? `${car.T.name} ${fmt(carGap())}` : '',
          Vector3.Distance(player.pos, ship.pos) > 40 ? `Ship ${fmt(Vector3.Distance(player.pos, ship.pos))}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
  );
}

export function initHud() {
  labels = [...systems.flat(), ...crystals, ...craft.list, ...[...spotsOf.values()].flat(), mark, null].map(
    (b: Target | null): Label => {
      const el = document.createElement('div');
      el.className = 'lab' + (b?.crystal ? ' cry' : b?.mark ? ' mark' : '');
      $('labels').append(el);
      return {
        b,
        el,
        off: false,
        hide() {
          if (!this.off) {
            this.off = true;
            el.style.display = 'none';
          }
        },
      };
    },
  );
  farLabel = labels[labels.length - 1];
}
