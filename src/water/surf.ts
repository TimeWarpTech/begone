// The surf zone: shallow water for swash and backwash, foam that stays on the water, and wet sand.
// Pure module: no Babylon, no DOM, runs in Node. Metres and seconds; x, z on the tangent plane, y up, 0 = mean sea level.
//
// Flow: depth h in the middle of a cell, speed on its faces (u: face towards +x, v: face towards +z). Depth is carried
// upwind in flux form (volume is kept exactly) with a limit so that no cell gives more than it has (Kleefman et al. 2005;
// Stelling & Duinmeijer 2003). Friction on the bed: Manning, taken implicitly, so a thin sheet slows and never blows up.
// Offshore the flow is pulled towards the waves of oceanWaves (a generating and absorbing layer); near the shore it is free.
// Foam: two amounts per cell of a finer grid, white water and the lace it leaves, carried by MacCormack advection
// (Selle et al. 2008), gathered where the water runs together.

import type { Constants, RawTexture, Scene, ShaderMaterial, Texture } from '#core/babylon.ts';
import { clamp, smooth } from '#core/math.ts';
import type { Array4Sink, Bathymetry } from '#underwater/types.ts';
import type { Impact, SurfArrays, SurfOptions, SurfSource, SurfTextures, Wave } from './types.ts';

/** A coarse lattice of the sea outside, asked a part at a time. */
type Lattice = {
  k: number;
  y: Float32Array;
  dx: Float32Array;
  dz: Float32Array;
  at: Float64Array;
  x: number;
  z: number;
  turn: number;
};
type Field = Float64Array;

const G = 9.81,
  DRY = 0.002,
  CAP = 4,
  VMAX = 8,
  FLOW_DT = 1 / 30,
  FOAM_DT = 1 / 15;

/** Bilinear read of the contract's bathymetry: data[j * size + i] is the depth at (x0 + i*cell, z0 + j*cell). */
export function depthOf(b: Bathymetry, x: number, z: number) {
  const fx = clamp((x - b.x0) / b.cell, 0, b.size - 1.001),
    fz = clamp((z - b.z0) / b.cell, 0, b.size - 1.001);
  const i = fx | 0,
    j = fz | 0,
    a = fx - i,
    c = fz - j,
    k = j * b.size + i,
    d = b.data;
  return (d[k] * (1 - a) + d[k + 1] * a) * (1 - c) + (d[k + b.size] * (1 - a) + d[k + b.size + 1] * a) * c;
}
// Bilinear read of a square field of side n, in cell units with 0 at the middle of the first cell.
function read(f: Field, n: number, x: number, z: number) {
  x = clamp(x, 0, n - 1.001);
  z = clamp(z, 0, n - 1.001);
  const i = x | 0,
    j = z | 0,
    a = x - i,
    b = z - j,
    k = j * n + i,
    p = f[k] + (f[k + 1] - f[k]) * a,
    q = f[k + n] + (f[k + n + 1] - f[k + n]) * a;
  return p + (q - p) * b;
}
function shiftField(f: Field, n: number, di: number, dj: number, fill: (c: number) => number) {
  const old = f.slice();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = i + di,
        b = j + dj,
        c = j * n + i;
      f[c] = a >= 0 && a < n && b >= 0 && b < n ? old[b * n + a] : fill(c);
    }
}

// The speed on the face between cells c and d = c + step, one time step on: momentum carried with the flux (so bores travel
// and climb as they should, Stelling & Duinmeijer 2003), the slope of the surface, then the friction of the bed.
// w: this speed, o: the other one; flux / other: the same for h * speed. side: place along the face's direction.
// across, stride: to the neighbours the other way (across = 0 on the first row).
function faceSpeed(
  h: Field,
  bed: Field,
  c: number,
  d: number,
  w: Field,
  o: Field,
  flux: Field,
  other: Field,
  step: number,
  side: number,
  last: number,
  across: number,
  stride: number,
  N: number,
  r: number,
  fric: number,
  top: number,
) {
  const hc = h[c],
    hd = h[d],
    wc = hc > DRY,
    wd = hd > DRY;
  if (!wc && !wd) return 0;
  const ec = hc + bed[c],
    ed = hd + bed[d];
  let q = w[c];
  // Into dry ground higher than the water: only as high as its own speed can lift it.
  if (!wd && ec + (q > 0 ? (q * q) / (2 * G) : 0) <= bed[d]) return 0;
  if (!wc && ed + (q < 0 ? (q * q) / (2 * G) : 0) <= bed[c]) return 0;
  const cross = 0.25 * (o[c] + o[d] + (across ? o[c - across] + o[d - across] : 0));
  let mean = (hc + hd) / 2;
  if (mean < DRY * 5) mean = DRY * 5;
  const here = flux[c],
    qc = (here + (side > 0 ? flux[c - step] : 0)) / 2,
    qd = (here + (side < last ? flux[c + step] : 0)) / 2;
  let adv = 0;
  if (qc > 0 && side > 0) {
    const k = (qc * r) / mean;
    adv += Math.min(k, 0.5) * (q - w[c - step]);
  }
  if (qd < 0 && side < last) {
    const k = (-qd * r) / mean;
    adv += Math.min(k, 0.5) * (q - w[c + step]);
  }
  if (across) {
    const below = (other[c - across] + other[d - across]) / 2;
    if (below > 0) {
      const k = (below * r) / mean;
      adv += Math.min(k, 0.25) * (q - w[c - stride]);
    }
  }
  if (c + stride < N) {
    const above = (other[c] + other[d]) / 2;
    if (above < 0) {
      const k = (-above * r) / mean;
      adv += Math.min(k, 0.25) * (q - w[c + stride]);
    }
  }
  q -= adv + r * G * (ed - ec);
  let deep = q > 0 ? hc : hd;
  if (deep < DRY * 2) deep = DRY * 2;
  q /= 1 + (fric * Math.sqrt(q * q + cross * cross)) / (deep * Math.cbrt(deep));
  return clamp(q, -top, top);
}
// h * speed through every face, carried from the side the water comes from.
function carry(h: Field, u: Field, v: Field, fx: Field, fz: Field, n: number) {
  for (let c = 0; c < n * n; c++) {
    const a = u[c],
      b = v[c];
    fx[c] = a > 0 ? a * h[c] : a < 0 ? a * h[c + 1] : 0;
    fz[c] = b > 0 ? b * h[c] : b < 0 ? b * h[c + n] : 0;
  }
}

