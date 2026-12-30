import { Streets } from './city/streets.js';
import { ShopSigns, Signs } from './city/signs.js';
import { Vehicle, TYPES } from './ship/vehicles.ts';
import { Volcanoes } from './world/volcano.js';
import { SpaceMap } from './ui/spacemap.js';
import { Flocks } from './world/flock.js';
import { lang, onSpeak, put, speak, tr } from './core/i18n.ts';
import '@fontsource/bangers/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-800.css';
import { PerfCounter,
  Engine, Scene, FreeCamera, Vector3, Vector4, Quaternion, Matrix, Color3, Color4, DirectionalLight, HemisphericLight, SpotLight,
  ShadowGenerator, DefaultRenderingPipeline, ImageProcessingConfiguration, MeshBuilder, Mesh, InstancedMesh, TransformNode, Effect,
} from './core/babylon.ts';
import { SOL, AU, C } from './world/bodies.js';
import { Cosmos, EDGE as EDGE_LY, lightYears, LY, WARP_MAX } from './space/cosmos.js';
import { Finder } from './ui/finder.js';
import { persist, proved, report, stepBack, tryOut } from './core/rescue.js';
import { KINDS, plain } from './ui/search.js';
import { HOLE_LIST } from './space/universes.js';
import { leaveMatrix } from './core/matrix.ts';
import { Planet, TilePool } from './world/planet.js';
import { Giant, Star, Hole, DeepSky } from './space/space.js';
import { Ice, Lights, Sea } from './atmosphere/live.ts';
import { Bore, digSpeed, inside as earthInside } from './world/deep.js';
import { BOTH, Ocean, SEA_CRUISE, SEA_FAST, WET, light as seaLight, pressure as seaPressure, warmth as seaWarmth, zone as seaZone } from './water/ocean.ts';
import { NearSea } from './water/nearSea.ts';
import { Dive } from './water/dive.ts';
import { Rails } from './city/rails.js';
import { FAR, live, ringTexture, shader, auroraMaterial, earthAir, setAir, setLite, wantMap } from './world/shaders.js';
import { Relief, reliefWanted } from './world/relief.js';
import { Q, World, LEVELS, use, guess, Governor } from './core/quality.ts';
import { HUD, LOOK, pages } from './core/settings.ts';
import { Stats } from './core/perf.ts';
import { asker } from './core/ask.ts';
import { mat } from './world/models.js';
import { marsWind, titanWind, TITAN_FALL } from './space/storms.js';
import { buildPerson } from './life/person.ts';
import { TALL, BUILDS, SKINS, HAIRS, HAIR_COLOURS, lookOf, paces, stepLength } from './life/personShape.ts';
import { buildFleet } from './ship/shipModels.ts';
import { FLEET, shipOf } from './ship/fleet.ts';
import { plumeHaze, PlumeQuality } from './ship/plume.ts';
import { DIM } from './ship/shipLayout.ts';
import { rng, smooth } from './core/noise.ts';
import { Sound } from './core/sound.ts';
import { Meteors } from './space/meteors.js';
import { clock, planetPos, moonOffset, fromStars, fromGame, solarHour, earthSun, turning, turnFrame, toGame } from './core/clock.ts';
import { into, outOf, rateOf } from './world/spin.js';
import { pad, thumbs, touch } from './core/touch.ts';
import { follow, glide, lead, loose, recount, shown, sunSpeed, turnSpeed, unturn } from './core/frame.ts';
import { planetAir, atmosphereVelocity, ReentrySim } from './ship/reentry.ts';
import { fastDrive, spaceLine } from './flight/drive.ts';
import { arcadeSpeeds, arcadeStep, arcadeBrake, blendSet, handover } from './flight/arcade.ts';
import { createPilot } from './flight/pilot.ts';
import { configOf } from './flight/config.ts';
import { createFlightDebug } from './flight/debug.ts';
import { ReentryFx } from './ship/reentryFx.ts';
import { toLocal, toWorld, starTurn } from './world/turned.js';
import { coming } from './world/eclipses.js';
import { daylight, free, sunFree, shadeWorlds, starRGB, setStar } from './world/shade.js';
import { starColor } from './atmosphere/air.ts';
import { bent, setStarT, tableT } from './atmosphere/skytables.ts';
import { EnvProbe } from './atmosphere/envProbe.ts';
import { dress as wear } from './world/materials.js';
import { FarLights } from './space/farlights.js';
import { NightSky, SPACE } from './space/nightsky.js';
import { Elevation, Photos, Places } from './world/earth.js';
import { Life, SPECIES } from './life/life.ts';
import { Craft } from './space/craft.js';
import { Movers } from './city/movers.js';
import { FlatMap } from './ui/map.js';
import { MiniMap } from './ui/minimap.js';
import { SpaceRadar } from './ui/minimap3d.js';
import './ui/minimap3d.css';
import { WORLD_PLACES } from './world/worldplaces.js';
import { degC, fmt, fmtV, shipDial, speedUnit, tall, units, words } from './core/units.ts';
import { City } from './city/city.js';
import { Tunnels } from './city/tunnels.js';
import { LiveTrains } from './city/liveTrains.js';
import { RIDE, Trains } from './city/trains.js';
import { Traffic } from './city/traffic.js';
import { Parked } from './city/parked.js';
import { Impostors } from './world/impostor.js';
import { Weather } from './atmosphere/weather.ts';
import { lonLatOf, tidal } from './world/terrain.js';

const $ = (id) => document.getElementById(id);
const write = (id, text) => put($(id), text);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const UP = Vector3.Up(), FWD = Vector3.Forward(), RIGHT = Vector3.Right(), dot = Vector3.Dot;
const rot = (v, q) => v.applyRotationQuaternion(q);
/** Rotation whose +Z points along `f` and whose +Y is as close to `u` as possible. */
const look = (f, u) => { const z = f.normalizeToNew(), x = Vector3.Cross(u, z).normalize(); return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z); };
const flat = (v, up) => v.subtract(up.scale(dot(v, up)));
const tangent = (v, up) => { const t = flat(v, up); return t.lengthSquared() < 1e-8 ? tangent(Math.abs(up.y) < 0.9 ? UP : RIGHT, up) : t.normalize(); };
const lonLat = (lon, lat) => { const a = lon * Math.PI / 180, b = lat * Math.PI / 180; return new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)); };

const canvas = $('c');
/** Something went wrong while loading: says so on the loading screen, where a black page would say nothing. */
const trouble = (t) => { $('splash').classList.remove('off', 'ready'); $('loadtext').textContent = t; };
const saved = JSON.parse(localStorage.getItem('begone') ?? '{}'); let refused = ''; canvas.addEventListener('webglcontextcreationerror', (e) => { refused = e.statusMessage || refused; });
/** Help below the message on the loading screen, with a button to try again. */
const helpWith = (t) => { $('loadhelp').hidden = false; $('loadhow').textContent = t; $('loadwhy').textContent = [refused, localStorage.getItem('begone.crash')].filter(Boolean).join('\n'); }; $('loadagain').onclick = () => location.reload();
const NO3D = 'If it stays like this: close and open the browser, switch on graphics acceleration in its settings (System), and update the driver of the graphics card.';
await speak(saved.lang).catch(() => {});
// After the graphics card stopped, Windows browsers often refuse 3D graphics for some time. So the game keeps asking.
const engine = await persist((n) => new Engine(canvas, false, { stencil: false, powerPreference: n % 2 ? 'default' : 'high-performance', doNotHandleContextLost: true }), (n) => {
  if (!n) { trouble('Waiting for the 3D graphics'); if (saved.trial) { stepBack(saved, 1); localStorage.setItem('begone', JSON.stringify(saved)); } } if (n === 5) { trouble('The 3D graphics did not start yet. Trying again by itself'); helpWith(NO3D); }
}).catch((e) => { trouble('The 3D graphics did not start.'); helpWith(NO3D); throw e; }); $('loadhelp').hidden = true;
// A graphics card that is too full, too busy, or a computer that slept, throws away everything that was drawn. The page then stays black for ever, so the game starts again at the same place, with less detail if it happens often.
let whereTo = () => null, wasSet = saved;
const building = () => { try { return [...new Set(Object.values(engine._compiledEffects).filter((e) => !e.isReady()).map((e) => String(e.name?.fragment ?? e.name).slice(0, 30)))].slice(0, 8); } catch { return []; } }; let busy = []; setInterval(() => { busy = building(); }, 250);
const cardName = engine.getGlInfo().renderer;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); engine.stopRenderLoop(); let past = []; try { past = JSON.parse(sessionStorage.getItem('begone.lost')) ?? []; } catch { /* first time */ } past = past.filter((t) => Date.now() - t < 6e5).concat(Date.now()); sessionStorage.setItem('begone.lost', JSON.stringify(past));
  localStorage.setItem('begone.crash', report({ when: new Date().toISOString().slice(0, 16), card: cardName, set: wasSet.quality ?? 'auto', before: wasSet.trial?.quality, busy, why: e.statusMessage }));
  try { const to = whereTo(); if (to) sessionStorage.setItem('begone.back', JSON.stringify(to)); } catch { /* it stopped while loading */ } const back = stepBack(wasSet, past.length); localStorage.setItem('begone', JSON.stringify(wasSet));
  if (past.length > 3) { trouble('The graphics card keeps stopping. Close other heavy tabs, then reload the page.'); helpWith(NO3D); return; } trouble(back ? 'That setting stopped the graphics card. Going back to the one before' : past.length > 1 ? 'The graphics card stopped. Starting again with less detail' : 'The graphics card stopped. Starting again where you were'); setTimeout(() => location.reload(), 1500);
});
const NAMES = LEVELS.map((l) => l.name), best = guess(engine); saved.quality = { fast: 'low', normal: 'auto', sharp: 'high' }[saved.quality] ?? saved.quality ?? 'auto';
if (saved.quality !== 'auto' && !NAMES.includes(saved.quality) && !(saved.quality === 'custom' && saved.gfx)) saved.quality = 'auto'; Object.assign(World, saved.world); if (World.meteors === true) World.meteors = 1;
{ const i = saved.quality === 'auto' ? Math.min(best, saved.auto ?? best) : saved.quality === 'custom' ? 1 : NAMES.indexOf(saved.quality); use(i, saved.quality === 'custom' ? saved.gfx : null); Q.street = Q.tex ? 1024 : 512; Q.sky = Q.tex > 1 ? 2048 : 1024; }
const scene = new Scene(engine);
// Thousands of tiles and forests wait in memory. Only those switched on are looked at each frame.
PerfCounter.Enabled = false; // nobody reads the library's own statistics
const awake = { data: [], length: 0 }, flocks = new Flocks(scene), lit = new Set();
{ const add = scene.addMesh, set = Mesh.prototype.setEnabled; scene.addMesh = function (m, all) { add.call(this, m, all); if (m.isEnabled(false)) lit.add(m); }; scene.onMeshRemovedObservable.add((m) => lit.delete(m)); for (const m of scene.meshes) if (m.isEnabled(false)) lit.add(m);
  for (const K of [Mesh, InstancedMesh]) K.prototype.setEnabled = function (on) { if (this.isEnabled(false) === on) return; set.call(this, on); if (!on) lit.delete(this); else if (!this.isDisposed()) lit.add(this); }; }
scene.getActiveMeshCandidates = () => { flocks.begin(); let n = 0; for (const m of lit) if (m.flock && !(import.meta.env.DEV && flocks.plain && m.count)) { if (m.count) flocks.add(m); } else awake.data[n++] = m; awake.length = n; flocks.end(awake); return awake; };
scene.clearColor = new Color4(0, 0, 0, 1); scene.skipPointerMovePicking = true; scene.autoClear = true;
const camera = new FreeCamera('cam', Vector3.Zero(), scene);
camera.rotationQuaternion = new Quaternion(); camera.minZ = 0.1; camera.maxZ = FAR; camera.fov = 1;

// These lights are for the ship, the player and scenery. Planets are lit in their own shaders.
const sunLight = new DirectionalLight('sun', new Vector3(0, -1, 0), scene), ambient = new HemisphericLight('amb', UP, scene), torch = new SpotLight('torch', Vector3.Zero(), FWD, 1.5, 6, scene);
torch.range = 90; torch.intensity = 0;
sunLight.shadowFrustumSize = 150; sunLight.shadowMinZ = 1; sunLight.shadowMaxZ = 500;
const shadows = new ShadowGenerator(Q.shadow || 1024, sunLight, true); shadows.usePoissonSampling = true; shadows.bias = 0.00025; shadows.normalBias = 0.03;

const pipe = new DefaultRenderingPipeline('pipe', true, scene, [camera]);
pipe.samples = Q.samples; pipe.bloomEnabled = Q.bloom; pipe.bloomThreshold = 0.9; pipe.bloomWeight = 0.4; pipe.bloomKernel = 72; pipe.bloomScale = 0.5;
pipe.imageProcessing.toneMappingEnabled = true; pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
pipe.imageProcessing.contrast = 1.1; pipe.imageProcessing.exposure = 1.15; pipe.imageProcessing.vignetteEnabled = true; pipe.imageProcessing.vignetteWeight = 1.2;

// ---------- load real elevation, then build both star systems ----------
const share = (buf, T) => { if (!window.crossOriginIsolated) return new T(buf); const s = new T(new SharedArrayBuffer(buf.byteLength)); s.set(new T(buf)); return s; };
const unpack = asker(new Worker(new URL('./world/demWorker.js', import.meta.url), { type: 'module' })), dem = (name, colour) => unpack({ name, colour }).then((d) => d.v, () => { throw new Error(`Missing map data: ${name}`); });
/** The loading screen: what is happening and how far along it is. */
const status = (t, k) => { $('loadtext').textContent = t; if (k !== undefined) $('loadfill').style.transform = `scaleX(${k})`; };
status('Unfolding the maps', 0.08);
let earthDem, earthColor, ringTex, placeData;
try { [placeData, earthDem, earthColor, ringTex] = await Promise.all([fetch('/data/places.json').then((r) => { if (!r.ok) throw new Error('Missing place names'); return r.json(); }), dem('earth_s'), dem('earth_color', true), ringTexture(scene)]); }
catch (e) { status(`${e.message}. Reload the page to try again.`); throw e; }
const places = new Places(placeData), store = new Map(), cityDirs = places.cities.map(([, lon, lat, pop]) => [...lonLat(lon, lat).asArray(), 2 + Math.sqrt(pop) * 0.25]);
const dems = { earth: { dem: earthDem, color: earthColor, tiles: store, cities: cityDirs } }, noDem = share(new ArrayBuffer(16), Int16Array); for (const n of ['mars', 'moon', 'mercury', 'venus']) dems[n] = { dem: noDem }; // flat until you come close (relief.js)

// Every planet is where it really is today. The game's axes turn with the world you are at, so its ground stays still and the sky moves.
const skyPos = (d) => { if (d.type === 'sun') return [0, 0, 0]; const p = planetPos(d.moonOf ?? d.name); return d.moonOf ? moonOffset(d.name).map((v, i) => v + p[i]) : p; };
for (const d of SOL) d.pos = skyPos(d);
// Good places to begin. The first one is wherever it is mid-morning right now.
const STARTS = [['Swiss Alps', 8.05, 46.83], ['Rio de Janeiro', -43.27, -22.95], ['Grand Canyon', -112.1077, 36.0612], ['New York', -74.0, 40.75], ['Mount Everest', 86.9, 27.95], ['Mount Fuji', 138.6, 35.4], ['Kilimanjaro', 37.4, -3.2], ['Giza', 31.15, 29.97], ['Sydney', 151.1, -33.8], ['Hawaii', -155.5, 19.7], ['Antarctica', -62.5, -64.8], ['Iceland', -19.0, 64.0], ['Patagonia', -72.9, -49.3], ['Tokyo', 139.6, 35.7]];
const hourAt = (lon) => solarHour(lon, earthSun());
/** The direction with the most to look at: the biggest rise or drop a few km away. */
const scenic = (p, d) => { const e = tangent(UP, d), f = Vector3.Cross(d, e), h0 = p.terrain.height(d.x, d.y, d.z); let best = e, top = -1; for (let i = 0; i < 20; i++) { const a = i * Math.PI / 10, v = e.scale(Math.cos(a)).add(f.scale(Math.sin(a))); let s = 0; for (const m of [700, 2000, 5000, 10000]) { const q = d.add(v.scale(m / p.R)).normalize(); s = Math.max(s, Math.abs(p.terrain.height(q.x, q.y, q.z) - h0) / (m + 2500)); } if (s > top) { top = s; best = v; } } return best; };
let origin = [...STARTS].sort((a, b) => Math.abs(hourAt(a[1]) - 10) - Math.abs(hourAt(b[1]) - 10))[0];
// After the graphics card stopped, the game goes on where you were, or where you were travelling to, without the menu.
let goOn = false, going = null;
try { const b = JSON.parse(sessionStorage.getItem('begone.back')); sessionStorage.removeItem('begone.back'); if (b && isFinite(b[1]) && isFinite(b[2])) { origin = b; goOn = b[3] === true; } } catch { /* a fresh start then */ }
const sky = new DeepSky(scene), pool = new TilePool();
// ?star=<kelvin> gives the Sun another temperature, to see red and blue light.
{ const T = +new URLSearchParams(location.search).get('star'), sun = SOL.find((d) => d.type === 'sun'); if (T) sun.T = Math.min(40000, Math.max(2300, T)); setStarT(sun.T); setStar(starColor(sun.T)); }
const make = (d) => (d.type === 'rock' ? new Planet(scene, d, pool, dems[d.dem]) : d.type === 'giant' ? new Giant(scene, d, ringTex) : d.type === 'sun' ? new Star(scene, d) : new Hole(scene, d, sky));
// The second list is what is near you between the stars: one star or one black hole, whichever is closest.
const systems = [SOL.map(make), [{ name: 'Star', type: 'sun', R: 7e8, gravity: 274, pos: [0, 0, 0], facts: '' }, { name: 'Black hole', type: 'hole', R: 1.2e10, gravity: 1, pos: [0, 0, 0], facts: '' }].map(make)], [nearStar, nearHole] = systems[1];
let sysId = 0, bodies = systems[0];
const byName = (n) => bodies.find((b) => b.name === n);
systems[1].forEach((b) => b.setActive(false));
const home = byName('Earth'), elevation = new Elevation(pool, store), photos = new Photos(scene); home.elevation = elevation; const START = lonLat(origin[1], origin[2]);
home.materials.forEach((m) => photos.layers.forEach((l, i) => m.setTexture('uS' + i, l.t)));
const photoMats = [...home.materials], city = new City(scene, home, pool, elevation); home.materials.push(...city.materials); city.photo = (x, y) => photos.pixels(x, y); const streets = city.streets = new Streets(scene, photoMats), tunnels = new Tunnels(scene, home, city, elevation, photoMats);
const sea = new Sea(home, photoMats), seaIce = sea.ice = new Ice(scene, photoMats);
// The sea near the camera, on the real coast (nearSea.js). ?flatsea leaves it out.
const nearSea = new NearSea(scene, home, sea, [home.materials, photoMats]); nearSea.off = new URLSearchParams(location.search).has('flatsea'); sea.near = nearSea; { const flat = home.ground.bind(home); home.ground = (d) => { const g = flat(d); return g.liquid ? sea.ground(g, d) : g; }; } // boats, swimmers and ships ride the waves
/** Where something at radius `r` would stand: the ground, or the roof under it. */
const standOn = (P, d, r, walks) => { const g = P.ground(d); if (P !== home) return g; if (walks) { const t = tunnels.at(d, r); if (t && (t.open || r < g.r - 1)) return { r: t.r, n: t.n, liquid: false, roof: true, tunnel: t }; } const top = city.roof(d, r); if (top > g.r) return { r: top, n: d.clone(), liquid: false, roof: true }; if (!g.liquid && streets.kind(d) === 2) g.liquid = true; return g; };
/** Buildings push things out of their walls, but not something driving underneath them. */
const walls = (local, r, lo, hi, w) => { const d = local.normalizeToNew(), t = tunnels.at(d, r); return t && (t.g - r > 0.4 || !t.seg.road.open) && r < t.g + 0.5 ? null : city.push(d, lo, hi, w); };
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
status(`Flying to ${origin[0]}`, 0.35); elevation.ahead(START); await within(elevation.spot(START, 2600), 9000);
let settled = false; within(Promise.all([city.around(START), tunnels.around(START)]).catch(() => 0), 7000).then(() => { settled = true; }); // goes on while the ground takes shape
systems[0].forEach((b) => b.setActive(true));

// ---------- ship, player, crystals ----------
const shipModel = buildFleet(scene, saved.ship), astro = buildPerson(scene, saved.person);
shipModel.root.rotationQuaternion = new Quaternion(); astro.root.rotationQuaternion = new Quaternion();
const casters = [], castFrom = (root) => { for (const m of root.getChildMeshes()) if (!['flame', 'jet', 'noz'].includes(m.name)) { casters.push(m); m.receiveShadows = !['canopy', 'visor'].includes(m.name); } }; castFrom(shipModel.root); castFrom(astro.root);
/** What the ship in use is like: how it flies, where the pilot sits (fleet.js). */
let craftNow = shipOf(shipModel.id);
const probe = new EnvProbe(scene), worn = new WeakSet(); // the sky seen in hulls, glass, the visor and paint
// Entry into air: the bow shock, plasma, glowing hull and trail (reentry.js). Only looks: heat and damage stay with hullPhysics.
const reentry = new ReentrySim(), reentryFx = new ReentryFx(scene, camera, { sim: reentry, shipRoot: shipModel.root, hullRoot: shipModel.model.root, quality: { field: 48 } }), airs = new Map();
reentryFx.receive(astro.root.getChildMeshes()); if (reentryFx.haze) camera.detachPostProcess(reentryFx.haze);
const airOf = (def) => { if (!airs.has(def.name)) airs.set(def.name, def.type === 'sun' || def.type === 'hole' ? null : planetAir(def)); return airs.get(def.name); };
const newEntry = () => { reentry.reset(); reentryFx.reset(); };
/** The air flow round the ship. Under water, under ground and in warp there is none. */
function entry(dt, focus) {
  const b = ship.body, rel = ship.pos.subtract(b.pos), h = rel.length() - radiusOf(b, rel.normalizeToNew()), away = sysId || warp || ship.drive || ship.rock > 0 || ship.deep > 0, cfg = away ? null : airOf(b.def);
  // With the engines on high up, ship.vel is not counted from the turning ground (frame.js): taken off, or turning alone would look like speed.
  const v = !ship.coast && ship.ref && !ship.ref.still ? ship.vel.subtract(turnSpeed(ship.ref, ship.pos).scaleInPlace(loose(ship.ref, Vector3.Distance(ship.pos, ship.ref.pos)))) : ship.vel;
  const wind = cfg ? atmosphereVelocity(cfg, rel.normalizeToNew().asArray(), h, { localWind: b === home ? weather.blow(h).asArray() : airMoves(b, rel.asArray(), h) }) : [0, 0, 0];
  reentry.step(playing ? dt : 0, { cfg, h, velocity: cfg ? v.asArray() : [0, 0, 0], wind, q: ship.q });
  reentryFx.update(playing ? dt : 0, { shipRender: shipModel.root.position, shipRel: rel, q: ship.q, visible: !ship.dead && !warp && !(ship.rock > 0 || ship.deep > 0) });
  pipe.imageProcessing.imageProcessingConfiguration._exposure = 1.15 * opts.look.bright * reentryFx.exposure + 1e-6; // written past the setter: that one makes the library check every material again, 25 ms for each small step. It must never be exactly 1, or the step is left out
}
// The exhaust bends the picture behind it. That pass has to come after the film effects, and only runs while the engines burn.
const haze = plumeHaze(scene, camera); camera.detachPostProcess(haze); let hazy = false, heated = false;
// The hot air of an entry first, the plume haze last.
const showHaze = (on, hot = heated) => { if (heated) camera.detachPostProcess(reentryFx.haze); if (hazy) camera.detachPostProcess(haze); heated = hot; hazy = on; if (hot) camera.attachPostProcess(reentryFx.haze); if (on) camera.attachPostProcess(haze); };
const restack = () => { if (hazy || heated) showHaze(hazy); }; // after the film effects changed
const rockLight = (b) => { const c = Color3.FromHexString(b.def.rock ?? '#8a8a8a'); return [c.r * 0.5, c.g * 0.5, c.b * 0.5]; };
const hues = new Map(), hueOf = (def) => { const T = def.T ?? 5772; if (!hues.has(T)) hues.set(T, starColor(T)); return hues.get(T); };


const GEMS = ['Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Ceres', 'Europa', 'Titan', 'Enceladus', 'Triton', 'Pluto'];
const crystals = [0].flatMap((s) => systems[s].filter((b) => b.landable && GEMS.includes(b.name)).sort((a, b) => GEMS.indexOf(a.name) - GEMS.indexOf(b.name)).map((p, i) => {
  const r = rng(400 + s * 50 + i), side = tangent(new Vector3(0.4, 1, 0.3), p.sun);
  const near = p.name === 'Earth' ? START : p.sun.scale(0.72).add(side.scale(0.69)).normalize();
  const dir = p.name === 'Earth' ? p.findSpot(near, 3000 / p.R, r, 4) : p.findSpot(near, 0.02, r);
  const node = new TransformNode('crystal', scene); node.rotationQuaternion = look(tangent(FWD, dir), dir);
  const gem = MeshBuilder.CreatePolyhedron('gem', { type: 1, size: 0.6 }, scene); gem.parent = node; gem.scaling.y = 1.6; gem.material = mat(scene, 'gem', '#000000', { emit: '#7dffe0' });
  const beam = MeshBuilder.CreateCylinder('beam', { height: 1, diameterTop: 1, diameterBottom: 0.3, tessellation: 12, cap: Mesh.NO_CAP }, scene);
  beam.parent = node; beam.material = mat(scene, 'beam', '#000000', { emit: '#4fe8cc', alpha: 0.25 });
  return { crystal: true, name: 'Crystal', sys: s, planet: p, dir, node, gem, beam, r: p.ground(dir).r, get pos() { return p.pos.add(toWorld(p, this.dir).scale(this.r)); }, taken: false };
}));

for (const b of [...systems[1], ...systems[0].filter((q) => q.def.type === 'sun' || q.def.type === 'hole')]) b.still = true; // these do not turn
shadeWorlds(systems[0]);
const crystalId = (c) => `${c.sys}:${c.planet.name}`;
const GEAR = DIM.gear, KEEL = 2.1; // height of the ship's origin over the ground on its wheels, and over water on its belly
const restOn = (g) => (g.liquid ? KEEL : GEAR);
/** A place in the ship's own frame: x to the right, y up, z to the nose. */
const shipLocal = (p) => rot(p.subtract(ship.pos), Quaternion.Inverse(ship.q));
const fromShip = (x, y, z) => ship.pos.add(rot(new Vector3(x, y, z), ship.q));
const underHull = (l) => Math.abs(l.x) < 9 && l.z > -15 && l.z < 19; // close enough to board
const underBelly = (l) => Math.abs(l.x) < 3 && l.z > -13 && l.z < 14 || Math.abs(l.x) < 10 && l.z > -11 && l.z < 1; // fuselage or wing overhead
/** Inside the airframe or the engine bells, where a camera has no business. */
const inHull = (l) => underBelly(l) && l.y > -2.2 && l.y < 2.8 || Math.abs(l.x) < 2.8 && l.z > -16.6 && l.z <= -13 && l.y > -1.6 && l.y < 2.6;
/** Can someone standing here get in? Anywhere under the ship, or at the foot of the ramp. */
const byShip = (pos) => { const l = shipLocal(pos); return l.y < 3 && l.y > -9 && (underHull(l) || Math.hypot(l.x - DIM.board[0], l.z - DIM.board[2]) < 6); };
/** The place at the foot of the ramp, and the way towards the ship from a place beside it. */
const boardDir = (P) => fromShip(DIM.board[0], 0, DIM.board[2]).subtract(P.pos).normalize();
const facing = (pos, up) => tangent(ship.pos.subtract(pos), up);
const chute = MeshBuilder.CreateSphere('chute', { diameter: 6, segments: 10, slice: 0.4, sideOrientation: Mesh.DOUBLESIDE }, scene); chute.scaling.y = 0.75; chute.material = mat(scene, 'chute', '#ff8a1e'); chute.material.backFaceCulling = false; chute.setEnabled(false);
const spot = home.findSpot(START, 150 / home.R, rng(12), 3), shipG = home.ground(spot);
const ship = {
  pos: home.pos.add(spot.scale(shipG.r + GEAR)), vel: Vector3.Zero(), q: look(tangent(scenic(home, spot), shipG.n), shipG.n),
  throttle: 0, sx: 0, sy: 0, wx: 0, wy: 0, wz: 0, landed: true, auto: false, nav: null, face: null, boost: 0, alt: 0, h: 0, body: home, hull: 1, temp: 288, safety: true, dead: null, turbo: false, turboK: 0, drive: null, driveK: 0, homing: false, shield: 0,
};
const player = { pos: Vector3.Zero(), v: Vector3.Zero(), vr: 0, heading: rot(FWD, ship.q), pitch: 0.06, grounded: true, fuel: 1, face: rot(FWD, ship.q), step: 0, planet: home, jet: false, swim: false };
{ const d = boardDir(home); player.pos = home.pos.add(d.scale(home.ground(d).r)); player.up = d; player.heading = facing(player.pos, d); player.face = player.heading.clone(); }
let target = byName('Moon');
// The ship flies by forces (src/flight). The old direct steering is left for warp, the autopilot, digging, diving and between the stars; the option Flying: Arcade (or ?arcade) keeps it everywhere.
const pilot = createPilot(ship), flightDebug = createFlightDebug(), onlyArcade = new URLSearchParams(location.search).has('arcade'), arcade = () => onlyArcade || opts.flight !== 'sim'; ship.phys = false; ship.off = false;
const bore = new Bore(scene), ocean = new Ocean(scene, home, sea), DRYEYE = camera.layerMask;
// Diving near the coast shows the reef (dive.js). ?noreef keeps the plain sea floor.
ocean.near = nearSea; const diving = new Dive(engine, home, ocean, nearSea); diving.off = new URLSearchParams(location.search).has('noreef');

// Speed streaks and, near Saturn's rings, drifting ice.
const motesMesh = (name, n, color, alpha, size) => { const m = MeshBuilder.CreateIcoSphere(name, { radius: 0.5, subdivisions: 1 }, scene), buf = new Float32Array(n * 16); m.material = mat(scene, name, alpha < 1 ? '#000000' : color, alpha < 1 ? { emit: color, alpha } : { spec: 0.3 }); m.alwaysSelectAsActiveMesh = true; m.thinInstanceSetBuffer('matrix', buf, 16, false); const r = rng(n); return { m, buf, size, pts: Array.from({ length: n }, () => [r(), r(), r(), r()]) }; };
const weather = new Weather(scene, home, { thunder: (m) => sound.thunder(m), noise: (r, w) => sound.weather(r, w), floor: (p) => { if (mode !== 'foot') return null; const v = p.subtract(home.pos), l = v.length(), u = v.scale(1 / l), g = home.ground(u); return Math.abs(g.r - l) < 5 && !city.inside(u, g.r + 0.3) ? home.pos.add(u.scale(g.r + 0.03)) : null; } });
const dust = motesMesh('dust', 240, '#c6dcff', 0.5, 260), ice = motesMesh('ice', 900, '#d9d2c4', 1, 900); for (const m of [...shipModel.root.getChildMeshes(), dust.m]) m.layerMask = BOTH;

Effect.ShadersStore.tunnelVertexShader = `precision highp float; attribute vec3 position; uniform mat4 world, viewProjection; varying vec3 vP; void main(){ vP = position; gl_Position = viewProjection * world * vec4(position,1.); gl_Position.z = 0.; }`;
Effect.ShadersStore.tunnelFragmentShader = `#extension GL_EXT_frag_depth : enable
precision highp float; varying vec3 vP; uniform vec3 uFwd; uniform float uTime, uK;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); } float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){ vec3 d = normalize(vP), x = normalize(cross(vec3(.01,1.,.02), uFwd)), y = cross(uFwd, x); float a = atan(dot(d,y), dot(d,x)), c = acos(clamp(dot(d,uFwd),-1.,1.)); float z = 1. / (c + .02);
  float s = n(vec2(cos(a) * 9. + 20., sin(a) * 9. + z * .5 - uTime * 6.)) * n(vec2(cos(a) * 30. + 50., sin(a) * 30. + z * .2 - uTime * 11.));
  vec3 col = mix(vec3(1.4,.35,.08), vec3(.35,.6,1.8), uK) * pow(s, 1.6) * 5. * smoothstep(.0, .5, c); col += vec3(.9,.95,1.) * exp(-c * mix(60., 1.2, uK * uK * uK)) * uK * uK * 6.; gl_FragColor = vec4(col, 1.); gl_FragDepthEXT = .16; }`;
const tunnel = MeshBuilder.CreateSphere('tunnel', { diameter: 50, segments: 12 }, scene); tunnel.material = shader(scene, 'tunnel', ['uK']); tunnel.alwaysSelectAsActiveMesh = true; tunnel.setEnabled(false);
let warp = 0;
const streaks = MeshBuilder.CreateSphere('streaks', { diameter: 60, segments: 16 }, scene); streaks.material = shader(scene, 'streaks', ['uDir', 'uAmt'], [], { blend: 'add' }); streaks.alwaysSelectAsActiveMesh = true; streaks.alphaIndex = 0; streaks.setEnabled(false);
const shieldMesh = MeshBuilder.CreateSphere('shield', { diameter: 1, segments: 24 }, scene); shieldMesh.material = shader(scene, 'shield', ['uAmt'], [], { blend: 'add' }); shieldMesh.material.backFaceCulling = true; shieldMesh.scaling.set(32, 18, 42); shieldMesh.position.set(0, 0.5, 2); shieldMesh.parent = shipModel.root; shieldMesh.layerMask = BOTH; shieldMesh.setEnabled(false);

