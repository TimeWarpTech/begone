// Impostors: things far away are drawn as one flat square with a picture taken of them before. The picture keeps only the colour, the shape
// of the surface (normals) and the depth, never the light, so the Sun of this very moment lights it.
import * as B from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import type { Triple } from '#core/types.ts';

/** A ball around a thing: its middle and radius. */
type Ball = { c: Triple; r: number };
/** The mesh that is pictured: { positions, normals, colors, indices }, y up. */
type ModelData = Pick<B.VertexData, 'positions' | 'normals' | 'colors' | 'indices'> & { uvs?: B.VertexData['uvs'] };
/** For shapes with a texture: `cut` is the alpha below which there is a hole. Corners with an alpha of 0 in their colour have no texture. */
type Cloth = { texture: B.Texture; cut: number };
type Capture = { mesh: B.Mesh; passes: B.ShaderMaterial[] };
export type ImpostorTemplate = {
  key: string;
  ready: boolean;
  material: B.ShaderMaterial;
  data: ModelData;
  cell: number;
  ball: Ball;
  cloth?: Cloth;
  job?: Capture | null;
  pictures?: B.RenderTargetTexture[];
};
type LayerOptions = { matrices: Float32Array; tints?: Float32Array; near: number; still?: boolean };

export const GRID = 8; // views along each side of the atlas
export const BAND = 0.15; // the change from mesh to picture takes this part of the switching distance

// ---------- which picture of the atlas shows a direction (the shaders below do the same) ----------
const unit = (v: Triple): Triple => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** The upper half of all directions (+y is up) folded into a square 0..1. Views from below use the horizon. */
export function hemiOctEncode([x, y, z]: Triple): [number, number] {
  y = Math.max(0, y);
  const l = Math.abs(x) + y + Math.abs(z);
  if (!l) return [0.5, 0.5];
  return [((x + z) / l) * 0.5 + 0.5, ((x - z) / l) * 0.5 + 0.5];
}
export function hemiOctDecode(u: number, v: number) {
  const a = u * 2 - 1,
    b = v * 2 - 1,
    x = (a + b) / 2,
    z = (a - b) / 2;
  return unit([x, Math.max(0, 1 - Math.abs(x) - Math.abs(z)), z]);
}
/** From the thing towards the viewer for the picture in column i, row j. The outer pictures look exactly level. */
export const cellDirection = (i: number, j: number, n = GRID) => hemiOctDecode(i / (n - 1), j / (n - 1));
/** Right and up of the picture seen from direction d. */
export function cellBasis([x, y, z]: Triple) {
  const r: Triple = x * x + z * z < 1e-8 ? [1, 0, 0] : unit([z, 0, -x]);
  return { r, u: unit([y * r[2] - z * r[1], z * r[0] - x * r[2], x * r[1] - y * r[0]]) };
}
/** The four pictures around a direction, with the part each one has in the result. */
export function atlasCells(d: Triple, n = GRID) {
  const [u, v] = hemiOctEncode(d).map((q) => clamp(q * (n - 1), 0, n - 1)),
    i = Math.min(n - 2, Math.floor(u)),
    j = Math.min(n - 2, Math.floor(v)),
    a = u - i,
    b = v - j;
  return [
    { i, j, w: (1 - a) * (1 - b) },
    { i: i + 1, j, w: a * (1 - b) },
    { i, j: j + 1, w: (1 - a) * b },
    { i: i + 1, j: j + 1, w: a * b },
  ];
}
/** How much of a thing at `dist` is already the picture: 0 is all mesh, 1 is all picture. */
export const fadeAt = (dist: number, near: number, band = BAND) => {
  const t = clamp((dist - near) / (near * band), 0, 1);
  return t * t * (3 - 2 * t);
};
/** What has to be drawn for it. Inside the band it is both, and each leaves out the pixels the other one draws. */
export const lodPick = (dist: number, near: number, band = BAND) => ({
  mesh: dist < near * (1 + band),
  impostor: dist > near,
});
export function boundingBall(p: ArrayLike<number>): Ball {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], p[i]);
    hi[i % 3] = Math.max(hi[i % 3], p[i]);
  }
  const c: Triple = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let r = 0;
  for (let i = 0; i < p.length; i += 3) r = Math.max(r, Math.hypot(p[i] - c[0], p[i + 1] - c[1], p[i + 2] - c[2]));
  return { c, r };
}

