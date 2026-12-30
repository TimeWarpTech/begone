// Things that are downloaded only when somebody needs them and let go when nobody has for a while: models, pictures.
// Pure module: what "loading" and "freeing" mean is given from outside.

const RETRY = 8000;

export interface AssetSource<T> {
  load(name: string): Promise<T>;
  free(asset: T): void;
  /** How long in milliseconds an asset stays after it was last used. */
  keep?: number;
  now?(): number;
}

type Entry<T> = { asset?: T; used: number; busy: boolean; retry: number };

export class AssetCache<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly source: Required<AssetSource<T>>;

  constructor(source: AssetSource<T>) {
    this.source = { keep: 30_000, now: () => performance.now(), ...source };
  }

  /** The asset if it is here. If not, it is asked for and `undefined` comes back: draw it on a later frame. */
  use(name: string): T | undefined {
    const now = this.source.now();
    let entry = this.entries.get(name);
    if (!entry) {
      entry = { used: now, busy: false, retry: 0 };
      this.entries.set(name, entry);
    }
    entry.used = now;
    if (entry.asset === undefined && !entry.busy && now >= entry.retry) void this.bring(name, entry);
    return entry.asset;
  }

  /** Frees what has not been used for a while. Call it every now and then. */
  sweep() {
    const old = this.source.now() - this.source.keep;
    for (const [name, entry] of this.entries) {
      if (entry.busy || entry.used > old) continue;
      if (entry.asset !== undefined) this.source.free(entry.asset);
      this.entries.delete(name);
    }
  }

  private async bring(name: string, entry: Entry<T>) {
    entry.busy = true;
    try {
      entry.asset = await this.source.load(name);
    } catch {
      entry.retry = this.source.now() + RETRY;
    }
    entry.busy = false;
  }
}
