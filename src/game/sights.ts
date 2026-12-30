// Places worth seeing and the coming eclipses.
import type { Vector3 } from '#core/babylon.ts';
import { clock, earthSun } from '#core/clock.ts';
import { lang } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { player } from '#game/actors.ts';
import { moveSky } from '#game/celestial.ts';
import { weather } from '#game/rig.ts';
import { state } from '#game/state.ts';
import { lights } from '#game/surroundings.ts';
import { travel } from '#game/travel.ts';
import { $, dot, field, lonLat, tangent } from '#game/util.ts';
import { places, world } from '#game/worlds.ts';
import type { Eclipse } from '#world/eclipses.ts';
import { coming } from '#world/eclipses.ts';

export let today: HTMLButtonElement;
let eclipseButton: HTMLButtonElement;

// Places worth seeing. The northern lights button goes where they really are right now, if there are any.
export const SIGHTS: ([string, number, number] | [string, null])[] = [
  ['Northern lights', null],
  ['Kīlauea volcano', -155.283, 19.408],
  ['Etna volcano', 15.012, 37.738],
  ['Stromboli volcano', 15.222, 38.797],
  ['Golden Gate Bridge', -122.4752, 37.8085],
  ['Tower Bridge', -0.0725, 51.504],
  ['Brooklyn Bridge', -73.9965, 40.7025],
  ['Pyramids', 31.133, 29.976],
  ['Eiffel Tower', 2.2977, 48.8562],
  ['Statue of Liberty', -74.0441, 40.6903],
  ['Colosseum', 12.4934, 41.8887],
  ['Taj Mahal', 78.0421, 27.1732],
  ['Sydney Opera House', 151.2146, -33.8583],
  ['Christ the Redeemer', -43.2101, -22.952],
  ['Pisa', 10.3961, 43.7236],
  ['Stonehenge', -1.8255, 51.1791],
  ['London Eye', -0.1187, 51.5043],
  ['Gateway Arch', -90.1835, 38.6243],
  ['Tokyo Tower', 139.7462, 35.6596],
  ['Millau Viaduct', 3.0265, 44.0835],
];
const POLAR: [string, number, number][] = [
  ['Tromsø', 18.95, 69.65],
  ['Fairbanks', -147.7, 64.85],
  ['Yellowknife', -114.37, 62.46],
  ['Murmansk', 33.08, 68.96],
  ['Davis, Antarctica', 77.97, -68.58],
  ['Reykjavík', -21.94, 64.15],
  ['Kiruna', 20.23, 67.86],
  ['Nuuk', -51.72, 64.18],
  ['Utqiaġvik', -156.79, 71.29],
  ['Churchill', -94.17, 58.77],
  ['Longyearbyen', 15.63, 78.22],
  ['Tiksi', 128.87, 71.64],
  ['Dikson', 80.52, 73.51],
  ['Iqaluit', -68.52, 63.75],
  ['McMurdo, Antarctica', 166.67, -77.85],
];
export function lightsNow() {
  if (!lights.on) return null;
  const s = earthSun(),
    dark = (d: Vector3) => dot(d, s as Vector3) < -0.14,
    best = POLAR.map((p) => ({ p, d: lonLat(p[1], p[2]) }))
      .filter((q) => dark(q.d))
      .map((q) => ({ p: q.p, c: lights.chance(q.d) }))
      .sort((a, b) => b.c - a.c)[0];
  if (best?.c > 4) return best.p;
  let top = 2,
    at: [string, number, number] | null = null;
  for (let y = -85; y <= 85; y++)
    for (let x = -180; x < 180; x += 2) {
      const c = lights.a[(y + 90) * 360 + ((x + 360) % 360)];
      if (c > top && dark(lonLat(x, y))) {
        top = c;
        at = [y > 0 ? 'Northern lights' : 'Southern lights', x, y];
      }
    }
  return at;
}
// The coming eclipses. Each button takes you to a good city, just before it is at its best.
export const TIME_AWAY = 3 * 864e5;
const KIND: Record<string, string> = { total: 'total', ring: 'ring of fire', part: 'partial' };
let away = false;
const chipFor = (text: string, go: () => void) => {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = go;
  return b;
};
async function toEclipse(e: Eclipse) {
  if (field('play', HTMLButtonElement).disabled) return;
  const set = () => {
    clock.t = e.from;
    clock.rate = 1;
    state.skyWait = 0;
  };
  set();
  state.seenEclipse = '';
  await travel([e.name, e.lon, e.lat]);
  set();
  moveSky(0);
  if (state.mode !== 'foot') return;
  const v = world(e.body).pos.subtract(player.pos).normalize();
  player.heading = tangent(v, player.up);
  player.face = player.heading.clone();
  player.pitch = clamp(-Math.asin(dot(v, player.up)), -1.5, 0);
}
function listEclipses() {
  if (Date.now() - state.listedAt < 36e5) return;
  state.listedAt = Date.now();
  $('eclipses').replaceChildren();
  coming(Date.now(), 365.25 * 5, places, (e: Eclipse) =>
    $('eclipses').append(
      chipFor(
        `${new Date(e.t).toLocaleDateString(lang.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} · ${e.body}, ${KIND[e.kind]} · ${e.name}`,
        () => toEclipse(e),
      ),
    ),
  ).catch((x) => {
    state.listedAt = 0;
    console.warn('Eclipses', x);
  });
}
/** The list takes the place of the sights, so that the map keeps its size. */
export function showEclipses(on: boolean) {
  $('eclipses').hidden = !on;
  eclipseButton.classList.toggle('on', on);
  eclipseButton.setAttribute('aria-expanded', String(on));
  for (const b of $('sights').children) if (b !== eclipseButton && b !== today) (b as HTMLElement).hidden = on;
  if (on) listEclipses();
}
/** Nobody knows the weather of another date, so far from today the sky is clear. */
export function skyOfDate() {
  const far = Math.abs(clock.t - Date.now()) > TIME_AWAY;
  if (far !== away) {
    away = far;
    weather.fake = far
      ? weather.read({ cloud_cover: 0, cloud_cover_low: 0, cloud_cover_mid: 0, cloud_cover_high: 0, visibility: 60000 })
      : null;
  }
}

export function initSights() {
  $('sights').replaceChildren(
    ...SIGHTS.map((s) => {
      const b = document.createElement('button');
      b.textContent = s[0];
      b.onclick = () => {
        const to = s[1] === null ? lightsNow() : s;
        if (to) travel(to);
        else {
          b.textContent = lights.on ? 'None on Earth right now' : 'No live data, try again soon';
          setTimeout(() => {
            b.textContent = s[0];
          }, 2500);
        }
      };
      return b;
    }),
  );
  today = chipFor('Back to today', () => {
    clock.t = Date.now();
    clock.rate = 1;
    state.skyWait = 0;
    today.hidden = true;
    skyOfDate();
  });
  eclipseButton = chipFor('Eclipses', () => showEclipses(!!$('eclipses').hidden));
  $('sights').prepend(eclipseButton, today);
  showEclipses(false);
  $('lucky').onclick = () => {
    const c = places.cities[Math.floor(Math.random() * places.cities.length)];
    travel([c[0], c[1], c[2]]);
  };
}
