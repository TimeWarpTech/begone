// The hangar, the person and the extras.

import type { StandardMaterial, TransformNode } from '#core/babylon.ts';
import { Color3, HemisphericLight, Vector3 } from '#core/babylon.ts';
import { speedUnit, units } from '#core/units.ts';
import { boardDir, crystalId, player, ship } from '#game/actors.ts';
import { crystals } from '#game/crystals.ts';
import { keep, opts, sound } from '#game/input.ts';
import { scene } from '#game/render.ts';
import { bendPerson, pilot } from '#game/rig.ts';
import { astro, casters, castFrom, reentryFx, shipModel } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { life } from '#game/surroundings.ts';
import { $, FWD, field, must, rot, tangent } from '#game/util.ts';
import { callShip, getIn, RIDES } from '#game/vehicles.ts';
import { home, places } from '#game/worlds.ts';
import { SPECIES } from '#life/life.ts';
import { buildPerson } from '#life/person.ts';
import { BUILDS, HAIR_COLOURS, HAIRS, lookOf, SKINS, TALL } from '#life/personShape.ts';
import type { Look, SavedLook } from '#life/types.ts';
import { FLEET, shipOf } from '#ship/fleet.ts';
import { TYPES } from '#ship/vehicles.ts';
import { BOTH } from '#water/ocean.ts';

export let studio: HemisphericLight;

const child = (id: string, i: number) => must($(id).children[i]) as HTMLElement;
const PAINTS = [
  ['Classic', '#e4e2dc', '#e2622b', '#39414d'],
  ['Midnight', '#2a2540', '#d92f8a', '#14121f'],
  ['Sunset', '#ff8a1e', '#8e3bc4', '#3a1c4d'],
  ['Shark', '#6f8797', '#f0e8d8', '#2b3640'],
  ['Toxic', '#b7e23c', '#1c1c1c', '#2f3a18'],
  ['Hot rod', '#c0261b', '#ffc21a', '#1d1717'],
];
const SUITS = [
  ['White', '#d5d2ca', '#e2622b'],
  ['Black', '#26242c', '#d92f8a'],
  ['Orange', '#e8742a', '#f0e8d8'],
  ['Blue', '#2f6fae', '#ffc21a'],
];
const colour = (root: TransformNode, map: Record<string, string>) =>
  root.getChildMeshes().forEach((m) => {
    const c = map[m.material?.name ?? ''];
    if (c) (m.material as StandardMaterial).diffuseColor = Color3.FromHexString(c);
  });
function dress() {
  const p = PAINTS[opts.paint] ?? PAINTS[0],
    s = SUITS[opts.suit] ?? SUITS[0];
  colour(shipModel.root, { hull: p[1], wingMat: p[1], trim: p[2], hullDark: p[3] });
  colour(astro.root, { suit: s[1], suitTrim: s[2] });
}
const lightUp = () => {
  studio.includedOnlyMeshes = [...shipModel.root.getChildMeshes(), ...astro.root.getChildMeshes()];
};
/** Changes the person: the new one stands where the old one stood. */
function usePerson(o: SavedLook) {
  opts.person = lookOf({ ...opts.person, ...o });
  const old = astro.root.getChildMeshes(),
    on = astro.root.isEnabled(false),
    p = astro.root.position.clone(),
    q = astro.root.rotationQuaternion;
  for (const m of old) {
    const i = casters.indexOf(m);
    if (i >= 0) casters.splice(i, 1);
  }
  for (const l of reentryFx.lights) l.includedOnlyMeshes = l.includedOnlyMeshes.filter((m) => !old.includes(m));
  state.unseen = [];
  state.nearNow = '';
  astro.dispose();
  Object.assign(astro, buildPerson(scene, opts.person));
  for (const m of astro.root.getChildMeshes()) m.layerMask = BOTH; // seen under water too
  astro.root.position = p;
  astro.root.rotationQuaternion = q;
  astro.root.setEnabled(on);
  castFrom(astro.root);
  bendPerson();
  reentryFx.receive(astro.root.getChildMeshes());
  lightUp();
  dress();
}
/** While choosing in flight, the person stands beside the ship. */
let brought = false;
export function showPerson(on: boolean) {
  if (on) lightUp();
  if (on && state.mode === 'ship' && !brought) {
    brought = true;
    const u = ship.pos.subtract(ship.body.pos).normalize();
    player.planet = ship.body;
    player.up = u;
    player.pos =
      ship.landed && !ship.afloat
        ? ship.body.pos.add(boardDir(ship.body).scale(ship.body.ground(boardDir(ship.body)).r))
        : ship.pos.add(rot(new Vector3(-24, 0, 6), ship.q));
    player.face = tangent(rot(FWD, ship.q), u);
    astro.walk(0, 0);
    astro.root.setEnabled(true);
  } else if (!on && brought) {
    brought = false;
    if (state.mode === 'ship') astro.root.setEnabled(false);
  }
}
/** A helmet only where it is needed: people breathe free on Earth, up to the height of the highest villages. */
export const needsHelmet = () =>
  opts.person?.helmet === 'on' ||
  player.planet !== home ||
  player.pos.subtract(home.pos).length() - home.R > 5500 ||
  player.swim;
