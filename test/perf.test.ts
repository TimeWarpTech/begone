import assert from 'node:assert/strict';
import test from 'node:test';
import { lines, PARTS, speeds } from '#core/perf.ts';
import { isHere, macCard, macMemory, nvidiaCard } from '../tools/machine.js';

test('speed and slowest pictures', () => {
  const s = speeds([...Array(990).fill(10), ...Array(10).fill(50)].reverse());
  assert.equal(s.fps, 100);
  assert.equal(s.low1, 20);
  assert.equal(s.low01, 20);
});
test('the display leaves out what nobody knows', () => {
  const s = speeds(Array(100).fill(20)),
    names = (m: Parameters<typeof lines>[1], on = PARTS, x: Parameters<typeof lines>[3] = { cpu: 5 }) =>
      lines(s, m, on, x).map((l) => l[0]);
  assert.deepEqual(names(null), ['FPS', '1% low', 'Game']);
  assert.deepEqual(
    names({ cpu: 20, cores: 8, gpu: 0, vram: 5e8, ram: 8e9, ramAll: 16e9 }, PARTS, { cpu: 5, gpu: 4, heap: 1e8 }),
    ['FPS', '1% low', 'GPU', 'VRAM', 'CPU', 'Game', 'RAM', 'Game RAM'],
  );
  assert.deepEqual(
    names(
      { cpu: 20, ram: 1, ramAll: 2, gpu: 3 },
      { pCpu: true, pGpu: false, pRam: false, pLow: false, pGraph: false, pScene: false },
    ),
    ['FPS', 'CPU', 'Game'],
  );
});
test('reads the numbers of a Mac and of an Nvidia card', () => {
  assert.equal(
    macMemory(
      '(page size of 16384 bytes)\nPages wired down: 10.\nPages purgeable: 5.\nAnonymous pages: 100.\nPages occupied by compressor: 20.',
    ),
    125 * 16384,
  );
  assert.equal(macMemory(''), null);
  assert.deepEqual(
    macCard('{"In use system memory (driver)"=0,"Device Utilization %"=43,"In use system memory"=535592960}'),
    { gpu: 43, vram: 535592960 },
  );
  assert.deepEqual(nvidiaCard('35, 1024, 8192, 61, [N/A]\n'), {
    gpu: 35,
    vram: 1073741824,
    vramAll: 8589934592,
    heat: 61,
    watts: null,
  });
});
test('only a browser on the same computer gets an answer', () => {
  const r = (a: string, headers: Record<string, string> = {}) => isHere({ socket: { remoteAddress: a }, headers });
  assert.ok(r('::1') && r('127.0.0.1') && r('::ffff:127.0.0.1'));
  assert.ok(!r('192.168.1.5') && !r('10.0.0.127') && !r('127.0.0.1', { 'x-forwarded-for': '8.8.8.8' }));
});
