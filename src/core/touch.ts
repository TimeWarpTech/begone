// Playing with your thumbs. The left thumb moves, the right one looks around (or steers the ship), and the buttons press the same keys as a keyboard.
import type { PutTarget } from './types.ts';

/** What a button is: its text, the key it presses ('' opens the other buttons), and whether it is big. */
type ButtonSpec = [text: string, code: string, big?: number];
/** The buttons of one activity. */
type TouchState = 'foot' | 'drive' | 'plane' | 'hover' | 'ride' | 'dead' | 'landed' | 'fly';
type Thumb = { id: number; x: number; y: number };
type Held = Element & { off: () => void };

const isHeld = (e: Element): e is Held => 'off' in e;
const byId = (id: string) => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing #${id}`);
  return e;
};
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)),
  dead = (v: number, d: number) => (Math.abs(v) < d ? 0 : (Math.sign(v) * (Math.abs(v) - d)) / (1 - d));
/** How far each key is pushed by a thumb, 0 to 1. */
export const pad: Record<string, number> = {};
const send = (type: string, code: string) =>
  dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
export const tap = (code: string) => {
  send('keydown', code);
  setTimeout(() => send('keyup', code), 120);
};
// What the buttons are: [text, key, big]. The first one lies under the thumb.
const SETS: Record<TouchState, ButtonSpec[]> = {
    foot: [
      ['Jump', 'Space', 1],
      ['Vehicles', 'KeyG'],
    ],
    drive: [
      ['Boost', 'ShiftLeft', 1],
      ['Brake', 'Space'],
    ],
    plane: [
      ['Up', 'Space', 1],
      ['Down', 'KeyC'],
    ],
    hover: [
      ['Up', 'Space', 1],
      ['Down', 'KeyC'],
      ['Boost', 'ShiftLeft'],
    ],
    ride: [],
    dead: [],
    landed: [
      ['Take off', 'Space', 1],
      ['Vehicles', 'KeyG'],
    ],
    fly: [
      ['Boost', 'ShiftLeft', 1],
      ['Stop', 'KeyB'],
      ['Up', 'Space'],
      ['Down', 'KeyC'],
      ['Warp', 'KeyR'],
      ['More', ''],
    ],
  },
  MORE: ButtonSpec[] = [
    ['Cockpit', 'KeyV'],
    ['Engines', 'KeyZ'],
    ['Safety', 'KeyX'],
    ['Digger', 'KeyN'],
    ['Name it', 'KeyQ'],
    ['Time', 'KeyT'],
    ['Close', ''],
  ];
/** The same sentence for people without a keyboard. */
export const thumbs = (t: string) =>
  touch.on && t
    ? t
        .replace(/\bpress G\b/g, 'tap Vehicles')
        .replace(/\bpress F\b/g, 'tap Fly there')
        .replace(/^W and S to go, A and D to steer.*$/, 'Left thumb to go and steer')
        .replace(/^Hold W for power, then Space to lift the nose.*$/, 'Push the left thumb up for power, then hold Up')
        .replace(/^Space goes up, C goes down, W goes forward.*$/, 'Hold Up to climb, left thumb to move')
        .replace(/\bClick\b/g, 'Tap')
        .replace(/\bclick\b/g, 'tap')
    : t;
