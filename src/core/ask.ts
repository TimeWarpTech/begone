/** What every answer carries. */
export type Reply = { id: number; error?: string };
/** Wraps a worker that answers each message by its id. */
export function asker<Request extends object = object, Response extends object = Record<string, unknown>>(
  worker: Pick<Worker, 'onmessage' | 'postMessage'>,
): (message: Request) => Promise<Response & Reply> {
  type Waiting = [(answer: Response & Reply) => void, (error: Error) => void];
  let n = 0;
  const wait = new Map<number, Waiting>();
  worker.onmessage = ({ data: d }: MessageEvent<Response & Reply>) => {
    const waiting = wait.get(d.id);
    if (!waiting) throw new Error(`Answer to a message nobody sent: ${d.id}`);
    const [ok, no] = waiting;
    wait.delete(d.id);
    if (d.error) no(new Error(d.error));
    else ok(d);
  };
  return (m) =>
    new Promise((ok, no) => {
      n++;
      wait.set(n, [ok, no]);
      worker.postMessage({ id: n, ...m });
    });
}