export class Surf {
  declare n: number;
  declare cell: number;
  declare x0: number;
  declare z0: number;
  declare scale: number;
  declare m: number;
  declare fine: number;
  declare manning: number;
  declare soak: number;
  declare life: number[];
  declare forcing: number[];
  declare impactEnergy: number;
  declare quiet: number;
  declare level: number;
  declare soaked: number;
  declare bathy: Bathymetry | null;
  declare flowClock: number;
  declare foamClock: number;
  declare turn: number;
  declare version: number;
  // flow cells
  declare h: Field;
  declare u: Field;
  declare v: Field;
  declare uc: Field;
  declare vc: Field;
  declare fx: Field;
  declare fz: Field;
  declare give: Field;
  declare un: Field;
  declare vn: Field;
  declare conv: Field;
  declare struck: Field;
  declare bed: Field;
  declare pull: Float32Array;
  // foam cells
  declare fresh: Field;
  declare old: Field;
  declare wet: Field;
  declare tmpA: Field;
  declare tmpB: Field;
  declare outA: Field;
  declare outB: Field;
  declare back: Field;
  declare busy: Uint8Array;
  declare near: Uint8Array;
  declare packed: SurfArrays;
  declare lattice: Lattice | undefined;
  /**
   * n cells of `cell` metres a side; (x0, z0): the corner of the window. foamScale: foam cells per flow cell and side.
   * manning: roughness of the bed. soak: m/s of the thin film that sand takes. life: seconds [white water, lace].
   * force: still depth at which the waves start to steer the flow, and at which they rule it. impactEnergy: joules of a full-strength impact (breaker.js).
   */
  constructor({
    n = 128,
    cell = 0.75,
    x0 = (-n * cell) / 2,
    z0 = (-n * cell) / 2,
    foamScale = 2,
    manning = 0.022,
    soak = 0.0015,
    life = [3, 12],
    force = [1.1, 2.4],
    impactEnergy = 4000,
    quiet = 12,
  }: SurfOptions = {}) {
    const m = n * foamScale,
      N = n * n,
      M = m * m;
    Object.assign(this, {
      n,
      cell,
      x0,
      z0,
      scale: foamScale,
      m,
      fine: cell / foamScale,
      manning,
      soak,
      life,
      forcing: force,
      impactEnergy,
      quiet,
      level: 0,
      soaked: 0,
      bathy: null,
      flowClock: 0,
      foamClock: 0,
      turn: 0,
      version: 0,
    });
    for (const k of ['h', 'u', 'v', 'uc', 'vc', 'fx', 'fz', 'give', 'un', 'vn', 'conv'] as const)
      this[k] = new Float64Array(N);
    this.struck = new Float64Array(N);
    this.bed = new Float64Array(N);
    this.pull = new Float32Array(N);
    for (const k of ['fresh', 'old', 'wet', 'tmpA', 'tmpB', 'outA', 'outB'] as const) this[k] = new Float64Array(M);
    this.back = new Float64Array(M * 2);
    this.busy = new Uint8Array(N);
    this.near = new Uint8Array(N);
    this.packed = { state: new Float32Array(N * 4), foam: new Uint8Array(M * 4) };
  }

