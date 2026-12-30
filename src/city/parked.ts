// Parked cars. Where cars may park is real (OpenStreetMap: parking along streets and the shapes of car parks). Which cars stand there is made up.

import { asker } from '#core/ask.ts';
import { type Mesh, type Scene, type StandardMaterial, Vector3 } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import type { Impostors } from '#world/impostor.ts';
import { fadeMaterial } from '#world/impostor.ts';
import { mat } from '#world/models.ts';
import { EXT, tileDir, Z } from '#world/tile.ts';
import type { City } from './city.ts';
import { addTo, along, must } from './geometry.ts';
import type { Rails } from './rails.ts';
import { SHARE } from './realCars.ts';
import type { Streets } from './streets.ts';
import { carPicture, cell, FLAT, KINDS, model, PAINT, type Traffic } from './traffic.ts';
import type { Earth, ParkPlace, ParkReply, ParkRequest } from './types.ts';

/** A place for a car with what has been found out about it. */
type Spot = ParkPlace & {
  col: number[];
  /** Drawn as the real sedan (realCars.ts) where that is there. */
  real: boolean;
  /** Is there room? Undefined while that is not known. */
  ok?: boolean;
  due: number;
  wet?: boolean;
  /** The ways forward, right and up, and the middle, once on the ground. */
  f?: Vector3;
  r?: Vector3;
  u?: Vector3;
  c?: Vector3;
  /** Distance from you in map units. */
  e: number;
};
type Placed = Spot & { f: Vector3; r: Vector3; u: Vector3; c: Vector3 };
type Square = { k: number; spots: Spot[]; done: boolean };
type Model = Mesh & { at: Float32Array; col: Float32Array; key?: string; flat?: Mesh };

const N = 2 ** Z,
  CELL = 128,
  KEY = 2e6,
  at = (x: number, y: number) => Math.floor(x / CELL) * KEY + Math.floor(y / CELL);

