// The search of the map: finds things by name, by kind ("black hole", "buraco negro") or by both, and forgives small typing mistakes. Pure module: runs in Node.
import type { KindId, KindInfo, KindMatch, Searchable, SearchOptions, SearchResult } from './types.ts';

/** The kinds of things, in the order of the buttons: the name of the whole group, the name of one, its colour, and the words people use for it in the languages of the game. */
export const KINDS: Record<KindId, KindInfo> = {
  planet: ['Planets', 'Planet', '#4f9be0', 'planet planets world worlds planeta planetas mundo mundos 惑星'],
  moon: ['Moons', 'Natural satellite', '#cfcfcf', 'moon moons lua luas 衛星 月'],
  small: [
    'Small worlds',
    'Small world',
    '#b3a79a',
    'dwarf planet|dwarf planets|asteroid|asteroids|comet|comets|small world|small worlds|planeta anao|planetas anoes|asteroide|asteroides|cometa|cometas|準惑星|小惑星|彗星',
  ],
  star: ['Stars', 'Star', '#ffd34d', 'star stars sun suns estrela estrelas sol sois 恒星 星 太陽'],
  hole: [
    'Black holes',
    'Black hole',
    '#ff8a1e',
    'black hole|black holes|blackhole|blackholes|quasar|quasars|singularity|buraco negro|buracos negros|quasares|ブラックホール|クエーサー',
  ],
  galaxy: ['Galaxies', 'Galaxy', '#b9ccff', 'galaxy galaxies galaxia galaxias 銀河'],
  verse: [
    'Other universes',
    'Invented universe',
    '#d92f8a',
    'universe|universes|multiverse|parallel universe|parallel universes|parallel world|dimension|dimensions|universo|universos|multiverso|universo paralelo|universos paralelos|dimensao|dimensoes|宇宙|多元宇宙|パラレルワールド',
  ],
  station: [
    'Space stations',
    'Space station',
    '#7dffe0',
    'station|stations|space station|space stations|telescope|telescopes|satellite|satellites|estacao|estacoes|estacao espacial|estacoes espaciais|telescopio|telescopios|宇宙ステーション|望遠鏡',
  ],
  city: ['Cities', 'City', '#8fd6a0', 'city cities town towns cidade cidades 都市 街'],
  sight: [
    'Sights',
    'Sight',
    '#ffb454',
    'sight|sights|landmark|landmarks|monument|monuments|volcano|ponto turistico|pontos turisticos|monumento|monumentos|観光地|名所',
  ],
};
const isKind = (k: string): k is KindId => k in KINDS;
export const KIND_IDS = Object.keys(KINDS).filter(isKind);
/** Words that say nothing about what is meant: "other galaxies", "todos os planetas". */
const FILL = new Set(
  'a an the of other others another all any near in outro outros outra outras todo todos toda todas o os as de do da dos das um uma mais 他の'.split(
    ' ',
  ),
);

