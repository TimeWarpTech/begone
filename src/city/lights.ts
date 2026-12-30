// Traffic lights that work. Where they stand is real (OpenStreetMap); when they change is made up, because no city gives that away.
import { type Mesh, MeshBuilder, type Scene, Vector3 } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import { mat } from '#world/models.ts';
import type { City } from './city.ts';
import { addTo, must } from './geometry.ts';
import type { Earth } from './types.ts';

/** One traffic light: where it stands on the map and in the world, and the way it faces. */
type Pole = {
  x: number;
  y: number;
  hx: number;
  hy: number;
  v: Vector3;
  f: Vector3;
  unit: number;
  g: Crossing | null;
  side?: number;
  u?: Vector3;
  r?: Vector3;
};
export type Crossing = {
  poles: Pole[];
  x: number;
  y: number;
  r: number;
  two: boolean;
  hx: number;
  hy: number;
  unit: number;
  off: number;
};
type Colour = 'red' | 'yellow' | 'green';

const CELL = 256,
  KEY = 2e6,
  JOIN = 34,
  REACH = 260,
  at = (x: number, y: number) => Math.floor(x / CELL) * KEY + Math.floor(y / CELL),
  LAMP: Record<Colour, [height: number, colour: number[]]> = {
    red: [3.42, [1, 0.16, 0.1]],
    yellow: [3.1, [1, 0.66, 0.08]],
    green: [2.78, [0.12, 1, 0.4]],
  };
