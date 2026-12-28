// One square of the OpenStreetMap map.
export const Z = 14, EXT = 4096;
const N = 2 ** Z;
/** Direction from the centre of the Earth to a spot inside a square. */
export const tileDir = (tx, ty, x, y) => { const lon = ((tx + x / EXT) / N * 2 - 1) * Math.PI, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + y / EXT) / N))), c = Math.cos(lat); return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)]; };