// ---------- shaders ----------
const BASIS = `vec3 rightOf(vec3 d){ return dot(d.xz, d.xz) < 1e-8 ? vec3(1.,0.,0.) : normalize(vec3(d.z, 0., -d.x)); }
vec3 cellDir(vec2 c){ vec2 e = c / (uN - 1.) * 2. - 1.; vec2 p = vec2(e.x + e.y, e.x - e.y) * .5; return normalize(vec3(p.x, max(0., 1. - abs(p.x) - abs(p.y)), p.y)); }
`;
// The interleaved gradient noise: mesh and picture use the same one, so each pixel belongs to exactly one of them.
const NOISE = `float impNoise(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }`;
const S = B.Effect.ShadersStore;
S.impcaptureVertexShader = `precision highp float; attribute vec3 position, normal; attribute vec4 color; attribute vec2 uv; uniform vec4 uBall; uniform float uN; varying vec4 vC; varying vec3 vNl; varying float vZ;
#ifdef CLOTH
attribute vec2 uv2; varying vec2 vUv;
#endif
${BASIS}void main(){ vec3 d = cellDir(uv), r = rightOf(d), u = cross(d, r), p = (position - uBall.xyz) / uBall.w, q = vec3(dot(p, r), dot(p, u), dot(p, d));
  gl_Position = vec4((uv + .5 + q.xy * .5) / uN * 2. - 1., -q.z, 1.); vC = color; vNl = normal; vZ = q.z;
#ifdef CLOTH
  vUv = uv2;
#endif
}`;
S.impcaptureFragmentShader = `precision highp float; varying vec4 vC; varying vec3 vNl; varying float vZ;
#ifdef CLOTH
uniform sampler2D uCloth; uniform float uCut; varying vec2 vUv;
#endif
void main(){ vec3 c = vC.rgb;
#ifdef CLOTH
  vec4 t = texture2D(uCloth, vUv); if (vC.a > .5) { if (t.a < uCut) discard; c *= t.rgb; }
#endif
#ifdef NORMALS
  gl_FragColor = vec4(normalize(vNl) * .5 + .5, vZ * .5 + .5);
#else
  gl_FragColor = vec4(c, 1.);
#endif
}`;
S.impostorVertexShader = `precision highp float; attribute vec3 position; attribute vec4 tint;
#ifdef INSTANCES
attribute vec4 world0, world1, world2, world3;
#endif
uniform mat4 world, viewProjection; uniform vec4 uBall; uniform vec3 uEye; uniform float uN, uNear, uBand;
varying vec3 vP, vW, vAxis, vTint; varying vec4 vCell; varying vec2 vMix; varying vec3 vX, vY, vZa; varying float vFade, vFD;
${BASIS}void main(){
#ifdef INSTANCES
  mat4 M = world * mat4(world0, world1, world2, world3);
#else
  mat4 M = world;
#endif
  vec3 s = vec3(length(M[0].xyz), length(M[1].xyz), length(M[2].xyz)); vFade = smoothstep(uNear, uNear * (1. + uBand), distance(M[3].xyz, uEye));
  if (vFade <= 0. || s.x * s.y * s.z <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; } // still a mesh, or taken away
  mat3 Q = mat3(M[0].xyz / s.x, M[1].xyz / s.y, M[2].xyz / s.z); vec3 C = (M * vec4(uBall.xyz, 1.)).xyz, d = ((uEye - C) * Q) / s; d.y = max(d.y, 0.); d = normalize(d + vec3(0., 1e-5, 0.));
  vec3 r = rightOf(d), u = cross(d, r); vP = r * position.x + u * position.y; vec4 w = M * vec4(uBall.xyz + vP * uBall.w, 1.); vW = w.xyz; vAxis = mat3(M) * (d * uBall.w);
  vec2 p = d.xz / (abs(d.x) + d.y + abs(d.z)), g = clamp((vec2(p.x + p.y, p.x - p.y) * .5 + .5) * (uN - 1.), 0., uN - 1.), c = min(floor(g), vec2(uN - 2.)); vCell = vec4(c, 0., 0.); vMix = g - c;
  vX = Q[0] / s.x; vY = Q[1] / s.y; vZa = Q[2] / s.z; vTint = tint.rgb; gl_Position = viewProjection * w; vFD = 1. + gl_Position.w; }`;
