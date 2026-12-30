// The height maps of the rocky worlds, loaded as you come close and let go when you are far away. Pure module.
// A full map takes 16 MB of memory, a small one 1 MB. The small one stays once it has arrived.

/** How large a world is in your view (radius over distance) when its full map is loaded, and when it is let go again. */
const NEAR = 0.025, FAR = 0.012, RETRY = 8000;
export const reliefWanted = (k, heading, has) => heading || k > (has ? FAR : NEAR);

export class Relief {
  /** `load(file)` brings a map, `apply(world, map)` shapes the world with it, `base` holds the small maps that are here from the start. */
  constructor({ load, apply, base = {}, now = () => performance.now() }) { Object.assign(this, { load, apply, base, now, worlds: new Map() }); }
  _world(n) { let w = this.worlds.get(n); if (!w) this.worlds.set(n, w = { small: this.base[n] ?? null, want: false, full: false, busy: false, retry: 0 }); return w; }
  /** Whether the full map is here or on its way. */
  has(n) { const w = this.worlds.get(n); return !!w && w.want; }
  want(n, on) {
    const w = this._world(n); w.want = on;
    if (!on) { if (w.full) { w.full = false; this.apply(n, w.small); } return; }
    if (!w.full && !w.busy && this.now() >= w.retry) this._bring(n, w);
  }
  async _bring(n, w) {
    w.busy = true;
    try {
      if (!w.small) { w.small = await this.load(`${n}_s`); this.apply(n, w.small); }
      if (w.want) { const d = await this.load(n); if (w.want) { w.full = true; this.apply(n, d); } }
    } catch { w.retry = this.now() + RETRY; }
    w.busy = false;
  }
}
