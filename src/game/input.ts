// The options, the keys, the mouse, the touch screen and the speed you set in space.

import { clamp } from '#core/math.ts';
import type { World } from '#core/quality.ts';
import { HUD, LOOK } from '#core/settings.ts';
import { Sound } from '#core/sound.ts';
import { pad, touch } from '#core/touch.ts';
import type { PutTarget } from '#core/types.ts';
import { units } from '#core/units.ts';
import { ship } from '#game/actors.ts';
import { canvas, saved } from '#game/boot.ts';
import { pickSpot } from '#game/hud.ts';
import { state } from '#game/state.ts';
import { $, must } from '#game/util.ts';
import type { SavedLook } from '#life/types.ts';
import { LY, WARP_MAX } from '#space/cosmos.ts';
import { C } from '#world/bodies.ts';

export let opts: {
  gfx?: (Partial<import('#core/quality.ts').Quality> & Record<string, unknown>) | undefined;
  auto?: number;
  world?: typeof World;
  trial?: import('#core/rescue.ts').GraphicsChoice;
  lang?: string;
  units?: Partial<typeof units>;
  person?: SavedLook;
  vol: number;
  sens: number;
  invert: boolean;
  quality: string;
  pace: string;
  set: number;
  fps: boolean;
  flight: string;
  ship: string;
  paint: number;
  suit: number;
  seen: string[];
  taken: string[];
  visited: string[];
  look: {
    fov: number;
    limit: number;
    bright: number;
    contrast: number;
    sharpen: number;
    vignette: boolean;
    grain: boolean;
    fringe: boolean;
    shake: boolean;
  };
  hud: {
    pCpu: boolean;
    pGpu: boolean;
    pRam: boolean;
    pLow: boolean;
    pGraph: boolean;
    pScene: boolean;
    mini: boolean;
    worlds: boolean;
    places: boolean;
    names: boolean;
    keys: boolean;
    stats: number;
  };
};
export let sound: Sound;

const promptText = () => ($('prompt') as PutTarget & HTMLElement).en;
export const keys = new Set<string>();
export const pressed = new Set<string>();
let lastShift = -1e9;
// The speed in space that you set yourself: + and -, the wheel, or the two buttons. A tap goes to the next round number, holding runs on faster and faster.
const paceHeld: { by: number; t: number; code: string; save?: ReturnType<typeof setTimeout> } = {
  by: 0,
  t: 0,
  code: '',
};
const SLOWEST = 100;
const twoDigits = (v: number) => +v.toPrecision(2);
export const bySelf = () =>
  opts.pace === 'manual' &&
  state.mode === 'ship' &&
  ship.own &&
  !ship.coast &&
  (!ship.phys || !!state.sysId) &&
  !ship.landed &&
  !ship.dead &&
  !ship.deep &&
  !(ship.rock > 0);
const paceKey = (e: KeyboardEvent) =>
  !bySelf()
    ? 0
    : e.key === '+' || e.code === 'NumpadAdd'
      ? 1
      : e.key === '-' || e.code === 'NumpadSubtract' || e.code === 'Minus'
        ? -1
        : e.code === 'Equal'
          ? 1
          : 0; // these two signs are on other keys in every country
export const setPace = (v: number) => {
  opts.set = clamp(v, SLOWEST, WARP_MAX);
  clearTimeout(paceHeld.save);
  paceHeld.save = setTimeout(keep, 800);
};
let homePace = 0;
/** In arcade the set speed caps the ship, and one for the planets would stand still between the stars. So out there it is a light year a second, and back home yours again. */
export function starPace(out: boolean) {
  if (out && opts.flight !== 'sim' && opts.set <= 10 * C) {
    homePace = opts.set;
    setPace(LY);
  } else if (!out && opts.set > 10 * C) setPace(homePace || 1e6);
}
function pace(by: number) {
  if (!by) {
    if (paceHeld.by && paceHeld.t > 0.35) setPace(twoDigits(opts.set));
    paceHeld.by = 0;
    paceHeld.code = '';
    return;
  }
  paceHeld.by = by;
  paceHeld.t = 0;
  const e = 10 ** Math.floor(Math.log10(opts.set) + 1e-9),
    l = [0.1, 0.2, 0.5, 1, 2, 5, 10].map((q) => +(q * e).toPrecision(1));
  setPace(by > 0 ? must(l.find((q) => q > opts.set * 1.001)) : must(l.findLast((q) => q < opts.set * 0.999)));
  sound.click();
}
export const paceRun = (dt: number) => {
  if (!paceHeld.by) return;
  if (!bySelf()) {
    pace(0);
    return;
  }
  paceHeld.t += dt;
  if (paceHeld.t > 0.35) setPace(opts.set * 10 ** (paceHeld.by * dt * clamp((paceHeld.t - 0.35) * 2, 0.6, 5)));
};
export const lock = () => {
  if (touch.on) {
    if (!document.fullscreenElement)
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
    navigator.wakeLock?.request('screen').catch(() => {});
    return;
  }
  try {
    canvas.requestPointerLock()?.catch?.(() => {});
  } catch {
    /* arrow keys still steer */
  }
};
export const key = (...c: string[]) =>
  c.some((k) => keys.has(k)) ? 1 : touch.on ? Math.max(...c.map((k) => pad[k] ?? 0)) : 0;
