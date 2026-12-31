// What every shader that draws things in the water has to know this frame: where the surface is, how it bends the view, the light and the liquid.
import type { Vector3 } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';
import type { Array4Sink } from '#underwater/types.ts';
import { BEND_UNIFORMS, SHAKES } from './bentView.ts';
import { RIPPLES } from './causticNet.ts';
import { GLOW_UNIFORMS, VEIL, VEIL_DEEP } from './liquid.ts';

/** A material, or an effect about to be used. */
type Sink = {
  setFloat(name: string, value: number): unknown;
  setVector3(name: string, value: { x: number; y: number; z: number }): unknown;
};
const xyz = ([x, y, z]: Triple) => ({ x, y, z });

export const VIEW_UNIFORMS = [
  ...new Set([
    ...BEND_UNIFORMS,
    ...GLOW_UNIFORMS,
    ...['uUp', 'uSunD', 'uSunC', 'uSkyC', 'uVeil', 'uVeilDeep', 'uLampP', 'uLampD', 'uLampOn', 'uRipple'],
  ]),
];

export class WaterView {
  /** The eye is in the water. */
  under = false;
  /** Straight up, the place of the surface over or under the eye, east and north of the patch, and the shift from drawing space to the patch. */
  up: Triple = [0, 1, 0];
  top: Triple = [0, 0, 0];
  east: Triple = [1, 0, 0];
  north: Triple = [0, 0, 1];
  shift: Triple = [0, 0, 0];
  /** How far the hollows of the waves reach under the still water, m. */
  swell = 0;
  readonly shakes = new Float32Array(SHAKES * 4);
  readonly ripples = new Float32Array(RIPPLES * 4);
  /** Towards the Sun, and the light on the sea: of the Sun, of the sky. */
  sun: Triple = [0, 1, 0];
  sunlight: Triple = [1, 1, 1];
  sky: Triple = [1, 1, 1];
  /** The liquid (liquid.ts), the light it sends, how deep the eye is, and the colour of deep water here. */
  K: Triple = [1, 1, 1];
  C: Triple = [1, 1, 1];
  glow: Triple = [0, 0, 0];
  depth = 0;
  veilDeep: Triple = VEIL_DEEP;
  lamp: { on: number; pos: Vector3; dir: Vector3 } | null = null;

  bind(to: Sink & Array4Sink) {
    to.setFloat('uWet', this.under ? 1 : 0);
    to.setFloat('uDeep', this.depth);
    to.setFloat('uSwell', this.swell);
    to.setFloat('uLampOn', this.lamp?.on ?? 0);
    to.setVector3('uLampP', this.lamp?.pos ?? xyz([0, 0, 0]));
    to.setVector3('uLampD', this.lamp?.dir ?? xyz([0, 1, 0]));
    to.setVector3('uUp', xyz(this.up));
    to.setVector3('uTop', xyz(this.top));
    to.setVector3('uPx', xyz(this.east));
    to.setVector3('uPz', xyz(this.north));
    to.setVector3('uShift', xyz(this.shift));
    to.setVector3('uSunD', xyz(this.sun));
    to.setVector3('uSunC', xyz(this.sunlight));
    to.setVector3('uSkyC', xyz(this.sky));
    to.setVector3('uSeaK', xyz(this.K));
    to.setVector3('uSeaC', xyz(this.C));
    to.setVector3('uSeaV', xyz(this.glow));
    to.setVector3('uVeil', xyz(VEIL));
    to.setVector3('uVeilDeep', xyz(this.veilDeep));
    to.setArray4('uShake', this.shakes);
    to.setArray4('uRipple', this.ripples);
  }
}
