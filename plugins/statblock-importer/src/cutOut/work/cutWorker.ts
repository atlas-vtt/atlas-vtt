import { toImageBitmap } from '../../worker/imageBitmap';
import { cutFromPaper, settleEdges } from '../edges';
import { createFigureFinder } from '../figure/figureFinder';
import { inlinedFigureModel } from '../figure/inlinedFigureModel';
import WasmPoolWorker from '../figure/wasm/wasmPoolWorker?worker&inline';
import { CutHost } from './CutHost';
import type { CutAnswerMessage, CutRequestMessage } from './cutProtocol';
import { encodeSquare } from './encodeSquare';
import { PointHost } from './PointHost';

/** Entry of the worker that cuts figures out of page art. Bundled inline into main.js and started with the first cut or warm-up. */

let warmEngine: (() => Promise<void>) | null = null;
const finder = createFigureFinder({
  loadModel: inlinedFigureModel,
  ...(typeof Worker === 'function' ? { makeWasmWorker: () => new WasmPoolWorker({ name: 'atlas-books-cut-wasm' }) } : {}),
  onEngine: (engine) => { warmEngine = () => engine.warm(); },
});

const host = new CutHost({
  prepare: (bare, framed, print, found) => finder.prepare(bare, framed, print, found),
  paper: cutFromPaper,
  settle: settleEdges,
  toBitmap: async (image) => ({ width: image.width, height: image.height, bitmap: await toImageBitmap(image), rgba: null }),
  encode: encodeSquare,
  warm: () => warmEngine?.() ?? Promise.resolve(),
});

const points = new PointHost({ pointed: (image, at, print) => finder.pointed(image, at, print), paper: cutFromPaper, know: host.know });

function reply(id: number, answer: CutAnswerMessage['answer']): void {
  const transfer: Transferable[] = answer.kind === 'token' && answer.pictures
    ? [answer.pictures.image, answer.pictures.whole.image]
    : answer.kind === 'figure' && answer.figure?.bitmap ? [answer.figure.bitmap] : [];
  const message: CutAnswerMessage = { id, answer };
  self.postMessage(message, { transfer });
}

/** Max concurrent PNG encodes so Chromium's libpng pool runs in parallel without unbounded transient RAM. */
const MAX_ENCODES = 4;
let activeEncodes = 0;
const encodeWaiters: (() => void)[] = [];
const acquireEncode = (): Promise<void> => (activeEncodes < MAX_ENCODES ? (activeEncodes++, Promise.resolve()) : new Promise((r) => encodeWaiters.push(r)));
const releaseEncode = (): void => {
  const next = encodeWaiters.shift();
  if (next) next();
  else activeEncodes--;
};

// Cuts serialize on the GPU/WASM queue; PNG encoding and bitmap creation pipeline concurrently off-queue.
let queue: Promise<void> = Promise.resolve();

self.addEventListener('message', ({ data: { id, request } }: MessageEvent<CutRequestMessage>) => {
  queue = queue.then(async () => {
    try {
      if ('look' in request) {
        reply(id, await points.answer(request));
        return;
      }
      const resolved = await host.resolve(request);
      if (resolved.kind === 'answered') {
        reply(id, resolved.answer);
        return;
      }
      // Run PNG encoding / ImageBitmap conversion off the GPU queue so the next cut can begin immediately.
      void (async () => {
        await acquireEncode();
        try {
          reply(id, await host.finish(resolved.figure, request.wish));
        } catch (error: unknown) {
          reply(id, { kind: 'failed', message: error instanceof Error ? error.message : String(error) });
        } finally {
          releaseEncode();
        }
      })();
    } catch (error: unknown) {
      reply(id, { kind: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  });
});
