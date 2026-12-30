// The spectral air tables of each world (see airTables.js) and the bending of light in its air. A worker computes the tables, one world at a time.
import { Constants, RawTexture, Texture } from '../core/babylon.ts';
import { ATLAS_SIZE, atlas, sampleT } from './airTables.js';

/** Temperature of the Sun in kelvin: it weighs the colours of the tables. ?star= changes it. */
let starT = 5772; export const setStarT = (T) => { starT = T; };
const worlds = new Map(), queue = []; let busy = false;

// Half floats can always be read smoothly; full floats cannot on every graphics card.
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
const half = (x) => { f32[0] = x; const b = u32[0], s = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112, m = b & 0x7fffff; return e <= 0 ? s | (e < -10 ? 0 : ((m | 0x800000) >> (14 - e))) : e >= 31 ? s | 0x7bff : (s | (e << 10) | (m >> 13)); };

function next() {
  const q = !busy && queue.shift(); if (!q) return; busy = true;
  const w = new Worker(new URL('./airWorker.js', import.meta.url), { type: 'module' }), done = () => { w.terminate(); busy = false; next(); };
  w.onerror = (e) => { console.warn('Air tables', q.name, e.message); done(); };
  w.onmessage = ({ data }) => {
    if (data.error) console.warn('Air tables', q.name, data.error);
    else {
      q.tables = data; const bits = Uint16Array.from(atlas(data), half);
      const t = RawTexture.CreateRGBATexture(bits, ...ATLAS_SIZE, q.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_HALF_FLOAT); t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
      q.texture = t; for (const m of q.materials) give(m, q);
    }
    done();
  };
  w.postMessage({ id: q.name, name: q.name, atmo: q.atmo, R: q.R, starT });
}
const give = (m, q) => { m.setTexture('uAirTab', q.texture); m.setFloat('uTab', 1); };

/** Gives a material the tables of its world, now or when they are ready. R in km. */
export function airTables(m, scene, def, R) {
  let q = worlds.get(def.name);
  if (!q) { worlds.set(def.name, q = { name: def.name, atmo: def.atmo, R, scene, materials: [] }); if (def.name === 'Earth') queue.unshift(q); else queue.push(q); setTimeout(next); }
  q.materials.push(m); if (q.texture) give(m, q);
}
/** Sunlight left after the air of a world, read from its table. Null while the table is not ready. */
export function tableT(def, h, mu) { const q = worlds.get(def.name); return q?.tables ? sampleT(q.tables, q.R, q.atmo.top, h, mu) : null; }

/**
 * Air bends light down towards the ground, so a star looks higher than it is. `mu` is the cosine of its true angle from up, `h` in km.
 * The answer is the cosine of the angle it is seen at. The same formula is in shaders.js (`bent`).
 */
export function bent(def, h, mu) {
  const b = def.bend; if (!b || mu > 0.3) return mu;
  const H = def.atmo.HR, r = def.R / 1000 + h, s = Math.sqrt(Math.max(0, 1 - mu * mu)), N = b.N * Math.exp(-Math.max(h, -1) / H), own = N * s / (Math.abs(mu) + 1 / b.F);
  return mu + s * (mu >= 0 ? own : Math.max(0, 2 * b.N * b.F * Math.exp(-Math.max(0, h - r * mu * mu / (1 + s)) / H) - own));
}