  // ---------- ground and window ----------
  /** `level`: height of the still sea (tide). The first call fills the sea; later calls keep the water surface where it was. */
  setBathymetry(bathy: Bathymetry, level = 0) {
    const first = !this.bathy,
      { n, h, bed, pull } = this,
      eta = first ? null : h.map((v, c) => (v > DRY ? v + bed[c] : -Infinity));
    const surfaceAt = (c: number) => (eta === null || pull[c] >= 1 ? level : eta[c]);
    this.bathy = bathy;
    this.level = level;
    this.ground();
    for (let c = 0; c < n * n; c++) h[c] = Math.max(0, surfaceAt(c) - bed[c]);
    if (first) this.soakSand();
    this.version++;
  }
  /** The bed, which setBathymetry has given by now. */
  sea(): Bathymetry {
    if (!this.bathy) throw new Error('The surf has no bathymetry');
    return this.bathy;
  }
  ground() {
    const { n, cell, x0, z0, bed, pull, level } = this,
      [d0, d1] = this.forcing;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const c = j * n + i,
          d = depthOf(this.sea(), x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell) + level;
        // Deeper than CAP the waves rule anyway; a shallower bed there allows a longer time step.
        bed[c] = level - Math.min(d, CAP);
        const rim = Math.min(i, j, n - 1 - i, n - 1 - j);
        pull[c] = Math.max(smooth(d0, d1, d), rim < 6 && d > 0.3 ? (1 - rim / 6) * smooth(0.3, 1, d) : 0);
      }
  }
  /** Ground the sea covers at rest starts wet. */
  soakSand() {
    const { m, fine, x0, z0, wet } = this,
      bathy = this.sea();
    for (let j = 0; j < m; j++)
      for (let i = 0; i < m; i++)
        wet[j * m + i] = depthOf(bathy, x0 + (i + 0.5) * fine, z0 + (j + 0.5) * fine) + this.level > 0 ? 1 : 0;
  }
  /** Keep (x, z), usually the camera, near the middle. Moves by whole flow cells, so nothing is blurred. True when it moved. */
  follow(x: number, z: number, slack = 8) {
    const half = (this.n * this.cell) / 2,
      di = Math.round((x - this.x0 - half) / this.cell),
      dj = Math.round((z - this.z0 - half) / this.cell);
    if (Math.max(Math.abs(di), Math.abs(dj)) < slack) return false;
    const { n, m, scale, level } = this;
    this.x0 += di * this.cell;
    this.z0 += dj * this.cell;
    if (this.bathy) this.ground();
    shiftField(this.h, n, di, dj, (c) => Math.max(0, level - this.bed[c]));
    for (const f of [this.u, this.v, this.uc, this.vc, this.conv, this.struck]) shiftField(f, n, di, dj, () => 0);
    for (const f of [this.fresh, this.old]) shiftField(f, m, di * scale, dj * scale, () => 0);
    shiftField(this.wet, m, di * scale, dj * scale, (c) =>
      this.bathy &&
      depthOf(this.bathy, this.x0 + ((c % m) + 0.5) * this.fine, this.z0 + (Math.floor(c / m) + 0.5) * this.fine) +
        level >
        0
        ? 1
        : 0,
    );
    this.version++;
    return true;
  }

  // ---------- flow ----------
  volume() {
    return this.h.reduce((s, v) => s + v, 0) * this.cell * this.cell;
  }
  /** One step of the free flow (a closed box). Splits itself if dt is too long for the waves present. */
  step(dt: number) {
    let fast = 0.5;
    for (let c = 0; c < this.h.length; c++)
      if (this.h[c] > DRY) {
        const s = Math.sqrt(G * this.h[c]) + Math.max(Math.abs(this.u[c]), Math.abs(this.v[c]));
        if (s > fast) fast = s;
      }
    const parts = Math.min(8, Math.max(1, Math.ceil(dt / ((0.45 * this.cell) / fast))));
    for (let i = 0; i < parts; i++) this.flow(dt / parts);
  }
  flow(dt: number) {
    const { n, cell, h, bed, u, v, un, vn, fx, fz, give } = this,
      r = dt / cell,
      fric = dt * G * this.manning ** 2,
      top = Math.min(VMAX, (0.45 * cell) / dt),
      N = n * n;
    carry(h, u, v, fx, fz, n);
    for (let j = 0; j < n; j++)
      for (let i = 0, c = j * n; i < n; i++, c++) {
        un[c] =
          i < n - 1 ? faceSpeed(h, bed, c, c + 1, u, v, fx, fz, 1, i, n - 2, j > 0 ? n : 0, n, N, r, fric, top) : 0;
        vn[c] =
          j < n - 1 ? faceSpeed(h, bed, c, c + n, v, u, fz, fx, n, j, n - 2, i > 0 ? 1 : 0, 1, N, r, fric, top) : 0;
      }
    u.set(un);
    v.set(vn);
    // Water through the faces, carried from the side it comes from.
    carry(h, u, v, fx, fz, n);
    for (let j = 0; j < n; j++)
      for (let i = 0, c = j * n; i < n; i++, c++) {
        const out =
          Math.max(0, fx[c]) +
          Math.max(0, fz[c]) +
          (i ? Math.max(0, -fx[c - 1]) : 0) +
          (j ? Math.max(0, -fz[c - n]) : 0);
        give[c] = out * r > h[c] ? h[c] / (out * r) : 1;
      }
    for (let c = 0; c < n * n; c++) {
      if (fx[c]) fx[c] *= give[fx[c] > 0 ? c : c + 1];
      if (fz[c]) fz[c] *= give[fz[c] > 0 ? c : c + n];
    }
    for (let j = 0; j < n; j++)
      for (let i = 0, c = j * n; i < n; i++, c++) {
        let d = h[c] - r * (fx[c] - (i ? fx[c - 1] : 0) + fz[c] - (j ? fz[c - n] : 0));
        if (d < 0) d = 0; // rounding only: the limit above keeps it positive
        // Sand takes the thin film left above the still sea.
        if (d > 0 && d < 0.012 && bed[c] > this.level) {
          const t = Math.min(d, this.soak * dt);
          d -= t;
          this.soaked += t * cell * cell;
        }
        h[c] = d;
      }
  }

  // ---------- the sea outside ----------
  /** Pull the offshore cells towards the waves. `wave(x, z, t)`: as oceanWaves.sample with sea and bathymetry bound. */
  drive(dt: number, t: number, wave: Wave) {
    // The sea is asked on a coarse lattice (waves are long there), a third of it each step: sample() is not cheap.
    const { n, cell, x0, z0, h, bed, u, v, pull, level } = this,
      S = 6,
      k = Math.ceil((n - 1) / S) + 1;
    if (this.lattice?.k !== k)
      this.lattice = {
        k,
        y: new Float32Array(k * k),
        dx: new Float32Array(k * k),
        dz: new Float32Array(k * k),
        at: new Float64Array(k * k).fill(-1e9),
        x: 0,
        z: 0,
        turn: 0,
      };
    const lat = this.lattice;
    const turn = lat.turn++;
    if (lat.x !== x0 || lat.z !== z0) {
      lat.at.fill(-1e9);
      lat.x = x0;
      lat.z = z0;
    }
    const need = (a: number, b: number) => {
      const l = b * k + a;
      if (Math.abs(t - lat.at[l]) < 0.2 && ((a + 2 * b + turn) % 3 || lat.at[l] === t)) return l;
      const s = wave(x0 + (a * S + 0.5) * cell, z0 + (b * S + 0.5) * cell, t);
      lat.at[l] = t;
      lat.y[l] = s.y || 0;
      lat.dx[l] = s.dirx || 0;
      lat.dz[l] = s.dirz || 0;
      return l;
    };
    for (let j = 0; j < n; j++)
      for (let i = 0, c = j * n; i < n; i++, c++) {
        const p = pull[c];
        if (p <= 0) continue;
        const a = (i / S) | 0,
          b = (j / S) | 0,
          fa = i / S - a,
          fb = j / S - b,
          l00 = need(a, b),
          l10 = need(a + 1, b),
          l01 = need(a, b + 1),
          l11 = need(a + 1, b + 1);
        const mix = (f: Float32Array) =>
          (f[l00] * (1 - fa) + f[l10] * fa) * (1 - fb) + (f[l01] * (1 - fa) + f[l11] * fa) * fb;
        const y = mix(lat.y),
          want = Math.max(0, level + y - bed[c]),
          q = Math.min(1, 6 * p * dt);
        // A long wave that travels carries water at eta * sqrt(g / h) in its direction.
        const speed = y * Math.sqrt(G / Math.max(0.5, level - bed[c]));
        h[c] += (want - h[c]) * q;
        if (i < n - 1) u[c] += (speed * mix(lat.dx) - u[c]) * q;
        if (j < n - 1) v[c] += (speed * mix(lat.dz) - v[c]) * q;
      }
  }
  /** Foam born where the waves of the sea break (their `breaking`), on a loose grid that moves every time. */
  seed(dt: number, t: number, wave: Wave) {
    const { n, cell, x0, z0, bed, level } = this,
      S = 6,
      k = this.turn++,
      ox = (k * 0.618034) % 1,
      oz = (k * 0.414214) % 1,
      count = Math.floor(n / S);
    // Half of the points each time.
    for (let j = 0; j < count; j++)
      for (let i = (j + k) & 1; i < count; i += 2) {
        const c = (((j + oz) * S) | 0) * n + (((i + ox) * S) | 0);
        if (bed[c] > level - 0.1) continue; // land and the last centimetres: the flow makes its own
        if (this.struck[c] > t) continue; // a lip has been landing here: its foam comes from impact(), not twice
        const x = x0 + (i + ox) * S * cell,
          z = z0 + (j + oz) * S * cell,
          s = wave(x, z, t);
        if (s.breaking > 0.05)
          this.splat(s.x ?? x, s.z ?? z, S * cell * 0.65, Math.min(1, s.breaking * dt * 16), 'add');
      }
  }

  // ---------- foam and wet sand ----------
  /** A round patch of white water. amount 0..1; 'max' sets at least that much, 'add' piles up. */
  splat(x: number, z: number, radius: number, amount: number, mode: 'max' | 'add' = 'max') {
    const { m, fine, x0, z0, fresh } = this,
      cx = (x - x0) / fine - 0.5,
      cz = (z - z0) / fine - 0.5,
      R = radius / fine;
    for (let j = Math.max(0, Math.ceil(cz - R)); j <= Math.min(m - 1, Math.floor(cz + R)); j++)
      for (let i = Math.max(0, Math.ceil(cx - R)); i <= Math.min(m - 1, Math.floor(cx + R)); i++) {
        const d = Math.sqrt((i - cx) * (i - cx) + (j - cz) * (j - cz)) / R;
        if (d >= 1) continue;
        const a = amount * smooth(1, 0.35, d),
          c = j * m + i;
        fresh[c] = Math.min(1.2, mode === 'add' ? fresh[c] + a : Math.max(fresh[c], a));
      }
  }
  /** A lip hitting the water: { x, z, t, energy, vx, vz }. Foam, a push, and a hump with a hollow around it (no water added). seed() then keeps away for `quiet` seconds. */
  impact({ x, z, t, energy, vx = 0, vz = 0 }: Impact) {
    const s = Math.min(1.5, Math.sqrt(Math.max(0, energy) / this.impactEnergy)),
      { n, cell, x0, z0, h, u, v } = this;
    if (s <= 0.02) return;
    const R = 0.8 + 1.6 * s,
      ci = (x - x0) / cell - 0.5,
      cj = (z - z0) / cell - 0.5,
      K = Math.ceil((R * 1.8) / cell);
    if (ci < -K || cj < -K || ci > n + K || cj > n + K) return;
    if (t !== undefined) {
      const Q = Math.ceil((R + 3) / cell);
      for (let j = Math.max(0, Math.round(cj) - Q); j <= Math.min(n - 1, Math.round(cj) + Q); j++)
        for (let i = Math.max(0, Math.round(ci) - Q); i <= Math.min(n - 1, Math.round(ci) + Q); i++)
          this.struck[j * n + i] = t + this.quiet;
    }
    const hump: [number, number][] = [],
      ring: [number, number][] = [];
    let added = 0,
      weight = 0;
    for (let j = Math.max(0, Math.floor(cj - K)); j <= Math.min(n - 1, Math.ceil(cj + K)); j++)
      for (let i = Math.max(0, Math.floor(ci - K)); i <= Math.min(n - 1, Math.ceil(ci + K)); i++) {
        const c = j * n + i,
          d = (Math.hypot(i - ci, j - cj) * cell) / R;
        if (h[c] <= DRY || d >= 1.8) continue;
        const push = smooth(1.2, 0, d);
        u[c] += (vx - u[c]) * 0.35 * push * s;
        v[c] += (vz - v[c]) * 0.35 * push * s;
        if (d < 0.8) {
          const a = 0.18 * s * smooth(0.8, 0, d);
          hump.push([c, a]);
          added += a;
        } else {
          const w = Math.min(h[c], smooth(0.8, 1.3, d) * smooth(1.8, 1.3, d));
          ring.push([c, w]);
          weight += w;
        }
      }
    if (weight > 0) {
      const take = Math.min(added, weight * 0.5);
      for (const [c, w] of ring) h[c] -= (take * w) / weight;
      for (const [c, a] of hump) h[c] += (a * take) / added;
    }
    // Not one disc: a core and a few clots thrown around it, or a row of impacts draws an even white stripe.
    this.splat(x, z, R * 0.75, Math.min(1, 0.3 + 0.65 * s));
    const rnd = (k: number) => {
      const q = Math.sin(x * 12.9898 + z * 78.233 + (t ?? 0) * 37.719 + k * 4.1414) * 43758.5453;
      return q - Math.floor(q);
    };
    for (let k = 0; k < 3; k++) {
      const a = rnd(3 * k) * 6.2832,
        d = R * (0.4 + 1.1 * rnd(3 * k + 1));
      this.splat(
        x + Math.cos(a) * d,
        z + Math.sin(a) * d,
        R * (0.25 + 0.4 * rnd(3 * k + 2)),
        Math.min(1, 0.2 + 0.6 * s) * (0.4 + 0.6 * rnd(3 * k + 7)),
      );
    }
  }
  stepFoam(dt: number) {
    const { n, h, u, v, uc, vc, conv, cell } = this;
    // Speed and the rate at which water runs together, in the middle of the flow cells.
    for (let j = 0; j < n; j++)
      for (let i = 0, c = j * n; i < n; i++, c++) {
        const wetc = h[c] > DRY,
          l = i ? u[c - 1] : u[c],
          d = j ? v[c - n] : v[c];
        uc[c] = wetc ? (l + (i < n - 1 ? u[c] : l)) / 2 : 0;
        vc[c] = wetc ? (d + (j < n - 1 ? v[c] : d)) / 2 : 0;
        conv[c] = wetc ? -((i && i < n - 1 ? u[c] - u[c - 1] : 0) + (j && j < n - 1 ? v[c] - v[c - n] : 0)) / cell : 0;
      }
    // Born on its own where a bore folds the surface, and on the leading edge of the swash.
    for (let j = 1; j < n - 1; j++)
      for (let i = 1, c = j * n + 1; i < n - 1; i++, c++) {
        if (h[c] <= 0.02 || this.pull[c] >= 0.5) continue;
        const sp = Math.hypot(uc[c], vc[c]);
        let born = 0;
        const rise =
          Math.hypot(
            h[c + 1] + this.bed[c + 1] - h[c - 1] - this.bed[c - 1],
            h[c + n] + this.bed[c + n] - h[c - n] - this.bed[c - n],
          ) /
          (2 * cell);
        if (conv[c] > 0.35 && rise > 0.07) born = (conv[c] - 0.35) * Math.min(1, rise * 5) * 3;
        if (sp > 0.6) {
          const ahead = c + (Math.abs(uc[c]) > Math.abs(vc[c]) ? (uc[c] > 0 ? 1 : -1) : vc[c] > 0 ? n : -n);
          if (h[ahead] <= DRY * 3) born += (sp - 0.6) * 1.2;
        }
        if (born > 0)
          this.splat(
            this.x0 + (i + 0.5) * cell,
            this.z0 + (j + 0.5) * cell,
            cell * 1.1,
            Math.min(0.5, born * dt),
            'add',
          );
      }
    this.carryFoam(dt);
    this.ageFoam(dt);
    this.version++;
  }
  /** MacCormack: go back, go forward again, take back half of the error, stay within what was there. Only near foam. */
  carryFoam(dt: number) {
    const { n, m, scale, uc, vc, fresh, old, tmpA, tmpB, outA, outB, back, busy, near, fine } = this,
      r = dt / fine,
      k = 1 / scale,
      shift = 0.5 / scale - 0.5;
    busy.fill(0);
    near.fill(0);
    for (let j = 0, c = 0; j < m; j++)
      for (let i = 0; i < m; i++, c++)
        if (fresh[c] > 0 || old[c] > 0) busy[((j / scale) | 0) * n + ((i / scale) | 0)] = 1;
    // Foam moves less than one flow cell a step: its cell and the ones around it are enough.
    for (let j = 0, c = 0; j < n; j++)
      for (let i = 0; i < n; i++, c++)
        if (busy[c])
          for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++)
            for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) near[b * n + a] = 1;
    tmpA.fill(0);
    tmpB.fill(0);
    outA.fill(0);
    outB.fill(0);
    // The reads are written out: called as functions they cost several times more here.
    const edge = m - 1.001,
      coarse = n - 1.001;
    for (let j = 0, c = 0; j < m; j++) {
      const row = ((j / scale) | 0) * n;
      let b = j * k + shift;
      b = clamp(b, 0, coarse);
      const bj = b | 0,
        fb = b - bj;
      for (let i = 0; i < m; i++, c++) {
        if (!near[row + ((i / scale) | 0)]) continue;
        let a = i * k + shift;
        a = clamp(a, 0, coarse);
        const ai = a | 0,
          fa = a - ai,
          q = bj * n + ai;
        const w0 = (1 - fa) * (1 - fb),
          w1 = fa * (1 - fb),
          w2 = (1 - fa) * fb,
          w3 = fa * fb;
        const du = (uc[q] * w0 + uc[q + 1] * w1 + uc[q + n] * w2 + uc[q + n + 1] * w3) * r,
          dv = (vc[q] * w0 + vc[q + 1] * w1 + vc[q + n] * w2 + vc[q + n + 1] * w3) * r;
        back[2 * c] = du;
        back[2 * c + 1] = dv;
        let x = i - du,
          z = j - dv;
        x = clamp(x, 0, edge);
        z = clamp(z, 0, edge);
        const xi = x | 0,
          zi = z | 0,
          fx = x - xi,
          fz = z - zi,
          p = zi * m + xi,
          e0 = (1 - fx) * (1 - fz),
          e1 = fx * (1 - fz),
          e2 = (1 - fx) * fz,
          e3 = fx * fz;
        tmpA[c] = fresh[p] * e0 + fresh[p + 1] * e1 + fresh[p + m] * e2 + fresh[p + m + 1] * e3;
        tmpB[c] = old[p] * e0 + old[p + 1] * e1 + old[p + m] * e2 + old[p + m + 1] * e3;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      const src = pass ? old : fresh,
        tmp = pass ? tmpB : tmpA,
        out = pass ? outB : outA;
      for (let j = 0, c = 0; j < m; j++) {
        const row = ((j / scale) | 0) * n;
        for (let i = 0; i < m; i++, c++) {
          if (!near[row + ((i / scale) | 0)]) continue;
          const du = back[2 * c],
            dv = back[2 * c + 1];
          let x = i - du,
            z = j - dv;
          x = clamp(x, 0, edge);
          z = clamp(z, 0, edge);
          const q = (z | 0) * m + (x | 0),
            p0 = src[q],
            p1 = src[q + 1],
            p2 = src[q + m],
            p3 = src[q + m + 1];
          let lo = Math.min(p0, p1),
            hi = Math.max(p0, p1);
          if (p2 < lo) lo = p2;
          if (p2 > hi) hi = p2;
          if (p3 < lo) lo = p3;
          if (p3 > hi) hi = p3;
          if (hi <= 0) continue;
          let y = i + du,
            w = j + dv;
          y = clamp(y, 0, edge);
          w = clamp(w, 0, edge);
          const yi = y | 0,
            wi = w | 0,
            fx = y - yi,
            fz = w - wi,
            p = wi * m + yi;
          const again =
            tmp[p] * (1 - fx) * (1 - fz) +
            tmp[p + 1] * fx * (1 - fz) +
            tmp[p + m] * (1 - fx) * fz +
            tmp[p + m + 1] * fx * fz;
          const val = tmp[c] + 0.5 * (src[c] - again);
          out[c] = clamp(val, lo, hi);
        }
      }
    }
  }
  ageFoam(dt: number) {
    const { n, m, scale, h, conv, fresh, old, wet, outA, outB } = this,
      k = 1 / scale,
      shift = 0.5 / scale - 0.5,
      coarse = n - 1.001;
    const keepF = Math.exp(-dt / this.life[0]),
      keepO = Math.exp(-dt / this.life[1]),
      dry = Math.exp(-dt / 16),
      strand = Math.exp(-dt / 5),
      turn = 0.4 * (1 - keepF);
    for (let j = 0, c = 0; j < m; j++) {
      let b = j * k + shift;
      b = clamp(b, 0, coarse);
      const bj = b | 0,
        fb = b - bj;
      for (let i = 0; i < m; i++, c++) {
        let a = i * k + shift;
        a = clamp(a, 0, coarse);
        const ai = a | 0,
          fa = a - ai,
          q = bj * n + ai;
        const w0 = (1 - fa) * (1 - fb),
          w1 = fa * (1 - fb),
          w2 = (1 - fa) * fb,
          w3 = fa * fb;
        const water = h[q] * w0 + h[q + 1] * w1 + h[q + n] * w2 + h[q + n + 1] * w3 > DRY * 1.5;
        if (water) wet[c] = 1;
        else if (wet[c] > 0) {
          wet[c] *= dry;
          if (wet[c] < 0.004) wet[c] = 0;
        }
        let f = outA[c],
          o = outB[c];
        if (f > 0 || o > 0) {
          let g = conv[q] * w0 + conv[q + 1] * w1 + conv[q + n] * w2 + conv[q + n + 1] * w3;
          g = clamp(g, -1, 1);
          const gather = Math.exp(g * dt) * (water ? 1 : strand);
          o = (o * keepO + f * turn) * gather;
          if (o > 1) o = 1;
          f = f * keepF * gather;
          if (f > 1.2) f = 1.2;
          // Gone for good below what the eye can see.
          if (f < 0.006) f = 0;
          if (o < 0.006) o = 0;
        }
        fresh[c] = f;
        old[c] = o;
      }
    }
  }

  // ---------- one call a frame ----------
  /** dt: frame time, t: clock of the sea, wave(x, z, t): the sea outside (pass sample.position of oceanWaves: place and state only). Flow at 30 Hz, foam at 15 Hz; long frames are cut short. */
  update(dt: number, t: number, wave?: Wave) {
    this.flowClock = Math.min(this.flowClock + dt, 3 * FLOW_DT);
    this.foamClock = Math.min(this.foamClock + dt, 2 * FOAM_DT);
    let changed = false;
    while (this.flowClock >= FLOW_DT - 1e-9) {
      this.flowClock -= FLOW_DT;
      if (wave) this.drive(FLOW_DT, t - this.flowClock, wave);
      this.step(FLOW_DT);
      changed = true;
    }
    // Not in the same frame as the flow unless it is overdue: the cost is spread.
    if (this.foamClock >= FOAM_DT - 1e-9 && (!changed || this.foamClock >= 1.5 * FOAM_DT)) {
      const d = this.foamClock;
      this.foamClock = 0;
      if (wave) this.seed(d, t, wave);
      this.stepFoam(d);
      changed = true;
    }
    if (changed) this.version++;
    return changed;
  }

  // ---------- reading ----------
  cellOf(x: number, z: number): [number, number] {
    return [(x - this.x0) / this.cell - 0.5, (z - this.z0) / this.cell - 0.5];
  }
  inside(x: number, z: number) {
    const s = this.n * this.cell;
    return x >= this.x0 && z >= this.z0 && x < this.x0 + s && z < this.z0 + s;
  }
  depthAt(x: number, z: number) {
    return read(this.h, this.n, ...this.cellOf(x, z));
  }
  /** Height of the water surface (the ground where dry). */
  heightAt(x: number, z: number) {
    const [a, b] = this.cellOf(x, z);
    return read(this.h, this.n, a, b) + read(this.bed, this.n, a, b);
  }
  velocityAt(x: number, z: number) {
    const [a, b] = this.cellOf(x, z);
    return { x: read(this.uc, this.n, a, b), z: read(this.vc, this.n, a, b) };
  }
  foamAt(x: number, z: number) {
    const a = (x - this.x0) / this.fine - 0.5,
      b = (z - this.z0) / this.fine - 0.5;
    return { fresh: read(this.fresh, this.m, a, b), old: read(this.old, this.m, a, b) };
  }
  wetAt(x: number, z: number) {
    return read(this.wet, this.m, (x - this.x0) / this.fine - 0.5, (z - this.z0) / this.fine - 0.5);
  }
  /**
   * For the card. state (n x n, float): surface height, depth, speed x, speed z. Dry cells next to water carry the water's
   * height, so the edge of the sheet is where it cuts the ground. foam (m x m, bytes): white water, lace, wet sand, how free the flow is.
   */
  pack() {
    const { n, m, scale, h, bed, uc, vc, pull, fresh, old, wet } = this,
      { state, foam } = this.packed;
    for (let j = 0; j < n; j++)
      for (let i = 0, c = j * n; i < n; i++, c++) {
        let eta = h[c] + bed[c];
        if (h[c] <= DRY) {
          let s = 0,
            k = 0;
          for (const d of [i ? c - 1 : -1, i < n - 1 ? c + 1 : -1, j ? c - n : -1, j < n - 1 ? c + n : -1])
            if (d >= 0 && h[d] > DRY) {
              s += h[d] + bed[d];
              k++;
            }
          eta = k ? Math.min(s / k, bed[c]) - 0.004 : bed[c] - 0.05;
        }
        state[4 * c] = eta;
        state[4 * c + 1] = h[c];
        state[4 * c + 2] = uc[c];
        state[4 * c + 3] = vc[c];
      }
    for (let j = 0; j < m; j++)
      for (let i = 0, c = j * m; i < m; i++, c++) {
        foam[4 * c] = Math.min(255, fresh[c] * 255);
        foam[4 * c + 1] = Math.min(255, old[c] * 255);
        foam[4 * c + 2] = wet[c] * 255;
        foam[4 * c + 3] = (1 - pull[((j / scale) | 0) * n + ((i / scale) | 0)]) * 255;
      }
    return this.packed;
  }
}

