import type * as ZlibModule from 'node:zlib';
import { MUPDF_WASM_GZIP_BASE64 } from 'virtual:asi-mupdf-wasm';

function nodeZlib(): typeof ZlibModule | null {
  if (typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') return null;
  return process.getBuiltinModule('node:zlib') ?? null;
}

/** Decodes MuPDF's wasm from the copy inlined in the bundle: base64, then gzip. */
export async function inlinedWasm(): Promise<Uint8Array<ArrayBuffer> | ArrayBuffer> {
  const zlib = nodeZlib();
  if (zlib && typeof Buffer !== 'undefined') {
    const gzip = Buffer.from(MUPDF_WASM_GZIP_BASE64, 'base64');
    return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      zlib.gunzip(gzip, (error, result) => {
        if (error) reject(error);
        else resolve(new Uint8Array(result.buffer, result.byteOffset, result.byteLength));
      });
    });
  }
  const binary = atob(MUPDF_WASM_GZIP_BASE64);
  const gzip = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) gzip[i] = binary.charCodeAt(i);
  const stream = new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
