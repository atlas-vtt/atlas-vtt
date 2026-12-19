import { PdfWorkerClient, type WorkerLike } from './PdfWorkerClient';

/**
 * Maximum MuPDF linear WASM memory a released worker may hold to be kept in the spare slot.
 * WASM linear memory never shrinks, so a worker that grew past this is terminated instead.
 */
export const MAX_SPARE_WASM_BYTES = 96 * 1024 * 1024;

export interface RawWorker extends WorkerLike {
  postMessage(message: unknown, options?: StructuredSerializeOptions): void;
}

export interface WorkerPoolDeps {
  readonly makeWorker: () => RawWorker;
  readonly compileWasm: () => Promise<WebAssembly.Module>;
  readonly maxSpareWasmBytes?: number;
}

/**
 * Pool of PDF worker clients: compiles MuPDF's wasm module once per session and shares it with
 * every worker, keeps at most one idle healthy worker warm for instant reuse on the next open,
 * and terminates every active, closing, and spare worker on `disposeAll`.
 */
export class WorkerPool {
  private readonly clients = new Set<PdfWorkerClient>();
  private readonly closing = new Set<PdfWorkerClient>();
  private spare: PdfWorkerClient | null = null;
  private compiled: Promise<WebAssembly.Module> | null = null;
  private disposed = false;
  private readonly maxSpareWasmBytes: number;

  constructor(private readonly deps: WorkerPoolDeps) {
    this.maxSpareWasmBytes = deps.maxSpareWasmBytes ?? MAX_SPARE_WASM_BYTES;
  }

  /** Pre-compiles MuPDF's wasm and starts one idle spare worker so the next book open skips worker boot. */
  warm(): void {
    if (this.disposed || this.spare !== null || this.closing.size > 0) return;
    const client = this.makeClient();
    client.start();
    this.spare = client;
  }

  create(): PdfWorkerClient {
    if (this.spare) {
      const reused = this.spare;
      this.spare = null;
      if (reused.isIdleReusable()) {
        this.clients.add(reused);
        return reused;
      }
      reused.dispose();
    }
    const client = this.makeClient();
    this.clients.add(client);
    return client;
  }

  release(client: PdfWorkerClient): void {
    this.clients.delete(client);
    if (this.disposed || this.spare !== null || !client.isIdleReusable()) {
      client.dispose();
      return;
    }
    this.closing.add(client);
    void client.call({ method: 'close' }, { lane: 'control' }).then((reply) => {
      this.closing.delete(client);
      if (this.disposed || this.spare !== null || reply.wasmBytes > this.maxSpareWasmBytes || !client.isIdleReusable()) {
        client.dispose();
        return;
      }
      this.spare = client;
    }, () => {
      this.closing.delete(client);
      client.dispose();
    });
  }

  disposeAll(): void {
    this.disposed = true;
    this.spare?.dispose();
    this.spare = null;
    for (const client of this.closing) client.dispose();
    this.closing.clear();
    for (const client of this.clients) client.dispose();
    this.clients.clear();
  }

  protected wasmModule(): Promise<WebAssembly.Module> {
    if (!this.compiled) {
      this.compiled = this.deps.compileWasm().catch((error: unknown) => {
        this.compiled = null;
        throw error;
      });
    }
    return this.compiled;
  }

  private makeClient(): PdfWorkerClient {
    return new PdfWorkerClient((): WorkerLike => {
      const worker = this.deps.makeWorker();
      void this.wasmModule().then((module) => {
        worker.postMessage({ initWasm: module });
      }, (error: unknown) => {
        worker.postMessage({ initWasmError: error instanceof Error ? error.message : String(error) });
      });
      return worker;
    });
  }
}