// ---------- input ----------
const keys = new Set(), pressed = new Set();
const opts = { vol: 0.5, sens: 1, invert: false, quality: 'auto', pace: 'manual', set: 1e6, fps: false, flight: 'arcade', ship: 'atlas', paint: 0, suit: 0, seen: [], taken: [], visited: [], ...saved, look: { ...LOOK, ...saved.look }, hud: { ...HUD, stats: saved.fps ? 1 : 0, ...saved.hud } }; Object.assign(units, opts.units);
let lastShift = -1e9, mx = 0, my = 0, playing = false, mode = 'foot', cockpit = false;
addEventListener('keydown', (e) => { if (!playing || e.metaKey || e.ctrlKey) return; if (['Space', 'Tab'].includes(e.code) || e.code.startsWith('Arrow')) e.preventDefault(); const by = paceKey(e); if (by) { if (!e.repeat) { paceHeld.code = e.code; pace(by); } return; } if (!e.repeat) { pressed.add(e.code); if (e.code.startsWith('Shift')) { ship.turbo = performance.now() - lastShift < 380; } } keys.add(e.code); });
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === paceHeld.code) pace(0); if (e.code.startsWith('Shift')) { ship.turbo = false; lastShift = performance.now(); } if (e.key === 'Meta') keys.clear(); }); addEventListener('blur', () => { keys.clear(); pace(0); });
// The speed in space that you set yourself: + and -, the wheel, or the two buttons. A tap goes to the next round number, holding runs on faster and faster.
const paceHeld = { by: 0, t: 0, code: '' }, SLOWEST = 100, twoDigits = (v) => +v.toPrecision(2), bySelf = () => opts.pace === 'manual' && mode === 'ship' && ship.own && !ship.coast && (!ship.phys || !!sysId) && !ship.landed && !ship.dead && !ship.deep && !(ship.rock > 0);
const paceKey = (e) => (!bySelf() ? 0 : e.key === '+' || e.code === 'NumpadAdd' ? 1 : e.key === '-' || e.code === 'NumpadSubtract' || e.code === 'Minus' ? -1 : e.code === 'Equal' ? 1 : 0); // these two signs are on other keys in every country
const setPace = (v) => { opts.set = clamp(v, SLOWEST, WARP_MAX); clearTimeout(paceHeld.save); paceHeld.save = setTimeout(keep, 800); };
function pace(by) {
  if (!by) { if (paceHeld.by && paceHeld.t > 0.35) setPace(twoDigits(opts.set)); paceHeld.by = 0; paceHeld.code = ''; return; } paceHeld.by = by; paceHeld.t = 0;
  const e = 10 ** Math.floor(Math.log10(opts.set) + 1e-9), l = [0.1, 0.2, 0.5, 1, 2, 5, 10].map((q) => +(q * e).toPrecision(1)); setPace(by > 0 ? l.find((q) => q > opts.set * 1.001) : l.findLast((q) => q < opts.set * 0.999)); sound.click();
}
const paceRun = (dt) => { if (!paceHeld.by) return; if (!bySelf()) { pace(0); return; } paceHeld.t += dt; if (paceHeld.t > 0.35) setPace(opts.set * 10 ** (paceHeld.by * dt * clamp((paceHeld.t - 0.35) * 2, 0.6, 5))); };
addEventListener('wheel', (e) => { if (playing && bySelf() && !e.ctrlKey) setPace(opts.set * 10 ** (-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) / 700)); }, { passive: true });
for (const [id, by] of [['slower', -1], ['faster', 1]]) { const b = $(id); b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* it is already gone */ } pace(by); }); for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, () => pace(0)); }
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) { mx += clamp(e.movementX, -200, 200) * opts.sens; my += clamp(e.movementY, -200, 200) * opts.sens * (opts.invert ? -1 : 1); } });
const lock = () => { if (touch.on) { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {}); navigator.wakeLock?.request('screen').catch(() => {}); return; } try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* arrow keys still steer */ } };
const key = (...c) => (c.some((k) => keys.has(k)) ? 1 : touch.on ? Math.max(...c.map((k) => pad[k] ?? 0)) : 0), sound = new Sound();
// With the mouse captured, a click gets you in or out of a parked ship.
touch.start(canvas, $('hud'), (x, y) => { mx += x * opts.sens; my += y * opts.sens * (opts.invert ? -1 : 1); }); touch.flip = () => opts.invert;
$('nav').addEventListener('pointerdown', (e) => { const row = e.target.closest('#nav > div'); if (touch.on && row) { e.preventDefault(); pickSpot([...$('nav').children].indexOf(row)); } }); $('navkeys').addEventListener('pointerdown', (e) => { const c = e.target.dataset?.code; if (c) { e.preventDefault(); $('hud').classList.remove('list'); pressed.add(c); } });
canvas.addEventListener('click', () => { if (!playing || touch.on) return; const held = document.pointerLockElement === canvas; if (!held) lock(); if (mode === 'ship' ? ship.landed : held) pressed.add('KeyE'); });
$('prompt').addEventListener('click', () => { if (playing && !touch.on && (mode === 'foot' || ship.landed || $('prompt').en?.includes('E to'))) pressed.add('KeyE'); });
let msgT; function say(t, sub = '', ms = 5000) { sub = thumbs(words(sub)); $('msg').innerHTML = ''; $('msg').append(t); if (sub) { const p = document.createElement('p'); p.textContent = sub; $('msg').append(p); } $('msg').style.opacity = 1; $('msg').classList.remove('stamp'); void $('msg').offsetWidth; $('msg').classList.add('stamp'); clearTimeout(msgT); msgT = setTimeout(() => { $('msg').style.opacity = 0; }, ms); }

const fmtP = (p) => (p > 1e11 && p < 1e13 ? `${(p / 1e11).toFixed(1)} million bar` : p > 1e11 ? `${(p / 1e5).toExponential(1).replace(/e\+(\d+)/, (_, n) => ' × 10^' + n)} bar` : p > 5e4 ? `${(p / 1e5).toFixed(p > 1e6 ? 0 : 2)} bar` : p > 1 ? `${p >= 100 ? (p / 100).toFixed(1) + ' mbar' : p.toFixed(1) + ' Pa'}` : 'Vacuum');
/** The world whose neighbourhood you are in. A moon only counts close by; further out its planet is what matters. */
const nearest = (pos) => { let best = null, bd = Infinity; for (const b of bodies) { const d = Vector3.Distance(b.pos, pos) - b.R; if (d < bd && !(b.def.moonOf && d > b.R * 30)) { bd = d; best = b; } } return best; };
const the = (b) => (/^Black hole/.test(b.name) ? `the b${b.name.slice(1)}` : ['Moon', 'Sun', 'Space Station', 'Webb telescope', 'Milky Way'].includes(b.name) || / Galaxy$/.test(b.name) ? `the ${b.name}` : /^Galaxy/.test(b.name) ? 'the galaxy' : b.name);
const NO_STAR = { name: 'Star', pos: new Vector3(0, 1e27, 0), R: 1, gravity: 0, still: true, def: { type: 'sun', lum: 1e-9 } }, star = () => bodies.find((b) => b.def.type === 'sun') ?? NO_STAR;

// ---------- consequences ----------
const DEATHS = {
  impact: (b, v) => ['Crashed into ' + the(b), `You hit the ground at ${fmtV(v)}. At that speed the ship is destroyed instantly.`],
  burn: (b) => ['Burned up over ' + the(b), 'Air could not move out of the way fast enough. It was squeezed into plasma hotter than the hull could take. Real capsules survive by slowing down high up, where the air is thin.'],
  wall: (b, v) => ['Crashed into a building', `You hit the wall at ${fmtV(v)}. Turn safety on with X to bounce off instead.`],
  star: (b) => [`Vaporised by the ${b.name === 'Sun' ? 'Sun' : 'star'}`, 'Sunlight alone heated the hull past melting point, long before you reached the surface. The Parker Solar Probe, the closest ever, stays 6 million km away.'],
  melt: () => ['Lost inside the Earth', `${degC(earthInside(ship.rock).T)} and ${fmtP(earthInside(ship.rock).P)}. Nothing people can build lasts here. In Russia the deepest drill hole stopped at 12.3 km, because at 180 °C the rock turned soft like plastic.`],
  sea: () => ['Crushed by the sea', `The water pressed with ${fmtP(seaPressure(ship.deep))}. Navy submarines give way somewhere below 500 m. Only a few vessels ever reached the deepest place, 10,935 m down.`],
  crush: (b) => ['Crushed inside ' + b.name, `The pressure passed 100 times Earth’s. The ${b.name === 'Jupiter' ? 'real Galileo probe lasted 58 minutes here before it was lost' : 'gas only gets denser below, and there is never a surface to land on'}.`],
  hole: () => ['Gone', 'Nothing comes back from inside a black hole, not even light. What is really in there nobody knows. Close to a small one the tides tear you apart first. The largest ones you cross without feeling it.'],
  venus: () => ['Failed on Venus', 'Heat of 460 °C soaked through the hull. The toughest real lander, Venera 13, lasted about two hours.'],
  meteor: () => ['Hit by an asteroid', 'Space rocks close in at hundreds of metres per second or more. One this size carries far more energy than the hull can absorb.'],
  ring: (b) => [`Shredded in the rings of ${b.name}`, 'The rings are countless pieces of ice, from dust to house-sized. At this speed even a pebble hits like a bomb.'],
};
let shakeAmt = 0;
const HULL_MAX = 2600; // kelvin, about what the best heat-shield ceramics survive
function destroy(kind, body, v) {
  if (ship.dead) return; const [t, why] = DEATHS[kind](body, v);
  ship.dead = { body, kind, t: 0 }; endDrive(); ship.nav = null; ship.auto = false; ship.vel.setAll(0); ship.throttle = 0; sound.boom(); shakeAmt = 1; shipModel.root.setEnabled(false);
  $('deathTitle').textContent = t; $('deathWhy').textContent = words(why); $('flash').style.opacity = 1; setTimeout(() => { $('flash').style.opacity = 0; $('death').hidden = false; }, 260);
}
function placeNear(b, mult = 3) {
  useAxes(b);
  const side = tangent(new Vector3(0.3, 1, 0.2), b.sun), c = crystals.find((q) => q.planet === b && !q.taken), dir = c ? c.dir.add(tangent(UP, c.dir).scale(45 / b.R)).normalize() : b.sun.scale(0.8).add(side.scale(0.6)).normalize();
  ship.pos = b.pos.add(dir.scale(b.R * mult)); ship.ref = undefined; ship.vel.setAll(0); ship.q = look(dir.scale(-1), tangent(UP, dir)); camQ = ship.q.clone(); blend = 1;
  Object.assign(ship, { landed: false, auto: false, nav: null, face: null, homing: true, drive: null, throttle: 0, boost: 0, hull: 1, temp: 280, sx: 0, sy: 0, body: b });
}
function respawn() { const b = ship.dead.body; ship.dead = null; newEntry(); $('death').hidden = true; shipModel.root.setEnabled(true); if (sysId) { deepTo(deep.guest); return; } placeNear(b, b.def.type === 'sun' ? 14 : b.def.type === 'hole' ? 14 : 3); }

// ---------- between the stars ----------
// Out here the ship stays at zero, and the nearest star or black hole moves around it. So nothing shakes, however far you go. The axes are those of the stars.
const OUT_LY = 0.02, BACK_LY = 0.012, AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], deep = { guest: null, body: nearStar, near: null, from: [0, 0, 0], facing: false, lens: 0, list: null, listAt: 0 };
let finder = null; const cosmos = new Cosmos(scene, (p) => (sysId ? new Vector3((p[0] - deep.guest.p[0]) * LY, (p[1] - deep.guest.p[1]) * LY, (p[2] - deep.guest.p[2]) * LY).addInPlace(deep.body.pos) : new Vector3(...fromStars(p)).scaleInPlace(LY))); cosmos.load().then(() => finder?.forget()).catch((e) => console.warn('Galaxies', e));
/** Where the ship is among the stars, in light years from the Sun. */
const deepAt = () => { if (!sysId) return [0, 0, 0]; const b = deep.body.pos, g = deep.guest.p; return [g[0] + (ship.pos.x - b.x) / LY, g[1] + (ship.pos.y - b.y) / LY, g[2] + (ship.pos.z - b.z) / LY]; };
/** From where to look at something out there: its place, and how far from it the ship stops. A galaxy is seen from above at an angle, a star from where the hull stays cool. */
function viewOf(t, from) {
  const l = from.length(), d = l > 0 ? from.scale(1 / l) : FWD.clone(); if (t.kind === 'hole') return d.add(new Vector3(0, 0.22, 0)).normalize().scale(t.R * 15); if (!t.galaxy) return d.scale(Math.max(t.R * 5, 9.8e9 * Math.sqrt(t.def.lum)));
  const n = new Vector3(...(sysId ? t.galaxy.n : fromStars(t.galaxy.n))).normalize(), k = dot(d, n), side = d.subtract(n.scale(k)); return (side.length() > 0.05 ? side.normalize() : tangent(UP, n)).scale(0.82).add(n.scale(k < 0 ? -0.57 : 0.57)).normalize().scale(t.R * 2);
}
/** Makes this star or black hole the one next to you. */
function host(t) {
  const old = deep.guest, was = deep.body.pos, b = t.kind === 'hole' ? nearHole : nearStar; b.pos = old ? new Vector3(was.x + (t.p[0] - old.p[0]) * LY, was.y + (t.p[1] - old.p[1]) * LY, was.z + (t.p[2] - old.p[2]) * LY) : t.pos;
  const M = t.kind === 'hole' ? 0 : Math.min(25, Math.max(0.08, t.def.lum ** 0.286)), def = { name: t.name, type: t.def.type, R: t.R, gravity: t.gravity || 1.327e20 * M / t.R ** 2, lum: t.def.lum, tint: t.def.tint, facts: t.facts };
  deep.guest = t; deep.body = b; b.become(def); b.of = t; systems[1].forEach((q) => q.setActive(q === b)); bodies = [b]; if (mode === 'ship') { ship.body = b; ship.ref = undefined; } if (deep.lens) { deep.lens = 0; sky.set(1); }
}
function leaveSun() {
  const { way, spin } = turnBy(turning.axes, AXES), p = way(ship.pos), off = way(camAbs.subtract(ship.pos)); systems[0].forEach((b) => b.setActive(false)); sysId = 1; deep.guest = null; deep.body = nearStar; const sun = cosmos.thing('sun', 0); deep.guest = sun; nearStar.pos = p.scale(-1); host(sun); nearStar.pos = p.scale(-1);
  ship.pos = Vector3.Zero(); camAbs = off; ship.vel = way(ship.vel); ship.q = spin(ship.q); camQ = spin(camQ); ship.ref = undefined; blend = 1; if (ship.nav && !ship.nav.cosmic) ship.nav = null; if (!target?.cosmic) target = sun; deep.near = null; deep.from = [0, 0, 0]; deep.list = null; dropCar(); sky.set(1);
  if (!deep.told) { deep.told = true; say('Leaving the solar system', 'Everything you see from here on is a real star or galaxy at its real distance. Point at one and press Q to see what it is', 8000); }
}
function comeHome() {
  cosmos.enter(null);
  const { way, spin } = turnBy(AXES, turning.axes), off = way(camAbs.subtract(ship.pos)), p = deep.guest.kind === 'sun' ? way(ship.pos.subtract(deep.body.pos)) : new Vector3(AU, 0, 0); systems[1].forEach((b) => b.setActive(false)); sysId = 0; bodies = systems[0]; bodies.forEach((b) => b.setActive(true)); sky.set(0); deep.lens = 0;
  ship.pos = p; camAbs = p.add(off); ship.vel = way(ship.vel); ship.q = spin(ship.q); camQ = spin(camQ); ship.ref = undefined; ship.skyT = clock.t; ship.body = nearest(ship.pos); if (target?.kind === 'sun') target = star(); if (ship.nav?.kind === 'sun') ship.nav = target;
}
function moveDeep() {
  camAbs = camAbs.subtract(ship.pos); deep.body.pos = deep.body.pos.subtract(ship.pos); ship.pos = Vector3.Zero(); if (warp || ship.dead) return; const at = deepAt();
  if (!deep.near || frame % 8 === 0) { deep.near = cosmos.near = cosmos.nearest(at); if (deep.near.thing !== deep.guest) host(deep.near.thing); }
  if (deep.body.pos.length() < 0.05 * LY) deep.from = at; if (deep.guest.kind === 'sun' && deep.body.pos.length() < BACK_LY * LY) comeHome(); else if (Math.hypot(...at) > EDGE_LY) wakeUp();
}
/** How much space there is to speed up in. Near something it is the way to it. In between it grows with the way you came, and shrinks at the next galaxy. */
function deepRoom(h, fwd, up) {
  const n = deep.near; deep.facing = ship.nav ? ship.nav === deep.guest : dot(fwd, up) < -0.9995; if (deep.facing || !n || h < 0.05 * LY) return h;
  const at = deepAt(), g = n.galaxy, far = (p) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]); return Math.max(h, 0.28 * LY * Math.min(far(deep.from), Math.max(far(g.p), g.R / LY * 0.3)));
}
const deepPlace = (h) => (h < 0.05 * LY ? ship.body.name : deep.near && deep.near.inside < 1.1 ? deep.near.galaxy.name : 'Between the galaxies');
/** A place among the stars of a galaxy, from its middle, in metres. The game's axes are those of the stars here. */
function among(g) { const n = new Vector3(...g.n).normalize(), side = tangent(Math.abs(n.y) < 0.9 ? UP : RIGHT, n); return side.scale(g.R * 0.42 * LY).add(n.scale(g.R * (g.t === 0 ? 0.1 : 0.009) * LY)); }
/** Puts the ship in front of a star, a black hole or a galaxy. `inside`: among the stars of the galaxy, half way out in its disc and a little above it, with its middle ahead. */
function deepTo(t, inside = false) {
  if (t.kind === 'sun') { comeHome(); placeNear(star(), 14); return; } const v = inside ? among(t.galaxy) : viewOf(t, ship.pos.subtract(t.pos)), dest = [t.p[0] + v.x / LY, t.p[1] + v.y / LY, t.p[2] + v.z / LY], n = t.galaxy ? cosmos.nearest(dest) : { thing: t }; host(n.thing);
  ship.pos = Vector3.Zero(); deep.body.pos = t.galaxy ? new Vector3(...n.thing.p.map((q, i) => (q - dest[i]) * LY)) : v.scale(-1); deep.near = null; deep.from = dest; deep.list = null; const d = v.scale(-1 / v.length()); ship.q = look(d, Math.abs(d.y) > 0.98 ? RIGHT : UP); camQ = ship.q.clone(); camAbs = Vector3.Zero(); blend = 1; ship.vel.setAll(0);
  Object.assign(ship, { ref: undefined, landed: false, auto: false, nav: null, face: null, homing: false, drive: null, throttle: 0, boost: 0, hull: 1, temp: 280, sx: 0, sy: 0 });
}
/** The names of what you see: tells what is in the middle of the view and marks it, so that you can fly there. */
function lookAtIt() {
  const f = rot(FWD, camera.rotationQuaternion), v = sysId ? [f.x, f.y, f.z] : ((q) => [q[0], q[2], q[1]])(outOf(turning.axes, [f.x, f.y, f.z])), near = bodies.filter((b) => !sysId && b !== ship.body && dot(b.pos.subtract(camAbs).normalize(), f) > 0.999).sort((a, b) => b.R / Vector3.Distance(b.pos, camAbs) - a.R / Vector3.Distance(a.pos, camAbs))[0], t = near ?? (cosmos.ready ? cosmos.pick(v, deepAt(), !!sysId) : null);
  sound.click(); if (!t) { say('Nothing here with a name', 'Point the middle of the screen at a star or a galaxy', 2500); return; } target = t; if (ship.nav) ship.nav = null; say(t.name, t.facts, 8000); updateNav();
}
/** Draws the stars and galaxies. Close to a black hole they are painted into one picture first, which its gravity can bend. Returns how bright the painted sky is. */
function drawDeep(ctx, dim) {
  const h = deep.guest?.kind === 'hole' && sysId ? deep.body.pos.subtract(ship.pos).length() / deep.guest.R : 1e9; if (deep.lens && h > 4000) { deep.lens = 0; sky.set(1); } if (deep.lens === 1 && !sky.wait) deep.lens = 2;
  const band = cosmos.update(sysId ? deepAt() : [0, 0, 0], camera.position, ctx.stars.transpose(), dim, !!sysId, deep.lens === 2); if (sysId && !deep.lens && h < 3000 && cosmos.near) { deep.lens = 1; sky.set(1, cosmos.drawn, band); } nearStar.fade = sysId ? 1 - smooth(0.03, 0.06, deep.body.pos.length() / LY) : 1; return deep.lens === 1 ? 0 : band;
}
let dreaming = false;
/** The far edge. Nobody gets here by accident. */
function wakeUp() {
  if (dreaming) return; dreaming = true; endDrive(); ship.vel.setAll(0); ship.nav = null; ship.throttle = 0; warp = 1e-9; sound.boom();
  leaveMatrix(['You flew 46.5 billion light years.', 'Light from here never had the time to reach home.', 'So nobody ever wrote what comes next.', 'There is no sky here. There is only the program.', 'Wake up.'], () => { warp = 0; dreaming = false; travel(origin); });
}

function hullPhysics(dt, body, h, v) {
  const wet = ship.deep > 0, rock = ship.rock > 0 && earthInside(ship.rock), a = rock ? { P: rock.P, T: rock.T, rho: 0 } : wet ? { P: seaPressure(ship.deep), T: seaWarmth(ship.deep, ocean.top(ship.pos.subtract(body.pos).normalize())), rho: 0 } : body.air(h), s = star(), ds = Vector3.Distance(ship.pos, s.pos), solar = 278 * (s.def.lum ?? 1) ** 0.25 * Math.sqrt(AU / Math.max(ds, s.R));
  const q = 1.83e-4 * v ** 3 * Math.sqrt(a.rho), stag = Math.pow(q / 4.8e-8, 0.25), base = a.P > 200 ? a.T : body.def.surfaceT && h < 1e5 ? (dot(ship.pos.subtract(body.pos).normalize(), body.sun) > 0 ? body.def.surfaceT[1] : body.def.surfaceT[0]) : solar;
  const goal = Math.max(base, solar > 700 ? solar : 0, stag); ship.temp += (goal - ship.temp) * ease(goal > ship.temp ? 0.7 : 0.35, dt); ship.airNow = a; ship.outside = base; ship.glow = smooth(900, 2800, Math.max(ship.temp * 0.96, stag > 900 ? stag : 0)); ship.stag = stag;
  // With safety on, a shield switches itself on near a star and lets the ship go right inside.
  const inStar = body.def.type === 'sun', shielded = ship.safety && (solar > 900 || inStar && h < 0 || rock && rock.T > 420); ship.shield += ((shielded ? 1 : 0) - ship.shield) * ease(3, dt);
  if (shielded) { ship.temp = Math.min(ship.temp, 1150); ship.glow = 0; ship.warn = null; ship.hull = clamp(ship.hull + 0.05 * dt, 0, 1); return; }
  let harm = 0, why = null;
  if (ship.temp > HULL_MAX && !(ship.phys && ship.safety && solar < 1500)) { harm = 0.06 + (ship.temp - HULL_MAX) / 2600; why = solar > 1500 ? 'star' : 'burn'; }
  if (rock && !ship.safety && rock.T > 420) { harm = 0.12; why = 'melt'; } else if (a.P > 1.0e7 && !inStar && !((wet || rock) && ship.safety)) { const k = 0.06 + (a.P / 1e7 - 1) * 0.5; if (k > harm) { harm = k; why = rock ? 'melt' : wet ? 'sea' : 'crush'; } }
  if (!why && !rock && a.T > 600 && a.P > 1e6) { harm = 0.008; why = 'venus'; }
  ship.warn = why; ship.hull = clamp(ship.hull + (harm ? -harm * craftNow.armour * (arcade() ? 0.5 : 1) : 0.05) * dt, 0, 1); if (harm) shakeAmt = Math.max(shakeAmt, harm > 0.02 ? 0.25 : 0);
  if (ship.hull <= 0) destroy(why, body.def.type === 'sun' || why !== 'star' ? body : s, v);
}

