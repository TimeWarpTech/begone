// Mesh building that the airframe, the hangar ships and the engines share.
import { Mesh, MeshBuilder, RawTexture, type Scene, Texture, TransformNode, VertexData } from '../core/babylon.ts';
import { mat } from '../world/models.js';
import { panelTexels } from './shipLayout.ts';
import type { GridData, Vec3 } from './types.ts';

/** Joins the parts into one mesh. */
export function mergeParts(parts: Mesh[]): Mesh {
  const m = Mesh.MergeMeshes(parts, true, true);
  if (!m) throw new Error('nothing to merge');
  return m;
}

/** A mesh called 'part' from the points and triangles of a grid. */
export function gridMesh(scene: Scene, d: GridData) {
  const m = new Mesh('part', scene),
    v = new VertexData(),
    normals: number[] = [];
  VertexData.ComputeNormals(d.positions, d.indices, normals);
  Object.assign(v, d, { normals });
  v.applyToMesh(m);
  return m;
}

/** A 256 texel texture of panel seams (panelTexels). */
export function panelTexture(scene: Scene, step: number, seam: number, spread: number) {
  const t = RawTexture.CreateRGBATexture(
    panelTexels(256, step, seam, spread),
    256,
    256,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  t.anisotropicFilteringLevel = 8;
  return t;
}

/** The faint jets of the lift thrusters, one under each point: a cone below a node, off until it is used. */
export function liftJets(scene: Scene, root: TransformNode, points: Vec3[]) {
  const glow = mat(scene, 'vtolJet', '#000000', { emit: '#8fc4ff', alpha: 0.35 });
  return points.map(([x, y, z]) => {
    const n = new TransformNode('jet', scene);
    n.parent = root;
    n.position.set(x, y, z);
    const c = MeshBuilder.CreateCylinder(
      'jet',
      { height: 1, diameterTop: 0.95, diameterBottom: 0.25, tessellation: 16, cap: Mesh.NO_CAP },
      scene,
    );
    c.parent = n;
    c.position.y = -0.5;
    c.material = glow;
    n.setEnabled(false);
    return n;
  });
}
