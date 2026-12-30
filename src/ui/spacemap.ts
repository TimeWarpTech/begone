// The map of space: the solar system seen from above. Zoom out and it goes on to the stars and galaxies (cosmosmap.js). Directions and paths are real; distances are squeezed so that everything fits.
import { tr } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import type { Triple } from '#core/types.ts';
import { AU, ellipse, moonAt, path, sunward } from '#world/orbits.ts';
import { context2d, fitCanvas, youPin } from './canvas.ts';
import { CosmosMap } from './cosmosmap.ts';
import type { MapBody, MapTarget, Point2, SkyCatalogue, SpaceScene, SystemBody } from './types.ts';

const LOOK: Record<string, [colour: string, size: number]> = {
  Sun: ['#ffd34d', 26],
  Mercury: ['#b3a79a', 5],
  Venus: ['#e9cf97', 8],
  Earth: ['#4f9be0', 9],
  Moon: ['#cfcfcf', 4],
  Mars: ['#d0653a', 7],
  Jupiter: ['#d9b48c', 17],
  Saturn: ['#e6cf9a', 15],
  Uranus: ['#9fe0e6', 12],
  Neptune: ['#4a6fe0', 12],
};
export class SpaceMap {
  c: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  on: (target: MapTarget, sys?: number) => void;
  /** The map outside the solar system, and whether it is showing. */
  far: CosmosMap;
  wide = false;
  x = 0;
  y = 0;
  s = 1;
  sel: MapTarget | null = null;
  bodies: MapBody[] = [];
  stars: Triple[];
  /** Julian day. */
  now = 0;
  /** A place in ecliptic axes (metres) on the map. */
  sun: (p: number[]) => Point2 = () => [0, 0];
  /** The paths around the Sun, worked out once. */
  ways: Record<string, Point2[]> = {};
  me: { x: number; y: number; sys: number; up: number } | null = null;
  here: MapBody | null = null;
  /** The asteroid belt as loaded, where its rocks are on the map, and on which day. */
  belt?: Float32Array;
  asked = false;
  rocks?: Point2[];
  rockDay?: number;
  constructor(canvas: HTMLCanvasElement, cosmos: SkyCatalogue, on: (target: MapTarget, sys?: number) => void) {
    this.far = new CosmosMap(canvas, cosmos, (t) => {
      this.sel = t;
      on(t);
    });
    this.c = canvas;
    this.g = context2d(canvas);
    this.on = on;
    this.stars = Array.from({ length: 420 }, (): Triple => [Math.random(), Math.random(), Math.random()]);
  }
  /** `systems`: two lists of bodies, `craft`: stations near Earth, `me`: {sys, pos}, `now`: Julian day, `flat`: turns a place in the game into ecliptic axes. */
  set({ systems, craft, me, now, flat, at }: SpaceScene) {
    this.far.me = at;
    this.far.sel = null;
    this.bodies = [];
    this.now = now;
    const near = (r: number) => (r < 1e9 ? 0 : 74 * Math.log(1 + r / AU / 0.22) + 22);
    const put = (x: number, y: number, r: number): Point2 => {
        const l = Math.hypot(x, y) || 1,
          q = near(r);
        return [(x / l) * q, (-y / l) * q];
      },
      sun = ([x, y, z]: number[]) => put(x, y, Math.hypot(x, y, z));
    this.sun = sun;
    for (const b of systems[0]) {
      if (b.def.moonOf) continue;
      const [col, size] = LOOK[b.name] ?? [b.def.rock ?? '#cccccc', b.R > 6e5 ? 4.5 : 3];
      if (b.def.type === 'sun' || b.def.type === 'hole') {
        const [x, y] = b.def.type === 'sun' ? [0, 0] : sun(flat(b.pos.x, b.pos.y, b.pos.z));
        this.bodies.push({ b, sys: 0, x, y, r: Math.hypot(x, y), col, size });
        continue;
      }
      const [x, y] = sun(sunward(b.name, now));
      this.bodies.push({
        b,
        sys: 0,
        x,
        y,
        r: 1,
        col,
        size,
        ring: !!b.def.ring,
        small: b.def.small && b.name !== 'Pluto' && b.name !== 'Ceres' ? 1.15 : 0,
        way: this._way(b.name, now),
      });
    }
    // Moons stand around their planet in their real direction. Their distances are squeezed too, in the right order.
    for (const P of this.bodies.filter((q) => systems[0].some((m) => m.def.moonOf === q.b.name))) {
      const l = systems[0]
        .filter((m) => m.def.moonOf === P.b.name)
        .map((m): [SystemBody, number[], number] => {
          const v = moonAt(m.name, now);
          return [m, v, Math.hypot(...v)];
        })
        .sort((p, q) => p[2] - q[2]);
      l.forEach(([m, v], i) => {
        const r = P.size * (P.ring ? 1.9 : 1) + 2.4 + i * 3.1,
          k = r / (Math.hypot(v[0], v[1]) || 1),
          moon = m.name === 'Moon';
        this.bodies.push({
          b: m,
          sys: 0,
          x: P.x + v[0] * k,
          y: P.y - v[1] * k,
          col: LOOK[m.name]?.[0] ?? m.def.rock,
          size: moon ? 2.6 : Math.max(0.7, Math.min(1.7, m.R / 1.6e6)),
          of: P,
          orbit: r,
          small: moon ? 1.5 : 3,
        });
      });
    }
    const E = this.bodies.find((q) => q.b.name === 'Earth');
    craft.forEach((b, i) => {
      if (!E) throw new Error('Stations without an Earth');
      this.bodies.push({
        b,
        sys: 0,
        x: E.x + Math.cos(i * 1.4 + 2.4) * (b.name.startsWith('Webb') ? 18 : 10.6),
        y: E.y + Math.sin(i * 1.4 + 2.4) * (b.name.startsWith('Webb') ? 18 : 10.6),
        col: '#ffffff',
        size: 0.7,
        small: 4,
      });
    });
    this.me = null;
    this.here = null;
    if (me) {
      const l = this.bodies
        .filter((q) => q.sys === me.sys && !q.b.craft)
        .map((q): [MapBody, number] => [
          q,
          Math.hypot(q.b.pos.x - me.pos.x, q.b.pos.y - me.pos.y, q.b.pos.z - me.pos.z),
        ])
        .sort((p, q) => p[1] - q[1])[0];
      const at = l[1] < Math.max(l[0].b.R * 40, l[0].b.def.moonOf ? 0 : 2e9);
      if (at) this.here = l[0];
      const [x, y] = at ? [l[0].x, l[0].y] : sun(flat(me.pos.x, me.pos.y, me.pos.z));
      this.me = { x, y, sys: me.sys, up: at ? l[0].size : 0 };
    }
    if (!this.belt && !this.asked) {
      this.asked = true;
      fetch('/data/belts.bin')
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((b) => {
          this.belt = new Float32Array(b);
          this._rocks();
          this.draw();
        })
        .catch(() => {
          this.asked = false;
        });
    } else this._rocks();
  }
  _way(name: string, now: number) {
    if (!this.ways[name]) this.ways[name] = path(name, now, name === 'Halley' ? 720 : 240).map(this.sun);
    return this.ways[name];
  }
  /** Where the real asteroids are at this moment. */
  _rocks() {
    if (!this.belt || this.rockDay === Math.round(this.now)) return;
    this.rockDay = Math.round(this.now);
    const o = this.belt,
      l: Point2[] = [];
    this.rocks = l;
    for (let i = 0; i < o.length; i += 7)
      l.push(
        this.sun(
          ellipse(o[i] * AU, o[i + 1], o[i + 2], o[i + 3], o[i + 4], o[i + 5] + o[i + 6] * (this.now - 2461402.5)),
        ),
      );
  }
  fit(i: number) {
    this.wide = !!i;
    if (this.wide) {
      const me = this.far.me;
      if (!me) throw new Error('No place among the stars');
      const l = Math.hypot(...me);
      this.far.look(me, Math.max(24, l < 3e4 ? Math.min(l * 2.4, 400) : l * 2.2));
      this.draw();
      return;
    }
    const W = this.c.clientWidth,
      H = this.c.clientHeight;
    this.s = Math.min(W / 960, H / 1010);
    this.x = i ? 900 : 0;
    this.y = -22;
    if (this.here && !i) {
      this.s = Math.max(this.s, 3.4);
      const q = this.here.of ?? this.here;
      this.x = q.x;
      this.y = q.y;
    }
    this.draw();
  }
  zoom(d: number, px = this.c.clientWidth / 2, py = this.c.clientHeight / 2) {
    if (this.wide) {
      if (this.far.zoom(d, px, py)) {
        this.wide = false;
        this.x = this.y = 0;
        this.s = 0.4;
      }
      this.draw();
      return;
    }
    if (d < 0 && this.s <= 0.2501 && this.far.cosmos.ready) {
      this.wide = true;
      this.far.look([0, 0, 0], 9);
      this.draw();
      return;
    }
    const ox = px - this.c.clientWidth / 2,
      oy = py - this.c.clientHeight / 2,
      a = this.s;
    this.s = clamp(this.s * 2 ** d, 0.25, 30);
    this.x += ox / a - ox / this.s;
    this.y += oy / a - oy / this.s;
    this.draw();
  }
  pan(dx: number, dy: number) {
    if (this.wide) {
      this.far.pan(dx, dy);
      this.draw();
      return;
    }
    this.x = clamp(this.x - dx / this.s, -600, 600);
    this.y = clamp(this.y - dy / this.s, -600, 600);
    this.draw();
  }
  at(q: { x: number; y: number }): Point2 {
    return [this.c.clientWidth / 2 + (q.x - this.x) * this.s, this.c.clientHeight / 2 + (q.y - this.y) * this.s];
  }
  /** How large something is drawn, in points. It never reaches the paths of its moons. */
  big(q: MapBody) {
    return q.size * Math.min(Math.sqrt(this.s), this.s * 1.0);
  }
  /** Goes to a planet, star or galaxy and marks it. */
  show(b: MapTarget) {
    this.sel = b;
    this.far.sel = null;
    const q = this.bodies.find((o) => o.b === b);
    if (q) {
      this.wide = false;
      this.x = q.x;
      this.y = q.y;
      this.s = clamp(Math.max(this.s, (q.small || 0) * 1.3, 2.2), 0.25, 30);
    } else if (b.kind === 'verse') {
      this.wide = true;
      this.far.look([0, 0, 0], 1.15e11);
    } else {
      const p = b.p;
      if (!p) throw new Error(`No place among the stars: ${b.name}`);
      const l = Math.hypot(...p);
      this.wide = true;
      this.far.sel = b;
      this.far.look(
        p,
        b.galaxy ? (b.R / 9.4607304725808e15) * 9 : b.kind === 'hole' ? 6000 : Math.max(24, Math.min(l * 0.6, 400)),
      );
    }
    this.on(b);
  }
  shows(q: MapBody) {
    return !q.small || this.s > q.small || q.b === this.sel;
  }
  click(px: number, py: number) {
    if (this.wide) {
      this.far.click(px, py);
      this.draw();
      return;
    }
    let best: MapBody | null = null,
      bd = 26;
    for (const q of this.bodies) {
      if (!this.shows(q)) continue;
      const [x, y] = this.at(q),
        d = Math.hypot(px - x, py - y) - this.big(q) * 0.6;
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best) {
      this.sel = best.b;
      this.on(best.b, best.sys);
    }
  }
  draw() {
    const { c, g } = this,
      size = fitCanvas(c, g);
    if (!size) return;
    const { W, H } = size;
    g.fillStyle = '#080312';
    g.fillRect(0, 0, W, H);
    for (const [x, y, k] of this.stars) {
      g.fillStyle = `rgba(230,225,255,${0.15 + k * 0.6})`;
      g.fillRect(x * W, y * H, k > 0.93 ? 2 : 1, k > 0.93 ? 2 : 1);
    }
    if (this.wide) {
      this.far.draw(W, H);
      return;
    }
    const k = Math.sqrt(this.s),
      line = (l: Point2[], col: string) => {
        g.strokeStyle = col;
        g.beginPath();
        l.forEach((p, i) => {
          const [x, y] = this.at({ x: p[0], y: p[1] });
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
        g.closePath();
        g.stroke();
      };
    g.lineWidth = 1;
    if (this.rocks) {
      g.fillStyle = '#c9b79a66';
      const z = clamp(k * 1.1, 1, 2.2);
      for (const p of this.rocks) {
        const [x, y] = this.at({ x: p[0], y: p[1] });
        if (x > 0 && y > 0 && x < W && y < H) g.fillRect(x, y, z, z);
      }
    }
    for (const q of this.bodies) {
      if (!this.shows(q)) continue;
      if (q.way) line(q.way, q.b === this.sel ? '#ffc21a99' : q.b.def.small ? '#ffffff16' : '#ffffff2e');
      else if (q.of) {
        const [x, y] = this.at(q.of);
        g.strokeStyle = '#ffffff22';
        g.beginPath();
        g.arc(x, y, (q.orbit ?? 0) * this.s, 0, 7);
        g.stroke();
      } else if (q.r && !q.b.craft) {
        const [x, y] = this.at({ x: q.sys ? 900 : 0, y: 0 }),
          hole = q.b.def.type === 'hole';
        g.strokeStyle = hole ? '#8e3bc466' : '#ffffff26';
        g.setLineDash(hole ? [4, 7] : []);
        g.beginPath();
        g.arc(x, y, q.r * this.s, 0, 7);
        g.stroke();
        g.setLineDash([]);
      }
    }
    for (const [t, x] of [['Solar system', 0]] as const) {
      const [a, b] = this.at({ x, y: -425 });
      g.font = `400 ${Math.max(17, 26 * k)}px Bangers, sans-serif`;
      g.textAlign = 'center';
      g.fillStyle = '#ff8a1e';
      g.fillText(tr(t), a, b);
    }
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    for (const q of this.bodies) {
      if (!this.shows(q)) continue;
      const [x, y] = this.at(q),
        R = Math.max(1.5, this.big(q)),
        hole = q.b.def?.type === 'hole',
        sun = q.b.def?.type === 'sun';
      if (sun || hole) {
        const h = g.createRadialGradient(x, y, R * 0.7, x, y, R * 2.6);
        h.addColorStop(0, hole ? '#ff9a3ccc' : `${q.col}aa`);
        h.addColorStop(1, '#00000000');
        g.fillStyle = h;
        g.beginPath();
        g.arc(x, y, R * 2.6, 0, 7);
        g.fill();
      }
      if (q.col) g.fillStyle = q.col;
      g.beginPath();
      g.arc(x, y, R, 0, 7);
      g.fill();
      if (!sun && !hole && R > 3) {
        const [sx, sy] = this.at({ x: q.sys ? 900 : 0, y: 0 }),
          l = Math.hypot(sx - x, sy - y) || 1,
          h = g.createRadialGradient(
            x + ((sx - x) / l) * R * 0.6,
            y + ((sy - y) / l) * R * 0.6,
            R * 0.2,
            x,
            y,
            R * 1.05,
          );
        h.addColorStop(0, '#ffffff44');
        h.addColorStop(0.5, '#00000000');
        h.addColorStop(1, '#000000aa');
        g.fillStyle = h;
        g.beginPath();
        g.arc(x, y, R, 0, 7);
        g.fill();
      }
      if (q.ring) {
        g.strokeStyle = '#e6d3a8cc';
        g.lineWidth = R * 0.22;
        g.beginPath();
        g.ellipse(x, y, R * 1.75, R * 0.55, -0.35, 0, 7);
        g.stroke();
      }
      if (q.b === this.sel) {
        g.strokeStyle = '#ffc21a';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(x, y, R + 7, 0, 7);
        g.stroke();
      }
      g.font = '800 13px Nunito, sans-serif';
      g.lineWidth = 3.5;
      g.strokeStyle = '#080312';
      const name = tr(q.b.name);
      g.strokeText(name, x + R + 7, y);
      g.fillStyle = q.b === this.sel ? '#ffc21a' : '#f0e8d8';
      g.fillText(name, x + R + 7, y);
    }
    if (this.me) {
      const [x, top] = this.at(this.me),
        y = top - this.me.up * Math.min(k, this.s);
      g.font = '800 13px Nunito, sans-serif';
      youPin(g, x, y, tr('You'), x - 12);
    }
  }
}
