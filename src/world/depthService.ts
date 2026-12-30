// Measured depths near the coasts, where the height tiles of the game hold nothing: the global mosaic of NOAA's
// National Centers for Environmental Information. Reading the answer is pure; only `measuredDepths` asks the network.
const SERVICE = 'https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic/ImageServer';
const HALF = 20037508.342789244;
/** One answer covers a tile of this zoom: about 20 km, one point every 75 m. */
export const DEPTH_ZOOM = 11;

export type Grid = { width: number; height: number; data: Float32Array };

/** West, south, east and north of a map tile, in the metres of web mercator. */
export function boxOf(z: number, x: number, y: number) {
  const side = (2 * HALF) / 2 ** z;
  return [-HALF + x * side, HALF - (y + 1) * side, -HALF + (x + 1) * side, HALF - y * side];
}

/** A TIFF of 32-bit floats in pieces, without compression, as the service sends it. Anything else gives null. */
export function readFloatGrid(buf: ArrayBuffer): Grid | null {
  const b = new DataView(buf);
  if (buf.byteLength < 8 || b.getUint16(0) !== 0x4949 || b.getUint16(2, true) !== 42) return null;
  const tags = new Map<number, { type: number; count: number; at: number }>();
  const list = b.getUint32(4, true);
  for (let i = 0; i < b.getUint16(list, true); i++) {
    const o = list + 2 + i * 12;
    tags.set(b.getUint16(o, true), { type: b.getUint16(o + 2, true), count: b.getUint32(o + 4, true), at: o + 8 });
  }
  const one = (tag: number) => {
    const t = tags.get(tag);
    return t ? (t.type === 3 ? b.getUint16(t.at, true) : b.getUint32(t.at, true)) : 0;
  };
  const width = one(256),
    height = one(257),
    pw = one(322),
    ph = one(323),
    offsets = tags.get(324);
  if (!width || !height || !pw || !ph || !offsets || one(259) !== 1) return null;
  const table = offsets.count === 1 ? offsets.at : b.getUint32(offsets.at, true);
  const data = new Float32Array(width * height),
    across = Math.ceil(width / pw);
  for (let p = 0; p < offsets.count; p++) {
    const start = b.getUint32(table + p * 4, true),
      x0 = (p % across) * pw,
      y0 = Math.floor(p / across) * ph;
    for (let j = 0; j < ph && y0 + j < height; j++)
      for (let i = 0; i < pw && x0 + i < width; i++)
        data[(y0 + j) * width + x0 + i] = b.getFloat32(start + (j * pw + i) * 4, true);
  }
  return { width, height, data };
}

/** The value at a place in the grid, `u` and `v` in points, between the four around it. */
export function sampleGrid({ width, height, data }: Grid, u: number, v: number) {
  const x = Math.min(width - 2, Math.max(0, Math.floor(u))),
    y = Math.min(height - 2, Math.max(0, Math.floor(v))),
    s = Math.min(1, Math.max(0, u - x)),
    t = Math.min(1, Math.max(0, v - y)),
    o = y * width + x;
  return (data[o] * (1 - s) + data[o + 1] * s) * (1 - t) + (data[o + width] * (1 - s) + data[o + width + 1] * s) * t;
}

const answers = new Map<string, Promise<Grid | null>>();

/** The measured depths over one tile of `DEPTH_ZOOM`, or null when the service does not answer. */
export function measuredDepths(x: number, y: number): Promise<Grid | null> {
  const k = x + '/' + y;
  const known = answers.get(k);
  if (known) return known;
  const url = `${SERVICE}/exportImage?bbox=${boxOf(DEPTH_ZOOM, x, y).join(',')}&bboxSR=3857&imageSR=3857&size=256,256&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`;
  const asked = fetch(url, { signal: AbortSignal.timeout(12000) })
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then(readFloatGrid)
    .catch(() => {
      answers.delete(k); // asked again another time
      return null;
    });
  answers.set(k, asked);
  if (answers.size > 40) {
    const oldest = answers.keys().next().value;
    if (oldest !== undefined) answers.delete(oldest);
  }
  return asked;
}
