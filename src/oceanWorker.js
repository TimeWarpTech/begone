// The surf zone off the main thread: surf.js steered by oceanWaves.js. Also runs in the calling thread (makeSim), for tests and where there is no Worker.
// Messages in: { type: 'init', ...makeSim() options }, { type: 'run', steps: [{ dt, t, impacts }], focus, spare }.
// Out: { type: 'ready' }, { type: 'done', ms, packed: null | { state, foam, x0, z0 } }.
import { makeSea, prepare, sample } from './oceanWaves.js';
import { Surf } from './surf.js';

/** state, seed, seaOptions, origin: as makeSea and sea.origin. bathy, level: as Surf.setBathymetry. surf: options of Surf. */
export function makeSim({ state, seed = 1, seaOptions, origin = [0, 0], bathy, level = 0, surf: options = {} }) {
  let sea = makeSea(state, seed, seaOptions); sea.origin = [...origin]; let field = prepare(sea, bathy);
  const surf = new Surf(options); surf.setBathymetry(bathy, level);
  const wave = (x, z, t) => sample.position(sea, bathy, x, z, t);
  let sent = -1, spare = null;
  return {
    surf, get sea() { return sea; },
    /** What prepare() made of the bed, copies: for who draws or asks on another thread. */
    field: () => ({ a: field.a.slice(), b: field.b.slice() }),
    /** Another bed, and maybe another sea state. `shift`: where the new local frame lies in the old one, so the water stays where it was. */
    move({ bathy: bed, origin: at, shift, level: up = 0, state: next }) {
      if (next) sea = makeSea(next, seed, seaOptions);
      sea.origin = [...at]; sea.fields = new WeakMap(); sea.packed = null; field = prepare(sea, bed); surf.x0 -= shift[0]; surf.z0 -= shift[1]; surf.setBathymetry(bed, up); sent = -1;
    },
    /** The window, the arrays of the textures (copies, free to hand over) when they have changed, and the time taken. */
    run({ steps, focus, spare: back }) {
      const from = performance.now(); if (back) spare = back;
      for (const s of steps) {
        for (const i of s.impacts ?? []) surf.impact(i);
        surf.update(s.dt, s.t, wave);
      }
      if (focus) surf.follow(focus.x, focus.z);
      let packed = null;
      if (surf.version !== sent) {
        sent = surf.version; const p = surf.pack();
        const fits = spare && spare.state.length === p.state.length && spare.foam.length === p.foam.length;
        packed = { state: fits ? spare.state : new Float32Array(p.state.length), foam: fits ? spare.foam : new Uint8Array(p.foam.length), x0: surf.x0, z0: surf.z0 };
        packed.state.set(p.state); packed.foam.set(p.foam); spare = null;
      }
      return { ms: performance.now() - from, packed };
    },
  };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let sim = null;
  self.onmessage = ({ data }) => {
    if (data.type === 'init' || data.type === 'move') { if (data.type === 'init') sim = makeSim(data); else sim.move(data); const f = sim.field(); self.postMessage({ type: data.type === 'init' ? 'ready' : 'moved', ...f }, [f.a.buffer, f.b.buffer]); return; }
    const out = sim.run(data);
    self.postMessage({ type: 'done', ...out }, out.packed ? [out.packed.state.buffer, out.packed.foam.buffer] : []);
  };
}