/** Small letters without accents or signs, and "ngc224" as "ngc 224". */
export const plain = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’`]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}*+]+/gu, ' ')
    .trim()
    .replace(/^(ngc|ic|m|messier) ?(\d+)$/, '$1 $2');
const WORDS = KIND_IDS.flatMap((kind) => {
  const words = KINDS[kind][3];
  return words.split(words.includes('|') ? '|' : ' ').map((w): [word: string, kind: KindId] => [plain(w), kind]);
}).sort((a, b) => b[0].length - a[0].length);
const CJK = /[\u3040-\u30ff\u4e00-\u9fff]/;

/** How many letters must change to turn a into b, or more than `most`. Two swapped letters count as one. */
export function typos(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let old: number[] = [],
    row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, old[j - 2] + 1);
      next.push(v);
      low = Math.min(low, v);
    }
    if (low > most) return most + 1;
    old = row;
    row = next;
  }
  return row[b.length];
}
const slack = (n: number) => (n < 4 ? 0 : n < 7 ? 1 : 2);

/** Is a kind meant? Gives the kind and what is left of the words, or null. `loose`: also with typing mistakes. */
export function kindIn(q: string, loose = false): KindMatch | null {
  const rest = (s: string) =>
      s
        .split(' ')
        .filter((w) => w && !FILL.has(w))
        .join(' '),
    own = rest(q);
  for (const [w, kind] of WORDS)
    if (own === w || (own.length >= 3 && w.startsWith(own))) return { kind, rest: '', sure: own === w };
  for (const [w, kind] of WORDS)
    if (CJK.test(w) ? w.length > 1 && q.includes(w) : ` ${q} `.includes(` ${w} `))
      return {
        kind,
        rest: rest(
          q
            .replace(w, ' ')
            .replace(/ +/g, ' ')
            .replace(/^ ?の|の ?$/g, '')
            .trim(),
        ),
        sure: true,
      };
  if (loose) {
    let best: KindMatch | null = null,
      bd = 9;
    for (const [w, kind] of WORDS) {
      const d = typos(own, w, slack(own.length));
      if (d <= slack(own.length) && d < bd) {
        bd = d;
        best = { kind, rest: '', sure: true };
      }
    }
    return best;
  }
  return null;
}
/** How well a name fits: 0 the same, 1 begins so, 2 a word in it begins so, 3 somewhere inside, 5 with a typing mistake, 9 not at all. */
export function fits(name: string, q: string, loose: boolean) {
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(` ${q}`)) return 2;
  if (q.length > 1 && name.includes(q)) return 3;
  if (loose && slack(q.length)) {
    const s = slack(q.length);
    if (
      typos(q, name, s) <= s ||
      (name.includes(' ') && name.split(' ').some((w) => w.length > 3 && typos(q, w, 1) <= 1))
    )
      return 5;
  }
  return 9;
}
/**
 * Searches. items: [{ name, kind, names: [plain names], order: small = more important, common: false for bare catalogue numbers }].
 * Gives { list, all: how many there are, kind: the kind that was meant }. `only`: one kind, chosen with its button.
 */
export function search<T extends Searchable>(
  items: T[],
  text: string | null | undefined,
  { only = null, most = 80 }: SearchOptions = {},
): SearchResult<T> {
  type Scored = [score: number, item: T];
  const q = plain(text ?? '');
  const by = (l: Scored[]) => l.sort((a, b) => a[0] - b[0] || a[1].order - b[1].order),
    out = (l: Scored[], kind: KindId | null) => ({ list: l.slice(0, most).map((e) => e[1]), all: l.length, kind });
  const whole = (kind: KindId) => by(items.filter((t) => t.kind === kind).map((t): Scored => [0, t]));
  const named = (l: T[], q: string, loose: boolean) => {
    const r: Scored[] = [];
    for (const t of l) {
      let s = 9;
      for (const n of t.names) s = Math.min(s, fits(n, q, loose && t.common !== false));
      if (s < 9 && !(t.common === false && s > 1)) r.push([s, t]);
    }
    return by(r);
  };
  if (only) {
    const l = items.filter((t) => t.kind === only);
    if (!q) return out(whole(only), only);
    const r = named(l, q, false);
    return out(r.length ? r : named(l, q, true), only);
  }
  if (!q) return { list: [], all: 0, kind: null };
  const k = kindIn(q),
    first = named(items, q, false);
  if (k) {
    if (k.rest) {
      const l = items.filter((t) => t.kind === k.kind),
        r = named(l, k.rest, false),
        s = r.length ? r : named(l, k.rest, true);
      if (s.length) return out(s, k.kind);
      if (!first.length) return out(whole(k.kind), k.kind);
    } else {
      const top = first.filter((e) => e[0] <= (k.sure ? 0 : 2) && e[1].kind !== k.kind).slice(0, 12),
        l = whole(k.kind);
      return out(
        k.sure
          ? [...top, ...l]
          : [...first.filter((e) => e[0] <= 2 && !l.some((o) => o[1] === e[1])).slice(0, 12), ...l],
        k.kind,
      );
    }
  }
  if (first.length) return out(first, null);
  const near = named(items, q, true),
    typo = kindIn(q, true);
  if (typo) {
    const l = whole(typo.kind);
    return out(l, typo.kind);
  }
  return out(near, null);
}
