// Volumetric clouds around the Earth: a march at reduced size laid over the picture, and a shadow map as the Sun sees them.
// The low layer of the flat sky gives way to it near the ground; from 30 to 100 km up the flat shell comes back.

import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
import { asker } from '../core/ask.ts';
import {
  Constants,
  type Effect,
  type Material,
  MaterialPluginBase,
  Mesh,
  MultiRenderTarget,
  RawTexture3D,
  RenderTargetTexture,
  type Scene,
  type ShaderMaterial,
  StandardMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  VertexData,
} from '../core/babylon.ts';
import { clamp } from '../core/math.ts';
import { Q } from '../core/quality.ts';
import { toTriple } from '../core/triple.ts';
import type { Triple } from '../core/types.ts';
import { cloudMaterials, earthAir, earthSky, tex } from '../world/shaders.js';
import { liveCover, orbitBlend, shadowFrame, wrap01 } from './cloudMath.ts';
import { CLOUD_SHADE_GLSL } from './cloudShaders.ts';
import { dot, errorText } from './shared.ts';
import type { CloudNoise, CloudNoiseRequest, Conditions, SkyHome } from './types.ts';

const SHADOW_KM = 60,
  OFFSTAGE = 0x40000000;
const airMaterials: ShaderMaterial[] = earthAir,
  skyMaterials: ShaderMaterial[] = earthSky;

/** What the weather tells the clouds each frame. */
type CloudState = { centre: Vector3; now: Conditions; drift: Vector3 };
/** The camera of the picture before, to carry it over to this one. */
type PreviousView = { c: Triple; F: Vector3; R: Vector3; U: Vector3 };

/** Cloud shadow on the objects that use the library's own material: ship, people, cars, trees. */
class CloudShadePlugin extends MaterialPluginBase {
  clouds: Clouds;
  constructor(material: Material, clouds: Clouds) {
    super(material, 'CloudShade', 180, { CLOUDSHADE: false });
    this.clouds = clouds;
    this.registerForExtraEvents = true;
    this._enable(true);
  }
  getClassName() {
    return 'CloudShadePlugin';
  }
  prepareDefines(d: MaterialDefines) {
    d.CLOUDSHADE = true;
  }
  getUniforms() {
    return { externalUniforms: ['uShX', 'uShY', 'uShP', 'uShQ', 'uShCam'] };
  }
  getSamplers(s: string[]) {
    s.push('uVolSh');
  }
  hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, _engine: unknown, subMesh: SubMesh) {
    const c = this.clouds,
      e: Effect | null = subMesh.effect,
      camera = scene.activeCamera;
    if (!c || !e || !camera) return;
    e.setVector4('uShX', c.shX);
    e.setVector4('uShY', c.shY);
    e.setVector4('uShP', c.shP);
    e.setVector4('uShQ', c.shQ);
    const p = camera.globalPosition;
    e.setFloat4('uShCam', p.x, p.y, p.z, 0);
    e.setTexture('uVolSh', c.shadow ?? tex(scene));
  }
  getCustomCode(type: string) {
    return type === 'fragment'
      ? {
          CUSTOM_FRAGMENT_DEFINITIONS: `uniform vec4 uShCam;\n${CLOUD_SHADE_GLSL}`,
          CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `{ float cs = volShade((vPositionW - uShCam.xyz) * .001); diffuseBase *= mix(1., cs, .7);
#ifdef SPECULARTERM
  specularBase *= cs;
#endif
}`,
        }
      : null;
  }
}

