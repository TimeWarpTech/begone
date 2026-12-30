import assert from 'node:assert/strict';
import test from 'node:test';
import { rng } from '#core/noise.ts';
import { HOLE_LIST, invent, UNIVERSES } from '#space/universes.ts';
import { KINDS, kindIn, plain, search, typos } from '#ui/search.ts';
import type { KindId } from '#ui/types.ts';

const make = (kind: KindId, l: (string | string[])[], o: { common?: boolean; order?: number } = {}) =>
  l.map((n, i) => {
    const names = Array.isArray(n) ? n : [n];
    return { name: names[0], kind, names: names.map(plain), order: i, ...o };
  });
const items = [
  ...make('planet', ['Mercury', 'Venus', 'Mars', 'Saturn']),
  ...make('moon', ['Moon', 'Europa', 'Titan']),
  ...make('star', ['Sun', 'Sirius', 'Betelgeuse', 'Polaris']),
  ...make('hole', [
    'Sagittarius A*',
    'Cygnus X-1',
    'TON 618',
    ['Black hole of the Andromeda Galaxy', 'Buraco negro da Galáxia de Andrômeda'],
  ]),
  ...make('galaxy', [
    'Milky Way',
    ['Andromeda Galaxy', 'Messier 31', 'M 31', 'NGC 224', 'アンドロメダ銀河'],
    'Whirlpool Galaxy',
  ]),
  ...make('galaxy', ['NGC 1300', 'NGC 130'], { common: false, order: 99 }),
  ...make('verse', ['Our universe', 'Old universe']),
  ...make('city', ['São Paulo', 'Paris', 'Marseille', 'Los Angeles']),
];
const names = (q: string, o?: Parameters<typeof search>[2]) => search(items, q, o).list.map((t) => t.name),
  kinds = (q: string) => new Set(search(items, q).list.map((t) => t.kind));

test('a kind finds the whole group, in every language of the game', () => {
  for (const q of [
    'black hole',
    'Black Holes',
    'blackhole',
    'buraco negro',
    'buracos negros',
    'ブラックホール',
    'black',
    'blak hole',
  ])
    assert.deepEqual([...kinds(q)], ['hole'], q);
  for (const q of ['galaxy', 'galaxies', 'galaxys', 'other galaxies', 'outras galáxias', '銀河']) {
    assert.ok(kinds(q).has('galaxy') && names(q).includes('Milky Way'), q);
  }
  for (const q of ['universe', 'other universes', 'others universes', 'multiverse', 'outros universos', '多元宇宙'])
    assert.deepEqual([...kinds(q)], ['verse'], q);
  assert.ok(kinds('planets').has('planet'));
  assert.ok(kinds('luas').has('moon'));
  assert.equal(names('moon')[0], 'Moon');
});
test('kind and name together', () => {
  assert.deepEqual(names('black hole andromeda'), ['Black hole of the Andromeda Galaxy']);
  assert.deepEqual(names('buraco negro de andromeda'), ['Black hole of the Andromeda Galaxy']);
});
test('names: exact first, without accents, catalogue numbers in any spelling, typing mistakes', () => {
  assert.equal(names('mars')[0], 'Mars');
  assert.equal(names('sao paulo')[0], 'São Paulo');
  assert.equal(names('sirus')[0], 'Sirius');
  assert.equal(names('betelguese')[0], 'Betelgeuse');
  for (const q of ['m31', 'M 31', 'messier 31', 'ngc224', 'NGC 224', 'andromeda'])
    assert.equal(search(items, q).list.find((t) => t.kind === 'galaxy')!.name, 'Andromeda Galaxy', q);
  assert.deepEqual(names('ngc 130'), ['NGC 130', 'NGC 1300']);
  assert.equal(names('ton618')[0] ?? names('ton 618')[0], 'TON 618');
  assert.deepEqual(names('qwertyzz'), []);
});
test('one kind chosen with its button', () => {
  assert.equal(names('', { only: 'star' }).length, 4);
  assert.deepEqual(names('pol', { only: 'star' }), ['Polaris']);
});
test('every kind has words and a colour; swapped letters are one mistake', () => {
  for (const k of Object.keys(KINDS).filter((k): k is KindId => k in KINDS))
    assert.equal(kindIn(plain(KINDS[k][0]))!.kind, k, k);
  assert.equal(typos('paris', 'pairs', 2), 1);
  assert.equal(typos('abc', 'xyz', 1), 2);
});

test('the invented galaxies of our own universe are the same as ever, those of others follow their rules', () => {
  const n = 5000,
    box = 600e6,
    r = rng(4711),
    a = r() * 6.283,
    y = r() * 2 - 1;
  r();
  const g = invent(n, box)[0];
  assert.equal(g.b[0], r() * box);
  assert.equal(g.n[1], y);
  assert.ok(Math.abs(g.n[0] - Math.sqrt(1 - y * y) * Math.cos(a)) < 1e-12);
  const share = <T>(l: T[], f: (q: T) => boolean) => l.filter(f).length / l.length,
    [young, old, giant] = UNIVERSES.map((v) => invent(n, box, v));
  assert.ok(share(young, (q) => q.t === 6) > 0.5);
  assert.ok(share(old, (q) => q.t === 0) > 0.65);
  assert.ok(giant.every((q) => q.R >= 90000));
  assert.ok(UNIVERSES.every((v) => /nobody/.test(v.facts)));
});
test('the real black holes: places on the sky, masses and distances that make sense', () => {
  for (const [n, ra, de, d, m, , f] of HOLE_LIST) {
    assert.ok(ra >= 0 && ra < 360 && Math.abs(de) <= 90 && d > 400 && d < 46.5e9 && m > 3 && f.length > 40, n);
  }
  assert.equal(HOLE_LIST[0][0], 'Gaia BH27');
});
