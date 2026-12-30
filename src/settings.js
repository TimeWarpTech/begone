// The Graphics and World pages of the options, and the performance display. Every row is a button: click it or press left and right.
import { LEVELS, Q, World } from './quality.js';
import { put } from './i18n.js';

const own = (keys) => LEVELS.map((l) => Object.fromEntries(keys.map((k) => [k, l[k]]))), four = (keys) => own(keys).map((v, i) => [['Low', 'Medium', 'High', 'Ultra'][i], v]);
// name, what it does, what it costs, its choices. A choice is a set of values for `Q`.
export const GRAPHICS = [
  ['Picture', [
    ['scale', 'Resolution', 'How many points the picture has, as a part of what your screen can show. Lower is faster and less sharp. Above 100% it is drawn bigger and then made smaller, which looks very clean.', 'Graphics card: very high', [['Automatic', { scale: 0 }], ['50%', { scale: 0.5 }], ['67%', { scale: 0.67 }], ['75%', { scale: 0.75 }], ['85%', { scale: 0.85 }], ['100%', { scale: 1 }], ['125%', { scale: 1.25 }], ['150%', { scale: 1.5 }]]],
    ['aa', 'Anti-aliasing', 'Smooths the steps on slanted edges. FXAA is fast and a little soft. MSAA is sharper and costs more.', 'Graphics card: medium', [['Off', { samples: 1, fxaa: false }], ['FXAA', { samples: 1, fxaa: true }], ['MSAA 2x', { samples: 2, fxaa: false }], ['MSAA 4x', { samples: 4, fxaa: false }], ['MSAA 8x', { samples: 8, fxaa: false }]]],
  ]],
  ['Detail', [
    ['tex', 'Textures', 'Sharpness of streets and planets. The streets change the next time you start the game.', 'Memory: high', [['Low', { tex: 0 }], ['Medium', { tex: 1 }], ['High', { tex: 2 }]]],
    ['terrain', 'Ground detail', 'How far away the hills and mountains keep their exact shape.', 'Graphics card and processor: high', four(['split'])],
    ['objects', 'Trees and objects', 'How far away trees, rocks and street furniture are drawn.', 'Graphics card: high', four(['props', 'grove', 'lod', 'small', 'shops'])],
    ['city', 'City distance', 'How far away you see buildings.', 'Memory and processor: high', [['Near', { ring: 1 }], ['Far', { ring: 2 }]]],
  ]],
  ['Light', [
    ['shadow', 'Shadows', 'How sharp shadows are. Off is a lot faster on older computers.', 'Graphics card: high', [['Off', { shadow: 0, shadowEvery: 1 }], ['Low', { shadow: 1024, shadowEvery: 2 }], ['Medium', { shadow: 1024, shadowEvery: 1 }], ['High', { shadow: 2048, shadowEvery: 1 }], ['Ultra', { shadow: 4096, shadowEvery: 1 }]]],
    ['casters', 'Shadow distance', 'How far away buildings, trees and cars throw a shadow. At Off only you and your ship do.', 'Graphics card: medium', [['Off', { casters: 0 }], ['Near', { casters: 40 }], ['Medium', { casters: 60 }], ['Far', { casters: 110 }]]],
    ['lite', 'Sky, clouds and water', 'Full has deep clouds, real waves and detailed ground. Simple is made for older computers.', 'Graphics card: very high', [['Simple', { lite: true }], ['Full', { lite: false }]]],
    ['bloom', 'Glow', 'Bright lights and the sun shine a little past their edges.', 'Graphics card: low', [['Off', { bloom: false }], ['On', { bloom: true }]]],
  ]],
];
// These are a matter of taste: they do not belong to a level.
export const LOOK = { fov: 1, limit: 0, bright: 1, contrast: 1, sharpen: 0, vignette: true, grain: false, fringe: false, shake: true };
const onOff = [['Off', false], ['On', true]], TASTE = [
  ['limit', 'Frame limit', 'The most pictures per second. A limit keeps the computer cool and quiet. The browser never shows more than your screen can.', 'Saves power', [['30', 30], ['60', 60], ['120', 120], ['Screen speed', 0]]],
  ['fov', 'Field of view', 'How wide you see. Wide shows more at the sides, narrow brings things closer.', 'Graphics card: low', [['Narrow', 0.8], ['Normal', 1], ['Wide', 1.15], ['Very wide', 1.3]]],
  ['bright', 'Brightness', 'Makes the whole picture lighter or darker.', 'Free', [['-2', 0.7], ['-1', 0.85], ['Normal', 1], ['+1', 1.2], ['+2', 1.4]]],
  ['contrast', 'Contrast', 'The difference between light and dark.', 'Free', [['Soft', 0.85], ['Normal', 1], ['Strong', 1.18]]],
  ['sharpen', 'Sharpening', 'Makes fine detail stand out. Good together with a lower resolution.', 'Graphics card: low', [['Off', 0], ['Light', 0.2], ['Strong', 0.45]]],
  ['vignette', 'Dark corners', 'Slightly darker corners, like in a film.', 'Free', onOff],
  ['grain', 'Film grain', 'A little moving noise, like in a film.', 'Graphics card: low', onOff],
  ['fringe', 'Lens colours', 'Thin colour edges near the border of the picture, like a real lens.', 'Graphics card: low', onOff],
  ['shake', 'Camera shake', 'The camera shakes at impacts, high speed and engine power.', 'Free', onOff],
];
const WORLD = [
  ['Traffic', [
    ['cars', 'Cars on the road', 'How many cars, buses and trucks drive around you. The real number depends on the street and the hour.', 'Processor: medium', [['Off', 0], ['Few', 0.4], ['Normal', 1], ['Many', 1.7]]],
    ['parked', 'Parked cars', 'Cars at the side of the road and on parking places.', 'Graphics card: low'],
    ['trains', 'Trains and metro', 'Trains on their real tracks, above and below ground.', 'Processor: medium'],
    ['trams', 'Trams', 'Trams in the cities that have them.', 'Processor: low'],
    ['planes', 'Live planes', 'The real planes that are in the air above you right now. Off also stops the download.', 'Internet: low'],
    ['ships', 'Live ships', 'The real ships that sail right now. For now only around Finland and the Baltic Sea.', 'Internet: low'],
    ['craft', 'Satellites', 'Satellites and space stations around the Earth.', 'Graphics card: low'],
  ]],
  ['Nature', [
    ['trees', 'Trees and plants', 'Forests, parks and the trees in the streets.', 'Graphics card: high'],
    ['life', 'Animals', 'Animals that live in the place where you are.', 'Processor: low'],
    ['rain', 'Rain, snow and storms', 'What falls from the sky right now in the real place. The clouds stay.', 'Graphics card: low'],
    ['tides', 'Tides', 'The Moon and the Sun raise and lower the sea, as at the real coast. Off keeps the sea at its middle height.', ''],
    ['aurora', 'Northern and southern lights', 'Only seen when they are really there.', 'Graphics card: medium'],
    ['cityGlow', 'City light in the night sky', 'Real: near a city the sky is bright and hides most stars. Off shows the sky as if all lamps were out.', ''],
    ['marsDust', 'Dust on Mars', 'By season: storms come when they do in real life, mostly in the southern spring and summer. Storm now: a storm as strong as the one of 2018.', '', [['By season', 0], ['Storm now', 1]]],
    ['titanRain', 'Rain on Titan', 'By season: storms of liquid methane are rare and follow the summer from pole to pole. Storm now: it rains wherever you are on Titan.', '', [['By season', 0], ['Storm now', 1]]],
    ['whiteSpot', 'White storm on Saturn', 'By date: a storm that wraps round the whole planet came in 1876, 1903, 1933, 1960, 1990 and 2010. Storm now: one like that of 2010.', '', [['By date', 0], ['Storm now', 1]]],
    ['volcanoes', 'Volcano eruptions', 'Lava and smoke at active volcanoes.', 'Graphics card: low'],
  ]],
  ['Space and more', [
    ['meteors', 'Meteors', 'Real: shooting stars at night, as many as there really are on this date. Action: rocks fall around you and cross your way in space, much more than in real life. They can damage your ship.', 'Graphics card: low', [['Off', 0], ['Real', 1], ['Action', 2]]],
    ['signs', 'Street and shop signs', 'The real names of streets, stops and shops.', 'Graphics card: low'],
  ]],
];
export const HUD = { mini: true, worlds: true, places: true, names: true, keys: true };
const SCREEN = [
  ['stats', 'Performance display', 'Simple shows the pictures per second. Full also shows slow pictures, resolution and graphics card.', '', [['Off', 0], ['Simple', 1], ['Full', 2]]],
  ['mini', 'Small map', 'The round map at the top left.', ''], ['worlds', 'All planets on the small map', 'Every planet shows on the small map, however far away it is. On Earth they stand at the edge, in their real direction. Off shows only what is near and where you are going.', ''], ['places', 'Places list', 'The list of places on the right.', ''], ['names', 'Names in the world', 'Names of cities, planes and planets in the picture.', ''], ['keys', 'Key hints', 'The keys at the bottom right. H still shows all keys.', ''],
];
const same = (v) => Object.entries(v).every(([k, x]) => Q[k] === x);

