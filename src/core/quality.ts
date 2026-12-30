// How much the game draws. `Q` holds the level in use; everything reads it live, except what is marked "at start".
import type { Engine } from './babylon.ts';

export type CloudQuality = { steps: number; light: number; scale: number; shadow: number };
type BaseLevel = {
  name: string;
  pixels: number;
  dpr: number;
  samples: number;
  bloom: boolean;
  shadow: number;
  shadowEvery: number;
  casters: number;
  split: number;
  props: number;
  grove: number;
  lod: number;
  ring: number;
  lite: boolean;
  big: boolean;
  shops: number;
  small: number;
  cars: number;
  tex: number;
  clouds: CloudQuality | null;
};
export type Level = BaseLevel & { scale: number; fxaa: boolean };
export type Quality = Level & { street: number; sky: number };

declare global {
  interface Navigator {
    /** In GB; only some browsers tell it. */
    deviceMemory?: number;
  }
}

const BASE_LEVELS: BaseLevel[] = [
  {
    name: 'low',
    pixels: 0.95e6,
    dpr: 1,
    samples: 1,
    bloom: false,
    shadow: 1024,
    shadowEvery: 2,
    casters: 0,
    split: 0.95,
    props: 420,
    grove: 600,
    lod: 70,
    ring: 1,
    lite: true,
    big: false,
    shops: 14,
    small: 130,
    cars: 14,
    tex: 0,
    clouds: null,
  },
  {
    name: 'medium',
    pixels: 1.7e6,
    dpr: 1.25,
    samples: 1,
    bloom: true,
    shadow: 1024,
    shadowEvery: 1,
    casters: 40,
    split: 1.15,
    props: 750,
    grove: 1000,
    lod: 150,
    ring: 2,
    lite: false,
    big: false,
    shops: 30,
    small: 240,
    cars: 32,
    tex: 1,
    clouds: { steps: 48, light: 4, scale: 0.5, shadow: 512 },
  },
  {
    name: 'high',
    pixels: 4e6,
    dpr: 1.5,
    samples: 2,
    bloom: true,
    shadow: 2048,
    shadowEvery: 1,
    casters: 60,
    split: 1.4,
    props: 950,
    grove: 1500,
    lod: 300,
    ring: 2,
    lite: false,
    big: true,
    shops: 48,
    small: 340,
    cars: 54,
    tex: 2,
    clouds: { steps: 64, light: 6, scale: 0.5, shadow: 512 },
  },
  {
    name: 'ultra',
    pixels: 8.3e6,
    dpr: 2,
    samples: 4,
    bloom: true,
    shadow: 4096,
    shadowEvery: 1,
    casters: 110,
    split: 1.7,
    props: 1400,
    grove: 2400,
    lod: 450,
    ring: 2,
    lite: false,
    big: true,
    shops: 48,
    small: 520,
    cars: 60,
    tex: 2,
    clouds: { steps: 96, light: 6, scale: 0.6, shadow: 1024 },
  },
];
// `scale` 0 lets the level choose the sharpness; otherwise it is a part of the screen's own pixels.
const REST = { scale: 0, fxaa: false };
export const LEVELS: Level[] = BASE_LEVELS.map((l) => ({ ...REST, ...l }));
export const Q: Quality = { ...LEVELS[1], street: 1024, sky: 1024 };
/** Takes a level, and on top of it what the player chose by hand. */
export const use = (i: number, own?: Partial<Quality>) => Object.assign(Q, LEVELS[i], own);
/** What fills the world. Everything can be switched off; `cars` is how many of the usual number drive. */
export const World = {
  cars: 1,
  parked: true,
  trains: true,
  trams: true,
  planes: true,
  ships: true,
  craft: true,
  life: true,
  trees: true,
  signs: true,
  rain: true,
  fog: 1,
  tides: true,
  aurora: true,
  cityGlow: true,
  volcanoes: true,
  marsDust: 0,
  titanRain: 0,
  whiteSpot: 0,
  sunView: 0,
  meteors: 1,
};

/** A first guess from the graphics card and the processor. The game corrects it while you play. */
export function guess(engine: Pick<Engine, 'getGlInfo'>) {
  const card = (engine.getGlInfo?.().renderer ?? '').toLowerCase(),
    cores = navigator.hardwareConcurrency || 4,
    memory = navigator.deviceMemory || 8;
  if (
    /swiftshader|llvmpipe|software|basic render|mali|adreno|powervr|gma|hd graphics|\buhd\b/.test(card) ||
    cores <= 2 ||
    memory <= 2
  )
    return 0;
  if (matchMedia('(pointer: coarse)').matches) return 0; // phones and tablets: little memory, and they get hot
  const strong = /rtx|radeon rx|radeon pro|geforce gtx 1[06-9]|\barc\b|apple m\d/.test(card);
  return strong && cores >= 8 && memory >= 8 ? 2 : cores <= 4 || memory <= 4 ? Math.min(1, strong ? 1 : 0) : 1;
}

/** Keeps the game smooth: lowers the sharpness first, then the level, and carefully goes back up when there is room. */
export class Governor {
  level: number;
  top: number;
  extra = 1;
  apply: () => void;
  bad = 0;
  good = 0;
  n = 0;
  t = 0;
  since = 0;
  locked = false;
  raised = 99;
  constructor(level: number, apply: () => void) {
    this.level = level;
    this.top = level;
    this.apply = apply;
  }
  rest() {
    this.n = this.t = this.bad = this.good = 0;
    this.since = 0;
  }
  frame(ms: number) {
    this.since += ms;
    if (this.since < 4000 || ms > 400) return;
    this.n++;
    this.t += ms;
    if (this.t < 2500) return;
    const fps = (this.n / this.t) * 1000;
    this.n = this.t = 0;
    this.raised++;
    if (fps < 45) {
      this.good = 0;
      if (fps < 28 && this.level > 0) {
        this.level--;
        this.extra = 1;
        this.bad = 0;
        this.locked ||= this.raised < 6;
        this.apply();
        return;
      }
      if (++this.bad < 2) return;
      this.bad = 0;
      if (this.raised < 6) this.locked = true;
      if (this.extra < 1.3) this.extra *= 1.15;
      else if (this.level > 0) {
        this.level--;
        this.extra = 1;
      } else if (this.extra < 2) this.extra *= 1.15;
      else return;
      this.apply();
    } else {
      this.bad = 0;
      if (fps < 57 || this.locked || ++this.good < 8) return;
      this.good = 0;
      if (this.extra > 1.01) this.extra = Math.max(1, this.extra / 1.15);
      else if (this.level < this.top) this.level++;
      else return;
      this.raised = 0;
      this.apply();
    }
  }
}
