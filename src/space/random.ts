// Things drawn by lot that always come out the same. Pure module.
/** A number from 0 to 1 that belongs to these two numbers. */
export const lot = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
