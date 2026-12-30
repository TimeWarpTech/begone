// The maps of the Earth and of space, the search and jumping to anything.

import { Vector3 } from '#core/babylon.ts';
import { clock, fromGame, toGame } from '#core/clock.ts';
import { tr } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { World } from '#core/quality.ts';
import { thumbs } from '#core/touch.ts';
import { fmt } from '#core/units.ts';
import { byShip, player, ship } from '#game/actors.ts';
import { craft, mark, movers, spotsOf, useAxes } from '#game/celestial.ts';
import { crystals } from '#game/crystals.ts';
import { placeNear } from '#game/death.ts';
import { comeHome, cosmos, deep, deepAt, deepTo, leaveSun } from '#game/deepSpace.ts';
import { listed } from '#game/hud.ts';
import { opts, setPace, sound } from '#game/input.ts';
import { endDive, show } from '#game/menu.ts';
import { say, the } from '#game/messages.ts';
import { clockAt } from '#game/places.ts';
import { weather } from '#game/rig.ts';
import { begin, pause } from '#game/session.ts';
import { endDrive, flashNow } from '#game/shipDrive.ts';
import { astro, newEntry, shipModel } from '#game/shipFx.ts';
import { SIGHTS, showEclipses, TIME_AWAY, today } from '#game/sights.ts';
import { state } from '#game/state.ts';
import { travel } from '#game/travel.ts';
import type { Body, Destination, FoundItem, FoundMore, Target } from '#game/types.ts';
import { $, dot, FWD, field, lonLat, look, must, rot, tangent, UP } from '#game/util.ts';
import { car, carGap, dropCar } from '#game/vehicles.ts';
import { interact } from '#game/walk.ts';
import { byName, home, places, sea, seaIce, star, systems } from '#game/worlds.ts';
import type { Cosmos } from '#space/cosmos.ts';
import { LY, lightYears } from '#space/cosmos.ts';
import type { CosmicThing, CosmicVerse } from '#space/types.ts';
import { HOLE_LIST } from '#space/universes.ts';
import { Finder } from '#ui/finder.ts';
import { FlatMap } from '#ui/map.ts';
import { MiniMap } from '#ui/minimap.ts';
import { SpaceRadar } from '#ui/minimap3d.ts';
import { KINDS, plain } from '#ui/search.ts';
import { SpaceMap } from '#ui/spacemap.ts';
import type {
  EarthMark,
  KindId,
  LonLat,
  MapTarget,
  PickedPlace,
  RadarBody,
  SkyCatalogue,
  SkyMark,
  WorldMark,
} from '#ui/types.ts';
import { C } from '#world/bodies.ts';
import { lonLatOf } from '#world/terrain.ts';

export let flatMap: FlatMap;
export let spaceMap: SpaceMap;
export let mini: MiniMap;
let radar: SpaceRadar;