export function drawPerson() {
  const P = lookOf(opts.person);
  opts.person = P;
  const row = <T extends { name?: string; 0?: string }>(
    id: string,
    list: T[],
    k: keyof Look,
    col?: ((p: T) => string) | null,
    value: (i: number) => number | string = (i) => i,
  ) =>
    $(id).replaceChildren(
      ...list.map((p, i) => {
        const b = document.createElement('button'),
          on = P[k] === value(i);
        b.className = 'paintchip' + (on ? ' on' : '');
        b.setAttribute('aria-pressed', String(on));
        if (col) {
          const dot = document.createElement('b');
          dot.style.background = col(p);
          b.append(dot);
        }
        b.append(p.name ?? must(p[0]));
        b.onclick = () => {
          usePerson({ [k]: value(i) });
          keep();
          drawPerson();
          child(id, i).focus();
        };
        return b;
      }),
    );
  row('p-build', BUILDS, 'build');
  row('p-skin', SKINS, 'skin', (p) => p[1]);
  row('p-hair', HAIRS, 'hair');
  row('p-haircolour', HAIR_COLOURS, 'hairColour', (p) => p[1]);
  row('p-helmet', [['When needed'], ['Always']], 'helmet', null, (i) => ['auto', 'on'][i]);
  const s = field('p-tall', HTMLInputElement);
  s.min = String(TALL.min);
  s.max = String(TALL.max);
  s.value = String(P.tall);
  const text = () => {
    const inch = Math.round(+s.value / 2.54);
    $('p-tallText').textContent = units.dist === 'mi' ? `${Math.floor(inch / 12)}′ ${inch % 12}″` : `${s.value} cm`;
  };
  text();
  s.oninput = () => {
    text();
    usePerson({ tall: +s.value });
  };
  s.onchange = keep;
  $('suits').replaceChildren(
    ...SUITS.map((p, i) => {
      const b = document.createElement('button'),
        dot = document.createElement('b'),
        on = opts.suit === i;
      dot.style.background = `linear-gradient(135deg,${p[1]} 50%,${p[2]} 50%)`;
      b.className = 'paintchip' + (on ? ' on' : '');
      b.setAttribute('aria-pressed', String(on));
      b.append(dot, p[0]);
      b.onclick = () => {
        opts.suit = i;
        keep();
        dress();
        drawPerson();
        child('suits', i).focus();
      };
      return b;
    }),
  );
}
/** Changes the ship. It stands and flies where the old one did: all are equally high on their gear. */
function useShip(id: string) {
  const had = shipModel.id,
    m = shipModel.use(id);
  opts.ship = must(m.id);
  state.craftNow = shipOf(must(m.id));
  if (had === m.id) return;
  for (const q of m.root.getChildMeshes()) q.layerMask = BOTH;
  const known = new Set(casters);
  if (m.root.getChildMeshes().every((q) => !known.has(q))) castFrom(m.root);
  reentryFx.refit(m.root);
  pilot.reset();
  lightUp();
  dress();
}
const STATS: [string, 'top' | 'accel' | 'turn' | 'armour', number, number][] = [
  ['Speed', 'top', 0.8, 1.8],
  ['Power', 'accel', 0.7, 1.7],
  ['Turning', 'turn', 0.7, 1.5],
  ['Toughness', 'armour', 1.5, 0.45],
];
function drawFleet() {
  $('fleet').replaceChildren(
    ...FLEET.map((f) => {
      const b = document.createElement('button'),
        on = f.id === shipModel.id;
      b.className = 'shipcard' + (on ? ' on' : '');
      b.setAttribute('aria-pressed', String(on));
      b.textContent = f.name;
      b.onclick = () => {
        useShip(f.id);
        keep();
        sound.click();
        drawFleet();
        child('fleet', FLEET.indexOf(f)).focus();
      };
      return b;
    }),
  );
  $('shipabout').textContent = state.craftNow.about;
  $('shipstats').replaceChildren(
    ...STATS.map(([name, k, lo, hi]) => {
      const row = document.createElement('div'),
        n = document.createElement('span'),
        bar = document.createElement('i'),
        fill = document.createElement('u');
      n.textContent = name;
      fill.style.width = `${Math.round(20 + (80 * (state.craftNow[k] - lo)) / (hi - lo))}%`;
      bar.append(fill);
      row.append(n, bar);
      return row;
    }),
  );
}
export function drawHangar() {
  drawFleet();
  for (const [id, list, k] of [['paints', PAINTS, 'paint']] as const)
    $(id).replaceChildren(
      ...list.map((p, i) => {
        const b = document.createElement('button'),
          dot = document.createElement('b');
        dot.style.background = `linear-gradient(135deg,${p[1]} 50%,${p[2]} 50%)`;
        b.className = 'paintchip' + (opts[k] === i ? ' on' : '');
        b.setAttribute('aria-pressed', String(opts[k] === i));
        b.append(dot, p[0]);
        b.onclick = () => {
          opts[k] = i;
          keep();
          dress();
          for (const q of $(id).children) {
            const on = q === b;
            q.classList.toggle('on', on);
            q.setAttribute('aria-pressed', String(on));
          }
        };
        return b;
      }),
    );
}
export function drawExtras() {
  const chip = (t: string, on: boolean, c?: string, known?: boolean) => {
      const e = document.createElement('span');
      e.className = 'chip' + (on ? '' : ' no');
      e.textContent = on || known ? t : '???';
      if (c) e.style.setProperty('--c', c);
      return e;
    },
    all = SPECIES.filter((n) => n !== 'Bird');
  $('albumtitle').textContent = `Life found: ${all.filter((n) => life.seen.has(n)).length} of ${all.length}`;
  $('album').replaceChildren(
    ...all.map((n, i) => chip(n, life.seen.has(n), ['#ff8a1e', '#ffc21a', '#7dc4e8', '#e58bc0'][i % 4])),
  );
  $('crystaltitle').textContent = `Crystals: ${crystals.filter((c) => c.taken).length} of ${crystals.length}`;
  $('crystallist').replaceChildren(...crystals.map((c) => chip(c.planet.name, c.taken, '#7dffe0', true)));
  $('landtitle').textContent = `Countries visited: ${opts.visited.length} of ${places.countries.length}`;
  $('landlist').replaceChildren(...opts.visited.map((n) => chip(n, true, '#c9b8e8')));
}
export const drawRides = () =>
  $('rides').replaceChildren(
    ...RIDES.map((id, i) => {
      const T = TYPES[id];
      return [id, T, i] as const;
    }).map(([id, T, i]) => {
      const b = document.createElement('button'),
        s = document.createElement('small');
      b.className = 'ridecard';
      b.style.setProperty('--c', ['#d92f8a', '#ff8a1e', '#2980b9', '#8e3bc4'][i % 4]);
      s.textContent = `${Math.round(T.boost * speedUnit('kmh')[0])} ${speedUnit('kmh')[1]}`;
      b.append(T.name, s);
      b.onclick = () => getIn(id);
      return b;
    }),
  );

export function initWardrobe() {
  // A soft light on the ship and the person while you choose, so that colours can be seen at night too.
  studio = new HemisphericLight('studio', Vector3.Up(), scene);
  studio.intensity = 0.75;
  studio.groundColor = new Color3(0.45, 0.43, 0.42);
  studio.setEnabled(false);
  for (const c of crystals) if (opts.taken.includes(crystalId(c))) c.taken = true;
  dress();
  drawRides();
  $('callship').onclick = callShip;
}
