// Wheels on springs, tyres that roll, brake and grip, hull points that hit, and water that carries. Pure module.

import type { FlightDynamics } from './FlightDynamics.ts';
import { add, clamp, cross, dot, len, mul, rotate, sub, unit } from './math.ts';
import type { GroundAt, ImpactPart, ShipConfig, Vec3, WheelCommand } from './types.ts';

/** Where a tyre or a skid touched and holds on. */
interface Anchor {
  at: Vec3;
}
/** A touch of the ground, for the friction: normal force, place, sliding velocity and ground normal. */
interface Hit {
  N: number;
  at: Vec3;
  v: Vec3;
  n: Vec3;
}
type Friction = (hit: Hit | null) => void;
export interface GearContact {
  contact: boolean;
  wheels: number;
  impact: number;
  part: ImpactPart | null;
  wet: boolean;
}

export class LandingGear {
  config: ShipConfig;
  down = true;
  declare anchors: (Anchor | null)[];
  declare hullAnchors: (Anchor | null)[];
  declare compression: number[];
  declare was: Set<string>;
  constructor(config: ShipConfig) {
    this.config = config;
    this.reset();
  }
  reset() {
    this.anchors = this.config.wheels.map(() => null);
    this.hullAnchors = this.config.hull.map(() => null);
    this.compression = this.config.wheels.map(() => 0);
    this.was = new Set();
  }
  /**
   * body: FlightDynamics. ground(p) -> { r, n, liquid } for a place from the centre. input: { brake, steer (-1..1) }.
   * Forces go to body.applyWorld. Gives { contact, impact: speed of a new hard touch or 0, part, wet }.
   */
  step(
    _dt: number,
    body: FlightDynamics,
    ground: GroundAt | null,
    { brake = 0, steer = 0 }: Partial<WheelCommand> = {},
  ) {
    const out: GearContact = { contact: false, wheels: 0, impact: 0, part: null, wet: false };
    if (!ground || len(body.p) - body.body.R > 60000) return out;
    const cfg = this.config,
      under = ground(body.p);
    if (len(body.p) - under.r > 40) {
      this.reset();
      return out;
    }
    const up = unit(body.p),
      fwd = rotate([0, 0, 1], body.q),
      mass = body.mass;
    const touch = (
      id: string,
      pos: Vec3,
      k: number,
      c: number,
      travel: number,
      friction: Friction,
      kind: 'gear' | 'hull',
    ) => {
      const arm = rotate(sub(pos, cfg.com), body.q),
        at = add(body.p, rotate(sub(pos, cfg.com), body.q));
      const g = ground(at),
        r = len(at),
        depth = (g.r - r) * Math.max(0.3, dot(g.n, unit(at)));
      if (depth <= 0) {
        this.was.delete(id);
        friction(null);
        return 0;
      }
      const v = body.pointVelocity(arm),
        vn = dot(v, g.n);
      if (g.liquid) {
        // water carries: a soft push that grows with depth, and a lot of drag
        out.wet = true;
        out.contact = true;
        const lift = ((mass * 9.81 * clamp(depth / 1.5, 0, 3)) / cfg.hull.length) * 1.8;
        body.applyWorld(
          add(
            mul(g.n, lift - ((vn * mass) / cfg.hull.length) * 3),
            mul(v, (-mass / cfg.hull.length) * (0.6 + 0.02 * len(v))),
          ),
          at,
        );
        if (!this.was.has(id) && -vn > out.impact) {
          out.impact = -vn;
          out.part = 'water';
        }
        this.was.add(id);
        return 0;
      }
      if (!this.was.has(id) && -vn > out.impact) {
        out.impact = -vn;
        out.part = kind;
      }
      this.was.add(id);
      out.contact = true;
      if (kind === 'gear') out.wheels++;
      // Past the end of the strut it gets four times as stiff. The spring never pulls.
      const x = Math.min(depth, travel * 2),
        N = Math.max(0, k * x + 3 * k * Math.max(0, x - travel) - c * clamp(vn, -cfg.crash.hull, cfg.crash.hull));
      body.applyWorld(mul(g.n, N), at);
      friction({ N, at, v: sub(v, mul(g.n, vn)), n: g.n });
      return x;
    };
    /** Tyre or skid. Holds with a spring to where it touched when it should not move, and slides past the limit of grip. */
    const grip =
      (
        store: (Anchor | null)[],
        i: number,
        side: Vec3,
        along: Vec3,
        locked: number,
        mu: number,
        muRoll: number,
        share: number,
      ): Friction =>
      (hit) => {
        if (!hit) {
          store[i] = null;
          return;
        }
        const { N, at, v, n } = hit,
          flat = (d: Vec3) => unit(sub(d, mul(n, dot(d, n))), [1, 0, 0]);
        const a = flat(along),
          s = flat(side),
          va = dot(v, a),
          vs = dot(v, s),
          slow = Math.hypot(va, vs) < 1;
        let anchor = store[i];
        if (!anchor) anchor = store[i] = { at: [...at] };
        const off = sub(at, anchor.at);
        let fs = -vs * share * 6,
          fa = 0;
        if (slow) fs -= dot(off, s) * share * 30;
        fs = clamp(fs, -mu * N, mu * N);
        if (locked > 0 && slow)
          fa = clamp(-dot(off, a) * share * 30 - va * share * 9, -mu * locked * N, mu * locked * N);
        else {
          fa = -Math.sign(va) * Math.min(Math.abs(va) * share * 4, (muRoll + mu * locked) * N);
          anchor.at = sub(anchor.at, mul(a, -dot(off, a)));
        }
        if (!slow || Math.abs(fs) >= mu * N * 0.999) anchor.at = [...at];
        body.applyWorld(add(mul(s, fs), mul(a, fa)), at);
      };
    const speed = len(body.v),
      nWheel = cfg.wheels.length;
    if (this.down)
      cfg.wheels.forEach((w, i) => {
        const angle = w.steer ? (steer * 0.6) / (1 + (speed / 25) ** 2) : 0;
        const along = rotate([Math.sin(angle), 0, Math.cos(angle)], body.q),
          side = rotate([Math.cos(angle), 0, -Math.sin(angle)], body.q);
        this.compression[i] = touch(
          `w${i}`,
          w.pos,
          w.k,
          w.c,
          w.travel,
          grip(this.anchors, i, side, along, w.brake ? clamp(brake, 0, 1) : 0, 0.85, 0.02, mass / nWheel),
          'gear',
        );
      });
    cfg.hull.forEach((pos, i) => {
      const belly = pos[1] < -1 || this.down;
      touch(
        `h${i}`,
        pos,
        mass * (belly ? 14 : 8),
        mass * 3,
        0.6,
        grip(this.hullAnchors, i, cross(up, fwd), fwd, 1, 0.55, 0.3, mass / 4),
        'hull',
      );
    });
    return out;
  }
}
