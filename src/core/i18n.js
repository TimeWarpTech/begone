// The language. The game itself is written in English. For other languages one watcher translates each text at the moment it is put on the page, before it is painted. In English nothing of this runs.
// A language is a list of English sentences with their translation (src/lang), loaded only by those who need it.
// `{0}` stands for a name or a value. `~{0}` is a name with its article: "de~{0}" and "a Lua" become "da Lua". `key:` and `part:` tell words apart that only look the same in English.
export const LANGS = { en: 'en', ja: 'ja', pt: 'pt-BR' };
/** `on`: the language in use, `locale`: for dates. */
export const lang = { on: 'en', locale: 'en-GB' };
const NUM = /\d(?:[\d.,]*\d)?(?: million| billion)?/g, FIRST = 0xe000, MARK = /[\ue000-\uf8ff]/g, ATTR = ['title', 'aria-label', 'placeholder', 'data-tap'], heard = [];
let dict = null, forms = [], cache = new Map(), asked = 0;

/** What the browser asks for: its first language that the game speaks, otherwise English. */
const wanted = () => { for (const l of navigator.languages ?? [navigator.language]) { const k = String(l).slice(0, 2).toLowerCase(); if (LANGS[k]) return k; } return 'en'; };
const BOOK = { ja: () => import('../lang/ja.js'), pt: () => import('../lang/pt.js') };
/** Chooses a language: 'auto', 'en', 'ja' or 'pt'. */
export async function speak(choice = 'auto') {
  const k = LANGS[choice] ? choice : wanted(), me = ++asked; if (k === lang.on) return; let d = null; if (BOOK[k]) try { d = (await BOOK[k]()).default; } catch (e) { console.warn('Language', e); return; } if (me !== asked) return; // another one was chosen meanwhile
  watcher.disconnect(); lang.on = k; lang.locale = { en: 'en-GB', ja: 'ja-JP', pt: 'pt-BR' }[k]; dict = d; cache = new Map(); forms = d ? Object.keys(d).filter((q) => /\{\d\}/.test(q)).map(form).sort((a, b) => b.size - a.size) : [];
  document.documentElement.lang = LANGS[k]; for (const f of heard) f(); whole(document.body);
  if (d) watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
}
/** `f` runs at every change of language, for texts that are not on the page itself, such as those drawn on a map. */
export const onSpeak = (f) => heard.push(f);