export const keep = () => localStorage.setItem('begone', JSON.stringify(opts));

export function initInput() {
  opts = {
    vol: 0.5,
    sens: 1,
    invert: false,
    quality: 'auto',
    pace: 'manual',
    set: 1e6,
    fps: false,
    flight: 'arcade',
    ship: 'atlas',
    paint: 0,
    suit: 0,
    seen: [],
    taken: [],
    visited: [],
    ...saved,
    look: { ...LOOK, ...saved.look },
    hud: { ...HUD, stats: saved.fps ? 1 : 0, ...saved.hud },
  };
  Object.assign(units, opts.units);
  addEventListener('keydown', (e) => {
    if (!state.playing || e.metaKey || e.ctrlKey) return;
    if (['Space', 'Tab'].includes(e.code) || e.code.startsWith('Arrow')) e.preventDefault();
    const by = paceKey(e);
    if (by) {
      if (!e.repeat) {
        paceHeld.code = e.code;
        pace(by);
      }
      return;
    }
    if (!e.repeat) {
      pressed.add(e.code);
      if (e.code.startsWith('Shift')) {
        ship.turbo = performance.now() - lastShift < 380;
      }
    }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === paceHeld.code) pace(0);
    if (e.code.startsWith('Shift')) {
      ship.turbo = false;
      lastShift = performance.now();
    }
    if (e.key === 'Meta') keys.clear();
  });
  addEventListener('blur', () => {
    keys.clear();
    pace(0);
  });
  addEventListener(
    'wheel',
    (e) => {
      if (state.playing && bySelf() && !e.ctrlKey)
        setPace(opts.set * 10 ** (-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) / 700));
    },
    { passive: true },
  );
  for (const [id, by] of [
    ['slower', -1],
    ['faster', 1],
  ] as const) {
    const b = $(id);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        /* it is already gone */
      }
      pace(by);
    });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, () => pace(0));
  }
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas) {
      state.mx += clamp(e.movementX, -200, 200) * opts.sens;
      state.my += clamp(e.movementY, -200, 200) * opts.sens * (opts.invert ? -1 : 1);
    }
  });
  sound = new Sound();
  // With the mouse captured, a click gets you in or out of a parked ship.
  touch.start(canvas, $('hud'), (x, y) => {
    state.mx += x * opts.sens;
    state.my += y * opts.sens * (opts.invert ? -1 : 1);
  });
  touch.flip = () => opts.invert;
  $('nav').addEventListener('pointerdown', (e) => {
    const row = e.target instanceof Element && e.target.closest('#nav > div');
    if (touch.on && row) {
      e.preventDefault();
      pickSpot([...$('nav').children].indexOf(row));
    }
  });
  $('navkeys').addEventListener('pointerdown', (e) => {
    const c = e.target instanceof HTMLElement ? e.target.dataset.code : undefined;
    if (c) {
      e.preventDefault();
      $('hud').classList.remove('list');
      pressed.add(c);
    }
  });
  canvas.addEventListener('click', () => {
    if (!state.playing || touch.on) return;
    const held = document.pointerLockElement === canvas;
    if (!held) lock();
    if (state.mode === 'ship' ? ship.landed : held) pressed.add('KeyE');
  });
  $('prompt').addEventListener('click', () => {
    if (state.playing && !touch.on && (state.mode === 'foot' || ship.landed || promptText()?.includes('E to')))
      pressed.add('KeyE');
  });
}
