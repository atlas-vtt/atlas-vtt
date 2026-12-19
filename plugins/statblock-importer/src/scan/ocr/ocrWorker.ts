import factory from 'tesseract.js-core/tesseract-core-simd-lstm.js';
import type { OcrAnswer, OcrRequest, OcrRequestMessage, OcrResponseMessage } from './ocrProtocol';
import { OcrSession } from './OcrSession';
import { startTesseract } from './startTesseract';

/** Entry of an OCR worker. Bundled inline into main.js; its wasm and language model come with the first request. */

let session: OcrSession | null = null;

async function answer(request: OcrRequest): Promise<OcrAnswer> {
  if (request.kind === 'start') {
    session = new OcrSession(await startTesseract(factory, request.wasm), request.model);
    return { kind: 'start' };
  }
  if (!session) throw new Error('The recogniser was not started.');
  if (request.kind === 'lines') return { kind: 'lines', lines: session.recognise(request.image) };
  if (request.kind === 'page') return { kind: 'page', lines: session.recognisePage(request.image) };
  if (request.kind === 'line') return { kind: 'line', text: session.recogniseLine(request.image) };
  return { kind: 'digits', text: session.recogniseDigits(request.image) };
}

function reply(message: OcrResponseMessage): void {
  self.postMessage(message);
}

// Tesseract is synchronous; the queue only keeps a request from overtaking the start.
let queue: Promise<void> = Promise.resolve();

self.addEventListener('message', (event: MessageEvent<OcrRequestMessage>) => {
  const { id, request } = event.data;
  queue = queue.then(async () => {
    try {
      reply({ id, ok: true, answer: await answer(request) });
    } catch (error: unknown) {
      reply({ id, ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  });
});
