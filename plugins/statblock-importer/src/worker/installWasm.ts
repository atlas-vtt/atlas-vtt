import { provideWasmModule } from '../source/mupdfLoader';
import type { RequestMessage } from './protocol';

/**
 * The worker's first import: receives the pre-compiled MuPDF `WebAssembly.Module` from the main
 * thread before MuPDF's top-level await runs, and buffers any requests that arrive while MuPDF
 * is still instantiating.
 */

interface InitMessage {
  readonly initWasm?: WebAssembly.Module;
  readonly initWasmError?: string;
}

let deliver: ((message: RequestMessage) => void) | null = null;
const buffered: RequestMessage[] = [];

let resolveModule: (module: WebAssembly.Module) => void = () => undefined;
let rejectModule: (error: Error) => void = () => undefined;
const moduleReady = new Promise<WebAssembly.Module>((resolve, reject) => {
  resolveModule = resolve;
  rejectModule = reject;
});

self.addEventListener('message', (event: MessageEvent<InitMessage | RequestMessage>) => {
  const data = event.data;
  if (data && typeof data === 'object' && 'initWasm' in data && data.initWasm instanceof WebAssembly.Module) {
    resolveModule(data.initWasm);
    return;
  }
  if (data && typeof data === 'object' && 'initWasmError' in data && typeof data.initWasmError === 'string') {
    rejectModule(new Error(data.initWasmError));
    return;
  }
  const request = data as RequestMessage;
  if (deliver) deliver(request);
  else buffered.push(request);
});

/** Attaches the worker's request handler and replays any messages received during WASM instantiation. */
export function onWorkerRequest(handler: (message: RequestMessage) => void): void {
  deliver = handler;
  while (buffered.length > 0) {
    const next = buffered.shift();
    if (next) handler(next);
  }
}

provideWasmModule(() => moduleReady);
