// Where you are, in words, and the names of cities on the screen.
import type { Vector3 } from '#core/babylon.ts';
import { clock } from '#core/clock.ts';
import { put } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { fmt } from '#core/units.ts';
import { ship } from '#game/actors.ts';
import { frame } from '#game/frame.ts';
import { keep, opts } from '#game/input.ts';
import { state } from '#game/state.ts';
import type { Body, PlaceInfo, Tag, View } from '#game/types.ts';
import { $, dot, lonLat, must, write } from '#game/util.ts';
import { home, hourAt, places, streets } from '#game/worlds.ts';
import { lonLatOf } from '#world/terrain.ts';

let tags: HTMLDivElement[];

/** What the map says about a direction from the centre of the Earth. */
let placeKey = '';
let placeInfo: PlaceInfo | null = null;
let road = '';
export const placeOf = (d: Vector3) => {
  const [lon, lat] = lonLatOf(d.x, d.y, d.z),
    p = places.at(lon, lat),
    c = places.near(lon, lat, 40, 1)[0];
  return { lon, lat, continent: p.continent, town: c && c.d < 1.2 + Math.sqrt(c.pop) * 0.14 };
};
const BIG = (
  [
    ['Europe', 15, 50],
    ['Asia', 90, 45],
    ['Africa', 20, 6],
    ['North America', -100, 44],
    ['South America', -60, -14],
    ['Oceania', 134, -25],
    ['Antarctica', 60, -82],
    ['Pacific Ocean', -150, 5],
    ['Atlantic Ocean', -38, 22],
    ['Indian Ocean', 78, -20],
    ['Arctic Ocean', 0, 87],
  ] satisfies [string, number, number][]
).map(([name, lon, lat]) => ({ name, lon, lat, big: true }));
let tagged: Tag[] = [];
function tagDir(q: Tag) {
  q.dir ??= lonLat(q.lon, q.lat);
  return q.dir;
}
export function updatePlaces(here: Body, pos: Vector3, hh: number, v: View) {
  const on = here === home && hh < 6e7 && !ship.dead && !state.warp;
  if (!on) {
    write('local', '');
    tags.forEach((t) => {
      t.style.display = 'none';
    });
    return;
  }
  const d = pos.subtract(home.pos).normalize(),
    [lon, lat] = lonLatOf(d.x, d.y, d.z),
    key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  if (key !== placeKey || frame % 60 === 0) {
    placeKey = key;
    placeInfo = { ...places.at(lon, lat), city: places.near(lon, lat, 300, 1)[0] };
    if (state.playing && hh < 3000 && placeInfo.land && !opts.visited.includes(placeInfo.name)) {
      opts.visited.push(placeInfo.name);
      keep();
    }
    tagged =
      hh > 1.2e6
        ? BIG
        : places
            .near(lon, lat, clamp((hh / 1000) * 3, 60, 1500), 40)
            .sort((a, b) => b.pop - a.pop)
            .slice(0, 7);
  }
  if (frame % 15 === 0) road = (state.mode === 'foot' || ship.landed) && hh < 9000 ? streets.street(d) : '';
  const p = must(placeInfo);
  if (hh >= 3e6) write('local', '');
  else if (frame % 6 === 0)
    write(
      'local',
      [
        road,
        p.name,
        p.area,
        `${clockAt(lon)} sun time`,
        p.city && hh < 4e5 ? `${p.city.name} ${fmt(p.city.d * 1000)}` : '',
        clock.rate > 1 ? `time ×${clock.rate}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  const cam = state.camAbs.subtract(home.pos),
    cr = cam.length(),
    cu = cam.scale(1 / cr),
    lim = home.R / Math.max(cr, home.R + 1);
  tags.forEach((el, i) => {
    const q = tagged[i],
      dir = q && tagDir(q);
    if (!q || q.name === state.drawnMark || dot(dir, cu) < lim - 0.0006 + (q.big ? 0.12 : 0)) {
      el.style.display = 'none';
      return;
    }
    const at = home.pos.add(dir.scale(home.R + (q.big ? 0 : 200))).subtract(state.camAbs),
      z = dot(at, v.Fw),
      x = v.w / 2 + (dot(at, v.R) / z) * v.f,
      y = v.h / 2 - (dot(at, v.U) / z) * v.f;
    if (z <= 0 || x < 30 || x > v.w - 190 || y < 90 || y > v.h - 140) {
      el.style.display = 'none';
      return;
    }
    el.style.display = '';
    el.className = 'lab city' + (q.big ? ' big' : '');
    el.style.transform = `translate(${x + 12}px,${y - 10}px)`;
    const text = q.big ? q.name : hh < 4e5 ? `${q.name} ${fmt(at.length())}` : q.name;
    put(el, text);
  });
}
export const clockAt = (lon: number) => {
  const t = hourAt(lon),
    m = Math.floor(t * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function initPlaces() {
  tags = Array.from({ length: 12 }, () => {
    const el = document.createElement('div');
    el.className = 'lab city';
    el.style.display = 'none';
    $('labels').append(el);
    return el;
  });
}
