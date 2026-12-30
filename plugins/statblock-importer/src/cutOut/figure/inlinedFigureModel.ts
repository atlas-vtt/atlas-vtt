import { FIGURE_MODEL_GZIP_BASE64 } from 'virtual:asi-figure-model';

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const fromBase64: unknown = Reflect.get(Uint8Array, 'fromBase64');
  if (typeof fromBase64 === 'function') {
    return (fromBase64 as (input: string) => Uint8Array<ArrayBuffer>)(base64);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * The network's weights from the copy inlined in the cut worker: decodes off the main thread directly via native
 * `Uint8Array.fromBase64` (when available) and `DecompressionStream`, avoiding chunked JS yields.
 */
export async function inlinedFigureModel(): Promise<Uint8Array<ArrayBuffer>> {
  const gzip = decodeBase64(FIGURE_MODEL_GZIP_BASE64);
  const stream = new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

