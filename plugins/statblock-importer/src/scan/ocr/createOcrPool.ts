import OcrWorker from './ocrWorker?worker&inline';
import { inlinedOcrPayload } from './inlinedOcrPayload';
import type { OcrReader } from './ocrTypes';
import { OcrWorkerPool } from './OcrWorkerPool';

/** Threads are left for the window and the PDF workers that draw the pages; past eight the pages no longer come fast enough to feed more. */
export function defaultOcrPoolSize(): number {
  return Math.max(1, Math.min(8, navigator.hardwareConcurrency - 3));
}

/**
 * The plugin's text recogniser: Tesseract in up to `size` workers, everything from the bundle.
 * Nothing is started before the first picture; `dispose` it when the plugin unloads.
 */
export function createOcrPool(size: number): OcrReader {
  return new OcrWorkerPool({
    size,
    createWorker: () => new OcrWorker({ name: 'atlas-statblock-importer-ocr' }),
    loadPayload: inlinedOcrPayload,
  });
}
