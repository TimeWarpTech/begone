// The language. The game itself is written in English. For other languages one watcher translates each text at the moment it is put on the page, before it is painted. In English nothing of this runs.
// A language is a list of English sentences with their translation (src/lang), loaded only by those who need it.
// `{0}` stands for a name or a value. `~{0}` is a name with its article: "de~{0}" and "a Lua" become "da Lua". `key:` and `part:` tell words apart that only look the same in English.
import type { PutTarget } from './types.ts';

type Dictionary = Record<string, string>;
/** A sentence with places for names: how to find it, which place is which, and its translation. */
type Form = { re: RegExp; order: number[]; size: number; to: string };
/** An English text and what was written for it. */
type Written = { en: string; out: string; lang: string };

declare global {
  interface Window {
    /** Sentences without a translation, while developing. */
    __missing?: Set<string>;
  }
}

export const LANGS: Record<string, string> = { en: 'en', ja: 'ja', pt: 'pt-BR' };
/** `on`: the language in use, `locale`: for dates. */
export const lang = { on: 'en', locale: 'en-GB' };
const NUM = /\d(?:[\d.,]*\d)?(?: million| billion)?/g,
  FIRST = 0xe000,
  MARK = /[\ue000-\uf8ff]/g,
  ATTR = ['title', 'aria-label', 'placeholder', 'data-tap'],
  heard: (() => void)[] = [];
let dict: Dictionary | null = null,
  forms: Form[] = [],
  cache = new Map<string, string>(),
  asked = 0;

/** What the browser asks for: its first language that the game speaks, otherwise English. */
const wanted = () => {
  for (const l of navigator.languages ?? [navigator.language]) {
    const k = String(l).slice(0, 2).toLowerCase();
    if (LANGS[k]) return k;
  }
  return 'en';
};
const BOOK: Record<string, () => Promise<{ default: Dictionary }>> = {
  ja: () => import('../lang/ja.js'),
  pt: () => import('../lang/pt.js'),
};
/** Chooses a language: 'auto', 'en', 'ja' or 'pt'. */
export async function speak(choice = 'auto') {
  const k = LANGS[choice] ? choice : wanted(),
    me = ++asked;
  if (k === lang.on) return;
  let d: Dictionary | null = null;
  if (BOOK[k])
    try {
      d = (await BOOK[k]()).default;
    } catch (e) {
      console.warn('Language', e);
      return;
    }
  if (me !== asked) return; // another one was chosen meanwhile
  watcher.disconnect();
  lang.on = k;
  const locales: Dictionary = { en: 'en-GB', ja: 'ja-JP', pt: 'pt-BR' };
  lang.locale = locales[k];
  dict = d;
  cache = new Map();
  forms = d
    ? Object.keys(d)
        .filter((q) => /\{\d\}/.test(q))
        .map(form)
        .sort((a, b) => b.size - a.size)
    : [];
  document.documentElement.lang = LANGS[k];
  for (const f of heard) f();
  whole(document.body);
  if (d)
    watcher.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTR,
    });
}
/** `f` runs at every change of language, for texts that are not on the page itself, such as those drawn on a map. */
export const onSpeak = (f: () => void) => heard.push(f);

function form(key: string): Form {
  const order: number[] = [];
  let size = 0;
  const re = key
    .split(/(\{\d\})/)
    .map((p) => {
      if (/^\{\d\}$/.test(p)) {
        order.push(+p[1]);
        return '(.+?)';
      }
      size += p.length;
      return p
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\d(?:(?:\\?[.,]|\d)*\d)?(?: million| billion)?/g, '[\ue000-\uf8ff]');
    })
    .join('');
  return { re: new RegExp(`^${re}$`, 's'), order, size, to: dict?.[key] ?? key };
}
const JOIN: Record<string, string[]> = {
  de: ['do', 'da', 'dos', 'das'],
  em: ['no', 'na', 'nos', 'nas'],
  a: ['ao', 'à', 'aos', 'às'],
  por: ['pelo', 'pela', 'pelos', 'pelas'],
};
const fill = (to: string, got: string[]): string =>
  to.replace(
    /(?:(?<![\p{L}])(de|em|a|por))?(~?)\{(\d)\}/gu,
    (_all: string, prep: string | undefined, the: string, i: string) => {
      if (!the) return (prep ?? '') + turn(got[+i]);
      const v = dict?.[`the ${got[+i].replace(/^The /, '')}`] ?? turn(got[+i]),
        m = prep && /^(o|a|os|as) (.+)$/s.exec(v);
      return m ? `${JOIN[prep][['o', 'a', 'os', 'as'].indexOf(m[1])]} ${m[2]}` : prep ? `${prep} ${v}` : v;
    },
  );
