// Small environment cube for shiny things (ship, glass, visor, vehicles). It is painted from a few colours, the scene is never drawn again.
import * as B from '../core/babylon.ts'; // a namespace, so the pure functions also load in Node

import { clamp, smooth } from '../core/math.ts';
import { toTriple } from '../core/triple.ts';
import type { Triple } from '../core/types.ts';
import { dot, mix } from './shared.ts';

export const SIZE = 32,
  DISC = 0.06; // texels per face side, angle of the Sun disc in radians (wider than real, or it falls between texels)

/** `f` for red, green and blue, in that order. */
const rgb = (f: (i: number) => number) => toTriple([0, 1, 2].map(f));
export type SkyInput = {
  up: Triple;
  sunDir: Triple;
  h?: number;
  R?: number;
  air?: Triple | null;
  thick?: number;
  sun?: Triple;
  star?: Triple;
  open?: number;
  over?: number;
  ground?: Triple;
  dim?: number;
};
export type SkyEnv = {
  up: Triple;
  sunDir: Triple;
  dip: number;
  world: number;
  thick: number;
  zenith: Triple;
  horizon: Triple;
  glow: Triple;
  ground: Triple;
  limb: Triple;
  disc: Triple;
};

/** Colours of the surroundings. All vectors are [x,y,z] or [r,g,b].
 * up, sunDir: unit, world. h, R: height and world radius in km (R = 0: no world below). air: amb of the atmosphere (null: no air). thick: 0 space..1 ground.
 * sun: light left after the air (sunColor in main). star: colour of the star. open: free part of the Sun. over: under clouds. ground: albedo. dim: caves, tunnels, water. */
export function skyEnv({
  up,
  sunDir,
  h = 0,
  R = 0,
  air = null,
  thick = 0,
  sun = [1, 1, 1],
  star = [1, 1, 1],
  open = 1,
  over = 0,
  ground = [0.2, 0.19, 0.16],
  dim = 1,
}: SkyInput): SkyEnv {
  const mu = dot(up, sunDir),
    day = smooth(-0.14, 0.35, mu),
    dusk = smooth(-0.18, 0, mu) * (1 - smooth(0.02, 0.35, mu)),
    light = open * 0.93 + 0.07,
    k = air ? thick : 0;
  const a = air ?? [0, 0, 0],
    grey = (a[0] + a[1] + a[2]) / 3,
    cloud = over * 0.8,
    sky = (c: number, i: number) => mix(c, grey * 2.2, cloud) * day * light * k * star[i];
  const zenith = rgb((i) => sky(a[i] * [1.1, 1.4, 1.8][i], i) + 0.008);
  const horizon = rgb((i) => sky(mix(a[i] * 2, grey * 3, 0.45), i) + 0.012);
  const glow = rgb((i) => dusk * k * light * (1 - cloud) * star[i] * [1, 0.45, 0.18][i] * (0.35 + 0.65 * sun[i])); // warm side of sunset and dawn
  const lit = rgb(
    (i) =>
      ground[i] *
      (sun[i] * star[i] * Math.max(0, mu) * open * (1 - cloud * 0.6) * 1.3 +
        0.35 * day * light * (air ? 1 : 0.2) +
        0.03),
  );
  // The horizon drops as you climb; far away the world below shrinks to nothing.
  const dip = R > 0 ? Math.acos(clamp(R / (R + Math.max(0, h)))) : Math.PI / 2;
  const limb: Triple = air && R > 0 ? rgb((i) => a[i] * 1.8 * day * light * (1 - k) * star[i]) : [0, 0, 0]; // thin bright air seen from above
  const disc = rgb((i) => sun[i] * star[i] * open * (1 - over) * dim);
  const d = (c: Triple) => toTriple(c.map((v) => v * dim));
  return {
    up: [...up],
    sunDir: [...sunDir],
    dip: R > 0 ? dip : Math.PI / 2,
    world: R > 0 ? 1 : 0,
    thick: k,
    zenith: d(zenith),
    horizon: d(horizon),
    glow: d(glow),
    ground: d(lit),
    limb: d(limb),
    disc,
  };
}

/** Colour seen in unit direction `dir`. */
export function envColor(dir: Triple, env: SkyEnv, out: Triple = [0, 0, 0]) {
  const { up, sunDir, dip } = env,
    y = dot(dir, up),
    cs = dot(dir, sunDir),
    el = Math.asin(Math.max(-1, Math.min(1, y))) + dip; // height above the horizon line
  const sky = env.world ? smooth(-0.04, 0.04, el) : 1,
    high = clamp(el / (Math.PI / 2)) ** 0.45;
  // Sunward side: the direction and the Sun, both flattened onto the horizon.
  const mu = dot(up, sunDir),
    flat = Math.sqrt(Math.max(1e-6, (1 - y * y) * (1 - mu * mu))),
    side = clamp(0.5 + (0.5 * (cs - y * mu)) / flat);
  const near = Math.exp(-Math.abs(el) * 4) * (0.15 + 0.85 * side * side * side),
    rim = Math.exp(-Math.abs(el - 0.03) * 18);
  const ang = Math.acos(Math.max(-1, Math.min(1, cs))),
    disc = (1 - smooth(DISC * 0.7, DISC * 1.4, ang)) * 8 + Math.exp(-ang * 9) * (0.12 + 0.3 * env.thick);
  const haze = env.thick * Math.exp(Math.min(0, el) * 7); // distant ground fades into the air
  for (let i = 0; i < 3; i++) {
    const above = mix(env.horizon[i], env.zenith[i], high) + env.glow[i] * near + env.disc[i] * disc;
    const below = env.world ? mix(env.ground[i], env.horizon[i] + env.glow[i] * near, haze) : 0;
    out[i] = mix(below, above, sky) + env.limb[i] * rim;
  }
  return out;
}

