// Hull temperatures from reentry.js, and hooks for the effects that hang on the flow: shock, condensation, plasma, structural damage.
import { ThermalHull, flowState, shipPatches, shipProxy, MATERIALS } from '../ship/reentry.js';
import { len, unit, unrotate, sub } from './math.js';

export class ThermalSimulation {
  constructor({ protection = 1, every = 0.1 } = {}) {
    this.hull = new ThermalHull(shipPatches(), shipProxy(), { protection });
    Object.assign(this, { every, wait: 0, max: 260, over: false, ablated: 0, hooks: {}, on: { shock: false, condensation: false, plasma: false } });
  }
  /** on('shock' | 'condensation' | 'plasma' | 'damage', fn(data)): called when it starts or stops; damage every time the hull is past its limit. */
  hook(name, fn) { (this.hooks[name] ??= []).push(fn); }
  emit(name, data) { for (const f of this.hooks[name] ?? []) f(data); }
  /** cfg: the air of the world (AtmosphericModel.cfg) or null. rel is worked out from v and wind. load: G felt. */
  step(dt, { cfg, air, v, q, load = 1 }) {
    this.wait += dt; if (this.wait < this.every) return;
    const t = this.wait; this.wait = 0;
    const rel = sub(v, air.velocity), speed = len(rel);
    const flow = cfg && air.rho > 0 ? flowState(cfg, { h: air.h, velocity: v, atmosphereVelocity: air.velocity }) : { heat: 0, T: 3, rho: 0, speed, mach: 0, intensity: 0 };
    const dir = speed > 1e-6 ? unrotate(unit(rel), q) : [0, 0, 1];
    const out = this.hull.step(t, { heat: flow.heat, dir, airT: flow.T, rho: flow.rho, speed });
    this.max = out.max; this.over = out.over; this.ablated += out.ablated; this.flow = flow;
    const now = { shock: flow.mach > 1, condensation: flow.mach > 0.85 && flow.mach < 1.15 && flow.rho > 0.4, plasma: flow.intensity > 0.05 };
    for (const k in now) if (now[k] !== this.on[k]) { this.on[k] = now[k]; this.emit(k, { active: now[k], mach: flow.mach, intensity: flow.intensity }); }
    if (out.over || load > 9) this.emit('damage', { T: out.max, patch: out.hottest, material: MATERIALS[this.hull.patches[out.hottest].mat], load });
  }
}
