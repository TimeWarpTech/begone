// Fish that think on the CPU: boids in a spatial hash, a few states, the current, and rock they cannot enter. Pure module.
import { current, deflect } from './field.ts';
import { random } from './flora.ts';
import { normalAt } from './reef.ts';
import type { Field, Fish, FishState, Random, Reef, Species, Vec3 } from './types.ts';

// size m, speeds m/s, home: metres above the sand it likes, school: how much it keeps with its own kind
export const SPECIES: Species[] = [
  {
    name: 'chromis',
    share: 0.55,
    size: 0.13,
    cruise: 0.45,
    burst: 1.8,
    home: 3.6,
    school: 1,
    wide: 0.13,
    deep: 0.46,
  },
  {
    name: 'snapper',
    share: 0.27,
    size: 0.3,
    cruise: 0.55,
    burst: 2.4,
    home: 2.2,
    school: 0.8,
    wide: 0.15,
    deep: 0.36,
  },
  {
    name: 'surgeon',
    share: 0.14,
    size: 0.24,
    cruise: 0.35,
    burst: 1.6,
    home: 0.9,
    school: 0.15,
    wide: 0.1,
    deep: 0.55,
  },
  {
    name: 'grouper',
    share: 0.04,
    size: 0.85,
    cruise: 0.45,
    burst: 3,
    home: 1.5,
    school: 0,
    wide: 0.19,
    deep: 0.33,
    predator: true,
  },
];
type SchoolOptions = { count?: number; seed?: number; centre?: Vec3; radius?: number; level?: number };
/** What a fish with nothing else to do turns to, by chance. */
const IDLE: FishState[] = ['explore', 'explore', 'feed', 'feed', 'regroup', 'territory'];