// The light is the one StandardMaterial gives the mesh: Sun, sky from above and ground from below, then fog.
S.impostorFragmentShader = `#extension GL_EXT_frag_depth : enable
precision highp float; uniform sampler2D uAlbedo, uNormals; uniform mat4 viewProjection;
uniform vec3 uEye, uSunDir, uSun, uUp, uSky, uGround, uEmissive, uFog; uniform float uN, uFogDensity, uLog, uLinear; uniform vec2 uFogLies;
varying vec3 vP, vW, vAxis, vTint; varying vec4 vCell; varying vec2 vMix; varying vec3 vX, vY, vZa; varying float vFade, vFD;
${BASIS}${NOISE}
// Fog lies on the ground: its mean on the way to something that stands higher or lower. The same formula as fogT in shaders.js.
float thins(float up){ if (uFogLies.y <= 0.) return 1.; float a = uFogLies.x, b = max(0., a + up * uFogLies.y); return abs(b - a) < .02 ? exp(-.5 * (a + b)) : (exp(-a) - exp(-b)) / (b - a); }
void take(vec2 c, float k, inout vec4 a, inout vec4 n){ vec3 d = cellDir(c), r = rightOf(d), u = cross(d, r); vec2 q = clamp(vec2(dot(vP, r), dot(vP, u)), -1., 1.), at = (c + .5 + q * .5) / uN; a += texture2D(uAlbedo, at) * k; n += texture2D(uNormals, at) * k; }
void main(){ if (impNoise() >= vFade) discard; vec2 c = floor(vCell.xy + .5); vec4 a = vec4(0.), n = vec4(0.);
  take(c, (1. - vMix.x) * (1. - vMix.y), a, n); take(c + vec2(1., 0.), vMix.x * (1. - vMix.y), a, n); take(c + vec2(0., 1.), (1. - vMix.x) * vMix.y, a, n); take(c + vec2(1.), vMix.x * vMix.y, a, n);
  if (a.a < .4) discard; vec3 nl = n.rgb / a.a * 2. - 1.; vec3 N = normalize(vX * nl.x + vY * nl.y + vZa * nl.z), at = vW + vAxis * (n.a / a.a * 2. - 1.);
  vec3 light = uSun * max(0., dot(N, uSunDir)) + mix(uGround, uSky, dot(N, uUp) * .5 + .5), col = clamp(light + uEmissive, 0., 1.) * a.rgb / a.a * vTint;
  col = mix(uFog, col, clamp(exp(-distance(at, uEye) * uFogDensity * thins(dot(at - uEye, uUp))), 0., 1.)); if (uLinear > .5) col = pow(col, vec3(2.2)); gl_FragColor = vec4(col, 1.);
  gl_FragDepthEXT = log2(max(1e-6, 1. + (viewProjection * vec4(at, 1.)).w)) * uLog; }`;

// ---------- the mesh side of the change ----------
// The band is part of the class: Babylon asks for the shader code while the plugin is still being made.
const fades = new Map<number, ReturnType<typeof fadeClass>>(),
  fading = new WeakSet<B.Material>();
