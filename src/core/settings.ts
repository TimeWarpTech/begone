// The Graphics and World pages of the options. Every row is a button: click it or press left and right.

import { put } from './i18n.ts';
import { PARTS } from './perf.ts';
import type { Level, Quality } from './quality.ts';
import { LEVELS, Q, World } from './quality.ts';

export type Choice<Value> = [label: string, value: Value];
/** A line of the options: what it is called inside, its name, what it does, what it costs, and its choices (on and off when none are given). */
export type Row<Value, Key extends string = string> = [
  key: Key,
  name: string,
  text: string,
  cost: string,
  choices?: Choice<Value>[],
];
/** Rows that each set one value of `T`. */
type KeyRow<T> = { [K in keyof T & string]: Row<T[K], K> }[keyof T & string];
type Section<R> = [title: string, rows: R[]];
export type Look = typeof LOOK;
/** What stands on the screen. `stats`: 0 off, 1 simple, 2 full. */
export type Hud = typeof HUD & { stats: number };
/** What gets saved. */
export type Options = {
  quality: string;
  gfx?: Partial<Quality>;
  auto?: number;
  look: Look;
  world?: typeof World;
  flight: string;
  pace: string;
  hud: Hud;
};
export type Changed = 'level' | 'look' | 'world' | 'screen' | 'flight' | 'pace';
/** A button of a row, which also steps through its choices. */
type OptionButton = HTMLButtonElement & { step?: (direction: number, round: boolean) => void };

const own = (keys: (keyof Level)[]): Partial<Quality>[] =>
    LEVELS.map((l) => Object.fromEntries(keys.map((k) => [k, l[k]]))),
  four = (keys: (keyof Level)[]) =>
    own(keys).map((v, i): Choice<Partial<Quality>> => [['Low', 'Medium', 'High', 'Ultra'][i], v]);