const upper = (from: string, t: string) => (/^[A-Z]/.test(from) ? t[0].toUpperCase() + t.slice(1) : t);
/** Translates a sentence whose numbers were taken out. */
function turn(t: string): string {
  if (!/[A-Za-z]/.test(t)) return t;
  const own = dict?.[t];
  if (own !== undefined) return own;
  if (t.includes('\n')) return t.split('\n').map(turn).join('\n');
  if (t.includes(' · ')) return t.split(' · ').map(turn).join(' · ');
  for (const f of forms) {
    const m = f.re.exec(t);
    if (m) {
      const got: string[] = [];
      f.order.forEach((k, i) => {
        got[k] = m[i + 1];
      });
      return upper(t, fill(f.to, got));
    }
  }
  if (t.endsWith(' ◆')) return `${turn(t.slice(0, -2))} ◆`;
  if (t.startsWith('the ')) return turn(t.slice(4));
  const q = /^(.*[^\s−+-]) ([−+-]?[\ue000-\uf8ff](?: \S{1,8})?)$/s.exec(t);
  if (q) return `${turn(q[1])} ${turn(q[2])}`; // a name and how far it is
  if (import.meta.env.DEV) {
    window.__missing ??= new Set<string>();
    window.__missing.add(t);
  }

  return t;
}
/** A number the way it is written here. */
function number(n: string, next: string) {
  const found = /^([\d.,]+)( million| billion)?$/.exec(n);
  if (!found) return n;
  const [, d, big] = found;
  if (lang.on === 'ja') {
    if (!big) return d;
    const v = parseFloat(d.replaceAll(',', '')) * (big === ' million' ? 1e6 : 1e9),
      [k, w] = v >= 1e12 ? [1e12, '兆'] : v >= 1e8 ? [1e8, '億'] : [1e4, '万'];
    return (v / k).toLocaleString('en', { maximumSignificantDigits: 4 }) + w;
  }
  const s = d.replace(/[.,]/g, (c: string) => (c === '.' ? ',' : '.'));
  if (!big) return s;
  return `${s} ${big === ' million' ? 'mil' : 'bil'}${parseFloat(d) < 2 ? 'hão' : 'hões'}${/^ \p{L}/u.test(next) ? ' de' : ''}`;
}
/** The text in the player's language. `kind`: tr('Space', 'key') is the key, not the universe. */
export function tr<T>(t: T, kind?: string): T | string {
  if (!dict || typeof t !== 'string' || !t) return t;
  const own = (kind && dict[`${kind}:${t}`]) ?? dict[t];
  if (own !== undefined) return own;
  const n: string[] = [],
    bare = t.replace(NUM, (m: string) => String.fromCharCode(FIRST + n.push(m) - 1));
  let to = cache.get(bare);
  if (to === undefined) {
    to = turn(bare);
    if (cache.size > 3000) cache.clear();
    cache.set(bare, to);
  }
  return n.length
    ? to.replace(MARK, (c: string, at: number) => {
        const k = n[c.charCodeAt(0) - FIRST];
        return k === undefined ? c : number(k, to.slice(at + 1, at + 3));
      })
    : to;
}

// What was written in English is kept beside each text, so that the language can change at any time.
const texts = new WeakMap<Node, Written>(),
  attributes = new WeakMap<Element, Record<string, Written>>(),
  quiet = (e: Element | null) => !e || e.closest('script, style, svg, [translate=no]');
const isText = (n: Node): n is Text => n.nodeType === 3,
  isElement = (n: Node): n is Element => n.nodeType === 1;
const kindOf = (e: Element) =>
  e.tagName === 'DT' || e.tagName === 'KBD'
    ? 'key'
    : e.tagName === 'H3' || e.parentElement?.id === 'paints' || e.parentElement?.id === 'suits'
      ? 'part'
      : undefined;
function text(n: Text) {
  const q = texts.get(n),
    en = q && n.data === q.out ? q.en : n.data;
  if ((q && n.data === q.out && q.lang === lang.on) || !/\S/.test(en)) return;
  const e = n.parentElement;
  if (!e || quiet(e)) return;
  const [, a, t, b] = /^(\s*)(.*?)(\s*)$/s.exec(en) ?? ['', '', en, ''],
    out = a + tr(t, kindOf(e)) + b;
  texts.set(n, { en, out, lang: lang.on });
  if (out !== n.data) n.data = out;
}
function attribute(e: Element, name: string) {
  const now = e.getAttribute(name);
  if (!now) return;
  let l = attributes.get(e);
  if (!l) {
    l = {};
    attributes.set(e, l);
  }
  const q = l[name],
    en = q && now === q.out ? q.en : now;
  if ((q && now === q.out && q.lang === lang.on) || quiet(e)) return;
  const out = tr(en);
  l[name] = { en, out, lang: lang.on };
  if (out !== now) e.setAttribute(name, out);
}
function whole(e: Node) {
  if (isText(e)) {
    text(e);
    return;
  }
  if (!isElement(e)) return;
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);

  for (let n = w.nextNode(); n; n = w.nextNode()) if (isText(n)) text(n);
  for (const a of ATTR) {
    if (e.hasAttribute(a)) attribute(e, a);
    for (const q of e.querySelectorAll(`[${a}]`)) attribute(q, a);
  }
}
const watcher = new MutationObserver((l) => {
  for (const m of l)
    if (m.type === 'childList') m.addedNodes.forEach(whole);
    else if (m.type === 'characterData') {
      if (isText(m.target)) text(m.target);
    } else if (m.attributeName && isElement(m.target)) attribute(m.target, m.attributeName);
});
/** Puts a text on the page, but only if it is a different one: writing it again makes the browser lay it out again. */
export function put(el: PutTarget, value: unknown) {
  const t = `${value}`;
  if (el.en === t) return;
  el.en = t;
  el.textContent = t;
}