const fadeClass = (Base: typeof B.MaterialPluginBase, band: number) =>
  class extends Base {
    constructor(material: B.Material) {
      super(material, 'ImpostorFade', 200, { IMPFADE: false });
      this.registerForExtraEvents = true;
      this._enable(true);
    } // without the flag hardBindForSubMesh is never called
    getClassName() {
      return 'ImpostorFadePlugin';
    }
    prepareDefines(d: Parameters<B.MaterialPluginBase['prepareDefines']>[0]) {
      d.IMPFADE = true;
    }
    getUniforms() {
      return { externalUniforms: ['impFade'] };
    }
    hardBindForSubMesh(...[_ubo, scene, _engine, subMesh]: Parameters<B.MaterialPluginBase['hardBindForSubMesh']>) {
      const e = scene.activeCamera?.position;
      if (e) subMesh.effect?.setFloat4('impFade', e.x, e.y, e.z, (subMesh.getMesh() as B.Mesh).impostorNear || 1e30);
    }
    getCustomCode(type: string): Record<string, string> {
      const f = band.toFixed(4);
      return type === 'vertex'
        ? {
            CUSTOM_VERTEX_DEFINITIONS: 'uniform vec4 impFade; varying float vImpFade;',
            CUSTOM_VERTEX_MAIN_END: `vImpFade = smoothstep(impFade.w, impFade.w * (1. + ${f}), distance(finalWorld[3].xyz, impFade.xyz)); if (vImpFade >= 1.) gl_Position = vec4(2., 2., 2., 1.);`,
          }
        : {
            CUSTOM_FRAGMENT_DEFINITIONS: `varying float vImpFade; ${NOISE}`,
            CUSTOM_FRAGMENT_MAIN_BEGIN: 'if (vImpFade > 0. && impNoise() < vImpFade) discard;',
          };
    }
  };
/** Lets meshes of this material melt away where their pictures take over. Set `mesh.impostorNear` (metres) on each one that has pictures. Call it right after the material is made.
 * False when babylon.js does not export MaterialPluginBase: then the mesh must simply be switched off at the distance. */
export function fadeMaterial(
  material: B.Material,
  band = BAND,
  Base: typeof B.MaterialPluginBase | undefined = B.MaterialPluginBase,
) {
  if (!Base) return false;
  if (!fading.has(material)) {
    fading.add(material);
    if (!fades.has(band)) fades.set(band, fadeClass(Base, band));
    const Fade = fades.get(band) as ReturnType<typeof fadeClass>;
    new Fade(material);
  }
  return true;
}

// ---------- pictures and the squares that show them ----------
export class Impostors {
  scene: B.Scene;
  sun: B.DirectionalLight;
  sky: B.HemisphericLight;
  grid: number;
  band: number;
  templates = new Map<string, ImpostorTemplate>();
  /** Templates whose pictures are still to be taken. */
  waiting: ImpostorTemplate[] = [];
  layers = new Set<B.Mesh>();
  /** `sun` is the DirectionalLight, `sky` the HemisphericLight that light the meshes. */
  constructor(
    scene: B.Scene,
    { sun, sky }: { sun: B.DirectionalLight; sky: B.HemisphericLight },
    { grid = GRID, band = BAND } = {},
  ) {
    this.scene = scene;
    this.sun = sun;
    this.sky = sky;
    this.grid = grid;
    this.band = band;
  }

  /** Takes pictures of `data` ({ positions, normals, colors, indices }, y up) under the name `key`. It does so again only when another `data` comes under that name.
   * `cell`: pixels of one picture. `emissive`: the same as the mesh material has. The pictures are taken in update(), when the shaders are ready. */
  template(
    key: string,
    data: ModelData,
    { cell = 64, emissive = [0, 0, 0], cloth }: { cell?: number; emissive?: Triple; cloth?: Cloth } = {},
  ) {
    const old = this.templates.get(key);
    if (old?.data === data) return old;
    const ball = boundingBall(data.positions ?? []);
    ball.r *= 1.06;
    const T: ImpostorTemplate = old ?? { key, ready: false, material: this._material(key, emissive), data, cell, ball };
    if (!old) this.templates.set(key, T);
    T.data = data;
    T.cell = cell;
    T.cloth = cloth;
    T.ball = ball;
    T.material.setVector4('uBall', new B.Vector4(...T.ball.c, T.ball.r));
    if (!this.waiting.includes(T)) this.waiting.push(T);
    return T;
  }
  /** Drops something whose pictures could not be taken yet, before its texture goes. True if it did. */
  forget(key: string) {
    const T = this.templates.get(key);
    if (!T || T.ready) return false;
    this.templates.delete(key);
    this.waiting = this.waiting.filter((q) => q !== T);
    T.job?.mesh.dispose();
    for (const m of T.job?.passes ?? []) m.dispose();
    T.material.dispose();
    return true;
  }
  ready(key: string) {
    return !!this.templates.get(key)?.ready;
  }
  _material(key: string, emissive: Triple) {
    const m = new B.ShaderMaterial(
      'impostor-' + key,
      this.scene,
      { vertex: 'impostor', fragment: 'impostor' },
      {
        attributes: ['position', 'tint'],
        uniforms: [
          'world',
          'viewProjection',
          'uBall',
          'uEye',
          'uN',
          'uNear',
          'uBand',
          'uSunDir',
          'uSun',
          'uUp',
          'uSky',
          'uGround',
          'uEmissive',
          'uFog',
          'uFogDensity',
          'uFogLies',
          'uLog',
          'uLinear',
        ],
        samplers: ['uAlbedo', 'uNormals'],
      },
    );
    m.backFaceCulling = false;
    m.setFloat('uN', this.grid);
    m.setFloat('uBand', this.band);
    m.setVector3('uEmissive', new B.Vector3(...emissive));
    m.onBindObservable.add((mesh) => m.getEffect()?.setFloat('uNear', (mesh as B.Mesh).impostorNear ?? 0));
    return m;
  }

