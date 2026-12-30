// The height maps of the rocky worlds, loaded as you come close and let go when you are far away. Pure module.
// A full map takes 16 MB of memory, a small one 1 MB. The small one stays once it has arrived.

/** How large a world is in your view (radius over distance) when its full map is loaded, and when it is let go again. */
const NEAR = 0.025,
  FAR = 0.012,
  RETRY = 8000;
export const reliefWanted = (k: number, heading: boolean, has: boolean) => heading || k > (has ? FAR : NEAR);

/** One height map: unpacked bytes. */
type HeightMap = Int16Array;
type Asked = { small: HeightMap | null; want: boolean; full: boolean; busy: boolean; retry: number };
type Options = {
  load(file: string): Promise<HeightMap>;
  apply(world: string, map: HeightMap | null): void;
  base?: Record<string, HeightMap>;
  now?: () => number;
};

export class Relief {
  load: Options['load'];
  apply: Options['apply'];
  base: Record<string, HeightMap>;
  now: () => number;
  worlds: Map<string, Asked>;
  /** `load(file)` brings a map, `apply(world, map)` shapes the world with it, `base` holds the small maps that are here from the start. */
  constructor({ load, apply, base = {}, now = () => performance.now() }: Options) {
    this.load = load;
    this.apply = apply;
    this.base = base;
    this.now = now;
    this.worlds = new Map();
  }
  _world(n: string) {
    let w = this.worlds.get(n);
    if (!w) {
      w = { small: this.base[n] ?? null, want: false, full: false, busy: false, retry: 0 };
      this.worlds.set(n, w);
    }
    return w;
  }
  /** Whether the full map is here or on its way. */
  has(n: string) {
    const w = this.worlds.get(n);
    return !!w && w.want;
  }
  want(n: string, on: boolean) {
    const w = this._world(n);
    w.want = on;
    if (!on) {
      if (w.full) {
        w.full = false;
        this.apply(n, w.small);
      }
      return;
    }
    if (!w.full && !w.busy && this.now() >= w.retry) this._bring(n, w);
  }
  async _bring(n: string, w: Asked) {
    w.busy = true;
    try {
      if (!w.small) {
        w.small = await this.load(`${n}_s`);
        this.apply(n, w.small);
      }
      if (w.want) {
        const d = await this.load(n);
        if (w.want) {
          w.full = true;
          this.apply(n, d);
        }
      }
    } catch {
      w.retry = this.now() + RETRY;
    }
    w.busy = false;
  }
}
