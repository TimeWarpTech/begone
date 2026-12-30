// Small maths on plain numbers that the whole game shares. Pure module.
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** 0 below `a`, 1 above `b`, and an S-curve in between. */
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