const part = (e: Element, selector: string) => must(e.querySelector(selector));
const radarBody = (b: Omit<Target, 'galaxy'>): RadarBody => b;
const mapTarget = (b: Omit<Target, 'galaxy'>): MapTarget => b;
const moonOf = (t: Destination) => (t.def && 'moonOf' in t.def ? (t.def.moonOf ?? '') : '');
export const whereAmI = () => {
  const p = (state.mode === 'ship' ? ship.pos : player.pos).subtract(home.pos),
    l = p.length();
  if (state.sysId || l > home.R * 6) return null;
  const up = p.scale(1 / l),
    [lon, lat] = lonLatOf(up.x, up.y, up.z),
    f = state.mode === 'ship' ? rot(FWD, ship.q) : player.heading,
    north = tangent(UP, up),
    east = Vector3.Cross(north, up).scale(-1);
  return { lon, lat, up, turn: Math.atan2(dot(f, east), dot(f, north)) };
};
function mapInfo(note?: string) {
  mapCard();
  $('inlive').hidden = !(flatMap.space && picked && 'galaxy' in picked.b && picked.b.galaxy);
  if (flatMap.space) {
    const b = picked?.b,
      verse = b?.kind === 'verse',
      here = b && !verse && (b.cosmic || !state.sysId);
    $('fastlive').hidden = $('unmark').hidden = !b;
    $('golive').hidden = !here || !state.started;
    $('liveinfo').textContent = note
      ? note
      : b
        ? b.name
        : thumbs('Click a planet, a star or a station, or search for one');
    $('fastlive').textContent =
      b && 'galaxy' in b && b.galaxy ? 'See it whole' : state.started ? 'Fast travel' : 'Start here';
    if (b) $('golive').textContent = 'Fly there';
    flatMap.draw();
    return;
  }
  $('fastlive').textContent = state.started ? 'Fast travel' : 'Start here';
  $('fastlive').hidden = !mark.on;
  const me = flatMap.me as ReturnType<typeof whereAmI>;
  flatMap.mark = mark.on ? mark : null;
  $('unmark').hidden = !mark.on;
  $('golive').hidden = !mark.on || !state.started;
  const far = mark.on && me ? ` · ${fmt(Math.acos(clamp(dot(me.up, mark.dir), -1, 1)) * home.R)} away` : '';
  $('liveinfo').textContent =
    note ??
    (mark.on
      ? `${mark.name}${far} · ${clockAt(mark.lon)} sun time`
      : state.started
        ? thumbs('Click the map or a city to mark where you want to go')
        : thumbs('Click the map or a city to choose where to start'));
  if (mark.on) $('golive').textContent = `Fly to ${mark.name.length > 22 ? 'the mark' : mark.name}`;
  flatMap.draw();
}
const spotName = (p: PickedPlace | (LonLat & { name?: string | null })) => {
  if (p.name) return p.name;
  const near = places.near(p.lon, p.lat, 60, 1)[0];
  return near ? (near.d < 6 ? near.name : `Near ${near.name}`) : places.at(p.lon, p.lat).name;
};
export function setMark(p: LonLat & { name?: string | null }) {
  Object.assign(mark, { on: true, lon: p.lon, lat: p.lat, dir: lonLat(p.lon, p.lat), name: spotName(p) });
  state.target = mark;
  if (ship.nav?.mark) ship.nav = null;
  mapInfo();
}
// The map of space, and jumping straight to anything on either map.
let picked: { b: Destination } | null = null;
// what you pick here is also marked on the small map
function mapKind(kind: string) {
  $('tip').hidden = true;
  flatMap.seen = null;
  if (kind !== 'space') {
    flatMap.space = null;
  } else {
    picked = null;
    spaceMap.sel = null;
    const scene = {
      systems,
      craft: craft.list.filter((c) => !c.minor),
      me: state.sysId ? null : { sys: 0, pos: state.mode === 'ship' ? ship.pos : player.pos },
      now: clock.jd,
      flat: fromGame,
      cosmos,
      at: deepAt(),
    };
    spaceMap.set(scene);
    flatMap.space = spaceMap;
    spaceMap.fit(state.sysId);
  }
  document.querySelectorAll<HTMLElement>('[data-map]').forEach((b) => {
    const on = b.dataset.map === kind;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  $('sights').hidden = kind === 'space';
  must(state.finder).close();
  today.hidden = Math.abs(clock.t - Date.now()) < TIME_AWAY;
  if (kind === 'space') showEclipses(false);
  mapInfo();
}
export function jump(b: Destination, inside = false) {
  const verse = b.kind === 'verse' ? b : null,
    first = !state.started;
  begin();
  if (first) endDive();
  if (state.warp) return;
  dropCar();
  player.chute = false;
  if (ship.dead) {
    ship.dead = null;
    $('death').hidden = true;
    shipModel.root.setEnabled(true);
  }
  if (state.sysId && !b.cosmic) comeHome();
  if (verse && !verse.verse) {
    if (state.sysId) comeHome();
    b = home;
  }
  state.mode = 'ship';
  state.cockpit = false;
  astro.root.setEnabled(false);
  endDrive();
  Object.assign(ship, {
    coast: false,
    landed: false,
    auto: false,
    nav: null,
    face: null,
    spot: null,
    turbo: false,
    turboK: 0,
  });
  if (!b.cosmic && opts.set > 10 * C) setPace(1e6); // a speed for between the stars is far too much among the planets
  if (b.kind === 'sun') b = must(systems[0].find((q) => q.name === 'Sun'));
  if (b.cosmic) {
    if (!state.sysId) leaveSun();
    const other = (verse ? verse.verse : b.verse) ?? null;
    if (cosmos.verse !== other) {
      cosmos.enter(other);
      deep.near = null;
    }
    if (verse) b = cosmos.arrival();
    deepTo(b as CosmicThing, inside);
  } else if (b.body) {
    useAxes(b.body);
    const dir = must(b.dir),
      f = tangent(UP, dir);
    ship.pos = b.pos.add(dir.scale(1200)).subtract(f.scale(Math.min(1500, b.body.R * 0.1)));
    ship.ref = undefined;
    ship.vel.setAll(0);
    ship.q = look(f.subtract(dir.scale(0.35)).normalize(), dir);
    state.camQ = ship.q.clone();
    state.blend = 1;
    Object.assign(ship, { hull: 1, temp: 280, throttle: 0, boost: 0, sx: 0, sy: 0, homing: false, body: b.body });
  } else if (b.craft) {
    const o = b.pos
      .subtract(home.pos)
      .normalize()
      .add(tangent(UP, b.pos.subtract(home.pos).normalize()))
      .normalize();
    ship.pos = b.pos.add(o.scale(b.R * 1.8 + 40));
    ship.ref = undefined;
    ship.vel.setAll(0);
    ship.q = look(o.scale(-1), UP);
    state.camQ = ship.q.clone();
    state.blend = 1;
    Object.assign(ship, { hull: 1, temp: 280, throttle: 0, boost: 0, sx: 0, sy: 0, body: home });
  } else placeNear(b as Body, b.def.type === 'sun' || b.def.type === 'hole' ? 14 : b.def.ring ? 4.4 : 3);
  newEntry();
  state.target = b as Target;
  state.camAbs = ship.pos.clone();
  flashNow(0.9);
  sound.warpDown();
  if (verse) say(verse.name, verse.facts, 9000);
  else say(b.name, inside ? 'You are among its stars. Every one of them is a place you can fly to' : b.facts, 7000);
}
/** The round map in the corner: streets on the Earth, the ground and its places on other worlds, and the worlds around you in space. */
let lowMap: Body | null = null;
export function drawMini(here: Body, pos: Vector3, hh: number) {
  const at = (p: Vector3) => {
      const q = p.subtract(home.pos).normalize();
      return lonLatOf(q.x, q.y, q.z);
    },
    inShip = state.mode === 'ship',
    R = Vector3.Distance(here.pos, pos) - here.R,
    sky: SkyMark[] = [];
  const low = here.landable && R < Math.min(1e5, here.R * 0.6) * (lowMap === here ? 1.1 : 1);
  lowMap = low ? here : null;
  if (low) radar.rest(); // above 100 km you are in space
  const horizon = (up: Vector3) => {
    const north = tangent(UP, up),
      east = Vector3.Cross(up, north);
    for (const b of state.bodies) {
      if (
        b.def.type === 'hole' ||
        b === here ||
        (b.def.type !== 'sun' &&
          b !== state.target &&
          b !== home &&
          (!opts.hud.worlds || (b.def.small && b.name !== 'Pluto' && b.name !== here.def.moonOf)))
      )
        continue;
      const d = b.pos.subtract(pos).normalize();
      sky.push([
        Math.atan2(dot(d, east), dot(d, north)),
        SPOT[b.name] ?? b.def.glint ?? '#c9b8e8',
        b.name,
        b === state.target && !mark.on,
        dot(d, up) > 0,
      ]);
    }
    return { north, east };
  };
  if (low && here !== home) {
    const up = pos.subtract(here.pos).normalize(),
      { north, east } = horizon(up),
      [lon, lat] = lonLatOf(up.x, up.y, up.z),
      f = inShip ? rot(FWD, ship.q) : player.heading,
      v = inShip ? ship.vel.length() : car?.on ? Math.abs(car.speed) : 0,
      way = (p: Vector3) => p.subtract(here.pos).normalize(),
      marks: WorldMark[] = (spotsOf.get(here) ?? []).map(
        (q): WorldMark => [
          must(q.dir),
          q === state.target ? '#ffc21a' : '#f0e8d8',
          q === state.target ? 6 : 4,
          q === state.target,
          null,
          q.name,
        ],
      );
    marks.sort((a, b) => dot(b[0], up) - dot(a[0], up));
    const c = crystals.find((q) => q.planet === here && !q.taken && q.sys === state.sysId);
    if (c) marks.push([c.dir, '#7dffe0', 5, true]);
    if (!inShip && ship.body === here) marks.push([way(ship.pos), '#4f9be0', 7, true, 'S']);
    if (car && !car.on && car.P === here) marks.push([way(car.pos), '#8fd6a0', 7, carGap() < 2e4, 'V']);
    mini.world(
      here,
      { lon, lat, up, north, east, turn: Math.atan2(dot(f, east), dot(f, north)) },
      Math.min(here.R * 0.9, Math.max(car?.on ? 400 : 260, inShip ? 420 + Math.max(0, ship.alt) * 2.2 : 0, v * 9)),
      marks,
      sky,
    );
    return;
  }
  if (low) {
    const me = whereAmI();
    if (!me) return;
    const v = inShip ? ship.vel.length() : car?.on ? Math.abs(car.speed) : 0,
      marks: EarthMark[] = [];
    if (!inShip) marks.push([...at(ship.pos), '#4f9be0', 7, Vector3.Distance(ship.pos, pos) < 2e5, 'S']);
    if (car && !car.on && car.P === home) marks.push([...at(car.pos), '#8fd6a0', 7, carGap() < 2e4, 'V']);
    if (mark.on) marks.push([mark.lon, mark.lat, '#ffc21a', 6, true]);
    horizon(me.up);
    const reach = Math.max(
      car?.on ? 260 : 170,
      inShip ? 320 + Math.max(0, hh - Math.max(0, home.ground(me.up).r - home.R)) * 1.6 : 0,
      v * 9,
    );
    marks.unshift(...movers.marks(reach));
    mini.earth(me, reach, marks, sky);
    return;
  }
  // In space: the radar in three dimensions, level with the planes of the planets.
  radar.draw({
    pos,
    forward: inShip ? rot(FWD, ship.q) : player.heading,
    up: inShip ? rot(UP, ship.q) : player.up,
    velocity: inShip ? ship.vel : null,
    here: radarBody(here),
    target: state.target === mark ? radarBody(home) : state.target && radarBody(state.target),
    north: state.sysId ? UP : toGame([0, 0, 1]),
    bodies: [
      ...(state.sysId ? listed().slice(0, 9) : (state.bodies as Target[])),
      ...(state.sysId || here !== home || !World.craft ? [] : craft.list.filter((b) => !b.minor)),
    ]
      .filter(
        (b) =>
          b.craft ||
          b === state.target ||
          b === here ||
          (b === home && mark.on) ||
          b.cosmic ||
          (opts.hud.worlds
            ? !b.def.small || b.name === 'Pluto' || b.def.moonOf === (here.def.moonOf ?? here.name)
            : Vector3.Distance(b.pos, pos) < Math.max(5e9, here.R * 90)),
      )
      .map(radarBody),
  });
}
const SPOT: Record<string, string> = {
  Sun: '#ffd34d',
  Earth: '#4f9be0',
  Moon: '#cfcfcf',
  Mars: '#d0653a',
  Venus: '#e9cf97',
  Jupiter: '#d9b48c',
  Saturn: '#e6cf9a',
  Neptune: '#4a6fe0',
};
export function openMap() {
  $('closelive').textContent = state.started ? 'Close map' : 'Back';
  $('fastlive').textContent = state.started ? 'Fast travel' : 'Start here';
  $('mecentre').hidden = !state.started;
  if (!state.started) {
    show('live');
    flatMap.rest(true);
    flatMap.me = null;
    mapKind('earth');
    if (mark.on) flatMap.centre(mark.lon, mark.lat, 4);
    else flatMap.centre(10, 25, Math.max(1.5, Math.log2($('live').clientWidth / 256) - 0.1));
    mapInfo();
    return;
  }
  pause();
  show('live');
  flatMap.rest(true);
  if (state.sysId || Vector3.Distance(state.mode === 'ship' ? ship.pos : player.pos, home.pos) > home.R * 8) {
    mapKind('space');
    return;
  }
  mapKind('earth');
  flatMap.me = whereAmI();
  if (flatMap.me && mark.on) flatMap.fit(flatMap.me, mark);
  else if (flatMap.me)
    flatMap.centre(flatMap.me.lon, flatMap.me.lat, clamp(7.5 - Math.log2(1 + Math.max(0, ship.h) / 2e5), 2, 7.5));
  mapInfo();
}
const NICK: Record<string, string[]> = {
  'Space Station': ['iss', 'international space station', 'estacao espacial internacional'],
  'Webb telescope': ['james webb', 'jwst'],
  'Rigil Kentaurus': ['alpha centauri', 'alfa centauri'],
  'Sagittarius A*': ['sgr a*', 'sgr a'],
  Moon: ['luna'],
  Polaris: ['north star', 'estrela polar'],
};
/** Everything the search knows. `order`: what comes first when several fit. */
function everything() {
  const l: FoundItem[] = [],
    C = cosmos,
    add = (kind: KindId, name: string, order: number, get: (() => Target | CosmicVerse) | null, o: FoundMore = {}) => {
      const other = tr(name);
      l.push({
        kind,
        name,
        names: [...new Set([name, other, ...(NICK[name] ?? []), ...(o.also ?? [])].map(plain))],
        order,
        get,
        far: o.far,
        common: o.common,
        spot: o.spot,
        what: o.what,
      });
    };
  systems[0].forEach((b, i) => {
    const t = b.def.type;
    add(t === 'sun' ? 'star' : b.def.moonOf ? 'moon' : b.def.small ? 'small' : 'planet', b.name, i - 100, () => b);
  });
  craft.list
    .filter((c) => !c.minor)
    .forEach((b, i) => {
      add('station', b.name, i, () => b);
    });
  places.cities.forEach((c, i) => {
    add('city', c[0], i, null, { spot: c });
  });
  SIGHTS.forEach((c, i) => {
    if (c[1] !== null) add('sight', c[0], i, null, { spot: c });
  });
  if (!C.ready) return l;
  const mag = (M: number, d: number) => M + 5 * Math.log10(Math.max(0.1, d) / 32.6);
  for (let i = 0; i < C.n; i++) {
    const n = C.names.stars[i],
      d = Math.hypot(C.sp[i * 3], C.sp[i * 3 + 1], C.sp[i * 3 + 2]),
      bare = /^(HIP|HD|HR|Gl|GJ|NN|Wo) ?\d/.test(n);
    add('star', n, mag(C.sM[i], d) + (bare ? 50 : /\d/.test(n) ? 20 : / /.test(n) ? 8 : 0), () => C.thing('star', i), {
      far: () => d,
      common: bare ? false : undefined,
    });
  }
  const M = C.thing('milky', 0);
  add('galaxy', 'Milky Way', -99, () => M, { also: ['via lactea', 'our galaxy'], far: () => 26700 });
  add('hole', 'Sagittarius A*', -99, () => must(C.holeOf(M)), { far: () => 26700 });
  C.holes.forEach((b, i) => {
    add('hole', b.name, i - 50, () => b, { also: HOLE_LIST[i][5], far: () => Math.hypot(...b.p) });
  });
  C.gal.forEach((g, i) => {
    const k = C.names.galaxies[i],
      d = Math.hypot(...g.p),
      id = g.id as number,
      num = `${id < 0 ? 'IC' : 'NGC'} ${Math.abs(id)}`,
      name = k?.[0] ?? num,
      also = [g.id ? num : '', k?.[1] ? `M ${k[1]}` : '', k?.[1] ? `Messier ${k[1]}` : ''].filter(Boolean),
      known = k && !/^(ESO|PGC|UGC|MCG|2MA)/.test(name);
    add('galaxy', name, mag(g.M, d) + (known ? (/^Messier/.test(name) ? 6 : 0) : 60), () => C.thing('galaxy', i), {
      also,
      far: () => d,
      common: known ? undefined : false,
    });
    if (known) {
      const t = C.thing('galaxy', i),
        h = C.holeOf(t);
      if (h) add('hole', h.name, (t.sure ? 0 : 100) + mag(g.M, d), () => h, { far: () => d });
    }
  });
  C.universes().forEach((u, i) => {
    add('verse', u.name, i, () => u, { what: u.verse ? undefined : 'The real one' });
  });
  return l;
}
/** Shows what was found on the map it belongs to. */
function findIt(t: FoundItem) {
  if (t.spot) {
    if (flatMap.space) {
      flatMap.me = state.sysId || !state.started ? null : whereAmI();
      mapKind('earth');
    }
    const [name, lon, lat] = t.spot as [string, number, number];
    setMark({ name, lon, lat });
    if (flatMap.me) flatMap.fit(flatMap.me, mark);
    else flatMap.centre(lon, lat, t.kind === 'sight' ? 13 : 7);
    return;
  }
  if (!flatMap.space) mapKind('space');
  const b = must(t.get)();
  spaceMap.show(mapTarget(b.kind === 'sun' ? star() : (b as Target)));
}
/** What you picked on the map of space, on a card: what it is, how far, how large, how heavy, and what is special. */
function mapCard() {
  const c = $('card'),
    b = flatMap.space ? picked?.b : null;
  c.hidden = !b;
  if (!b) return;
  const t = b as Target;
  const d: Target['def'] | { type: string; moonOf?: string; small?: boolean } = b.def,
    verse = b.kind === 'verse',
    kind: KindId | null = verse
      ? b.verse
        ? 'verse'
        : null
      : t.galaxy
        ? 'galaxy'
        : d.type === 'hole'
          ? 'hole'
          : d.type === 'sun'
            ? 'star'
            : t.craft
              ? 'station'
              : d.moonOf
                ? 'moon'
                : d.small
                  ? 'small'
                  : 'planet',
    me = state.mode === 'ship' ? ship.pos : player.pos;
  const rows: [string, string][] = [],
    add = (k: string, v: string | null | undefined) => {
      if (v) rows.push([k, v]);
    };
  if (!verse) {
    add(
      'Distance',
      t.cosmic || !state.sysId
        ? state.started
          ? fmt(Math.max(0, Vector3.Distance(t.pos, me) - (t.galaxy ? 0 : t.R)))
          : t.p
            ? lightYears(Math.hypot(...t.p))
            : null
        : 'In the solar system',
    );
    add('Width', t.galaxy ? lightYears((t.R * 2) / LY) : fmt(t.R * 2));
    if (t.mass)
      add(
        'Mass',
        `${t.mass >= 1e9 ? `${+(t.mass / 1e9).toPrecision(2)} billion` : t.mass >= 1e6 ? `${+(t.mass / 1e6).toPrecision(2)} million` : +t.mass.toPrecision(3)} Suns`,
      );
    if (t.gravity && d.type !== 'hole') add('Gravity', `${t.gravity.toFixed(2)} m/s²`);
  }
  c.style.setProperty('--k', KINDS[kind ?? 'galaxy'][2]);
  part(c, 'small').textContent = kind ? KINDS[kind][1] : 'Our universe';
  part(c, 'h3').textContent = b.name;
  part(c, 'p').textContent = b.facts ?? '';
  part(c, 'dl').replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const t = document.createElement('dt'),
        e = document.createElement('dd');
      t.textContent = k;
      e.textContent = v;
      return [t, e];
    }),
  );
}