// ---------- ship ----------
const FLOOR = { rock: 0, giant: 3500, sun: 3e6, hole: 0 };
/** Fastest speed at which the hull stays within its heat limit in air of this density. */
const heatLimit = (body, h) => {
  const top = (body.def.atmo?.top ?? 0) * 1000; if (!top) return Infinity;
  // Above the air, slow down in time to enter it at a survivable speed.
  const at = (z) => Math.cbrt(9e5 / (1.83e-4 * Math.sqrt(Math.max(1e-60, body.air(z).rho)))); return h > top ? (dot(ship.vel, ship.pos.subtract(body.pos)) > 0 ? at(h) : Math.min(at(h), at(top) + (h - top) * (ship.drive ? 5 : ship.turboK > 0.3 && h > body.R * 0.5 ? 2 : 0.7))) : at(h);
};
function goalOf(b) {
  if (b.cosmic) return b.pos.add(viewOf(b, ship.pos.subtract(b.pos)));
  const from = ship.pos.subtract(b.pos).normalize();
  if (b.def.type === 'sun') return b.pos.add(from.scale(b.R * 14));
  if (b.body) return b.pos.add(toWorld(b.body, b.dir).scale(1500));
  if (b.mark) return home.pos.add(toWorld(home, b.dir).scale(home.R * 1.4));
  if (b.craft) return b.pos.add(from.scale(b.R * 1.5 + 25));
  if (b.def.type === 'hole') return b.pos.add(from.add(new Vector3(0, 0.22, 0)).normalize().scale(b.R * 15));
  const c = crystals.find((q) => q.planet === b && !q.taken), side = tangent(new Vector3(0.2, 1, 0.3), b.sun);
  const dir = c ? toWorld(b, c.dir.add(tangent(UP, c.dir).scale(45 / b.R)).normalize()) : b.sun.scale(0.8).add(side.scale(0.6)).normalize();
  return b.pos.add(dir.scale(b.R * (b.def.ring ? 4.2 : 2.6)));
}
// ---------- warp drive ----------
const CHARGE = 1.3;
const flashNow = (o) => { $('flash').style.opacity = o; setTimeout(() => { $('flash').style.opacity = 0; }, 90); };
function endDrive(why) { if (!ship.drive) return; const lit = ship.drive.t > CHARGE; ship.drive = null; if (lit) { flashNow(0.45); sound.warpDown(); } if (why) say(why, '', 2500); }
function toggleDrive() {
  if (ship.drive) { ship.nav = null; ship.throttle = 0; endDrive('Warp off'); return; }
  const b = ship.body, need = Math.max((b.def.atmo?.top ?? 0) * 1200, b.landable ? b.R * 0.02 : 0);
  if (ship.landed || ship.h < need) { say('Too low for warp', `Climb above ${fmt(need || 1000)} first`, 2800); return; }
  // Pointing roughly at the chosen destination locks onto it.
  const to = target.pos.subtract(ship.pos).normalize(); if (!ship.nav && dot(to, rot(FWD, ship.q)) > 0.93) ship.nav = target;
  ship.auto = false; ship.face = null; ship.drive = { t: 0 }; sound.warpUp(); say(ship.nav ? `Warp to ${the(ship.nav)}` : 'Warp', '', 1600);
}
/** The brake: a dead stop at once, whatever the ship was doing. */
function brake() {
  if (ship.landed || ship.dead || warp) return; const moving = ship.vel.length() > 5 || ship.nav || ship.drive || ship.auto;
  const rolls = arcade() && !(ship.drive?.t > CHARGE) ? arcadeBrake(ship.vel.length(), Math.min(engine.getDeltaTime() / 1000, 0.1), craftNow) : 0;
  endDrive(); ship.carry = false; if (rolls) ship.vel.normalize().scaleInPlace(rolls); else ship.vel.setAll(0); Object.assign(ship, { throttle: 0, boost: 0, turbo: false, turboK: 0, nav: null, face: null, auto: false, sx: 0, sy: 0, wx: 0, wy: 0, wz: 0 });
  if (moving && !rolls) { sound.thud(); shakeAmt = Math.max(shakeAmt, 0.35); say('Full stop', '', 1200); }
}
// ---------- real gravity ----------
const radiusOf = (b, d) => (b.radius ? b.radius(d) : b.R); // some worlds are flat
const pullOf = (b, d, r) => (b.pull ? b.pull(d, r) : b.gravity * (b.R / r) ** 2);
function engines(on) { if (!sysId && !!ship.coast === on) recount(ship, on); ship.coast = !on; ship.throttle = 0; ship.boost = 0; say(on ? 'Engines on' : 'Engines off', on ? 'The engines hold you up again' : 'Gravity has you now. Fast enough sideways, you stay in orbit', 3500); sound.click(); }
/** Every engine off: gravity and air have the ship. */
function enginesOff(off) { ship.off = off; const f = pilot.flight; if (f) { f.controller.throttle = 0; f.controller.guide = null; } pilot.cancelLanding(); pilot.memo.hover = false; pilot.memo.assist = !off; say(off ? 'Engines off' : 'Engines on', off ? 'Gravity has you now. Fast enough sideways, you stay in orbit' : 'Press U to hover again', 3500); sound.click(); }
/** Nothing but gravity and air. The game's axes turn with this world, so the turning itself has to be counted too. */
function freeFall(dt, body, up, r, limit) {
  const v = ship.vel, near = r < body.R * 30 && body.def.type !== 'sun', a = up.scale(!sysId && !ship.ref && body === star() ? 0 : -pullOf(body, up, r)); if (body.J2) a.addInPlace(body.pullAside(up, r)); if (sysId && !near && body !== star()) { const s = star(), d = ship.pos.subtract(s.pos), l = d.length(); a.addInPlace(d.scale(-pullOf(s, d, l) / l)); }
  if (near && !sysId && body.def.name === turning.def.name) { const DAY = body.turns ??= rateOf(body.def), p = ship.pos.subtract(body.pos); a.addInPlace(new Vector3(2 * DAY * v.z + DAY * DAY * p.x, 0, -2 * DAY * v.x + DAY * DAY * p.z)); }
  if (ship.rock > 0) { ship.vel = v.add(up.scale(-earthInside(ship.rock).g * dt)); return; } // falling through the hole
  if (ship.deep > 0) { const sp = v.length(); a.scaleInPlace(-0.3); if (sp > 0.05) a.addInPlace(v.scale(-Math.min(0.5 / dt, 0.05 * sp))); ship.vel = v.add(a.scale(dt)); return; } // a sealed ship is lighter than water, so it floats up
  const rho = body.air(ship.h).rho, sp = v.length(); if (rho > 1e-9 && sp > 0.1) a.addInPlace(v.scale(-Math.min(0.5 / dt, 3.6e-4 * rho * sp))); ship.vel = v.add(a.scale(dt));
  const down = -dot(ship.vel, up); if (ship.safety && body.landable && (down > 5 && ship.alt < down * down / 110 + down * 1.5 || sp > limit * 1.02)) engines(true);
}
/** Takes the ship over from the invented drives. Speed above what the air and the engines could give is part of the drive, and ends with it. */
function toForces(body, h) {
  if (ship.coast !== true && !sysId && ship.vel.length() > 0.01) recount(ship, false); ship.coast = true;
  if (ship.phys) return; ship.phys = true; ship.wx = ship.wy = ship.wz = 0; ship.own = false;
  if (ship.landed) { pilot.reset(); return; }
  const v = ship.vel.length(), most = handover(h, heatLimit(body, h)); if (h > spaceLine(body)) ship.vel.setAll(0); else if (v > most) ship.vel.scaleInPlace(most / v);
  const down = -dot(ship.vel, ship.pos.subtract(body.pos).normalize()); if (ship.alt < 300 && down > 10) ship.vel.addInPlace(ship.pos.subtract(body.pos).normalize().scale(down - 10));
  pilot.reset(); pilot.memo.keep = clamp(ship.throttle, 0, 1); // the power stays as it was
}
function fromForces() { if (!ship.phys) return; ship.phys = false; ship.restAlt = undefined; if (!sysId) recount(ship, true); ship.coast = false; ship.off = false; pilot.cancelLanding(); ship.throttle = clamp(ship.throttle, 0, 1); ship.carry = !arcade() && ship.throttle === 0; }
const forcesGround = (body) => (p) => { const l = Math.hypot(...p), g = standOn(body, new Vector3(p[0] / l, p[1] / l, p[2] / l), l + 1); return { r: g.r, n: [g.n.x, g.n.y, g.n.z], liquid: !!g.liquid }; };
const forcesAir = { wind: (p, h) => airMoves(ship.body, p, h) };
/** The methane rain of Titan falls around the camera, under the open sky below the clouds (some 20 km up). */
function methaneRain(dt, b, focus, on) {
  const q = b.name === 'Titan' && on ? camAbs.subtract(b.pos) : null, h = q ? q.length() - b.R : 1e9, k = q && h < 20000 && !(ship.rock > 0) ? b.rain ?? 0 : 0, up = k ? q.normalizeToNew() : UP; if (!k && !weather.beads.m.isEnabled()) return;
  weather.methane(dt, k, camAbs, focus, up, k ? new Vector3(...(airMoves(b, q.asArray(), h) ?? [0, 0, 0])) : Vector3.Zero(), TITAN_FALL); if (k) sound.weather(k * 0.35, titanWind(k) / 25);
}
/** The wind near the ground: live on the Earth, by the dust in the air on Mars (from the west, with gusts). Null: only the high winds of the planet. */
function airMoves(b, p, h) {
  if (b === home) return weather.live ? weather.blow(h).asArray() : null; if (b.name !== 'Mars' && b.name !== 'Titan' || !b.dust && b.rain === undefined) return null;
  const l = Math.hypot(p[0], p[2]) || 1, v = (b.name === 'Titan' ? titanWind(b.rain) : marsWind(b.dust)) * (1 + 0.3 * Math.sin(time * 0.8) * Math.sin(time * 0.37 + 2)); return [-p[2] / l * v, 0, p[0] / l * v];
}
/** Flight by forces: engines, wings, lift thrusters and landing gear. */
function fly6(dt, active, body, up, r, g) {
  toForces(body, ship.h);
  if (ship.landed) {
    // Parked, nothing is simulated. It stays on the ground while the ground takes its final shape.
    ship.afloat = !!g.liquid; const rest = ship.restAlt ?? restOn(g); if (Math.abs(ship.alt - rest) > 0.6) ship.pos = body.pos.add(up.scale(g.r + rest));
    if (g.liquid && body === home) ship.pos = body.pos.add(up.scale(sea.lift({ r: g.r, n: up }, up).r + restOn(g))); // afloat: up and down with the waves
  }
  if (ship.off && active && (key('Space') || key('KeyW'))) { ship.off = false; pilot.memo.assist = true; }
  const step = pilot.step(dt, {
    body, turns: !sysId && body.def.name === turning.def.name, rate: body.turns ??= body.def.type === 'sun' || body.def.type === 'hole' ? 0 : rateOf(body.def), free: ship.ref === null && body === star(),
    pull: (u, d) => pullOf(body, new Vector3(u[0], u[1], u[2]), d), centre: body.pos, agl: ship.alt - GEAR, ground: body.landable ? forcesGround(body) : null, environment: forcesAir, config: configOf(craftNow),
    active, key, pressed, stick: ship, safety: ship.safety && !ship.off,
  });
  const f = step.flight ?? pilot.flight;
  ship.throttle = f && !step.parked ? f.controller.throttle : 0; ship.boost += ((active && key('ShiftLeft', 'ShiftRight') && ship.throttle > 0.05 ? 1 : 0) - ship.boost) * ease(2.5, dt); ship.turboK += ((active && ship.turbo && ship.boost > 0.3 ? 1 : 0) - ship.turboK) * ease(3, dt); ship.face = null; ship.homing = false;
  if (step.parked) return;
  if (ship.landed) ship.restAlt = undefined;
  for (const e of step.events) {
    const hard = e.type === 'crash';
    if (hard && !ship.safety) { destroy('impact', body, e.speed); return; }
    if (hard || e.speed > 2.5) { sound.thud(); shakeAmt = Math.max(shakeAmt, clamp(e.speed / 25, 0.15, 0.6)); }
    if (hard) level(body, true);
  }
  let d = ship.pos.subtract(body.pos), at = d.length(); const u = d.scale(1 / at);
  // With safety on it never stays on its back.
  if (ship.safety && body.landable && f.onGround && ship.vel.length() < 2 && dot(rot(UP, ship.q), u) < 0.5) level(body, true);
  if (body === home && at - home.R < 3000 + Math.max(0, ship.alt)) {
    // Walls stop the ship. With safety off, hitting one at speed destroys it.
    const p = ship.alt < 1500 ? city.push(u, at - GEAR + 2.5, at + 3, 9) : null; if (p) { const w = p.normalizeToNew(), into = -dot(ship.vel, w); if (!ship.safety && into > 35) { destroy('wall', body, ship.vel.length()); return; } ship.pos.addInPlace(p); if (into > 0) { ship.vel.addInPlace(w.scale(into)); if (into > 12) { shakeAmt = Math.max(shakeAmt, 0.4); sound.thud(); } } }
  }
  if (body.def.type === 'hole') { const k = at / body.R; if (k < 4) ship.vel.addInPlace(u.scale(-body.R * 0.5 * smooth(4, 1, k) * dt * 1.9)); if (k < 1.03) { warp = 0.001; sound.boom(); } }
  ship.afloat = !!f.wet;
  if (step.landed) {
    const under = standOn(body, u, at - GEAR + 1); ship.restAlt = at - under.r; ship.onBed = false; sound.thud();
    if (!visited.has(body)) { visited.add(body); say(`Welcome to ${the(body)}`, body.facts, 7000); }
  }
}
/** Stands the ship level on its gear (with safety on, after a knock that would have left it on its side). */
function level(body, still) {
  const u = ship.pos.subtract(body.pos).normalize(), under = standOn(body, u, Vector3.Distance(ship.pos, body.pos) - GEAR + 1.5);
  ship.pos = body.pos.add(u.scale(Math.max(under.r + restOn(under), Vector3.Distance(ship.pos, body.pos)))); ship.q = look(tangent(rot(FWD, ship.q), under.n), under.n); if (still) ship.vel.setAll(0); const landing = pilot.landing; pilot.reset(); if (landing) pilot.land(); // a knock does not call off the landing

}
function updateShip(dt, active) {
  if (ship.dead) return;
  const body = nearest(ship.pos), rel = ship.pos.subtract(body.pos), r = Math.max(1, rel.length()), up = rel.scale(1 / r), type = body.def.type;
  if (body !== ship.body) ship.body = body; if (ship.landed) ship.ref = body; else follow(ship, body);
  const top = body === home && r < home.R + (ship.dig ? 9000 : 500) && !ship.landed ? home.ground(up) : null; ship.deep = top && r < top.r && (top.liquid && (!ship.phys || top.r - r > 1.2) || ship.deep > 0 && ocean.depth(up) > 3) ? top.r - r : ship.landed && ship.onBed && body === home ? Math.max(0.01, home.ground(up).r - r) : 0;
  // Under the ground: only with the digger on, and only here on Earth.
  const crust = top && (ship.dig || ship.rock > 0) ? (top.liquid ? ocean.floor(up).r : top.r) : 0, was = ship.rock > 0; ship.rock = r < crust ? crust - r : 0; if (ship.rock) ship.deep = 0; if (was !== ship.rock > 0 && Math.abs(r - (crust || home.R)) < 2e4) bored(was, top);
  const rock = ship.rock > 0, wet = ship.deep > 0, g = wet ? ocean.floor(up) : rock ? { r: crust, n: up } : standOn(body, up, r - GEAR + 1); ship.alt = rock ? ship.rock : r - g.r; ship.h = r - radiusOf(body, up);
  const thr = active ? key('KeyW') - key('KeyS') : 0, lift = active ? key('Space') - key('KeyC') : 0;
  if (active) {
    ship.sx = clamp(ship.sx + mx * 0.0022, -1, 1); ship.sy = clamp(ship.sy + my * 0.0022, -1, 1);
    const ax = key('ArrowRight') - key('ArrowLeft'), ay = key('ArrowDown') - key('ArrowUp');
    if (ax) ship.sx += (ax - ship.sx) * ease(4, dt); if (ay) ship.sy += (-ay - ship.sy) * ease(4, dt);
  }
  const back = Math.exp(-dt * 1.3); ship.sx *= back; ship.sy *= back;
  hullPhysics(dt, body, ship.h, ship.vel.length()); if (ship.dead) return;

  // The invented drives keep their own motion. Everything else goes by forces.
  // Coming into the air faster than the forces may take over, the invented drive slows down first.
  const brisk = !arcade() && !ship.phys && !ship.landed && !ship.off && !sysId && !rock && !wet && ship.h <= spaceLine(body) ? handover(ship.h, heatLimit(body, ship.h)) : Infinity, slowing = ship.vel.length() > brisk;
  const low = ship.alt < GEAR + 3, scripted = arcade() || slowing || sysId || warp || ship.drive || ship.nav || ship.face || ship.auto || rock || wet || fastDrive({ body, h: ship.h, alt: ship.alt, boost: false, off: ship.off }) || ship.dig && body === home && ship.alt < 100 || low && g.liquid && active && key('KeyC') > 0;
  if (!scripted) { fly6(dt, active, body, up, r, g); return; }
  if (ship.phys) { fromForces(); }

  ship.held = false;
  if (ship.landed) {
    ship.heldTold = false; ship.afloat = !!g.liquid; if (Math.abs(ship.alt - restOn(g)) > 0.05) ship.pos = body.pos.add(up.scale(g.r + restOn(g)));
    ship.coast = false; ship.vel.setAll(0); ship.throttle = 0; ship.boost = 0; ship.wx = ship.wy = ship.wz = 0;
    if (lift < 0 && ship.dig && body === home && !g.liquid) { ship.landed = false; ship.vel = up.scale(-6); ship.pos.addInPlace(up.scale(-GEAR - 0.5)); return; } // start digging straight down
    if (lift < 0 && g.liquid) { ship.landed = false; ship.vel = up.scale(-4); return; } // sink through the surface
    if (thr > 0 || lift > 0 || ship.nav) { ship.landed = ship.onBed = false; ship.vel = up.scale(9); ship.throttle = thr > 0 ? 0.25 : 0; } else return;
  }
  ship.onBed = false;
  if (ship.auto && (thr || lift > 0)) ship.auto = false;
  if (thr < 0 && ship.drive) { ship.throttle = 0; endDrive('Warp off'); }
  if (ship.drive) { const t = ship.drive.t; ship.drive.t += dt; if (t < CHARGE && ship.drive.t >= CHARGE) { flashNow(0.8); shakeAmt = 0.6; } }
  const lit = ship.drive && ship.drive.t >= CHARGE, ramp = lit ? smooth(0, 1.6, ship.drive.t - CHARGE) : 0;
  if (ship.nav && !ship.drive && (thr < 0 || Math.abs(ship.sx) + Math.abs(ship.sy) > 0.5)) { ship.nav = null; say('Autopilot off', '', 1500); }
  if (thr || ship.nav || Math.abs(ship.sx) + Math.abs(ship.sy) > 0.15) ship.face = null;
  ship.throttle = clamp(ship.throttle + thr * dt * 0.75, -0.2, 1); if (!thr && Math.abs(ship.throttle) < 0.04) ship.throttle = 0;
  const wantBoost = ship.nav || (active && key('ShiftLeft', 'ShiftRight') && ship.throttle > 0.05) ? 1 : 0; ship.boost += (wantBoost - ship.boost) * ease(2.5, dt);
  const wantTurbo = ship.turbo && key('ShiftLeft', 'ShiftRight') && active && ship.throttle > 0.05 ? 1 : 0; ship.turboK += (wantTurbo - ship.turboK) * ease(3, dt);

  const fwd = rot(FWD, ship.q); let room = Math.max(FLOOR[type], type === 'rock' ? ship.alt : type === 'hole' ? Math.max(ship.h, body.R * 0.2) : Math.abs(ship.h)); const off = !ship.safety && !wet && !rock;
  // Speed grows with distance from the nearest body. With safety off it no longer drops near the ground.
  if (sysId) room = deepRoom(room, fwd, up); const top0 = sysId ? WARP_MAX : Infinity;
  const quick = arcade() && !wet && !rock && !sysId, limit = rock ? 260000 : wet ? SEA_FAST : off ? Infinity : heatLimit(body, ship.h) * (1 + 0.1 * ship.turboK), A = quick ? arcadeSpeeds({ room, limit, turbo: ship.turboK, craft: craftNow, off }) : null;
  const cruise = A ? A.cruise : rock ? digSpeed(ship.rock) : wet ? SEA_CRUISE : sysId ? Math.min(top0 / 40, room * 0.25) : Math.max(55, room * 0.45, off ? 1500 : 0), fast = A ? A.fast + room * 9 * ramp : rock ? digSpeed(ship.rock, true) : wet ? SEA_FAST : sysId ? Math.min(top0, room * (1.1 * (1 + ship.turboK) + 2.2 * ramp)) : Math.max(130, room * 1.1, off ? 9000 : 0) * (1 + 3 * ship.turboK) + room * 9 * ramp;
  // In open space it keeps the speed you set, wherever it is. In the air and near the ground it stays automatic, and so does the autopilot, which has to arrive.
  const own = opts.pace === 'manual' && !ship.nav && !wet && !rock && (sysId || ship.h > spaceLine(body) * 0.8) ? Math.min(sysId ? WARP_MAX : OUT_LY * LY * 4, opts.set * (1 + (2 * ship.boost + 7 * ship.turboK) * craftNow.top) * (lit ? 100 : 1)) : 0; ship.own = own > 0;
  let aim = fwd.scale(ship.throttle * Math.min(limit, sysId && own ? own : blendSet(cruise + (fast - cruise) * ship.boost, own, ship.h, body))).add((ship.alt < body.R * 0.3 ? up : rot(UP, ship.q)).scale(lift * (own ? Math.min(own * 0.5, limit * 0.5) : clamp(18 + room * 0.15, 18, limit * 0.5))));
  if (ship.auto && !arcade() && body.landable && ship.alt - GEAR < 60 && !(ship.dig && body === home)) { ship.auto = false; ship.spot = null; ship.homing = false; toForces(body, ship.h); pilot.land(); return; }
  if (ship.auto) {
    // Straight down, wherever you are. Only after an autopilot trip does it drift to the crystal.
    ship.throttle = 0; let down = 2.5 + ship.alt * 0.8, side = null; const c = ship.homing && !ship.spot && crystals.find((q) => q.planet === body && !q.taken);
    // Once the ground around a marked place has loaded, choose a landing spot clear of buildings.
    if (ship.spot && body === home && ship.alt < 260 && !ship.spotOk) { ship.spotOk = true; ship.spot = openSpot(ship.spot, tangent(fwd, ship.spot))?.d ?? ship.spot; }
    // Between broken ice it comes down on the closest plate that is big enough.
    if (!ship.spot && !ship.homing && body === home && ship.alt < 150 && sea.icy > 0.02) ship.spot = plateNear(up);
    const spot = ship.spot && body === home ? ship.spot : c && c.dir.add(tangent(UP, c.dir).scale(45 / body.R)).normalize();
    if (spot) { const to = flat(body.pos.add(spot.scale(c ? c.r : r)).subtract(ship.pos), up), l = to.length(); if (l > (ship.spot ? 1.5 : 6) && l < body.R * 0.4) { side = to.scale(Math.min(limit * 0.7, l * 0.7, 40 + ship.alt * 1.5) / l); if (ship.alt < l * 0.6 + 60) down = Math.max(-20, (ship.alt - 80) * 0.5); } }
    aim = up.scale(-Math.min(limit, down)); if (side) aim.addInPlace(side);
  }
  const overland = ship.nav?.mark && body === home && ship.h < home.R;
  if (overland) {
    // To a place on Earth: climb, follow the curve of the ground, then come down on it.
    if (ship.drive) endDrive(); const l = Math.acos(clamp(dot(up, mark.dir), -1, 1)) * home.R, way = tangent(mark.dir.subtract(up), up), high = clamp(l * 0.4, 700, 380e3), climb = clamp((high - ship.alt) * 0.7, -Math.min(limit * 0.6, 60 + ship.alt * 0.5), 60 + ship.alt * 1.5 + l * 0.05);
    const go = Math.min(limit * 0.8, 40 + l * 0.45, ship.alt < 250 ? 60 + ship.alt : Infinity) * clamp(ship.alt / (high * 0.7), 0.15, 1); aim = way.scale(go).add(up.scale(climb)); ship.throttle = clamp(go / 3000, 0.3, 1);
    ship.q = Quaternion.Slerp(ship.q, look(way.scale(go + 20).add(up.scale(clamp(climb, -go * 0.5, go * 0.6))), up), ease(2, dt)); ship.wx = ship.wy = 0;
    if (l < 500) { ship.nav = null; ship.face = null; ship.auto = true; ship.spot = mark.dir.clone(); ship.spotOk = false; say(mark.name, 'Coming in to land', 3000); }
  } else if (ship.nav) {
    const goal = goalOf(ship.nav), to = goal.subtract(ship.pos), dg = to.length(); let dir = to.scale(1 / dg);
    // Steer around anything in the way.
    for (const [o, pad] of [[body, 1.25], [star(), 9]]) {
      if ((o === ship.nav || o.of && (o.of === ship.nav || ship.nav.galaxy)) && o.def.type !== 'rock') continue; if (ship.nav.mark && o === home && dot(ship.pos.subtract(home.pos).normalize(), mark.dir) > 0.75) continue; const p = ship.pos.subtract(o.pos), b = -dot(p, dir), miss = p.add(dir.scale(b)), pr = p.length();
      if (b > 0 && b < dg + (ship.nav.craft ? 0 : o.R) && miss.length() < o.R * pad && pr < o.R * Math.max(12, pad * 3)) dir = dir.scale(0.25).add((miss.length() > o.R * 0.02 ? miss.normalize() : tangent(UP, dir))).add(p.scale(smooth(1.3, 1, pr / o.R) * 1.5 / pr)).normalize();
    }
    if (body.landable && ship.alt < body.R * 0.02) dir = dir.add(up.scale(3)).normalize();
    ship.q = Quaternion.Slerp(ship.q, look(dir, Math.abs(dot(dir, rot(UP, ship.q))) > 0.98 ? RIGHT : rot(UP, ship.q)), ease(2.2, dt)); ship.wx = ship.wy = 0;
    ship.throttle = smooth(0.6, 0.97, dot(rot(FWD, ship.q), dir)); aim = rot(FWD, ship.q).scale(Math.min(fast, dg * (0.95 + 2.6 * ramp) + 20, limit) * ship.throttle); if (!sysId && !ship.nav.craft && !ship.nav.mark && !ship.nav.body) aim.addInPlace(lead(ship, ship.nav).scaleInPlace(ship.ref ? loose(ship.ref, r) : 1)); // match the speed of where it goes
    if (dg < (ship.nav.craft ? 12 : ship.nav.R * 0.12)) { const b = ship.nav; ship.nav = null; ship.throttle = 0; ship.face = b; ship.homing = true; endDrive(); if (b.galaxy) ship.vel.scaleInPlace(0.1); say(b.name, b.facts, 9000); }
  }
  if (ship.face) { const d = ship.face.pos.subtract(ship.pos).normalize(), u = rot(UP, ship.q); ship.q = Quaternion.Slerp(ship.q, look(d, Math.abs(dot(d, u)) > 0.98 ? RIGHT : u), ease(1.6, dt)); ship.boost = 0; if (dot(rot(FWD, ship.q), d) > 0.9999) ship.face = null; }
  if (lit && !ship.nav) {
    aim = fwd.scale(Math.min(limit, own || fast) * Math.max(ramp, 0.05));
    if (ship.h < body.R * ({ sun: 2.2, hole: 6 }[type] ?? 1.4) && dot(fwd, up) < -0.2) { endDrive(`Dropped out of warp near ${the(body)}`); ship.throttle = 0.3; }
  }
  if (!ship.nav && (thr || Math.abs(ship.sx) + Math.abs(ship.sy) > 0.35 || lit)) ship.homing = false;
  if (ship.coast && (thr || lift || ship.nav || ship.auto || ship.drive)) engines(true);
  if (thr || lift || ship.throttle || ship.nav || ship.auto || ship.drive || ship.face) ship.carry = false; if (slowing && !ship.nav && !ship.auto && !ship.drive) { ship.carry = false; const l = aim.length(); if (l > brisk * 0.9) aim.scaleInPlace(brisk * 0.9 / l); }
  if (ship.coast) freeFall(dt, body, up, r, limit);
  else if (ship.carry) { /* no power, no air: it keeps its way */ }
  else if (quick && !lit && !ship.nav && !ship.auto) ship.vel.fromArray(arcadeStep(ship.vel.asArray(), aim.asArray(), dt, craftNow));
  else ship.vel = Vector3.Lerp(ship.vel, aim, ease(lit ? 14 : ship.auto || ship.nav ? 3 : 1.9, dt));
  // Never close in faster than the remaining distance allows, so high speeds cannot skip through a planet.
  if (!ship.coast && ship.h > 0 && type !== 'hole' && (ship.safety || lit) && !(sysId && !deep.facing)) { const close = -dot(ship.vel, up), most = Math.max(FLOOR[type] * 4, 200) + Math.max(0, type === 'rock' ? ship.alt : ship.h) * (lit ? 6 : 3); if (close > most) ship.vel.addInPlace(up.scale(close - most)); }
  if (wet && ship.drive) endDrive('No warp under water'); if (rock && ship.drive) endDrive('No warp inside the Earth');
  if (type === 'hole') {
    // Below 3 radii no orbit is stable; below 1 there is no way out.
    const k = r / body.R; if (k < 4) ship.vel.addInPlace(up.scale(-body.R * 0.5 * smooth(4, 1, k) * dt * 1.9)); if (k < 1.03) { warp = 0.001; ship.nav = null; endDrive(); sound.boom(); }
  }
  // Tell the pilot when the air, and not the engines, sets the speed. Off again only well below the limit, so that it does not flicker.
  const push = quick && Number.isFinite(limit) && ship.h < spaceLine(body) && ship.throttle > 0.5 && !ship.nav && !ship.auto && !ship.coast; ship.held = push && (ship.vel.length() > limit * (ship.held ? 0.5 : 0.55)) && room * 0.45 * craftNow.top > limit * 0.6;
  if (ship.held && !ship.heldTold) { ship.heldTold = true; say('The air limits your speed', 'Faster than this the hull would burn. Climb: thinner air lets you go faster', 5000); }
  // Safety keeps the ship at a speed the hull survives, however fast it was going before.
  if (wet || !ship.coast && ship.safety && Number.isFinite(limit)) { const v = ship.vel.length(), most = limit * 1.02; if (v > most) ship.vel.scaleInPlace((!wet && ship.h > (body.def.atmo?.top ?? 0) * 1000 ? v + (most - v) * ease(4, dt) : most) / v); } // above the air it slows down smoothly
  if (rock && !ship.coast) { const out = dot(ship.vel, up), most = 40 + ship.rock * 0.9; if (out > most) ship.vel.scaleInPlace(most / out); } // slow down before breaking out
  const vd = dot(ship.vel, up);
  if (!ship.coast && type === 'rock' && ship.safety) { const maxDown = 10 + Math.max(0, ship.alt) * (lit ? 5 : ship.turboK > 0.3 ? 2 : 1.2); if (vd < -maxDown) ship.vel.addInPlace(up.scale(-maxDown - vd)); }

  if (!ship.nav && !ship.face) {
    const roll = active ? key('KeyA') - key('KeyD') : 0, k = ease(5, dt);
    const T = craftNow.turn; ship.wx += (ship.sy * 1.25 * T - ship.wx) * k; ship.wy += (ship.sx * 1.1 * T - ship.wy) * k; ship.wz += (roll * 1.9 * T - ship.sx * 0.25 - ship.wz) * k;
    ship.q = ship.q.multiply(Quaternion.RotationYawPitchRoll(ship.wy * dt, ship.wx * dt, ship.wz * dt)).normalize();
    if (ship.auto) ship.q = Quaternion.Slerp(ship.q, ship.alt < 60 ? look(tangent(fwd, g.n), g.n) : look(tangent(fwd, up), up), ease(2.4, dt));
    else if (type === 'rock' && ship.alt < 30000 && !roll && Math.abs(dot(fwd, up)) < 0.85) ship.q = Quaternion.Slerp(ship.q, look(fwd, up), ease(1.3 * (1 - ship.alt / 30000), dt));
  }
  if (rock) { shakeAmt = Math.max(shakeAmt, 0.1 * smooth(5, 80, ship.vel.length()) * (earthInside(ship.rock).liquid ? 0.4 : 1)); const L = earthInside(ship.rock); if (L.layer !== ship.layer) { ship.layer = L.layer; say(L.layer, L.about, 8000); } } else ship.layer = '';
  const gap0 = body.ringGap?.(ship.pos);
  // Between the stars one step is so long that the few metres to the camera would be lost beside it. So there the ship stays at zero and all the rest moves.
  if (sysId) { body.pos = body.pos.subtract(ship.vel.scale(dt)); return; }
  ship.pos.addInPlace(ship.vel.scale(dt));
  const gap1 = body.ringGap?.(ship.pos); if (gap0 != null && gap1 != null && Math.sign(gap0) !== Math.sign(gap1) && ship.vel.length() > 3000 && !ship.nav) { destroy('ring', body, ship.vel.length()); return; }

  if (!body.landable || rock) return;
  const rel2 = ship.pos.subtract(body.pos); let r2 = rel2.length(); const up2 = rel2.scale(1 / r2); let g2 = standOn(body, up2, r2 - GEAR + 1.5);
  if (ship.dig && body === home && !wet && !g2.liquid && !g2.roof && !ship.auto && r2 < g2.r + GEAR && (lift < 0 || ship.throttle > 0.05 && dot(fwd, up2) < -0.12)) return; // the digger goes through
  if (body === home && g2.liquid && !g2.roof && ocean.depth(up2) > 3) {
    // Into the water: fly down into it or hold C. A ship that hangs half in it floats up again.
    const into = -dot(ship.vel, up2), dives = !ship.auto && (lift < 0 || thr >= 0 && ship.throttle > 0.05 && dot(fwd, up2) < -0.12);
    if (wet || r2 < g2.r + GEAR && dives) {
      const v = ship.vel.length(); if (!wet && r2 < g2.r) { if (!ship.safety && (into > 60 || v > 250)) { destroy('impact', body, v); return; } sound.thud(); shakeAmt = Math.max(shakeAmt, clamp(into / 60, 0.1, 0.5)); if (!ship.dived) { ship.dived = true; say('Under water', 'Water carries sound but swallows light. Below 200 m it gets dark, so your lamps go on', 7000); } }
      g2 = r2 < g2.r + GEAR ? ocean.floor(up2) : g2; if (!g2.bed && !(lift > 0 || thr)) return;
    }
  } else if (wet && !g2.liquid && ocean.depth(up2) > 3) { r2 = Math.min(r2, g2.r - 3); ship.pos = body.pos.add(up2.scale(r2)); ship.vel.addInPlace(up2.scale(-Math.max(0, dot(ship.vel, up2)))); g2 = ocean.floor(up2); } // sea ice overhead
  if (body === home && r2 - g2.r < 1500) {
    // Walls stop the ship. With safety off, hitting one at speed destroys it.
    const p = city.push(up2, r2 - GEAR + 2.5, r2 + 3, 9); if (p) { const v = ship.vel.length(), w = p.normalizeToNew(), into = -dot(ship.vel, w); if (!ship.safety && into > 35) { destroy('wall', body, v); return; } ship.pos.addInPlace(p); if (into > 0) { ship.vel.addInPlace(w.scale(into)); if (into > 12) { ship.throttle *= 0.3; shakeAmt = Math.max(shakeAmt, 0.4); sound.thud(); } } }
  }
  if (r2 < g2.r + restOn(g2)) {
    const v = ship.vel.length(), into = -dot(ship.vel, g2.n); ship.pos = body.pos.add(up2.scale(g2.r + restOn(g2)));
    if (!ship.safety && (into > 35 || v > 400)) { destroy('impact', body, v); return; }
    if (into > 0) ship.vel.addInPlace(g2.n.scale(into));
    const level = dot(rot(UP, ship.q), g2.n);
    // Touching down anywhere lands the ship, unless you are holding the throttle to skim along.
    if (ship.auto ? level > 0.97 : !(thr > 0) && !(lift > 0)) {
      ship.throttle = 0; if (ship.vel.length() > 14) { ship.auto = true; ship.homing = false; ship.spot = null; return; }
      if (level > 0.97) { ship.landed = true; ship.afloat = !!g2.liquid; ship.onBed = !!g2.bed; if (g2.bed) say('On the sea floor', `${fmt(ship.deep)} deep, ${fmtP(seaPressure(ship.deep))}`, 5000); ship.auto = false; ship.spot = null; ship.vel.setAll(0); ship.sx = ship.sy = 0; ship.q = look(tangent(rot(FWD, ship.q), g2.n), g2.n); sound.thud(); if (!visited.has(body)) { visited.add(body); say(`Welcome to ${the(body)}`, body.facts, 7000); } }
      else ship.auto = true;
    }
  }
}
/** The moment the ship goes into the ground or breaks out of it. */
function bored(out, top) {
  sound.boom(); shakeAmt = Math.max(shakeAmt, 0.5); if (!out) return; if (ship.auto) ship.auto = false; const d = ship.pos.subtract(home.pos).normalize(), [lon, lat] = lonLatOf(d.x, d.y, d.z), p = places.at(lon, lat); ship.throttle = Math.min(ship.throttle, 0.3); say(top?.liquid ? 'Through the sea floor' : 'Back above the ground', p?.name ? `You are in ${p.name}` : p?.country ? `You are in ${p.country}` : '', 4000);
}
function digger() {
  if (ship.rock > 0) { say('Rock all around you', 'The digger stays on until you are out', 3000); return; } if (ship.body !== home) { say('The digger works on Earth', '', 2500); return; }
  ship.dig = !ship.dig; sound.click(); say(ship.dig ? 'Digger on' : 'Digger off', ship.dig ? 'Fly down into the ground, or land and hold C. A shield holds the heat and the pressure, no real machine can do this' : '', 6000);
}
const visited = new Set([home]), zoneLight = (d) => { const k = seaLight(d)[2] * 100; return k > 0.5 ? `${Math.round(k)}% of the light` : k > 1e-9 ? 'Almost no light' : 'No sunlight'; };

// ---------- what stirs the water ----------
let dipped = false, stroke = 0, touched = true;
function stir() {
  const R = sea.ripples; if (!R) return; const t = sea.t, from = (p) => p.subtract(home.pos), foot = mode === 'foot';
  if (foot && car?.on && car.T.water) { if (car.grounded) R.craft('car', from(car.pos), car.f, Math.abs(car.speed), car.T.w * 2, t); }
  const swims = foot && !car?.on && player.planet === home && player.swim;
  if (swims) { const p = from(player.pos), v = player.v.length(); if (!dipped) R.splash(p, t, 0.12, 1.4); R.craft('me', p, player.face, v, 0.6, t); if (v > 1 && t > stroke) { stroke = t + 0.8; R.splash(p.add(player.face.scale(0.6)), t, 0.03, 0.9); } }
  dipped = swims;
  if (mode === 'ship') { const p = from(ship.pos), r = p.length(), g = r - home.R < 60 ? home.ground(p.scale(1 / r)) : null, over = g?.liquid ? r - g.r : 1e9; if (ship.landed) { if (!touched && over < 6) R.splash(p, t, 0.3, 3); } else if (over < 40) R.hover('ship', p, 10, Math.max(0, over), t); touched = ship.landed; }
}
// ---------- player ----------
function updatePlayer(dt) {
  const P = player.planet, rel = player.pos.subtract(P.pos); let r = rel.length(), up = rel.scale(1 / r); const G = P.pull(up, r);
  const ax = key('ArrowRight') - key('ArrowLeft'), ay = key('ArrowDown') - key('ArrowUp');
  player.heading = rot(tangent(player.heading, up), Quaternion.RotationAxis(up, mx * 0.0024 + ax * dt * 2)); player.pitch = clamp(player.pitch + my * 0.0022 + ay * dt * 1.4, -1.5, 1.35);
  const right = Vector3.Cross(up, player.heading), move = player.heading.scale(key('KeyW') - key('KeyS')).add(right.scale(key('KeyD') - key('KeyA')));
  const push = Math.min(1, move.length()), moving = push > 0.1; if (moving) move.normalize();
  const run = key('ShiftLeft', 'ShiftRight'), go = paces(astro.size.H, arcade()), speed = player.swim ? go.swim : run ? go.run : go.walk;
  player.v = Vector3.Lerp(flat(player.v, up), move.scale(speed * push), ease(player.grounded ? 12 : 3, dt));
  player.jet = false;
  if (key('Space')) {
    if (player.grounded && pressed.has('Space')) { player.vr = 3.2; player.grounded = false; }
    else if (!player.grounded && player.fuel > 0 && player.vr < 9) { player.jet = true; player.chute = false; player.vr += (G + 14) * dt; player.fuel = Math.max(0, player.fuel - dt * 0.35); }
  }
  if (player.grounded) player.fuel = Math.min(1, player.fuel + dt * 0.8);
  // Fall with this planet's gravity against this planet's air: about 200 km/h at most on Earth, without limit on the Moon.
  player.vr -= G * dt; { const slow = (player.chute ? 0.3 : 0.00265) * P.air(r - P.R).rho * player.vr * player.vr * dt; player.vr -= Math.sign(player.vr) * Math.min(Math.abs(player.vr) * 0.5, slow); }
  const local = rel.add(player.v.scale(dt));
  for (const n of P === home ? [...P.propTiles, ...city.groves] : P.propTiles) for (const s of city.failed && n.invented ? [n.solids, n.invented] : [n.solids]) { const lx = local.x - n.C.x, ly = local.y - n.C.y, lz = local.z - n.C.z;
    for (let i = 0; i < s.length; i += 4) { const dx = lx - s[i], dy = ly - s[i + 1], dz = lz - s[i + 2], min = s[i + 3] + 0.35; if (dx * dx + dy * dy + dz * dz < min * min + 6) { const d = new Vector3(dx, dy, dz), t = flat(d, up), l = t.length(); if (l < min && l > 1e-4 && dot(d, up) < 3.5) local.addInPlace(t.scale((min - l) / l)); } } }
  // Only the landing legs and the ramp stand in the way; there is room to walk under the rest.
  if (ship.body === P && ship.landed && !ship.afloat) { const q = shipLocal(P.pos.add(local)); if (q.y < -1 && q.y > -7 && underHull(q)) { let x = q.x, z = q.z;
    for (const w of craftNow.wheels) { const dx = x - w.at[0], dz = z - w.at[2], d = Math.hypot(dx, dz), min = w.r + 0.6; if (d < min && d > 1e-4) { x += dx / d * (min - d); z += dz / d * (min - d); } }
    if (x > -7.3 && x < -3 && Math.abs(z - DIM.board[2]) < 0.95) z = DIM.board[2] + (z < DIM.board[2] ? -0.95 : 0.95);
    local.addInPlace(rot(new Vector3(x - q.x, 0, z - q.z), ship.q)); } }
  if (P === home) { const feet = r; for (let i = 0; i < 2; i++) { const p = walls(local, feet, feet + 0.7, feet + astro.size.H, 0.3); if (p) local.addInPlace(p); } }
  if (P === home) { const q = trains.push(local, 0.4) ?? traffic.push(local, 0.35) ?? parked.push(local, 0.35); if (q) local.addInPlace(q); const p = tunnels.hold(local, r, 0.4); if (p) local.addInPlace(p); }
  up = local.normalizeToNew(); const g = standOn(P, up, r + 0.7, true), floor = g.r - (g.liquid ? astro.size.H * 0.78 : 0); r += player.vr * dt; if (g.tunnel && r > g.tunnel.top - astro.size.H - 0.12) { r = g.tunnel.top - astro.size.H - 0.12; player.vr = Math.min(0, player.vr); }
  if (ship.body === P && ship.landed) { const q = shipLocal(P.pos.add(up.scale(r))), head = -2.1 - astro.size.H; if (q.y > head && q.y < -2.6 && underBelly(q)) { r = Math.max(floor, r - (q.y - head)); player.vr = Math.min(0, player.vr); } } // the belly overhead
  if (r <= floor || (player.grounded && r - floor < 0.8)) { if (player.vr < -9) sound.thud(); r = floor; player.vr = 0; player.grounded = true; player.chute = false; } else player.grounded = false;
  player.swim = g.liquid && r - floor < 0.3; player.pos = P.pos.add(up.scale(r)); player.up = up;
  if (moving) player.face = Vector3.Lerp(tangent(player.face, up), move, ease(10, dt)); player.face = tangent(player.face, up);
  astro.root.rotationQuaternion = look(player.face, up);
  const v = player.v.length(); player.step += v * dt * Math.PI / stepLength(v, astro.size.H); astro.walk(player.step, v, !player.grounded && !player.swim);
  astro.jets.forEach((j) => { j.setEnabled(player.jet); j.scaling.y = 0.7 + Math.random() * 0.6; });
  gather(P);
}
function gather(P) {
  for (const c of crystals) if (!c.taken && c.planet === P && Vector3.Distance(c.pos, player.pos) < 4.5) {
    c.taken = true; opts.taken = crystals.filter((q) => q.taken).map(crystalId); keep(); c.node.setEnabled(false); sound.chime(); const left = crystals.filter((q) => !q.taken).length, here = crystals.filter((q) => !q.taken && q.sys === sysId).length;
    say(left ? `${P.name} crystal collected` : 'Every crystal collected', left ? (here ? `${left} to go` : sysId ? `${left} left in the solar system` : `${left} left`) : 'You have been all over the solar system. Now the stars', 6000);
  }
}

