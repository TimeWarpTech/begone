// Hull temperatures from reentry.js, and hooks for the effects that hang on the flow: shock, condensation, plasma, structural damage.

import { flowState, MATERIALS, shipPatches, shipProxy, ThermalHull } from '../ship/reentry.ts';
import type { HullPatch } from '../ship/types.ts';
import type { PlanetAir } from './AtmosphericModel.ts';
import { len, sub, unit, unrotate } from './math.ts';
import type { AirSample, Quat, Vec3 } from './types.ts';

/** What flowState (reentry.js) gives, as far as this module reads it. */
export interface FlowSummary {
  heat: number;
  T: number;
  rho: number;
  speed: number;
  mach: number;
  intensity: number;
}
export interface FlowChange {
  active: boolean;
  mach: number;
  intensity: number;
}
export interface DamageReport {
  T: number;
  patch: number;
  material: (typeof MATERIALS)[keyof typeof MATERIALS];
  load: number;
}
export interface ThermalEvents {
  shock: FlowChange;
  condensation: FlowChange;
  plasma: FlowChange;
  damage: DamageReport;
}
type ThermalHooks = { [K in keyof ThermalEvents]?: ((data: ThermalEvents[K]) => void)[] };
interface HullReport {
  ablated: number;
  hottest: number;
  max: number;
  over: boolean;
}
interface ThermalStep {
  cfg: PlanetAir | null;
  air: AirSample;
  v: Vec3;
  q: Quat;
  load?: number;
}
const FLOW_EVENTS = ['shock', 'condensation', 'plasma'] as const;

export class ThermalSimulation {
  hull: ThermalHull;
  /** The patches the hull was built from, in the same order. */
  patches: HullPatch[];
  every: number;
  wait = 0;
  max = 260;
  over = false;
  ablated = 0;
  hooks: ThermalHooks = {};
  on = { shock: false, condensation: false, plasma: false };
  flow?: FlowSummary;
  constructor({ protection = 1, every = 0.1 } = {}) {
    this.patches = shipPatches();
    this.hull = new ThermalHull(this.patches, shipProxy(), { protection });
    this.every = every;
  }
  /** on('shock' | 'condensation' | 'plasma' | 'damage', fn(data)): called when it starts or stops; damage every time the hull is past its limit. */
  hook<K extends keyof ThermalEvents>(name: K, fn: (data: ThermalEvents[K]) => void) {
    const list: NonNullable<ThermalHooks[K]> = this.hooks[name] ?? [];
    list.push(fn);
    this.hooks[name] = list;
  }
  emit<K extends keyof ThermalEvents>(name: K, data: ThermalEvents[K]) {
    for (const f of this.hooks[name] ?? []) f(data);
  }
  /** cfg: the air of the world (AtmosphericModel.cfg) or null. rel is worked out from v and wind. load: G felt. */
  step(dt: number, { cfg, air, v, q, load = 1 }: ThermalStep) {
    this.wait += dt;
    if (this.wait < this.every) return;
    const t = this.wait;
    this.wait = 0;
    const rel = sub(v, air.velocity),
      speed = len(rel);
    const flow: FlowSummary =
      cfg && air.rho > 0
        ? flowState(cfg, { h: air.h, velocity: v, atmosphereVelocity: air.velocity })
        : { heat: 0, T: 3, rho: 0, speed, mach: 0, intensity: 0 };
    const dir = speed > 1e-6 ? unrotate(unit(rel), q) : [0, 0, 1];
    const out: HullReport = this.hull.step(t, { heat: flow.heat, dir, airT: flow.T, rho: flow.rho, speed });
    this.max = out.max;
    this.over = out.over;
    this.ablated += out.ablated;
    this.flow = flow;
    const now = {
      shock: flow.mach > 1,
      condensation: flow.mach > 0.85 && flow.mach < 1.15 && flow.rho > 0.4,
      plasma: flow.intensity > 0.05,
    };
    for (const k of FLOW_EVENTS)
      if (now[k] !== this.on[k]) {
        this.on[k] = now[k];
        this.emit(k, { active: now[k], mach: flow.mach, intensity: flow.intensity });
      }
    if (out.over || load > 9) {
      const material = MATERIALS[this.patches[out.hottest].mat];
      this.emit('damage', { T: out.max, patch: out.hottest, material, load });
    }
  }
}
