// The real volcanoes of the Earth (Smithsonian list). Those that erupted lately smoke, spit and pour lava down their real slopes.
import {
  Mesh,
  MeshBuilder,
  type Scene,
  type ShaderMaterial,
  type StandardMaterial,
  Vector3,
  VertexData,
} from '#core/babylon.ts';
import { mat } from './models.ts';
import type { Planet } from './planet.ts';
import { shader } from './shaders.ts';

type VolcanoRow = [name: string, lon: number, lat: number, h: number, last: number, country: string];
export type Volcano = {
  name: string;
  lon: number;
  lat: number;
  h: number;
  last: number;
  country: string;
  dir: Vector3;
  active: boolean;
  /** The mouth of the crater, and its place from the middle of the Earth. */
  vent?: Vector3;
  C?: Vector3;
};
/** What the game does for them: load the ground, tell of one close by, shake. */
/** What a volcano needs of the Earth. */
type Ground = Pick<Planet, 'R' | 'pos'> & { ground(dir: Vector3): { r: number } };
type Hooks = { load(dir: Vector3): Promise<unknown>; near(v: Volcano): void; rumble(strength: number): void };
/** A rock thrown out: how long it has flown, its speed, place and size. */
type Bomb = { t: number; v: Vector3 | null; p: Vector3 | null; s?: number };

const dot = Vector3.Dot,
  dirOf = (lon: number, lat: number) => {
    const a = (lon * Math.PI) / 180,
      b = (lat * Math.PI) / 180;
    return new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a));
  };
const PUFFS = 110,
  BOMBS = 26,
  ACTIVE = 2020;