function interact() {
  if (ship.dead) return;
  if (ride) { leaveTrain(); return; } if (mode === 'foot' && car?.on) { leaveCar(); return; }
  const door = mode === 'foot' && player.planet === home && trains.door(player.pos.subtract(home.pos)); if (door) { boardTrain(door); return; }
  if (mode === 'foot' && car && nearCar()) { boardCar(); return; }
  const stop = mode === 'foot' && !byShip(player.pos) && nearStop(); if (stop) { useStop(stop); return; }
  if (mode === 'foot') { if (!byShip(player.pos)) return; mode = 'ship'; astro.root.setEnabled(false); camQ = ship.q.clone(); startBlend(); sound.click(); return; }
  const P = ship.body;
  if (ship.rock > 0) { say('Nowhere to land', 'There is only rock around you', 2500); return; }
  if (ship.landed && ship.onBed) { say('Stay inside', `The water presses with ${fmtP(seaPressure(ship.deep))}. The deepest dive with air tanks was 332 m`, 4000); return; }
  if (ship.landed) {
    // Step out on a side that is level with the ship, which matters on a roof.
    const feet = Vector3.Distance(ship.pos, P.pos) - GEAR, sides = [[DIM.board[0], DIM.board[2]], [9, 10.2], [-7, 15], [7, 15], [0, 23], [-13, 1], [13, 1], [0, -19], [-9, -16], [9, -16], [-4, 2], [4, 2]].map(([x, z]) => { const d = ship.pos.add(rot(new Vector3(x, 0, z), ship.q)).subtract(P.pos).normalize(); return { d, g: standOn(P, d, feet + 1) }; }), { d, g } = sides.find((s) => Math.abs(s.g.r - feet) < 2.5 && !(P === home && city.inside(s.d, feet + 1.2))) ?? sides.reduce((a, b) => Math.abs(b.g.r - feet) < Math.abs(a.g.r - feet) ? b : a);
    Object.assign(player, { planet: P, pos: P.pos.add(d.scale(g.r)), up: d, v: Vector3.Zero(), vr: 0, heading: facing(P.pos.add(d.scale(g.r)), d), face: facing(P.pos.add(d.scale(g.r)), d), pitch: 0.06, grounded: true });
    mode = 'foot'; astro.root.setEnabled(true); cockpit = false; startBlend(); sound.click();
  } else if (P.landable && ship.alt < P.R * 4) {
    ship.nav = ship.face = null; endDrive(); ship.safety = true; if (!ship.auto) ship.spot = null;
    // Close and slow it comes down on the lift thrusters at once. From higher up the autopilot brings it near first.
    if (ship.phys && ship.alt < 1500 && ship.vel.length() < 200) { ship.off = false; pilot.land(); } else ship.auto = true;
    say(`Landing on ${the(P)}`, '', 2000);
  }
  else say(P.landable ? 'Get closer to land' : `There is no ground to land on here`, '', 2500);
}

// ---------- trains ----------
// While you ride, your place is counted inside the carriage: `x` to the right, `z` forward, `yaw` is where you look.
let ride = null; const rails = new Rails(home, city, tunnels, streets), trains = new Trains(scene, home, tunnels, rails, {
  doors: (t, open) => { if (t.cars.some((c) => c.near < 60)) { if (open) sound.tone(660, 0, 0.35, 0.12, 'sine', 520); else [880, 700, 880].forEach((f, i) => sound.tone(f, i * 0.16, 0.14, 0.1, 'square')); } if (ride?.t === t) { if (open) say(t.stop.h.name, 'E to get off', 5000); else { const n = trains.coming(t); if (n) say(`Next: ${n}`, '', 3000); } } else if (open && t.real && mode === 'foot' && t.cars.some((c) => c.near < 45)) say(t.name, 'E to get on', 5000); },
  turned: (t) => { if (ride?.t !== t) return; Object.assign(ride, { i: t.cars.length - 1 - ride.i, x: -ride.x, z: -ride.z, yaw: ride.yaw + Math.PI, face: ride.face === undefined ? undefined : ride.face + Math.PI }); say('End of the line', 'The train goes back', 3500); },
});
// Trains keep left in these countries, and in some of them only the metro keeps right.
const LEFT = new Set(['United Kingdom', 'Ireland', 'France', 'Belgium', 'Italy', 'Switzerland', 'Sweden', 'Portugal', 'Japan', 'India', 'China', 'Taiwan', 'Australia', 'New Zealand', 'South Africa', 'Thailand', 'Indonesia', 'Malaysia', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Egypt', 'Israel', 'Argentina']), LEFT_METRO = new Set(['United Kingdom', 'Japan', 'India', 'Australia', 'Thailand', 'Malaysia', 'Argentina']);
trains.live = new LiveTrains((lon, lat) => places.at(lon, lat).name === 'Finland');
trains.left = (q) => { const [lon, lat] = lonLatOf(...q.a.d); return (q.road.metro ? LEFT_METRO : LEFT).has(places.at(lon, lat).name); };
// ---------- road traffic ----------
const LEFT_ROAD = new Set(['United Kingdom', 'Ireland', 'Malta', 'Cyprus', 'Northern Cyprus', 'N. Cyprus', 'Isle of Man', 'Jersey', 'Guernsey', 'Japan', 'Hong Kong', 'Hong Kong S.A.R.', 'Macao', 'Macau', 'Macao S.A.R', 'India', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Bhutan', 'Maldives', 'Thailand', 'Malaysia', 'Singapore', 'Brunei', 'Indonesia', 'Timor-Leste', 'East Timor', 'Australia', 'New Zealand', 'Fiji', 'Papua New Guinea', 'Solomon Islands', 'Samoa', 'Tonga', 'Tuvalu', 'Kiribati', 'Nauru', 'Cook Islands', 'Niue', 'Norfolk Island', 'Kenya', 'Uganda', 'Tanzania', 'United Republic of Tanzania', 'Zambia', 'Zimbabwe', 'Malawi', 'Mozambique', 'Botswana', 'Namibia', 'South Africa', 'Lesotho', 'Eswatini', 'eSwatini', 'Kingdom of eSwatini', 'Swaziland', 'Mauritius', 'Seychelles', 'Saint Helena', 'Jamaica', 'Bahamas', 'The Bahamas', 'Barbados', 'Trinidad and Tobago', 'Guyana', 'Suriname', 'Grenada', 'Dominica', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Saint Kitts and Nevis', 'Antigua and Barbuda', 'Bermuda', 'Cayman Islands', 'British Virgin Islands', 'United States Virgin Islands', 'Anguilla', 'Montserrat', 'Turks and Caicos Islands', 'Falkland Islands', 'Falkland Islands / Malvinas', 'Brunei Darussalam']);
const traffic = new Traffic(scene, home, city, tunnels, rails, trains, {
  left: (n) => { const [lon, lat] = lonLatOf(...n.d()); return LEFT_ROAD.has(places.at(lon, lat).name) || lon > 113.8 && lon < 114.45 && lat > 22.13 && lat < 22.51 || lon > 113.52 && lon < 113.6 && lat > 22.1 && lat < 22.22; }, // Hong Kong and Macau belong to China but drive on the left
  honk: (c) => { sound.tone(c.big ? 270 : 390, 0, 0.35, 0.12, 'sawtooth'); sound.tone(c.big ? 340 : 490, 0, 0.35, 0.1, 'sawtooth'); },
}); trains.traffic = traffic; const parked = new Parked(scene, home, city, traffic, rails, streets);
// Far cars and trees are drawn as flat pictures of themselves, lit like the real ones.
const impostors = new Impostors(scene, { sun: sunLight, sky: ambient }); traffic.pictures = parked.pictures = home.pictures = impostors;
function moveTraffic(dt) {
  const foot = mode === 'foot'; if ((foot ? player.planet : ship.body) !== home || sysId || warp || !foot && ship.vel.length() > 300) { traffic.clear(); parked.clear(); return; } if (!World.cars && !World.parked) return; const v = (foot ? player.pos : ship.pos).subtract(home.pos), l = v.length(), d = v.scale(1 / l), g = home.ground(d), alt = l - Math.max(g.r, home.R); if (alt > 900) { traffic.clear(); parked.clear(); return; }
  const [lon] = lonLatOf(d.x, d.y, d.z), day = new Date(clock.t + lon * 240000).getUTCDay(), t = alt < -3 ? tunnels.at(d, l + 0.6) : null, things = ride ? [] : [v]; if (car && car.P === home) things.push(car.pos.subtract(home.pos)); if (ship.body === home && ship.landed && foot) things.push(ship.pos.subtract(home.pos));
  traffic.update(dt, v, alt, !!ride && !ride.t.cars[ride.i].out || !!t?.seg.road.rail, hourAt(lon), day === 0 || day === 6, things, { p: camAbs.subtract(home.pos), f: rot(FWD, camera.rotationQuaternion) }, frame);
  parked.update(dt, v, alt, alt < -3, [ship.body === home ? [ship.pos.subtract(home.pos), 17] : null, car && car.P === home ? [car.pos.subtract(home.pos), 3] : null].filter(Boolean), frame);
}
function boardTrain({ t, i, z }) { const c = t.cars[i], f = tangent(player.heading, c.u); ride = { t, i, x: 0, z, yaw: Math.atan2(dot(f, c.r), dot(f, c.f)), at: player.pos.subtract(home.pos) }; player.v.setAll(0); player.vr = 0; player.grounded = true; astro.jets.forEach((j) => j.setEnabled(false)); startBlend(); sound.click(); const n = trains.coming(t); say(t.real ? t.name : n ? `Next: ${n}` : t.stop.h.name, t.real && n ? `Next: ${n}. Walk around, or wait and press E` : 'Walk around, or wait for a station and press E', 4500); }
function leaveTrain() {
  const { t, i, z } = ride; if (!t.stop || t.stop.shut) { say('Wait for the next station', '', 1800); return; }
  // The closest door with a floor outside it: first on the platform side, then on the other one, then from the next carriages.
  let d = null, g = null, c = null; const door = Math.abs(z - 4) < Math.abs(z + 4) ? 4 : -4; for (const k of [i, i + 1, i - 1, i + 2, i - 2, i + 3, i - 3, i + 4, i - 4, i + 5, i - 5]) for (const x of [t.stop.side * 2.5, t.stop.side * 1.9, -t.stop.side * 2.5]) for (const q of [door, -door]) { if (g || !t.cars[k]) continue; const p = trains.world(t.cars[k], x, 0.2, q), l = p.length(), u = p.normalizeToNew(), at = t.cars[k].out ? !city.inside(u, l + 1) && standOn(home, u, l + 0.8, true) : tunnels.at(u, l + 0.8); if (at && !at.liquid && Math.abs(at.r - l) < (t.cars[k].out ? 2.2 : 1.5)) { d = u; g = at; c = t.cars[k]; } }
  if (!g) { say('No platform here', 'Stay on until the next station', 2500); return; } t.left = true; ride = null; const f = tangent(c.f, d); Object.assign(player, { up: d, pos: home.pos.add(d.scale(g.r)), v: Vector3.Zero(), vr: 0, heading: f, face: f, grounded: true }); startBlend(); sound.click();
}
/** Moves you along with the train. Anything that takes you somewhere else, like fast travel, ends the ride. */
function updateRide(dt) {
  if (Vector3.Distance(player.pos.subtract(home.pos), ride.at) > 30 || !trains.list.includes(ride.t)) { ride = null; return false; }
  ride.yaw += mx * 0.0024 + (key('ArrowRight') - key('ArrowLeft')) * dt * 2; player.pitch = clamp(player.pitch + my * 0.0022 + (key('ArrowDown') - key('ArrowUp')) * dt * 1.4, -1.2, 1.35);
  const fw = key('KeyW') - key('KeyS'), sd = key('KeyD') - key('KeyA'), l = Math.hypot(fw, sd) || 1, s = Math.sin(ride.yaw), k = Math.cos(ride.yaw), dx = (s * fw + k * sd) / l * 2.6 * dt, dz = (k * fw - s * sd) / l * 2.6 * dt; ride.x = clamp(ride.x + dx, -RIDE.x, RIDE.x); ride.z = clamp(ride.z + dz, -RIDE.z, RIDE.z);
  const c = ride.t.cars[ride.i]; ride.at = trains.world(c, ride.x, RIDE.floor, ride.z); player.pos = home.pos.add(ride.at); player.up = c.u; player.heading = tangent(c.f.scale(k).add(c.r.scale(s)), c.u); if (fw || sd) ride.face = Math.atan2(dx, dz); const a = ride.face ?? ride.yaw; player.face = c.f.scale(Math.cos(a)).add(c.r.scale(Math.sin(a)));
  player.step += fw || sd ? dt * 4 : 0; astro.walk(player.step, fw || sd ? 1.4 : 0); astro.root.rotationQuaternion = look(player.face, player.up); return true;
}

// ---------- vehicles ----------
let car = null, look2 = 0;
const carGap = () => (car && car.P === player.planet ? Vector3.Distance(player.pos, car.pos) : 1e12), nearCar = () => carGap() < car.T.len * 0.6 + 3 && carGap() < Vector3.Distance(player.pos, ship.pos);
const dropCar = () => { if (car) { car.dispose(); car = null; look2 = 0; } };
function boardCar() { car.on = true; look2 = 0; player.pitch = 0.12; player.v.setAll(0); car.grounded = true; astro.jets.forEach((j) => j.setEnabled(false)); startBlend(); sound.click(); }
function leaveCar() {
  const P = car.P, high = car.alt > 4, up = car.pos.subtract(P.pos).normalize(), right = Vector3.Cross(up, car.f), r = Vector3.Distance(car.pos, P.pos); let d = up; if (!high) for (const s of [1, -1, 1.8, -1.8]) { d = car.pos.add(right.scale(s * (car.T.w + 1))).subtract(P.pos).normalize(); if (!(P === home && city.inside(d, r + 1))) break; }
  if (P === home && !high) { const p = tunnels.hold(d.scale(r), r, 0.4); if (p) d = d.scale(r).add(p).normalize(); }
  const g = standOn(P, d, r + 1.2, true); Object.assign(player, { planet: P, up: d, pos: P.pos.add(d.scale(high ? r : Math.max(g.r, g.r))), v: high ? car.f.scale(Math.min(30, car.speed)) : Vector3.Zero(), vr: high ? car.vr : 0, heading: car.f.clone(), face: car.f.clone(), pitch: 0.1, grounded: !high, chute: high && P.air(r - P.R).rho > 0.01 }); astro.root.setEnabled(true); car.on = false; car.speed = 0; car.throttle = 0; startBlend(); sound.click();
  if (high) { dropCar(); say(player.chute ? 'Parachute open' : 'Falling', player.chute ? '' : 'There is no air to slow you down. Use the jetpack', 3000); }
}
function crash(why = 'Try again: press G for another one') { const name = car.T.name; car.alt = 0; leaveCar(); dropCar(); player.vr = 5; player.grounded = false; sound.boom(); shakeAmt = 0.9; say(`${name} wrecked`, why, 4000); }
/** Pushes something out of trees, walls and the parked ship. Returns the direction it was pushed, or null. */
function bump(P, local, r, w) {
  const up = local.normalizeToNew(), start = local.clone(), half = Math.min(w, 2.2); for (const n of P === home ? [...P.propTiles, ...city.groves] : P.propTiles) for (const s of city.failed && n.invented ? [n.solids, n.invented] : [n.solids]) { const lx = local.x - n.C.x, ly = local.y - n.C.y, lz = local.z - n.C.z; for (let i = 0; i < s.length; i += 4) { const dx = lx - s[i], dy = ly - s[i + 1], dz = lz - s[i + 2], min = s[i + 3] + half * 0.8; if (dx * dx + dy * dy + dz * dz < min * min + 9) { const d = new Vector3(dx, dy, dz), t = flat(d, up), l = t.length(); if (l < min && l > 1e-4 && dot(d, up) < 4) local.addInPlace(t.scale((min - l) / l)); } } }
  if (ship.body === P) { const q = shipLocal(P.pos.add(local)); if (Math.abs(q.y) < 8) { const dz = q.z - clamp(q.z, -10, 15), d = Math.hypot(q.x, dz), min = 3.5 + half; if (d < min && d > 1e-4) local.addInPlace(rot(new Vector3(q.x, 0, dz).scale((min - d) / d), ship.q)); } }
  if (P === home) for (let i = 0; i < 2; i++) { const p = walls(local, r, r + 0.9, r + 1.7, half); if (p) local.addInPlace(p); } if (P === home) { const q = trains.push(local, half) ?? traffic.push(local, half) ?? parked.push(local, half); if (q) local.addInPlace(q); const p = tunnels.hold(local, r, half); if (p) local.addInPlace(p); }
  const d = local.subtract(start); return d.lengthSquared() > 1e-8 ? d.normalize() : null;
}
function updateCar(dt) {
  const P = car.P, T = car.T, air = T.kind !== 'ground', side = key('KeyD') - key('KeyA') || key('ArrowRight') - key('ArrowLeft'); car.pushing = key('KeyW') > 0;
  const k = { gas: key('KeyW') - key('KeyS'), turn: side, up: key('Space') - key('KeyC'), tilt: key('ArrowUp') - key('ArrowDown') - key('Space') + key('KeyC'), boost: key('ShiftLeft', 'ShiftRight') > 0, brake: key('Space') > 0, hop: pressed.has('Space'), mx: mx * 0.0024, my: my * 0.0022 };
  const event = car.step(dt, k, { stand: (d, r) => standOn(P, d, r, T.kind !== 'plane' && !T.water), grav: (d, r) => P.pull(d, r), rho: (r) => P.air(r - P.R).rho, road: (d) => P === home && (streets.kind(d) === 1 || !!tunnels.at(d, Vector3.Distance(car.pos, P.pos) + 1) || city.deck(d, Vector3.Distance(car.pos, P.pos) + 1) > 0), block: (local, r, w) => bump(P, local, r, w) });
  player.pos = car.pos; player.up = car.pos.subtract(P.pos).normalize(); player.grounded = car.grounded; player.planet = P;
  if (!air) { look2 += mx * 0.0024; if (!mx && Math.abs(car.speed) > 3) look2 *= Math.exp(-dt * 1.4); look2 = Math.atan2(Math.sin(look2), Math.cos(look2)); player.pitch = clamp(player.pitch + my * 0.0022, -0.3, 1.2); } else look2 = 0;
  player.heading = rot(tangent(car.f, player.up), Quaternion.RotationAxis(player.up, look2)); player.face = car.f;
  if (event === 'crash') { crash(); return; } if (event === 'hit' || event === 'land') { sound.thud(); shakeAmt = Math.max(shakeAmt, 0.35); } if (event === 'hop') sound.click();
  if (event === 'water' && !air) say('Too deep', 'Take the boat, or look for a bridge', 1800); if (event === 'shore') say(sea.icy > 0.02 ? 'Ice in the way' : 'Too shallow', sea.icy > 0.02 ? 'Look for open water' : '', 1500); if (event === 'thin') say('The air is too thin', `${T.kind === 'plane' ? 'Wings' : 'This'} cannot lift off here`, 2500);
  gather(P);
}
const buried = () => { if (mode !== 'foot' || player.planet !== home) return false; const v = player.pos.subtract(home.pos), l = v.length(), t = tunnels.at(v.scale(1 / l), l + 0.5); if (!t || t.g - l < 1) return false; say('No room down here', 'Leave the tunnel first', 2500); return true; };
function getIn(type) {
  begin(); if (buried()) return; if (ship.dead || warp) return; const T = TYPES[type]; if (mode === 'ship') { if (T.water && !ship.landed && ship.body === home && ship.alt < 3000 && home.ground(ship.pos.subtract(home.pos).normalize()).liquid) { const u = ship.pos.subtract(home.pos).normalize(), f = tangent(rot(FWD, ship.q), u); Object.assign(ship, { vel: Vector3.Zero(), throttle: 0, coast: false, nav: null, auto: false }); mode = 'foot'; Object.assign(player, { planet: home, up: u, pos: home.pos.add(u.scale(home.ground(u).r)), v: Vector3.Zero(), vr: 0, heading: f, face: f, grounded: true, chute: false }); cockpit = false; } else if (!ship.landed) { say('Land first', 'Press E to land', 2500); return; } else interact(); } if (car?.on) { if (car.alt > 4) { say('Land first', '', 2000); return; } leaveCar(); }
  const P = player.planet, r = Vector3.Distance(player.pos, P.pos), up = player.up, f = tangent(player.heading, up), right = Vector3.Cross(up, f), off = (a, m) => player.pos.subtract(P.pos).add(f.scale(Math.cos(a) * m)).add(right.scale(Math.sin(a) * m)).normalize();
  if (T.kind !== 'ground' && P.air(r - P.R).rho < 0.003) { say('No air here', `A ${T.name.toLowerCase()} needs air to fly`, 3500); return; }
  let spot = null; for (let i = 0; i < 260 && !spot; i++) { const m = T.water ? 6 * 1.026 ** i : 4 + T.len * 0.4 + i * 0.16, d = off(i * 2.4 * (i ? 1 : 0), m), g = standOn(P, d, r + 1.5); if (T.water) { const q = [0, 1.57, 3.14, 4.71].every((a) => standOn(P, d.add(f.scale(Math.cos(a) * 7 / P.R)).add(right.scale(Math.sin(a) * 7 / P.R)).normalize(), 1e9).liquid); if (g.liquid && q) spot = { d, g }; } else if (!g.liquid && dot(g.n, d) > 0.82 && (P !== home || city.room(d, 8) > Math.min(T.w, 4.5) + 0.6) && Math.abs(g.r - r) < 6 && (ship.body !== P || Vector3.Distance(P.pos.add(d.scale(g.r)), ship.pos) > 22 + T.len)) spot = { d, g }; }
  if (!spot) { say(T.water ? 'No water nearby' : 'No room here', T.water ? 'Go closer to the sea, a lake or a river' : 'Find a more open place', 3500); return; }
  dropCar(); car = new Vehicle(scene, type, P, P.pos.add(spot.d.scale(spot.g.r)), tangent(f, spot.d)); car.n = spot.g.n.clone(); boardCar();
  say(T.name, { ground: T.water ? 'W and S to go, A and D to steer' : 'W and S to go, A and D to steer, Shift for more speed', plane: 'Hold W for power, then Space to lift the nose', hover: 'Space goes up, C goes down, W goes forward' }[T.kind], 4500);
}
/** The ship flies itself to a free spot beside you. */
function callShip() {
  begin(); if (buried()) return; if (mode === 'ship' || ship.dead) return; const P = player.planet, d0 = player.pos.add(player.heading.scale(34)).subtract(P.pos).normalize(), s = P === home ? openSpot(d0, player.heading) : { d: P.findSpot(d0, 25 / P.R, Math.random, -1e9) }; const g = s && P.ground(s.d);
  // At sea the ship hovers and takes you on board.
  if (!g || g.liquid) { dropCar(); player.chute = false; mode = 'ship'; astro.root.setEnabled(false); const u = player.up; Object.assign(ship, { ref: undefined, pos: P.pos.add(u.scale(P.ground(u).r + 70)), vel: Vector3.Zero(), q: look(tangent(player.heading, u), u), landed: false, coast: false, auto: false, nav: null, face: null, drive: null, throttle: 0, body: P, hull: 1 }); camQ = ship.q.clone(); startBlend(); say('Your ship picked you up', '', 2500); return; }
  Object.assign(ship, { ref: undefined, pos: P.pos.add(s.d.scale(g.r + GEAR)), vel: Vector3.Zero(), q: look(tangent(player.heading, g.n), g.n), landed: true, coast: false, auto: false, nav: null, face: null, drive: null, throttle: 0, body: P, hull: 1 }); sound.warpDown(); say('Your ship is here', fmt(Vector3.Distance(ship.pos, player.pos)) + ' away', 2500);
}

// ---------- camera ----------
let camRoom = 1e3, nearNow = '', unseen = []; // how far back the camera may go, and what is hidden when it has no room
let carQ = null, camAbs = ship.pos.clone(), camQ = ship.q.clone(), blend = 1, blendFrom = null;
function startBlend() { blend = 0; blendFrom = { rel: camAbs.subtract(ship.pos), q: camera.rotationQuaternion.clone() }; }
function updateCamera(dt) {
  let pos, q, fov = 1; shakeAmt *= Math.exp(-dt * 1.5); if (!opts.look.shake) shakeAmt = 0;
  const jitter = (a) => new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).scale(a);
  if (mode === 'ship') {
    camQ = Quaternion.Slerp(camQ, ship.q, ease(cockpit ? 30 : 5.5, dt)); q = camQ;
    pos = rot(cockpit ? Vector3.FromArray(craftNow.eye) : new Vector3(craftNow.chase[0], craftNow.chase[1], craftNow.chase[2] - ship.boost * 6), camQ).add(ship.pos); const charge = ship.drive && ship.drive.t < CHARGE ? ship.drive.t / CHARGE : 0; fov = 1 + ship.boost * 0.2 + ship.turboK * 0.14 + warp * 0.7 + ship.driveK * 0.3 - charge * 0.35;
    pos.addInPlace(jitter(ship.boost * 0.04 + ship.turboK * 0.06 + shakeAmt * 0.6 + (ship.stag > 1100 ? 0.12 : 0) + warp * 0.3));
  } else if (car?.on) {
    const up = player.up, [h, back] = car.T.cam, air = car.T.kind !== 'ground', v = clamp(Math.abs(car.speed) / car.T.boost, 0, 1), want = look(player.heading, up).multiply(Quaternion.RotationAxis(RIGHT, air ? 0.1 - clamp(car.pitch, -0.8, 0.8) * (car.T.kind === 'plane' ? 0.6 : 0) : player.pitch)); carQ = blend < 0.1 || !carQ ? want : Quaternion.Slerp(carQ, want, ease(air ? 4 : mx ? 30 : 9, dt)); q = carQ;
    pos = player.pos.add(up.scale(h)).add(rot(new Vector3(0, 0, -back * (1 + v * 0.25)), q)).add(jitter(shakeAmt * 0.4 + (air ? 0 : v * v * 0.03))); fov = 1 + v * 0.22;
  } else { const up = player.up; q = look(player.heading, up).multiply(Quaternion.RotationAxis(RIGHT, player.pitch)); const H = astro.size.H; pos = player.pos.add(up.scale(H * 1.05)).add(rot(new Vector3(0.42, 0, -2.4 * H), q)); }
  // Walking under the ship, the camera comes down below the belly instead of going into it.
  if (mode === 'foot' && !car?.on && !ride && ship.body === player.planet && ship.landed) { const p = shipLocal(player.pos), c = shipLocal(pos); if (p.y < -2.6 && c.y > -2.35 && (underBelly(p) || c.y < 0.5 && underBelly(c))) pos = pos.add(rot(new Vector3(0, -2.35 - c.y, 0), ship.q)); }
  const b = mode === 'ship' ? ship.body : player.planet;
  let below = false, near = '';
  if (b === home && mode === 'ship' && !cockpit) {
    // Do not let the camera go inside a building: bring it closer instead.
    const eye = ship.pos.add(rot(UP, ship.q).scale(5)); if (Vector3.Distance(eye, home.pos) < home.R + 10000) for (let i = 1; i <= 10; i++) { const p = Vector3.Lerp(eye, pos, i / 10).subtract(home.pos), l = p.length(); if (city.inside(p.scale(1 / l), l)) { pos = Vector3.Lerp(eye, pos, Math.max(0.12, (i - 1.3) / 10)); break; } }
  } else if (b === home && mode === 'foot') {
    // The same on foot and in a car. Below ground only the walls and the roof of the tunnel count.
    const v = player.pos.subtract(home.pos), l0 = v.length(), t = tunnels.at(v.scale(1 / l0), l0 + 0.5); below = t ? t.g - l0 > 0.7 : l0 < home.ground(v.scale(1 / l0)).r - 1.5; // also in a small gap between two tracks
    const eye = player.pos.add(player.up.scale(car?.on ? 1.65 : astro.size.eye)), full = Vector3.Distance(eye, pos), free = (m) => { const p = Vector3.Lerp(eye, pos, m / full).subtract(home.pos); if (ride) return RIDE.inside(trains.local(ride.t.cars[ride.i], p)); if (ship.body === home && ship.landed && inHull(shipLocal(p.add(home.pos)))) return false; const l = p.length(), u = p.scale(1 / l); if (!below) return !city.inside(u, l); const q = tunnels.at(u, l, 0.35); return !!q && l > q.r + 0.3 && l < q.top - 0.3 && !trains.push(p, 0) || l > home.ground(u).r + 0.7; };
    let room = full; if (l0 < home.R + 10000) for (let m = 0.3; m < full + 0.3; m += 0.3) if (!free(Math.min(m, full))) { room = Math.max(0, m - 0.6); break; }
    camRoom = room < camRoom ? room : camRoom + (room - camRoom) * ease(5, dt); const least = car?.on ? 3.4 : 1.2; // closer than this you would look into your own head, so see through your own eyes instead
    if (camRoom < (nearNow ? least + 0.4 : least) && full > least + 0.5) { near = car?.on ? 'car' : 'foot'; pos = eye; } else pos = Vector3.Lerp(eye, pos, Math.min(1, camRoom / full));
  }
  if (near !== nearNow) { nearNow = near; unseen.forEach((m) => { m.isVisible = true; }); unseen = !near ? [] : [...astro.root.getChildMeshes(), ...(near === 'car' ? car.m.root.getChildMeshes() : [])]; unseen.forEach((m) => { m.isVisible = false; }); }
  if (b.landable && !below && !(mode === 'ship' && ship.rock > 0)) { const d = pos.subtract(b.pos), l = d.length(); if (l < b.R + 30000) { const u = d.scale(1 / l), G = b.ground(u), m = (mode === 'ship' && ship.deep > 0 && b === home && (G.liquid || ship.deep > 30) ? ocean.floor(u).r : G.r) + 0.7; if (l < m) pos = b.pos.add(u.scale(m)); } }
  if (blend < 1) { blend = Math.min(1, blend + dt / 0.9); const t = smooth(0, 1, blend); pos = Vector3.Lerp(blendFrom.rel.add(ship.pos), pos, t); q = Quaternion.Slerp(blendFrom.q, q, t); }
  { const m = menuCamera(dt, pos, q); if (m) { pos = m.pos; q = m.q; fov = 1; } }
  camAbs = pos; camera.rotationQuaternion.copyFrom(q); const tallness = engine.getAspectRatio(camera); camera.fov += (Math.min(1.9, 2 * Math.atan(Math.tan(fov * opts.look.fov / 2) * Math.max(1, 0.72 / tallness))) - camera.fov) * ease(4, dt);
}

// ---------- time and orbits ----------
const farLights = new FarLights(scene), movers = new Movers(scene, home), craft = new Craft(scene, home); let started = false, skyWait = 0;
craft.site('Apollo 11', 'lander', byName('Moon'), lonLat(23.473, 0.674), 'The first people on the Moon landed here on 20 July 1969.');
craft.site('Perseverance', 'rover', byName('Mars'), lonLat(77.451, 18.445), 'This rover has been looking for signs of ancient life since 2021.');
// Named places on other worlds. You can mark them in the list and travel there, like the cities of the Earth.
const spotsOf = new Map(); for (const [n, l] of Object.entries(WORLD_PLACES)) { const b = systems[0].find((q) => q.name === n); if (b) spotsOf.set(b, l.map(([name, lon, lat]) => ({ name, body: b, dir: lonLat(lon, lat), facts: `A real place on ${the(b)}`, get pos() { return b.pos.add(toWorld(b, this.dir).scale(b.ground(this.dir).r)); } }))); }
for (const q of craft.sites) spotsOf.set(q.body, [q, ...(spotsOf.get(q.body) ?? [])]); for (const l of spotsOf.values()) for (const q of l) { q.R ??= 1500; q.def ??= { type: 'place' }; }
/** How things look after the axes changed from `old` to `now`: a direction, a rotation. */
const turnBy = (old, now) => { const way = (v) => new Vector3(...into(now, outOf(old, [v.x, v.y, v.z]))), q = look(way(FWD), way(UP)); return { way, spin: (r) => q.multiply(r).normalize() }; };
/** Gives the game the axes of this world. Everything keeps its place among the stars, only the numbers change. */
function useAxes(b) {
  if (sysId || b.still || b.def.name === turning.def.name) return; const old = turning.axes, was = b.pos, { way, spin } = turnBy(old, turnFrame(b.def));
  for (const w of systems[0]) { w.pos = new Vector3(...skyPos(w.def)); if (w.def.type !== 'sun') w.sun = w.pos.scale(-1).normalize(); }
  const at = (p) => way(p.subtract(was)).addInPlace(b.pos);
  ship.pos = at(ship.pos); ship.vel = way(ship.vel); ship.q = spin(ship.q); camQ = spin(camQ); camAbs = at(camAbs); if (carQ) carQ = spin(carQ); if (blendFrom) { blendFrom.rel = way(blendFrom.rel); blendFrom.q = spin(blendFrom.q); }
  player.pos = at(player.pos); for (const k of ['up', 'v', 'heading', 'face']) if (player[k]?.subtract) player[k] = way(player[k]); if (car) car.pos = at(car.pos);
  meteors.turn(at, way); craft.place(); craft.place();
}
function moveSky(dt) {
  useAxes(!started ? home : mode === 'ship' ? ship.body : player.planet);
  if (!sysId && ship.ref === undefined) follow(ship, ship.body); const from = ship.pos; clock.t += dt * 1000 * clock.rate; skyWait -= dt;
  if (clock.rate > 1 || skyWait <= 0) {
    skyWait = 0.5; const before = turning.axes, { way, spin } = turnBy(before, turnFrame()), moved = new Map();
    for (const b of systems[0]) { const p = new Vector3(...skyPos(b.def)), d = p.subtract(b.pos); moved.set(b, d); b.pos = p; if (b.def.type !== 'sun') b.sun = p.scale(-1).normalize(); if (d.lengthSquared()) meteors.shift(b, d); }
    if (!sysId) {
      // Near a planet you move along with it. Far from everything you are on your own path around the Sun.
      const old = ship.pos, B = ship.ref, d = B && moved.get(B), past = (clock.t - (ship.skyT ?? clock.t)) / 1000; if (B && B.def.name === turning.def.name) ship.pos = old.add(d); else { ship.pos = B ? way(old.subtract(B.pos.subtract(d))).addInPlace(B.pos) : glide(ship, past, before); ship.vel = way(ship.vel); ship.q = spin(ship.q); camQ = spin(camQ); }
      const pd = moved.get(player.planet); if (pd) player.pos = player.pos.add(pd); const cd = car && moved.get(car.P); if (cd) car.pos = car.pos.add(cd); camAbs = camAbs.add(mode === 'ship' ? ship.pos.subtract(old) : pd ?? Vector3.Zero());
    }
    ship.skyT = clock.t;
  }
  const u = !sysId && mode === 'ship' && unturn(ship, dt * clock.rate); if (u) { ship.pos = u.at(ship.pos); camAbs = u.at(camAbs); ship.vel = u.way(ship.vel); ship.q = u.spin(ship.q); camQ = u.spin(camQ); }
  if (sysId) moveDeep(); else if (mode === 'ship' && !ship.landed && cosmos.ready && ship.pos.length() > OUT_LY * LY) leaveSun();
  craft.place();
  // Close to a station, share its orbit so that you can fly around it. (What the ship already moved above is taken off.)
  if (!sysId && !ship.landed) { const went = ship.pos.subtract(from), c = ship.nav?.craft ? ship.nav : craft.list.find((q) => Vector3.Distance(q.pos.subtract(q.move).add(went), ship.pos) < 20000), rel = c?.move.subtract(went); if (c && rel.length() < 1e6) { ship.pos = ship.pos.add(rel); camAbs = camAbs.add(rel); } }
}
// The place marked on the map. The autopilot can fly to it like to a planet.
const mark = { name: '', mark: true, on: false, lon: 0, lat: 0, dir: UP.clone(), R: 0, def: { type: 'mark' }, landable: false, facts: '', get pos() { return home.pos.add(toWorld(home, this.dir).scale(Math.max(home.R, home.ground(this.dir).r))); } };
const markBeam = MeshBuilder.CreateCylinder('markBeam', { height: 1, diameterTop: 1, diameterBottom: 0.3, tessellation: 12, cap: Mesh.NO_CAP }, scene); markBeam.material = mat(scene, 'markBeam', '#000000', { emit: '#ff9a3c', alpha: 0.3 }); markBeam.rotationQuaternion = new Quaternion(); markBeam.setEnabled(false);
function drawMark(focus) {
  const p = mark.on && !sysId ? mark.pos : null, d = p ? Vector3.Distance(camAbs, p) : 1e12; markBeam.setEnabled(d < 4e5 && d > 25); if (d >= 4e5) return;
  const wide = Math.max(2, d * 0.005), tall = Math.max(400, d * 0.35); markBeam.scaling.set(wide, tall, wide); markBeam.position = p.add(mark.dir.scale(tall / 2)).subtract(focus); markBeam.rotationQuaternion = look(tangent(FWD, mark.dir), mark.dir);
}
const life = new Life(scene, {
  saved: opts.seen,
  found: (name, n) => { opts.seen = [...life.seen]; keep(); say(`${name} found`, `Life found ${n} of ${SPECIES.length - 1}`, 3500); sound.chime(); },
  contact: (() => { const met = new Set(); return (n) => { if (met.has(n)) return; met.add(n); say('First contact', `The ${n}s come over to look at you`, 6000); }; })(),
});
const volcanoes = new Volcanoes(scene, home, await fetch('/data/volcanoes.json').then((r) => r.json()).catch(() => []), {
  load: (d) => within(elevation.region(d), 9000), rumble: (k) => { sound.tone(48, 0, 2.6, 0.5 * k, 'sawtooth', 22); shakeAmt = Math.max(shakeAmt, 0.3 * k * k); },
  near: (v) => say(v.name, `${v.active ? 'Active volcano' : 'Volcano'}, ${tall(v.h)} high. ${v.last === null ? 'Nobody knows when it last erupted' : `Last known eruption: ${v.last < 0 ? `${-v.last} BC` : v.last}`}`, 6000),
});
const aurora = MeshBuilder.CreateSphere('aurora', { diameter: 2, segments: 32 }, scene), MAG = lonLat(-72.7, 80.7); aurora.scaling.setAll((home.R + 400e3) * 1.02); aurora.material = auroraMaterial(scene, home.def); aurora.material.backFaceCulling = true; aurora.material.cullBackFaces = false; aurora.material.setVector3('uMag', MAG); aurora.alphaIndex = 3; aurora.alwaysSelectAsActiveMesh = true; aurora.isPickable = false; aurora.setEnabled(false); const lights = new Lights(scene, aurora.material);
const signs = new Signs(scene, home, streets, city), shops = new ShopSigns(scene, home, city);
// Stations: a sign in the street, and E to go down to the platform and up again.
const stopSpot = (s) => { if (s.dir) return s.dir; const p = city._at(s.d); if (!p || !city.tiles.has(p.x * (2 ** 14) + p.y)) return null; const u = s.d, e = new Vector3(-u.z, 0, u.x).normalize(), n = Vector3.Cross(e, u); for (let k = 0; k < 500; k++) { const a = k * 2.4, w = Math.sqrt(k) * 5 / home.R, d = u.add(e.scale(Math.cos(a) * w)).add(n.scale(Math.sin(a) * w)).normalize(); if (!home.blocked(d) && streets.kind(d) !== 2 && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => !city.inside(d.add(e.scale(a * 4 / home.R)).add(n.scale(b * 4 / home.R)).normalize()))) return s.dir = d; } return s.dir = u; };
const stopSigns = new Signs(scene, home, { signs: (d, far) => [...tunnels.stations(), ...rails.stations()].filter((s) => Vector3.DistanceSquared(s.d, d) < ((far + 60) / home.R) ** 2 && (!s.out || rails.platform(s)) && (s.out && !s.at.up || stopSpot(s))).map((s) => (s.sign ??= { dir: s.out && !s.at.up ? s.at.sign : s.dir, name: (s.tram ? 'Tram · ' : s.metro ? 'Metro · ' : 'Station · ') + s.name, along: (s.out ? s.at : tunnels.platform(s)).along })) }, { inside: () => false }, '#b3261e', 1.35);
const nearStop = () => { if (mode !== 'foot' || car?.on || ride || player.planet !== home || !playing) return null; const v = player.pos.subtract(home.pos), l = v.length(), d = v.scale(1 / l), t = tunnels.at(d, l + 0.5), below = !!t && !t.open && t.g - l > 3; let best = null; for (const s of tunnels.stations()) { if (Vector3.DistanceSquared(s.d, d) > (190 / home.R) ** 2) continue; const e = below ? Vector3.Distance(v, (s.at ??= tunnels.platform(s)).d.scale(s.at.r)) : stopSpot(s) ? Vector3.Distance(d, s.dir) * home.R : 1e9; if (e < (below ? 45 : 11) && (!best || e < best.e)) best = { s, e, below }; }
  if (!below) for (const s of rails.stations()) { if (!s.at?.up || Vector3.DistanceSquared(s.d, d) > (190 / home.R) ** 2) continue; const high = l > home.ground(d).r + 2.5, e = high ? Vector3.Distance(v, s.at.d.scale(s.at.r)) : stopSpot(s) ? Vector3.Distance(d, s.dir) * home.R : 1e9; if (e < (high ? 45 : 11) && (!best || e < best.e)) best = { s, e, below: high }; } return best; };
