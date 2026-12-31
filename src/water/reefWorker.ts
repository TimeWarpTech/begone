// Makes the pieces of the sea floor and the shapes of the plants off the main thread.
import type { ShapeGeometry } from '#underwater/types.ts';
import { type MadePiece, makePiece, type PieceJob, plantShapes } from './reefPlan.ts';

/** A piece to make, or, without one, the shapes. */
export type ReefQuestion = { piece?: PieceJob };
export type ReefAnswer = { made?: MadePiece; shapes?: Record<string, ShapeGeometry> };

self.onmessage = ({ data: { id, piece } }: MessageEvent<ReefQuestion & { id: number }>) => {
  try {
    if (!piece) {
      self.postMessage({ id, shapes: plantShapes() });
      return;
    }
    const made = makePiece(piece),
      buffers = [made.positions, made.normals, made.colors, made.indices].map((a) => a.buffer);
    for (const p of Object.values(made.plants)) buffers.push(p.m.buffer, p.d.buffer);
    self.postMessage({ id, made }, { transfer: buffers });
  } catch (e) {
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