function form(key) {
  const order = []; let size = 0; const re = key.split(/(\{\d\})/).map((p) => { if (/^\{\d\}$/.test(p)) { order.push(+p[1]); return '(.+?)'; } size += p.length; return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\d(?:(?:\\?[.,]|\d)*\d)?(?: million| billion)?/g, '[\ue000-\uf8ff]'); }).join('');
  return { re: new RegExp(`^${re}$`, 's'), order, size, to: dict[key] };
}
const JOIN = { de: ['do', 'da', 'dos', 'das'], em: ['no', 'na', 'nos', 'nas'], a: ['ao', 'à', 'aos', 'às'], por: ['pelo', 'pela', 'pelos', 'pelas'] };
const fill = (to, got) => to.replace(/(?:(?<![\p{L}])(de|em|a|por))?(~?)\{(\d)\}/gu, (all, prep, the, i) => {
  if (!the) return (prep ?? '') + turn(got[i]); const v = dict[`the ${got[i].replace(/^The /, '')}`] ?? turn(got[i]), m = prep && /^(o|a|os|as) (.+)$/s.exec(v); return m ? `${JOIN[prep][['o', 'a', 'os', 'as'].indexOf(m[1])]} ${m[2]}` : prep ? `${prep} ${v}` : v;
});
const upper = (from, t) => (/^[A-Z]/.test(from) ? t[0].toUpperCase() + t.slice(1) : t);
/** Translates a sentence whose numbers were taken out. */
function turn(t) {
  if (!/[A-Za-z]/.test(t)) return t; const own = dict[t]; if (own !== undefined) return own;
  if (t.includes('\n')) return t.split('\n').map(turn).join('\n'); if (t.includes(' · ')) return t.split(' · ').map(turn).join(' · ');
  for (const f of forms) { const m = f.re.exec(t); if (m) { const got = []; f.order.forEach((k, i) => { got[k] = m[i + 1]; }); return upper(t, fill(f.to, got)); } }
  if (t.endsWith(' ◆')) return turn(t.slice(0, -2)) + ' ◆'; if (t.startsWith('the ')) return turn(t.slice(4));
  const q = /^(.*[^\s−+-]) ([−+-]?[\ue000-\uf8ff](?: \S{1,8})?)$/s.exec(t); if (q) return `${turn(q[1])} ${turn(q[2])}`; // a name and how far it is
  if (import.meta.env.DEV) (window.__missing ??= new Set()).add(t); return t;
}
/** A number the way it is written here. */
function number(n, next) {
  const [, d, big] = /^([\d.,]+)( million| billion)?$/.exec(n);
  if (lang.on === 'ja') { if (!big) return d; const v = parseFloat(d.replaceAll(',', '')) * (big === ' million' ? 1e6 : 1e9), [k, w] = v >= 1e12 ? [1e12, '兆'] : v >= 1e8 ? [1e8, '億'] : [1e4, '万']; return (v / k).toLocaleString('en', { maximumSignificantDigits: 4 }) + w; }
  const s = d.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.')); if (!big) return s; return `${s} ${big === ' million' ? 'mil' : 'bil'}${parseFloat(d) < 2 ? 'hão' : 'hões'}${/^ \p{L}/u.test(next) ? ' de' : ''}`;
}
/** The text in the player's language. `kind`: tr('Space', 'key') is the key, not the universe. */
export function tr(t, kind) {
  if (!dict || typeof t !== 'string' || !t) return t; const own = (kind && dict[`${kind}:${t}`]) ?? dict[t]; if (own !== undefined) return own;
  const n = [], bare = t.replace(NUM, (m) => String.fromCharCode(FIRST + n.push(m) - 1)); let to = cache.get(bare); if (to === undefined) { to = turn(bare); if (cache.size > 3000) cache.clear(); cache.set(bare, to); }
  return n.length ? to.replace(MARK, (c, at) => { const k = n[c.charCodeAt(0) - FIRST]; return k === undefined ? c : number(k, to.slice(at + 1, at + 3)); }) : to;
}

// What was written in English is kept beside each text, so that the language can change at any time.
const known = new WeakMap(), quiet = (e) => !e || e.closest('script, style, svg, [translate=no]');
const kindOf = (e) => (e.tagName === 'DT' || e.tagName === 'KBD' ? 'key' : e.tagName === 'H3' || e.parentElement?.id === 'paints' || e.parentElement?.id === 'suits' ? 'part' : undefined);
function text(n) {
  const q = known.get(n), en = q && n.data === q.out ? q.en : n.data; if (q && n.data === q.out && q.lang === lang.on || !/\S/.test(en)) return; const e = n.parentElement; if (quiet(e)) return;
  const [, a, t, b] = /^(\s*)(.*?)(\s*)$/s.exec(en), out = a + tr(t, kindOf(e)) + b; known.set(n, { en, out, lang: lang.on }); if (out !== n.data) n.data = out;
}
function attribute(e, name) {
  const now = e.getAttribute(name); if (!now) return; let l = known.get(e); if (!l) known.set(e, l = {}); const q = l[name], en = q && now === q.out ? q.en : now; if (q && now === q.out && q.lang === lang.on || quiet(e)) return;
  const out = tr(en); l[name] = { en, out, lang: lang.on }; if (out !== now) e.setAttribute(name, out);
}
function whole(e) {
  if (e.nodeType === 3) { text(e); return; } if (e.nodeType !== 1) return; const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) text(n);
  for (const a of ATTR) { if (e.hasAttribute(a)) attribute(e, a); for (const q of e.querySelectorAll(`[${a}]`)) attribute(q, a); }
}
const watcher = new MutationObserver((l) => { for (const m of l) if (m.type === 'childList') m.addedNodes.forEach(whole); else if (m.type === 'characterData') text(m.target); else attribute(m.target, m.attributeName); });
/** Puts a text on the page, but only if it is a different one: writing it again makes the browser lay it out again. */
export function put(el, t) { t = `${t}`; if (el.en === t) return; el.en = t; el.textContent = t; }
