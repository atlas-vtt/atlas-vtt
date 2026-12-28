import OpeningWorker from './openingWorker?worker&inline';
import type { Measured, MeasureRequest } from './measureRing';

interface Reply {
  readonly id: number;
  readonly result?: Measured;
  readonly error?: string;
}

let worker: Worker | null = null;
let idle: number | undefined;
let next = 0;
const waiting = new Map<number, { resolve: (result: Measured) => void; reject: (error: Error) => void }>();

/** A worker kept for a while after its last picture: an import of a folder measures many in a row. */
const IDLE_MS = 30_000;

function stop(): void {
  worker?.terminate();
  worker = null;
  for (const { reject } of waiting.values()) reject(new Error('The ring measurer stopped'));
  waiting.clear();
}

function started(): Worker {
  if (worker) return worker;
  const created = new OpeningWorker({ name: 'Atlas ring measurer' });
  created.addEventListener('message', (event: MessageEvent<Reply>) => {
    const { id, result, error } = event.data;
    const wait = waiting.get(id);
    waiting.delete(id);
    if (error !== undefined || !result) wait?.reject(new Error(error ?? 'The ring measurer gave no answer'));
    else wait?.resolve(result);
  });
  created.addEventListener('error', () => stop());
  worker = created;
  return created;
}

/** Measures a ring's picture off the main thread: its opening, proportions, span and, where needed, shape; cuts what `request` asks for. */
export function measureRingPicture(request: Omit<MeasureRequest, 'id'>): Promise<Measured> {
  window.clearTimeout(idle);
  const id = ++next;
  const result = new Promise<Measured>((resolve, reject) => waiting.set(id, { resolve, reject }));
  started().postMessage({ id, ...request });
  void result.finally(() => {
    if (waiting.size === 0) idle = window.setTimeout(stop, IDLE_MS);
  }).catch(() => undefined);
  return result;
}

/** Stops the worker; the plugin calls it as it unloads. */
export function disposeRingMeasurer(): void {
  window.clearTimeout(idle);
  stop();
}
