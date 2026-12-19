import { inlinedWasm } from '../worker/inlinedWasm';
import PdfWorker from '../worker/pdfWorker?worker&inline';
import { WorkerPool } from '../worker/workerPool';

/**
 * Every PDF worker the plugin started, so unloading the plugin terminates all of them.
 * Compiles MuPDF's wasm module once per session and shares it with every worker, and keeps
 * at most one idle healthy worker warm for instant reuse on the next book open.
 */
export class WorkerClients extends WorkerPool {
  constructor() {
    super({
      makeWorker: () => new PdfWorker({ name: 'atlas-statblock-importer-pdf' }),
      compileWasm: () => inlinedWasm().then((bytes) => WebAssembly.compile(bytes)),
    });
  }
}
