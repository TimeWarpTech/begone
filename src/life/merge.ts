import { Mesh } from '../core/babylon.ts';

/** Makes one mesh out of several and throws the parts away. */
export function merge(parts: Mesh[]): Mesh {
  const merged = Mesh.MergeMeshes(parts, true, true);
  if (!merged) throw new Error('The meshes could not be merged');
  return merged;
}
