// The person you play: sizes, colours and the way the limbs move. Pure module, no Babylon.
// Lengths are shares of the body height, after the segment lengths of Drillis and Contini and mean body breadths of adults.
import { clamp } from '../core/math.ts';
import type { Build, HairStyle, Look, Pose, SavedLook, Swatch } from './types.ts';

export const TALL = { min: 140, max: 210, normal: 175 }; // cm
export const BUILDS: Build[] = [
  { id: 'neutral', name: 'Neutral', shoulder: 0.109, chest: 0.165, waist: 0.145, hips: 0.187, neck: 0.066 },
  { id: 'woman', name: 'Woman', shoulder: 0.103, chest: 0.156, waist: 0.134, hips: 0.198, neck: 0.06 },
  { id: 'man', name: 'Man', shoulder: 0.115, chest: 0.174, waist: 0.153, hips: 0.182, neck: 0.071 },
];
export const SKINS: Swatch[] = [
  ['Porcelain', '#f3d3bd'],
  ['Fair', '#e6b797'],
  ['Olive', '#c99a72'],
  ['Tan', '#a87450'],
  ['Brown', '#7b4f35'],
  ['Deep', '#4a2f22'],
];
export const HAIRS: [name: string, style: HairStyle][] = [
  ['Short', 'short'],
  ['Long', 'long'],
  ['Bun', 'bun'],
  ['Curly', 'curly'],
  ['None', 'none'],
];
export const HAIR_COLOURS: Swatch[] = [
  ['Black', '#17120f'],
  ['Dark brown', '#3a261a'],
  ['Light brown', '#7a5232'],
  ['Blond', '#c9a25e'],
  ['Red', '#8f3f1f'],
  ['Grey', '#9a9a98'],
];
export const LOOKS: Look = { tall: TALL.normal, build: 0, skin: 2, hair: 0, hairColour: 1, helmet: 'auto' };

/** Saved choices, with anything missing or impossible put right. */
export function lookOf(o: SavedLook = {}): Look {
  const pick = (v: unknown, list: unknown[], d: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < list.length ? v : d;
  return {
    tall:
      typeof o.tall === 'number' && Number.isFinite(o.tall)
        ? clamp(Math.round(o.tall), TALL.min, TALL.max)
        : LOOKS.tall,
    build: pick(o.build, BUILDS, LOOKS.build),
    skin: pick(o.skin, SKINS, LOOKS.skin),
    hair: pick(o.hair, HAIRS, LOOKS.hair),
    hairColour: pick(o.hairColour, HAIR_COLOURS, LOOKS.hairColour),
    helmet: o.helmet === 'on' ? 'on' : 'auto',
  };
}
/** Joints and lengths in metres for a height in metres. The sole is at 0, the crown at H. */
export const bodyOf = (H: number, build = BUILDS[0]) => ({
  H,
  ankle: 0.045 * H,
  knee: 0.285 * H,
  hip: 0.52 * H,
  waist: 0.61 * H,
  shoulder: 0.818 * H,
  chin: 0.87 * H,
  eye: 0.936 * H,
  thigh: 0.235 * H,
  shank: 0.24 * H,
  upper: 0.186 * H,
  fore: 0.146 * H,
  hand: 0.1 * H,
  foot: 0.152 * H,
  legX: 0.05 * H,
  armX: build.shoulder * H,
  helmet: 0.098 * H,
});

/**
 * Two bones that reach for a place, in the plane of walking: dy up, dz ahead, from the first joint. `bend`: 1 for a knee, -1 for an elbow.
 * Gives the turn of both joints about X. Out of reach it stretches towards it.
 */
export function reach(dy: number, dz: number, a: number, b: number, bend = 1): [hip: number, knee: number] {
  const d = clamp(Math.hypot(dy, dz), Math.abs(a - b) + 1e-4, a + b - 1e-4),
    at = Math.atan2(-dz, -dy),
    c = (x: number) => Math.acos(clamp(x, -1, 1));
  return [
    at - bend * c((a * a + d * d - b * b) / (2 * a * d)),
    bend * (Math.PI - c((a * a + b * b - d * d) / (2 * a * b))),
  ];
}
/** Where the end of the two bones is then: the reverse of reach(). */
export const tipOf = ([p, q]: number[], a: number, b: number) => [
  -a * Math.cos(p) - b * Math.cos(p + q),
  -a * Math.sin(p) - b * Math.sin(p + q),
];

/** Length of one step (m) at speed v: longer legs and higher speed make longer steps. */
export const stepLength = (v: number, H: number) => Math.min(1.1 * H, H * (0.3 + 0.085 * v));
/** Angles of all joints. phase: 2 PI for two steps; v: speed; air: off the ground. */
export function gait(phase: number, v: number, H: number, air = false): Pose {
  if (air)
    return { legs: [-0.45, 0.1], knees: [0.8, 0.45], arms: [-0.4, -0.4], elbows: [-0.5, -0.5], lean: 0.05, drop: 0 };
  const go = clamp(v / 0.6, 0, 1),
    run = clamp((v - 2) / 2.5, 0, 1),
    leg = 0.475 * H,
    A = go * Math.asin(clamp(stepLength(v, H) / 2 / leg, 0, 0.75)),
    s = Math.sin(phase),
    c = Math.cos(phase);
  const legs = [A * s, -A * s],
    knees = [-c, c].map((k) => go * (0.12 + (0.85 + 0.75 * run) * Math.max(0, k))),
    arm = go * (0.35 + 0.45 * run);
  return {
    legs,
    knees,
    arms: [-arm * s, arm * s],
    elbows: [0, 1].map(() => -0.15 - go * (0.15 + 1.1 * run)),
    lean: 0.12 * run,
    drop: leg * (1 - Math.cos(A * s)) * 0.8,
  };
}
/** Walking and running speeds in m/s. A person walks at 1.4 and runs at 5.5; arcade is quicker, so that you get somewhere. Longer legs go faster. */
export function paces(H: number, arcade: boolean) {
  const k = Math.sqrt(H / 1.75);
  return arcade ? { walk: 3 * k, run: 8 * k, swim: 2.5 } : { walk: 1.4 * k, run: 5.5 * k, swim: 1.2 };
}
