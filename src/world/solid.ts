// Turns points that a worker has made into something to draw. The worker has measured them already (`box`: smallest and largest x, y, z), so the page does not have to go through all of them again.
import { BoundingInfo, Geometry, Mesh, type Scene, Vector3, VertexBuffer } from '#core/babylon.ts';
import type { Box } from './types.ts';

type FloatArray = Parameters<Geometry['setVerticesData']>[1];
type IndicesArray = Parameters<Geometry['setIndices']>[0];

export type SolidData = {
  pos: Float32Array | number[];
  nor?: FloatArray | null;
  col?: FloatArray | null;
  uv?: FloatArray | null;
  idx: IndicesArray;
  box: Box;
};
/** A part of the library that it does not name in its types: the box, so that it is not worked out from the points. */
type Boxed = { _boundingInfo: BoundingInfo };

export function solid(name: string, scene: Scene, { pos, nor, col, uv, idx, box }: SolidData) {
  const m = new Mesh(name, scene);
  m.count = idx.length;
  const g = new Geometry(Geometry.RandomId(), scene);
  g.useBoundingInfoFromGeometry = true;
  (g as object as Boxed)._boundingInfo = new BoundingInfo(
    new Vector3(box[0], box[1], box[2]),
    new Vector3(box[3], box[4], box[5]),
  );
  g.setVerticesData(VertexBuffer.PositionKind, pos);
  if (nor) g.setVerticesData(VertexBuffer.NormalKind, nor);
  if (uv) g.setVerticesData(VertexBuffer.UVKind, uv);
  if (col) g.setVerticesData(VertexBuffer.ColorKind, col);
  g.setIndices(idx, pos.length / 3);
  g.applyToMesh(m);
  g.clearCachedData();
  return m;
}
/** Lets the page draw a frame before going on. Hidden pages get no frames, so there it is a short wait. */
export const breath = () =>
  new Promise<void>((ok) => {
    let done = false;
    const f = () => {
      if (!done) {
        done = true;
        ok();
      }
    };
    requestAnimationFrame(() => setTimeout(f));
    setTimeout(f, 100);
  });