export class Lights {
  scene: Scene;
  earth: Earth;
  city: City;
  groups: Crossing[] = [];
  grid = new Map<number, Crossing[]>();
  seen = -1;
  version = 0;
  t = 0;
  wait = 0;
  max = Q.lite ? 60 : 200;
  C = new Vector3();
  /** The lamps, with the buffers of their places and colours. */
  m?: Mesh;
  at = new Float32Array(0);
  col = new Float32Array(0);
  constructor(scene: Scene, earth: Earth, city: City) {
    this.scene = scene;
    this.earth = earth;
    this.city = city;
  }
  /** Lights that stand close together belong to one crossing. */
  _build() {
    this.seen = this.city.version;
    this.version++;
    this.groups = [];
    this.grid.clear();
    const left: Pole[] = [],
      grid = new Map<number, Pole[]>();
    for (const t of this.city.tiles.values())
      for (let i = 0, l = t.lights ?? []; i < l.length; i += 11) {
        const p: Pole = {
            x: l[i],
            y: l[i + 1],
            hx: l[i + 2],
            hy: l[i + 3],
            v: new Vector3(l[i + 4], l[i + 5], l[i + 6]),
            f: new Vector3(l[i + 7], l[i + 8], l[i + 9]),
            unit: l[i + 10],
            g: null,
          },
          c = at(p.x, p.y);
        left.push(p);
        addTo(grid, c, p);
      }
    for (const s of left) {
      if (s.g) continue;
      const g: Crossing = {
        poles: [s],
        x: 0,
        y: 0,
        r: 0,
        two: false,
        hx: s.hx,
        hy: s.hy,
        unit: s.unit,
        off: 0,
      };
      s.g = g;
      for (let i = 0; i < g.poles.length && i < 40; i++) {
        const p = g.poles[i];
        for (let a = -1; a < 2; a++)
          for (let b = -1; b < 2; b++)
            for (const o of grid.get(at(p.x + a * CELL, p.y + b * CELL)) ?? [])
              if (
                !o.g &&
                Math.hypot(o.x - p.x, o.y - p.y) * p.unit < JOIN &&
                Math.hypot(o.x - s.x, o.y - s.y) * p.unit < 60
              ) {
                o.g = g;
                g.poles.push(o);
              }
      }
      for (const p of g.poles) {
        g.x += p.x / g.poles.length;
        g.y += p.y / g.poles.length;
      }
      for (const p of g.poles) {
        p.side = this.side(g, p.hx, p.hy);
        g.two ||= p.side === 1;
        g.r = Math.max(g.r, Math.hypot(p.x - g.x, p.y - g.y) * p.unit);
      }
      g.r = Math.max(12, g.r + 5);
      const h = Math.sin(Math.round(g.x / 40) * 12.9 + Math.round(g.y / 40) * 78.2) * 43758.5;
      g.off = (h - Math.floor(h)) * 50;
      this.groups.push(g);
      addTo(this.grid, at(g.x, g.y), g);
    }
  }
  /** Which of the two directions of a crossing a road has: 0 or 1. */
  side(g: Crossing, x: number, y: number) {
    return Math.abs(g.hx * x + g.hy * y) > 0.7 * Math.hypot(x, y) ? 0 : 1;
  }
  /** The crossing with lights at this place on the map, or null. */
  of(x: number, y: number) {
    let best: Crossing | null = null,
      m = 1;
    for (let a = -1; a < 2; a++)
      for (let b = -1; b < 2; b++)
        for (const g of this.grid.get(at(x + a * CELL, y + b * CELL)) ?? []) {
          const e = (Math.hypot(g.x - x, g.y - y) * g.unit) / g.r;
          if (e < m) {
            m = e;
            best = g;
          }
        }
    return best;
  }
  /** One direction has green while the other has red, with a pause between them. */
  state(g: Crossing, side: number): Colour {
    const t = (this.t + g.off) % 50,
      s = g.two || side ? (side ? (t + 25) % 50 : t) : t * 0.72;
    return s < 20 ? 'green' : s < 23 ? 'yellow' : 'red';
  }
  update(dt: number, me: Vector3, on: boolean) {
    this.t += dt;
    if (!on) {
      this.m?.setEnabled(false);
      return;
    }
    if (this.seen !== this.city.version) this._build();
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.25;
    if (!this.m) {
      this.m = MeshBuilder.CreateBox('signalLamp', { width: 0.24, height: 0.24, depth: 0.1 }, this.scene);
      const m = this.m;
      m.material = mat(this.scene, 'signalLamp', '#000000', { emit: '#ffffff' });
      this.m.isPickable = false;
      this.m.alwaysSelectAsActiveMesh = this.m.doNotSyncBoundingInfo = true;
      this.at = new Float32Array(this.max * 16);
      this.col = new Float32Array(this.max * 4);
      this.m.thinInstanceSetBuffer('matrix', this.at, 16, false);
      this.m.thinInstanceSetBuffer('color', this.col, 4, false);
    }
    let n = 0;
    this.C.copyFrom(me);
    for (const g of this.groups) {
      if (Vector3.DistanceSquared(g.poles[0].v, me) > REACH ** 2) continue;
      const s = [this.state(g, 0), this.state(g, 1)];
      for (const p of g.poles) {
        if (n >= this.max) break;
        p.u ??= p.v.normalizeToNew();
        p.r ??= Vector3.Cross(p.u, p.f);
        const [h, c] = LAMP[s[must(p.side, 'the side of a light')]],
          u = p.u,
          r = p.r;
        this.at.set(
          [
            r.x,
            r.y,
            r.z,
            0,
            u.x,
            u.y,
            u.z,
            0,
            p.f.x,
            p.f.y,
            p.f.z,
            0,
            p.v.x - me.x + u.x * h + p.f.x * 0.16,
            p.v.y - me.y + u.y * h + p.f.y * 0.16,
            p.v.z - me.z + u.z * h + p.f.z * 0.16,
            1,
          ],
          n * 16,
        );
        this.col.set([...c, 1], n * 4);
        n++;
      }
    }
    const m = must(this.m, 'the signal lamps');
    m.setEnabled(n > 0);
    if (n) {
      this.m.thinInstanceBufferUpdated('matrix');
      this.m.thinInstanceBufferUpdated('color');
      this.m.thinInstanceCount = n;
    }
  }
  draw(focus: Vector3) {
    if (this.m?.isEnabled()) this.earth.pos.subtractToRef(focus, this.m.position).addInPlace(this.C);
  }
}
