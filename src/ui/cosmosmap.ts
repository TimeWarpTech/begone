// The map outside the solar system: real distances, seen from above the disc of the Milky Way, from the next star to the edge of what can be seen.

import { dot } from '#atmosphere/shared.ts';
import { lang, tr } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { rng } from '#core/noise.ts';
import type { Triple } from '#core/types.ts';
import { cross } from '#flight/math.ts';
import { EDGE, lightYears } from '#space/cosmos.ts';
import { context2d, youPin } from './canvas.ts';
import type { GalaxyShape, MapTarget, Point2, SkyCatalogue, SkyThing } from './types.ts';

const unit = ([x, y, z]: Triple): Triple => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const COL = ['#ffd9a8', '#ffe0b8', '#ffe6cc', '#e6e4ff', '#c4d4ff', '#c4d4ff', '#a9c4ff'];
/** A name waiting for room: lower `rank` first. */
type Label = [rank: number, x: number, y: number, r: number, name: string, chosen?: boolean];
type GalaxyName = { known: boolean; text: string };
export class CosmosMap {
  c: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  cosmos: SkyCatalogue;
  on: (target: MapTarget) => void;
  x = 0;
  y = 0;
  s = 40;
  sel: MapTarget | null = null;
  me: Triple | null = null;
  hits: [x: number, y: number, r: number, thing: () => SkyThing][] = [];
  /** The specks of a spiral galaxy seen from above: place and colour. */
  arms: Triple[];
  dust?: Triple[];
  /** The axes of the view, made when the catalogue is there. */
  axes?: { up: Triple; top: Triple; side: Triple };
  constructor(canvas: HTMLCanvasElement, cosmos: SkyCatalogue, on: (target: MapTarget) => void) {
    this.c = canvas;
    this.g = context2d(canvas);
    this.cosmos = cosmos;
    this.on = on;
    const r = rng(77),
      a = () => (r() + r() + r() - 1.5) * 0.5;
    this.arms = Array.from({ length: 5200 }, (_, i): Triple => {
      if (i % 6 === 0) {
        const q = r() ** 1.8 * 0.2,
          t = r() * 6.283;
        return [Math.cos(t) * q, Math.sin(t) * q, 1];
      }
      const q = 0.1 + 0.88 * r() ** 1.2,
        t = Math.floor(r() * 2) * Math.PI + Math.log(q + 0.04) * 3 + a() * 1.1;
      return [Math.cos(t) * q, Math.sin(t) * q, r() < 0.12 ? 2 : 0];
    });
  }
  /** Seen from the north of the galaxy, with its middle at the top. */
  _axes() {
    if (this.axes) return this.axes;
    const m = this.cosmos.milky,
      up = unit(m.n),
      p = unit(m.p),
      k = dot(p, up);
    const top = unit([p[0] - up[0] * k, p[1] - up[1] * k, p[2] - up[2] * k]);
    this.axes = { up, top, side: cross(up, top) };
    return this.axes;
  }
  flat(p: Triple): Point2 {
    const { side, top } = this._axes();
    return [dot(p, side), -dot(p, top)];
  }
  at([x, y]: Point2): Point2 {
    return [this.c.clientWidth / 2 + (x - this.x) * this.s, this.c.clientHeight / 2 + (y - this.y) * this.s];
  }
  look(p: Triple, wide: number) {
    [this.x, this.y] = this.flat(p);
    this.s = Math.min(this.c.clientWidth, this.c.clientHeight) / wide;
  }
  /** Returns true when you zoom in on the Sun so far that its planets should show. */
  zoom(d: number, px: number, py: number) {
    const W = this.c.clientWidth,
      H = this.c.clientHeight,
      ox = px - W / 2,
      oy = py - H / 2,
      a = this.s;
    if (d > 0 && W / a < 3 && Math.hypot(this.x + ox / a, this.y + oy / a) < (W / a) * 0.5) return true;
    this.s = clamp(a * 2 ** (d * 1.6), Math.min(W, H) / 1.6e11, W / 2);
    this.x += ox / a - ox / this.s;
    this.y += oy / a - oy / this.s;
    return false;
  }
  pan(dx: number, dy: number) {
    this.x = clamp(this.x - dx / this.s, -7e10, 7e10);
    this.y = clamp(this.y - dy / this.s, -7e10, 7e10);
  }
  /** A galaxy close up: its arms, tilted as it really is. Round ones are a soft ball. */
  _large(x: number, y: number, r: number, q: GalaxyShape) {
    const { up, side, top } = this._axes();
    const g = this.g,
      flat = Math.max(0.12, Math.abs(dot(unit(q.n), up))),
      a = q.t < 0.5 ? 0 : Math.atan2(dot(q.n, side), dot(q.n, top)),
      c = Math.cos(a),
      s = Math.sin(a),
      k = q.t < 0.5 ? 0.85 : flat,
      h = g.createRadialGradient(0, 0, 0, 0, 0, r);
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(1, k);
    h.addColorStop(0, '#ffe3b4ee');
    h.addColorStop(q.t < 1.5 ? 0.35 : 0.14, COL[q.t] + (q.t < 1.5 ? '66' : '55'));
    h.addColorStop(1, '#00000000');
    g.fillStyle = h;
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.fill();
    g.restore();
    if (q.t < 1.5) return;
    for (let i = 0; i < this.arms.length; i += r < 120 ? 3 : 1) {
      const [u, v, w] = this.arms[i],
        X = u * r,
        Y = v * r * flat;
      g.fillStyle = w === 1 ? '#ffdca888' : w === 2 ? '#ff9ab8aa' : '#b9ccff99';
      g.fillRect(x + X * c - Y * s, y + X * s + Y * c, 1.4, 1.4);
    }
  }
  click(px: number, py: number) {
    let best: (() => SkyThing) | null = null,
      bd = 24;
    for (const [x, y, r, t] of this.hits) {
      const d = Math.hypot(px - x, py - y) - r;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (best) {
      this.sel = best();
      this.on(this.sel);
    }
  }
  draw(W: number, H: number) {
    const { g, cosmos: C, s } = this,
      wide = W / s,
      inside = (x: number, y: number, m = 20) => x > -m && y > -m && x < W + m && y < H + m,
      names: Label[] = [];
    this.hits = [];
    if (!C.ready) return;
    const ring = (r: number, col: string) => {
      const [x, y] = this.at([0, 0]);
      g.strokeStyle = col;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(x, y, r * s, 0, 7);
      g.stroke();
    };
    const hole = (x: number, y: number) => {
      g.fillStyle = '#000';
      g.strokeStyle = '#ff8a1e';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 4.5, 0, 7);
      g.fill();
      g.stroke();
    };
    if (wide > 2e9) ring(EDGE, '#8e3bc4');
    const other = !!C.verse,
      m = C.milky,
      big = m.R * s;
    if (!other && big > 5 && wide > 400) {
      const [x, y] = this.at(this.flat(m.p));
      g.globalAlpha = clamp((wide - 400) / 4000, 0, 1);
      for (const [a, b, k] of this.arms) {
        const X = x + a * big,
          Y = y + b * big;
        if (!inside(X, Y)) continue;
        g.fillStyle = k === 1 ? '#ffdca888' : k === 2 ? '#ff9ab888' : '#b9ccff77';
        const q = clamp(big / 260, 0.8, 2.6);
        g.fillRect(X, Y, q, q);
      }
      g.globalAlpha = 1;
    }
    if (!other && wide < 60000)
      for (let i = 0; i < C.n; i++) {
        const p: Triple = [C.sp[i * 3], C.sp[i * 3 + 1], C.sp[i * 3 + 2]],
          [x, y] = this.at(this.flat(p));
        if (!inside(x, y)) continue;
        const M = C.sM[i],
          r = clamp((6 - M) * 0.28 + 1 + Math.log10(300 / wide) * 0.5, 0.6, 5),
          w = C.sC[i];
        g.fillStyle = w < 0.1 ? '#b8d0ff' : w < 0.6 ? '#ffffff' : w < 1.1 ? '#ffe2a8' : '#ffb27a';
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
        this.hits.push([x, y, r, () => C.thing('star', i)]);
        const n = C.names.stars[i];
        names.push([(/ |\d/.test(n) ? 30 : 0) + M + (wide < 40 ? -20 : 0), x, y, r, n]);
      }
    if (wide > 60000) {
      const put = (q: GalaxyShape, p: Triple, name: GalaxyName | null, t: () => SkyThing, own?: boolean) => {
        const [x, y] = this.at(this.flat(p));
        if (!inside(x, y)) return;
        const r = q.R * s;
        if (r < 40) {
          const k = Math.max(own ? 0.8 : 1.1, r);
          g.fillStyle = COL[q.t] + (own ? '88' : 'cc');
          g.beginPath();
          g.ellipse(x, y, k, k * Math.max(0.25, Math.abs(dot(q.n, this._axes().up))), Math.atan2(q.n[2], q.n[0]), 0, 7);
          g.fill();
        } else this._large(x, y, r, q);
        this.hits.push([x, y, Math.min(r, 30), t]);
        if (name)
          names.push([(name.known ? -30 : 0) + q.M + (Math.hypot(...p) / wide) * 2, x, y, Math.min(r, 30), name.text]);
      };
      if (!other)
        for (let i = 0; i < C.g; i++) {
          const q = C.gal[i],
            k = C.names.galaxies[i];
          put(
            q,
            q.p,
            {
              known: !!k && !/^(Messier|ESO|PGC|UGC|MCG|2MA|IC|NGC)/.test(k[0]),
              text: k?.[0] ?? `${q.id < 0 ? 'IC' : 'NGC'} ${Math.abs(q.id)}`,
            },
            () => C.thing('galaxy', i),
          );
        }
      if (!other) put(m, m.p, { known: true, text: 'Milky Way' }, () => C.thing('milky', 0));
      if (!other)
        for (const h of C.holes) {
          const [x, y] = this.at(this.flat(h.p));
          if (inside(x, y) && wide < 6e10) {
            hole(x, y);
            this.hits.push([x, y, 6, () => h]);
            names.push([-20, x, y, 6, h.name]);
          }
        }
      if (wide > 1e9) {
        this.dust ??= ((r: () => number) =>
          Array.from({ length: 4000 }, (): Triple => {
            const a = r() * 6.283,
              q = Math.sqrt(r()) * EDGE;
            return [Math.cos(a) * q, Math.sin(a) * q, r()];
          }))(rng(5));
        for (const [a, b, k] of this.dust) {
          const [x, y] = this.at([a, b]);
          if (inside(x, y)) {
            g.fillStyle = `rgba(200,205,255,${0.2 + k * 0.5})`;
            g.fillRect(x, y, 1 + k, 1 + k);
          }
        }
        const [x, y] = this.at([0, -EDGE]);
        g.textAlign = 'center';
        g.font = '800 13px Nunito, sans-serif';
        g.fillStyle = '#c58af0';
        g.fillText(tr('As far as anyone can see'), x, y - 10);
      }
      if (wide > 1.5e8 && wide < 1.5e9) {
        const { side, top } = this._axes(),
          at: Triple = [
            side[0] * this.x - top[0] * this.y,
            side[1] * this.x - top[1] * this.y,
            side[2] * this.x - top[2] * this.y,
          ];
        for (let i = 0; i < C.gen.length; i++) {
          const p = C._gen(C.gen[i], at);
          if (Math.hypot(...p) > 3.4e8) put(C.gen[i], p, null, () => C.thing('gen', i, p, C.gen[i]), true);
        }
      }
    }
    if (!other && wide < 60000)
      for (const h of [...C.holes, this._core()]) {
        const [x, y] = this.at(this.flat(h.p));
        if (inside(x, y)) {
          hole(x, y);
          this.hits.push([x, y, 8, () => h]);
          names.push([-50, x, y, 8, h.name]);
        }
      }
    if (!other) {
      const [x, y] = this.at([0, 0]);
      if (inside(x, y)) {
        g.fillStyle = '#ffd34d';
        g.beginPath();
        g.arc(x, y, wide < 1e5 ? 5 : 3, 0, 7);
        g.fill();
        names.push([-99, x, y, 5, wide < 3e6 ? 'Sun' : 'Home']);
        this.hits.push([x, y, 8, () => C.thing('sun', 0)]);
      }
    }
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = '800 13px Nunito, sans-serif';
    g.lineWidth = 3.5;
    g.strokeStyle = '#080312';
    const put: [x: number, y: number, w: number][] = [[W / 2 - 130, H - 40, 260]];
    if (this.sel?.p) {
      const [x, y] = this.at(this.flat(this.sel.p));
      g.strokeStyle = '#ffc21a';
      g.beginPath();
      g.arc(x, y, 14, 0, 7);
      g.stroke();
      g.strokeStyle = '#080312';
      names.push([-100, x, y, 9, this.sel.name, true]);
    }
    for (const [, x, y, r, en, on] of names.sort((a, b) => a[0] - b[0])) {
      if (put.length > 26) break;
      const n = tr(en),
        w = n.length * (lang.on === 'ja' ? 13 : 7.5);
      if (put.some((q) => Math.abs(q[1] - y) < 17 && x < q[0] + q[2] && q[0] < x + w)) continue;
      put.push([x, y, w]);
      g.strokeText(n, x + r + 6, y);
      g.fillStyle = on ? '#ffc21a' : '#f0e8d8';
      g.fillText(n, x + r + 6, y);
    }
    this._scale(W, H, wide);
    if (this.me) {
      const [x, y] = this.at(this.flat(this.me));
      youPin(g, x, y, tr('You'), x);
    }
  }
  /** The black hole in the middle of our own galaxy. */
  _core() {
    const hole = this.cosmos.holeOf(this.cosmos.thing('milky', 0));
    if (!hole) throw new Error('The Milky Way has no black hole');
    return hole;
  }
  /** How far is that? A line with its length. */
  _scale(W: number, H: number, wide: number) {
    const { g, s } = this;
    let u = 10 ** Math.floor(Math.log10(wide * 0.3));
    if (u * 2 < wide * 0.3) u *= 2;
    if (u * 2.5 < wide * 0.3) u *= 2.5;
    const w = u * s,
      X = W / 2 - w / 2,
      Y = H - 34;
    g.strokeStyle = '#f0e8d8';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(X, Y - 5);
    g.lineTo(X, Y);
    g.lineTo(X + w, Y);
    g.lineTo(X + w, Y - 5);
    g.stroke();
    g.textAlign = 'center';
    g.fillStyle = '#f0e8d8';
    g.fillText(tr(lightYears(u)), W / 2, Y - 13);
  }
}