function useStop({ s, below }) { const at = below ? { d: s.dir ?? stopSpot(s) ?? s.d, along: s.at.along } : (s.at ??= tunnels.platform(s)), r = below ? home.ground(at.d).r : at.r, f = tangent(at.along, at.d); Object.assign(player, { up: at.d.clone(), pos: home.pos.add(at.d.scale(r + 0.1)).add(f.scale(below ? 1.8 : 0)), v: Vector3.Zero(), vr: 0, heading: f, face: f, grounded: true, chute: false }); say(s.name, below ? 'Back in the street' : s.out ? 'Wait for a train, or press E to go down' : 'Walk along the tracks, or press E to go up', 3000); }
let roofed = false; // under a bridge it stays dry
// The eye gets used to the dark, and the Moon lights the night as much as its shape and height allow.
const moonDir = new Vector3(), moonU = new Vector4(); const night = new NightSky(), shine = new Vector4(); let shining = false; let dusk = 0, moonGain = 0, moonK = 0, eveningSet = 0; const AMB = home.def.atmo.amb, ambNow = new Vector3(...AMB);
function evening(u, h, dt) {
  const s = dot(u, home.sun), air = Math.exp(-Math.max(0, h) / 25000), moon = systems[0].find((b) => b.name === 'Moon'); dusk = smooth(0.12, -0.1, s) * air; moonDir.copyFrom(moon.pos).subtractInPlace(camAbs).normalize();
  const full = (1 - dot(moonDir, home.sun)) / 2; moonK = full ** 3.5 * smooth(-0.01, 0.2, dot(u, moonDir)) * smooth(-0.03, -0.16, s) * air * (0.03 + 0.97 * sunFree(moon, moon.pos)); moon.gain = 1 + 5 * (1 - sunFree(moon, moon.pos)) * smooth(-0.03, -0.16, s) * air; moonU.set(moonDir.x, moonDir.y, moonDir.z, moonK * 0.085);
  ambNow.set(...AMB).scaleInPlace(1 + dusk * 1.3); if (eveningSet !== earthAir.length) { eveningSet = earthAir.length; for (const m of earthAir) { m.setVector4('uMoon', moonU); m.setVector4('uCity', night.light); m.setVector3('uAmb', ambNow); } } for (const m of earthAir) m.setFloat('uE', 9 * (1 + dusk * 4));
  // Sunlight that the Earth throws on the dark part of the Moon: strongest at a thin crescent, when the Moon sees a nearly full Earth.
  { const e = toLocal(moon, home.pos.subtract(moon.pos).normalize()), lit = (1 + dot(home.sun, moon.pos.subtract(home.pos).normalize())) / 2; shine.set(e.x, e.y, e.z, 0.028 * lit ** 1.5); if (!shining) { shining = true; for (const m of moon.materials) m.setVector4('uMoon', shine); } }
  const g = 0.85 * (1 + 3 * smooth(0.02, -0.12, s) * air); if (Math.abs(g - moonGain) > 0.01) { moonGain = g; for (const m of moon.materials) m.setVector4('uLook', { x: 1, y: moon.def.sat, z: g, w: 0 }); } // a dark-adapted eye sees the Moon dazzling white
}
let unsure = false; // the ship was parked before the map of rivers had arrived
let walled = 0; // seconds inside a building that arrived late, on top of you
let hidden = 0; // how total an eclipse of the Sun is
function updateEarth(dt, focus, body) {
  if (playing && mode === 'foot' && body === home && !sysId && !car?.on && !ride) {
    const v = player.pos.subtract(home.pos), r = v.length(), d = v.scale(1 / r); walled = city.inside(d, r + 1) ? walled + dt : 0;
    if (walled > 0.12) { walled = 0; const s = openSpot(d, player.heading); if (s) { player.up = s.d; player.pos = home.pos.add(s.d.scale(s.g.r)); player.heading = tangent(player.heading, s.d); player.vr = 0; } }
  }
  if (unsure && playing && !dive) {
    const d = ship.pos.subtract(home.pos).normalize(); if (!ship.landed || ship.body !== home) unsure = false;
    else if (streets.known(d)) { unsure = false; if (soaked(d)) { clearSpot(mode === 'foot' && (car?.on || !!ride || Vector3.Distance(player.pos, ship.pos) > 60)); say('Moved to dry land', 'The map of the river arrived late', 3500); } }
  }
  const e = camAbs.subtract(home.pos), l = e.length(), u = e.scale(1 / l), h = l - home.R, on = !sysId && !ship.dead && !warp;
  const show = World.aurora && on && l < home.R * 14 && lights.on && (h > 340e3 || dot(u, home.sun) < 0.12 && lights.near(u)); if (on) lights.update(dt); seaIce.update(dt, on); if (on && playing && body === home) stir(); sea.update(playing ? dt : 0, camAbs, focus, on && body === home, clock.t); aurora.setEnabled(show); if (show) { aurora.position = home.pos.subtract(focus); setAir(aurora.material, home, u, h); }
  { if (!opened) weather.map = 0.5; const live = on && body === home, foot = mode === 'foot', here = live && playing; weather.update(dt, u, h, focus, foot ? player.up : u, smooth(-0.14, 0.3, dot(u, home.sun)), on, here, shade > 0.4 || !!ride || (roofed = frame % 12 ? roofed : foot && city.roof(player.up, 1e9) > Vector3.Distance(player.pos, home.pos) + 2.5), home.sun); methaneRain(dt, body, focus, on && playing); evening(u, h, dt); night.update(dt, u, h, dot(u, home.sun), moonK, hidden, World.cityGlow);
    if (here && foot && !ride && sea.flow.lengthSquared() > 1e-4 && (car?.on ? car.T.water && car.grounded : player.swim)) { // the current carries boats and swimmers, but not onto land
      const v = sea.flow.scale(dt), to = player.pos.add(v).subtractInPlace(home.pos).normalize(); if (home.ground(to).liquid) { player.pos.addInPlace(v); if (car?.on && car.pos !== player.pos) car.pos.addInPlace(v); } }
    if (here && sea.icy > 0.02 && !ride) for (const p of new Set([foot && (!car?.on || car.grounded) ? player.pos : null, car && (!car.on || car.grounded) ? car.pos : null, ship.landed ? ship.pos : null])) { if (!p) continue; const q = p.subtract(home.pos), l = q.length(), g = home.ground(q.scale(1 / l)); if (g.ice && l - g.r < 4) p.addInPlace(seaIce.move.scale(dt)); } // whatever stands on the ice goes with it
    if (here && ship.landed && sea.flow.lengthSquared() > 1e-4) { const q = ship.pos.subtract(home.pos), l = q.length(), v = sea.flow.scale(dt), g = home.ground(q.scale(1 / l)); if (g.liquid && l - g.r < 4 && home.ground(q.addInPlace(v).normalize()).liquid) ship.pos.addInPlace(v); } // a ship on the water goes with the current
    if (here && foot) { const r = Vector3.Distance(player.pos, home.pos), v = weather.blow(r - home.ground(player.up).r).scale(dt); if (player.chute) player.pos.addInPlace(v); else if (car?.on && !car.grounded && ['balloon', 'plane'].includes(car.type)) { car.pos.addInPlace(v); if (car.pos !== player.pos) player.pos.addInPlace(v); } } }
  volcanoes.update(dt, camAbs, focus, World.volcanoes && on && playing); const names = World.signs && on && h < 1200 && body === home; signs.update(u, focus, frame, names); stopSigns.update(u, focus, frame, names); shops.update(u, Vector3.Distance(camAbs, home.pos), focus, frame, names);
  if (playing && mode === 'foot' && body === home && volcanoes.hot(player.pos.subtract(home.pos)) && (player.grounded || car?.on && car.alt < 2)) { if (car?.on) crash('Lava is about 1,100 °C. Nothing drives through that'); else { player.vr = 8; player.grounded = false; sound.thud(); say('Lava!', 'About 1,100 °C. Your boots say no', 2500); } }
}
/** What the map says about a direction from the centre of the Earth. */
let placeKey = '', placeInfo = null, road = '';
const placeOf = (d) => { const [lon, lat] = lonLatOf(d.x, d.y, d.z), p = places.at(lon, lat), c = places.near(lon, lat, 40, 1)[0]; return { lon, lat, continent: p.continent, town: c && c.d < 1.2 + Math.sqrt(c.pop) * 0.14 }; };
const BIG = [['Europe', 15, 50], ['Asia', 90, 45], ['Africa', 20, 6], ['North America', -100, 44], ['South America', -60, -14], ['Oceania', 134, -25], ['Antarctica', 60, -82], ['Pacific Ocean', -150, 5], ['Atlantic Ocean', -38, 22], ['Indian Ocean', 78, -20], ['Arctic Ocean', 0, 87]].map(([name, lon, lat]) => ({ name, lon, lat, big: true }));
const tags = Array.from({ length: 12 }, () => { const el = document.createElement('div'); el.className = 'lab city'; el.style.display = 'none'; $('labels').append(el); return el; });
let tagged = [], drawnMark = null;
function updatePlaces(here, pos, hh, v) {
  const on = here === home && hh < 6e7 && !ship.dead && !warp; if (!on) { write('local', ''); tags.forEach((t) => { t.style.display = 'none'; }); return; }
  const d = pos.subtract(home.pos).normalize(), [lon, lat] = lonLatOf(d.x, d.y, d.z), key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  if (key !== placeKey || frame % 60 === 0) { placeKey = key; placeInfo = { ...places.at(lon, lat), city: places.near(lon, lat, 300, 1)[0] }; if (playing && hh < 3000 && placeInfo.land && !opts.visited.includes(placeInfo.name)) { opts.visited.push(placeInfo.name); keep(); } tagged = hh > 1.2e6 ? BIG : places.near(lon, lat, clamp(hh / 1000 * 3, 60, 1500), 40).sort((a, b) => b.pop - a.pop).slice(0, 7); }
  if (frame % 15 === 0) road = (mode === 'foot' || ship.landed) && hh < 9000 ? streets.street(d) : ''; const p = placeInfo; if (hh >= 3e6) write('local', ''); else if (frame % 6 === 0) write('local', [road, p.name, p.area, `${clockAt(lon)} sun time`, p.city && hh < 4e5 ? `${p.city.name} ${fmt(p.city.d * 1000)}` : '', clock.rate > 1 ? `time ×${clock.rate}` : ''].filter(Boolean).join(' · '));
  const cam = camAbs.subtract(home.pos), cr = cam.length(), cu = cam.scale(1 / cr), lim = home.R / Math.max(cr, home.R + 1);
  tags.forEach((el, i) => {
    const q = tagged[i], dir = q && (q.dir ??= lonLat(q.lon, q.lat)); if (!q || q.name === drawnMark || dot(dir, cu) < lim - 0.0006 + (q.big ? 0.12 : 0)) { el.style.display = 'none'; return; }
    const at = home.pos.add(dir.scale(home.R + (q.big ? 0 : 200))).subtract(camAbs), z = dot(at, v.Fw), x = v.w / 2 + dot(at, v.R) / z * v.f, y = v.h / 2 - dot(at, v.U) / z * v.f; if (z <= 0 || x < 30 || x > v.w - 190 || y < 90 || y > v.h - 140) { el.style.display = 'none'; return; }
    el.style.display = ''; el.className = 'lab city' + (q.big ? ' big' : ''); el.style.transform = `translate(${x + 12}px,${y - 10}px)`; const text = q.big ? q.name : hh < 4e5 ? `${q.name} ${fmt(at.length())}` : q.name; put(el, text);
  });
}

// ---------- HUD ----------
const labels = [...systems.flat(), ...crystals, ...craft.list, ...[...spotsOf.values()].flat(), mark, null].map((b) => { const el = document.createElement('div'); el.className = 'lab' + (b?.crystal ? ' cry' : b?.mark ? ' mark' : ''); $('labels').append(el); return { b, el, off: false, hide() { if (!this.off) { this.off = true; el.style.display = 'none'; } } }; });
const FAMOUS = ['Proxima Centauri', 'Sirius', 'Vega', 'Betelgeuse', 'Milky Way', 'Large Magellanic Cloud', 'Andromeda Galaxy', 'Whirlpool Galaxy', 'Messier 87'];
const listed = () => { if (sysId) { if (!deep.list || frame - deep.listAt > 90 || target?.cosmic && !deep.list.includes(target)) { deep.listAt = frame; deep.list = cosmos.around(deepAt()); if (target?.cosmic && !deep.list.includes(target)) deep.list.splice(1, 0, target); } return deep.list; } const s = star(), far = (b) => { const P = b.def.moonOf && byName(b.def.moonOf); return P ? far(P) + Vector3.Distance(b.pos, P.pos) / 1e6 : Vector3.Distance(b.pos, s.pos); }; return bodies.filter((b) => b !== s).map((b) => [far(b), b]).sort((a, b) => a[0] - b[0]).map((q) => q[1]).concat(s, mark.on ? [mark] : [], craft.list.filter((c) => !c.minor), cosmos.ready ? FAMOUS.map((n) => cosmos.named(n)).filter(Boolean) : [], target?.cosmic && !FAMOUS.includes(target.name) ? [target] : []); };
function updateNav() {
  const list = listed(), near = mode === 'ship' ? ship.body : player.planet; if (!list.includes(target) && !target?.cosmic && target?.body !== near) target = near === home || !list.includes(near) ? list[0] : near;
  const pos = mode === 'ship' ? ship.pos : player.pos, far = (b) => fmt(Math.max(0, Vector3.Distance(b.pos, pos) - (b.galaxy ? 0 : b.R))), here = mode === 'ship' ? ship.body : player.planet, up = pos.subtract(home.pos), hh = up.length() - home.R;
  // Near the ground: real places around you. In space: planets, stars and stations.
  if (here === home && hh < 4e5) {
    const d = up.normalize(), [lon, lat] = lonLatOf(d.x, d.y, d.z), arc = (dir) => Math.acos(clamp(dot(dir, d), -1, 1)) * home.R, v = volcanoes.near?.v ?? volcanoes.list.reduce((a, b) => (b.h > 0 && dot(b.dir, d) > (a ? dot(a.dir, d) : -2) ? b : a), null);
    spots = [mark.on && { name: mark.name, go: mark, far: fmt(arc(mark.dir)), kind: 'mark' }, ...places.near(lon, lat, 2500, 14).filter((q) => !(mark.on && q.name === mark.name)).slice(0, mark.on ? 3 : 4).map((q) => ({ name: q.name, lon: q.lon, lat: q.lat, far: fmt(q.d * 1000), kind: 'city' })), v && !(mark.on && v.name === mark.name) && { name: v.name, lon: v.lon, lat: v.lat, far: fmt(arc(v.dir)), kind: 'volcano' }, ...['Moon', 'Space Station'].map((n) => list.find((b) => b.name === n)).filter(Boolean).map((b) => ({ name: b.name, go: b, far: far(b), kind: b.craft ? 'craft' : 'world' }))].filter(Boolean);
  } else if (spotsOf.has(here) && Vector3.Distance(here.pos, pos) - here.R < Math.min(4e5, here.R)) {
    const d = toLocal(here, pos.subtract(here.pos).normalize()), all = spotsOf.get(here).map((q) => ({ q, a: Math.acos(clamp(dot(q.dir, d), -1, 1)) * here.R })).sort((a, b) => a.a - b.a), l = all.slice(0, 6), c = crystals.find((q) => q.planet === here && !q.taken); if (target?.body === here && !l.some((q) => q.q === target)) l[5] = all.find((q) => q.q === target);
    spots = [...l.map(({ q, a }) => ({ name: q.name, go: q, far: fmt(a), kind: 'city' })), ...[here, here.def.moonOf ? byName(here.def.moonOf) : null, here.def.moonOf === 'Earth' ? null : home].filter(Boolean).map((b) => ({ name: b.name, go: b, far: far(b), kind: 'world', gem: b === here && !!c }))];
  } else { const l = list.indexOf(target), from = Math.floor(l / 9) * 9; spots = list.slice(from, from + 9).map((b) => ({ name: b.name, go: b, far: far(b), kind: b.mark ? 'mark' : b.craft ? 'craft' : b.def.type === 'sun' || b.galaxy ? 'star' : 'world', gem: crystals.some((q) => q.planet === b && !q.taken) })); }
  $('nav').replaceChildren(...spots.map((q, i) => { const e = document.createElement('div'), n = document.createElement('kbd'), t = document.createElement('b'), s = document.createElement('span'); e.className = `${q.kind}${q.go && q.go === target ? ' on' : ''}`; n.textContent = i + 1; t.textContent = q.name + (q.gem ? ' ◆' : ''); s.textContent = q.far; e.append(n, t, s); return e; }));
  $('navkeys').innerHTML = target && touch.on ? `<button data-code="KeyJ">Fast travel</button>${mode === 'ship' ? '<button data-code="KeyF">Fly there</button>' : ''}` : target ? '<kbd>J</kbd> Fast travel' + (mode === 'ship' ? ' <kbd>F</kbd> Fly there' : '') : '';
}
let spots = [];
function pickSpot(i) { const q = spots[i]; if (!q) return; if (q.go) target = q.go; else setMark(q); sound.click(); updateNav(); }
function fastTravel() { if (warp || !target) return; if (target === mark) { if (mark.on) { pause(); travel([mark.name, mark.lon, mark.lat]); } } else jump(target); }
// The speedometer. Cars and planes have an even scale; the ship's grows by a factor of a hundred per step, from walking pace to light speed.
let dialKey = ''; const DIAL = 270;
function drawDial(marks) {
  const k = marks.join(); if (k === dialKey) return; dialKey = k; const n = marks.length - 1; let h = '';
  for (let i = 0; i <= n * 4; i++) { const a = (-225 + DIAL * i / n / 4) * Math.PI / 180, big = i % 4 === 0, c = Math.cos(a), s = Math.sin(a); h += `<line x1="${100 + c * (big ? 60 : 66)}" y1="${100 + s * (big ? 60 : 66)}" x2="${100 + c * 71}" y2="${100 + s * 71}" class="${big ? 'big' : ''}"/>`; if (big) h += `<text x="${100 + c * 48}" y="${104 + s * 48}">${marks[i / 4]}</text>`; }
  $('ticks').innerHTML = h;
}
function dial(value, unit, k, marks) { drawDial(marks); needleTo = clamp(k, 0, 1); write('speed', value); write('unit', unit); }
/** The needle glides in every frame, the numbers change less often. */
function swing() { if (Math.abs(needleTo - needle) < 1e-4) return; needle += (needleTo - needle) * 0.25; $('needle').style.transform = `rotate(${-135 + DIAL * needle}deg)`; $('arc').style.strokeDashoffset = 100 - needle * 100; $('flight').classList.toggle('fast', needle > 0.8); }
let hudAt = 0, hudKey = '';
let needle = 0.01, needleTo = 0, // not 0, so it is put in place once
  helpFor = '', helpUntil = 0;
const farLabel = labels[labels.length - 1];
function updateHud() {
  const inShip = mode === 'ship', q = camera.rotationQuaternion, Fw = rot(FWD, q), U = rot(UP, q), R = rot(RIGHT, q), w = innerWidth, h = innerHeight, f = h / 2 / Math.tan(camera.fov / 2), here = inShip ? ship.body : player.planet, low = !inShip || ship.alt < here.R;
  const crystal = crystals.find((c) => !c.taken && c.planet === here), goal = ship.nav && inShip ? target : target === mark && mark.on && here === home ? mark : low && crystal ? crystal : inShip ? target : null;
  farLabel.b = target?.cosmic && inShip ? target : null;
  for (const L of labels) {
    const { b } = L, cry = b?.crystal; if (!b || b !== goal && (cry ? b !== crystal : b.body ? b.body !== here : b.mark ? !b.on : b.craft && !inShip)) { L.hide(); continue; } // asked first, because where a place on the ground is takes long to work out
    const d = b.pos.subtract(camAbs), z = dot(d, Fw), len = d.length(), hid = ship.dead || warp > 0;
    let show = !hid && (b.cosmic ? true : b.of && b.of === target ? false : b.mark ? b.on && !sysId && (here === home || inShip && b === target) : cry ? b === crystal && len < here.R * 4 : (b.craft ? !sysId && inShip && (b === target || len < (b.minor ? 4e5 : 3e6)) : b.body ? b.body === here && len < 4e5 : bodies.includes(b) && inShip && (!b.def.small || b === target || b.R / len > 4e-4)) && !(b === here && len < b.R * 2.2) && !(sysId && b === here && len > 0.05 * LY)) && (z > 0 || b === goal);
    if (show && b !== goal && !cry && !b.mark && b !== here) { const o = here.pos.subtract(camAbs), t = dot(o, d) / len; if (t > 0 && t < len && o.lengthSquared() - t * t < here.R * here.R) show = false; }
    if (show && !cry && b.name === 'Moon' && b !== goal && len > 5e10) show = false;
    if (!show) { L.hide(); continue; }
    let x = w / 2 + dot(d, R) / z * f, y = h / 2 - dot(d, U) / z * f;
    if (z <= 0 || x < 30 || x > w - 190 || y < 80 || y > h - 140) {
      if (b !== goal) { L.hide(); continue; }
      let dx = dot(d, R), dy = -dot(d, U); const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m; const k = Math.min((w / 2 - 250) / Math.max(1e-3, Math.abs(dx)), (h / 2 - 150) / Math.max(1e-3, Math.abs(dy))); x = w / 2 + dx * k; y = h / 2 + dy * k;
    }
    if (L.off) { L.off = false; L.el.style.display = ''; } L.el.style.transform = `translate(${x + 12}px,${y - 10}px)`; const text = `${b.name} ${fmt(cry ? len : Math.max(0, len - (b.craft || b.body || b.galaxy ? 0 : b.R)))}`; put(L.el, text); L.el.classList.toggle('goal', b === goal);
  }
  movers.label((p) => { const d = p.subtract(camAbs), z = dot(d, Fw); if (z <= 0) return null; const o = home.pos.subtract(camAbs), n = d.length(), t = dot(o, d) / n; if (t > 0 && t < n && o.lengthSquared() - t * t < home.R * home.R) return null; const x = w / 2 + dot(d, R) / z * f, y = h / 2 - dot(d, U) / z * f; return x < 30 || x > w - 230 || y < 60 || y > h - 120 ? null : [x, y]; }, !sysId && !ship.dead && !(warp > 0) && !ride);
  const pos = inShip ? ship.pos : player.pos, off = pos.subtract(here.pos), out = off.length(), hh = out - radiusOf(here, off.scale(1 / out)), a = here.air(hh), far = hh > here.R * 1.2;
  drawnMark = mark.on ? mark.name : null;
  updatePlaces(here, pos, hh, { w, h, f, Fw, U, R });
  if (frame % (Q.lite ? 12 : 6) === 0) drawMini(here, pos, hh);
  if (inShip) $('reticle').firstElementChild.style.transform = `translate(${ship.sx * 55}px,${ship.sy * 55}px)`; swing();
  // The texts: about 16 times a second, at once when you do something else.
  const now = performance.now(), key = `${mode}${ship.landed}${ship.dead}${!!ship.nav}${ship.auto}${!!car?.on}${!!ride}${warp > 0}${ship.warn}${here.name}`; if (key === hudKey && now - hudAt < 60) return; hudKey = key; hudAt = now;
  write('life', `${life.seen.size}/${SPECIES.length - 1}`);
  write('place', far ? (sysId ? deepPlace(hh) : 'Solar system') : here.name + (here.layer ? `, ${here.layer(hh)}` : ''));
  const T = a.P > 1 ? a.T : inShip ? ship.outside : here.def.surfaceT?.[1] ?? 250;
  const wx = here === home && !far ? weather.air(hh) : null; let env = inShip && ship.rock > 0 ? (({ P, T, g, rho }) => `${earthInside(ship.rock).liquid ? 'Liquid iron' : ship.rock > 5.15e6 ? 'Solid iron' : 'Rock'} · ${fmtP(P)} · ${degC(T)} · ${(rho / 1000).toFixed(1)} × water · ${g.toFixed(2)} m/s² gravity`)(earthInside(ship.rock)) : inShip && ship.deep > 0 ? `Sea water · ${fmtP(seaPressure(ship.deep))} · ${degC(seaWarmth(ship.deep, ocean.top(off.scale(1 / out))))} · ${zoneLight(ship.deep)}` : far ? 'Vacuum' : `${wx ? weather.text + ' · ' : here.dust > 1.5 ? 'Dust storm · ' : here.rain > 0.1 && hh < 20000 ? 'Methane rain · ' : ''}${fmtP(wx ? wx.pressure * 100 : a.P)} · ${degC(wx ? wx.temp + 273.15 : T ?? 250)} · ${(here.felt && a.P > 1 ? here.felt(off.scale(1 / out), out) : pullOf(here, off.scale(1 / out), out)).toFixed(2)} m/s² gravity`; if (here === home && !far) { const d = pos.subtract(home.pos).normalize(), c = lights.on ? lights.chance(d) : 0; if (c > 2) env += ` · ${d.y > 0 ? 'Northern' : 'Southern'} lights ${c}%`; if (hh < 3000 && sea.text && !(inShip && (ship.deep > 0 || ship.rock > 0)) && shore(d)) { env += ` · ${sea.text}`; tideNews(hh); } } write('env', env);
  write('crystals', `${crystals.filter((c) => c.taken).length}/${crystals.length}`);
  const riding = !inShip && car?.on; $('flight').hidden = !inShip && !riding; $('flight').classList.toggle('ride', !!riding); if (riding) { const [per, unit] = speedUnit('kmh'), top = car.T.boost * per, step = [2, 5, 10, 20, 25, 50, 100].find((s) => top / s <= 7) ?? 100, n = Math.ceil(top / step), v = Math.abs(car.speed) * per; dial(Math.round(v), unit, v / (n * step), Array.from({ length: n + 1 }, (_, i) => `${i * step}`)); write('alt', car.T.name + (car.alt > 2 ? ` · ${fmt(car.alt)} up` : '') + (car.stalled ? ' · Too slow, stalling' : '')); $('thr').style.width = (car.T.kind === 'plane' ? car.throttle : clamp(Math.abs(car.speed) / car.T.boost, 0, 1)) * 100 + '%'; } $('reticle').hidden = !inShip || ship.landed || !!ship.nav; $('fuel').style.opacity = !inShip && player.fuel < 0.99 ? 1 : 0; $('fuelbar').style.width = player.fuel * 100 + '%';
  if (inShip) {
    const sp = sysId ? ship.vel.length() : shown(ship), [num, ...unit] = fmtV(sp).split(' '), [lg, STEPS] = shipDial(sp); if (ship.drive && (ship.drive.t < CHARGE || sp < 0.1 * LY)) dial(ship.drive.t < CHARGE ? '…' : Math.cbrt(sp / C).toFixed(1), ship.drive.t < CHARGE ? 'charging' : 'warp', lg, STEPS); else dial(num, unit.join(' '), lg, STEPS); write('alt', warp ? 'Inside the event horizon' : ship.rock > 0 ? `${fmt(ship.rock)} under ground` : ship.deep > 0 ? `${fmt(ship.deep)} deep` : here.landable && ship.h < 1e9 ? `${fmt(Math.max(0, ship.alt - GEAR))} above ground` : ship.h < 0 ? `${fmt(-ship.h)} below the ${here.layer ? 'surface' : 'cloud tops'}` : sysId ? (ship.h > 0.05 * LY && deep.near?.inside < 9 && Math.hypot(...deepAt()) > 3e4 ? `${fmt(Vector3.Distance(deep.near.galaxy.pos, ship.pos))} from the middle of ${the(deep.near.galaxy)}` : `${fmt(ship.h)} from ${the(here)}`) : `${fmt(ship.h)} away`);
    $('thr').style.width = Math.abs(ship.throttle) * 100 + '%'; const mine = bySelf(); $('pace').hidden = !mine; if (mine) write('paceText', fmtV(opts.set));
    $('hull').style.width = ship.hull * 100 + '%'; $('hull').style.background = ship.hull < 0.5 ? '#ff5a3c' : '#8fd6a0';
    let info = `${ship.rock > 0 ? `${earthInside(ship.rock).layer} · ${dot(ship.vel, off) > 1 ? '' : `${fmt(home.R * 2 - ship.rock)} to the other side · `}` : ship.dig ? 'Digger on · ' : ''}${ship.deep > 0 ? `${seaZone(ship.deep)}${ship.landed ? '' : ` · floor ${fmt(Math.max(0, ship.alt - GEAR))} below`} · ` : ''}${degC(ship.temp)}${ship.shield > 0.5 ? ' · Shield on' : ''}${ship.turboK > 0.5 ? ' · Turbo' : ''}${ship.held && !ship.phys ? ' · Speed limited by air' : ''}${ship.safety ? '' : ' · Safety off'}`; if (ship.phys) info += `${ship.off ? ' · Engines off' : ''}${pilot.memo.hover ? ' · Hover' : ''}${pilot.memo.assist === false ? ' · Assist off' : ''}${pilot.memo.flaps ? ' · Flaps' : ''}${pilot.flight && pilot.flight.fuel < 27000 ? ` · Fuel ${Math.round(pilot.flight.fuel / 300)}%` : ''}`; else if (ship.coast && ship.rock > 0) info += ' · Engines off, falling'; else if (ship.coast && ship.deep > 0) info += ' · Engines off, floating up'; else if (ship.coast) { const R = Math.max(here.R * 0.9, out), G = pullOf(here, off.scale(1 / out), R); info += ` · Engines off, falling at ${G.toFixed(2)} m/s² · orbit here needs ${fmtV(Math.sqrt(G * R))}`; }
    if (!sysId && ship.ref === null && !ship.drive) info += ` · Around the Sun at ${fmtV(sunSpeed(ship))}`;
    if (here.def.type === 'hole' && ship.h < here.R * 40) info += ` · Time runs ${(1 / Math.sqrt(Math.max(1e-4, 1 - here.R / Math.max(here.R * 1.0001, here.R + ship.h)))).toFixed(2)}× slower`; write('hullText', info);
  }
  const warn = ship.warn && inShip ? { star: 'Hull overheating. Turn away from the star', burn: 'Hull overheating. Slow down', crush: 'Pressure too high. Climb now', sea: 'The water is crushing the hull. Go up', melt: 'The hull is melting. Turn safety on with X', venus: 'Heat is soaking into the hull' }[ship.warn] : '';
  const ask = ship.dead || warp ? '' : warn || (inShip ? (ship.landed ? (target === mark ? `F to fly to ${mark.name}, E to get out` : ship.onBed ? 'W to go' : home === here && home.ground(off.scale(1 / out)).liquid ? 'E to get out, Space to take off, C to dive' : 'Click or press E to get out, Space to take off') : ship.nav ? `Flying to ${the(ship.nav)}. S to cancel` : ship.rock > 0 ? '' : ship.auto || pilot.landing ? 'Landing. W to cancel' : ship.deep > 0 ? 'E to rest on the sea floor, Space to go up' : here.landable && ship.alt < here.R * 4 ? (target === mark ? `F to fly to ${mark.name}, E to land` : 'E to land') : `F to fly to ${the(target)}, R for warp`) : ride ? (ride.t.stop && !ride.t.stop.shut ? `E to get off at ${ride.t.stop.h.name}` : trains.coming(ride.t) ? `Next stop: ${trains.coming(ride.t)}` : '') : car?.on ? (Math.abs(car.speed) < 3 || car.alt > 4 ? (car.alt > 4 ? 'E to jump out' : 'E to get out') : '') : player.planet === home && (doorNow = frame % 6 ? doorNow : trains.door(player.pos.subtract(home.pos))) ? `E to get on the ${doorNow.t.tram ? 'tram' : 'train'}${trains.coming(doorNow.t) ? ` to ${trains.coming(doorNow.t)}` : ''}` : car && nearCar() ? `E to get on the ${car.T.name.toLowerCase()}` : byShip(player.pos) ? 'Click or press E to board' : (stopNow = frame % 6 ? stopNow : nearStop()) ? (stopNow.below ? `E to go ${stopNow.s.out ? 'down' : 'up'} to the street` : `E to go ${stopNow.s.out ? 'up' : 'down'} to ${stopNow.s.name}`) : '');
  touch.set(ship.dead ? 'dead' : inShip ? (ship.landed ? 'landed' : 'fly') : ride ? 'ride' : car?.on ? (car.T.kind === 'ground' ? 'drive' : car.T.kind === 'plane' ? 'plane' : 'hover') : 'foot'); if (touch.on) touch.prompt($('prompt'), ask); else write('prompt', ask);
  $('prompt').classList.toggle('bad', !!warn);
  const set = inShip ? (ship.rock > 0 ? 'W S Speed,Space Up,C Down,B Brake,Shift Boost,Z Engines off,M Map,H Keys' : ship.deep > 0 ? 'W S Speed,Space Up,C Down,B Brake,Shift Boost,E Rest on floor,Z Engines off,M Map,H Keys' : ship.landed ? 'Space Take off,E Get out,F Fly to place,M Map,H Keys' : ship.phys && !sysId ? 'W S Power,A D Roll,Space Up,C Down,U Hover,B Brake,Shift Boost,I Assist,Y Flaps,L Gear,R Warp,F Fly there,E Land,Z Engines off,H Keys' : `W S ${opts.pace === 'manual' ? 'Go,+ - Speed' : 'Speed'},A D Turn,B Brake,Shift Boost,R Warp,Q What is that,N Digger,E Land,Z Engines off,M Map,T Time,H Keys`) : car?.on ? { ground: `W S Go,A D Steer,Shift Faster,Space ${car.T.hop ? 'Hop' : 'Brake'}`, plane: 'W S Power,A D Turn,Space Nose up,C Nose down', hover: 'Space Up,C Down,W S Move,A D Turn' }[car.T.kind] + ',E Get out,G Vehicles,H Keys' : 'WASD Walk,Shift Run,Space Jump,G Vehicles,M Map,T Time,H Keys';
  if (set !== helpFor) { helpFor = set; if (helpUntil < 1e12 && helpUntil - performance.now() < 1e8) helpUntil = performance.now() + 14000; $('help').replaceChildren(...set.split(',').map((q) => { const w = q.split(' '), n = q.startsWith('W S') || q.startsWith('A D') || q.startsWith('+ -') ? 2 : 1, d = document.createElement('div'); for (const c of w.slice(0, n)) { const e = document.createElement('kbd'); e.textContent = c; d.append(e); } d.append(w.slice(n).join(' ')); return d; })); }
  $('help').classList.toggle('off', performance.now() > helpUntil); $('help').classList.toggle('all', helpUntil - performance.now() > 1e8); write('back', inShip ? '' : [car && !car.on && carGap() > 25 && carGap() < 1e6 ? `${car.T.name} ${fmt(carGap())}` : '', Vector3.Distance(player.pos, ship.pos) > 40 ? `Ship ${fmt(Vector3.Distance(player.pos, ship.pos))}` : ''].filter(Boolean).join(' · '));
}

