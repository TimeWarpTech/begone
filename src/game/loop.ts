// The render loop and the end of loading.
import { Q } from '#core/quality.ts';
import { touch } from '#core/touch.ts';
import { engine, playButton } from '#game/boot.ts';
import { step } from '#game/frame.ts';
import { applyQuality, governor, stats } from '#game/graphics.ts';
import { opts } from '#game/input.ts';
import { loaded } from '#game/menu.ts';
import { scene } from '#game/render.ts';
import { diving } from '#game/rig.ts';
import { pause, resume } from '#game/session.ts';
import { state } from '#game/state.ts';
import { clearSpot } from '#game/travel.ts';
import { $ } from '#game/util.ts';
import { goOn, home, settled, status } from '#game/worlds.ts';

export const test = { speed: 1 }; // fast-forward used by automated tests
const told = new Set<string>();
let drawnAt = 0;

export function initLoop() {
  engine.runRenderLoop(() => {
    // Behind an open menu 30 pictures a second are plenty, except in the options: there the display must show the real speed.
    const now = performance.now(),
      gap = now - drawnAt,
      limit = opts.look.limit;
    if (
      (state.started && !state.playing && !state.dive && gap < 30 && $('s-settings').hidden) ||
      (limit && gap < 1000 / limit - 2)
    )
      return;
    drawnAt = now;
    if (state.playing && !document.hidden) {
      if (opts.quality === 'auto' && !(limit && limit < 60)) governor.frame(gap);
    } else governor.rest();
    stats.begin();
    stats.frame(
      gap,
      now,
      opts.hud,
      opts.quality === 'auto' ? `Automatic (${Q.name})` : opts.quality[0].toUpperCase() + opts.quality.slice(1),
      scene.getActiveMeshes().length,
    );
    // One mistake in one frame must not stop the picture.
    try {
      for (let i = 0; i < test.speed; i++) step(Math.min(0.05, (limit ? gap : engine.getDeltaTime()) / 1000));
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (!told.has(m)) {
        told.add(m);
        console.error(e);
      }
    }
    try {
      if (diving.on) diving.render();
      else scene.render();
    } finally {
      stats.end();
    }
  });
  addEventListener('resize', () => {
    engine.resize();
    applyQuality();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && touch.on) pause();
  }); // a call or another app
  status('Shaping the ground', 0.7);
  const bootAt = performance.now();
  const ready = setInterval(() => {
    $('loadfill').style.transform = `scaleX(${0.7 + (0.3 * home.finest) / home.terrain.maxLevel})`;
    if ((home.finest >= home.terrain.maxLevel - 1 && settled) || performance.now() - bootAt > 14000) {
      clearInterval(ready);
      state.opened = true;
      state.openedAt = performance.now();
      clearSpot();
      playButton().disabled = false;
      if (goOn) resume();
      else loaded();
    }
  }, 100);
}
