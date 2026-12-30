// Playing and pausing, and the settings.
import { clock } from '#core/clock.ts';
import { onSpeak, speak } from '#core/i18n.ts';
import { tryOut } from '#core/rescue.ts';
import { pages } from '#core/settings.ts';
import { touch } from '#core/touch.ts';
import type { PutTarget } from '#core/types.ts';
import { units } from '#core/units.ts';
import { ship } from '#game/actors.ts';
import { canvas, playButton } from '#game/boot.ts';
import { crystals } from '#game/crystals.ts';
import { cosmos } from '#game/deepSpace.ts';
import { applyHud, applyLook, applyWorld, proven, setQuality } from '#game/graphics.ts';
import { updateNav } from '#game/hud.ts';
import { keep, keys, lock, opts, sound } from '#game/input.ts';
import { flatMap, openMap } from '#game/mapScreen.ts';
import { endDive, opener, root, show } from '#game/menu.ts';
import { state } from '#game/state.ts';
import { life } from '#game/surroundings.ts';
import { $, field, must } from '#game/util.ts';
import { drawRides } from '#game/wardrobe.ts';
import { home, places, systems } from '#game/worlds.ts';

export let options: {
  paint: () => void;
  turn: (d: number) => void;
};

export function begin() {
  $('start').hidden = true;
  lock();
  sound.start();
  sound.volume(opts.vol);
  (document.activeElement as HTMLElement | null)?.blur();
  if (!state.started) {
    state.started = true;
    state.view = 'ground';
    home.hold = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) endDive();
    else {
      state.dive = { t: 0 };
      sound.dive();
    }
    return;
  }
  state.view = 'ground';
  state.playing = true;
  $('hud').hidden = false;
}
/** Straight back into the game. The browser only allows sound after a key or a click, so that follows with the first one. */
export function resume() {
  $('splash').classList.add('off');
  show('home');
  begin();
  const wake = () => {
    sound.start();
    sound.volume(opts.vol);
  };
  for (const n of ['keydown', 'pointerdown']) addEventListener(n, wake, { once: true });
}
export function pause() {
  if (!state.playing) return;
  state.playing = false;
  state.pausedAt = performance.now();
  keys.clear();
  touch.rest();
  ship.turbo = false;
  document.exitPointerLock?.();
  opener.last = null;
  $('pauseplace').textContent = [$('place'), $('local')]
    .map((e) => (e as PutTarget).en)
    .filter(Boolean)
    .join(' · ');
  $('pausestats').textContent =
    `Crystals ${crystals.filter((c) => c.taken).length} of ${crystals.length} · Life ${life.seen.size} · Countries ${opts.visited.length} of ${places.countries.length}`;
  $('start').hidden = false;
  $('hud').hidden = true;
  show('pause');
}
let held = false;

export function initSession() {
  $('play').onclick = $('resume').onclick = begin;
  $('pausemap').onclick = openMap;
  $('restart').onclick = () => location.reload();
  document.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.go === 'credits')
        $('aboutnow').textContent =
          `${places.cities.length.toLocaleString('en')} cities · ${systems[0].length} worlds${cosmos.ready ? ` · ${cosmos.n.toLocaleString('en')} stars · ${cosmos.g.toLocaleString('en')} galaxies · ${cosmos.holes.length + 11} measured black holes` : ''}`;
      if (b.dataset.go === 'credits') {
        const c = localStorage.getItem('begone.crash');
        $('aboutcrash').hidden = !c;
        $('aboutcrashtext').textContent = c ?? '';
      }
      show(must(b.dataset.go));
    };
  });
  document.querySelectorAll<HTMLElement>('.back').forEach((b) => {
    b.onclick = () => show(root());
  });
  document.addEventListener('pointerlockchange', () => {
    const on = document.pointerLockElement === canvas;
    if (held && !on) pause();
    held = on;
  });
  addEventListener('keydown', (e) => {
    const typing = e.target === $('find');
    if (!state.playing && state.started && (!$('s-live').hidden || !$('s-garage').hidden) && !$('start').hidden) {
      if (
        !e.repeat &&
        (e.code === 'Escape' || (e.code === 'KeyG' && !typing) || (e.code === 'KeyM' && !typing)) &&
        performance.now() - state.pausedAt > 300
      )
        begin();
      return;
    }
    if ((e.code !== 'Escape' && e.code !== 'KeyP') || e.repeat) return;
    if (state.playing) pause();
    else if (!$('start').hidden && performance.now() - state.pausedAt > 400 && !playButton().disabled) {
      if ($('s-' + root()).hidden) {
        sound.back();
        show(root());
      } else if (state.started) begin();
    }
  });
  field('vol', HTMLInputElement).value = String(opts.vol);
  field('sens', HTMLInputElement).value = String(opts.sens);
  field('invert', HTMLInputElement).checked = opts.invert;
  field('vol', HTMLInputElement).oninput = (e) => {
    opts.vol = +(e.target as HTMLInputElement).value;
    keep();
  };
  field('sens', HTMLInputElement).oninput = (e) => {
    opts.sens = +(e.target as HTMLInputElement).value;
    keep();
  };
  field('invert', HTMLInputElement).onchange = (e) => {
    opts.invert = (e.target as HTMLInputElement).checked;
    keep();
  };
  {
    const e = field('u-lang', HTMLSelectElement);
    e.value = opts.lang ?? 'auto';
    e.onchange = () => {
      opts.lang = e.value;
      keep();
      speak(opts.lang);
    };
  }
  // Texts that are not on the page itself: the maps, the list for the search, the dates.
  onSpeak(() => {
    must(state.finder).forget();
    state.listedAt = 0;
    $('eclipses').replaceChildren();
    flatMap.art.clear();
    flatMap.draw();
  });
  for (const k of ['speed', 'dist', 'space', 'temp'] as const) {
    const e = field('u-' + k, HTMLSelectElement);
    e.value = units[k];
    e.onchange = () => {
      units[k] = e.value;
      opts.units = { ...units };
      keep();
      drawRides();
      updateNav();
    };
  }
  options = pages(opts, $, (what) => {
    if (what === 'level') {
      tryOut(opts, proven);
      state.playedOn = 0;
      keep();
      setQuality();
    }
    if (what === 'look') applyLook();
    if (what === 'world') applyWorld();
    if (what === 'screen') applyHud();
    keep();
  });
  $('erase').onclick = (e) => {
    const b = e.currentTarget as HTMLElement & { sure?: boolean };
    if (!b.sure) {
      b.sure = true;
      b.textContent = 'Really erase everything?';
      setTimeout(() => {
        b.sure = false;
        b.textContent = 'Erase progress';
      }, 3000);
      return;
    }
    opts.seen = [];
    opts.taken = [];
    opts.visited = [];
    life.seen.clear();
    crystals.forEach((c) => {
      c.taken = false;
    });
    keep();
    b.textContent = 'Erased';
    setTimeout(() => {
      b.textContent = 'Erase progress';
    }, 1500);
  };
  $('now').onclick = () => {
    clock.t = Date.now();
    clock.rate = 1;
    $('now').textContent = 'Clock set';
    setTimeout(() => {
      $('now').textContent = 'Set the clock to right now';
    }, 1500);
  };
}
