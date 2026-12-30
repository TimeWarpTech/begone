// The world modules still give plain lists of numbers: these make them into triples.
import type { Axes, Triple } from './types.ts';

export const toTriple = ([x, y, z]: ArrayLike<number> & Iterable<number>): Triple => [x, y, z];
export const toAxes = ([x, y, z]: (ArrayLike<number> & Iterable<number>)[]): Axes => [
  toTriple(x),
  toTriple(y),
  toTriple(z),
];
