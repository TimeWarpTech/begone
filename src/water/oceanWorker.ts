// The surf zone off the main thread: surf.js steered by oceanWaves.js. Also runs in the calling thread (makeSim), for tests and where there is no Worker.
// Messages in: { type: 'init', ...makeSim() options }, { type: 'run', steps: [{ dt, t, impacts }], focus, spare }.
// Out: { type: 'ready' }, { type: 'done', ms, packed: null | { state, foam, x0, z0 } }.
import { makeSea, prepare, sample } from './oceanWaves.ts';
import { Surf } from './surf.ts';
import type { SimMove, SimOptions, SimRun, SurfArrays, SurfSnapshot, WorkerReply, WorkerRequest } from './types.ts';

/** The DOM library does not name it: it is only there inside a worker. */
declare const WorkerGlobalScope: (new () => object) | undefined;

/** The buffers to hand over with the arrays, so they are moved and not copied. */
export const buffersOf = (arrays?: SurfArrays | null) => (arrays ? [arrays.state.buffer, arrays.foam.buffer] : []);

/** state, seed, seaOptions, origin: as makeSea and sea.origin. bathy, level: as Surf.setBathymetry. surf: options of Surf. */
export function makeSim({
  state,
  seed = 1,
  seaOptions,
  origin = [0, 0],
  bathy,
  level = 0,
  surf: options = {},
}: SimOptions) {
  let sea = makeSea(state, seed, seaOptions);
  sea.origin = [...origin];
  let field = prepare(sea, bathy);
  const surf = new Surf(options);
  surf.setBathymetry(bathy, level);
  const wave = (x: number, z: number, t: number) => sample.position(sea, bathy, x, z, t);
  let sent = -1,
    spare: SurfArrays | null = null;
  return {
    surf,
    get sea() {
      return sea;
    },
    /** What prepare() made of the bed, copies: for who draws or asks on another thread. */
    field: () => ({ a: field.a.slice(), b: field.b.slice() }),
    /** Another bed, and maybe another sea state. `shift`: where the new local frame lies in the old one, so the water stays where it was. */
    move({ bathy: bed, origin: at, shift, level: up = 0, state: next }: SimMove) {
      if (next) sea = makeSea(next, seed, seaOptions);
      sea.origin = [...at];
      sea.fields = new WeakMap();
      sea.packed = null;
      field = prepare(sea, bed);
      surf.x0 -= shift[0];
      surf.z0 -= shift[1];
      surf.setBathymetry(bed, up);
      sent = -1;
    },
    /** The window, the arrays of the textures (copies, free to hand over) when they have changed, and the time taken. */
    run({ steps, focus, spare: back }: SimRun) {
      const from = performance.now();
      if (back) spare = back;
      for (const s of steps) {
        for (const i of s.impacts ?? []) surf.impact(i);
        surf.update(s.dt, s.t, wave);
      }
      if (focus) surf.follow(focus.x, focus.z);
      let packed: SurfSnapshot | null = null;
      if (surf.version !== sent) {
        sent = surf.version;
        const p = surf.pack();
        const fit =
          spare && spare.state.length === p.state.length && spare.foam.length === p.foam.length ? spare : null;
        packed = {
          state: fit ? fit.state : new Float32Array(p.state.length),
          foam: fit ? fit.foam : new Uint8Array(p.foam.length),
          x0: surf.x0,
          z0: surf.z0,
        };
        packed.state.set(p.state);
        packed.foam.set(p.foam);
        spare = null;
      }
      return { ms: performance.now() - from, packed };
    },
  };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let sim: ReturnType<typeof makeSim> | null = null;
  const reply = (message: WorkerReply, transfer: ArrayBuffer[]) => self.postMessage(message, { transfer });
  self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
    if (data.type === 'init') sim = makeSim(data);
    if (!sim) throw new Error('The surf was not started');
    if (data.type === 'init' || data.type === 'move') {
      if (data.type === 'move') sim.move(data);
      const f = sim.field();
      reply({ type: data.type === 'init' ? 'ready' : 'moved', ...f }, [f.a.buffer, f.b.buffer]);
      return;
    }
    const out = sim.run(data);
    reply({ type: 'done', ...out }, buffersOf(out.packed));
  };
}
