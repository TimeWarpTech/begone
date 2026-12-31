// Bends and tints the part of a thing that is under water, for the ordinary materials of the game: a swimmer seen from the air stands in the
// water as the floor does. A few lines in the material's own shader, the same as in reefShaders.ts.
import * as B from '#core/babylon.ts';
import type { Array4Sink } from '#underwater/types.ts';
import { BEND_GLSL } from './bentView.ts';
import { VIEW_UNIFORMS, type WaterView } from './waterView.ts';

const NAME = 'WaterBend';
/** Names of the uniforms that the shader reads. The rest of the view is left out. */
const USED = VIEW_UNIFORMS.filter((n) => !/Lamp|Ripple/.test(n) && !['uSeaC', 'uSeaV', 'uDeep'].includes(n)),
  used = new Set(USED);

class WaterBend extends B.MaterialPluginBase {
  private readonly view: WaterView;
  private readonly inWater: () => boolean;
  constructor(material: B.Material, view: WaterView, inWater: () => boolean) {
    super(material, NAME, 210, { WATERBEND: false });
    this.view = view;
    this.inWater = inWater;
    this.registerForExtraEvents = true; // or hardBindForSubMesh is never called
    this._enable(true);
  }
  getClassName() {
    return `${NAME}Plugin`;
  }
  prepareDefines(d: Parameters<B.MaterialPluginBase['prepareDefines']>[0]) {
    d.WATERBEND = true;
  }
  getUniforms() {
    return { externalUniforms: ['uBendEye', ...USED] };
  }
  hardBindForSubMesh(...[_ubo, scene, _engine, subMesh]: Parameters<B.MaterialPluginBase['hardBindForSubMesh']>) {
    const effect = subMesh.effect,
      eye = scene.activeCamera?.position;
    if (!effect || !eye) return;
    effect.setVector3('uBendEye', eye);
    const to: Array4Sink & Pick<B.Effect, 'setFloat' | 'setVector3'> = {
      setFloat: (n, v) => (used.has(n) ? effect.setFloat(n, v) : effect),
      setVector3: (n, v) => (used.has(n) ? effect.setVector3(n, v) : effect),
      setArray4: (n, v) => used.has(n) && effect.setArray4(n, v instanceof Float32Array ? Array.from(v) : v),
    };
    this.view.bind(to);
    if (!this.inWater()) effect.setFloat('uWet', 1); // then nothing is bent
  }
  getCustomCode(type: string): Record<string, string> {
    return type === 'vertex'
      ? {
          CUSTOM_VERTEX_DEFINITIONS: `uniform vec3 uBendEye; varying vec2 vWaterWay; ${BEND_GLSL}`,
          CUSTOM_VERTEX_MAIN_END: `{ float bd, bw; vec3 bp = bendView(worldPos.xyz, uBendEye, bd, bw); vWaterWay = uWet > .5 ? vec2(0.) : vec2(max(bd, 0.), bw);
if (vWaterWay.x > 0.) { gl_Position = viewProjection * vec4(bp, 1.);
#ifdef LOGARITHMICDEPTH
vFragmentDepth = 1. + gl_Position.w; gl_Position.z = log2(max(.000001, vFragmentDepth)) * logarithmicDepthConstant;
#endif
} }`,
        }
      : {
          CUSTOM_FRAGMENT_DEFINITIONS:
            'varying vec2 vWaterWay; uniform vec3 uUp, uSunD, uSunC, uSkyC, uSeaK, uVeil, uVeilDeep;',
          CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `if (vWaterWay.x > 0.) { vec3 keep = exp(-uSeaK * (vWaterWay.x + max(0., vWaterWay.y))); color.rgb = color.rgb * keep + mix(uVeil, uVeilDeep, smoothstep(2., 25., vWaterWay.x)) * (uSunC * max(0., dot(uSunD, uUp)) + uSkyC) * (1. - keep); }`,
        };
  }
}
const done = new WeakSet<B.Material>();
/** Gives these materials the bent view while `inWater` says so: a place below the level of the sea can be dry. Safe to call again. */
export function bendInWater(materials: Iterable<B.Material | null>, view: WaterView, inWater: () => boolean) {
  for (const m of materials)
    if (m instanceof B.StandardMaterial && !done.has(m)) {
      done.add(m);
      new WaterBend(m, view, inWater);
    }
}
