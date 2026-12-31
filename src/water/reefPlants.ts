// Draws what grows on the pieces of the reef: full shapes close to the eye, plain ones further away, all copies of a shape at once.
import type { Mesh } from '#core/babylon.ts';
import { Q } from '#core/quality.ts';
import type { ShapeGeometry } from '#underwater/types.ts';
import { type Plants, rangeOf, shrink } from './reefPlan.ts';

/** Shapes that get new places in one frame. */
const AT_ONCE = 4;

export class ReefPlants {
  private readonly meshes = new Map<string, Mesh>();
  private readonly waiting = new Set<string>();
  private shown = '';
  /** make: puts a shape into the scene. */
  add(shapes: Record<string, ShapeGeometry>, make: (name: string, g: ShapeGeometry) => Mesh) {
    for (const [name, g] of Object.entries(shapes)) this.meshes.set(name, make(name, g));
    this.shown = '';
  }
  clear() {
    for (const m of this.meshes.values()) m.setEnabled(false);
    this.waiting.clear();
    this.shown = '';
  }
  /** Once a frame. key: names the pieces, a new one when any of them has changed. */
  update(key: string, pieces: Record<string, Plants>[], ex: number, ez: number) {
    const state = `${key}|${Math.round(ex / 2)},${Math.round(ez / 2)}|${Q.name}`;
    if (state !== this.shown && this.meshes.size) {
      this.shown = state;
      for (const name of this.meshes.keys()) this.waiting.add(name);
    }
    let room = AT_ONCE;
    for (const name of this.waiting) {
      if (!room--) break;
      this.waiting.delete(name);
      this.place(name, pieces, ex, ez);
    }
  }
  private place(name: string, pieces: Record<string, Plants>[], ex: number, ez: number) {
    const mesh = this.meshes.get(name),
      plain = name.endsWith('~'),
      lists = pieces.flatMap((p) => p[plain ? name.slice(0, -1) : name] ?? []),
      most = lists.reduce((n, p) => n + p.m.length / 16, 0),
      [from, to] = rangeOf(name, Q.big),
      M = new Float32Array(most * 16),
      D = new Float32Array(most * 4);
    let n = 0;
    for (const p of lists)
      for (let i = 0; i < p.m.length; i += 16) {
        const d = Math.hypot(p.m[i + 12] - ex, p.m[i + 14] - ez);
        if (d < from || d >= to) continue;
        // Those that a plain shape takes over from keep their size.
        const s = plain || !this.meshes.has(`${name}~`) ? shrink(d, to) : 1;
        for (let q = 0; q < 16; q++) M[n * 16 + q] = q < 12 ? p.m[i + q] * s : p.m[i + q];
        for (let q = 0; q < 4; q++) D[n * 4 + q] = p.d[i / 4 + q];
        n++;
      }
    mesh?.setEnabled(n > 0);
    if (!n) return;
    mesh?.thinInstanceSetBuffer('matrix', M.slice(0, n * 16), 16, false);
    mesh?.thinInstanceSetBuffer('idata', D.slice(0, n * 4), 4, false);
  }
}
