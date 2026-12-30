// The canvas, the loading screen, the 3D engine and what to do when the graphics card stops.

import type { Effect as ShaderEffect } from '#core/babylon.ts';
import { Engine } from '#core/babylon.ts';
import { speak } from '#core/i18n.ts';
import { guess, LEVELS, Q, use, World } from '#core/quality.ts';
import { persist, report, stepBack } from '#core/rescue.ts';
import { state } from '#game/state.ts';
import type { GameOptions } from '#game/types.ts';
import { $, field } from '#game/util.ts';

export let canvas: HTMLCanvasElement;
export let saved: Partial<GameOptions>;
export let engine: Engine;
export let NAMES: string[];
export let best: number;

/** Something went wrong while loading: says so on the loading screen, where a black page would say nothing. */
const trouble = (t: string) => {
  $('splash').classList.remove('off', 'ready');
  $('loadtext').textContent = t;
};
let refused = '';
/** Help below the message on the loading screen, with a button to try again. */
const helpWith = (t: string) => {
  $('loadhelp').hidden = false;
  $('loadhow').textContent = t;
  $('loadwhy').textContent = [refused, localStorage.getItem('begone.crash')].filter(Boolean).join('\n');
};
const NO3D =
  'If it stays like this: close and open the browser, switch on graphics acceleration in its settings (System), and update the driver of the graphics card.';
const building = () => {
  try {
    return [
      ...new Set(
        Object.values(engine['_compiledEffects'])
          .filter((e: ShaderEffect) => !e.isReady())
          .map((e: ShaderEffect) =>
            String(typeof e.name === 'string' ? e.name : (e.name?.fragment ?? e.name)).slice(0, 30),
          ),
      ),
    ].slice(0, 8);
  } catch {
    return [];
  }
};
export let busy: string[] = [];
export const playButton = () => field('play', HTMLButtonElement);

export async function initBoot() {
  canvas = field('c', HTMLCanvasElement);
  saved = JSON.parse(localStorage.getItem('begone') ?? '{}');
  canvas.addEventListener('webglcontextcreationerror', (e) => {
    refused = (e instanceof WebGLContextEvent && e.statusMessage) || refused;
  });
  $('loadagain').onclick = () => location.reload();
  await speak(saved.lang).catch(() => {});
  // After the graphics card stopped, Windows browsers often refuse 3D graphics for some time. So the game keeps asking.
  engine = await persist(
    (n) =>
      new Engine(canvas, false, {
        stencil: false,
        powerPreference: n % 2 ? 'default' : 'high-performance',
        doNotHandleContextLost: true,
      }),
    (n) => {
      if (!n) {
        trouble('Waiting for the 3D graphics');
        if (saved.trial) {
          stepBack(saved, 1);
          localStorage.setItem('begone', JSON.stringify(saved));
        }
      }
      if (n === 5) {
        trouble('The 3D graphics did not start yet. Trying again by itself');
        helpWith(NO3D);
      }
    },
  ).catch((e) => {
    trouble('The 3D graphics did not start.');
    helpWith(NO3D);
    throw e;
  });
  $('loadhelp').hidden = true;
  state.wasSet = saved;
  setInterval(() => {
    busy = building();
  }, 250);
  const cardName = engine.getGlInfo().renderer;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    engine.stopRenderLoop();
    let past: number[] = [];
    try {
      past = JSON.parse(sessionStorage.getItem('begone.lost') ?? 'null') ?? [];
    } catch {
      /* first time */
    }
    past = past.filter((t) => Date.now() - t < 6e5).concat(Date.now());
    sessionStorage.setItem('begone.lost', JSON.stringify(past));
    localStorage.setItem(
      'begone.crash',
      report({
        when: new Date().toISOString().slice(0, 16),
        card: cardName,
        set: state.wasSet.quality ?? 'auto',
        before: state.wasSet.trial?.quality,
        busy,
        why: e instanceof WebGLContextEvent ? e.statusMessage : undefined,
      }),
    );
    try {
      const to = state.whereTo();
      if (to) sessionStorage.setItem('begone.back', JSON.stringify(to));
    } catch {
      /* it stopped while loading */
    }
    const back = stepBack(state.wasSet, past.length);
    localStorage.setItem('begone', JSON.stringify(state.wasSet));
    if (past.length > 3) {
      trouble('The graphics card keeps stopping. Close other heavy tabs, then reload the page.');
      helpWith(NO3D);
      return;
    }
    trouble(
      back
        ? 'That setting stopped the graphics card. Going back to the one before'
        : past.length > 1
          ? 'The graphics card stopped. Starting again with less detail'
          : 'The graphics card stopped. Starting again where you were',
    );
    setTimeout(() => location.reload(), 1500);
  });
  NAMES = LEVELS.map((l) => l.name);
  best = guess(engine);
  saved.quality =
    new Map([
      ['fast', 'low'],
      ['normal', 'auto'],
      ['sharp', 'high'],
    ]).get(saved.quality ?? '') ??
    saved.quality ??
    'auto';
  if (saved.quality !== 'auto' && !NAMES.includes(saved.quality) && !(saved.quality === 'custom' && saved.gfx))
    saved.quality = 'auto';
  Object.assign(World, saved.world);
  if (Object.is(World.meteors, true)) World.meteors = 1;
  {
    const i =
      saved.quality === 'auto'
        ? Math.min(best, saved.auto ?? best)
        : saved.quality === 'custom'
          ? 1
          : NAMES.indexOf(saved.quality);
    use(i, saved.quality === 'custom' ? (saved.gfx ?? undefined) : undefined);
    Q.street = Q.tex ? 1024 : 512;
    Q.sky = Q.tex > 1 ? 2048 : 1024;
  }
}