/** Colour of sunlight after it crosses the air to height h (km), matching the planet shader. */
let shoreAt = null, isShore = false;
/** Is there sea here or within 250 m? */
function shore(d) {
  if (shoreAt && Vector3.DistanceSquared(d, shoreAt) < (25 / home.R) ** 2) return isShore; shoreAt = d.clone(); const e = tangent(UP, d), n = Vector3.Cross(d, e), wet = (q) => { const h = home.terrain.height(q.x, q.y, q.z); return tidal(h) >= 0 || home.ground(q).liquid; };
  return isShore = wet(d) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => wet(d.add(e.scale(a * 250 / home.R)).addInPlace(n.scale(b * 250 / home.R)).normalize()));
}
let tideTold = 0; // the Moon is only explained once per visit, where the sea moves a lot
function tideNews(h) {
  const q = sea.tide; if (tideTold || !q?.moon || q.swing < 2 || h > 300 || !playing || Math.abs(sea.gap[0]) > 0.05) return; tideTold = 1; const spring = q.moon.kind === 'spring', much = tall(q.swing, 1);
  say(spring ? 'Spring tide' : 'Neap tide', spring ? `${q.moon.moon === 'full Moon' ? 'Full' : 'New'} Moon: the Moon and the Sun pull together. The sea moves ${much} up and down here` : `Half Moon: the Moon and the Sun pull against each other. The sea moves ${much} up and down here`, 8000);
}
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']; let passing = null;
function satellites(dt, dim, onEarth, up) {
  const S = craft.sats, e = camAbs.subtract(home.pos), v = toLocal(home, e), on = !sysId && World.craft && e.length() < 3e7; S.tick(dt, opened && World.craft); S.lights(clock.t, [v.x, v.y, v.z], earthSun(), camera.position, dim, on && dim.dim > 0.02 && dim.limit > -4, (x, y, z) => toWorld(home, new Vector3(x, y, z)));
  const h = on && dim.limit > 0 && onEarth && playing && mode === 'foot' && !roofed && !ride && (weather.dim ?? 0) < 0.5 ? S.high : null; if (h && h !== passing) { const d = byStation(h).pos.subtract(player.pos), n = tangent(UP, up), a = Math.atan2(dot(d, Vector3.Cross(up, n)), dot(d, n)); say('Space Station', `It is passing over you now. Look ${COMPASS[Math.round(a / Math.PI * 4 + 8) % 8]} for a bright moving light`, 8000); } if (!on || h || !S.high) passing = h;
}
const byStation = (s) => craft.list.find((c) => c.id === s.id);
let eyes = null, seenEclipse = ''; // the world your eyes are used to, and the eclipse you were told about
function eclipses(body, open, up, mu) {
  if (sysId || !playing || body !== home || ship.alt > 100e3 && mode === 'ship') return; const moon = byName('Moon'), m = moon.pos.subtract(player.planet === home && mode === 'foot' ? player.pos : ship.pos).normalize(), what = open < 0.97 && mu > 0 ? 'sun' : dot(m, up) > 0.03 && sunFree(moon, moon.pos) < 0.9 ? 'moon' : ''; if (what === seenEclipse) return; seenEclipse = what;
  if (what) say(what === 'sun' ? 'Eclipse of the Sun' : 'Eclipse of the Moon', what === 'sun' ? 'The Moon is moving in front of the Sun' : 'The Moon is in the shadow of the Earth', 7000);
}
function sunColor(def, h, mu) {
  mu = bent(def, h, mu);
  const a = def.atmo, R = def.R / 1000, s = Math.sqrt(1 - mu * mu), tan = mu < 0 ? h - (R + h) * (1 - s) : 1e3, open = smooth(-0.0012 * R, 0.0004 * R, tan); if (!a || !a.ext && !a.ray) return [open, open, open];
  const chap = (X) => { const c = Math.sqrt(1.5708 * X); return mu >= 0 ? c / ((c - 1) * mu + 1) : 2 * c * Math.exp(Math.min(60, X * (1 - s))) - c / ((c - 1) * -mu + 1); };
  const T = tableT(def, h, mu); if (T) return T.map((x) => open * x);
  const r = a.HR * Math.exp(-h / a.HR) * chap((R + h) / a.HR), m = a.HM ? a.HM * Math.exp(-h / a.HM) * chap((R + h) / a.HM) : 0; return [0, 1, 2].map((i) => open * Math.exp(-a.ray[i] * r - (a.ext?.[i] ?? 0) * m));
}

// ---------- meteors ----------
const meteors = new Meteors(scene, {
  impact(d, size) {
    // Sound arrives after the flash, at 343 m/s. There is none without air.
    const air = (mode === 'ship' ? ship.body : player.planet).def.atmo; if (air) setTimeout(() => { sound.boom(); shakeAmt = Math.max(shakeAmt, clamp(500 / (d + 200), 0.1, 1)); }, d / 343 * 1000);
    say('Meteor impact', `${fmt(d)} away`, 3000); if (d < size * 26) { ship.hull = Math.max(0.1, ship.hull - 0.4); if (mode === 'foot') { player.vr = 9; player.grounded = false; } }
  },
  collide(size, v) {
    if (size > 16) { destroy('meteor', ship.body, v); return; }
    ship.hull -= 0.12 + size * 0.025; shakeAmt = 1; sound.boom(); if (ship.hull <= 0) destroy('meteor', ship.body, v); else say('Hit by a meteor', `Hull at ${Math.round(ship.hull * 100)}%`, 2500);
  },
});

/** Metro trains run while you are below ground, the others while you are outside. */
function moveTrains(dt) {
  const foot = mode === 'foot'; if (!foot) ride = null; if ((foot ? player.planet : ship.body) !== home || sysId || warp) { ride = null; trains.clear(); return; } const v = (foot ? player.pos : ship.pos).subtract(home.pos), l = v.length(), things = [v]; if (l > home.R + 11000 || !foot && ship.vel.length() > 600) { trains.clear(); return; } rails.update(v.scale(1 / l), l - home.R - Math.max(0, home.ground(v.scale(1 / l)).r - home.R), dt, frame); if (car && car.P === home) things.push(car.pos.subtract(home.pos)); trains.update(dt, v, l < home.R + 9000 && home.ground(v.scale(1 / l)).r - l > 3, things, ride);
}

// ---------- frame ----------
let stowed = 1, time = 0, frame = 0, shade = 0, stopNow = null, doorNow = null; const eh0 = (p) => Vector3.Distance(p, home.pos) - home.R;
function step(dt) {
  time += dt; frame++; moveSky(dt); if (frame % 30 === 7) skyOfDate();
  if (playing) {
    if (ship.dead) { ship.dead.t += dt; if (ship.dead.t > 0.8 && (pressed.has('Space') || pressed.has('Enter'))) respawn(); }
    if (warp > 0 && !dreaming) { warp = Math.min(1, warp + dt / 5.5); ship.vel.setAll(0); if (warp >= 1) { warp = 0; tunnel.setEnabled(false); destroy('hole', ship.body, 0); } }
    paceRun(dt);
    if (pressed.has('KeyT')) { clock.rate = { 1: 60, 60: 600, 600: 3600 }[clock.rate] ?? 1; say(clock.rate > 1 ? `Time ${clock.rate.toLocaleString('en')}× faster` : 'Normal time', '', 1800); }
    if (pressed.has('KeyM')) openMap();
    if (pressed.has('KeyG')) { pause(); show('garage'); }
    for (let i = 0; i < 9; i++) if (pressed.has(`Digit${i + 1}`)) pickSpot(i); if (pressed.has('KeyJ')) fastTravel();
    if (pressed.has('KeyH')) helpUntil = performance.now() < helpUntil ? 0 : performance.now() + 1e9;
    if (pressed.has('KeyE')) interact();
    if (mode === 'ship' && !ship.dead) {
      if (pressed.has('KeyV')) { cockpit = !cockpit; startBlend(); }
      if (pressed.has('Tab')) { const l = listed(); target = l[(l.indexOf(target) + (key('ShiftLeft', 'ShiftRight') ? l.length - 1 : 1)) % l.length]; sound.click(); }
      if (pressed.has('KeyZ') && !ship.landed) { if (ship.phys) enginesOff(!ship.off); else engines(!!ship.coast); }
      if ((key('KeyB') || pressed.has('KeyB')) && !ship.phys) { ship.coast = false; brake(); }
      if (pressed.has('KeyR') && !key('KeyB')) toggleDrive();
      if (pressed.has('KeyN')) digger();
      if (pressed.has('KeyQ')) lookAtIt();
      if (pressed.has('KeyF')) { endDrive(); ship.auto = false; ship.nav = ship.nav ? null : target; ship.safety = true; sound.click(); }
      if (pressed.has('KeyX')) { ship.safety = !ship.safety; say(ship.safety ? 'Safety on' : 'Safety off', ship.safety ? 'The ship slows for air and ground' : 'You can now burn up and crash', 3000); }
    }
    if (!warp) updateShip(dt, mode === 'ship'); moveTrains(dt); moveTraffic(dt); if (mode === 'foot') { if (ride && updateRide(dt)); else if (car?.on) updateCar(dt); else { updatePlayer(dt); car?.idle(dt); } }
  } else { if (!started) player.heading = rot(tangent(player.heading, player.up), Quaternion.RotationAxis(player.up, dt * 0.06)); astro.root.rotationQuaternion = look(player.face, player.up); astro.jets.forEach((j) => j.setEnabled(false)); }
  const debugKey = pressed.has('Backquote'); mx = my = 0; pressed.clear(); if (debugKey) flightDebug.toggle(); updateCamera(dt);

  // Floating origin: the focus is always drawn at (0,0,0), so precision stays high anywhere.
  const focus = mode === 'ship' ? ship.pos : player.pos, body = mode === 'ship' ? ship.body : player.planet;
  camera.position = camAbs.subtract(focus);
  shipModel.root.position = ship.pos.subtract(focus); shipModel.root.rotationQuaternion = ship.q; astro.root.position = player.pos.subtract(focus); if (frame % 10 === 0) astro.helmet(needsHelmet());
  if (car) { car.m.root.position = car.pos.subtract(focus); car.m.root.rotationQuaternion = car.q; car.m.root.setEnabled(car.P === body || Vector3.Distance(car.pos, focus) < 5000); if (car.on && mode === 'foot') { const s = car.seat(astro, time); astro.root.setEnabled(!!s); if (s) { astro.root.position = car.m.root.position.add(rot(s, car.q)); astro.root.rotationQuaternion = car.type === 'skate' ? car.q.multiply(Quaternion.RotationAxis(UP, 1.2)) : car.q; } } }
  trains.draw(focus); traffic.draw(focus); parked.draw(focus); impostors.update(); chute.setEnabled(mode === 'foot' && !!player.chute); if (player.chute) { chute.position = astro.root.position.add(player.up.scale(6.2)); chute.rotationQuaternion = look(player.face, player.up); }
  const rel = focus.subtract(body.pos), r = rel.length(), up = rel.scale(1 / r), hk = (r - radiusOf(body, up)) / 1000, S = star(), toSun = S.pos.subtract(focus), ds = toSun.length(), sunDir = toSun.scale(1 / ds), mu = dot(up, sunDir), a = body.def.atmo;
  const thick = a ? Math.exp(-Math.max(0, hk, !started || dive ? (Vector3.Distance(camAbs, home.pos) - home.R) / 1000 - 3 : 0) / (a.HR * 2.2)) : 0, day = smooth(-0.14, 0.35, mu), over = body.def.clouds?.cover && hk < body.def.clouds.alt ? 1 : 0, sc = body.def.type === 'rock' ? sunColor(body.def, Math.max(0, hk), mu) : [1, 1, 1], amb = a?.amb ?? [0.02, 0.02, 0.022];
  // How much of the Sun is free here, and how far the eye has opened to make up for it.
  const open = body.still ? 1 : sunFree(body, focus) * (body.def.type === 'rock' ? 1 : free(focus, body.pos, radiusOf(body, up))), used = body.still ? 1 : 1 + (Math.min(7, Math.max(open, 1e-3) ** -0.65) - 1) * (a ? thick : hk < 50 ? 1 : 0), light = daylight(body) * used * (sysId ? clamp(30 * AU * Math.sqrt(S.def.lum) / ds, 0.25, 1) : 1), total = body === home ? smooth(0.03, 0, open) * thick : 0;
  if (eyes !== body) { if (eyes) eyes.gain = 1; eyes = body; } body.gain = used; eclipses(body, open, up, mu);
  const deep = body.def.type === 'giant' ? smooth(20, -150, hk) : 0;
  // The colour of the star, and where its disc is seen: air bends the light up near the horizon.
  const hue = sysId ? hueOf(S.def) : starRGB, lift = bent(body.def, Math.max(-1, hk), mu) - mu, seen = lift ? sunDir.add(up.scale(lift)).normalize() : sunDir;
  sunLight.direction = seen.scale(-1); sunLight.position = seen.scale(250); sunLight.diffuse.set(sc[0] * hue[0], sc[1] * 0.97 * hue[1], sc[2] * 0.92 * hue[2]); sunLight.specular = sunLight.diffuse; const dull = body === home && hk < 14 ? weather.dim ?? 0 : body.rain && hk < 20 ? body.rain * 0.7 : 0; sunLight.intensity = 1.1 * light * open * (1 - over) * (1 - dull) * (1 - deep * 0.95);
  if (body === home && !sysId && moonK > 0.01 && mu < -0.03) { sunLight.direction = moonDir.scale(-1); sunLight.position = moonDir.scale(250); sunLight.diffuse.set(0.55 * hue[0], 0.68 * hue[1], hue[2]); sunLight.intensity = 0.09 * moonK * (1 - dull * 0.9); } // moonlight, with its own shadows
  const inside = mode === 'foot' && body === home ? tunnels.at(up, r + 0.5) : null, dark = inside ? !inside.open && r < inside.g - 2 : mode === 'foot' && body === home && r < home.ground(up).r - 3; shade += ((dark ? 1 : 0) - shade) * ease(5, dt); sunLight.intensity *= 1 - shade;
  ambient.direction = up; ambient.intensity = 1 - shade * 0.45 + (body === home ? weather.flash * (1 - shade) * 0.5 : 0); const k = light * (open * 0.97 + 0.03) * thick * day * (1 + over * 1.4 + dull * 0.5) * (body === home ? 1 + dusk * 1.3 : 1); ambient.diffuse.set(0.07 + (amb[0] * 1.1 + 0.12) * k * hue[0], 0.07 + (amb[1] * 1.1 + 0.1) * k * hue[1], 0.08 + (amb[2] * 1.1 + 0.03) * k * hue[2]); if (sysId) ambient.diffuse.set(Math.max(0.24, ambient.diffuse.r), Math.max(0.27, ambient.diffuse.g), Math.max(0.36, ambient.diffuse.b)); ambient.groundColor = ambient.diffuse.scale(0.5); // the glow of the galaxies, so that you can see your ship
  const nearGround = body.landable && (mode === 'foot' || ship.alt < 200), lamp = nearGround ? Math.max(shade * 0.5, 1 - smooth(-0.1, 0.12, mu)) : 0, nose = mode === 'ship' ? rot(FWD, ship.q) : player.heading;
  torch.intensity = lamp; torch.position = mode === 'ship' ? rot(new Vector3(0, -0.9, DIM.nose - 0.3), ship.q) : up.scale(2.2); torch.direction = nose.subtract(up.scale(0.18)).normalize();

  const camF = rot(FWD, camera.rotationQuaternion), ctx = { free: open, eye: used, cam: camAbs, focus, q: camera.rotationQuaternion.clone(), stars: starTurn(!!sysId) }; if (a && !sysId) { const m = Math.max(...sc, 1e-4); ctx.tint = Vector3.Lerp(Vector3.OneReadOnly, new Vector3(sc[0] / m, sc[1] / m, sc[2] / m), thick); }
  if (!sysId) { ctx.tint = (ctx.tint ?? Vector3.OneReadOnly).multiplyByFloats(...starRGB); if (body.def.bend) ctx.sky = { def: body.def, up, h: Math.max(-1, hk), boost: 1 / clamp((sc[0] + sc[1] + sc[2]) / 3, 0.2, 1) }; }
  for (const m of live) { m.setVector3('uCam', camera.position); m.setVector3('uFwd', camF); m.setFloat('uTime', time % 3600); }
  if (!sysId) {
    const e = camAbs.subtract(home.pos), l = e.length(), eh = l - home.R, d = e.scale(1 / l); if (eh < 6e6 && eh > -3000) photos.update(d, Math.max(0, eh), photoMats); if (eh > -3000) streets.update(d, eh, mode === 'ship' ? ship.vel.length() : car?.on ? Math.abs(car.speed) : 0);
    // Keep the exact ground under the ship and the player loaded.
    if (eh < 150e3 && eh > -20e3 && frame % 15 === 0) { elevation.region(d); if (mode === 'ship') elevation.region(ship.pos.add(ship.vel.scale(3)).subtract(home.pos).normalize()); }
  }
  { const a = Math.atan(Math.tan(camera.fov / 2) * Math.hypot(1, engine.getAspectRatio(camera))); ctx.view = { f: camF, c: Math.cos(a), s: Math.sin(a) }; }
  if (!sysId && body === home && eh0(focus) < 20000 && eh0(focus) > -3000) city.update(up, mode === 'ship' ? ship.alt : car?.on ? car.alt : 0, mode === 'ship' ? ship.vel.length() : 0, focus, camera.position, frame); else city.hide();
  if (!sysId && body === home && !(ship.rock > 3000 && mode === 'ship')) tunnels.update(up, eh0(focus), mode === 'ship' ? ship.vel.length() : 0, focus, frame, camAbs.subtract(home.pos).normalize()); else tunnels.hide();
  const onEarth = body === home && !sysId, veil = ctx.veil = onEarth && thick > 0.001 ? 1 - smooth(22, 110, hk) : 0; // 1 on the ground, 0 in space
  for (const b of bodies) b.update(ctx);
  if (frame % 30 === 1) nearMaps();
  if (frame % 30 === 2) { const fresh = scene.materials.filter((m) => !worn.has(m)); for (const m of fresh) worn.add(m); wear(fresh, probe); } // things made since the last look get the glint and sky of what they are made of
  if (frame % 4 === 0) probe.update({ up: [up.x, up.y, up.z], sunDir: [seen.x, seen.y, seen.z], h: Math.max(0, hk), R: body.def.type === 'sun' || body.def.type === 'hole' ? 0 : body.R / 1000, air: a?.amb ?? null, thick, sun: sc, star: hue, open: open * (1 - deep), over, ground: rockLight(body), dim: (1 - shade * 0.9) * (ship.deep > 0 && mode === 'ship' ? 0.2 : 1) });
  hidden = total; updateEarth(dt, focus, body);
  for (const m of body.materials ?? []) { m.setFloat('uLamp', lamp * 0.9); m.setVector3('uLampP', torch.position); m.setVector3('uLampD', torch.direction); m.setTexture('uShadow', shadows.getShadowMap()); m.setMatrix('uShadowM', shadows.getTransformMatrix()); m.setFloat('uShadowOn', Q.shadow && (nearGround || ship.alt < 300) ? 1 : 0); }
  const starlight = onEarth ? night.deep * 0.5 : 1 - 0.985 * thick * smooth(-0.22, 0.05, mu) - 0.35 * (a ? 0 : body.landable && hk < 50 ? day : 0); const eye = { limit: onEarth ? night.limit : SPACE, air: veil, up, dim: onEarth ? 1 : starlight, px: 2 * Math.tan(camera.fov / 2) / canvas.clientHeight }; { const band = drawDeep(ctx, starlight); sky.update(camera.position, starlight * band, ctx.stars, eye); }
  if (frame % 20 === 1) shadows.getShadowMap().renderList = [...casters, ...(car?.meshes ?? []), ...(city.casters ?? []), ...(Q.casters ? [...traffic.meshes, ...parked.meshes] : []), ...(Q.casters ? (body.propTiles ?? []).flatMap((n) => n.props ?? []) : [])];

  for (const c of crystals) {
    const on = !c.taken && c.sys === sysId && c.planet === body && hk < body.R / 1000 * 4; c.node.setEnabled(on); if (!on) continue; c.node.position = c.pos.subtract(focus); c.gem.rotation.y = time * 1.4; c.gem.position.y = 2 + Math.sin(time * 2) * 0.25;
    const d = Vector3.Distance(camAbs, c.pos), wide = Math.max(1.6, d * 0.004), tall = Math.max(260, Math.min(d * 0.5, body.R * 0.25)); c.beam.scaling.set(wide, tall, wide); c.beam.position.y = tall / 2;
  }
  // Under water: only what is in the water is drawn, and the light of the Sun fades with depth.
  { const sunk = mode === 'ship' && ship.deep > 0, day0 = new Vector3(sunLight.diffuse.r, sunLight.diffuse.g, sunLight.diffuse.b).scaleInPlace(sunLight.intensity * Math.max(0, mu > 0 ? 0.25 + 0.75 * mu : 0)).addInPlaceFromFloats(ambient.diffuse.r * 0.5, ambient.diffuse.g * 0.5, ambient.diffuse.b * 0.5), dark = smooth(60, 220, ship.deep || 0), eye = sunk ? 1.7 * Math.min(60, Math.max(seaLight(ship.deep)[2], 1e-6) ** -0.65) : 1, lampOn = sunk ? Math.max(dark, lamp) : 0;
    const lp = rot(new Vector3(0, -0.5, DIM.nose + 0.5), ship.q), wetEye = ocean.update(camAbs, focus, body === home && !sysId && sunk, { dir: sunDir, light: day0.scaleInPlace(eye), sky: new Vector3(ambient.diffuse.r, ambient.diffuse.g, ambient.diffuse.b).scaleInPlace(0.8), clear: open * (1 - dull) }, { on: lampOn, pos: lp, dir: nose.subtract(up.scale(smooth(70, 15, ship.alt) * 0.4)).normalize() });
    if (sunk) { const f = seaLight(ship.deep).map((q) => q * eye); sunLight.diffuse.r *= f[0]; sunLight.diffuse.g *= f[1]; sunLight.diffuse.b *= f[2]; sunLight.intensity *= 0.6; ambient.diffuse.set(ambient.diffuse.r * f[0] + 0.05 + lampOn * 0.12, ambient.diffuse.g * f[1] + 0.055 + lampOn * 0.14, ambient.diffuse.b * f[2] + 0.06 + lampOn * 0.15); ambient.groundColor = ambient.diffuse.scale(0.5); torch.intensity = lampOn; }
    const eye0 = camAbs.subtract(home.pos), el = eye0.length(), rocky = sunk || !(ship.rock > 0) || mode !== 'ship' ? false : ship.rock > 40 || el < home.ground(eye0.scale(1 / el)).r - 0.5, go = ship.vel.length() > 3 ? ship.vel.normalizeToNew() : nose;
    bore.update(dt, rocky && !wetEye, camera.position, go, Math.abs(dot(go, rot(UP, ship.q))) > 0.95 ? rot(RIGHT, ship.q) : rot(UP, ship.q), ship.vel.length(), ship.rock || 0);
    if (rocky) { const h = smooth(900, 4500, earthInside(ship.rock).T); sunLight.intensity = 0; ambient.diffuse.set(0.45 + h * 0.8, 0.36 + h * 0.5, 0.3 + h * 0.25); ambient.groundColor = ambient.diffuse; ambient.intensity = 1; torch.intensity = 0; }
    camera.layerMask = wetEye || rocky ? WET : DRYEYE;
    { const f = rot(FWD, ship.q); diving.update(playing ? dt : 0, ship.pos.add(f.scale(DIM.nose)), f, sunk && playing && body === home && !sysId && ship.deep > 2 && !(ship.rock > 0), { sun: sunDir, day: smooth(-0.1, 0.35, mu), clouds: weather.dim ?? 0, lamp: ship.deep > 25 || mu < 0 }); }
    const sky2 = ambient.diffuse, s = sunLight.intensity * 2.2; nearSea.update(playing || !started ? dt : 0, camAbs, focus, body === home && !sysId && !wetEye && !rocky, { sun: seen, sunColor: [sunLight.diffuse.r * s, sunLight.diffuse.g * s, sunLight.diffuse.b * s], skyTop: [sky2.r * 0.25, sky2.g * 0.45, sky2.b * 0.9], skyHorizon: [sky2.r * 0.7, sky2.g * 0.85, sky2.b * 1.1] }); }
  const forces = ship.phys ? pilot.flight : null, power = (group) => (forces ? forces.engines.reduce((a, e) => (e.group === group ? a + e.throttle : a), 0) / (group === 'main' ? 3 : 4) : 0), mains = power('main');
  const thrust = mode !== 'ship' || ship.landed || ship.dead ? 0 : !forces ? 0.35 + Math.abs(ship.throttle) * 1.6 + ship.boost * 2.2 : mains > 0.01 ? 0.35 + mains * 1.6 + ship.boost * 2.2 : 0;
  shipModel.vtol.forEach((n, i) => { const t = ship.landed || ship.dead || !forces ? 0 : forces.engines.filter((e) => e.group === 'lift')[i].throttle; n.setEnabled(t > 0.02); n.scaling.y = 0.4 + t * 4 * (0.9 + Math.random() * 0.2); });
  // Solar wings and radiators are for space: in air they fold away.
  stowed += ((ship.airNow?.rho > 1e-4 || ship.deep > 0 || ship.rock > 0 ? 1 : 0) - stowed) * ease(1.4, dt); shipModel.stow(stowed > 0.995 ? 1 : stowed < 0.005 ? 0 : stowed);
  entry(dt, focus);
  const burns = thrust > 0 && !Q.lite, shimmer = reentryFx.hazeOn && !Q.lite; if (burns !== hazy || shimmer !== heated) showHaze(burns, shimmer);
  shipModel.flames.forEach((f) => { f.air = clamp((ship.airNow?.P ?? 0) / 101325, 0, 1); f.setEnabled(thrust > 0 && !ship.dead); f.scaling.y = thrust * (0.85 + Math.random() * 0.3); });
  shipModel.gear.setEnabled(ship.landed || (forces ? forces.controller.gearDown : ship.auto && ship.alt < 400 || ship.body.landable && ship.alt < 18 && !(ship.rock > 0))); if (ship.landed && ship.afloat) shipModel.gear.setEnabled(false); shipModel.canopy.setEnabled(!(cockpit && blend >= 1));
  const gl = ship.dead || (ship.airNow?.rho > 0 && !(ship.rock > 0) && airOf(ship.body.def)) ? 0 : ship.glow ?? 0; shipModel.hull.emissiveColor.set(gl * 1.1, gl * 0.34, gl * 0.06); shipModel.dark.emissiveColor.set(gl * 0.8, gl * 0.18, 0.02 * gl);
  const hot = !ship.dead && ship.stag > 1100 ? smooth(1100, 2600, ship.stag) : 0;
  $('heat').style.opacity = clamp((mode === 'ship' ? Math.max(hot * 0.8, smooth(2000, 3400, ship.temp)) : 0), 0, 1);
  if (warp > 0 && !dreaming) { tunnel.setEnabled(true); tunnel.position = camera.position; tunnel.material.setFloat('uK', warp); }
  const lit = ship.drive?.t >= CHARGE && !ship.dead; ship.driveK += ((lit ? 1 : 0) - ship.driveK) * ease(lit ? 4 : 5, dt); streaks.setEnabled(ship.driveK > 0.02 && mode === 'ship');
  if (ship.driveK > 0.02) { streaks.position = camera.position; const sv = ship.vel.length() > 1 ? ship.vel.normalizeToNew() : rot(FWD, ship.q); streaks.material.setVector3('uDir', sv); streaks.material.setFloat('uAmt', ship.driveK); }
  const sh = Math.max(ship.shield, 0) * (ship.dead ? 0 : 1); shieldMesh.setEnabled(sh > 0.02 && !cockpit); shieldMesh.material.setFloat('uAmt', sh);
  if (body.def.type === 'sun' && hk < 0) sky.update(camera.position, 0, ctx.stars);
  if (body.def.type === 'sun') sunLight.intensity *= hk < 0 ? 0.5 : 1;
  meteors.update(dt, { film: World.meteors === 2, time: clock.t, pace: clock.rate, limit: onEarth ? night.limit - 4 * (weather.dim ?? 0) : -9, active: !!World.meteors && !sysId && playing && !ship.dead && !warp && !ship.drive, body, focus, up, h: hk * 1000, vel: mode === 'ship' ? ship.vel : player.v, speed: ship.vel.length(), forward: ship.vel.length() > 5 ? ship.vel.normalizeToNew() : rot(FWD, ship.q), inShip: mode === 'ship', air: !!a, cam: camAbs, q: ctx.q });
  farLights.update(bodies, camAbs, camera.position, eye, !sysId); craft.update(focus, !sysId, look); satellites(dt, eye, onEarth, up); drawMark(focus); { const e = camAbs.subtract(home.pos), l = e.length(); movers.update(dt, e.scaleInPlace(1 / l), l - home.R, focus, camera.position, started && !sysId && !ship.dead && !warp && l < home.R * 1.2, look, home.sun); }
  const on = playing || !started || !!dive, walker = mode === 'foot';
  life.update(on ? dt : 0, { on: on && !(ship.rock > 200 && mode === 'ship') && World.life && body === home, playing, body, focus, up, alt: walker ? 0 : ship.alt + (ship.deep || 0), frame, inShip: !walker, landed: ship.landed, speed: walker ? player.v.length() : ship.vel.length(), forward: tangent(walker ? player.heading : ship.vel.length() > 5 ? ship.vel : rot(FWD, ship.q), up), place: placeOf });
  floaters(focus, body, thick);
  if (!playing) sound.update(); else {
    const inShip = mode === 'ship', drive = !inShip && car?.on ? car.T : null, v = drive ? Math.abs(car.speed) : 0, P = body.air(Math.max(0, hk * 1000)).P, near = P > 0 ? Math.min(1, Math.sqrt(P / 1e5)) : 0; // how much sound the air here carries: from its real pressure
    sound.update({ thrust: clamp(Math.max(thrust / 4.2, power('lift') * 0.6), 0, 1), air: ship.deep > 0 && inShip ? 0.25 : clamp(near + (hot > 0 ? 0.5 * hot : 0), 0, 1), speed: ship.deep > 0 && inShip ? ship.vel.length() * 0.6 : inShip ? Math.min(900, ship.vel.length()) : v, motor: drive?.engine ? [Object.keys(TYPES).find((k) => TYPES[k] === drive), v / drive.boost, drive.kind === 'plane' ? car.throttle : clamp(v / drive.boost + (pressed.has('KeyW') ? 0.4 : 0), 0, 1)] : null, roll: ride ? clamp(ride.t.v / 45, 0, 1) * 0.8 : drive?.kind === 'ground' && !drive.water && car.grounded ? clamp(v / 40, 0, 1) : 0 });
  }
  if (playing) { updateHud(); if (frame % 15 === 0) updateNav(); }
  flightDebug.update(playing && mode === 'ship' && ship.phys ? pilot.flight : null, (v) => { const q = camera.rotationQuaternion, p = ship.pos.add(new Vector3(v[0], v[1], v[2])).subtract(camAbs), z = dot(p, rot(FWD, q)), w = engine.getRenderingCanvas().clientWidth, h = engine.getRenderingCanvas().clientHeight, k = h / 2 / Math.tan(camera.fov / 2); return z > 0.1 ? [w / 2 + dot(p, rot(RIGHT, q)) / z * k, h / 2 - dot(p, rot(UP, q)) / z * k] : null; });
}