  /** One draw call of pictures. `matrices` is the thin instance buffer of the meshes (it may be the very same array), `tints` four numbers for each, `near` where they start to show.
   * With `still` the buffers never change; otherwise write into them and call commit(). Put `position` where the meshes have theirs. */
  layer(key: string, { matrices, tints, near, still = false }: LayerOptions) {
    const T = this.templates.get(key);
    if (!T) throw new Error(`No pictures of ${key}`);
    const m = new B.Mesh('impostors-' + key, this.scene),
      v = new B.VertexData(),
      n = matrices.length / 16;
    v.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
    v.indices = [0, 1, 2, 0, 2, 3];
    v.applyToMesh(m);
    m.material = T.material;
    m.impostorNear = near;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = m.doNotSyncBoundingInfo = true;
    m.thinInstanceSetBuffer('matrix', matrices, 16, still);
    m.thinInstanceSetBuffer('tint', tints ?? new Float32Array(n * 4).fill(1), 4, still);
    m.setEnabled(false);
    m.template = T;
    this.layers.add(m);
    m.onDisposeObservable.add(() => this.layers.delete(m));
    return m;
  }
  /** Shows the first `count` of a layer whose buffers were written again. */
  commit(mesh: B.Mesh, count: number, tinted = true) {
    const on = count > 0 && !!mesh.template?.ready;
    mesh.setEnabled(on);
    if (!on) return;
    mesh.thinInstanceCount = count;
    mesh.thinInstanceBufferUpdated('matrix');
    if (tinted) mesh.thinInstanceBufferUpdated('tint');
  }

  /** Takes at most one set of pictures, and hands the light of this moment to the squares. Call before the scene is drawn. */
  update() {
    if (this.waiting.length && this.scene.activeCamera) this._capture(this.waiting[0]);
    const { scene, sun, sky } = this,
      cam = scene.activeCamera;
    if (!cam || !this.layers.size) return;
    const dir = sun.direction.normalizeToNew().scaleInPlace(-1),
      k = sun.isEnabled() ? sun.intensity : 0,
      s = sun.diffuse,
      d = sky.diffuse,
      g = sky.groundColor,
      i = sky.intensity,
      up = sky.direction.normalizeToNew();
    for (const T of this.templates.values()) {
      const m = T.material;
      m.setVector3('uEye', cam.position);
      m.setVector3('uSunDir', dir);
      m.setVector3('uUp', up);
      m.setColor3('uSun', new B.Color3(s.r * k, s.g * k, s.b * k));
      m.setColor3('uSky', new B.Color3(d.r * i, d.g * i, d.b * i));
      m.setColor3('uGround', new B.Color3(g.r * i, g.g * i, g.b * i));
      m.setColor3('uFog', scene.fogColor);
      const F = scene.fogLies;
      m.setFloat('uFogDensity', F ? F.most : scene.fogEnabled && scene.fogMode ? scene.fogDensity : 0);
      m.setVector2('uFogLies', new B.Vector2(F?.a ?? 0, F?.per ?? 0));
      m.setFloat('uLog', 1 / Math.log2(cam.maxZ + 1));
      m.setFloat('uLinear', scene.imageProcessingConfiguration.applyByPostProcess ? 1 : 0);
    }
  }