export class Clouds {
  scene: Scene;
  home: SkyHome;
  off: boolean;
  on = false;
  blend = 0;
  frame = 0;
  dressed = new WeakSet<Material>();
  count = -1;
  targets: MultiRenderTarget[] = [];
  shadow: RenderTargetTexture | null = null;
  noise: RawTexture3D[] | null = null;
  state: CloudState | null = null;
  prev: PreviousView | null = null;
  shX = new Vector4();
  shY = new Vector4();
  shP = new Vector4();
  shQ = new Vector4();
  vol = new Vector4();
  told = -1;
  toldSky = -1;
  asked?: boolean;
  key?: string;
  map?: ReturnType<typeof shadowFrame>;
  // Not there with ?clouds=old: then nothing ever asks for the picture.
  mats!: ReturnType<typeof cloudMaterials>;
  marchQuad!: Mesh;
  shadowQuad!: Mesh;
  comp!: Mesh;
  constructor(scene: Scene, home: SkyHome) {
    const off = new URLSearchParams(globalThis.location?.search).get('clouds') === 'old';
    this.scene = scene;
    this.home = home;
    this.off = off;
    if (off) return;
    this.mats = cloudMaterials(scene, home.def);
    home.materials.push(this.mats.march, this.mats.shadow);
    const quad = (name: string, material: ShaderMaterial, layer?: number) => {
      const m = new Mesh(name, scene),
        v = new VertexData();
      v.positions = [-1, -1, 0, 3, -1, 0, -1, 3, 0];
      v.indices = [0, 1, 2];
      v.applyToMesh(m);
      m.material = material;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      m.doNotSyncBoundingInfo = true;
      if (layer) m.layerMask = layer;
      return m;
    };
    this.marchQuad = quad('cloudMarch', this.mats.march, OFFSTAGE);
    this.shadowQuad = quad('cloudShadow', this.mats.shadow, OFFSTAGE);
    this.comp = quad('cloudComposite', this.mats.comp);
    this.comp.alphaIndex = 3.5;
    this.comp.setEnabled(false);
    scene.onBeforeRenderObservable.add(() => this._render());
  }
  /** Called by the weather each frame: where the planet is drawn, and what the sky holds. `on` is false away from the Earth. */
  update(on: boolean, focus: Vector3, now: Conditions, drift: Vector3) {
    if (!this.off) this.state = on ? { centre: this.home.pos.subtract(focus), now, drift } : null;
  }
  /** The noise takes a few seconds, on another thread; until then the flat clouds stay. */
  _noise() {
    if (this.asked) return;
    this.asked = true;
    const worker = new Worker(new URL('./cloudWorker.ts', import.meta.url), { type: 'module' }),
      n = 128;
    asker<CloudNoiseRequest, CloudNoise>(worker)({ n })
      .then((d) => {
        const make = (v: Uint8Array, s: number) => {
          const t = new RawTexture3D(
            v,
            s,
            s,
            s,
            Constants.TEXTUREFORMAT_R,
            this.scene,
            true,
            false,
            Texture.TRILINEAR_SAMPLINGMODE,
          );
          t.wrapU = t.wrapV = t.wrapR = Texture.WRAP_ADDRESSMODE;
          return t;
        };
        const noise = [make(d.base, n), make(d.detail, 32)];
        this.noise = noise;
        for (const m of [this.mats.march, this.mats.shadow]) {
          m.setTexture('uBase3', noise[0]);
          m.setTexture('uDet3', noise[1]);
        }
      })
      .catch((e) => console.warn('Cloud noise:', errorText(e)))
      .finally(() => worker.terminate());
  }
  _targets(w: number, h: number, size: number) {
    const key = `${w}x${h}:${size}`;
    if (key === this.key) return;
    this.key = key;
    this.prev = null;
    for (const t of this.targets) t.dispose();
    this.shadow?.dispose();
    const scene = this.scene;
    this.targets = [0, 1].map((i) => {
      const t = new MultiRenderTarget(`cloud${i}`, { width: w, height: h }, 2, scene, {
        types: [Constants.TEXTURETYPE_HALF_FLOAT, Constants.TEXTURETYPE_HALF_FLOAT],
        samplingModes: [Texture.BILINEAR_SAMPLINGMODE, Texture.BILINEAR_SAMPLINGMODE],
        generateMipMaps: false,
        generateDepthBuffer: false,
      });
      t.renderList = [this.marchQuad];
      for (const q of t.textures) q.wrapU = q.wrapV = Texture.CLAMP_ADDRESSMODE;
      return t;
    });
    this.shadow = new RenderTargetTexture(
      'cloudShadowMap',
      size,
      scene,
      false,
      true,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      false,
    );
    this.shadow.wrapU = this.shadow.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.shadow.renderList = [this.shadowQuad];
    this.toldSky = -1;
  }
  /** Gives the shared uniforms to the materials that read them. */
  _tell() {
    if (this.told !== earthAir.length) {
      this.told = earthAir.length;
      for (const m of airMaterials) m.setVector4('uVol', this.vol);
    }
    if (this.toldSky !== earthSky.length) {
      this.toldSky = earthSky.length;
      for (const m of skyMaterials) {
        m.setVector4('uShX', this.shX);
        m.setVector4('uShY', this.shY);
        m.setVector4('uShP', this.shP);
        m.setVector4('uShQ', this.shQ);
        m.setTexture('uVolSh', this.shadow ?? tex(this.scene));
      }
    }
    // Materials made since the last look get the shadow too, before they are first drawn.
    const all = this.scene.materials;
    if (all.length !== this.count) {
      this.count = all.length;
      for (const m of all)
        if (!this.dressed.has(m)) {
          this.dressed.add(m);
          if (m instanceof StandardMaterial && !m.disableLighting)
            try {
              new CloudShadePlugin(m, this);
            } catch (e) {
              console.warn('Cloud shade', m.name, errorText(e));
            }
        }
    }
  }
  _owns(t: RenderTargetTexture) {
    const targets: RenderTargetTexture[] = this.targets;
    return targets.includes(t) || t === this.shadow;
  }
  _stop() {
    this.vol.set(0, 0, 0, 0);
    this.shQ.set(0, 0, 0, 0);
    this.blend = 0;
    this.prev = null;
    if (this.on) {
      this.on = false;
      this.comp.setEnabled(false);
      this.scene.customRenderTargets = this.scene.customRenderTargets.filter((t) => !this._owns(t));
    }
  }
  _render() {
    const q = Q.clouds,
      S = this.state,
      camera = this.scene.activeCamera;
    this._tell();
    if (!q || !S || !camera) return this._stop();
    const cam = camera.globalPosition,
      c: Triple = [(cam.x - S.centre.x) / 1000, (cam.y - S.centre.y) / 1000, (cam.z - S.centre.z) / 1000],
      r = Math.hypot(...c),
      R = this.home.def.R / 1000,
      h = r - R,
      blend = orbitBlend(h);
    if (blend <= 0) return this._stop();
    this._noise();
    if (!this.noise) return this._stop();
    const engine = this.scene.getEngine(),
      W = engine.getRenderWidth(),
      H = engine.getRenderHeight();
    this._targets(Math.max(2, Math.round(W * q.scale)), Math.max(2, Math.round(H * q.scale)), q.shadow);
    this._tell();
    const up = toTriple(c.map((x) => x / r)),
      N = S.now,
      known = N.cover >= 0,
      base = known ? N.base : 1.5,
      thick = known ? Math.max(0.5, N.thick) : 1,
      cover = known ? liveCover(N.low, N.mid) : 0.5,
      sunV = this.home.light ?? this.home.sun,
      sun: Triple = [sunV.x, sunV.y, sunV.z];
    const frame = this.frame++,
      now = this.targets[frame % 2],
      old = this.targets[(frame + 1) % 2];
    const tan = Math.tan(camera.fov / 2),
      F = camera.getDirection(new Vector3(0, 0, 1)),
      U = camera.getDirection(new Vector3(0, 1, 0)).scale(tan),
      Rt = camera.getDirection(new Vector3(1, 0, 0)).scale((tan * W) / H);
    const D: Triple = [S.drift.x, S.drift.y, S.drift.z],
      off = (tile: number, k = 1) => new Vector3(...toTriple(c.map((x, i) => wrap01(x - D[i] * k, tile)))),
      P = this.prev,
      moved: Triple = P ? toTriple(c.map((x, i) => x - P.c[i])) : [0, 0, 0],
      jumped = !P || Math.hypot(...moved) > 3;
    this.vol.set(blend, 0, 0, 0);
    const layer = new Vector4(base, thick, cover, known ? 1 : 0),
      upV = new Vector3(...up);
    for (const m of [this.mats.march, this.mats.shadow]) {
      m.setVector3('uUp', upV);
      m.setFloat('uCamH', h);
      m.setVector3('uSun', sunV);
      m.setVector4('uLayer', layer);
      m.setVector3('uOffA', off(7.5));
      m.setVector3('uOffD', off(1.1, 1.3));
      m.setVector3('uOffW', off(61));
      m.setVector4('uVol', this.vol);
    }
    const march = this.mats.march;
    march.setVector3('uRayF', F);
    march.setVector3('uRayR', Rt);
    march.setVector3('uRayU', U);
    march.setVector3('uPrevF', P?.F ?? F);
    march.setVector3('uPrevR', P?.R ?? Rt);
    march.setVector3('uPrevU', P?.U ?? U);
    march.setVector3('uDelta', new Vector3(...moved));
    march.setVector4('uVolQ', new Vector4(q.steps, q.light, frame % 32, jumped ? 1 : 0.12));
    march.setTexture('uHist', old.textures[0]);
    march.setTexture('uHistD', old.textures[1]);
    const comp = this.mats.comp;
    comp.setTexture('uVolC', now.textures[0]);
    comp.setTexture('uVolD', now.textures[1]);
    comp.setVector2('uRes', new Vector2(W, H));
    comp.setVector3('uRayF', F);
    comp.setVector3('uRayR', Rt);
    comp.setVector3('uRayU', U);
    this.prev = { c, F, R: Rt, U };
    // The shadow map lies across the sun, around the point of the cloud base over your head. Every other picture is enough.
    const redo = frame % 2 === 0 || !this.map || jumped;
    if (redo) {
      this.map = shadowFrame(sun, toTriple(c.map((x, i) => x + up[i] * (base - h))), SHADOW_KM, q.shadow);
      const s = this.mats.shadow,
        at = toTriple(this.map.centre.map((x, i) => x - c[i]));
      s.setVector3('uShO', new Vector3(...at));
      s.setVector3('uShU', new Vector3(...this.map.u).scaleInPlace(SHADOW_KM));
      s.setVector3('uShV', new Vector3(...this.map.v).scaleInPlace(SHADOW_KM));
    }
    // Made in the first picture: `redo` is true while there is none.
    const map = this.map as ReturnType<typeof shadowFrame>,
      at = toTriple(map.centre.map((x, i) => x - c[i])),
      { u, v } = map,
      k = 1 / SHADOW_KM;
    this.shX.set(u[0] * k, u[1] * k, u[2] * k, 0.5 - dot(at, u) * k);
    this.shY.set(v[0] * k, v[1] * k, v[2] * k, 0.5 - dot(at, v) * k);
    this.shP.set(up[0], up[1], up[2], h - base);
    this.shQ.set(1 / thick, 1 - cover * 0.6, blend * 0.92 * clamp(dot(sun, up) / 0.07), 0);
    const list = this.scene.customRenderTargets.filter((t) => !this._owns(t));
    if (redo) list.push(this.shadow as RenderTargetTexture);
    list.push(now);
    this.scene.customRenderTargets = list;
    this.on = true;
    this.blend = blend;
    this.comp.setEnabled(true);
  }
}