/**
 * The two textures and their uniforms. B: { RawTexture, Texture, Constants } from babylon.js.
 * update() sends the newest numbers; bind(material, time) sets uSurfState, uSurfFoam, uSurfBox, uSurfTime.
 */
export function surfTextures(
  B: { RawTexture: typeof RawTexture; Texture: typeof Texture; Constants: typeof Constants },
  scene: Scene,
  surf: SurfSource,
): SurfTextures {
  const make = (data: ArrayBufferView, size: number, type: number) => {
    const t = B.RawTexture.CreateRGBATexture(
      data,
      size,
      size,
      scene,
      false,
      false,
      B.Texture.BILINEAR_SAMPLINGMODE,
      type,
    );
    t.wrapU = t.wrapV = B.Texture.CLAMP_ADDRESSMODE;
    return t;
  };
  const p = surf.pack(),
    state = make(p.state, surf.n, B.Constants.TEXTURETYPE_FLOAT),
    foam = make(p.foam, surf.m, B.Constants.TEXTURETYPE_UNSIGNED_BYTE);
  let sent = surf.version;
  return {
    state,
    foam,
    update() {
      if (surf.version === sent) return;
      sent = surf.version;
      const q = surf.pack();
      state.update(q.state);
      foam.update(q.foam);
    },
    bind(material: ShaderMaterial, time: number) {
      const arrays: Array4Sink = material;
      material.setTexture('uSurfState', state);
      material.setTexture('uSurfFoam', foam);
      arrays.setArray4('uSurfBox', [surf.x0, surf.z0, surf.n * surf.cell, surf.n]);
      material.setFloat('uSurfTime', time);
    },
    dispose() {
      state.dispose();
      foam.dispose();
    },
  };
}

