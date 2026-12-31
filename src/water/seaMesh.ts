// Meshes of the undersea world, all in the frame of the reef and seen from above as from below.
import { Mesh, type Scene, type ShaderMaterial, type TransformNode, VertexData } from '#core/babylon.ts';
import type { ShapeGeometry } from '#underwater/types.ts';
import { BOTH } from './ocean.ts';

type Shape = { positions: Float32Array; normals: Float32Array; indices: Uint32Array; colors?: Float32Array };
export function seaMesh(scene: Scene, name: string, g: Shape, material: ShaderMaterial, root: TransformNode) {
  const m = new Mesh(name, scene),
    v = new VertexData();
  v.positions = g.positions;
  v.normals = g.normals;
  v.indices = g.indices;
  if (g.colors) v.colors = g.colors;
  v.applyToMesh(m);
  m.material = material;
  m.parent = root;
  m.isPickable = false;
  m.layerMask = BOTH;
  return m;
}
/** A shape that is drawn in many copies: switched off until it has places. */
export function copiesOf(scene: Scene, name: string, g: ShapeGeometry, material: ShaderMaterial, root: TransformNode) {
  const m = seaMesh(scene, name, g, material, root);
  m.setVerticesData('flex', g.flex, false, 1);
  m.setVerticesData('along', g.along, false, 1);
  m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
  m.setEnabled(false);
  return m;
}
/** Level ground so deep that only the colour of the water is left of it: what is seen where no bed is near enough. */
export function deepSheet(wide: number, cells: number) {
  const n = cells + 1,
    positions = new Float32Array(n * n * 3),
    normals = new Float32Array(n * n * 3),
    colors = new Float32Array(n * n * 4).fill(1),
    indices = new Uint32Array(cells * cells * 6);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      positions.set([(i / cells - 0.5) * wide, 0, (j / cells - 0.5) * wide], (j * n + i) * 3);
      normals[(j * n + i) * 3 + 1] = 1;
      const q = j * n + i;
      if (i < cells && j < cells) indices.set([q, q + n, q + 1, q + 1, q + n, q + n + 1], (j * cells + i) * 6);
    }
  return { positions, normals, colors, indices };
}