// name, what it does, what it costs, its choices. A choice is a set of values for `Q`.
export const GRAPHICS: Section<Row<Partial<Quality>>>[] = [
  [
    'Picture',
    [
      [
        'scale',
        'Resolution',
        'How many points the picture has, as a part of what your screen can show. Lower is faster and less sharp. Above 100% it is drawn bigger and then made smaller, which looks very clean.',
        'Graphics card: very high',
        [
          ['Automatic', { scale: 0 }],
          ['50%', { scale: 0.5 }],
          ['67%', { scale: 0.67 }],
          ['75%', { scale: 0.75 }],
          ['85%', { scale: 0.85 }],
          ['100%', { scale: 1 }],
          ['125%', { scale: 1.25 }],
          ['150%', { scale: 1.5 }],
        ],
      ],
      [
        'aa',
        'Anti-aliasing',
        'Smooths the steps on slanted edges. FXAA is fast and a little soft. MSAA is sharper and costs more.',
        'Graphics card: medium',
        [
          ['Off', { samples: 1, fxaa: false }],
          ['FXAA', { samples: 1, fxaa: true }],
          ['MSAA 2x', { samples: 2, fxaa: false }],
          ['MSAA 4x', { samples: 4, fxaa: false }],
          ['MSAA 8x', { samples: 8, fxaa: false }],
        ],
      ],
    ],
  ],
  [
    'Detail',
    [
      [
        'tex',
        'Textures',
        'Sharpness of streets and planets. The streets change the next time you start the game.',
        'Memory: high',
        [
          ['Low', { tex: 0 }],
          ['Medium', { tex: 1 }],
          ['High', { tex: 2 }],
        ],
      ],
      [
        'terrain',
        'Ground detail',
        'How far away the hills and mountains keep their exact shape.',
        'Graphics card and processor: high',
        four(['split']),
      ],
      [
        'objects',
        'Trees and objects',
        'How far away trees, rocks and street furniture are drawn.',
        'Graphics card: high',
        four(['props', 'grove', 'lod', 'small', 'shops']),
      ],
      [
        'city',
        'City distance',
        'How far away you see buildings.',
        'Memory and processor: high',
        [
          ['Near', { ring: 1 }],
          ['Far', { ring: 2 }],
        ],
      ],
    ],
  ],
  [
    'Light',
    [
      [
        'shadow',
        'Shadows',
        'How sharp shadows are. Off is a lot faster on older computers.',
        'Graphics card: high',
        [
          ['Off', { shadow: 0, shadowEvery: 1 }],
          ['Low', { shadow: 1024, shadowEvery: 2 }],
          ['Medium', { shadow: 1024, shadowEvery: 1 }],
          ['High', { shadow: 2048, shadowEvery: 1 }],
          ['Ultra', { shadow: 4096, shadowEvery: 1 }],
        ],
      ],
      [
        'casters',
        'Shadow distance',
        'How far away buildings, trees and cars throw a shadow. At Off only you and your ship do.',
        'Graphics card: medium',
        [
          ['Off', { casters: 0 }],
          ['Near', { casters: 40 }],
          ['Medium', { casters: 60 }],
          ['Far', { casters: 110 }],
        ],
      ],
      [
        'lite',
        'Sky, clouds and water',
        'Full has deep clouds, real waves and detailed ground. Simple is made for older computers.',
        'Graphics card: very high',
        [
          ['Simple', { lite: true }],
          ['Full', { lite: false }],
        ],
      ],
      [
        'bloom',
        'Glow',
        'Bright lights and the sun shine a little past their edges.',
        'Graphics card: low',
        [
          ['Off', { bloom: false }],
          ['On', { bloom: true }],
        ],
      ],
    ],
  ],
];
// These are a matter of taste: they do not belong to a level.
export const LOOK = {
  fov: 1,
  limit: 0,
  bright: 1,
  contrast: 1,
  sharpen: 0,
  vignette: true,
  grain: false,
  fringe: false,
  shake: true,
};
const onOff: Choice<boolean>[] = [
    ['Off', false],
    ['On', true],
  ],
  TASTE: KeyRow<Look>[] = [
    [
      'limit',
      'Frame limit',
      'The most pictures per second. A limit keeps the computer cool and quiet. The browser never shows more than your screen can.',
      'Saves power',
      [
        ['30', 30],
        ['60', 60],
        ['120', 120],
        ['Screen speed', 0],
      ],
    ],
    [
      'fov',
      'Field of view',
      'How wide you see. Wide shows more at the sides, narrow brings things closer.',
      'Graphics card: low',
      [
        ['Narrow', 0.8],
        ['Normal', 1],
        ['Wide', 1.15],
        ['Very wide', 1.3],
      ],
    ],
    [
      'bright',
      'Brightness',
      'Makes the whole picture lighter or darker.',
      'Free',
      [
        ['-2', 0.7],
        ['-1', 0.85],
        ['Normal', 1],
        ['+1', 1.2],
        ['+2', 1.4],
      ],
    ],
    [
      'contrast',
      'Contrast',
      'The difference between light and dark.',
      'Free',
      [
        ['Soft', 0.85],
        ['Normal', 1],
        ['Strong', 1.18],
      ],
    ],
    [
      'sharpen',
      'Sharpening',
      'Makes fine detail stand out. Good together with a lower resolution.',
      'Graphics card: low',
      [
        ['Off', 0],
        ['Light', 0.2],
        ['Strong', 0.45],
      ],
    ],
    ['vignette', 'Dark corners', 'Slightly darker corners, like in a film.', 'Free', onOff],
    ['grain', 'Film grain', 'A little moving noise, like in a film.', 'Graphics card: low', onOff],
    [
      'fringe',
      'Lens colours',
      'Thin colour edges near the border of the picture, like a real lens.',
      'Graphics card: low',
      onOff,
    ],
    ['shake', 'Camera shake', 'The camera shakes at impacts, high speed and engine power.', 'Free', onOff],
  ];
