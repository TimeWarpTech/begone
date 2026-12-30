// Life, volcanoes, northern lights, street signs and stations.
import { Lights } from '#atmosphere/live.ts';
import type { City } from '#city/city.ts';
import { ShopSigns, Signs } from '#city/signs.ts';
import type { Streets } from '#city/streets.ts';
import type { Earth, PlatformSpot, TunnelStation } from '#city/types.ts';
import type { Mesh, ShaderMaterial } from '#core/babylon.ts';
import { MeshBuilder, Vector3 } from '#core/babylon.ts';
import { tall } from '#core/units.ts';
import { player } from '#game/actors.ts';
import { keep, opts, sound } from '#game/input.ts';
import { say } from '#game/messages.ts';
import { scene } from '#game/render.ts';
import { state } from '#game/state.ts';
import { rails } from '#game/transit.ts';
import type { AnyStation, RailStation, Stop } from '#game/types.ts';
import { lonLat, must, tangent } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { city, elevation, home, streets, tunnels, within } from '#game/worlds.ts';
import { Life, SPECIES } from '#life/life.ts';
import { auroraMaterial } from '#world/shaders.ts';
import type { Volcano } from '#world/volcano.ts';
import { Volcanoes } from '#world/volcano.ts';

export let life: Life;
export let volcanoes: Volcanoes;
export let aurora: Mesh;
export let lights: Lights;
export let signs: Signs;
export let shops: ShopSigns;
export let stopSigns: Signs;

// Stations: a sign in the street, and E to go down to the platform and up again.
export const stopSpot = (s: AnyStation): Vector3 | null => {
  if (s.dir) return s.dir;
  const p = city._at(s.d);
  if (!p || !city.tiles.has(p.x * 2 ** 14 + p.y)) return null;
  const u = s.d,
    e = new Vector3(-u.z, 0, u.x).normalize(),
    n = Vector3.Cross(e, u);
  for (let k = 0; k < 500; k++) {
    const a = k * 2.4,
      w = (Math.sqrt(k) * 5) / home.R,
      d = u
        .add(e.scale(Math.cos(a) * w))
        .add(n.scale(Math.sin(a) * w))
        .normalize();
    if (
      !(home as Earth).blocked?.(d) &&
      streets.kind(d) !== 2 &&
      [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].every(
        ([a, b]) =>
          !city.inside(
            d
              .add(e.scale((a * 4) / home.R))
              .add(n.scale((b * 4) / home.R))
              .normalize(),
          ),
      )
    ) {
      s.dir = d;
      return d;
    }
  }
  s.dir = u;
  return u;
};
/** Where one gets on, found once. */
function platformOf(s: AnyStation) {
  s.at ??= tunnels.platform(s as TunnelStation);
  return must(s.at);
}
export const nearStop = () => {
  if (state.mode !== 'foot' || car?.on || state.ride || player.planet !== home || !state.playing) return null;
  const v = player.pos.subtract(home.pos),
    l = v.length(),
    d = v.scale(1 / l),
    t = tunnels.at(d, l + 0.5),
    below = !!t && !t.open && t.g - l > 3;
  let best: Stop | null = null;
  for (const s of tunnels.stations() as Iterable<AnyStation>) {
    if (Vector3.DistanceSquared(s.d, d) > (190 / home.R) ** 2) continue;
    const e = below
      ? Vector3.Distance(v, platformOf(s).d.scale(platformOf(s).r))
      : stopSpot(s)
        ? Vector3.Distance(d, must(s.dir)) * home.R
        : 1e9;
    if (e < (below ? 45 : 11) && (!best || e < best.e)) best = { s, e, below };
  }
  if (!below)
    for (const s of rails.stations() as Iterable<AnyStation>) {
      if (!s.at?.up || Vector3.DistanceSquared(s.d, d) > (190 / home.R) ** 2) continue;
      const high = l > home.ground(d).r + 2.5,
        e = high
          ? Vector3.Distance(v, must(s.at).d.scale(must(s.at).r))
          : stopSpot(s)
            ? Vector3.Distance(d, must(s.dir)) * home.R
            : 1e9;
      if (e < (high ? 45 : 11) && (!best || e < best.e)) best = { s, e, below: high };
    }
  return best;
};
export function useStop({ s, below }: Stop) {
  const at = below ? { d: s.dir ?? stopSpot(s) ?? s.d, along: must(s.at).along } : platformOf(s),
    r = below ? home.ground(at.d).r : (at as PlatformSpot).r,
    f = tangent(at.along, at.d);
  Object.assign(player, {
    up: at.d.clone(),
    pos: home.pos.add(at.d.scale(r + 0.1)).add(f.scale(below ? 1.8 : 0)),
    v: Vector3.Zero(),
    vr: 0,
    heading: f,
    face: f,
    grounded: true,
    chute: false,
  });
  say(
    s.name,
    below
      ? 'Back in the street'
      : s.out
        ? 'Wait for a train, or press E to go down'
        : 'Walk along the tracks, or press E to go up',
    3000,
  );
}