/** Loads the pictures and the exact ground of the worlds you are near, and frees those far behind. */
const needs = new Map(); let opened = false, openedAt = 0; // the big pictures wait until the menu is there
/** Gives a world another height map; what stands on it keeps its height above the ground. */
function shapeWorld(n, d) {
  const b = systems[0].find((q) => q.def.dem === n);
  const mine = [[ship.pos, ship.body === b && (ship.landed || b !== home && ship.alt < 1e5)], [player.pos, player.planet === b && mode === 'foot'], [car?.pos, car?.P === b]].filter((q) => q[0] && q[1]).map(([p]) => { const v = p.subtract(b.pos).normalize(); return [p, v, b.ground(v).r]; });
  b.refine(d); for (const [p, v, r] of new Map(mine.map((q) => [q[0], q])).values()) p.addInPlace(v.scale(b.ground(v).r - r)); // you keep your height above the ground when it changes
  for (const c of crystals) if (c.planet === b) c.r = b.ground(c.dir).r;
}
const relief = new Relief({ load: dem, apply: shapeWorld, base: { earth: earthDem } });
function nearMaps() {
  needs.clear(); for (const s of systems) for (const b of s) { const near = bodies === s, k = near ? b.R / Vector3.Distance(b.pos, camAbs) : 0, level = b === target && near && ship.nav ? 1 : k > 0.02 ? (Q.tex > 1 && opened && !pool.quiet && performance.now() - openedAt > 2500 ? 2 : 1) : k > 0.0015 ? 1 : k > 0.0006 ? 0.5 : 0; for (const n of [b.def.map, b.def.night, b.def.clouds?.live ? null : b.def.clouds?.map]) if (n) needs.set(n, Math.max(level, needs.get(n) ?? 0)); const n = b.def.dem; if (n && opened && !(b === home && (pool.quiet || performance.now() - openedAt < 2500))) relief.want(n, reliefWanted(k, near && ship.nav === b, relief.has(n))); }
  for (const [n, l] of needs) if (l !== 0.5 && (opened || n.startsWith('earth'))) wantMap(scene, n, l); // 0.5: keep what is there
}
const drift = new Vector3(); // out between the stars the ship stands at zero, so the passing dust gets its own way
function floaters(focus, body, thick) {
  const M = new Matrix(), at = new Vector3(), sc = new Vector3(), v = ship.vel, sp = v.length(); if (sysId && sp > 0) { drift.addInPlace(v.scale(Math.min(sp, 700) / sp / 60)); for (const k of ['x', 'y', 'z']) drift[k] %= 260 * 60; focus = drift; }
  const fill = (set, S, scaleOf, q) => { const o = [focus.x % S, focus.y % S, focus.z % S]; set.pts.forEach((p, i) => { const w = (a, b) => { const x = a * S - b; return x - Math.floor(x / S) * S - S / 2; }; at.set(w(p[0], o[0]), w(p[1], o[1]), w(p[2], o[2])); scaleOf(p, at); Matrix.ComposeToRef(sc, q, at, M); M.copyToArray(set.buf, i * 16); }); set.m.thinInstanceBufferUpdated('matrix'); };
  const on = mode === 'ship' && !ship.landed && !ship.dead && !warp && !ship.drive && sp > 15 && ship.h > -1000; dust.m.setEnabled(on);
  if (on) { const d = v.scale(1 / sp), l = clamp(sp * 0.02, 0.3, 30); sc.set(0.08, 0.08, l); fill(dust, 260, () => {}, look(d, Math.abs(d.y) < 0.9 ? UP : RIGHT)); dust.m.material.alpha = 0.45 * (1 - thick * 0.8); }
  if (ship.rock > 0 && mode === 'ship') dust.m.setEnabled(false);
  if (ocean.under && !warp) { dust.m.setEnabled(true); fill(dust, 60, (p) => sc.setAll(0.02 + p[3] * 0.05), Quaternion.Identity()); dust.m.material.alpha = 0.35; } // flakes of dead plankton sink everywhere in the sea
  const gap = body.ringGap?.(focus), near = gap != null && Math.abs(gap) < 2500; ice.m.setEnabled(near);
  if (near) fill(ice, 900, (p, a) => { const h = Math.abs(gap + dot(a, body.ringN)), s = (0.6 + p[3] ** 4 * 26) * smooth(260, 120, h); sc.set(s, s * 0.8, s * 0.9); }, Quaternion.RotationAxis(UP, time * 0.05));
}

// Draw near tiles first so hidden ground is skipped, and lower the resolution a little if the GPU falls behind.
scene.setRenderingOrder(0, (a, b) => (a.getMesh().near ?? 0) - (b.getMesh().near ?? 0));
const governor = new Governor(0, () => { opts.auto = governor.level; keep(); applyQuality(); });
let shadowSize = Q.shadow || 1024;
function applyQuality() {
  const auto = opts.quality === 'auto', mine = opts.quality === 'custom'; use(auto ? governor.level : mine ? 1 : NAMES.indexOf(opts.quality), mine ? opts.gfx : null); const extra = auto ? governor.extra : 1, screen = devicePixelRatio || 1;
  engine.setHardwareScalingLevel(Q.scale ? 1 / (screen * Q.scale) : Math.max(1 / Math.min(screen, Q.dpr), Math.sqrt(innerWidth * innerHeight / Q.pixels)) * extra);
  // The film effects work on the finished picture. Without this, every switch would check all materials of the world again, which stops the game for a moment.
  scene._forceBlockMaterialDirtyMechanism(started);
  const most = Math.min(Q.samples, engine.getCaps().maxMSAASamples || 1); if (pipe.samples !== most) pipe.samples = most; if (pipe.fxaaEnabled !== Q.fxaa) pipe.fxaaEnabled = Q.fxaa; if (pipe.bloomEnabled !== Q.bloom) pipe.bloomEnabled = Q.bloom; scene._forceBlockMaterialDirtyMechanism(false); setLite(Q.lite);
  if (Q.shadow && shadowSize !== Q.shadow) { shadowSize = shadows.mapSize = Q.shadow; shadows.getShadowMap().renderList = [...casters]; } shadows.getShadowMap().refreshRate = Q.shadowEvery; sunLight.shadowEnabled = Q.shadow > 0;
  reentryFx.quality.steps = Q.lite ? 36 : 72; PlumeQuality.steps = { low: 20, medium: 32, high: 48, ultra: 64 }[Q.name] ?? 32; restack();
}
/** What the player likes: brightness, film effects and so on. */
function applyLook() {
  const L = opts.look, I = pipe.imageProcessing; I.exposure = 1.15 * L.bright; I.contrast = 1.1 * L.contrast; I.vignetteEnabled = L.vignette;
  if (pipe.sharpenEnabled !== L.sharpen > 0) pipe.sharpenEnabled = L.sharpen > 0; if (L.sharpen) pipe.sharpen.edgeAmount = L.sharpen; if (pipe.grainEnabled !== L.grain) pipe.grainEnabled = L.grain; if (L.grain) { pipe.grain.intensity = 9; pipe.grain.animated = true; }
  if (pipe.chromaticAberrationEnabled !== L.fringe) pipe.chromaticAberrationEnabled = L.fringe; if (L.fringe) { pipe.chromaticAberration.aberrationAmount = 18; pipe.chromaticAberration.radialIntensity = 1; }
  restack(); // switching an effect puts it behind the haze again
}
/** Something in the world was switched on or off. What is already there goes at once. */
function applyWorld() {
  if (!World.cars) traffic.clear(); else if (traffic.list.length > Q.cars * World.cars) { traffic.clear(); } if (!World.parked) parked.clear(); trains.only(); if (ride && !trains.list.includes(ride.t)) ride = null; movers.only();
}
const applyHud = () => { for (const k in HUD) document.body.classList.toggle('no-' + k, !opts.hud[k]); };
function setQuality() { governor.top = best; governor.level = Math.min(best, opts.auto ?? best); governor.extra = 1; governor.locked = false; governor.rest(); applyQuality(); }
if (!(opts.set <= 10 * C)) opts.set = 1e6; const keep = () => localStorage.setItem('begone', JSON.stringify(opts)); setQuality(); applyLook(); applyHud();
const stats = new Stats($('fps'), engine);
whereTo = () => { const me = whereAmI(), to = going ?? (me && [placeName(), me.lon, me.lat]); return to && [to[0], to[1], to[2], !!going || started]; }; wasSet = opts;
// New graphics settings count as good after 20 seconds of play.
let proven = opts.trial ?? { quality: opts.quality, gfx: opts.gfx, auto: opts.auto }, playedOn = 0; setInterval(() => { if (!opts.trial || !playing || document.hidden || busy.length) return; if (++playedOn >= 20) { proven = proved(opts); playedOn = 0; keep(); } }, 1000);
const placeName = () => (places.near(whereAmI().lon, whereAmI().lat, 60, 1)[0]?.name ?? 'your place');
// ---------- menu ----------
let view = 'ground', dive = null, spin = 0;
/** Where the camera is while a menu is open: above the turning Earth, around the ship in the hangar, or diving down to the player. */
function menuCamera(dt, pos, q) {
  if (playing || view === 'ground' && !dive) return null; spin += dt;
  if (view === 'person') { const up = player.up ?? player.pos.subtract(player.planet.pos).normalize(), H = astro.size.H, f = tangent(player.face, up), a = Math.sin(spin * 0.45) * 0.9, o = f.scale(Math.cos(a)).add(Vector3.Cross(up, f).scale(Math.sin(a))), mid = player.pos.add(up.scale(H * 0.55)), at = mid.add(o.scale(H * 2.3)).add(up.scale(H * 0.12)), z = mid.subtract(at).normalize(); return { pos: at, q: Quaternion.RotationAxis(up, -0.2).multiply(look(z, up)) }; }
  if (view === 'hangar') { const up = ship.pos.subtract(ship.body.pos).normalize(), f = tangent(rot(FWD, ship.q), up), a = spin * 0.35 + 2.4, o = f.scale(Math.cos(a)).add(Vector3.Cross(up, f).scale(Math.sin(a))), at = ship.pos.add(o.scale(DIM.hangarDistance)).add(up.scale(DIM.hangarHeight - DIM.gear)), z = ship.pos.subtract(at).normalize(); return { pos: at, q: Quaternion.RotationAxis(up, -0.26).multiply(look(z, up)) }; }
  if (started && !dive) return null;
  const F = pos.subtract(home.pos), l = F.length(), df = F.scale(1 / l), e = tangent(UP, df), n = Vector3.Cross(df, e), w = spin * 0.02, ds = df.add(e.scale(-0.35 * Math.cos(w))).add(n.scale(0.3 * Math.sin(w) + 0.25)).normalize(), wide = Math.min(1, innerWidth / innerHeight / 1.6);
  const back = look(ds.scale(-1), tangent(UP, ds)), aside = Quaternion.RotationAxis(tangent(UP, ds), -0.34 * wide).multiply(back); if (!dive) return { pos: home.pos.add(ds.scale(home.R * 2.7)), q: aside };
  dive.t += dt / 3.6; if (dive.t >= 1) { endDive(); return null; }
  const k = smooth(0, 1, dive.t), alt = Math.exp(Math.log(home.R * 1.7) * (1 - k) + Math.log(4) * k), d = Vector3.Lerp(ds, df, smooth(0, 0.55, dive.t)).normalize(), at = home.pos.add(d.scale(l - 4 + alt)), down = look(d.scale(-1), tangent(rot(FWD, q), d));
  return { pos: at, q: Quaternion.Slerp(Quaternion.Slerp(aside, down, smooth(0, 0.35, dive.t)), q, smooth(0.62, 1, dive.t)) };
}
function endDive() { dive = null; home.hold = false; playing = true; $('hud').hidden = false; sound.thud(); shakeAmt = 0.25; const c = crystals.find((q) => q.planet === home); say(origin[0], c.taken ? 'Board your ship and go' : 'Find the crystal, or board your ship', 6000); }
const root = () => (started ? 'pause' : 'home'), screens = ['home', 'pause', 'live', 'garage', 'hangar', 'person', 'extras', 'controls', 'settings', 'credits'], opener = {};
const buttons = () => [...document.querySelectorAll('#start section:not([hidden]) :is(button, input, select)')].filter((b) => !b.disabled && !b.hidden && b.offsetWidth);
const show = (n) => {
  if (n !== root()) opener.last = document.activeElement; $('start').classList.toggle('paused', n === 'pause'); screens.forEach((s) => { $('s-' + s).hidden = s !== n; }); view = n === 'hangar' || n === 'person' ? n : 'space'; showPerson(n === 'person'); studio.setEnabled(view !== 'space');
  if (n === 'extras') drawExtras(); if (n === 'settings') options.paint(); if (n === 'hangar') drawHangar(); if (n === 'person') drawPerson(); const l = buttons(); ((n === root() && l.includes(opener.last) ? opener.last : n === 'home' ? $('play') : n === 'pause' ? $('resume') : l.find((b) => b.classList.contains('on')) ?? l[0]))?.focus({ focusVisible: true });
};
$('start').addEventListener('focusin', (e) => { if (e.target.tagName === 'BUTTON') sound.tick(); });
$('start').addEventListener('mouseover', (e) => { const b = e.target.closest('button'); if (b && !b.disabled && b !== document.activeElement && document.activeElement !== $('find')) b.focus({ preventScroll: true, focusVisible: true }); });
$('start').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { if (b.classList.contains('back')) sound.back(); else sound.pick(); } });
addEventListener('keydown', (e) => { if (!$('s-settings').hidden && !$('start').hidden && ['KeyQ', 'KeyE'].includes(e.code) && !e.metaKey && !e.ctrlKey) { options.turn(e.code === 'KeyQ' ? -1 : 1); sound.tick(); } });
addEventListener('keydown', (e) => {
  if ($('start').hidden || !$('splash').classList.contains('off') || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) return; const t = document.activeElement, side = e.code === 'ArrowLeft' || e.code === 'ArrowRight'; if (side && t?.dataset?.opt) { e.preventDefault(); t.step(e.code === 'ArrowLeft' ? -1 : 1); sound.tick(); return; } if (t === $('find') || side && ['INPUT', 'SELECT'].includes(t?.tagName)) return;
  e.preventDefault(); const l = buttons(), i = l.indexOf(t); l[(i + (e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1) + l.length) % l.length]?.focus({ focusVisible: true });
});

// The title: press any key once everything has loaded. That first key also lets the browser play sound.
let waiting = false; const loaded = () => { waiting = true; $('splash').classList.add('ready'); status(touch.on ? 'Tap to start' : 'Press any key'); };
function openTitle() { if (!waiting) return; waiting = false; sound.start(); sound.volume(opts.vol); sound.pick(); $('splash').classList.remove('ready'); $('splash').classList.add('off'); home.hold = true; pausedAt = performance.now(); show('home'); }
$('splash').onclick = openTitle; addEventListener('keydown', (e) => { if (waiting && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); openTitle(); } }, true);
// Any key skips the dive.
for (const k of ['keydown', 'mousedown', 'pointerdown']) addEventListener(k, () => { if (dive && dive.t > 0.08) endDive(); });

