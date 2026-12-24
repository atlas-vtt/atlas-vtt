import type { TesseractCore, TesseractCoreFactory } from './tesseractCore';

/** A started Tesseract: its module, the wasm memory behind it, and what it last printed. */
export interface TesseractRuntime {
  readonly core: TesseractCore;
  readonly memory: WebAssembly.Memory;
  /** The module's latest console lines, for error messages. */
  readonly log: readonly string[];
}

const LOG_LINES = 20;

function exportedMemory(instance: WebAssembly.Instance): WebAssembly.Memory | null {
  for (const value of Object.values(instance.exports)) {
    if (value instanceof WebAssembly.Memory) return value;
  }
  return null;
}

/**
 * Starts the module on a wasm compiled elsewhere, so it never looks for its wasm file itself (it
 * would fetch it, or read it with Node's `fs`). The same call serves the worker and Node.
 */
export function startTesseract(factory: TesseractCoreFactory, wasm: WebAssembly.Module): Promise<TesseractRuntime> {
  const log: string[] = [];
  const keep = (text: string): void => {
    log.push(text);
    if (log.length > LOG_LINES) log.shift();
  };
  return new Promise((resolve, reject) => {
    let memory: WebAssembly.Memory | null = null;
    const started = factory({
      print: keep,
      printErr: keep,
      instantiateWasm(imports, done): object {
        WebAssembly.instantiate(wasm, imports).then((instance) => {
          memory = exportedMemory(instance);
          done(instance, wasm);
        }, reject);
        return {};
      },
    });
    started.then((core) => {
      if (memory) resolve({ core, memory, log });
      else reject(new Error('Tesseract exported no memory.'));
    }, reject);
  });
}
