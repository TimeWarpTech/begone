// The menus, the title and the dive into the game.
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { smooth } from '#core/noise.ts';
import { touch } from '#core/touch.ts';
import { player, ship } from '#game/actors.ts';
import { crystals } from '#game/crystals.ts';
import { opts, sound } from '#game/input.ts';
import { say } from '#game/messages.ts';
import { options } from '#game/session.ts';
import { astro } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import type { OptionControl } from '#game/types.ts';
import { $, FWD, look, must, rot, tangent, UP } from '#game/util.ts';
import { drawExtras, drawHangar, drawPerson, showPerson, studio } from '#game/wardrobe.ts';
import { home, status } from '#game/worlds.ts';
import { DIM } from '#ship/shipLayout.ts';

let spin = 0;
/** Where the camera is while a menu is open: above the turning Earth, around the ship in the hangar, or diving down to the player. */
export function menuCamera(dt: number, pos: Vector3, q: Quaternion) {
  if (state.playing || (state.view === 'ground' && !state.dive)) return null;
  spin += dt;
  if (state.view === 'person') {
    const up = player.up ?? player.pos.subtract(player.planet.pos).normalize(),
      H = astro.size.H,
      f = tangent(player.face, up),
      a = Math.sin(spin * 0.45) * 0.9,
      o = f.scale(Math.cos(a)).add(Vector3.Cross(up, f).scale(Math.sin(a))),
      mid = player.pos.add(up.scale(H * 0.55)),
      at = mid.add(o.scale(H * 2.3)).add(up.scale(H * 0.12)),
      z = mid.subtract(at).normalize();
    return { pos: at, q: Quaternion.RotationAxis(up, -0.2).multiply(look(z, up)) };
  }
  if (state.view === 'hangar') {
    const up = ship.pos.subtract(ship.body.pos).normalize(),
      f = tangent(rot(FWD, ship.q), up),
      a = spin * 0.35 + 2.4,
      o = f.scale(Math.cos(a)).add(Vector3.Cross(up, f).scale(Math.sin(a))),
      at = ship.pos.add(o.scale(DIM.hangarDistance)).add(up.scale(DIM.hangarHeight - DIM.gear)),
      z = ship.pos.subtract(at).normalize();
    return { pos: at, q: Quaternion.RotationAxis(up, -0.26).multiply(look(z, up)) };
  }
  if (state.started && !state.dive) return null;
  const F = pos.subtract(home.pos),
    l = F.length(),
    df = F.scale(1 / l),
    e = tangent(UP, df),
    n = Vector3.Cross(df, e),
    w = spin * 0.02,
    ds = df
      .add(e.scale(-0.35 * Math.cos(w)))
      .add(n.scale(0.3 * Math.sin(w) + 0.25))
      .normalize(),
    wide = Math.min(1, innerWidth / innerHeight / 1.6);
  const back = look(ds.scale(-1), tangent(UP, ds)),
    aside = Quaternion.RotationAxis(tangent(UP, ds), -0.34 * wide).multiply(back);
  if (!state.dive) return { pos: home.pos.add(ds.scale(home.R * 2.7)), q: aside };
  state.dive.t += dt / 3.6;
  if (state.dive.t >= 1) {
    endDive();
    return null;
  }
  const k = smooth(0, 1, state.dive.t),
    alt = Math.exp(Math.log(home.R * 1.7) * (1 - k) + Math.log(4) * k),
    d = Vector3.Lerp(ds, df, smooth(0, 0.55, state.dive.t)).normalize(),
    at = home.pos.add(d.scale(l - 4 + alt)),
    down = look(d.scale(-1), tangent(rot(FWD, q), d));
  return {
    pos: at,
    q: Quaternion.Slerp(Quaternion.Slerp(aside, down, smooth(0, 0.35, state.dive.t)), q, smooth(0.62, 1, state.dive.t)),
  };
}
export function endDive() {
  state.dive = null;
  home.hold = false;
  state.playing = true;
  $('hud').hidden = false;
  sound.thud();
  state.shakeAmt = 0.25;
  const c = crystals.find((q) => q.planet === home);
  say(state.origin[0], must(c).taken ? 'Board your ship and go' : 'Find the crystal, or board your ship', 6000);
}
export const root = () => (state.started ? 'pause' : 'home');
const screens = ['home', 'pause', 'live', 'garage', 'hangar', 'person', 'extras', 'controls', 'settings', 'credits'];
export const opener: { last?: Element | null } = {};
const buttons = () =>
  [...document.querySelectorAll<HTMLButtonElement>('#start section:not([hidden]) :is(button, input, select)')].filter(
    (b) => !b.disabled && !b.hidden && b.offsetWidth,
  );
