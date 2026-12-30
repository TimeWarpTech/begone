// Turns points that a worker has made into something to draw. The worker has measured them already (`box`: smallest and largest x, y, z), so the page does not have to go through all of them again.
import { BoundingInfo, Geometry, Mesh, Vector3, VertexBuffer } from '../core/babylon.js';

export function solid(name, scene, { pos, nor, col, uv, idx, box }) {
  const m = new Mesh(name, scene); m.count = idx.length; const g = new Geometry(Geometry.RandomId(), scene);
  g.useBoundingInfoFromGeometry = true; g._boundingInfo = new BoundingInfo(new Vector3(box[0], box[1], box[2]), new Vector3(box[3], box[4], box[5]));
  g.setVerticesData(VertexBuffer.PositionKind, pos); if (nor) g.setVerticesData(VertexBuffer.NormalKind, nor); if (uv) g.setVerticesData(VertexBuffer.UVKind, uv); if (col) g.setVerticesData(VertexBuffer.ColorKind, col);
  g.setIndices(idx, pos.length / 3); g.applyToMesh(m); g.clearCachedData(); return m;
}
/** Lets the page draw a frame before going on. Hidden pages get no frames, so there it is a short wait. */
export const breath = () => new Promise((ok) => { let done = false; const f = () => { if (!done) { done = true; ok(); } }; requestAnimationFrame(() => setTimeout(f)); setTimeout(f, 100); });
