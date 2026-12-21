import type * as MupdfNamespace from 'mupdf';

/**
 * The only place that imports MuPDF. MuPDF's module instantiates its wasm when it is evaluated
 * (a top-level await), reading its Emscripten configuration from a global. In the worker the
 * bundle evaluates MuPDF at start, so `provideWasm` must run first (`worker/installWasm.ts` is the
 * worker's first import): it hands MuPDF a hook that decodes the copy of the wasm inlined in the
 * bundle and compiles it. Without it (Node tests) MuPDF reads its own file from `node_modules`.
 */

export type Mupdf = typeof MupdfNamespace;

/** The pre-compiled wasm module, handed to MuPDF when it asks for it. */
export type WasmModuleProvider = () => Promise<WebAssembly.Module>;

export interface MupdfRuntime {
  readonly mupdf: Mupdf;
  /** The wasm memory, when the wasm was provided here (for heap measurements). */
  readonly memory: WebAssembly.Memory | null;
  /** Milliseconds spent decoding, compiling and instantiating, for the S1 spike. */
  readonly timings: { readonly decode: number; readonly compile: number; readonly instantiate: number };
}

interface EmscriptenModuleConfig {
  instantiateWasm(imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void): object;
  onRuntimeInitialized(): void;
}

const state: { memory: WebAssembly.Memory | null; decode: number; compile: number; instantiate: number } = { memory: null, decode: 0, compile: 0, instantiate: 0 };
let loading: Promise<MupdfRuntime> | null = null;
/** Resolves once MuPDF's runtime has started, when the wasm is provided here. */
let started: Promise<void> | null = null;

export function provideWasmModule(loadModule: WasmModuleProvider): void {
  let initialised = (): void => {};
  started = new Promise((resolve) => { initialised = resolve; });
  const config: EmscriptenModuleConfig = {
    onRuntimeInitialized: () => initialised(),
    instantiateWasm(imports, done): object {
      void (async (): Promise<void> => {
        const t0 = performance.now();
        const compiled = await loadModule();
        const ready = performance.now();
        const instance = await WebAssembly.instantiate(compiled, imports);
        state.memory = exportedMemory(instance);
        state.decode = 0;
        state.compile = ready - t0;
        state.instantiate = performance.now() - ready;
        done(instance, compiled);
      })();
      return {};
    },
  };
  // Declared by `mupdf` as `any`: MuPDF reads it once, when its module is evaluated (in the worker).
  self.$libmupdf_wasm_Module = config;
}

/** Current size of MuPDF's linear wasm memory in bytes, or 0 where unknown. */
export function wasmMemoryBytes(): number {
  return state.memory?.buffer.byteLength ?? 0;
}

export function loadMupdf(): Promise<MupdfRuntime> {
  loading ??= importMupdf();
  return loading;
}

/**
 * In the worker bundle MuPDF's module is inlined, and its exports are assigned only when its
 * top-level await has finished: after its runtime started, within the same task. Waiting for the
 * start and then for the next task makes sure they are there.
 */
async function importMupdf(): Promise<MupdfRuntime> {
  if (started) {
    await started;
    await nextTask();
  }
  const mupdf = await import('mupdf');
  if (typeof mupdf.Document !== 'function') throw new Error('MuPDF did not start.');
  return { mupdf, memory: state.memory, timings: { decode: state.decode, compile: state.compile, instantiate: state.instantiate } };
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (): void => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

function exportedMemory(instance: WebAssembly.Instance): WebAssembly.Memory | null {
  for (const value of Object.values(instance.exports)) {
    if (value instanceof WebAssembly.Memory) return value;
  }
  return null;
}

