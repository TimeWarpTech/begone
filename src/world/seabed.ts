// How deep the sea is where the finest height map is broken. Pure module: runs in the worker and in Node.

/**
 * `fine`: metres from the finest map; `coarse`: the same spot in a coarser one, which is right in the open sea.
 * The finest maps hold exactly 0 over wide stretches of sea; there any depth of the coarser map is better.
 * Elsewhere it only counts when it is clearly deep water.
 */
export const seaBed = (fine: number, coarse: number) => (coarse < (fine === 0 ? -1 : -50) ? coarse : fine);