/** Direction of texel (s, t in -1..1) on a cube face, in WebGL face order +X -X +Y -Y +Z -Z. */
export function faceDir(face: number, s: number, t: number, out: Triple = [0, 0, 0]) {
  const v =
      face === 0
        ? [1, -t, -s]
        : face === 1
          ? [-1, -t, s]
          : face === 2
            ? [s, 1, t]
            : face === 3
              ? [s, -1, -t]
              : face === 4
                ? [s, -t, 1]
                : [-s, -t, -1],
    l = Math.hypot(...v);
  for (let i = 0; i < 3; i++) out[i] = v[i] / l;
  return out;
}

/** Did the surroundings change enough to paint again? */
const COLOURS = ['zenith', 'horizon', 'glow', 'ground', 'limb', 'disc'] as const;
export function changed(a: SkyEnv | null, b: SkyEnv) {
  if (!a || a.world !== b.world || Math.abs(a.dip - b.dip) > 0.015 || Math.abs(a.thick - b.thick) > 0.03) return true;
  if (dot(a.up, b.up) < 0.9998 || dot(a.sunDir, b.sunDir) < 0.9998) return true; // about 1 degree
  return COLOURS.some((n) => b[n].some((v, i) => Math.abs(v - a[n][i]) > 0.012 + 0.03 * a[n][i]));
}

// Per material name (vehicle names lose their 'ride' prefix): [facing strength, edge strength, fresnel power, tint].
type Shine = [face: number, edge: number, power: number, tint?: Triple];
/** A material that can show the cube. */
type Shiny = B.Material &
  Partial<Pick<B.StandardMaterial, 'disableLighting' | 'reflectionTexture' | 'reflectionFresnelParameters'>>;
export const SHINE: Record<string, Shine> = {
  glass: [0.3, 1, 3],
  visor: [0.55, 1, 2, [1, 0.72, 0.35]],
  hull: [0.07, 0.4, 3],
  wingMat: [0.07, 0.4, 3],
  hullDark: [0.08, 0.35, 3],
  trim: [0.07, 0.35, 3],
  paint: [0.1, 0.55, 3],
  stripe: [0.08, 0.4, 3],
  steel: [0.35, 0.75, 2],
  dark: [0.03, 0.2, 4],
  suit: [0.004, 0.035, 4],
  suitDark: [0.004, 0.03, 4],
  suitTrim: [0.01, 0.08, 4], // cloth: hardly any sky in it
};

export class EnvProbe {
  faces: Float32Array[];
  env: SkyEnv | null;
  done: WeakSet<Shiny>;
  cube: B.RawCubeTexture;
  constructor(scene: B.Scene) {
    this.faces = Array.from({ length: 6 }, () => new Float32Array(SIZE * SIZE * 4));
    this.env = null;
    this.done = new WeakSet();
    this.cube = new B.RawCubeTexture(
      scene,
      this.faces,
      SIZE,
      B.Constants.TEXTUREFORMAT_RGBA,
      B.Constants.TEXTURETYPE_FLOAT,
      false,
      false,
      scene.getEngine().getCaps().textureFloatLinearFiltering
        ? B.Constants.TEXTURE_BILINEAR_SAMPLINGMODE
        : B.Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    ); // not every graphics card can smooth full floats
  }
  /** Gives the cube to every known material on these meshes. Safe to call again. */
  attach(meshes: { material: B.Material | null }[]) {
    for (const q of meshes) if (q.material) this.apply(q.material);
  }
  apply(material: Shiny, shine: Shine | undefined = SHINE[material.name.replace(/^ride/, '')]) {
    if (!shine || material.disableLighting || this.done.has(material)) return;
    this.done.add(material);
    const [face, edge, power, tint = [1, 1, 1]] = shine,
      c = (k: number) => new B.Color3(tint[0] * k, tint[1] * k, tint[2] * k);
    material.reflectionTexture = this.cube;
    material.reflectionFresnelParameters = new B.FresnelParameters({
      leftColor: c(edge),
      rightColor: c(face),
      power,
      bias: 0,
    }); // left is the grazing colour
  }
  /** Takes the inputs of skyEnv. Paints only when something changed noticeably; returns true then. */
  update(input: SkyInput) {
    const env = skyEnv(input);
    if (!changed(this.env, env)) return false;
    this.env = env;
    const d: Triple = [0, 0, 0],
      c: Triple = [0, 0, 0];
    this.faces.forEach((data, face) => {
      for (let y = 0, i = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++, i += 4) {
          envColor(faceDir(face, ((x + 0.5) / SIZE) * 2 - 1, ((y + 0.5) / SIZE) * 2 - 1, d), env, c);
          data[i] = c[0];
          data[i + 1] = c[1];
          data[i + 2] = c[2];
          data[i + 3] = 1;
        }
    });
    this.cube.update(this.faces, B.Constants.TEXTUREFORMAT_RGBA, B.Constants.TEXTURETYPE_FLOAT, false);
    return true;
  }
}
