// Messages in the middle of the screen, and how things are called.
import { thumbs } from '#core/touch.ts';
import { words } from '#core/units.ts';
import { $ } from '#game/util.ts';

let msgT: ReturnType<typeof setTimeout> | undefined;
export function say(t: string, sub = '', ms = 5000) {
  sub = thumbs(words(sub));
  $('msg').innerHTML = '';
  $('msg').append(t);
  if (sub) {
    const p = document.createElement('p');
    p.textContent = sub;
    $('msg').append(p);
  }
  $('msg').style.opacity = '1';
  $('msg').classList.remove('stamp');
  void $('msg').offsetWidth;
  $('msg').classList.add('stamp');
  clearTimeout(msgT);
  msgT = setTimeout(() => {
    $('msg').style.opacity = '0';
  }, ms);
}
export const fmtP = (p: number) =>
  p > 1e11 && p < 1e13
    ? `${(p / 1e11).toFixed(1)} million bar`
    : p > 1e11
      ? `${(p / 1e5).toExponential(1).replace(/e\+(\d+)/, (_, n: string) => ' × 10^' + n)} bar`
      : p > 5e4
        ? `${(p / 1e5).toFixed(p > 1e6 ? 0 : 2)} bar`
        : p > 1
          ? `${p >= 100 ? (p / 100).toFixed(1) + ' mbar' : p.toFixed(1) + ' Pa'}`
          : 'Vacuum';
export const the = (b: { name: string }) =>
  /^Black hole/.test(b.name)
    ? `the b${b.name.slice(1)}`
    : ['Moon', 'Sun', 'Space Station', 'Webb telescope', 'Milky Way'].includes(b.name) || / Galaxy$/.test(b.name)
      ? `the ${b.name}`
      : /^Galaxy/.test(b.name)
        ? 'the galaxy'
        : b.name;
