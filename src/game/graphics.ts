// Graphics options, and what is saved.

import { Stats } from '#core/perf.ts';
import { Governor, Q, use, World } from '#core/quality.ts';
import { proved } from '#core/rescue.ts';
import { HUD } from '#core/settings.ts';
import { best, busy, engine, NAMES } from '#game/boot.ts';
import { movers } from '#game/celestial.ts';
import { nearOf } from '#game/detail.ts';
import { keep, opts } from '#game/input.ts';
import { whereAmI } from '#game/mapScreen.ts';
import { pipe, scene, shadows, sunLight } from '#game/render.ts';
import { casters, reentryFx, restack } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { parked, traffic, trains } from '#game/transit.ts';
import { $, must } from '#game/util.ts';
import { places } from '#game/worlds.ts';
import { PlumeQuality } from '#ship/plume.ts';
import { C } from '#world/bodies.ts';
import { setLite } from '#world/shaders.ts';

export let governor: Governor;
let shadowSize: number;
export let stats: Stats;
export let proven: import('#core/rescue.ts').GraphicsChoice;

export function applyQuality() {
  const auto = opts.quality === 'auto',
    mine = opts.quality === 'custom';
  use(auto ? governor.level : mine ? 1 : NAMES.indexOf(opts.quality), mine ? (opts.gfx ?? undefined) : undefined);
  const extra = auto ? governor.extra : 1,
    screen = devicePixelRatio || 1;
  engine.setHardwareScalingLevel(
    Q.scale
      ? 1 / (screen * Q.scale)
      : Math.max(1 / Math.min(screen, Q.dpr), Math.sqrt((innerWidth * innerHeight) / Q.pixels)) * extra,
  );
  // The film effects work on the finished picture. Without this, every switch would check all materials of the world again, which stops the game for a moment.
  scene._forceBlockMaterialDirtyMechanism(state.started);
  const most = Math.min(Q.samples, engine.getCaps().maxMSAASamples || 1);
  if (pipe.samples !== most) pipe.samples = most;
  if (pipe.fxaaEnabled !== Q.fxaa) pipe.fxaaEnabled = Q.fxaa;
  if (pipe.bloomEnabled !== Q.bloom) pipe.bloomEnabled = Q.bloom;
  scene._forceBlockMaterialDirtyMechanism(false);
  setLite(Q.lite);
  if (Q.shadow && shadowSize !== Q.shadow) {
    shadowSize = shadows.mapSize = Q.shadow;
    must(shadows.getShadowMap()).renderList = [...casters];
  }
  must(shadows.getShadowMap()).refreshRate = Q.shadowEvery;
  sunLight.shadowEnabled = Q.shadow > 0;
  reentryFx.quality.steps = Q.lite ? 36 : 72;
  PlumeQuality.steps = ({ low: 20, medium: 32, high: 48, ultra: 64 } as Record<string, number>)[Q.name] ?? 32;
  restack();
}
/** What the player likes: brightness, film effects and so on. */
export function applyLook() {
  const L = opts.look,
    I = pipe.imageProcessing;
  I.exposure = 1.15 * L.bright;
  I.contrast = 1.1 * L.contrast;
  I.vignetteEnabled = L.vignette;
  if (pipe.sharpenEnabled !== L.sharpen > 0) pipe.sharpenEnabled = L.sharpen > 0;
  if (L.sharpen) pipe.sharpen.edgeAmount = L.sharpen;
  if (pipe.grainEnabled !== L.grain) pipe.grainEnabled = L.grain;
  if (L.grain) {
    pipe.grain.intensity = 9;
    pipe.grain.animated = true;
  }
  if (pipe.chromaticAberrationEnabled !== L.fringe) pipe.chromaticAberrationEnabled = L.fringe;
  if (L.fringe) {
    pipe.chromaticAberration.aberrationAmount = 18;
    pipe.chromaticAberration.radialIntensity = 1;
  }
  restack(); // switching an effect puts it behind the haze again
}
/** Something in the world was switched on or off. What is already there goes at once. */
export function applyWorld() {
  if (!World.cars) traffic.clear();
  else if (traffic.list.length > Q.cars * World.cars) {
    traffic.clear();
  }
  if (!World.parked) parked.clear();
  trains.only();
  if (state.ride && !trains.list.includes(state.ride.t)) state.ride = null;
  movers.only();
}
export const applyHud = () => {
  for (const k in HUD) document.body.classList.toggle('no-' + k, !opts.hud[k as keyof typeof HUD]);
};
export function setQuality() {
  governor.top = best;
  governor.level = Math.min(best, opts.auto ?? best);
  governor.extra = 1;
  governor.locked = false;
  governor.rest();
  applyQuality();
}
const placeName = () => places.near(must(whereAmI()).lon, must(whereAmI()).lat, 60, 1)[0]?.name ?? 'your place';

export function initGraphics() {
  // Draw near tiles first so hidden ground is skipped, and lower the resolution a little if the GPU falls behind.
  scene.setRenderingOrder(0, (a, b) => nearOf(a.getMesh()) - nearOf(b.getMesh()));
  governor = new Governor(0, () => {
    opts.auto = governor.level;
    keep();
    applyQuality();
  });
  shadowSize = Q.shadow || 1024;
  if (!(opts.set <= 10 * C)) opts.set = 1e6;
  setQuality();
  applyLook();
  applyHud();
  stats = new Stats($('fps'), engine);
  state.whereTo = () => {
    const me = whereAmI(),
      to: [string, number, number, boolean?] | null = state.going ?? (me && [placeName(), me.lon, me.lat]);
    return to && [to[0], to[1], to[2], !!state.going || state.started];
  };
  state.wasSet = opts;
  // New graphics settings count as good after 20 seconds of play.
  proven = opts.trial ?? { quality: opts.quality, gfx: opts.gfx, auto: opts.auto };
  setInterval(() => {
    if (!opts.trial || !state.playing || document.hidden || busy.length) return;
    if (++state.playedOn >= 20) {
      proven = proved(opts);
      state.playedOn = 0;
      keep();
    }
  }, 1000);
}
