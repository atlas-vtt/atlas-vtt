import { onWorkerRequest } from './installWasm';
import { loadMupdf, wasmMemoryBytes } from '../source/mupdfLoader';
import { encodeRenderedPicture } from './encodePicture';
import { toImageBitmap } from './imageBitmap';
import { STEPPING_METHODS, type RequestMessage, type ResponseMessage } from './protocol';
import { HostError, WorkerHost, type HostProgress } from './workerHost';

/** Entry of the PDF worker. Bundled inline into main.js; MuPDF's compiled wasm module arrives from the main thread. */

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const host = new WorkerHost({ loadRuntime: loadMupdf, sha256, toBitmap: toImageBitmap, encodePicture: encodeRenderedPicture, wasmBytes: wasmMemoryBytes });

function reply(message: ResponseMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

/** A request that reports its steps gives way after this much work, so what was asked meanwhile (a page to draw) is answered. */
const GIVE_WAY_MS = 16;

// A message to itself lets waiting messages run without the clamp nested timeouts get.
const turns = new MessageChannel();
const waiting: (() => void)[] = [];
let gaveWay = performance.now();
turns.port1.onmessage = () => {
  gaveWay = performance.now();
  waiting.shift()?.();
};

function progressOf(id: number): HostProgress {
  return (progress, hangMs) => {
    reply({ id, progress, hangMs });
    if (performance.now() - gaveWay < GIVE_WAY_MS) return Promise.resolve();
    return new Promise((resolve) => {
      waiting.push(resolve);
      turns.port2.postMessage(null);
    });
  };
}

// Other requests are answered one at a time, in order, in the turns a request that reports its steps gives way: MuPDF is synchronous and the client schedules.
let queue: Promise<void> = Promise.resolve();

onWorkerRequest((message: RequestMessage) => {
  const { id, request } = message;
  const answer = async (): Promise<void> => {
    reply({ id, started: true });
    try {
      const { result, transfer } = await host.handle(request, progressOf(id), (read, total) => reply({ id, read, total }));
      reply({ id, ok: true, result }, transfer);
    } catch (error: unknown) {
      const kind = error instanceof HostError ? error.kind : 'internal';
      reply({ id, ok: false, kind, message: error instanceof Error ? error.message : String(error) });
    }
  };
  if (STEPPING_METHODS.has(request.method)) void answer();
  else queue = queue.then(answer);
});
