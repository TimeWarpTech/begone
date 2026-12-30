// The load of this computer for the performance display. A web page may not read it, so the game's own small server tells it, and only to a browser on the same computer.
import { execFile } from 'node:child_process';
import os from 'node:os';

const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 1500, maxBuffer: 4e6 }, (e, out) => ok(e ? '' : out)));
const times = () => os.cpus().reduce(([busy, all], { times: t }) => { const sum = t.user + t.nice + t.sys + t.idle + t.irq; return [busy + sum - t.idle, all + sum]; }, [0, 0]);
/** Memory in use on a Mac, counted like its Activity Monitor: what programs hold, what the system holds and what is squeezed together. */
export function macMemory(text) {
  const size = +text.match(/page size of (\d+)/)?.[1], n = (k) => +(text.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1] ?? NaN), pages = n('Anonymous pages') - n('Pages purgeable') + n('Pages wired down') + n('Pages occupied by compressor');
  return pages * size || null;
}
/** Load (%) and memory (bytes) of the graphics chip of a Mac. */
export function macCard(text) { const n = (k) => { const m = text.match(new RegExp(`"${k}"=(\\d+)`)); return m ? +m[1] : null; }; return { gpu: n('Device Utilization %'), vram: n('In use system memory') }; }
/** The same for an Nvidia card, with its whole memory, its heat (°C) and its power (W). */
export function nvidiaCard(text) { const v = text.trim().split('\n')[0].split(',').map((s) => (s.trim() && Number.isFinite(+s) ? +s : null)), M = 1048576; return v.length < 5 ? {} : { gpu: v[0], vram: v[1] && v[1] * M, vramAll: v[2] && v[2] * M, heat: v[3], watts: v[4] }; }

let last = times(), cpu = null, at = 0, answer = null, noCard = false;
async function measure() {
  const now = times(), all = now[1] - last[1]; if (all > 0) { cpu = Math.round((now[0] - last[0]) / all * 100); last = now; }
  const mac = process.platform === 'darwin', [memory, card] = await Promise.all([mac ? run('/usr/bin/vm_stat', []) : '', mac ? run('/usr/sbin/ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']) : noCard ? '' : run('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw', '--format=csv,noheader,nounits'])]);
  if (!mac && !card) noCard = true;
  return { cpu, cores: os.cpus().length, ram: (mac && macMemory(memory)) || os.totalmem() - os.freemem(), ramAll: os.totalmem(), ...(card ? (mac ? macCard(card) : nvidiaCard(card)) : {}) };
}
export const isHere = (req) => /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress ?? '') && !req.headers['x-forwarded-for'] && !req.headers.forwarded;
const reply = (req, res) => {
  if (req.method !== 'GET' || !isHere(req)) { res.statusCode = 404; res.end(); return; }
  if (!answer || Date.now() - at > 900) { at = Date.now(); answer = measure(); } // several open pages share one measurement
  answer.then((v) => { res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(v)); }, () => { res.statusCode = 500; res.end(); });
};
export const machine = () => ({ name: 'machine', configureServer: (s) => { s.middlewares.use('/live/machine', reply); }, configurePreviewServer: (s) => { s.middlewares.use('/live/machine', reply); } });
