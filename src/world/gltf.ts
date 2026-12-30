// Reads model files (.glb). The reader itself is big, so it is only downloaded with the first model. Its materials are not used:
// the game paints models with its own, which saves the graphics card new shader programs.
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {
  type AbstractMesh,
  type BaseTexture,
  Mesh,
  Scene,
  type StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import { type ModelData, toScreen } from './modelData.ts';

/** All corners of one node that share one material, in metres from the origin of the model: x right, y up, z forward. */
export type ModelPart = {
  /** The names of the node and of all it hangs on. */
  nodes: string[];
  material: string;
  color: Triple;
  texture: Texture | null;
  data: ModelData;
  /** Where the node has its own origin. */
  pivot: Triple;
};

export async function loadParts(scene: Scene, url: string): Promise<ModelPart[]> {
  const [{ LoadAssetContainerAsync }, { PBRMaterial }] = await Promise.all([
    import('@babylonjs/core/Loading/sceneLoader.js'),
    import('@babylonjs/core/Materials/PBR/pbrMaterial.js'),
    import('@babylonjs/loaders/glTF/2.0/glTFLoader.js'),
    import('@babylonjs/loaders/glTF/2.0/Extensions/EXT_texture_webp.js'),
  ]);
  // Reads into a scene of its own: the reader changes the light settings of every material around it, and all shaders of the game would be built again.
  const desk = new Scene(scene.getEngine(), { virtual: true });
  try {
    const box = await LoadAssetContainerAsync(url, desk, {
      pluginExtension: '.glb',
      pluginOptions: { gltf: { useSRGBBuffers: false } },
    });
    const parts = partsOf(box.meshes, PBRMaterial, scene);
    box.dispose();
    if (!parts.length) throw new Error(`Nothing in ${url}`);
    return parts;
  } finally {
    desk.dispose();
  }
}

/** The same picture on the graphics card, for a material of the game. */
function shared(scene: Scene, from: BaseTexture | null | undefined) {
  const inner = from?.getInternalTexture();
  if (!inner) return null;
  const t = new Texture(null, scene);
  inner.incrementReferences();
  t._texture = inner;
  return t;
}
function partsOf(meshes: AbstractMesh[], Pbr: typeof PBRMaterial, scene: Scene) {
  const parts: ModelPart[] = [];
  for (const m of meshes) {
    const positions = m.getVerticesData('position'),
      normals = m.getVerticesData('normal'),
      indices = m.getIndices();
    if (!positions || !normals || !indices) continue;
    // The reader turns the model into the game's left-handed axes with the matrix of its root. The order of the corners stays right.
    const W = m.computeWorldMatrix(true),
      n = positions.length / 3,
      p = new Vector3(),
      P = new Float32Array(n * 3),
      N = new Float32Array(n * 3),
      paint = m.getVerticesData('color'),
      C = new Float32Array(n * 4).fill(1),
      size = paint ? paint.length / n : 0;
    for (let i = 0; i < n; i++) {
      Vector3.TransformCoordinatesFromFloatsToRef(
        positions[i * 3],
        positions[i * 3 + 1],
        positions[i * 3 + 2],
        W,
        p,
      ).toArray(P, i * 3);
      Vector3.TransformNormalFromFloatsToRef(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2], W, p);
      p.normalize().toArray(N, i * 3);
      if (paint) for (let k = 0; k < 3; k++) C[i * 4 + k] = toScreen(paint[i * size + k]);
    }
    const nodes: string[] = [];
    for (let q: typeof m.parent = m; q; q = q.parent) nodes.push(q.name);
    const o = m.getAbsolutePosition(),
      look = m.material instanceof Pbr ? m.material : null,
      c = look?.albedoColor;
    parts.push({
      nodes,
      material: m.material?.name ?? '',
      color: c ? [toScreen(c.r), toScreen(c.g), toScreen(c.b)] : [1, 1, 1],
      texture: shared(scene, look?.albedoTexture),
      data: {
        positions: P,
        normals: N,
        colors: C,
        uvs: Float32Array.from(m.getVerticesData('uv') ?? new Float32Array(n * 2)),
        indices: Uint32Array.from(indices),
      },
      pivot: [o.x, o.y, o.z],
    });
  }
  return parts;
}

/** A mesh with the shape of `data`. */
export function meshOf(scene: Scene, name: string, d: ModelData, material: StandardMaterial) {
  const m = new Mesh(name, scene);
  // Short indices, like the simple shapes have: long ones would mean another shader program.
  const indices = d.positions.length / 3 < 65536 ? Uint16Array.from(d.indices) : d.indices;
  Object.assign(new VertexData(), d, { indices }).applyToMesh(m);
  m.material = material;
  m.isPickable = false;
  m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
  return m;
}

/** One copy of a shape on the graphics card, drawn at many places. */
export class Crowd {
  readonly mesh: Mesh;
  readonly at: Float32Array;
  readonly tint: Float32Array;
  private n = 0;
  constructor(scene: Scene, name: string, data: ModelData, material: StandardMaterial, most: number) {
    this.mesh = meshOf(scene, name, data, material);
    this.at = new Float32Array(most * 16);
    this.tint = new Float32Array(most * 4).fill(1);
    this.mesh.setEnabled(false);
    this.mesh.thinInstanceSetBuffer('matrix', this.at, 16, false);
    this.mesh.thinInstanceSetBuffer('color', this.tint, 4, false);
  }
  clear() {
    this.n = 0;
  }
  /** One more copy, at matrix `i` of `from`. */
  add(from: Float32Array, i: number, tint?: ArrayLike<number>) {
    if (this.n * 16 >= this.at.length) return;
    for (let k = 0; k < 16; k++) this.at[this.n * 16 + k] = from[i * 16 + k];
    if (tint) for (let k = 0; k < 3; k++) this.tint[this.n * 4 + k] = tint[k];
    this.n++;
  }
  /** Hands the places to the graphics card. With `on` false they are only prepared. */
  commit(on = true) {
    this.mesh.setEnabled(on && this.n > 0);
    if (!this.n) return;
    this.mesh.thinInstanceCount = this.n;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('color');
  }
  hide() {
    this.mesh.setEnabled(false);
  }
  /** Is its shader built? Only sure after a commit() of at least one copy. */
  get ready() {
    return this.n > 0 && this.mesh.isReady(true, true);
  }
  dispose() {
    this.mesh.dispose();
  }
}