/** Fills the pages. `opts` is what gets saved, `on` is told what changed: 'level', 'look', 'world' or 'screen'. */
export function pages(opts, $, on) {
  const rows = [], hint = (id, r) => { const h = $(id); h.replaceChildren(); if (!r) return; for (const [t, s] of [['b', r[1]], ['p', r[2]], ['small', r[3]]]) if (s) { const e = document.createElement(t); e.textContent = s; h.append(e); } };
  const add = (box, r, get, set, tip) => {
    const list = r[4] ?? onOff, b = document.createElement('button'), n = document.createElement('span'), v = document.createElement('span'), t = document.createElement('b'), a = ['‹', '›'].map((c) => { const i = document.createElement('i'); i.textContent = c; i.setAttribute('aria-hidden', 'true'); return i; }), bar = document.createElement('u'); b.type = 'button'; b.className = 'opt'; b.dataset.opt = r[0]; n.textContent = r[1]; bar.append(...list.map(() => document.createElement('s'))); v.append(a[0], t, a[1]); b.append(n, bar, v); box.append(b);
    const paint = () => { const i = get(list), name = i < 0 ? 'Custom' : list[i][0]; put(t, name); b.setAttribute('aria-label', `${r[1]}: ${name}`); b.classList.toggle('off', name === 'Off'); [...bar.children].forEach((s, k) => s.classList.toggle('on', k <= i && name !== 'Off')); a[0].classList.toggle('end', i <= 0); a[1].classList.toggle('end', i >= list.length - 1); };
    b.step = (d, round) => { const i = get(list), k = round ? (i + d + list.length) % list.length : Math.min(list.length - 1, Math.max(0, i + d)); if (k === i) return; set(list[k][1], k); rows.forEach((q) => q()); };
    b.onclick = (e) => b.step(e.target === a[0] ? -1 : 1, e.target !== a[0] && e.target !== a[1]); b.addEventListener('focus', () => hint(tip, r)); b.addEventListener('mouseenter', () => hint(tip, r)); rows.push(paint); paint();
  };
  const part = (box, name) => { const h = document.createElement('h3'); h.textContent = name; box.append(h); };
  const G = $('o-graphics'), W = $('o-world'), S = $('o-screen'), names = ['auto', 'low', 'medium', 'high', 'ultra', 'custom'];
  add(G, ['quality', 'Quality', 'Automatic picks a level for your computer and changes it while you play, so the game stays smooth. Change any line below to make your own.', '', [['Automatic', 'auto'], ['Low', 'low'], ['Medium', 'medium'], ['High', 'high'], ['Ultra', 'ultra'], ['Custom', 'custom']]], () => names.indexOf(opts.quality), (v) => { if (v === 'custom') opts.gfx = now(); opts.quality = v; delete opts.auto; on('level'); }, 'tip-graphics');
  /** What is in use at this moment, so that the player's own set starts from there. */
  const now = () => Object.fromEntries(GRAPHICS.flatMap(([, l]) => l).flatMap((r) => Object.keys(r[4][0][1])).map((k) => [k, Q[k]]));
  for (const [name, l] of GRAPHICS) { part(G, name); for (const r of l) add(G, r, (list) => list.findIndex((o) => same(o[1])), (v) => { opts.gfx = { ...now(), ...v }; opts.quality = 'custom'; on('level'); }, 'tip-graphics'); if (name === 'Picture') for (const r of TASTE.slice(0, 2)) add(G, r, (list) => list.findIndex((o) => o[1] === opts.look[r[0]]), (v) => { opts.look[r[0]] = v; on('look'); }, 'tip-graphics'); }
  part(G, 'Look'); for (const r of TASTE.slice(2)) add(G, r, (list) => list.findIndex((o) => o[1] === opts.look[r[0]]), (v) => { opts.look[r[0]] = v; on('look'); }, 'tip-graphics');
  for (const [name, l] of WORLD) { part(W, name); for (const r of l) add(W, r, (list) => list.findIndex((o) => o[1] === World[r[0]]), (v) => { World[r[0]] = v; opts.world = { ...World }; on('world', r[0]); }, 'tip-world'); }
  add($('o-ship'), ['flight', 'Flying', 'Arcade is easy: the ship goes where the nose points, levels itself, brakes hard and takes less damage. Simulator is hard: real forces, lift, drag, stalls and fuel.', '', [['Arcade', 'arcade'], ['Simulator', 'sim']]], (l) => l.findIndex((o) => o[1] === opts.flight), (v) => { opts.flight = v; on('flight'); }, 'tip-game');
  add($('o-ship'), ['pace', 'Speed in space', 'Manual keeps the speed you set, everywhere in space. Change it with + and -, or with the mouse wheel. Automatic goes faster the farther you are from everything.', '', [['Manual', 'manual'], ['Automatic', 'auto']]], (l) => l.findIndex((o) => o[1] === opts.pace), (v) => { opts.pace = v; on('pace'); }, 'tip-game');
  for (const r of SCREEN) add(S, r, (list) => list.findIndex((o) => o[1] === opts.hud[r[0]]), (v) => { opts.hud[r[0]] = v; on('screen'); }, 'tip-game');
  const tabs = [...document.querySelectorAll('#tabs button')], open = (k) => { tabs.forEach((b) => { const me = b.dataset.tab === k; b.classList.toggle('on', me); b.setAttribute('aria-selected', me); $('tab-' + b.dataset.tab).hidden = !me; }); hint('tip-' + k); }; tabs.forEach((b) => { b.onclick = () => open(b.dataset.tab); }); open('graphics');
  return { paint: () => rows.forEach((q) => q()), turn: (d) => { const i = tabs.findIndex((b) => b.classList.contains('on')), b = tabs[(i + d + tabs.length) % tabs.length]; open(b.dataset.tab); b.focus({ focusVisible: true }); } };
}