const WORLD: Section<KeyRow<typeof World>>[] = [
  [
    'Traffic',
    [
      [
        'cars',
        'Cars on the road',
        'How many cars, buses and trucks drive around you. The real number depends on the street and the hour.',
        'Processor: medium',
        [
          ['Off', 0],
          ['Few', 0.4],
          ['Normal', 1],
          ['Many', 1.7],
        ],
      ],
      ['parked', 'Parked cars', 'Cars at the side of the road and on parking places.', 'Graphics card: low'],
      ['trains', 'Trains and metro', 'Trains on their real tracks, above and below ground.', 'Processor: medium'],
      ['trams', 'Trams', 'Trams in the cities that have them.', 'Processor: low'],
      [
        'planes',
        'Live planes',
        'The real planes that are in the air above you right now. Off also stops the download.',
        'Internet: low',
      ],
      [
        'ships',
        'Live ships',
        'The real ships that sail right now. For now only around Finland and the Baltic Sea.',
        'Internet: low',
      ],
      ['craft', 'Satellites', 'Satellites and space stations around the Earth.', 'Graphics card: low'],
    ],
  ],
  [
    'Nature',
    [
      ['trees', 'Trees and plants', 'Forests, parks and the trees in the streets.', 'Graphics card: high'],
      ['life', 'Animals', 'Animals that live in the place where you are.', 'Processor: low'],
      [
        'rain',
        'Rain, snow and storms',
        'What falls from the sky right now in the real place. The clouds stay.',
        'Graphics card: low',
      ],
      [
        'fog',
        'Fog and haze',
        'Light: fog comes when it is really there, but you always see about 3 km far. Real: as thick as it really is, sometimes only 100 m. Off: always clear air near the ground.',
        '',
        [
          ['Off', 0],
          ['Light', 1],
          ['Real', 2],
        ],
      ],
      [
        'tides',
        'Tides',
        'The Moon and the Sun raise and lower the sea, as at the real coast. Off keeps the sea at its middle height.',
        '',
      ],
      ['aurora', 'Northern and southern lights', 'Only seen when they are really there.', 'Graphics card: medium'],
      [
        'cityGlow',
        'City light in the night sky',
        'Real: near a city the sky is bright and hides most stars. Off shows the sky as if all lamps were out.',
        '',
      ],
      [
        'marsDust',
        'Dust on Mars',
        'By season: storms come when they do in real life, mostly in the southern spring and summer. Storm now: a storm as strong as the one of 2018.',
        '',
        [
          ['By season', 0],
          ['Storm now', 1],
        ],
      ],
      [
        'titanRain',
        'Rain on Titan',
        'By season: storms of liquid methane are rare and follow the summer from pole to pole. Storm now: it rains wherever you are on Titan.',
        '',
        [
          ['By season', 0],
          ['Storm now', 1],
        ],
      ],
      [
        'whiteSpot',
        'White storm on Saturn',
        'By date: a storm that wraps round the whole planet came in 1876, 1903, 1933, 1960, 1990 and 2010. Storm now: one like that of 2010.',
        '',
        [
          ['By date', 0],
          ['Storm now', 1],
        ],
      ],
      [
        'sunView',
        'The Sun from close by',
        'Telescope: the boiling gas with its arches and flares, in the red light in which solar telescopes look at it. Naked eye: its true colour is white, and it is much calmer. All movement is shown faster than in real life.',
        'Graphics card: medium',
        [
          ['Telescope', 0],
          ['Naked eye', 1],
        ],
      ],
      ['volcanoes', 'Volcano eruptions', 'Lava and smoke at active volcanoes.', 'Graphics card: low'],
    ],
  ],
  [
    'Space and more',
    [
      [
        'meteors',
        'Meteors',
        'Real: shooting stars at night, as many as there really are on this date. Action: rocks fall around you and cross your way in space, much more than in real life. They can damage your ship.',
        'Graphics card: low',
        [
          ['Off', 0],
          ['Real', 1],
          ['Action', 2],
        ],
      ],
      ['signs', 'Street and shop signs', 'The real names of streets, stops and shops.', 'Graphics card: low'],
    ],
  ],
];
export const HUD = { mini: true, worlds: true, places: true, names: true, keys: true, ...PARTS };
const SCREEN: KeyRow<Hud>[] = [
  [
    'stats',
    'Performance display',
    'Stands at the bottom right. Simple shows the pictures per second. Full shows all the lines you switch on below.',
    '',
    [
      ['Off', 0],
      ['Simple', 1],
      ['Full', 2],
    ],
  ],
  [
    'pLow',
    'Display: slowest pictures',
    'The speed of the slowest 1% and 0.1% of the pictures. A low number means that the game stutters.',
    '',
  ],
  [
    'pGpu',
    'Display: graphics card',
    'Load of the graphics card, its time for one picture and its memory. The load is only known when the game runs on your own computer.',
    '',
  ],
  [
    'pCpu',
    'Display: processor',
    'Load of the whole processor, and the time the game needs for one picture. The load is only known when the game runs on your own computer.',
    '',
  ],
  [
    'pRam',
    'Display: memory',
    'Memory in use in the whole computer, and by the game itself. The first is only known when the game runs on your own computer.',
    '',
  ],
  [
    'pGraph',
    'Display: graph',
    'The time of the last pictures. The lines stand at 60 and at 30 pictures per second.',
    '',
  ],
  [
    'pScene',
    'Display: picture details',
    'Resolution, quality, number of things drawn and the name of your graphics card.',
    '',
  ],
  ['mini', 'Small map', 'The round map at the top left.', ''],
  [
    'worlds',
    'All planets on the small map',
    'Every planet shows on the small map, however far away it is. On Earth they stand at the edge, in their real direction. Off shows only what is near and where you are going.',
    '',
  ],
  ['places', 'Places list', 'The list of places on the right.', ''],
  ['names', 'Names in the world', 'Names of cities, planes and planets in the picture.', ''],
  ['keys', 'Key hints', 'The keys at the bottom right. H still shows all keys.', ''],
];
const isSetting = (key: string): key is keyof Quality => key in Q;
const same = (v: Partial<Quality>) =>
  Object.keys(v)
    .filter(isSetting)
    .every((k) => Q[k] === v[k]);