// ---------- GLSL (ES 1.0, as the other shaders), for vertex and fragment shaders ----------
export const SURF_GLSL = `
uniform sampler2D uSurfState, uSurfFoam;
uniform vec4 uSurfBox; // corner x, corner z, side in metres, flow cells a side
uniform float uSurfTime;
#define SURF_HOLD (uSurfBox.w < 0. ? 1 : 0) // always 0, but the compiler cannot know it and leaves the loop a loop
vec2 surfUV(vec2 xz){ return (xz - uSurfBox.xy) / uSurfBox.z; }
// 1 well inside the window, 0 at its edge and outside.
float surfInside(vec2 xz){ vec2 u = surfUV(xz), e = min(u, 1. - u); return clamp(min(e.x, e.y) * 20., 0., 1.); }
// surface height, depth, speed x, speed z
vec4 surfState(vec2 xz){ return texture2D(uSurfState, surfUV(xz)); }
// white water, lace, wet sand, how much the shallow flow rules here (mix the wave mesh towards surfState().x by this times surfInside)
vec4 surfFoam(vec2 xz){ return texture2D(uSurfFoam, surfUV(xz)); }

vec2 surfHash(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float surfNoise(vec2 p){
  vec2 i = floor(p), f = fract(p), s = f * f * (3. - 2. * f);
  vec4 h = fract(sin(vec4(i.x, i.x + 1., i.x, i.x + 1.) * 127.1 + vec4(i.y, i.y, i.y + 1., i.y + 1.) * 311.7) * 43758.5453); // surfHash().x of the four corners at once
  vec2 m = mix(h.xy, h.zw, s.y); return mix(m.x, m.y, s.x);
}
// Distance to the border between bubbles: 0 on a wall of the lace, up to about 1 in the middle of a hole.
float surfCells(vec2 p, float t){
  vec2 i = floor(p), f = fract(p); float a = 9., b = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), r = surfHash(i + g), q = g + .5 + .42 * sin(t * (.3 + r.yx * .5) + 6.2831853 * r) - f;
    float d = dot(q, q); if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return sqrt(b) - sqrt(a);
}
// One look at the foam pattern at a place that rides on the water. d: density of white water and lace. foot: size of a pixel.
float surfPattern(vec2 p, float fresh, float old, float foot){
  float t = uSurfTime;
  p += (vec2(surfNoise(p * .9), surfNoise(p * .9 + 19.1)) - .5) * 1.3 + (vec2(surfNoise(p * 3.7), surfNoise(p * 3.7 + 7.7)) - .5) * .35;
  float clump = surfNoise(p * .45 + 3.1) * .65 + surfNoise(p * 1.7) * .35;
  // Torn into patches and into streaks drawn out towards the shore, each its own size.
  float torn = surfNoise(p * vec2(.16, .33) + 8.3) * .6 + surfNoise(p * .8 + 2.9) * .4;
  // Far away the pattern would sparkle: there only its mean is shown, and the fine sums below are left out.
  float even = smoothstep(.12, .5, foot);
  float streak = surfNoise(p * vec2(.22, 1.5) + 4.4) * .65 + surfNoise(p * vec2(.6, 3.9)) * .35;
  float dense0 = fresh; fresh *= .25 + 1.1 * torn + .45 * streak; old *= smoothstep(.12, .7, torn) * 1.25;
  // The lace: walls get thinner and break as the foam thins out. Holes of many sizes, never a net of one mesh.
  float dens = clamp(old * 1.15 + fresh * .45, 0., 1.) * clamp(.35 + 1.3 * clump, 0., 1.4);
  float mean = clamp(fresh * .6 + dens * .35, 0., .9) * (.65 + .7 * torn), c = mean;
  if (even < 1.) {
  float big = surfCells(p * (.9 + .5 * step(.5, surfNoise(p * .23))), t), small = surfCells(p * 4.1 + 11.3, t * 1.6);
  float broken = smoothstep(.25, .6, surfNoise(p * 2.3 + 1.7) * .7 + surfNoise(p * 6.1) * .3);
  float wide = dens * dens * .55, lace = smoothstep(wide + .2, wide - .12, big + (small - .35) * .75) * smoothstep(.02, .25, dens) * mix(.25, 1., broken);
  lace = max(lace, smoothstep(.16 * dens + .03, .0, small) * smoothstep(.2, .8, dens) * .6 * broken);
  // Flecks: the loose bubbles between.
  lace = max(lace, step(1.02 - .3 * dens, surfNoise(p * 9.3)) * .8);
  // White water: thick, with ragged edges at several sizes.
  float rag = clump * .55 + surfNoise(p * 5.3) * .28 + surfNoise(p * 14.) * .17;
  float white = smoothstep(-.18, .34, fresh * 1.05 - rag - .12);
  // Thick foam is clots and gaps too: water shows through in places, never one flat sheet.
  float gap = smoothstep(.42, .7, surfNoise(p * 1.25 + 13.) * .5 + surfNoise(p * 3.3 + 2.) * .3 + surfNoise(p * 8.7) * .2);
  white *= (1. - .6 * gap * (1. - smoothstep(1., 1.5, dense0))) * mix(1., .6 + .4 * smoothstep(.02, .4, big + small * .5), 1. - smoothstep(.75, 1.15, fresh) * .5);
  c = mix(max(white, lace * (.4 + .35 * clump)), mean, even);
  }
  return c;
}
// Coverage 0..1. xz: place on the water, vel: from surfState().zw. The pattern flows with the water in two overlapping turns.
float surfFoamCover(vec2 xz, vec2 vel, vec2 dens, float foot){
  if (dens.x + dens.y < .012) return 0.;
  float T = 1.6, a = fract(uSurfTime / T), b = fract(uSurfTime / T + .5), w = abs(2. * a - 1.);
  vec2 v = vel * min(1., 1.3 / max(length(vel), 1e-3));
  float one = 0., two = 0.; for (int i = 0; i < 2 + SURF_HOLD; i++) { float c = surfPattern(xz - v * ((i == 0 ? a : b) - .5) * T + (i == 0 ? 0. : 31.7), dens.x, dens.y, foot); if (i == 0) one = c; else two = c; }
  // Blending two looks greys them both: give the contrast back.
  return smoothstep(.06, .86, mix(one, two, w));
}
// Colour of foam, lit as the rest: sunCol and skyCol are what falls on a white surface. cover from surfFoamCover.
vec3 surfFoamColor(vec2 xz, vec3 n, vec3 sunDir, vec3 sunCol, vec3 skyCol, float cover){
  float e = .06, h0 = surfNoise(xz * 6.) + .5 * surfNoise(xz * 17.);
  vec2 g = vec2(surfNoise((xz + vec2(e, 0.)) * 6.) + .5 * surfNoise((xz + vec2(e, 0.)) * 17.), surfNoise((xz + vec2(0., e)) * 6.) + .5 * surfNoise((xz + vec2(0., e)) * 17.)) - h0;
  vec3 m = normalize(n - vec3(g.x, 0., g.y) * .7);
  // Bubbles let light through, so the shadow side is never black.
  // Heaps and hollows a metre or so across: thick foam has its own light and shade.
  float heap = surfNoise(xz * 1.4 + 5.) * .6 + surfNoise(xz * 3.3) * .4;
  return (sunCol * (.25 + .75 * max(0., dot(m, sunDir))) + skyCol) * mix(.66, .9, cover) * (.82 + .2 * h0) * (.68 + .55 * heap);
}
// Albedo of ground that was just under water.
vec3 surfWetSand(vec3 albedo, float wet){ return albedo * mix(1., .5, smoothstep(0., .7, wet)); }
`;
