// What the two drawings of the sea (oceanScene and nearSea) and the dive build alike.
import {
  Constants,
  Mesh,
  RawTexture,
  type Scene,
  type ShaderMaterial,
  Texture,
  Vector3,
  VertexData,
} from '../core/babylon.ts';
import type { Array4Sink } from '../underwater/types.ts';
import type { CarveUniforms, PackedSea, SurfArrays, SurfMirror } from './types.ts';

/** A grid at the places xs by zs. Every vertex has `gap`, the size of the cells around it. */
export function gridMesh(
  name: string,
  scene: Scene,
  xs: number[],
  zs: number[],
  height: (x: number, z: number) => number,
  withNormals = false,
) {
  const w = xs.length,
    pos = new Float32Array(w * zs.length * 3),
    gap = new Float32Array(w * zs.length),
    ind = new Uint32Array((w - 1) * (zs.length - 1) * 6);
  let n = 0;
  for (let j = 0; j < zs.length; j++)
    for (let i = 0; i < w; i++) {
      const q = j * w + i;
      pos.set([xs[i], height(xs[i], zs[j]), zs[j]], q * 3);
      gap[q] = Math.max(
        (xs[Math.min(w - 1, i + 1)] - xs[Math.max(0, i - 1)]) / 2,
        (zs[Math.min(zs.length - 1, j + 1)] - zs[Math.max(0, j - 1)]) / 2,
      );
      if (i < w - 1 && j < zs.length - 1) {
        ind.set([q, q + 1, q + w, q + 1, q + w + 1, q + w], n);
        n += 6;
      }
    }
  const mesh = new Mesh(name, scene),
    data = new VertexData();
  data.positions = pos;
  data.indices = ind;
  if (withNormals) {
    const normals = new Float32Array(pos.length);
    VertexData.ComputeNormals(pos, ind, normals);
    if (normals[1] < 0) for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
    data.normals = normals;
  }
  data.applyToMesh(mesh);
  mesh.setVerticesData('gap', gap, false, 1);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  return mesh;
}

/** A square float texture, held at its edges. */
export function floatTexture(scene: Scene, data: Float32Array, size: number, sampling = Texture.NEAREST_SAMPLINGMODE) {
  const t = RawTexture.CreateRGBATexture(data, size, size, scene, false, false, sampling, Constants.TEXTURETYPE_FLOAT);
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  return t;
}

/** The waves of this frame and the hollows of the breakers, for a material that has OCEAN_GLSL and BREAKER_CARVE_GLSL. */
export function setWaveUniforms(material: ShaderMaterial, u: PackedSea, carve: CarveUniforms) {
  const arrays: Array4Sink = material;
  arrays.setArray4('uOwA', u.A);
  arrays.setArray4('uOwB', u.B);
  material.setArray3('uOwRef', u.ref);
  material.setVector4('uOwDir', { x: u.dir[0], y: u.dir[1], z: u.windDir[0], w: u.windDir[1] });
  material.setVector4('uOwGamma', { x: u.gamma[0], y: u.gamma[1], z: u.gamma[2], w: u.gamma[3] });
  arrays.setArray4('uBrkA', carve.uBrkA);
  arrays.setArray4('uBrkB', carve.uBrkB);
  arrays.setArray4('uBrkC', carve.uBrkC);
  material.setFloat('uBrkN', carve.uBrkN);
}

/** The main thread's copy of a surf simulation of n cells a side, m foam cells a side. */
export function surfMirror(n: number, m: number, cell: number, x0: number, z0: number): SurfMirror {
  const packed: SurfArrays = { state: new Float32Array(n * n * 4), foam: new Uint8Array(m * m * 4) };
  return {
    n,
    m,
    cell,
    x0,
    z0,
    version: 0,
    packed,
    pack() {
      return this.packed;
    },
  };
}

/** East and north on the planet at the direction d. */
export function tangentFrame(d: Vector3) {
  const e = new Vector3(-d.z, 0, d.x).normalize(),
    n = Vector3.Cross(e, d).normalize();
  if (n.y < 0) n.scaleInPlace(-1);
  return { e, n };
}