export const show = (n: string) => {
  if (n !== root()) opener.last = document.activeElement;
  $('start').classList.toggle('paused', n === 'pause');
  screens.forEach((s) => {
    $('s-' + s).hidden = s !== n;
  });
  state.view = n === 'hangar' || n === 'person' ? n : 'space';
  showPerson(n === 'person');
  studio.setEnabled(state.view !== 'space');
  if (n === 'extras') drawExtras();
  if (n === 'settings') options.paint();
  if (n === 'hangar') drawHangar();
  if (n === 'person') drawPerson();
  const l = buttons();
  (n === root() && l.includes(opener.last as HTMLButtonElement)
    ? (opener.last as HTMLButtonElement)
    : n === 'home'
      ? $('play')
      : n === 'pause'
        ? $('resume')
        : (l.find((b) => b.classList.contains('on')) ?? l[0])
  )?.focus({ focusVisible: true });
};
// The title: press any key once everything has loaded. That first key also lets the browser play sound.
let waiting = false;
export const loaded = () => {
  waiting = true;
  $('splash').classList.add('ready');
  status(touch.on ? 'Tap to start' : 'Press any key');
};
function openTitle() {
  if (!waiting) return;
  waiting = false;
  sound.start();
  sound.volume(opts.vol);
  sound.pick();
  $('splash').classList.remove('ready');
  $('splash').classList.add('off');
  home.hold = true;
  state.pausedAt = performance.now();
  show('home');
}

export function initMenu() {
  $('start').addEventListener('focusin', (e) => {
    if ((e.target as Element).tagName === 'BUTTON') sound.tick();
  });
  $('start').addEventListener('mouseover', (e) => {
    const b = (e.target as Element).closest('button');
    if (b && !b.disabled && b !== document.activeElement && document.activeElement !== $('find'))
      b.focus({ preventScroll: true, focusVisible: true });
  });
  $('start').addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button');
    if (b) {
      if (b.classList.contains('back')) sound.back();
      else sound.pick();
    }
  });
  addEventListener('keydown', (e) => {
    if (
      !$('s-settings').hidden &&
      !$('start').hidden &&
      ['KeyQ', 'KeyE'].includes(e.code) &&
      !e.metaKey &&
      !e.ctrlKey
    ) {
      options.turn(e.code === 'KeyQ' ? -1 : 1);
      sound.tick();
    }
  });
  addEventListener('keydown', (e) => {
    if (
      $('start').hidden ||
      !$('splash').classList.contains('off') ||
      !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)
    )
      return;
    const t = document.activeElement as OptionControl | null,
      side = e.code === 'ArrowLeft' || e.code === 'ArrowRight';
    if (side && t?.dataset?.opt) {
      e.preventDefault();
      t.step?.(e.code === 'ArrowLeft' ? -1 : 1);
      sound.tick();
      return;
    }
    if (t === $('find') || (side && ['INPUT', 'SELECT'].includes(t?.tagName ?? ''))) return;
    e.preventDefault();
    const l = buttons(),
      i = l.indexOf(t as HTMLButtonElement);
    l[(i + (e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1) + l.length) % l.length]?.focus({
      focusVisible: true,
    });
  });
  $('splash').onclick = openTitle;
  addEventListener(
    'keydown',
    (e) => {
      if (waiting && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        openTitle();
      }
    },
    true,
  );
  // Any key skips the dive.
  for (const k of ['keydown', 'mousedown', 'pointerdown'])
    addEventListener(k, () => {
      if (state.dive && state.dive.t > 0.08) endDive();
    });
}