  _capture(T: ImpostorTemplate) {
    if (!T.job) {
      const { positions: P, normals: N, colors: C, indices: I, uvs: U } = T.data;
      if (!P || !N || !I) throw new Error(`Nothing to picture: ${T.key}`);
      const n = this.grid,
        views = n * n,
        verts = P.length / 3,
        pos = new Float32Array(P.length * views),
        nor = new Float32Array(N.length * views),
        col = new Float32Array(verts * 4 * views),
        uv = new Float32Array(verts * 2 * views),
        uv2 = T.cloth && U ? new Float32Array(U.length * views) : null,
        idx = new Uint32Array(I.length * views);
      for (let k = 0; k < views; k++) {
        pos.set(P, k * P.length);
        nor.set(N, k * N.length);
        if (U) uv2?.set(U, k * U.length);
        if (C) col.set(C, k * verts * 4);
        else col.fill(1, k * verts * 4, (k + 1) * verts * 4);
        for (let q = 0; q < verts; q++) uv.set([k % n, (k / n) | 0], (k * verts + q) * 2);
        for (let q = 0; q < I.length; q++) idx[k * I.length + q] = I[q] + k * verts;
      }
      const mesh = new B.Mesh('impcapture', this.scene),
        v = new B.VertexData();
      Object.assign(v, { positions: pos, normals: nor, colors: col, uvs: uv, uvs2: uv2, indices: idx });
      v.applyToMesh(mesh);
      mesh.alwaysSelectAsActiveMesh = mesh.doNotSyncBoundingInfo = true;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      const passes = [false, true].map((normals) => {
        const material = new B.ShaderMaterial(
          'impcapture',
          this.scene,
          { vertex: 'impcapture', fragment: 'impcapture' },
          {
            attributes: ['position', 'normal', 'color', 'uv', ...(uv2 ? ['uv2'] : [])],
            uniforms: ['uBall', 'uN', 'uCut'],
            samplers: uv2 ? ['uCloth'] : [],
            defines: [...(normals ? ['#define NORMALS'] : []), ...(uv2 ? ['#define CLOTH'] : [])],
          },
        );
        material.backFaceCulling = false;
        material.fogEnabled = false;
        material.setVector4('uBall', new B.Vector4(...T.ball.c, T.ball.r));
        material.setFloat('uN', n);
        if (uv2 && T.cloth) material.setTexture('uCloth', T.cloth.texture).setFloat('uCut', T.cloth.cut);
        return material;
      });
      T.job = { mesh, passes };
    }
    const { mesh, passes } = T.job;
    if (T.cloth && !T.cloth.texture.isReady()) return;
    if (!passes.map((m) => m.isReady(mesh)).every(Boolean)) return; // the shaders are still being built
    const size = this.grid * T.cell,
      pictures = passes.map((material, k) => {
        const t: B.RenderTargetTexture = new B.RenderTargetTexture(`impostor-${T.key}-${k}`, size, this.scene, true);
        t.wrapU = t.wrapV = B.Texture.CLAMP_ADDRESSMODE;
        t.clearColor = new B.Color4(0, 0, 0, 0);
        t.samples = 4;
        t.renderList = [mesh];
        t.setMaterialForRendering(mesh, material);
        mesh.material = material;
        mesh.setEnabled(true);
        t.render();
        mesh.setEnabled(false);
        return t;
      });
    T.pictures?.forEach((t) => {
      t.dispose();
    });
    T.pictures = pictures;
    T.material.setTexture('uAlbedo', pictures[0]).setTexture('uNormals', pictures[1]);
    T.ready = true;
    mesh.dispose();
    for (const m of passes) m.dispose();
    T.job = null;
    this.waiting.shift();
  }

  dispose() {
    for (const m of [...this.layers]) m.dispose();
    for (const T of this.templates.values()) {
      T.pictures?.forEach((t) => {
        t.dispose();
      });
      T.material.dispose();
      T.job?.mesh.dispose();
      T.job?.passes.forEach((m) => {
        m.dispose();
      });
    }
    this.templates.clear();
    this.waiting.length = 0;
  }
}