export class Touch {
  on = false;
  state = '';
  // these appear while the game runs
  declare hud: HTMLElement;
  declare stick: HTMLElement;
  declare keys: HTMLElement;
  declare more: HTMLElement;
  declare top: HTMLElement;
  declare rest: () => void;
  declare next: ButtonSpec[] | null;
  declare said: string | null;
  /** True when pushing up should point the ship down. */
  declare flip?: () => boolean;
  /** `canvas`: where the thumbs move. `look(dx, dy)`: turns the view. */
  start(canvas: HTMLElement, hud: HTMLElement, look: (dx: number, dy: number) => void) {
    this.hud = hud;
    const el = (tag: string, id?: string, text?: string) => {
      const e = document.createElement(tag);
      if (id) e.id = id;
      if (text) e.textContent = text;
      return e;
    };
    this.stick = el('div', 'stick');
    const knob = el('i');
    this.stick.append(knob);
    this.keys = el('div', 'thumbs');
    this.more = el('div', 'more');
    this.more.hidden = true;
    this.top = el('div', 'topkeys');
    const b = (t: string, label: string, f: () => void) => {
      const e = el('button', '', t);
      e.setAttribute('aria-label', label);
      e.addEventListener('pointerdown', (v) => {
        v.preventDefault();
        f();
      });
      this.top.append(e);
    };
    b('Places', 'Places near you', () => hud.classList.toggle('list'));
    b('Map', 'Map', () => tap('KeyM'));
    b('☰', 'Menu', () => tap('Escape'));
    hud.append(this.stick, this.keys, this.more, this.top);
    this._fill(this.more, MORE);
    byId('mini').addEventListener('pointerdown', () => {
      if (this.on) tap('KeyM');
    });
    byId('death').addEventListener('click', () => {
      if (this.on) tap('Space');
    });
    addEventListener('pointerdown', (e) => this.use(e.pointerType !== 'mouse'), true);
    this.use(matchMedia('(pointer: coarse)').matches);
    let move: Thumb | null = null,
      turn: (Thumb & { x0: number; y0: number }) | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* it is already gone */
      }
      this._tray(false);
      const left = e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.3;
      if (left && !move) {
        move = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.stick.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;bottom:auto`;
        this.stick.classList.add('held');
      } else if (!turn) turn = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (move?.id === e.pointerId) {
        let x = (e.clientX - move.x) / 52,
          y = (e.clientY - move.y) / 52;
        const l = Math.hypot(x, y);
        if (l > 1) {
          x /= l;
          y /= l;
        }
        knob.style.transform = `translate(${x * 40}px,${y * 40}px)`;
        const fly = this.state === 'fly' || this.state === 'landed',
          X = dead(x, fly ? 0.4 : 0.14),
          Y = dead(y, fly ? 0.25 : 0.14);
        pad.KeyD = Math.max(0, X);
        pad.KeyA = Math.max(0, -X);
        pad.KeyS = Math.max(0, Y);
        pad.KeyW = Math.max(0, -Y);
        pad.ShiftLeft = this.state === 'foot' && l > 1.25 ? 1 : 0;
        this.stick.classList.toggle('run', !!pad.ShiftLeft); // pushed past its edge you run
      } else if (turn?.id === e.pointerId) {
        if (this.state === 'fly') {
          const X = dead(clamp((e.clientX - turn.x0) / 80, -1, 1), 0.08),
            Y = dead(clamp((e.clientY - turn.y0) / 80, -1, 1), 0.08) * (this.flip?.() ? -1 : 1);
          pad.ArrowRight = Math.max(0, X);
          pad.ArrowLeft = Math.max(0, -X);
          pad.ArrowDown = Math.max(0, Y);
          pad.ArrowUp = Math.max(0, -Y);
        } // the ship is held like a joystick
        else look((e.clientX - turn.x) * 2.4, (e.clientY - turn.y) * 2.4);
        turn.x = e.clientX;
        turn.y = e.clientY;
      }
    });
    const up = (e: { pointerId: number }) => {
      if (move?.id === e.pointerId) {
        move = null;
        this._still(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft']);
        this.stick.style.cssText = '';
        knob.style.transform = '';
        this.stick.classList.remove('held', 'run');
      }
      if (turn?.id === e.pointerId) {
        turn = null;
        this._still(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
      }
    };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(k, up);
    this.rest = () => {
      if (move) up({ pointerId: move.id });
      if (turn) up({ pointerId: turn.id });
      this._tray(false);
      for (const e of [...this.keys.children, ...this.more.children]) if (isHeld(e)) e.off();
    };
  }
  use(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    document.body.classList.toggle('touch', on);
    this.said = null;
  }
  _tray(open: boolean) {
    this.more.hidden = !open;
    this.hud.classList.toggle('tray', open);
  }
  _still(l: string[]) {
    for (const k of l) pad[k] = 0;
  }
  _fill(box: HTMLElement, set: ButtonSpec[]) {
    if (box === this.keys) box.dataset.n = `${set.length}`;
    box.replaceChildren(
      ...set.map(([t, code, big]) => {
        const e = document.createElement('button');
        e.textContent = t;
        if (big) e.className = 'big';
        if (!code) {
          e.addEventListener('pointerdown', (v) => {
            v.preventDefault();
            this._tray(Boolean(this.more.hidden));
          });
          return e;
        }
        const off = () => {
          if (!e.classList.contains('down')) return;
          e.classList.remove('down');
          send('keyup', code);
          if (this.next) {
            this._fill(this.keys, this.next);
            this.next = null;
          }
        };
        Object.assign(e, { off });
        e.addEventListener('pointerdown', (v) => {
          v.preventDefault();
          try {
            e.setPointerCapture(v.pointerId);
          } catch {
            /* it is already gone */
          }
          e.classList.add('down');
          send('keydown', code);
        });
        for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) e.addEventListener(k, off);
        e.addEventListener('contextmenu', (v) => v.preventDefault());
        return e;
      }),
    );
  }
  /** Shows the buttons for what you are doing now. */
  set(state: TouchState) {
    if (state === this.state) return;
    this.state = state;
    const l = SETS[state] ?? [],
      held = [...this.keys.children].some((e) => e.classList.contains('down'));
    if (state === 'dead' || state === 'ride') this.rest();
    this._tray(false);
    if (held && state === 'fly') this.next = l;
    else {
      this.rest();
      this.next = null;
      this._fill(this.keys, l);
    } // a button under your thumb stays until you let go
  }
  /** "F to fly to the Moon, E to land" as buttons. */
  prompt(box: HTMLElement & PutTarget, text: string) {
    if (text === this.said && box.en === undefined) return;
    this.said = text;
    box.en = undefined;
    const parts: [key: string, label: string][] = [],
      re = /(?:Click or press )?\b([A-Z]) (to|for) ([^,]+)/g;
    let first: number | null = null;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      first ??= m.index;
      const cancel = m[3] === 'cancel';
      if (cancel || m[1] === 'E' || m[1] === 'F')
        parts.push([m[1], cancel ? 'Cancel' : m[3][0].toUpperCase() + m[3].slice(1)]);
    }
    const plain = (first === null ? text : text.slice(0, first)).replace(/\. $/, '');
    box.replaceChildren(
      ...(plain ? [Object.assign(document.createElement('span'), { textContent: plain })] : []),
      ...parts.map(([k, t]) => {
        const e = document.createElement('button');
        e.textContent = t;
        e.addEventListener('pointerdown', (v) => {
          v.preventDefault();
          v.stopPropagation();
          tap(`Key${k}`);
        });
        return e;
      }),
    );
  }
}
export const touch = new Touch();
