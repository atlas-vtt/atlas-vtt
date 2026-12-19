import type { PdfWorkers } from '../../src/book/pdfDocument';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { toImageBitmap } from '../../src/worker/imageBitmap';
import { PdfWorkerClient, type WorkerLike } from '../../src/worker/PdfWorkerClient';
import type { RequestMessage, ResponseMessage } from '../../src/worker/protocol';
import { HostError, WorkerHost } from '../../src/worker/workerHost';

/**
 * The plugin's PDF workers for a browser test: the real client, the real worker's host and MuPDF, answering in the page
 * rather than in a thread of their own (a test's bundle has no worker of the plugin's build). Requests are answered one
 * at a time, in order, as the worker answers them; `pending` counts those asked and not answered.
 */
export interface InPageWorkers extends PdfWorkers {
  readonly pending: () => number;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function inPageWorkers(): InPageWorkers {
  let pending = 0;
  const worker = (): WorkerLike => {
    const host = new WorkerHost({ loadRuntime: loadMupdf, sha256, toBitmap: toImageBitmap });
    const listeners: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
    const reply = (message: ResponseMessage): void => {
      for (const listener of listeners) listener(new MessageEvent('message', { data: message }));
    };
    let queue = Promise.resolve();
    let ended = false;
    return {
      postMessage: ({ id, request }: RequestMessage) => {
        pending++;
        queue = queue.then(async () => {
          if (ended) return;
          reply({ id, started: true });
          try {
            const { result } = await host.handle(request, () => Promise.resolve(), (read, total) => reply({ id, read, total }));
            if (!ended) reply({ id, ok: true, result });
          } catch (error: unknown) {
            if (!ended) reply({ id, ok: false, kind: error instanceof HostError ? error.kind : 'internal', message: error instanceof Error ? error.message : String(error) });
          } finally {
            pending--;
          }
        });
      },
      addEventListener: (type: 'message' | 'error', listener: (event: never) => void) => {
        if (type === 'message') listeners.push(listener as (event: MessageEvent<ResponseMessage>) => void);
      },
      terminate: () => {
        ended = true;
      },
    } as WorkerLike;
  };
  return {
    create: () => new PdfWorkerClient(worker),
    release: (client) => client.dispose(),
    pending: () => pending,
  };
}