export class Parked {
  scene: Scene;
  earth: Earth;
  city: City;
  traffic: Traffic;
  rails: Rails;
  streets: Pick<Streets, 'kind'>;
  tiles = new Map<number, Square>();
  grid = new Map<number, Spot[]>();
  list: Placed[] = [];
  models: Model[] = [];
  C = new Vector3();
  t = 0;
  wait = 0;
  seen = -1;
  most = Q.lite ? 70 : Q.big ? 420 : 220;
  far = Q.lite ? 110 : Q.big ? 280 : 190;
  ask = asker<ParkRequest, ParkReply>(new Worker(new URL('./parkWorker.ts', import.meta.url), { type: 'module' }));
  paint?: StandardMaterial;
  near?: Spot[];
  fresh?: boolean;
  // set by the game
  pictures?: Impostors;
  /** Draws some of the cars itself while it is `on`. */
  real?: { on: boolean };
  private wasReal = false;
  constructor(scene: Scene, earth: Earth, city: City, traffic: Traffic, rails: Rails, streets: Pick<Streets, 'kind'>) {
    this.scene = scene;
    this.earth = earth;
    this.city = city;
    this.traffic = traffic;
    this.rails = rails;
    this.streets = streets;
  }
  async _load(x: number, y: number, k: number) {
    const T: Square = { k, spots: [], done: false };
    this.tiles.set(k, T);
    let text = await this.city.detail.saved(x, y, true);
    text ??= await this.city.detail.ask(x, y, true);
    if (this.tiles.get(k) !== T) return;
    if (text === null) {
      this.tiles.delete(k);
      return;
    }
    try {
      const { spots } = await this.ask({
        text,
        x,
        y,
        left: this.traffic.on.left({ d: () => tileDir(x, y, EXT / 2, EXT / 2) }),
      });
      if (this.tiles.get(k) !== T) return;
      T.spots = spots.map((s) => ({
        ...s,
        col: PAINT[(s.tone * PAINT.length) | 0],
        real: s.k === 0 && (s.tone * 97) % 1 < SHARE,
        ok: undefined,
        due: 0,
        e: 0,
      }));
    } catch (e) {
      if (import.meta.env.DEV) console.warn('Parked cars:', (e as Error).message);
    }
    T.done = true;
    for (const s of T.spots) {
      addTo(this.grid, at(s.x, s.y), s);
    }
  }
  _drop(T: Square) {
    this.tiles.delete(T.k);
    const gone = new Set(T.spots);
    if (gone.size)
      for (const [c, l] of this.grid) {
        const n = l.filter((s) => !gone.has(s));
        if (n.length === l.length) continue;
        if (n.length) this.grid.set(c, n);
        else this.grid.delete(c);
      }
  }
  /** Puts a car on the ground, or says that there is no room: a house, a road, a track, a tree or water is in the way. Undefined while the map around it is not loaded. */
  _check(s: Spot, unit: number) {
    const k = Math.floor(s.x / EXT) * N + Math.floor(s.y / EXT);
    if (this.city.tiles.get(k)?.level !== 2 || !this.traffic.tiles.has(k)) return undefined;
    const K = KINDS[s.k],
      a = K.len / 2 / unit,
      b = K.half / unit,
      P = (f: number, r: number): [number, number] => [
        s.x + s.dx * f * a - s.dy * r * b,
        s.y + s.dy * f * a + s.dx * r * b,
      ],
      ends = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].map(([f, r]) => {
        const d = new Vector3(...tileDir(0, 0, ...P(f, r))),
          g = this.earth.ground(d);
        if (g.liquid) s.wet = true;
        return d.scaleInPlace(g.r);
      });
    if (s.wet) return false;
    const [A, B, D, E] = ends,
      forward = A.subtract(B).normalize(),
      across = D.subtract(E),
      up = Vector3.Cross(forward, across).normalize(),
      right = Vector3.Cross(up, forward),
      middle = A.add(B).addInPlace(D).addInPlace(E).scaleInPlace(0.25);
    s.f = forward;
    s.u = up;
    s.r = right;
    s.c = middle;
    if (s.ok) return true;
    const d = middle.normalizeToNew(),
      R = middle.length();
    if (Vector3.Dot(forward, d) ** 2 > 0.08 || Vector3.Dot(right, d) ** 2 > 0.05 || this.city.deck(d, R + 40))
      return false;
    for (const p of [middle, ...ends]) if (this.city.inside(p.normalizeToNew(), R + 1)) return false;
    const pts = [
        [0, 0],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ].map(([f, r]) => P(f, r)),
      near = (ax: number, ay: number, bx: number, by: number, m: number) => {
        const dx = bx - ax,
          dy = by - ay;
        return pts.some(([x, y]) => {
          const t = along(ax, ay, dx, dy, x, y);
          return Math.hypot(ax + dx * t - x, ay + dy * t - y) * unit < m;
        });
      };
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++) {
        for (const { e } of this.traffic.grid.get(cell(s.x, s.y) + i * KEY + j) ?? []) {
          if (e.kind === 'tunnel') continue;
          const p = e.p;
          for (let q = 2; q < p.length; q += 2) if (near(p[q - 2], p[q - 1], p[q], p[q + 1], e.w / 2)) return false;
        }
        for (const q of this.rails.grid.get((Math.floor(s.x / 64) + i) * KEY + Math.floor(s.y / 64) + j) ?? [])
          if (near(q.a.x, q.a.y, q.b.x, q.b.y, 1.9)) return false;
      }
    if (s.lot && this.streets.kind(d) === 1) return false; // the lanes of a car park stay free
    for (const g of this.city.groves) {
      const x = middle.x - g.C.x,
        y = middle.y - g.C.y,
        z = middle.z - g.C.z;
      if ((x - g.mid.x) ** 2 + (y - g.mid.y) ** 2 + (z - g.mid.z) ** 2 > (g.rad + 6) ** 2) continue;
      const S = g.solids;
      for (let i = 0; i < S.length; i += 4) {
        const w = S[i + 3],
          px = S[i] - x,
          py = S[i + 1] - y,
          pz = S[i + 2] - z;
        if (w <= 0 || px * px + py * py + pz * pz > 36) continue;
        if (
          Math.abs(px * right.x + py * right.y + pz * right.z) < K.half + w &&
          Math.abs(px * forward.x + py * forward.y + pz * forward.z) < K.len / 2 + w
        )
          return false;
      }
    }
    return true;
  }
  clear() {
    if (this.list.length) {
      this.list = [];
      for (const M of this.models) {
        M.setEnabled(false);
        M.flat?.setEnabled(false);
      }
    }
  }
  /** `me` is the player, counted from the Earth's centre. `avoid` are big things that already stand there: [place, radius]. */
  update(dt: number, me: Vector3, alt: number, below: boolean, avoid: [Vector3, number][], frame: number) {
    this.t += dt;
    const p = this.traffic.tunnels._spot(me.normalizeToNew());
    if (!p || alt > 500 || below) {
      this.clear();
      return;
    }
    const [X, Y, unit] = p;
    if (frame % 30 === 13) {
      const fx = X / EXT,
        fy = Y / EXT,
        tx = Math.floor(fx),
        ty = Math.floor(fy);
      for (const T of [...this.tiles.values()])
        if (Math.max(Math.abs(Math.floor(T.k / N) - tx), Math.abs((T.k % N) - ty)) > 1) this._drop(T);
      if (this.city.detail.ready) {
        let best: { e: number; x: number; y: number; k: number } | null = null;
        for (let a = -1; a < 2; a++)
          for (let b = -1; b < 2; b++) {
            const x = tx + a,
              y = ty + b,
              k = x * N + y,
              e = Math.hypot(Math.max(0, x - fx, fx - x - 1), Math.max(0, y - fy, fy - y - 1));
            if (
              y >= 0 &&
              y < N &&
              x >= 0 &&
              x < N &&
              e < 0.13 &&
              !this.tiles.has(k) &&
              typeof this.city.tiles.get(k)?.extra === 'string' &&
              (!best || e < best.e)
            )
              best = { e, x, y, k };
          }
        if (best) this._load(best.x, best.y, best.k);
      } // the street details come first
    }
    if (!this.grid.size) return;
    if (this.models.length < 4) {
      if (!this.paint) {
        this.paint = mat(this.scene, 'parkedPaint', '#ffffff', { spec: 0.45, power: 70 });
        if (this.pictures) fadeMaterial(this.paint);
      }
      const [body, lamp] = model(this.scene, KINDS[this.models.length], this.paint, this.paint);
      lamp.dispose();
      const m: Model = Object.assign(body, {
        at: new Float32Array(this.most * 16),
        col: new Float32Array(this.most * 4),
      });
      m.name = 'parked';
      m.thinInstanceSetBuffer('matrix', m.at, 16, false);
      m.thinInstanceSetBuffer('color', m.col, 4, false);
      if (this.pictures) {
        m.key = carPicture(this.pictures, this.models.length, m);
        m.flat = this.pictures.layer(m.key, { matrices: m.at, tints: m.col, near: FLAT });
      }
      this.models.push(m);
      return;
    }
    if (this.seen !== this.city.version) {
      this.seen = this.city.version;
      for (const l of this.grid.values())
        for (const s of l) {
          s.ok = undefined;
          s.due = 0;
        }
    }
    this.wait -= dt;
    if (this.wait < 0) {
      // the nearest ones
      this.wait = 0.5;
      const R = this.far / unit,
        r = Math.ceil(R / CELL),
        cx = Math.floor(X / CELL),
        cy = Math.floor(Y / CELL),
        l: Spot[] = [];
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++)
          for (const s of this.grid.get((cx + i) * KEY + cy + j) ?? []) {
            s.e = Math.hypot(s.x - X, s.y - Y);
            if (s.e < R && s.ok !== false) l.push(s);
          }
      this.near = l.sort((a, b) => a.e - b.e).slice(0, (this.most * 1.3) | 0);
      this.fresh = true;
    }
    let left = 10;
    for (const s of this.near ?? []) {
      if (!left) break;
      if (s.ok === false || s.due > this.t) continue;
      left--;
      const had = s.c;
      s.ok = this._check(s, unit);
      s.due = this.t + (s.ok === undefined ? 1 : had ? 9 : 3);
    }
    if (this.real && this.real.on !== this.wasReal) {
      this.wasReal = this.real.on;
      this.fresh = true;
    }
    if (!this.fresh) return;
    this.fresh = false;
    this.C.copyFrom(me);
    this.list = [];
    const n = [0, 0, 0, 0];
    for (const s of this.near ?? []) {
      const { ok, c, f, r, u } = s;
      if (
        !ok ||
        !c ||
        !f ||
        !r ||
        !u ||
        this.list.length >= this.most ||
        avoid.some(([v, w]) => Vector3.DistanceSquared(v, c) < (w + 2) ** 2)
      )
        continue;
      this.list.push(Object.assign(s, { c, f, r, u }));
      if (s.real && this.real?.on) continue;
      const M = this.models[s.k],
        i = n[s.k]++;
      M.at.set([r.x, r.y, r.z, 0, u.x, u.y, u.z, 0, f.x, f.y, f.z, 0, c.x - me.x, c.y - me.y, c.z - me.z, 1], i * 16);
      M.col.set([...s.col, 1], i * 4);
    }
    for (const [k, M] of this.models.entries()) {
      if (M.flat) this.pictures?.commit(M.flat, n[k]);
      M.setEnabled(n[k] > 0);
      if (n[k]) {
        M.thinInstanceBufferUpdated('matrix');
        M.thinInstanceBufferUpdated('color');
        M.thinInstanceCount = n[k];
      }
    }
  }
  draw(focus: Vector3) {
    if (this.list.length)
      for (const M of this.models) {
        this.earth.pos.subtractToRef(focus, M.position).addInPlace(this.C);
        if (!M.flat) continue;
        M.flat.position.copyFrom(M.position);
        const pictures = must(this.pictures, 'the pictures'),
          ready = pictures.ready(must(M.key, 'the picture of a car'));
        M.impostorNear = ready ? FLAT : 0;
        if (ready && M.isEnabled() && !M.flat.isEnabled()) pictures.commit(M.flat, M.thinInstanceCount);
      }
  }
  get meshes() {
    return this.models.filter((M) => M.isEnabled());
  }
  /** The push that keeps something `w` metres wide out of the parked cars, or null. */
  push(p: Vector3, w: number) {
    for (const s of this.list) {
      if (Vector3.DistanceSquared(p, s.c) > 40) continue;
      const K = KINDS[s.k],
        v = p.subtract(s.c),
        x = Vector3.Dot(v, s.r),
        y = Vector3.Dot(v, s.u),
        z = Vector3.Dot(v, s.f),
        a = K.half + w - Math.abs(x),
        b = K.len / 2 + w - Math.abs(z);
      if (a > 0 && b > 0 && y > -1.5 && y < 1.6) return a < b ? s.r.scale(x < 0 ? -a : a) : s.f.scale(z < 0 ? -b : b);
    }
    return null;
  }
}
