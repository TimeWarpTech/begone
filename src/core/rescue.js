// When the graphics card stops, or the browser does not give out 3D graphics: what to go back to, how to try again, and what to write down. Pure module: runs in Node.

const pick = (o) => ({ quality: o.quality, gfx: o.gfx, auto: o.auto });
/** The graphics settings changed: remembers the last ones that worked, until the new ones have proved themselves. */
export const tryOut = (opts, proven) => { opts.trial ??= pick(proven); };
export const proved = (opts) => { delete opts.trial; return pick(opts); };
/** After a stop. Settings that never proved themselves are taken back; if it goes on, everything is set to low. Returns true when something was taken back. */
export function stepBack(opts, stops) {
  const was = opts.trial; delete opts.trial; if (stops > 1) { opts.quality = 'low'; delete opts.gfx; delete opts.auto; return false; }
  if (!was) return false; for (const k of ['quality', 'gfx', 'auto']) if (was[k] === undefined) delete opts[k]; else opts[k] = was[k]; return true;
}
/** Asks `make(n)` again and again until it gives something. After a stop some browsers refuse for a while, up to two minutes. `told(n, error)` runs after each refusal. */
export async function persist(make, told, { every = 1500, most = 100, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let n = 0; ; n++) { try { return make(n); } catch (e) { told(n, e); if (n + 1 >= most) throw e; } await sleep(every); }
}
/** One line for a bug report. */
export const report = (q) => [q.when, q.card || 'unknown card', `set ${q.set}${q.before && q.before !== q.set ? `, before ${q.before}` : ''}`, q.busy?.length ? `building ${q.busy.join(', ')}` : 'nothing building', q.why].filter(Boolean).join(' · ');