// ---------- hangar and extras ----------
const PAINTS = [['Classic', '#e4e2dc', '#e2622b', '#39414d'], ['Midnight', '#2a2540', '#d92f8a', '#14121f'], ['Sunset', '#ff8a1e', '#8e3bc4', '#3a1c4d'], ['Shark', '#6f8797', '#f0e8d8', '#2b3640'], ['Toxic', '#b7e23c', '#1c1c1c', '#2f3a18'], ['Hot rod', '#c0261b', '#ffc21a', '#1d1717']];
const SUITS = [['White', '#d5d2ca', '#e2622b'], ['Black', '#26242c', '#d92f8a'], ['Orange', '#e8742a', '#f0e8d8'], ['Blue', '#2f6fae', '#ffc21a']];
const colour = (root, map) => root.getChildMeshes().forEach((m) => { const c = map[m.material?.name]; if (c) m.material.diffuseColor = Color3.FromHexString(c); });
function dress() { const p = PAINTS[opts.paint] ?? PAINTS[0], s = SUITS[opts.suit] ?? SUITS[0]; colour(shipModel.root, { hull: p[1], wingMat: p[1], trim: p[2], hullDark: p[3] }); colour(astro.root, { suit: s[1], suitTrim: s[2] }); }
// ---------- the person ----------
// A soft light on the ship and the person while you choose, so that colours can be seen at night too.
const studio = new HemisphericLight('studio', Vector3.Up(), scene); studio.intensity = 0.75; studio.groundColor = new Color3(0.45, 0.43, 0.42); studio.setEnabled(false);
const lightUp = () => { studio.includedOnlyMeshes = [...shipModel.root.getChildMeshes(), ...astro.root.getChildMeshes()]; };
/** Changes the person: the new one stands where the old one stood. */
function usePerson(o) {
  opts.person = lookOf({ ...opts.person, ...o }); const old = astro.root.getChildMeshes(), on = astro.root.isEnabled(false), p = astro.root.position.clone(), q = astro.root.rotationQuaternion; for (const m of old) { const i = casters.indexOf(m); if (i >= 0) casters.splice(i, 1); } for (const l of reentryFx.lights) l.includedOnlyMeshes = l.includedOnlyMeshes.filter((m) => !old.includes(m));
  unseen = []; nearNow = ''; astro.dispose(); Object.assign(astro, buildPerson(scene, opts.person)); astro.root.position = p; astro.root.rotationQuaternion = q; astro.root.setEnabled(on); castFrom(astro.root); reentryFx.receive(astro.root.getChildMeshes()); lightUp(); dress();
}
/** While choosing in flight, the person stands beside the ship. */
let brought = false;
function showPerson(on) { if (on) lightUp(); if (on && mode === 'ship' && !brought) { brought = true; const u = ship.pos.subtract(ship.body.pos).normalize(); player.planet = ship.body; player.up = u; player.pos = ship.landed && !ship.afloat ? ship.body.pos.add(boardDir(ship.body).scale(ship.body.ground(boardDir(ship.body)).r)) : ship.pos.add(rot(new Vector3(-24, 0, 6), ship.q)); player.face = tangent(rot(FWD, ship.q), u); astro.walk(0, 0); astro.root.setEnabled(true); } else if (!on && brought) { brought = false; if (mode === 'ship') astro.root.setEnabled(false); } }
/** A helmet only where it is needed: people breathe free on Earth, up to the height of the highest villages. */
const needsHelmet = () => opts.person?.helmet === 'on' || player.planet !== home || player.pos.subtract(home.pos).length() - home.R > 5500 || player.swim;
function drawPerson() {
  const P = opts.person = lookOf(opts.person), row = (id, list, k, col, value = (i) => i) => $(id).replaceChildren(...list.map((p, i) => { const b = document.createElement('button'), on = P[k] === value(i); b.className = 'paintchip' + (on ? ' on' : ''); b.setAttribute('aria-pressed', on); if (col) { const dot = document.createElement('b'); dot.style.background = col(p); b.append(dot); } b.append(p.name ?? p[0]); b.onclick = () => { usePerson({ [k]: value(i) }); keep(); drawPerson(); $(id).children[i].focus(); }; return b; }));
  row('p-build', BUILDS, 'build'); row('p-skin', SKINS, 'skin', (p) => p[1]); row('p-hair', HAIRS, 'hair'); row('p-haircolour', HAIR_COLOURS, 'hairColour', (p) => p[1]); row('p-helmet', [['When needed'], ['Always']], 'helmet', null, (i) => ['auto', 'on'][i]);
  const s = $('p-tall'); s.min = TALL.min; s.max = TALL.max; s.value = P.tall; const text = () => { const inch = Math.round(+s.value / 2.54); $('p-tallText').textContent = units.dist === 'mi' ? `${Math.floor(inch / 12)}′ ${inch % 12}″` : `${s.value} cm`; }; text(); s.oninput = () => { text(); usePerson({ tall: +s.value }); }; s.onchange = keep;
  $('suits').replaceChildren(...SUITS.map((p, i) => { const b = document.createElement('button'), dot = document.createElement('b'), on = opts.suit === i; dot.style.background = `linear-gradient(135deg,${p[1]} 50%,${p[2]} 50%)`; b.className = 'paintchip' + (on ? ' on' : ''); b.setAttribute('aria-pressed', on); b.append(dot, p[0]); b.onclick = () => { opts.suit = i; keep(); dress(); drawPerson(); $('suits').children[i].focus(); }; return b; }));
}
/** Changes the ship. It stands and flies where the old one did: all are equally high on their gear. */
function useShip(id) {
  const had = shipModel.id, m = shipModel.use(id); opts.ship = m.id; craftNow = shipOf(m.id); if (had === m.id) return;
  for (const q of m.root.getChildMeshes()) q.layerMask = BOTH; const known = new Set(casters); if (m.root.getChildMeshes().every((q) => !known.has(q))) castFrom(m.root);
  reentryFx.refit(m.root); pilot.reset(); lightUp(); dress();
}
const STATS = [['Speed', 'top', 0.8, 1.8], ['Power', 'accel', 0.7, 1.7], ['Turning', 'turn', 0.7, 1.5], ['Toughness', 'armour', 1.5, 0.45]];
function drawFleet() {
  $('fleet').replaceChildren(...FLEET.map((f) => { const b = document.createElement('button'), on = f.id === shipModel.id; b.className = 'shipcard' + (on ? ' on' : ''); b.setAttribute('aria-pressed', on); b.textContent = f.name; b.onclick = () => { useShip(f.id); keep(); sound.click(); drawFleet(); [...$('fleet').children][FLEET.indexOf(f)].focus(); }; return b; }));
  $('shipabout').textContent = craftNow.about; $('shipstats').replaceChildren(...STATS.map(([name, k, lo, hi]) => { const row = document.createElement('div'), n = document.createElement('span'), bar = document.createElement('i'), fill = document.createElement('u'); n.textContent = name; fill.style.width = `${Math.round(20 + 80 * (craftNow[k] - lo) / (hi - lo))}%`; bar.append(fill); row.append(n, bar); return row; }));
}
function drawHangar() {
  drawFleet();
  for (const [id, list, k] of [['paints', PAINTS, 'paint']]) $(id).replaceChildren(...list.map((p, i) => { const b = document.createElement('button'), dot = document.createElement('b'); dot.style.background = `linear-gradient(135deg,${p[1]} 50%,${p[2]} 50%)`; b.className = 'paintchip' + (opts[k] === i ? ' on' : ''); b.setAttribute('aria-pressed', opts[k] === i); b.append(dot, p[0]); b.onclick = () => { opts[k] = i; keep(); dress(); for (const q of $(id).children) { const on = q === b; q.classList.toggle('on', on); q.setAttribute('aria-pressed', on); } }; return b; }));
}
function drawExtras() {
  const chip = (t, on, c, known) => { const e = document.createElement('span'); e.className = 'chip' + (on ? '' : ' no'); e.textContent = on || known ? t : '???'; if (c) e.style.setProperty('--c', c); return e; }, all = SPECIES.filter((n) => n !== 'Bird');
  $('albumtitle').textContent = `Life found: ${all.filter((n) => life.seen.has(n)).length} of ${all.length}`; $('album').replaceChildren(...all.map((n, i) => chip(n, life.seen.has(n), ['#ff8a1e', '#ffc21a', '#7dc4e8', '#e58bc0'][i % 4])));
  $('crystaltitle').textContent = `Crystals: ${crystals.filter((c) => c.taken).length} of ${crystals.length}`; $('crystallist').replaceChildren(...crystals.map((c) => chip(c.planet.name, c.taken, '#7dffe0', true)));
  $('landtitle').textContent = `Countries visited: ${opts.visited.length} of ${places.countries.length}`; $('landlist').replaceChildren(...opts.visited.map((n) => chip(n, true, '#c9b8e8')));
}
for (const c of crystals) if (opts.taken.includes(crystalId(c))) c.taken = true;
dress();
const drawRides = () => $('rides').replaceChildren(...Object.entries(TYPES).map(([id, T], i) => { const b = document.createElement('button'), s = document.createElement('small'); b.className = 'ridecard'; b.style.setProperty('--c', ['#d92f8a', '#ff8a1e', '#2980b9', '#8e3bc4'][i % 4]); s.textContent = `${Math.round(T.boost * speedUnit('kmh')[0])} ${speedUnit('kmh')[1]}`; b.append(T.name, s); b.onclick = () => getIn(id); return b; })); drawRides(); $('callship').onclick = callShip;
// Places worth seeing. The northern lights button goes where they really are right now, if there are any.
const SIGHTS = [['Northern lights', null], ['Kīlauea volcano', -155.283, 19.408], ['Etna volcano', 15.012, 37.738], ['Stromboli volcano', 15.222, 38.797], ['Golden Gate Bridge', -122.4752, 37.8085], ['Tower Bridge', -0.0725, 51.504], ['Brooklyn Bridge', -73.9965, 40.7025], ['Pyramids', 31.133, 29.976], ['Eiffel Tower', 2.2977, 48.8562], ['Statue of Liberty', -74.0441, 40.6903], ['Colosseum', 12.4934, 41.8887], ['Taj Mahal', 78.0421, 27.1732], ['Sydney Opera House', 151.2146, -33.8583], ['Christ the Redeemer', -43.2101, -22.952], ['Pisa', 10.3961, 43.7236], ['Stonehenge', -1.8255, 51.1791], ['London Eye', -0.1187, 51.5043], ['Gateway Arch', -90.1835, 38.6243], ['Tokyo Tower', 139.7462, 35.6596], ['Millau Viaduct', 3.0265, 44.0835]], POLAR = [['Tromsø', 18.95, 69.65], ['Fairbanks', -147.7, 64.85], ['Yellowknife', -114.37, 62.46], ['Murmansk', 33.08, 68.96], ['Davis, Antarctica', 77.97, -68.58], ['Reykjavík', -21.94, 64.15], ['Kiruna', 20.23, 67.86], ['Nuuk', -51.72, 64.18], ['Utqiaġvik', -156.79, 71.29], ['Churchill', -94.17, 58.77], ['Longyearbyen', 15.63, 78.22], ['Tiksi', 128.87, 71.64], ['Dikson', 80.52, 73.51], ['Iqaluit', -68.52, 63.75], ['McMurdo, Antarctica', 166.67, -77.85]];
function lightsNow() {
  if (!lights.on) return null; const s = earthSun(), dark = (d) => dot(d, s) < -0.14, best = POLAR.map((p) => ({ p, d: lonLat(p[1], p[2]) })).filter((q) => dark(q.d)).map((q) => ({ p: q.p, c: lights.chance(q.d) })).sort((a, b) => b.c - a.c)[0]; if (best?.c > 4) return best.p;
  let top = 2, at = null; for (let y = -85; y <= 85; y++) for (let x = -180; x < 180; x += 2) { const c = lights.a[(y + 90) * 360 + (x + 360) % 360]; if (c > top && dark(lonLat(x, y))) { top = c; at = [y > 0 ? 'Northern lights' : 'Southern lights', x, y]; } } return at;
}
$('sights').replaceChildren(...SIGHTS.map((s) => { const b = document.createElement('button'); b.textContent = s[0]; b.onclick = () => { const to = s[1] === null ? lightsNow() : s; if (to) travel(to); else { b.textContent = lights.on ? 'None on Earth right now' : 'No live data, try again soon'; setTimeout(() => { b.textContent = s[0]; }, 2500); } }; return b; }));
// The coming eclipses. Each button takes you to a good city, just before it is at its best.
const TIME_AWAY = 3 * 864e5, KIND = { total: 'total', ring: 'ring of fire', part: 'partial' }; let away = false, listedAt = 0;
const chipFor = (text, go) => { const b = document.createElement('button'); b.textContent = text; b.onclick = go; return b; };
async function toEclipse(e) {
  if ($('play').disabled) return; const set = () => { clock.t = e.from; clock.rate = 1; skyWait = 0; }; set(); seenEclipse = ''; await travel([e.name, e.lon, e.lat]); set(); moveSky(0);
  if (mode !== 'foot') return; const v = byName(e.body).pos.subtract(player.pos).normalize(); player.heading = tangent(v, player.up); player.face = player.heading.clone(); player.pitch = clamp(-Math.asin(dot(v, player.up)), -1.5, 0);
}
const today = chipFor('Back to today', () => { clock.t = Date.now(); clock.rate = 1; skyWait = 0; today.hidden = true; skyOfDate(); });
function listEclipses() {
  if (Date.now() - listedAt < 36e5) return; listedAt = Date.now(); $('eclipses').replaceChildren();
  coming(Date.now(), 365.25 * 5, places, (e) => $('eclipses').append(chipFor(`${new Date(e.t).toLocaleDateString(lang.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} · ${e.body}, ${KIND[e.kind]} · ${e.name}`, () => toEclipse(e)))).catch((x) => { listedAt = 0; console.warn('Eclipses', x); });
}
/** The list takes the place of the sights, so that the map keeps its size. */
function showEclipses(on) { $('eclipses').hidden = !on; eclipseButton.classList.toggle('on', on); eclipseButton.setAttribute('aria-expanded', on); for (const b of $('sights').children) if (b !== eclipseButton && b !== today) b.hidden = on; if (on) listEclipses(); }
const eclipseButton = chipFor('Eclipses', () => showEclipses($('eclipses').hidden)); $('sights').prepend(eclipseButton, today); showEclipses(false);
/** Nobody knows the weather of another date, so far from today the sky is clear. */
function skyOfDate() { const far = Math.abs(clock.t - Date.now()) > TIME_AWAY; if (far !== away) { away = far; weather.fake = far ? weather.read({ cloud_cover: 0, cloud_cover_low: 0, cloud_cover_mid: 0, cloud_cover_high: 0, visibility: 60000 }) : null; } }
$('lucky').onclick = () => { const c = places.cities[Math.floor(Math.random() * places.cities.length)]; travel([c[0], c[1], c[2]]); };
let pausedAt = 0;
// ---------- the map (M) ----------
const flatMap = new FlatMap($('live'), places, (p) => setMark(p));
const whereAmI = () => { const p = (mode === 'ship' ? ship.pos : player.pos).subtract(home.pos), l = p.length(); if (sysId || l > home.R * 6) return null; const up = p.scale(1 / l), [lon, lat] = lonLatOf(up.x, up.y, up.z), f = mode === 'ship' ? rot(FWD, ship.q) : player.heading, north = tangent(UP, up), east = Vector3.Cross(north, up).scale(-1); return { lon, lat, up, turn: Math.atan2(dot(f, east), dot(f, north)) }; };
function mapInfo(note) {
  mapCard(); $('inlive').hidden = !(flatMap.space && picked?.b.galaxy);
  if (flatMap.space) { const b = picked?.b, verse = b?.kind === 'verse', here = b && !verse && (b.cosmic || !sysId); $('fastlive').hidden = $('unmark').hidden = !b; $('golive').hidden = !here || !started; $('liveinfo').textContent = note ? note : b ? b.name : thumbs('Click a planet, a star or a station, or search for one'); $('fastlive').textContent = b?.galaxy ? 'See it whole' : started ? 'Fast travel' : 'Start here'; if (b) $('golive').textContent = 'Fly there'; flatMap.draw(); return; }
  $('fastlive').textContent = started ? 'Fast travel' : 'Start here';
  $('fastlive').hidden = !mark.on;
  const me = flatMap.me; flatMap.mark = mark.on ? mark : null; $('unmark').hidden = !mark.on; $('golive').hidden = !mark.on || !started; const far = mark.on && me ? ` · ${fmt(Math.acos(clamp(dot(me.up, mark.dir), -1, 1)) * home.R)} away` : '';
  $('liveinfo').textContent = note ?? (mark.on ? `${mark.name}${far} · ${clockAt(mark.lon)} sun time` : started ? thumbs('Click the map or a city to mark where you want to go') : thumbs('Click the map or a city to choose where to start')); if (mark.on) $('golive').textContent = `Fly to ${mark.name.length > 22 ? 'the mark' : mark.name}`; flatMap.draw();
}
const spotName = (p) => { if (p.name) return p.name; const near = places.near(p.lon, p.lat, 60, 1)[0]; return near ? (near.d < 6 ? near.name : `Near ${near.name}`) : places.at(p.lon, p.lat).name; };
flatMap.over = (p, e) => { const t = $('tip'); t.hidden = !p; if (!p) return; t.textContent = spotName(p); const right = e.clientX > innerWidth - 260; t.style.left = e.clientX + (right ? -18 : 18) + 'px'; t.style.top = e.clientY + 16 + 'px'; t.style.transform = right ? 'translateX(-100%)' : ''; };
function setMark(p) {
  Object.assign(mark, { on: true, lon: p.lon, lat: p.lat, dir: lonLat(p.lon, p.lat), name: spotName(p) }); target = mark; if (ship.nav?.mark) ship.nav = null; mapInfo();
}
// The map of space, and jumping straight to anything on either map.
let picked = null; const spaceMap = new SpaceMap($('live'), cosmos, (b) => { picked = { b }; if (started && (b.cosmic || !sysId)) target = b; mapInfo(); }); // what you pick here is also marked on the small map
function mapKind(kind) {
  $('tip').hidden = true; flatMap.seen = null;
  if (kind !== 'space') { flatMap.space = null; } else { picked = null; spaceMap.sel = null; spaceMap.set({ systems, craft: craft.list.filter((c) => !c.minor), me: sysId ? null : { sys: 0, pos: mode === 'ship' ? ship.pos : player.pos }, now: clock.jd, flat: fromGame, cosmos, at: deepAt() }); flatMap.space = spaceMap; spaceMap.fit(sysId); }
  document.querySelectorAll('[data-map]').forEach((b) => { const on = b.dataset.map === kind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); $('sights').hidden = kind === 'space'; finder.close(); today.hidden = Math.abs(clock.t - Date.now()) < TIME_AWAY; if (kind === 'space') showEclipses(false); mapInfo();
}
document.querySelectorAll('[data-map]').forEach((b) => { b.onclick = () => { if (b.dataset.map !== 'space') { flatMap.me = sysId || !started ? null : whereAmI(); if (flatMap.space && flatMap.me) flatMap.centre(flatMap.me.lon, flatMap.me.lat, 7); } mapKind(b.dataset.map); }; });
function jump(b, inside = false) {
  const verse = b.kind === 'verse' ? b : null, first = !started; begin(); if (first) endDive(); if (warp) return; dropCar(); player.chute = false; if (ship.dead) { ship.dead = null; $('death').hidden = true; shipModel.root.setEnabled(true); } if (sysId && !b.cosmic) comeHome(); if (verse && !verse.verse) { if (sysId) comeHome(); b = home; }
  mode = 'ship'; cockpit = false; astro.root.setEnabled(false); endDrive(); Object.assign(ship, { coast: false, landed: false, auto: false, nav: null, face: null, spot: null, turbo: false, turboK: 0 });
  if (!b.cosmic && opts.set > 10 * C) setPace(1e6); // a speed for between the stars is far too much among the planets
  if (b.kind === 'sun') b = systems[0].find((q) => q.name === 'Sun');
  if (b.cosmic) { if (!sysId) leaveSun(); const other = verse ? verse.verse : b.verse ?? null; if (cosmos.verse !== other) { cosmos.enter(other); deep.near = null; } if (verse) b = cosmos.arrival(); deepTo(b, inside); }
  else if (b.body) { useAxes(b.body); const f = tangent(UP, b.dir); ship.pos = b.pos.add(b.dir.scale(1200)).subtract(f.scale(Math.min(1500, b.body.R * 0.1))); ship.ref = undefined; ship.vel.setAll(0); ship.q = look(f.subtract(b.dir.scale(0.35)).normalize(), b.dir); camQ = ship.q.clone(); blend = 1; Object.assign(ship, { hull: 1, temp: 280, throttle: 0, boost: 0, sx: 0, sy: 0, homing: false, body: b.body }); }
  else if (b.craft) { const o = b.pos.subtract(home.pos).normalize().add(tangent(UP, b.pos.subtract(home.pos).normalize())).normalize(); ship.pos = b.pos.add(o.scale(b.R * 1.8 + 40)); ship.ref = undefined; ship.vel.setAll(0); ship.q = look(o.scale(-1), UP); camQ = ship.q.clone(); blend = 1; Object.assign(ship, { hull: 1, temp: 280, throttle: 0, boost: 0, sx: 0, sy: 0, body: home }); } else placeNear(b, b.def.type === 'sun' || b.def.type === 'hole' ? 14 : b.def.ring ? 4.4 : 3);
  newEntry(); target = b; camAbs = ship.pos.clone(); flashNow(0.9); sound.warpDown(); if (verse) say(verse.name, verse.facts, 9000); else say(b.name, inside ? 'You are among its stars. Every one of them is a place you can fly to' : b.facts, 7000);
}
$('fastlive').onclick = () => { if (flatMap.space) { if (picked) jump(picked.b); } else if (mark.on) travel([mark.name, mark.lon, mark.lat]); };
const mini = new MiniMap($('mini'), flatMap, places); flatMap.ice = () => seaIce.picture(); const radar = new SpaceRadar($('mini'), { tr, distance: fmt }); sea.air = weather.wind; sea.weather = weather;
/** The round map in the corner: streets on the Earth, the ground and its places on other worlds, and the worlds around you in space. */
let lowMap = null;
function drawMini(here, pos, hh) {
  const at = (p) => { const q = p.subtract(home.pos).normalize(); return lonLatOf(q.x, q.y, q.z); }, inShip = mode === 'ship', R = Vector3.Distance(here.pos, pos) - here.R, sky = [];
  const low = here.landable && R < Math.min(1e5, here.R * 0.6) * (lowMap === here ? 1.1 : 1); lowMap = low ? here : null; if (low) radar.rest(); // above 100 km you are in space
  const horizon = (up) => { const north = tangent(UP, up), east = Vector3.Cross(up, north); for (const b of bodies) { if (b.def.type === 'hole' || b === here || b.def.type !== 'sun' && b !== target && b !== home && (!opts.hud.worlds || b.def.small && b.name !== 'Pluto' && b.name !== here.def.moonOf)) continue; const d = b.pos.subtract(pos).normalize(); sky.push([Math.atan2(dot(d, east), dot(d, north)), SPOT[b.name] ?? b.def.glint ?? '#c9b8e8', b.name, b === target && !mark.on, dot(d, up) > 0]); } return { north, east }; };
  if (low && here !== home) {
    const up = pos.subtract(here.pos).normalize(), { north, east } = horizon(up), [lon, lat] = lonLatOf(up.x, up.y, up.z), f = inShip ? rot(FWD, ship.q) : player.heading, v = inShip ? ship.vel.length() : car?.on ? Math.abs(car.speed) : 0, way = (p) => p.subtract(here.pos).normalize(), marks = (spotsOf.get(here) ?? []).map((q) => [q.dir, q === target ? '#ffc21a' : '#f0e8d8', q === target ? 6 : 4, q === target, null, q.name]);
    marks.sort((a, b) => dot(b[0], up) - dot(a[0], up)); const c = crystals.find((q) => q.planet === here && !q.taken && q.sys === sysId); if (c) marks.push([c.dir, '#7dffe0', 5, true]); if (!inShip && ship.body === here) marks.push([way(ship.pos), '#4f9be0', 7, true, 'S']); if (car && !car.on && car.P === here) marks.push([way(car.pos), '#8fd6a0', 7, carGap() < 2e4, 'V']);
    mini.world(here, { lon, lat, up, north, east, turn: Math.atan2(dot(f, east), dot(f, north)) }, Math.min(here.R * 0.9, Math.max(car?.on ? 400 : 260, inShip ? 420 + Math.max(0, ship.alt) * 2.2 : 0, v * 9)), marks, sky); return;
  }
  if (low) {
    const me = whereAmI(); if (!me) return; const v = inShip ? ship.vel.length() : car?.on ? Math.abs(car.speed) : 0, marks = []; if (!inShip) marks.push([...at(ship.pos), '#4f9be0', 7, Vector3.Distance(ship.pos, pos) < 2e5, 'S']); if (car && !car.on && car.P === home) marks.push([...at(car.pos), '#8fd6a0', 7, carGap() < 2e4, 'V']); if (mark.on) marks.push([mark.lon, mark.lat, '#ffc21a', 6, true]);
    horizon(me.up);
    const reach = Math.max(car?.on ? 260 : 170, inShip ? 320 + Math.max(0, hh - Math.max(0, home.ground(me.up).r - home.R)) * 1.6 : 0, v * 9); marks.unshift(...movers.marks(reach)); mini.earth(me, reach, marks, sky); return;
  }
  // In space: the radar in three dimensions, level with the planes of the planets.
  radar.draw({
    pos, forward: inShip ? rot(FWD, ship.q) : player.heading, up: inShip ? rot(UP, ship.q) : player.up, velocity: inShip ? ship.vel : null, here, target: target === mark ? home : target, north: sysId ? UP : toGame([0, 0, 1]),
    bodies: [...(sysId ? listed().slice(0, 9) : bodies), ...(sysId || here !== home || !World.craft ? [] : craft.list.filter((b) => !b.minor))].filter((b) => b.craft || b === target || b === here || b === home && mark.on || b.cosmic || (opts.hud.worlds ? !b.def.small || b.name === 'Pluto' || b.def.moonOf === (here.def.moonOf ?? here.name) : Vector3.Distance(b.pos, pos) < Math.max(5e9, here.R * 90))),
  });
}
const SPOT = { Sun: '#ffd34d', Earth: '#4f9be0', Moon: '#cfcfcf', Mars: '#d0653a', Venus: '#e9cf97', Jupiter: '#d9b48c', Saturn: '#e6cf9a', Neptune: '#4a6fe0' };
function openMap() {
  $('closelive').textContent = started ? 'Close map' : 'Back'; $('fastlive').textContent = started ? 'Fast travel' : 'Start here'; $('mecentre').hidden = !started;
  if (!started) { show('live'); flatMap.rest(true); flatMap.me = null; mapKind('earth'); if (mark.on) flatMap.centre(mark.lon, mark.lat, 4); else flatMap.centre(10, 25, Math.max(1.5, Math.log2($('live').clientWidth / 256) - 0.1)); mapInfo(); return; }
  pause(); show('live'); flatMap.rest(true); if (sysId || Vector3.Distance(mode === 'ship' ? ship.pos : player.pos, home.pos) > home.R * 8) { mapKind('space'); return; } mapKind('earth'); flatMap.me = whereAmI(); if (flatMap.me && mark.on) flatMap.fit(flatMap.me, mark); else if (flatMap.me) flatMap.centre(flatMap.me.lon, flatMap.me.lat, clamp(7.5 - Math.log2(1 + Math.max(0, ship.h) / 2e5), 2, 7.5)); mapInfo();
}
const NICK = { 'Space Station': ['iss', 'international space station', 'estacao espacial internacional'], 'Webb telescope': ['james webb', 'jwst'], 'Rigil Kentaurus': ['alpha centauri', 'alfa centauri'], 'Sagittarius A*': ['sgr a*', 'sgr a'], Moon: ['luna'], Polaris: ['north star', 'estrela polar'] };
/** Everything the search knows. `order`: what comes first when several fit. */
function everything() {
  const l = [], C = cosmos, add = (kind, name, order, get, o = {}) => { const other = tr(name); l.push({ kind, name, names: [...new Set([name, other, ...(NICK[name] ?? []), ...(o.also ?? [])].map(plain))], order, get, far: o.far, common: o.common, spot: o.spot, what: o.what }); };
  systems[0].forEach((b, i) => { const t = b.def.type; add(t === 'sun' ? 'star' : b.def.moonOf ? 'moon' : b.def.small ? 'small' : 'planet', b.name, i - 100, () => b); }); craft.list.filter((c) => !c.minor).forEach((b, i) => add('station', b.name, i, () => b));
  places.cities.forEach((c, i) => add('city', c[0], i, null, { spot: c })); SIGHTS.forEach((c, i) => { if (c[1] !== null) add('sight', c[0], i, null, { spot: c }); });
  if (!C.ready) return l; const mag = (M, d) => M + 5 * Math.log10(Math.max(0.1, d) / 32.6);
  for (let i = 0; i < C.n; i++) { const n = C.names.stars[i], d = Math.hypot(C.sp[i * 3], C.sp[i * 3 + 1], C.sp[i * 3 + 2]), bare = /^(HIP|HD|HR|Gl|GJ|NN|Wo) ?\d/.test(n); add('star', n, mag(C.sM[i], d) + (bare ? 50 : /\d/.test(n) ? 20 : / /.test(n) ? 8 : 0), () => C.thing('star', i), { far: () => d, common: bare ? false : undefined }); }
  const M = C.thing('milky', 0); add('galaxy', 'Milky Way', -99, () => M, { also: ['via lactea', 'our galaxy'], far: () => 26700 }); add('hole', 'Sagittarius A*', -99, () => C.holeOf(M), { far: () => 26700 }); C.holes.forEach((b, i) => add('hole', b.name, i - 50, () => b, { also: HOLE_LIST[i][5], far: () => Math.hypot(...b.p) }));
  C.gal.forEach((g, i) => { const k = C.names.galaxies[i], d = Math.hypot(...g.p), num = `${g.id < 0 ? 'IC' : 'NGC'} ${Math.abs(g.id)}`, name = k?.[0] ?? num, also = [g.id ? num : '', k?.[1] ? `M ${k[1]}` : '', k?.[1] ? `Messier ${k[1]}` : ''].filter(Boolean), known = k && !/^(ESO|PGC|UGC|MCG|2MA)/.test(name); add('galaxy', name, mag(g.M, d) + (known ? (/^Messier/.test(name) ? 6 : 0) : 60), () => C.thing('galaxy', i), { also, far: () => d, common: known ? undefined : false }); if (known) { const t = C.thing('galaxy', i), h = C.holeOf(t); if (h) add('hole', h.name, (t.sure ? 0 : 100) + mag(g.M, d), () => h, { far: () => d }); } });
  C.universes().forEach((u, i) => add('verse', u.name, i, () => u, { what: u.verse ? undefined : 'The real one' })); return l;
}
finder = new Finder($('find'), $('found'), {
  make: everything, go: findIt,
  about: (t) => (t.kind === 'verse' ? '' : t.spot ? (t.kind === 'city' && t.spot[3] ? `${Math.round(t.spot[3]) * 1000 >= 1e6 ? `${(t.spot[3] / 1000).toFixed(1)} million` : (t.spot[3] * 1000).toLocaleString('en')} people` : '') : t.far ? lightYears(t.far()) : t.get().def?.moonOf ?? ''),
});
/** Shows what was found on the map it belongs to. */
function findIt(t) {
  if (t.spot) { if (flatMap.space) { flatMap.me = sysId || !started ? null : whereAmI(); mapKind('earth'); } const [name, lon, lat] = t.spot; setMark({ name, lon, lat }); if (flatMap.me) flatMap.fit(flatMap.me, mark); else flatMap.centre(lon, lat, t.kind === 'sight' ? 13 : 7); return; }
  if (!flatMap.space) mapKind('space'); const b = t.get(); spaceMap.show(b.kind === 'sun' ? star() : b);
}
/** What you picked on the map of space, on a card: what it is, how far, how large, how heavy, and what is special. */
function mapCard() {
  const c = $('card'), b = flatMap.space ? picked?.b : null; c.hidden = !b; if (!b) return; const d = b.def ?? {}, verse = b.kind === 'verse', kind = verse ? (b.verse ? 'verse' : null) : b.galaxy ? 'galaxy' : d.type === 'hole' ? 'hole' : d.type === 'sun' ? 'star' : b.craft ? 'station' : d.moonOf ? 'moon' : d.small ? 'small' : 'planet', me = mode === 'ship' ? ship.pos : player.pos;
  const rows = [], add = (k, v) => { if (v) rows.push([k, v]); }; if (!verse) { add('Distance', b.cosmic || !sysId ? started ? fmt(Math.max(0, Vector3.Distance(b.pos, me) - (b.galaxy ? 0 : b.R))) : b.p ? lightYears(Math.hypot(...b.p)) : null : 'In the solar system'); add('Width', b.galaxy ? lightYears(b.R * 2 / LY) : fmt(b.R * 2)); if (b.mass) add('Mass', `${b.mass >= 1e9 ? `${+(b.mass / 1e9).toPrecision(2)} billion` : b.mass >= 1e6 ? `${+(b.mass / 1e6).toPrecision(2)} million` : +b.mass.toPrecision(3)} Suns`); if (b.gravity && d.type !== 'hole') add('Gravity', `${b.gravity.toFixed(2)} m/s²`); }
  c.style.setProperty('--k', KINDS[kind ?? 'galaxy'][2]); c.querySelector('small').textContent = kind ? KINDS[kind][1] : 'Our universe'; c.querySelector('h3').textContent = b.name; c.querySelector('p').textContent = b.facts ?? ''; c.querySelector('dl').replaceChildren(...rows.flatMap(([k, v]) => { const t = document.createElement('dt'), e = document.createElement('dd'); t.textContent = k; e.textContent = v; return [t, e]; }));
}
$('choose').onclick = openMap;
$('zin').onclick = () => flatMap.step(1); $('zout').onclick = () => flatMap.step(-1); $('mecentre').onclick = () => { if (flatMap.space) spaceMap.fit(sysId); else if (flatMap.me) flatMap.centre(flatMap.me.lon, flatMap.me.lat, 9); };
$('inlive').onclick = () => { if (picked?.b.galaxy) jump(picked.b, true); };
$('unmark').onclick = () => { if (flatMap.space) { picked = null; spaceMap.sel = null; mapInfo(); return; } mark.on = false; if (ship.nav?.mark) ship.nav = null; if (target === mark) target = byName('Moon'); mapInfo(); }; $('closelive').onclick = () => { if (started) begin(); else show('home'); };
$('golive').onclick = () => {
  const goal = flatMap.space ? picked?.b : mark; if (!goal) return; begin(); if (ship.dead) return; if (mode === 'foot') { if (car?.on || !byShip(player.pos)) { target = goal; say(`${goal.name} marked`, 'Go to your ship, get in and press F', 5000); return; } interact(); }
  target = goal; endDrive(); Object.assign(ship, { nav: goal, face: null, auto: false, spot: null, safety: true }); say(`Flying to ${the(goal)}`, '', 2500);
};
addEventListener('resize', () => { if (!$('s-live').hidden) flatMap.draw(); });
function begin() {
  $('start').hidden = true; lock(); sound.start(); sound.volume(opts.vol); document.activeElement?.blur();
  if (!started) { started = true; view = 'ground'; home.hold = true; if (matchMedia('(prefers-reduced-motion: reduce)').matches) endDive(); else { dive = { t: 0 }; sound.dive(); } return; }
  view = 'ground'; playing = true; $('hud').hidden = false;
}
/** Straight back into the game. The browser only allows sound after a key or a click, so that follows with the first one. */
function resume() {
  $('splash').classList.add('off'); show('home'); begin(); const wake = () => { sound.start(); sound.volume(opts.vol); }; for (const n of ['keydown', 'pointerdown']) addEventListener(n, wake, { once: true });
}
function pause() {
  if (!playing) return; playing = false; pausedAt = performance.now(); keys.clear(); touch.rest(); ship.turbo = false; document.exitPointerLock?.();
  opener.last = null; $('pauseplace').textContent = [$('place').en, $('local').en].filter(Boolean).join(' · '); $('pausestats').textContent = `Crystals ${crystals.filter((c) => c.taken).length} of ${crystals.length} · Life ${life.seen.size} · Countries ${opts.visited.length} of ${places.countries.length}`;
  $('start').hidden = false; $('hud').hidden = true; show('pause');
}
$('play').onclick = $('resume').onclick = begin; $('pausemap').onclick = openMap; $('restart').onclick = () => location.reload();
document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { if (b.dataset.go === 'credits') $('aboutnow').textContent = `${places.cities.length.toLocaleString('en')} cities · ${systems[0].length} worlds${cosmos.ready ? ` · ${cosmos.n.toLocaleString('en')} stars · ${cosmos.g.toLocaleString('en')} galaxies · ${cosmos.holes.length + 11} measured black holes` : ''}`; if (b.dataset.go === 'credits') { const c = localStorage.getItem('begone.crash'); $('aboutcrash').hidden = !c; $('aboutcrashtext').textContent = c ?? ''; } show(b.dataset.go); }; }); document.querySelectorAll('.back').forEach((b) => { b.onclick = () => show(root()); });
let held = false; document.addEventListener('pointerlockchange', () => { const on = document.pointerLockElement === canvas; if (held && !on) pause(); held = on; });
addEventListener('keydown', (e) => { const typing = e.target === $('find'); if (!playing && started && (!$('s-live').hidden || !$('s-garage').hidden) && !$('start').hidden) { if (!e.repeat && (e.code === 'Escape' || e.code === 'KeyG' && !typing || e.code === 'KeyM' && !typing) && performance.now() - pausedAt > 300) begin(); return; } if (e.code !== 'Escape' && e.code !== 'KeyP' || e.repeat) return; if (playing) pause(); else if (!$('start').hidden && performance.now() - pausedAt > 400 && !$('play').disabled) { if ($('s-' + root()).hidden) { sound.back(); show(root()); } else if (started) begin(); } });
$('vol').value = opts.vol; $('sens').value = opts.sens; $('invert').checked = opts.invert;
$('vol').oninput = (e) => { opts.vol = +e.target.value; keep(); }; $('sens').oninput = (e) => { opts.sens = +e.target.value; keep(); }; $('invert').onchange = (e) => { opts.invert = e.target.checked; keep(); };
{ const e = $('u-lang'); e.value = opts.lang ?? 'auto'; e.onchange = () => { opts.lang = e.value; keep(); speak(opts.lang); }; }
// Texts that are not on the page itself: the maps, the list for the search, the dates.
onSpeak(() => { finder.forget(); listedAt = 0; $('eclipses').replaceChildren(); flatMap.art.clear(); flatMap.draw(); });
for (const k of ['speed', 'dist', 'space', 'temp']) { const e = $('u-' + k); e.value = units[k]; e.onchange = () => { units[k] = e.value; opts.units = { ...units }; keep(); drawRides(); updateNav(); }; }
const options = pages(opts, $, (what) => { if (what === 'level') { tryOut(opts, proven); playedOn = 0; keep(); setQuality(); } if (what === 'look') applyLook(); if (what === 'world') applyWorld(); if (what === 'screen') applyHud(); keep(); });
$('erase').onclick = (e) => { const b = e.currentTarget; if (!b.sure) { b.sure = true; b.textContent = 'Really erase everything?'; setTimeout(() => { b.sure = false; b.textContent = 'Erase progress'; }, 3000); return; } opts.seen = []; opts.taken = []; opts.visited = []; life.seen.clear(); crystals.forEach((c) => { c.taken = false; }); keep(); b.textContent = 'Erased'; setTimeout(() => { b.textContent = 'Erase progress'; }, 1500); };
$('now').onclick = () => { clock.t = Date.now(); clock.rate = 1; $('now').textContent = 'Clock set'; setTimeout(() => { $('now').textContent = 'Set the clock to right now'; }, 1500); };

const clockAt = (lon) => { const t = hourAt(lon), m = Math.floor(t * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** Moves the parked ship and the player off any building or tree they were put inside. */
function clearSpot(alone) {
  const d0 = ship.pos.subtract(home.pos).normalize(), f = tangent(rot(FWD, ship.q), d0), best = openSpot(d0, f, 460); unsure = !streets.known(best?.d ?? d0);
  if (!best) return; ship.q = look(tangent(f, best.g.n), best.g.n); ship.pos = home.pos.add(best.d.scale(best.g.r + GEAR)); if (alone) return; const u = boardDir(home), at = home.pos.add(u.scale(home.ground(u).r));
  Object.assign(player, { up: u, pos: at, heading: facing(at, u), face: facing(at, u) }); camQ = ship.q.clone(); camAbs = ship.pos.clone();
}
/** The closest place on a plate of sea ice with room for the ship, or null. */
function plateNear(u) {
  const e = new Vector3(-u.z, 0, u.x).normalize(), n = Vector3.Cross(e, u), at = (d, x, z) => d.add(e.scale(x / home.R)).add(n.scale(z / home.R)).normalize();
  for (let k = 0; k < 90; k++) { const a = k * 2.4, m = 7 * Math.sqrt(k), d = at(u, Math.cos(a) * m, Math.sin(a) * m); if ([[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].every(([x, z]) => home.ground(at(d, x, z)).ice)) return d; } return null;
}
/** Is there a river or a lake here, or within a few metres? */
const soaked = (d, m = 13) => { const e = new Vector3(-d.z, 0, d.x).normalize(), n = Vector3.Cross(e, d); return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => streets.kind(d.add(e.scale(a * m / home.R)).add(n.scale(b * m / home.R)).normalize()) === 2); };
/** The nearest level and dry place on Earth with room for the ship. More than 160 tries also look up to 1.5 km away, for the middle of a wide river. */
function openSpot(d0, f, tries = 160) {
  const at = d0.scale(home.R), solid = [...home.live].filter((n) => n.solids && Vector3.Distance(n.C, at) < n.rad + 9500 && Math.acos(clamp(dot(n.dir, d0), -1, 1)) * home.R < n.rad + 400).flatMap((n) => { const o = [], S = city.failed ? [...n.solids, ...n.invented] : n.solids; for (let i = 0; i < S.length; i += 4) o.push([n.C.x + S[i], n.C.y + S[i + 1], n.C.z + S[i + 2], S[i + 3]]); return o; });
  const r = Vector3.Cross(d0, f); let best = null, score = -1e9;
  for (let k = 0; k < tries; k++) {
    if (k >= 160 && best) break; const R = k < 160 ? 11 * Math.sqrt(k) : 139 * 1.008 ** (k - 160), a = k * 2.4, d = d0.add(f.scale(Math.cos(a) * R / home.R)).add(r.scale(Math.sin(a) * R / home.R)).normalize(), g = home.ground(d); if (g.liquid || dot(g.n, d) < 0.9 || k >= 160 && !streets.known(d) || soaked(d)) continue;
    const p = d.scale(g.r), room = solid.reduce((m, s) => Math.min(m, Math.hypot(p.x - s[0], p.y - s[1], p.z - s[2]) - s[3]), city.room(d, 40)) - R * 0.02; if (room > score) { score = room; best = { d, g }; } if (room > 22) break;
  }
  return best;
}
/** Puts the ship, the player and the Earth crystal at a real place, once its ground has loaded. */
async function travel(s) {
  if ($('play').disabled) return; pool.quiet = true; try { await trip(s); } catch (e) { console.error(e); $('splash').classList.add('off'); $('play').disabled = false; begin(); say('The trip did not work. Try again.'); } finally { pool.quiet = false; pool._next(); }
}
async function trip(s) {
  going = s; try { await fly(s); } finally { going = null; }
}
async function fly(s) {
  dropCar(); player.chute = false; ship.coast = false; volcanoes.told.clear(); $('play').disabled = true; $('splash').classList.remove('off'); status(`Flying to ${s[0]}`, 0.15); show(root()); view = 'ground'; home.hold = false;
  const near = lonLat(s[1], s[2]); elevation.ahead(near); await within(elevation.spot(near, 2600), 9000); status(`Building ${s[0]}`, 0.5);
  if (sysId) comeHome(); if (target?.cosmic) target = mark.on ? mark : home;
  if (ship.dead) { ship.dead = null; $('death').hidden = true; shipModel.root.setEnabled(true); }
  useAxes(home);
  const c = crystals.find((q) => q.planet === home); if (!c.taken) { c.dir = home.findSpot(near, 2500 / home.R, Math.random, 3); c.r = home.ground(c.dir).r; c.node.rotationQuaternion = look(tangent(FWD, c.dir), c.dir); }
  const d = home.findSpot(near, 150 / home.R, Math.random, 3), g = home.ground(d), wet = g.liquid; origin = s;
  Object.assign(ship, { ref: undefined, vel: Vector3.Zero(), throttle: 0, sx: 0, sy: 0, landed: !wet, auto: false, nav: null, face: null, drive: null, homing: false, hull: 1, temp: 288, body: home, pos: home.pos.add(d.scale(g.r + (wet ? 500 : GEAR))), q: look(tangent(scenic(home, d), g.n), g.n) });
  // Active volcanoes are met from the air, facing the summit.
  const sight = volcanoes.list.find((v) => v.active && dot(v.dir, near) > Math.cos(3000 / home.R));
  if (sight) { const t = tangent(near.subtract(sight.dir.scale(dot(near, sight.dir))).lengthSquared() > 1e-10 ? near.subtract(sight.dir) : FWD, sight.dir), u = sight.dir.add(t.scale(1700 / home.R)).normalize(); let top = 0; for (let i = 0; i <= 8; i++) top = Math.max(top, home.ground(Vector3.Lerp(sight.dir, u, i / 8).normalize()).r); ship.pos = home.pos.add(u.scale(top + 420)); ship.landed = false; ship.q = look(home.pos.add(sight.dir.scale(home.ground(sight.dir).r + 120)).subtract(ship.pos).normalize(), u); }
  if (wet || sight) { mode = 'ship'; astro.root.setEnabled(false); }
  else { mode = 'foot'; astro.root.setEnabled(true); const f = boardDir(home), at = home.pos.add(f.scale(home.ground(f).r)); Object.assign(player, { planet: home, up: f, pos: at, v: Vector3.Zero(), vr: 0, heading: facing(at, f), face: facing(at, f), pitch: 0.06, grounded: true }); }
  cockpit = false; warp = 0; newEntry(); camQ = ship.q.clone(); blend = 1; camAbs = ship.pos.clone(); home.finest = 0;
  const built = within(Promise.all([city.around(near), tunnels.around(near)]).catch(() => 0), 8000); // only now, or the houses would be thrown away as too far
  const t0 = performance.now(); await new Promise((r) => setTimeout(r, 300)); while (home.finest < home.terrain.maxLevel - 1 && performance.now() - t0 < 12000) await new Promise((r) => setTimeout(r, 100));
  while (mode === 'foot' && !streets.known(ship.pos.subtract(home.pos).normalize()) && performance.now() - t0 < 6000) await new Promise((r) => setTimeout(r, 100));
  await built; if (mode === 'foot') clearSpot();
  $('splash').classList.add('off'); $('play').disabled = false; started = false; begin();
}
const test = { speed: 1 }; // fast-forward used by automated tests
const told = new Set(); let drawnAt = 0;
engine.runRenderLoop(() => {
  // Behind an open menu 30 pictures a second are plenty, except in the options: there the display must show the real speed.
  const now = performance.now(), gap = now - drawnAt, limit = opts.look.limit; if (started && !playing && !dive && gap < 30 && $('s-settings').hidden || limit && gap < 1000 / limit - 2) return; drawnAt = now;
  if (playing && !document.hidden) { if (opts.quality === 'auto' && !(limit && limit < 60)) governor.frame(gap); } else governor.rest();
  stats.begin(); stats.frame(gap, now, opts.hud, opts.quality === 'auto' ? `Automatic (${Q.name})` : opts.quality[0].toUpperCase() + opts.quality.slice(1), scene.getActiveMeshes().length);
  // One mistake in one frame must not stop the picture.
  try { for (let i = 0; i < test.speed; i++) step(Math.min(0.05, (limit ? gap : engine.getDeltaTime()) / 1000)); } catch (e) { if (!told.has(e.message)) { told.add(e.message); console.error(e); } } try { if (diving.on) diving.render(); else scene.render(); } finally { stats.end(); } });
addEventListener('resize', () => { engine.resize(); applyQuality(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && touch.on) pause(); }); // a call or another app
status('Shaping the ground', 0.7);
const bootAt = performance.now(), ready = setInterval(() => { $('loadfill').style.transform = `scaleX(${0.7 + 0.3 * home.finest / home.terrain.maxLevel})`; if (home.finest >= home.terrain.maxLevel - 1 && settled || performance.now() - bootAt > 14000) { clearInterval(ready); opened = true; openedAt = performance.now(); clearSpot(); $('play').disabled = false; if (goOn) resume(); else loaded(); } }, 100);
if (import.meta.env.DEV) window.__game = { reefDive: diving, nearSea, pilot, flightDebug, night, flocks, lit, cosmos, deep, deepAt, deepTo, jump, moveDeepTo: (p) => { const g = deep.guest.p; deep.body.pos = new Vector3(...p.map((v, i) => (g[i] - v) * LY)).addInPlace(ship.pos); deep.near = null; }, ocean, sunFree, systems, turning, toWorld, useAxes, farLights, Q, World, opts, applyQuality, pipe, sunLight, ice: seaIce, movers, get nearNow() { return nearNow; }, astro, meteors, test, sky, life, craft, clock, elevation, photos, places, store, travel, pause, mark, flatMap, mini, openSpot, city, streets, volcanoes, aurora, lights, lightsNow, sea, signs, shops, tunnels, rails, trains, traffic, parked, weather, get ride() { return ride; }, stopSpot, stopSigns, getIn, jump, spaceMap, callShip, get car() { return car; }, get diving() { return !!dive; }, get started() { return started; }, hourAt, STARTS, ship, player, crystals, scene, engine, camera, keys, look, tangent, Vector3, pool, live, byName, placeNear, lonLat, get bodies() { return bodies; }, get mode() { return mode; }, get warp() { return warp; }, set target(t) { target = byName(t) ?? listed().find((b) => b.name === t) ?? [...spotsOf.values()].flat().find((b) => b.name === t); }, get target() { return target; }, ready: () => home.finest };