export function initMapScreen() {
  flatMap = new FlatMap(field('live', HTMLCanvasElement), places, (p: PickedPlace) => setMark(p));
  flatMap.over = (p, at) => {
    const t = $('tip');
    t.hidden = !p;
    if (!p) return;
    const e = must(at);
    t.textContent = spotName(p);
    const right = e.clientX > innerWidth - 260;
    t.style.left = e.clientX + (right ? -18 : 18) + 'px';
    t.style.top = e.clientY + 16 + 'px';
    t.style.transform = right ? 'translateX(-100%)' : '';
  };
  spaceMap = new SpaceMap(field('live', HTMLCanvasElement), cosmos as Cosmos & SkyCatalogue, (m) => {
    const b = m as Destination;
    picked = { b };
    if (state.started && (b.cosmic || !state.sysId)) state.target = b as Target;
    mapInfo();
  }); // what you pick here is also marked on the small map
  document.querySelectorAll<HTMLElement>('[data-map]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.map !== 'space') {
        flatMap.me = state.sysId || !state.started ? null : whereAmI();
        if (flatMap.space && flatMap.me) flatMap.centre(flatMap.me.lon, flatMap.me.lat, 7);
      }
      mapKind(must(b.dataset.map));
    };
  });
  $('fastlive').onclick = () => {
    if (flatMap.space) {
      if (picked) jump(picked.b);
    } else if (mark.on) travel([mark.name, mark.lon, mark.lat]);
  };
  mini = new MiniMap(field('mini', HTMLCanvasElement), flatMap, places);
  flatMap.ice = () => seaIce.picture();
  radar = new SpaceRadar(field('mini', HTMLCanvasElement), { tr, distance: fmt });
  sea.air = weather.wind;
  sea.weather = weather;
  state.finder = new Finder(field('find', HTMLInputElement), $('found'), {
    make: everything,
    go: findIt,
    about: (t: FoundItem) =>
      t.kind === 'verse'
        ? ''
        : t.spot
          ? t.kind === 'city' && (t.spot[3] as number)
            ? `${Math.round(t.spot[3] as number) * 1000 >= 1e6 ? `${((t.spot[3] as number) / 1000).toFixed(1)} million` : ((t.spot[3] as number) * 1000).toLocaleString('en')} people`
            : ''
          : t.far
            ? lightYears(t.far())
            : moonOf(must(t.get)()),
  });
  $('choose').onclick = openMap;
  $('zin').onclick = () => flatMap.step(1);
  $('zout').onclick = () => flatMap.step(-1);
  $('mecentre').onclick = () => {
    if (flatMap.space) spaceMap.fit(state.sysId);
    else if (flatMap.me) flatMap.centre(flatMap.me.lon, flatMap.me.lat, 9);
  };
  $('inlive').onclick = () => {
    if (picked && 'galaxy' in picked.b && picked.b.galaxy) jump(picked.b, true);
  };
  $('unmark').onclick = () => {
    if (flatMap.space) {
      picked = null;
      spaceMap.sel = null;
      mapInfo();
      return;
    }
    mark.on = false;
    if (ship.nav?.mark) ship.nav = null;
    if (state.target === mark) state.target = byName('Moon');
    mapInfo();
  };
  $('closelive').onclick = () => {
    if (state.started) begin();
    else show('home');
  };
  $('golive').onclick = () => {
    const goal = flatMap.space ? picked?.b : mark;
    if (!goal) return;
    begin();
    if (ship.dead) return;
    if (state.mode === 'foot') {
      if (car?.on || !byShip(player.pos)) {
        state.target = goal as Target;
        say(`${goal.name} marked`, 'Go to your ship, get in and press F', 5000);
        return;
      }
      interact();
    }
    state.target = goal as Target;
    endDrive();
    Object.assign(ship, { nav: goal as Target, face: null, auto: false, spot: null, safety: true });
    say(`Flying to ${the(goal)}`, '', 2500);
  };
  addEventListener('resize', () => {
    if (!$('s-live').hidden) flatMap.draw();
  });
}