/** The display with the pictures per second. */
export class Stats {
  constructor(el, engine) { this.el = el; this.engine = engine; this.gaps = []; this.at = 0; this.mode = -1; this.card = (engine.getGlInfo?.().renderer ?? '').replace(/^ANGLE \((.*)\)$/, '$1').replace(/^[^,]*, (ANGLE Metal Renderer: )?/, '').split(/, | Direct3D| \(0x/)[0].trim(); }
  frame(gap, now, mode, level, draw) {
    if (mode !== this.mode) { this.mode = mode; this.el.replaceChildren(); this.gaps = []; if (mode === 2) { this.text = document.createElement('div'); this.graph = document.createElement('canvas'); this.graph.width = 200; this.graph.height = 44; this.el.append(this.text, this.graph); } } if (!mode) return;
    if (gap < 1000) { this.gaps.push(gap); if (this.gaps.length > 400) this.gaps.shift(); } if (now - this.at < 500 || !this.gaps.length) return; this.at = now;
    let n = 0, t = 0; for (let i = this.gaps.length - 1; i >= 0 && t < 1000; i--) { t += this.gaps[i]; n++; } const fps = Math.round(n / t * 1000); if (mode === 1) { this.el.textContent = `${fps} fps`; return; }
    const worst = [...this.gaps].sort((a, b) => b - a), k = Math.max(1, Math.round(worst.length / 100)), low = Math.round(1000 / (worst.slice(0, k).reduce((a, b) => a + b, 0) / k)), memory = performance.memory?.usedJSHeapSize;
    this.text.textContent = [`${fps} fps · ${(t / n).toFixed(1)} ms`, `Slowest 1%: ${low} fps`, `${this.engine.getRenderWidth()} × ${this.engine.getRenderHeight()} · ${level}`, `${draw} things drawn${memory ? ` · ${Math.round(memory / 1e6)} MB` : ''}`, this.card].filter(Boolean).join('\n');
    const g = this.graph.getContext('2d'), l = this.gaps.slice(-100); g.clearRect(0, 0, 200, 44); g.fillStyle = '#ffffff40'; g.fillRect(0, 44 - 16.7 * 0.8, 200, 1); l.forEach((v, i) => { g.fillStyle = v < 20 ? '#7dffe0' : v < 36 ? '#ffc21a' : '#ff5a4a'; const h = Math.min(44, v * 0.8); g.fillRect(i * 2, 44 - h, 1.5, h); });
  }
}
