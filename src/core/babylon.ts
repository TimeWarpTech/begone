// Only the parts of Babylon.js that the game uses. Importing the whole library makes the download several times bigger.
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import '@babylonjs/core/Meshes/instancedMesh.js';
import '@babylonjs/core/Engines/Extensions/engine.multiRender.js';

export { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
export { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
export { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo.js';
export { Constants } from '@babylonjs/core/Engines/constants.js';
export { Engine } from '@babylonjs/core/Engines/engine.js';
export { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
export { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
export { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
export { SpotLight } from '@babylonjs/core/Lights/spotLight.js';
export { Effect } from '@babylonjs/core/Materials/effect.js';
export { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
export { Material } from '@babylonjs/core/Materials/material.js';
export { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
export { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
export { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
export type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
export { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
export { MultiRenderTarget } from '@babylonjs/core/Materials/Textures/multiRenderTarget.js';
export { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture.js';
export { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
export { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D.js';
export { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
export { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
export { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
export { Matrix, Quaternion, Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector.js';
export type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
export { Geometry } from '@babylonjs/core/Meshes/geometry.js';
export { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh.js';
export { Mesh } from '@babylonjs/core/Meshes/mesh.js';
export { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
export { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
export { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
export { PerfCounter } from '@babylonjs/core/Misc/perfCounter.js';
export { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js';
export { ReflectionProbe } from '@babylonjs/core/Probes/reflectionProbe.js';
export { Scene } from '@babylonjs/core/scene.js';

import '@babylonjs/core/Engines/Extensions/engine.rawTexture.js';

export { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters.js';
