import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxOf, readFloatGrid, sampleGrid } from '#world/depthService.ts';

/** A little TIFF as the service sends it: 32-bit floats, no compression, in square pieces. */
function tiff(width: number, piece: number, value: (x: number, y: number) => number) {
  const across = width / piece;
  const pieces = across * across;
  const tags: [number, number, number, number][] = [];
  const head = 8 + 2 + 6 * 12 + 4;
  const table = head; // where the pieces start
  const data = table + pieces * 4;
  const b = new DataView(new ArrayBuffer(data + width * width * 4));
  b.setUint16(0, 0x4949, true);
  b.setUint16(2, 42, true);
  b.setUint32(4, 8, true);
  tags.push(
    [256, 3, 1, width],
    [257, 3, 1, width],
    [259, 3, 1, 1],
    [322, 3, 1, piece],
    [323, 3, 1, piece],
    [324, 4, pieces, table],
  );
  b.setUint16(8, tags.length, true);
  tags.forEach(([tag, type, count, v], i) => {
    const o = 10 + i * 12;
    b.setUint16(o, tag, true);
    b.setUint16(o + 2, type, true);
    b.setUint32(o + 4, count, true);
    if (type === 3) b.setUint16(o + 8, v, true);
    else b.setUint32(o + 8, v, true);
  });
  for (let p = 0; p < pieces; p++) {
    const start = data + p * piece * piece * 4;
    b.setUint32(table + p * 4, start, true);
    for (let j = 0; j < piece; j++)
      for (let i = 0; i < piece; i++)
        b.setFloat32(
          start + (j * piece + i) * 4,
          value((p % across) * piece + i, Math.floor(p / across) * piece + j),
          true,
        );
  }
  return b.buffer;
}

test('reads the grid of depths, piece by piece', () => {
  const grid = readFloatGrid(tiff(4, 2, (x, y) => -(y * 10 + x + 1)));
  assert.ok(grid);
  assert.equal(grid.width, 4);
  assert.deepEqual([...grid.data.slice(0, 8)], [-1, -2, -3, -4, -11, -12, -13, -14]);
});

test('anything else than that kind of picture is no grid', () => {
  assert.equal(readFloatGrid(new TextEncoder().encode('{"error":1}').buffer), null);
});

test('a depth between four points is in between them', () => {
  const grid = readFloatGrid(tiff(4, 2, (x) => -10 * x));
  assert.ok(grid);
  assert.equal(sampleGrid(grid, 0.5, 0.5), -5);
});

test('the area of a map tile, in the metres of web mercator', () => {
  const half = 20037508.342789244;
  assert.deepEqual(boxOf(0, 0, 0), [-half, -half, half, half]);
  assert.deepEqual(boxOf(1, 1, 0), [0, 0, half, half]);
});
