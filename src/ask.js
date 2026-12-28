/** Wraps a worker that answers each message by its id. */
export function asker(worker) { let n = 0; const wait = new Map(); worker.onmessage = ({ data: d }) => { const [ok, no] = wait.get(d.id); wait.delete(d.id); if (d.error) no(new Error(d.error)); else ok(d); }; return (m) => new Promise((ok, no) => { wait.set(++n, [ok, no]); worker.postMessage({ id: n, ...m }); }); }