export class Volcanoes {
  scene: Scene;
  earth: Ground;
  on: Hooks;
  now: Volcano | null = null;
  told = new Set<Volcano>();
  frame = 0;
  t = 0;
  near: { v: Volcano; d: number } | null = null;
  list: Volcano[];
  smoke: Mesh;
  smokeBuf: Float32Array<ArrayBuffer>;
  bomb: Mesh;
  bombBuf: Float32Array<ArrayBuffer>;
  lavaMat: ShaderMaterial;
  lava?: Mesh | null;
  puffs: { a: number; x: number; z: number; s: number }[];
  bombs: Bomb[];
  rumble: number;
  /** Places the lava covers, and how wide it is there. */
  points: [Vector3, number][] = [];
  constructor(scene: Scene, earth: Ground, list: VolcanoRow[], on: Hooks) {
    this.scene = scene;
    this.earth = earth;
    this.on = on;
    this.list = list.map(([name, lon, lat, h, last, country]) => ({
      name,
      lon,
      lat,
      h,
      last,
      country,
      dir: dirOf(lon, lat),
      active: last >= ACTIVE && h > 0,
    }));
    const ico = (name: string, m: StandardMaterial) => {
      const q = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: 2 }, scene);
      q.material = m;
      q.isPickable = false;
      q.alwaysSelectAsActiveMesh = true;
      q.setEnabled(false);
      return q;
    };
    const grey = mat(scene, 'smoke', '#a39b94', { spec: 0, alpha: 0.42 });
    grey.disableDepthWrite = true;
    this.smoke = ico('smoke', grey);
    this.smokeBuf = new Float32Array(PUFFS * 16);
    this.smoke.thinInstanceSetBuffer('matrix', this.smokeBuf, 16, false);
    this.bomb = ico('bombs', mat(scene, 'bomb', '#000000', { emit: '#ff7a22' }));
    this.bombBuf = new Float32Array(BOMBS * 16);
    this.bomb.thinInstanceSetBuffer('matrix', this.bombBuf, 16, false);
    this.lavaMat = shader(scene, 'lava', [], [], { attributes: ['position', 'uv'] });
    this.puffs = Array.from({ length: PUFFS }, (_, i) => ({
      a: i / PUFFS,
      x: Math.random() - 0.5,
      z: Math.random() - 0.5,
      s: 0.7 + Math.random() * 0.7,
    }));
    this.bombs = Array.from({ length: BOMBS }, () => ({ t: 9, v: null, p: null }));
    this.rumble = 4;
  }
  _h(d: Vector3) {
    return this.earth.ground(d).r;
  }
  _clear() {
    this.lava?.dispose();
    this.lava = null;
    this.now = null;
    this.smoke.setEnabled(false);
    this.bomb.setEnabled(false);
  }

  /** Lava runs from the crater rim along the steepest way down the real ground. */
  async _light(v: Volcano) {
    this.now = v;
    await this.on.load(v.dir);
    if (this.now !== v || this.lava) return; // switched off and on while loading: another call draws it
    const R = this.earth.R,
      up = v.dir,
      e = new Vector3(-up.z, 0, up.x).normalize(),
      n = Vector3.Cross(up, e),
      off = (d: Vector3, x: number, y: number) =>
        d
          .add(e.scale(x / R))
          .add(n.scale(y / R))
          .normalize();
    let vent = up,
      top = this._h(up);
    for (let a = 0; a < 16; a++)
      for (const q of [120, 260, 420, 650]) {
        const d = off(up, Math.cos(a * 0.3927) * q, Math.sin(a * 0.3927) * q),
          h = this._h(d);
        if (h > top) {
          top = h;
          vent = d;
        }
      }
    v.vent = vent;
    const C = vent.scale(top);
    v.C = C;
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [],
      P: [Vector3, number][] = [],
      add = (d: Vector3, r: number, x: number, y: number) => {
        const p = d.scale(r).subtract(C);
        pos.push(p.x, p.y, p.z);
        uv.push(x, y);
        return pos.length / 3 - 1;
      };
    this.points = P;
    {
      const c = add(vent, top + 1.6, 0, 0);
      for (let i = 0; i <= 20; i++) {
        const d = off(vent, Math.cos((i * Math.PI) / 10) * 34, Math.sin((i * Math.PI) / 10) * 34),
          k = add(
            d,
            Math.max(this._h(d), top - 6) + 1.5,
            3 * Math.cos((i * Math.PI) / 10),
            3 * Math.sin((i * Math.PI) / 10),
          );
        if (i) idx.push(c, k - 1, k);
      }
      P.push([vent.scale(top), 32]);
    }
    for (let s = 0; s < 4; s++) {
      let d = off(vent, Math.cos(s * 1.65 + 0.4) * 30, Math.sin(s * 1.65 + 0.4) * 30),
        h = this._h(d),
        dx = Math.cos(s * 1.65 + 0.4),
        dy = Math.sin(s * 1.65 + 0.4),
        last = -1,
        len = 0;
      for (let i = 0; i < 110; i++) {
        let best: [Vector3, number, number] | null = null,
          low = 1e12;
        for (let a = -4; a <= 4; a++) {
          const t = Math.atan2(dy, dx) + a * 0.33,
            x = Math.cos(t),
            y = Math.sin(t),
            q = off(d, x * 26, y * 26),
            z = this._h(q) + Math.abs(a) * 0.25;
          if (z < low) {
            low = z;
            best = [q, x, y];
          }
        }
        if (!best || low > h + 3) break;
        const w = 5 + Math.min(16, i * 0.35) * (0.8 + 0.4 * Math.sin(i * 0.7 + s)),
          a = off(d, -dy * w, dx * w),
          b = off(d, dy * w, -dx * w),
          lift = 0.9 + i * 0.008,
          A = add(a, this._h(a) + lift, -w / 11, len / 11),
          M = add(d, h + lift + 0.5, 0, len / 11),
          B = add(b, this._h(b) + lift, w / 11, len / 11);
        if (last >= 0) idx.push(last, last + 1, A, last + 1, M, A, last + 1, last + 2, M, last + 2, B, M);
        last = A;
        P.push([d.scale(h), w]);
        len += 26;
        [d, dx, dy] = best;
        h = this._h(d);
        if (h <= R + 0.5) break;
      }
    }
    const m = new Mesh('lava', this.scene),
      q = new VertexData();
    q.positions = pos;
    q.uvs = uv;
    q.indices = idx;
    q.applyToMesh(m);
    this.lava = m; // kept, so that it is moved with the world and cleared
    m.material = this.lavaMat;
    m.isPickable = false;
    this.smoke.setEnabled(true);
    this.bomb.setEnabled(true);
  }

  update(dt: number, cam: Vector3, focus: Vector3, on: boolean) {
    const E = this.earth,
      rel = cam.subtract(E.pos),
      l = rel.length();
    this.t += dt;
    if (!on || l > E.R + 200000) {
      if (this.now) this._clear();
      this.near = null;
      return;
    }
    if (this.frame++ % 40 === 0) {
      const u = rel.scale(1 / l);
      let best: Volcano | null = null,
        lit: Volcano | null = null,
        bd = 60000,
        ld = 70000;
      for (const v of this.list) {
        const c = dot(u, v.dir);
        if (c < 0.9999) continue;
        const d = Math.acos(Math.min(1, c)) * E.R;
        if (d < bd) {
          bd = d;
          best = v;
        }
        if (v.active && d < ld) {
          ld = d;
          lit = v;
        }
      }
      this.near = best ? { v: best, d: bd } : null;
      if (lit !== this.now) {
        this._clear();
        if (lit) this._light(lit).catch(() => this._clear());
      }
      if (best && bd < 11000 && best.h > 0 && !this.told.has(best)) {
        this.told.add(best);
        this.on.near(best);
      }
    }
    const v = this.now;
    if (!v?.C || !v.vent || !this.lava) return;
    const C = v.C,
      at = C.add(E.pos).subtractInPlace(focus),
      up = v.vent,
      e = new Vector3(-up.z, 0, up.x).normalize(),
      n = Vector3.Cross(up, e);
    this.lava.position = at;
    this.smoke.position = at;
    this.bomb.position = at;
    // Ash rises, spreads and leans with the wind.
    this.puffs.forEach((p, i) => {
      p.a += dt / 75;
      if (p.a > 1) {
        p.a -= 1;
        p.x = Math.random() - 0.5;
        p.z = Math.random() - 0.5;
      }
      const a = p.a,
        y = 2300 * a ** 0.75,
        s = (14 + 300 * a) * p.s * Math.min(1, (1 - a) * 5, a * 30),
        x = p.x * (30 + 420 * a) + a * a * 1500,
        z = p.z * (30 + 420 * a),
        c = up.scale(y).add(e.scale(x)).add(n.scale(z));
      this.smokeBuf.set([s, 0, 0, 0, 0, s * 0.85, 0, 0, 0, 0, s, 0, c.x, c.y, c.z, 1], i * 16);
    });
    this.smoke.thinInstanceBufferUpdated('matrix');
    const burst = Math.sin(this.t * 0.9) + Math.sin(this.t * 0.37) > 0.6;
    this.bombs.forEach((b, i) => {
      b.t += dt;
      if (!b.v || (b.p && dot(b.p, up) < -120) || b.t > 14) {
        if (burst && Math.random() < dt * 5) {
          b.t = 0;
          b.p = Vector3.Zero();
          b.v = up
            .scale(38 + Math.random() * 42)
            .add(e.scale((Math.random() - 0.5) * 34))
            .add(n.scale((Math.random() - 0.5) * 34));
          b.s = 0.5 + Math.random() * 1.6;
        } else {
          b.v = null;
          this.bombBuf.fill(0, i * 16, i * 16 + 16);
          return;
        }
      }
      if (!b.p || b.s === undefined) return;
      b.v.addInPlace(up.scale(-9.81 * dt));
      b.p.addInPlace(b.v.scale(dt));
      this.bombBuf.set([b.s, 0, 0, 0, 0, b.s, 0, 0, 0, 0, b.s, 0, b.p.x, b.p.y, b.p.z, 1], i * 16);
    });
    this.bomb.thinInstanceBufferUpdated('matrix');
    const d = Vector3.Distance(cam, C.add(E.pos));
    this.rumble -= dt;
    if (this.rumble < 0) {
      this.rumble = 5 + Math.random() * 9;
      if (d < 9000) this.on.rumble(1 - d / 9000);
    }
  }
  /** Is this point (from the Earth's centre) touching lava? */
  hot(p: Vector3) {
    if (!this.now?.C || !this.lava) return false;
    return this.points.some(([q, w]) => Math.abs(p.x - q.x) < 40 && Vector3.DistanceSquared(p, q) < (w + 2) ** 2);
  }
}