export async function initSurroundings() {
  life = new Life(scene, {
    saved: opts.seen,
    found: (name: string, n: number) => {
      opts.seen = [...life.seen];
      keep();
      say(`${name} found`, `Life found ${n} of ${SPECIES.length - 1}`, 3500);
      sound.chime();
    },
    contact: (() => {
      const met = new Set<string>();
      return (n: string) => {
        if (met.has(n)) return;
        met.add(n);
        say('First contact', `The ${n}s come over to look at you`, 6000);
      };
    })(),
  });
  volcanoes = new Volcanoes(
    scene,
    home,
    await fetch('/data/volcanoes.json')
      .then((r) => r.json())
      .catch(() => []),
    {
      load: (d: Vector3) => within(elevation.region(d), 9000),
      rumble: (k: number) => {
        sound.tone(48, 0, 2.6, 0.5 * k, 'sawtooth', 22);
        state.shakeAmt = Math.max(state.shakeAmt, 0.3 * k * k);
      },
      near: (v: Volcano) =>
        say(
          v.name,
          `${v.active ? 'Active volcano' : 'Volcano'}, ${tall(v.h)} high. ${v.last === null ? 'Nobody knows when it last erupted' : `Last known eruption: ${v.last < 0 ? `${-v.last} BC` : v.last}`}`,
          6000,
        ),
    },
  );
  aurora = MeshBuilder.CreateSphere('aurora', { diameter: 2, segments: 32 }, scene);
  const MAG = lonLat(-72.7, 80.7);
  aurora.scaling.setAll((home.R + 400e3) * 1.02);
  aurora.material = auroraMaterial(scene, home.def);
  const glow = aurora.material as ShaderMaterial;
  glow.backFaceCulling = true;
  glow.cullBackFaces = false;
  glow.setVector3('uMag', MAG);
  aurora.alphaIndex = 3;
  aurora.alwaysSelectAsActiveMesh = true;
  aurora.isPickable = false;
  aurora.setEnabled(false);
  lights = new Lights(scene, glow);
  signs = new Signs(scene, home, streets, city);
  shops = new ShopSigns(scene, home, city);
  stopSigns = new Signs(
    scene,
    home,
    {
      signs: (d: Vector3, far: number) =>
        ([...tunnels.stations(), ...rails.stations()] as AnyStation[])
          .filter(
            (s) =>
              Vector3.DistanceSquared(s.d, d) < ((far + 60) / home.R) ** 2 &&
              (!s.out || rails.platform(s as RailStation)) &&
              ((s.out && !must(s.at).up) || stopSpot(s)),
          )
          .map(
            (s) =>
              (s.sign ??= {
                dir: s.out && !must(s.at).up ? must(s.at).sign : s.dir,
                name: (s.tram ? 'Tram · ' : s.metro ? 'Metro · ' : 'Station · ') + s.name,
                along: must(s.out ? s.at : tunnels.platform(s as TunnelStation)).along,
              }),
          ) as ReturnType<Streets['signs']>,
    },
    { inside: () => false } as Pick<City, 'inside'> as City,
    '#b3261e',
    1.35,
  );
}
