// What things are made of: how they glint and how much sky they mirror. No Babylon import here, it only sets values on the materials it is given.
import { type EnvProbe, SHINE } from '#atmosphere/envProbe.ts';
import type { Color3, Material } from '#core/babylon.ts';
import type { Triple } from '#core/types.ts';

type Look = { spec: number; rough: number; f0: number | Triple; env: number };
/** A material that can be given a look: a StandardMaterial has all of these. */
type Glossy = Material & { specularColor?: Color3; specularPower?: number; disableLighting?: boolean };

// spec: strength of the Sun highlight. rough: 0 mirror .. 1 chalk. f0: light mirrored when facing it (a colour for coloured metals).
// env: sky mirrored at a grazing angle, 0 = none. Facing it shows env * f0.
const c = (spec: number, rough: number, f0: number | Triple, env: number): Look => ({ spec, rough, f0, env });
export const CLASSES: Record<string, Look> = {
  carPaint: c(0.5, 0.16, 0.05, 0.55),
  trafficPaint: c(0.4, 0.18, 0.04, 0.35), // traffic: one material also covers tyres and windows, so less
  aeroPaint: c(0.35, 0.22, 0.05, 0.4),
  paint: c(0.25, 0.2, 0.04, 0.35),
  paintedMetal: c(0.22, 0.3, 0.04, 0.2),
  composite: c(0.22, 0.25, 0.04, 0.3),
  glass: c(1, 0.13, 0.04, 1),
  visor: c(1, 0.15, [1, 0.72, 0.35], 1),
  goldFoil: c(0.8, 0.3, [1, 0.77, 0.34], 0.8),
  steel: c(0.6, 0.22, 0.56, 0.75),
  galvanized: c(0.4, 0.45, 0.5, 0.35),
  spacecraft: c(0.4, 0.3, 0.2, 0.4),
  solar: c(0.7, 0.15, 0.05, 0.6),
  ice: c(0.3, 0.2, 0.02, 0.6),
  plastic: c(0.18, 0.35, 0.04, 0.25),
  rubber: c(0.06, 0.75, 0.04, 0.05),
  fabric: c(0.05, 0.85, 0.03, 0.05),
  wood: c(0.08, 0.6, 0.04, 0.1),
  wall: c(0.05, 0.8, 0.04, 0.08),
  stone: c(0.04, 0.9, 0.04, 0),
  matte: c(0.03, 0.95, 0.03, 0),
};

/** Material names used by the game (vehicle names without their 'ride' prefix). Glowing lamps and flames are left out on purpose. */
export const MATERIALS: Record<string, string> = {
  hull: 'aeroPaint',
  wingMat: 'aeroPaint',
  hullDark: 'composite',
  trim: 'paint',
  glass: 'glass',
  visor: 'visor',
  suit: 'fabric',
  suitDark: 'rubber',
  suitTrim: 'plastic',
  paint: 'carPaint',
  stripe: 'paint',
  steel: 'steel',
  dark: 'rubber',
  wick: 'wood',
  gore: 'fabric',
  chute: 'fabric',
  carPaint: 'trafficPaint',
  parkedPaint: 'trafficPaint',
  trainPaint: 'paintedMetal',
  craft: 'spacecraft',
  mover: 'paintedMetal',
  signpole: 'galvanized',
  sign: 'paintedMetal',
  shop: 'wall',
  prop: 'matte',
  fur: 'matte',
  meteor: 'stone',
  ice: 'ice',
};
/** Names of single parts, for when a model gives each of them its own material. */
export const PART_CLASS: Record<string, string> = {
  window: 'glass',
  canopy: 'glass',
  windscreen: 'glass',
  tyre: 'rubber',
  wheel: 'rubber',
  bumper: 'plastic',
  rim: 'steel',
  strut: 'steel',
  engine: 'steel',
  solar: 'solar',
  panel: 'solar',
  foil: 'goldFoil',
  mirror: 'goldFoil',
  sail: 'fabric',
  bench: 'wood',
  rock: 'stone',
  brick: 'wall',
  roof: 'paintedMetal',
};

const own = <T>(o: Record<string, T>, k: string) => (Object.hasOwn(o, k) ? o[k] : null),
  base = (name: string) => name.replace(/^ride/, '');
/** Class of a material or part name, or null. */
export const classOf = (name: string) => own(MATERIALS, base(name)) ?? own(PART_CLASS, base(name));
/** Blinn-Phong power of a roughness. */
export const power = (rough: number) => Math.min(256, Math.max(2, Math.round(2 / (rough * rough) - 2)));
const tintOf = (f0: number | Triple): Triple => (Array.isArray(f0) ? f0 : [1, 1, 1]);
/** [facing, edge, fresnel power, tint] as EnvProbe.apply wants it, or null for matte things. A low power keeps the mirroring near the rim. */
export function shineOf({ f0, env }: Look): [number, number, number, Triple] | null {
  if (!env) return null;
  const tint = tintOf(f0);
  return [env * (Array.isArray(f0) ? Math.max(...f0) : f0), env, 0.5, tint];
}

/** Gives a StandardMaterial the look of a class. Names that envProbe knows keep its sky values. Safe to call again. Returns false if left alone. */
export function applyClass(
  material: Glossy,
  cls = classOf(material.name),
  probe: Pick<EnvProbe, 'apply'> | null = null,
) {
  const k = cls ? own(CLASSES, cls) : null;
  if (!k || !material.specularColor || material.disableLighting) return false;
  const t = tintOf(k.f0);
  material.specularColor.set(t[0] * k.spec, t[1] * k.spec, t[2] * k.spec);
  material.specularPower = power(k.rough);
  const shine = own(SHINE, base(material.name)) ?? shineOf(k);
  if (probe && shine) probe.apply(material, shine);
  return true;
}
/** Every material the game knows, for example dress(scene.materials, probe). Shader materials and unknown names stay as they are. */
export function dress(materials: Glossy[], probe: Pick<EnvProbe, 'apply'>) {
  for (const m of materials) applyClass(m, undefined, probe);
}