/** Fills the pages. `opts` is what gets saved, `on` is told what changed: 'level', 'look', 'world' or 'screen'. */
export function pages(opts: Options, $: (id: string) => HTMLElement, on: (what: Changed, key?: string) => void) {
  const rows: (() => void)[] = [],
    hint = <V>(id: string, r?: Row<V>) => {
      const h = $(id);
      h.replaceChildren();
      if (!r) return;
      for (const [t, s] of [
        ['b', r[1]],
        ['p', r[2]],
        ['small', r[3]],
      ])
        if (s) {
          const e = document.createElement(t);
          e.textContent = s;
          h.append(e);
        }
    };
  const add = <V>(
    box: HTMLElement,
    r: Row<V>,
    list: Choice<V>[],
    get: () => number,
    set: (value: V) => void,
    tip: string,
  ) => {
    const b: OptionButton = document.createElement('button'),
      n = document.createElement('span'),
      v = document.createElement('span'),
      t = document.createElement('b'),
      a = ['‹', '›'].map((c) => {
        const i = document.createElement('i');
        i.textContent = c;
        i.setAttribute('aria-hidden', 'true');
        return i;
      }),
      bar = document.createElement('u');
    b.type = 'button';
    b.className = 'opt';
    b.dataset.opt = r[0];
    n.textContent = r[1];
    bar.append(...list.map(() => document.createElement('s')));
    v.append(a[0], t, a[1]);
    b.append(n, bar, v);
    box.append(b);
    const paint = () => {
      const i = get(),
        name = i < 0 ? 'Custom' : list[i][0];
      put(t, name);
      b.setAttribute('aria-label', `${r[1]}: ${name}`);
      b.classList.toggle('off', name === 'Off');
      [...bar.children].forEach((s, k) => {
        s.classList.toggle('on', k <= i && name !== 'Off');
      });
      a[0].classList.toggle('end', i <= 0);
      a[1].classList.toggle('end', i >= list.length - 1);
    };
    const step = (d: number, round: boolean) => {
      const i = get(),
        k = round ? (i + d + list.length) % list.length : Math.min(list.length - 1, Math.max(0, i + d));
      if (k === i) return;
      set(list[k][1]);
      for (const q of rows) q();
    };
    b.step = step;
    b.onclick = (e) => step(e.target === a[0] ? -1 : 1, e.target !== a[0] && e.target !== a[1]);
    b.addEventListener('focus', () => hint(tip, r));
    b.addEventListener('mouseenter', () => hint(tip, r));
    rows.push(paint);
    paint();
  };
  /** A row that shows which choice holds `value` now. */
  const pick = <V>(
    box: HTMLElement,
    r: Row<V>,
    list: Choice<V>[],
    value: () => V,
    set: (value: V) => void,
    tip: string,
  ) => add(box, r, list, () => list.findIndex((o) => o[1] === value()), set, tip);
  /** A row of `WORLD`, `TASTE` or `SCREEN`: it reads and writes one value of `target`. */
  const field = <T extends object, K extends keyof T & string>(
    box: HTMLElement,
    r: Row<T[K], K>,
    list: Choice<T[K]>[],
    target: T,
    changed: () => void,
    tip: string,
  ) =>
    pick(
      box,
      r,
      list,
      () => target[r[0]],
      (v) => {
        target[r[0]] = v;
        changed();
      },
      tip,
    );
  const part = (box: HTMLElement, name: string) => {
    const h = document.createElement('h3');
    h.textContent = name;
    box.append(h);
  };
  const G = $('o-graphics'),
    W = $('o-world'),
    S = $('o-screen'),
    names = ['auto', 'low', 'medium', 'high', 'ultra', 'custom'];
  const quality: Row<string> = [
      'quality',
      'Quality',
      'Automatic picks a level for your computer and changes it while you play, so the game stays smooth. Change any line below to make your own.',
      '',
    ],
    levels: Choice<string>[] = [
      ['Automatic', 'auto'],
      ['Low', 'low'],
      ['Medium', 'medium'],
      ['High', 'high'],
      ['Ultra', 'ultra'],
      ['Custom', 'custom'],
    ];
  add(
    G,
    quality,
    levels,
    () => names.indexOf(opts.quality),
    (v) => {
      if (v === 'custom') opts.gfx = now();
      opts.quality = v;
      delete opts.auto;
      on('level');
    },
    'tip-graphics',
  );
  /** What is in use at this moment, so that the player's own set starts from there. */
  const now = (): Partial<Quality> =>
    Object.fromEntries(
      GRAPHICS.flatMap(([, l]) => l)
        .flatMap((r) => Object.keys(r[4]?.[0][1] ?? {}))
        .filter(isSetting)
        .map((k) => [k, Q[k]]),
    );
  const taste = (r: KeyRow<Look>) =>
    field<Look, keyof Look>(G, r, r[4] ?? onOff, opts.look, () => on('look'), 'tip-graphics');
  for (const [name, l] of GRAPHICS) {
    part(G, name);
    for (const r of l) {
      const list = r[4] ?? [];
      add(
        G,
        r,
        list,
        () => list.findIndex((o) => same(o[1])),
        (v) => {
          opts.gfx = { ...now(), ...v };
          opts.quality = 'custom';
          on('level');
        },
        'tip-graphics',
      );
    }
    if (name === 'Picture') for (const r of TASTE.slice(0, 2)) taste(r);
  }
  part(G, 'Look');
  for (const r of TASTE.slice(2)) taste(r);
  for (const [name, l] of WORLD) {
    part(W, name);
    for (const r of l)
      field<typeof World, keyof typeof World>(
        W,
        r,
        r[4] ?? onOff,
        World,
        () => {
          opts.world = { ...World };
          on('world', r[0]);
        },
        'tip-world',
      );
  }
  const flight: Row<string> = [
    'flight',
    'Flying',
    'Arcade is easy: the ship goes where the nose points, levels itself, brakes hard and takes less damage. Simulator is hard: real forces, lift, drag, stalls and fuel.',
    '',
  ];
  pick(
    $('o-ship'),
    flight,
    [
      ['Arcade', 'arcade'],
      ['Simulator', 'sim'],
    ],
    () => opts.flight,
    (v) => {
      opts.flight = v;
      on('flight');
    },
    'tip-game',
  );
  const pace: Row<string> = [
    'pace',
    'Speed in space',
    'Manual goes no faster than the speed you set. Change it with + and -, or with the mouse wheel. In arcade it also slows down near a world. Automatic goes faster the farther you are from everything.',
    '',
  ];
  pick(
    $('o-ship'),
    pace,
    [
      ['Manual', 'manual'],
      ['Automatic', 'auto'],
    ],
    () => opts.pace,
    (v) => {
      opts.pace = v;
      on('pace');
    },
    'tip-game',
  );
  for (const r of SCREEN) field<Hud, keyof Hud>(S, r, r[4] ?? onOff, opts.hud, () => on('screen'), 'tip-game');
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('#tabs button')],
    open = (k = '') => {
      tabs.forEach((b) => {
        const me = b.dataset.tab === k;
        b.classList.toggle('on', me);
        b.setAttribute('aria-selected', String(me));
        $(`tab-${b.dataset.tab}`).hidden = !me;
      });
      hint(`tip-${k}`);
    };
  tabs.forEach((b) => {
    b.onclick = () => open(b.dataset.tab);
  });
  open('graphics');
  return {
    paint: () => {
      for (const q of rows) q();
    },
    turn: (d: number) => {
      const i = tabs.findIndex((b) => b.classList.contains('on')),
        b = tabs[(i + d + tabs.length) % tabs.length];
      open(b.dataset.tab);
      b.focus({ focusVisible: true });
    },
  };
}
