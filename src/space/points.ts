// Stars and other points of light: square pictures of four corners each, and their colours.

import type { Scene } from '#core/babylon.ts';
import { Mesh, VertexData } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { ShadedMesh } from '#underwater/types.ts';
import { shader } from '#world/shaders.ts';

/** The corners and triangles of `n` squares. */
export const quads = (n: number) => {
  const uv = new Float32Array(n * 8),
    idx = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++) {
    uv.set([-1, -1, 1, -1, -1, 1, 1, 1], i * 8);
    idx.set(
      [0, 1, 2, 2, 1, 3].map((k) => k + i * 4),
      i * 6,
    );
  }
  return { uv, idx };
};
/** Room for `n` points of light whose places and colours change. */
export function pointLights(scene: Scene, name: string, n: number) {
  const mesh = new Mesh(name, scene) as ShadedMesh,
    d = new VertexData(),
    { uv, idx } = quads(n),
    pos = new Float32Array(n * 12),
    col = new Float32Array(n * 16);
  d.positions = pos;
  d.colors = col;
  d.uvs = uv;
  d.indices = idx;
  d.applyToMesh(mesh, true);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.hasVertexAlpha = false;
  mesh.alphaIndex = 0;
  mesh.material = shader(scene, 'farlight', ['uDim'], [], { blend: 'add', attributes: ['position', 'uv', 'color'] });
  return { mesh, pos, col };
}
/** The colour of a star from its colour index (B-V). */
export const starTint = (ci: number): Triple => {
  const w = Math.min(1, Math.max(0, (ci + 0.3) / 1.9));
  return w < 0.4 ? [0.68 + w * 0.8, 0.8 + w * 0.45, 1] : [1, 0.98 - (w - 0.4) * 0.55, 1 - (w - 0.4) * 1.05];
};
