// The search field of the map with its list: every world, star, galaxy, black hole, universe, city and sight, by name or by kind.
import { KIND_IDS, KINDS, search } from './search.ts';
import type { Findable, FinderSource, KindId } from './types.ts';

export class Finder<T extends Findable> {
  field: HTMLInputElement;
  box: HTMLElement;
  make: FinderSource<T>['make'];
  about: FinderSource<T>['about'];
  go: FinderSource<T>['go'];
  only: KindId | null = null;
  at = -1;
  rows: T[] = [];
  items: T[] | null = null;
  kinds: HTMLDivElement;
  list: HTMLDivElement;
  foot: HTMLParagraphElement;
  /** `field`: the text field, `box`: where the list goes. `make()`: everything there is, for search(). `about(item)`: the small text at the right. `go(item)`: it was chosen. */
  constructor(field: HTMLInputElement, box: HTMLElement, { make, about, go }: FinderSource<T>) {
    this.field = field;
    this.box = box;
    this.make = make;
    this.about = about;
    this.go = go;
    this.kinds = document.createElement('div');
    this.kinds.className = 'kinds';
    this.list = document.createElement('div');
    this.list.className = 'rows';
    this.list.id = 'foundlist';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Search results');
    this.foot = document.createElement('p');
    box.replaceChildren(this.kinds, this.list, this.foot);
    for (const k of KIND_IDS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = k;
      b.style.setProperty('--k', KINDS[k][2]);
      b.textContent = KINDS[k][0];
      b.onclick = () => {
        this.only = this.only === k ? null : k;
        this.draw();
        if (!matchMedia('(pointer:coarse)').matches) field.focus();
      };
      this.kinds.append(b);
    }
    box.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') e.preventDefault();
    }); // the field keeps the keyboard
    field.addEventListener('focus', () => this.open());
    field.addEventListener('click', () => this.open());
    field.addEventListener('input', () => {
      this.at = -1;
      this.open();
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!box.hidden && !(e.target instanceof Node && box.contains(e.target)) && e.target !== field) this.close();
      },
      true,
    );
    field.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (box.hidden) this.open();
        this.move(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const t = this.rows[Math.max(0, this.at)];
        if (t && (field.value.trim() || this.at >= 0)) this.choose(t);
      } else if (e.key === 'Escape' && !box.hidden) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }
  /** Something about the things changed (language, catalogue): the list is made again when it is needed. */
  forget() {
    this.items = null;
    if (!this.box.hidden) this.draw();
  }
  open() {
    if (this.box.hidden) {
      this.box.hidden = false;
      this.field.setAttribute('aria-expanded', 'true');
    }
    this.draw();
  }
  close() {
    this.box.hidden = true;
    this.at = -1;
    this.only = null;
    this.field.setAttribute('aria-expanded', 'false');
    this.field.removeAttribute('aria-activedescendant');
  }
  choose(t: T) {
    this.field.value = '';
    this.field.blur();
    this.close();
    this.go(t);
  }
  move(d: number) {
    const n = this.rows.length;
    if (!n) return;
    this.at = this.at < 0 ? (d > 0 ? 0 : n - 1) : (this.at + d + n) % n;
    [...this.list.children].forEach((e, i) => {
      const on = i === this.at;
      e.classList.toggle('on', on);
      e.setAttribute('aria-selected', String(on));
      if (on) {
        e.scrollIntoView({ block: 'nearest' });
        this.field.setAttribute('aria-activedescendant', e.id);
      }
    });
  }
  draw() {
    this.items ??= this.make();
    const text = this.field.value,
      r = search(this.items, text, { only: this.only }),
      kind = this.only ?? r.kind;
    this.rows = r.list;
    this.at = -1;
    for (const b of this.kinds.querySelectorAll('button')) {
      const on = b.dataset.kind === kind;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    this.list.replaceChildren(
      ...r.list.map((t, i) => {
        const e = document.createElement('div'),
          dot = document.createElement('i'),
          name = document.createElement('b'),
          what = document.createElement('span');
        e.setAttribute('role', 'option');
        e.id = `found${i}`;
        e.style.setProperty('--k', KINDS[t.kind][2]);
        e.className = t.kind === 'hole' || t.kind === 'verse' ? 'ring' : '';
        name.textContent = t.name;
        what.textContent = [t.kind === kind && t.kind !== 'verse' ? null : (t.what ?? KINDS[t.kind][1]), this.about(t)]
          .filter(Boolean)
          .join(' · ');
        e.append(dot, name, what);
        e.onclick = () => this.choose(t);
        return e;
      }),
    );
    this.list.scrollTop = 0;
    this.foot.textContent =
      r.all > r.list.length
        ? `${r.list.length} of ${r.all.toLocaleString('en')} shown. Type a name to find the others`
        : text.trim() && !r.all
          ? `Nothing called “${text.trim()}” in the catalogues`
          : !text.trim() && !kind
            ? 'Type a name, or a kind like “black hole”'
            : '';
    this.foot.hidden = !this.foot.textContent;
  }
}
