// When the graphics card stops, or the browser does not give out 3D graphics: what to go back to, how to try again,
// and what to write down. Pure module: runs in Node.

/** The part of the options that decides how hard the graphics card works. */
export type GraphicsChoice = { quality?: string; gfx?: Record<string, unknown>; auto?: unknown };
type Trial = GraphicsChoice & { trial?: GraphicsChoice };
export type Report = {
  when: string;
  card?: string;
  set?: string;
  before?: string;
  busy?: readonly string[];
  why?: string;
};

const pick = (o: GraphicsChoice): GraphicsChoice => ({ quality: o.quality, gfx: o.gfx, auto: o.auto });

/** The graphics settings changed: remembers the last ones that worked, until the new ones have proved themselves. */
export const tryOut = (opts: Trial, proven: GraphicsChoice) => {
  opts.trial ??= pick(proven);
};

export const proved = (opts: Trial) => {
  delete opts.trial;
  return pick(opts);
};

/**
 * After a stop. Settings that never proved themselves are taken back; if it goes on, everything is set to low.
 * Returns true when something was taken back.
 */
export function stepBack(opts: Trial, stops: number) {
  const was = opts.trial;
  delete opts.trial;
  if (stops > 1) {
    opts.quality = 'low';
    delete opts.gfx;
    delete opts.auto;
    return false;
  }
  if (!was) return false;
  Object.assign(opts, was);
  for (const k of ['quality', 'gfx', 'auto'] as const) if (was[k] === undefined) delete opts[k];
  return true;
}

type Patience = { every?: number; most?: number; sleep?: (ms: number) => Promise<unknown> };

/**
 * Asks `make(n)` again and again until it gives something. After a stop some browsers refuse for a while,
 * up to two minutes. `told(n, error)` runs after each refusal.
 */
export async function persist<T>(
  make: (n: number) => T,
  told: (n: number, error: unknown) => void,
  { every = 1500, most = 100, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Patience = {},
): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return make(n);
    } catch (e) {
      told(n, e);
      if (n + 1 >= most) throw e;
    }
    await sleep(every);
  }
}

/** One line for a bug report. */
export const report = (q: Report) =>
  [
    q.when,
    q.card || 'unknown card',
    `set ${q.set}${q.before && q.before !== q.set ? `, before ${q.before}` : ''}`,
    q.busy?.length ? `building ${q.busy.join(', ')}` : 'nothing building',
    q.why,
  ]
    .filter(Boolean)
    .join(' · ');