export class School {
  declare reef: Reef;
  declare field: Field;
  declare rnd: Random;
  declare hash: Map<number, Fish[]>;
  declare centre: Vec3;
  declare radius: number;
  declare time: number;
  /** Height of the water, m. */
  level = 0;
  declare fish: Fish[];
  constructor(
    reef: Reef,
    field: Field,
    { count = 160, seed = 1, centre = [0, -6, 0], radius = 14, level = 0 }: SchoolOptions = {},
  ) {
    Object.assign(this, {
      reef,
      field,
      rnd: random(seed + 17),
      hash: new Map(),
      centre: [...centre],
      radius,
      time: 0,
      level,
    });
    const r = this.rnd;
    this.fish = [];
    SPECIES.forEach((sp, k) => {
      const n = Math.max(1, Math.round(count * sp.share));
      let home: Vec3 | null = null;
      for (let i = 0; i < n; i++) {
        if (i % 45 === 0 || !home) home = this.place(sp);
        const p = this.free([home[0] + r() * 3 - 1.5, home[1] + r() - 0.5, home[2] + r() * 3 - 1.5]),
          a = r() * 6.283;
        this.fish.push({
          sp,
          k,
          home,
          p,
          v: [Math.cos(a) * sp.cruise, 0, Math.sin(a) * sp.cruise],
          size: sp.size * (0.75 + 0.5 * r()),
          state: 'explore',
          timer: r() * 8,
          phase: r() * 6.283,
          effort: 0.5,
          turn: 0,
          roll: 0,
          energy: 0.5 + 0.5 * r(),
        });
      }
    });
  }
  /** Lifts a place out of the rock and keeps it under water. */
  free(p: Vec3): Vec3 {
    for (let i = 0; i < 40 && this.reef.sdf(p[0], p[1], p[2]) < 0.6; i++) p[1] += 0.4;
    p[1] = Math.min(p[1], this.level - 0.8);
    return p;
  }
  place(sp: Species): Vec3 {
    const r = this.rnd,
      a = r() * 6.283,
      d = Math.sqrt(r()) * this.radius,
      x = this.centre[0] + Math.cos(a) * d,
      z = this.centre[2] + Math.sin(a) * d;
    return this.free([x, this.reef.sandY(x, z) + sp.home, z]);
  }
  /** Fish that were left more than `far` metres behind turn up again at the edge of sight, those of a kind together. */
  follow(far: number): void {
    const [x, , z] = this.centre,
      homes = new Map<number, Vec3>();
    for (const f of this.fish) {
      if (Math.hypot(f.p[0] - x, f.p[2] - z) < far) continue;
      let home = homes.get(f.k);
      if (!home) {
        const a = this.rnd() * 6.283,
          hx = x + Math.cos(a) * far * 0.8,
          hz = z + Math.sin(a) * far * 0.8;
        home = this.free([hx, this.reef.sandY(hx, hz) + f.sp.home, hz]);
        homes.set(f.k, home);
      }
      f.home = home;
      f.p = this.free([home[0] + this.rnd() * 4 - 2, home[1] + this.rnd() - 0.5, home[2] + this.rnd() * 4 - 2]);
    }
  }
  near(p: Vec3, out: Fish[]): Fish[] {
    out.length = 0;
    const x = Math.floor(p[0] / 1.5),
      y = Math.floor(p[1] / 1.5),
      z = Math.floor(p[2] / 1.5);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const l = this.hash.get(((x + a) * 73856093) ^ ((y + b) * 19349663) ^ ((z + c) * 83492791));
          if (l) for (let i = 0; i < l.length && out.length < 24; i++) out.push(l[i]);
        }
    return out;
  }
  /** threat: a diver or a craft [x, y, z] that fish keep away from. */
  step(dt: number, t: number, threat?: Vec3 | null): void {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 1 / 20);
    this.time = t;
    const { reef, hash } = this,
      r = this.rnd,
      list: Fish[] = [],
      flow: Vec3 = [0, 0, 0];
    hash.clear();
    for (const f of this.fish) {
      const key =
        (Math.floor(f.p[0] / 1.5) * 73856093) ^
        (Math.floor(f.p[1] / 1.5) * 19349663) ^
        (Math.floor(f.p[2] / 1.5) * 83492791);
      let l = hash.get(key);
      if (!l) {
        l = [];
        hash.set(key, l);
      }
      l.push(f);
    }
    const hunters = this.fish.filter((f) => f.sp.predator);
    for (const f of this.fish) {
      const { sp, p, v } = f,
        want: Vec3 = [0, 0, 0],
        add = (x: number, y: number, z: number, w: number) => {
          want[0] += x * w;
          want[1] += y * w;
          want[2] += z * w;
        };
      // ---- what to do
      f.timer -= dt;
      f.energy = Math.min(
        1,
        Math.max(
          0,
          f.energy - dt * 0.01 * f.effort + (f.state === 'rest' ? dt * 0.05 : f.state === 'feed' ? dt * 0.03 : 0),
        ),
      );
      let danger: Vec3 | null = null,
        dd = 3.2;
      if (!sp.predator)
        for (const h of hunters) {
          const d = Math.hypot(h.p[0] - p[0], h.p[1] - p[1], h.p[2] - p[2]);
          if (d < dd && h.state === 'chase') {
            dd = d;
            danger = h.p;
          }
        }
      if (threat) {
        const d = Math.hypot(threat[0] - p[0], threat[1] - p[1], threat[2] - p[2]);
        if (d < Math.min(dd, 2.2)) {
          dd = d;
          danger = threat;
        }
      }
      if (danger) {
        f.state = 'flee';
        f.timer = 1.5 + r();
        f.from = [...danger];
      } else if (f.timer <= 0) {
        f.timer = 3 + r() * 7;
        f.state =
          f.state === 'flee'
            ? r() < 0.5
              ? 'shelter'
              : 'regroup'
            : sp.predator
              ? f.energy < 0.6 && r() < 0.5
                ? 'chase'
                : r() < 0.5
                  ? 'rest'
                  : 'territory'
              : f.energy < 0.25
                ? 'rest'
                : IDLE[(r() * 6) | 0];
        if (f.state === 'chase') f.timer = 4;
        if (f.state === 'explore') f.home = this.place(sp);
      }
      // ---- the others
      let n = 0;
      const c: Vec3 = [0, 0, 0],
        al: Vec3 = [0, 0, 0];
      for (const o of this.near(p, list)) {
        if (o === f) continue;
        const dx = o.p[0] - p[0],
          dy = o.p[1] - p[1],
          dz = o.p[2] - p[2],
          d = Math.hypot(dx, dy, dz) || 1e-3;
        const gap = (f.size + o.size) * 0.9;
        if (d < gap) add(-dx / d, -dy / d, -dz / d, (1 - d / gap) * 2.5);
        if (o.k === f.k && d < 2.2) {
          n++;
          c[0] += dx;
          c[1] += dy;
          c[2] += dz;
          al[0] += o.v[0];
          al[1] += o.v[1];
          al[2] += o.v[2];
        }
      }
      const herd = sp.school * (f.state === 'regroup' || f.state === 'flee' ? 1.8 : f.state === 'feed' ? 0.4 : 1);
      if (n) {
        add(c[0] / n, c[1] / n, c[2] / n, 0.45 * herd);
        add(al[0] / n - v[0], al[1] / n - v[1], al[2] / n - v[2], 0.9 * herd);
      }
      const home: Vec3 =
          f.state === 'shelter' ? [f.home[0], reef.sandY(f.home[0], f.home[2]) + 0.6, f.home[2]] : f.home,
        hx = home[0] - p[0],
        hy = home[1] - p[1],
        hz = home[2] - p[2],
        hd = Math.hypot(hx, hy, hz) || 1;
      add(
        hx / hd,
        hy / hd,
        hz / hd,
        f.state === 'shelter' ? 1.1 : Math.min(1, hd / 6) * (f.state === 'territory' ? 1 : 0.45),
      );
      add(0, reef.sandY(p[0], p[2]) + (f.state === 'feed' ? 0.5 : sp.home) - p[1], 0, 0.35);
      add(r() - 0.5, (r() - 0.5) * 0.3, r() - 0.5, 0.5);
      if (f.state === 'flee' && f.from) {
        const x = p[0] - f.from[0],
          y = p[1] - f.from[1],
          z = p[2] - f.from[2],
          l = Math.hypot(x, y, z) || 1;
        add(x / l, (y / l) * 0.4, z / l, 3.5);
      }
      if (f.state === 'chase') {
        let best: Fish | null = null,
          bd = 7;
        for (const o of this.fish)
          if (!o.sp.predator) {
            const d = Math.hypot(o.p[0] - p[0], o.p[1] - p[1], o.p[2] - p[2]);
            if (d < bd) {
              bd = d;
              best = o;
            }
          }
        if (best) add((best.p[0] - p[0]) / bd, (best.p[1] - p[1]) / bd, (best.p[2] - p[2]) / bd, 2);
      }
      // ---- rock ahead: steer off before touching it
      const speed = Math.hypot(...v) || 0.01,
        reach = 0.6 + speed * 0.9,
        ax = p[0] + (v[0] / speed) * reach,
        ay = p[1] + (v[1] / speed) * reach,
        az = p[2] + (v[2] / speed) * reach;
      const clear = Math.min(reef.sdf(p[0], p[1], p[2]), reef.sdf(ax, ay, az));
      if (clear < 0.8) {
        const q = normalAt(reef, ax, ay, az);
        add(q[0], q[1] + 0.3, q[2], (0.8 - clear) * 5);
      }
      const over = p[1] - this.level + 1.2;
      if (over > 0) add(0, -1, 0, over * 4);
      // ---- swim: turn and speed are limited, effort shows in the tail
      const pace =
        f.state === 'flee' || f.state === 'chase'
          ? sp.burst
          : f.state === 'rest'
            ? sp.cruise * 0.12
            : f.state === 'feed'
              ? sp.cruise * 0.5
              : sp.cruise;
      const wl = Math.hypot(...want) || 1,
        agile = f.state === 'flee' ? 5 : 1.8,
        k = 1 - Math.exp(-agile * dt),
        before = Math.atan2(v[2], v[0]);
      for (let i = 0; i < 3; i++) v[i] += ((want[i] / wl) * pace - v[i]) * k * Math.min(1, wl);
      v[1] = Math.max(-pace * 0.5, Math.min(pace * 0.5, v[1]));
      let turn = Math.atan2(v[2], v[0]) - before;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
      f.turn += (turn - f.turn) * Math.min(1, dt * 6);
      f.roll += (Math.max(-0.6, Math.min(0.6, -f.turn * speed * 0.35)) - f.roll) * Math.min(1, dt * 4);
      // the water carries it; it makes up for most of that
      current(this.field, p[0], p[1], p[2], t, flow);
      deflect(reef.sdf, p[0], p[1], p[2], flow);
      const gliding = f.state !== 'flee' && Math.sin(t * 1.7 + f.phase * 0.01 + f.size * 40) > 0.75;
      const effort = gliding ? 0.15 : Math.min(1.6, speed / sp.cruise);
      f.effort += (effort - f.effort) * Math.min(1, dt * 3);
      f.phase += dt * 6.283 * (0.6 + ((0.9 * speed) / f.size) * 0.6) * (0.35 + 0.65 * f.effort);
      const next: Vec3 = [
        p[0] + (v[0] + flow[0] * 0.25) * dt,
        Math.min(this.level - 0.5, p[1] + (v[1] + flow[1] * 0.25) * dt),
        p[2] + (v[2] + flow[2] * 0.25) * dt,
      ];
      // never through a wall: a step into rock is undone along the surface's normal, or not taken
      const margin = f.size * 0.35;
      if (reef.sdf(next[0], next[1], next[2]) < margin) {
        const q = normalAt(reef, next[0], next[1], next[2]),
          into = Math.min(0, v[0] * q[0] + v[1] * q[1] + v[2] * q[2]);
        for (let i = 0; i < 3; i++) {
          v[i] -= q[i] * into * 1.6;
          next[i] = p[i] + q[i] * dt * 0.5;
        }
        if (reef.sdf(next[0], next[1], next[2]) < Math.min(margin, reef.sdf(p[0], p[1], p[2]))) continue;
      }
      p[0] = next[0];
      p[1] = next[1];
      p[2] = next[2];
    }
  }
}
